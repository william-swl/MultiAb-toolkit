import { sessionDownload } from './local-browser.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { pdfText, withBrowser } from './local-browser.mjs';
import { loopbackEndpoint } from './verify-sequence-http.mjs';

function pdfTitle(path) {
  if (process.platform === 'darwin') {
    const extract = 'import Foundation; import PDFKit; let doc = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1]))!; print(doc.documentAttributes?[PDFDocumentAttribute.titleAttribute] as? String ?? "")';
    return execFileSync('swift', ['-e', extract, path], { encoding: 'utf8' }).trim();
  }
  return execFileSync('pdfinfo', [path], { encoding: 'utf8' }).match(/^Title:\s*(.*)$/m)?.[1];
}

function verifyCompactPdf(text, scheme = 'IMGT') {
  const [sequenceSections, guide] = text.split(/\bSequence guide\b/, 2);
  assert.doesNotMatch(sequenceSections, /\b(?:Kabat|IMGT|EU) numbering \(|\b(?:IMGT|Kabat) regions:|\b(?:Supplied ASEQ|Reference template|Framework template|Unknown sequence):/);
  assert.doesNotMatch(text, /Engineering review|Diagnostics/);
  assert.ok(guide.includes(`CDR (amber background, ${scheme}): complementarity-determining region.`));
  assert.match(guide, /Bold colored text marks mutated residues:/);
}

function matchesRgb(pdfColor, channels) {
  const pdfChannels = pdfColor.split(' ').map(channel => Math.round(Number(channel) * 255));
  return channels.length === 3 && channels.every((channel, i) => channel === pdfChannels[i]);
}

function chainSections(contents) {
  const [full, details] = contents.join('\n').split('(Full-length sequence) Tj')[1].split('(Domain details) Tj');
  return [full, details.split('(Sequence guide) Tj')[0]];
}

function countTemplateWarnings(contents) {
  return [...contents.matchAll(/^44\. [\d.]+ m\n50\. [\d.]+ l\n38\. [\d.]+ l\n44\. [\d.]+ l\nh\nB$/gm)].length;
}

function verifyCdr(section, cdrChannels, inkChannels, residue) {
  const highlights = [...section.matchAll(/^([\d.]+ [\d.]+ [\d.]+) rg\n([\d.]+) [\d.]+ [\d.]+ -12\. re\nf\nBT\n\/F\d+ 10 Tf\n[^\n]+\n([\d.]+ [\d.]+ [\d.]+) rg\n([\d.]+) [\d.]+ Td\n\(([A-Z]+)\) Tj/gm)];
  assert.ok(highlights.some(([, background, boxX, color, textX, text]) =>
    boxX === textX && matchesRgb(background, cdrChannels) && matchesRgb(color, inkChannels) && (!residue || text === residue)),
  `CDR background and text color match${residue ? ` for ${residue}` : ''}`);
}

function pdfStructure(pdf) {
  const raw = pdf.toString('latin1');
  const objects = new Map([...raw.matchAll(/^(\d+) 0 obj\r?\n([\s\S]*?)\r?\nendobj\b/gm)].map(([, id, body]) => [Number(id), body]));
  const pages = [...objects].filter(([, body]) => /\/Type \/Page\b/.test(body));
  const catalog = [...objects.values()].find(body => body.includes('/Type /Catalog'));
  const reference = (body, key) => Number(body?.match(new RegExp(`/${key} (\\d+) 0 R`))?.[1]);
  function children(parent) {
    const result = [];
    for (let child = reference(parent, 'First'); child;) {
      const body = objects.get(child);
      const hex = body.match(/\/Title <([a-f\d]+)>/i)[1];
      const title = Buffer.from(hex.slice(4), 'hex').swap16().toString('utf16le');
      const [, page, top] = body.match(/\/Dest \[(\d+) 0 R \/XYZ 0 ([\d.]+) null\]/);
      result.push({ title, page: pages.findIndex(([id]) => id === Number(page)) + 1, top: Number(top), children: children(body) });
      child = reference(body, 'Next');
    }
    return result;
  }
  const contents = pages.map(([, page]) => {
    const body = objects.get(reference(page, 'Contents'));
    const stream = /\/Length (\d+)\s*\/Filter \/FlateDecode\s*>>\s*stream\r?\n/.exec(body);
    const start = stream.index + stream[0].length;
    return inflateSync(Buffer.from(body.slice(start, start + Number(stream[1])), 'latin1')).toString('latin1');
  });
  return { outline: children(objects.get(reference(catalog, 'Outlines'))), format: contents[0], contents };
}

await withBrowser(async ({ request, evaluate, until, directory, base }) => {
  const wait = (expression) => until(() => evaluate(expression), expression);
  const input = (selector, value) => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const button = (name) => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(name)} || b.getAttribute('aria-label') === ${JSON.stringify(name)})`;
  const click = async (name) => {
    await wait(`!!${button(name)} && !${button(name)}.disabled`);
    await evaluate(`${button(name)}.click()`);
    if (name === 'Download PDF' || name === 'Download FASTA') {
      await evaluate('new Promise(resolve => requestAnimationFrame(() => resolve(true)))');
      const action = await evaluate("document.querySelector('.confirm-dialog[open] :is(.primary,.danger)')?.textContent");
      if (action) {
        assert.match(action, /Download anyway|仍然下载/);
        await evaluate("document.querySelector('.confirm-dialog[open] :is(.primary,.danger)').click()");
      }
    }
  };
  const sourceField = '[aria-label="AbML source"]';
  const sourceValue = () => evaluate(`document.querySelector(${JSON.stringify(sourceField)}).value`);
  const row = label => `document.querySelector(${JSON.stringify(`.cs-domain-select[aria-label^="${label}"]`)})?.closest('.cs-domain')`;
  const residue = (domainRow, index) => `${domainRow}?.querySelector('.cs-residue[data-residue="${index}"]')`;
  const tooltipText = `document.querySelector('.cs-residue-tooltip[role="tooltip"]')?.textContent`;
  const hover = (expression, expected = /./) => until(async () => {
    if (!await evaluate(`!!(${expression})`)) return false;
    await evaluate(`(${expression}).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
    const tooltip = await evaluate(tooltipText);
    return tooltip && expected.test(tooltip) && tooltip;
  }, `${expression} tooltip matching ${expected}`);
  const select = async (expression, value) => {
    await wait(`!!(${expression}) && !(${expression}).disabled`);
    await evaluate(`(() => {
      const control = ${expression};
      control.value = ${JSON.stringify(value)};
      control.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
  };
  const choose = (name, value) => select(`document.querySelector(${JSON.stringify(`[aria-label="${name}"]`)})`, value);
  const removed = '.chain-sequence-panel :is(select, textarea, input, .cs-source, .cs-mutation-notes, .cs-numbering, .cs-numbering-actions, .cs-junction)';
  const verifyReadOnly = async () => {
    assert.equal(await evaluate(`document.querySelectorAll(${JSON.stringify(removed)}).length`), 0);
    assert.doesNotMatch(await evaluate("document.querySelector('.chain-sequence-panel').textContent"), /Supplied ASEQ|Numbering verified against ASEQ/);
  };
  await request('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  await request('Page.navigate', { url: base.href });
  const confirmSession = async () => {
    await wait("!!document.querySelector('.confirm-dialog[open] :is(.primary,.danger)')");
    await evaluate("document.querySelector('.confirm-dialog[open] :is(.primary,.danger)').click()");
  };
  await wait(`!!document.querySelector('[aria-label="AbML source"]')`);
  const pdfPath = join(directory, 'multiab-chains.pdf');
  const loadProject = async (abml, domainMetadata, name = 'fixture.json') => {
    const project = JSON.stringify({ format: 'MultiAb session', version: 1, abml, domainMetadata });
    await evaluate(`(() => {
      const files = new DataTransfer();
      files.items.add(new File([${JSON.stringify(project)}],
        ${JSON.stringify(name)}, { type: 'application/json' }));
      document.querySelector('.viewport').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: files }));
    })()`);
    await confirmSession();
    await wait(`document.querySelector('.toast-message')?.textContent.includes(${JSON.stringify(`Loaded ${name}`)})`);
  };

  // docs/feature-map.md#构型导出的备注与突变标签
  async function verifyDiagramExports() {
    const note = 'Retained project note';
    const exportAbml = `CH3*(1)[NOTE:${note}][MOD:ENHANCEFCRN,NOTE:LS]|VHH.a(2)[ANTI:抗原A]\nASEQ(1)=LLSRF; ASEQ(2)=AC;`;
    const exportPins = { c0d0: { x: -15, y: 20 } };
    const residues = [[405, 'F', 'L'], [428, 'M', 'L'], [434, 'N', 'S'], [435, 'H', 'R'], [436, 'Y', 'F']]
      .map(([eu, reference, observed], i) => ({ domain_position: i + 1, eu, reference, observed, name: `${reference}${eu}${observed}` }));
    const hash = value => createHash('sha256').update(value).digest('hex');
    const exportProject = { format: 'MultiAb session', version: 1, abml: exportAbml, specificityDisplay: 'antigen', pins: exportPins, domainAnnotations: [{
      domain_id: 1, domain_type: 'CH3', eu: { scheme: 'EU', reference: 'P01857', aseq_sha256: hash('LLSRF'), reference_sha256: hash('FMNHY'),
        residues, substitutions: residues, deletions: [], unnumbered: 0, presets: ['LS', 'cFAE-F405L', 'RF'] },
    }] };
    const dropExport = (svg) => evaluate(`(() => {
      const files = new DataTransfer();
      files.items.add(new File([${JSON.stringify(svg)}], 'export-regression.json', { type: 'application/json' }));
      document.querySelector('.viewport').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: files }));
    })()`);
    await dropExport(JSON.stringify(exportProject));
    await confirmSession();
    await wait(`document.querySelector('.diagram [data-domain-comments]')?.dataset.domainComments.includes(${JSON.stringify(note)})`);
    await click('Export session');
    const svgPath = join(directory, await sessionDownload(directory, until));
    const exported = await until(() => readFile(svgPath, 'utf8'), 'session with Comments enabled');
    assert.ok(JSON.parse(exported).editor.abml.includes(note));
    assert.equal(JSON.parse(exported).editor.specificityDisplay, 'antigen');
    await unlink(svgPath);
    await evaluate(`Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async ([item]) => {
      const png = await item.getType('image/png');
      const prefix = new Uint8Array(await png.slice(0, 8).arrayBuffer());
      window.exportClipboardHeader = Array.from(prefix, byte => byte.toString(16).padStart(2, '0')).join('');
      delete navigator.clipboard.write;
    }})`);
    await click('Copy diagram image');
    assert.equal(await wait('window.exportClipboardHeader'), '89504e470d0a1a0a');
    await input(sourceField, 'VHH');
    await wait(`document.querySelectorAll('.diagram [data-node]').length === 1`);
    await dropExport(exported);
    await confirmSession();
    await wait(`document.querySelector('.diagram [data-domain-comments]')?.dataset.domainComments.includes(${JSON.stringify(note)})`);
    assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1')).pins"), exportPins);
    await click('Sequences');
    await click('Download PDF');
    const exportSequencePdf = await until(() => readFile(pdfPath), 'sequence PDF with dense CH labels');
    assert.ok((exportSequencePdf.toString('latin1').match(/BaseFont \/DiagramSans/g)??[]).length>=2);
    assert.match(exportSequencePdf.toString('latin1'),/BaseFont \/NotoSansSC/);
    for (const n of [1, 2]) {
      assert.ok(pdfText(pdfPath).includes(`Chain ${n}`));
      assert.equal(await evaluate(`document.querySelector('.diagram [data-chain-label="${n}"]').getAttribute('font-size')`), '18');
    }
    for (const name of ['LS', 'cFAE F405L', 'RF']) {
      assert.ok(pdfText(pdfPath).replace(/\s/g,'').includes(name.replace(/\s/g,'')),name);
      assert.equal(await evaluate(`document.querySelectorAll('.diagram [data-mutation-label="${name}"]').length`), 1);
    }
    await unlink(pdfPath);
    if (process.env.MULTIAB_TEST_DIAGRAM_SEQUENCE_PDF) await writeFile(process.env.MULTIAB_TEST_DIAGRAM_SEQUENCE_PDF, exportSequencePdf);
    const antigenPdf = join(directory, 'antigen-chains.pdf');
    await writeFile(antigenPdf, exportSequencePdf);
    assert.match(pdfText(antigenPdf).replace(/\s+/g, ''), /抗原A/, 'the sequence PDF diagram preserves the selected antigen label');
    await click('Sequences');
  }
  await verifyDiagramExports();

  await input('[aria-label="AbML source"]', 'VH-CH1-H-CH2-CH3|VL-CL|VL-CH1|VH-CL|VHH-L[LENGTH:3]-VHH');
  await click('Sequences');
  await wait(`document.querySelectorAll('.cs-sequence').length === 14`);
  assert.equal(await evaluate(`document.querySelectorAll('.cs-chain').length`), 5);
  assert.equal(await evaluate(`${button('Download FASTA')}.disabled`), false);
  const lightSource = 'VL(1)-CL(2)';
  await loadProject(lightSource, { 1: { lightType: 'kappa' }, 2: { lightType: 'lambda' } }, 'light-mismatch.json');
  const mismatchText = await wait(`document.querySelector('.cs-warning')?.textContent.match(/^Light type mismatch.*/)?.[0]`);
  await click('Download PDF');
  await until(async () => (await readdir(directory)).includes('multiab-chains.pdf'), 'PDF for a chain with a domain warning');
  const warningPdf = pdfText(pdfPath).replace(/\s+/g, ' ');
  assert.ok(!warningPdf.includes(mismatchText), 'Light-type review stays in the editor');
  verifyCompactPdf(warningPdf);
  const lightCdrChannels = await evaluate(`getComputedStyle(document.querySelector('.app')).getPropertyValue('--warning-soft').trim().slice(1).match(/../g).map(value => parseInt(value, 16))`);
  for (const section of chainSections(pdfStructure(await readFile(pdfPath)).contents)) {
    verifyCdr(section, lightCdrChannels, [30, 41, 51]);
    assert.doesNotMatch(section, /^0\.541 0\.282 0\. rg$/m, 'CDR no longer uses amber text');
  }
  await unlink(pdfPath);
  // docs/feature-map.md#分子名称与单分子导出
  const nameInput = '.toolbar-name-input';
  const setName = async (name) => {
    await evaluate(`(() => {
      const field = document.querySelector('${nameInput}');
      field.focus();
      field.select();
    })()`);
    if (name) await request('Input.insertText', { text: name });
    else await request('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
    await wait(`document.activeElement === document.querySelector('${nameInput}') && document.activeElement.value === ${JSON.stringify(name)}`);
    await evaluate(`document.querySelector('${nameInput}').blur()`);
    await wait(`(JSON.parse(localStorage.getItem('multiab.editor.v1')).moleculeName ?? '') === ${JSON.stringify(name)}`);
  };
  const moleculeName = '候选分子 / A&B';
  const nameStem = '候选分子 - A&B-chains';
  await setName(moleculeName);
  await click('Download FASTA');
  const namedFastaPath = join(directory, `${nameStem}.fasta`);
  const allNamed = await until(() => readFile(namedFastaPath, 'utf8'), 'all-chain FASTA with molecule name');
  assert.match(allNamed, /^>chain_1 TEMPLATE molecule=候选分子 \/ A&B\n/);
  await unlink(namedFastaPath);
  await click('Download PDF');
  const namedPdfPath = join(directory, `${nameStem}.pdf`);
  await until(() => readFile(namedPdfPath), 'named chain PDF');
  assert.match(pdfText(namedPdfPath), /候选分子 \/ A&B\s+Format/);
  assert.equal(pdfTitle(namedPdfPath), moleculeName);
  await setName('');
  await verifyReadOnly();
  assert.equal(await evaluate(`${button('IMGT')}.getAttribute('aria-pressed')`), 'true');
  await click('Select CL(2) in chain 1');
  await click('Info');
  const lightType = `[...document.querySelectorAll('[role="tabpanel"]:not([hidden]) label')].find(label => label.textContent.startsWith('Light chain type'))?.querySelector('select')`;
  assert.equal(await evaluate(`!!${lightType}`), false);
  const lambda = await hover(residue(row('Select CL(2) in chain 1'), 0));
  assert.match(lambda, /CL\(2\) · Domain 1 · Chain 1, residue \d+.*IMGT [\d.]+Kabat 10[78][A-Z]?/);
  await loadProject(lightSource, { 1: { lightType: 'kappa' }, 2: { lightType: 'kappa' } }, 'light-match.json');
  await wait("!document.querySelector('.cs-warning')");
  const constantSite = residue(row('Select CL(2) in chain 1'), 0);
  await evaluate(`(${constantSite}).scrollIntoView({ block: 'center' })`);
  const siteCenter = await evaluate(`(() => {
    const rect = (${constantSite}).getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  await request('Input.dispatchMouseEvent', { type: 'mouseMoved', ...siteCenter });
  assert.match(await wait(tooltipText), /IMGT [\d.]+EU 108/);
  assert.equal(await evaluate(`(() => {
    const tooltips = document.querySelectorAll('.cs-residue-tooltip');
    const rect = tooltips[0].getBoundingClientRect();
    return tooltips.length === 1 && rect.top >= 0 && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight;
  })()`), true);
  await click('Select VL(1) in chain 1');
  assert.equal(await evaluate(`!!${lightType}`), false);
  const crossed = 'VH(1:3)-CL(2:4)|VL(3:1)-CH1(4:2)';
  await loadProject(crossed, { 2: { lightType: 'lambda' }, 3: { lightType: 'kappa' } }, 'crossed.json');
  const crossedNote = `[...document.querySelectorAll('.chain-sequence-panel .hint')].some(note => note.textContent.includes('Light chain design note: VL(3) on chain 2 is kappa'))`;
  await wait(crossedNote);
  await input('[aria-label="AbML source"]', crossed.replace('VL(3:1)', 'VL(3)'));
  await wait(`!(${crossedNote})`);
  await loadProject('VH(1)-CH1(2)|VHH(3) ASEQ(3)=GGGG;', { 2: { subclass: 'IgA' } }, 'unresolved.json');
  await wait(`document.querySelector('.cs-warning')?.textContent.includes('chain 1, CH1')`);
  assert.equal(await evaluate(`${button('Download FASTA')}.disabled`), true);
  const firstConstant = residue(row('Select CH1(2) in chain 1'), 0);
  for (const [subclass, first] of [['IgG1', 'A'], ['IgG1(REM)', 'A'], ['IgG4', 'A']]) {
    await loadProject('VH(1)-CH1(2)|VHH(3)\nASEQ(1)=ACDEFGHIK;\nASEQ(3)=GGGG;', { 2: { subclass } }, `${subclass}.json`);
    await hover(firstConstant, new RegExp(`^${first} CH1.*IMGT [\\d.]+EU 118.*reference template`));
  }
  const chains = await evaluate(`[...document.querySelectorAll('.cs-chain')].map(c => [...c.querySelectorAll('.cs-sequence code')].map(n => n.textContent).join(''))`);
  assert.ok(chains[0].startsWith('ACDEFGHIK'));
  assert.equal(chains[0].length, 107);
  assert.equal(chains[1], 'GGGG');
  const templateBadges = () => evaluate(`[...document.querySelectorAll('.cs-chain > header')].map(header => {
    const warning = header.querySelector('h3 > .cs-template-warning');
    return [header.querySelector('.cs-template-label')?.textContent ?? null, warning?.getAttribute('aria-label') ?? null,
      warning?.getAttribute('data-hint') === warning?.getAttribute('aria-label') && warning?.tabIndex === 0 && !warning?.hasAttribute('title') && !!warning?.querySelector('svg')];
  })`);
  const englishWarning = /^Template assembly includes reference, framework, or unresolved placeholder residues/;
  const badges = await templateBadges();
  assert.equal(badges[0][0], 'Template assembly');
  assert.match(badges[0][1], englishWarning);
  assert.equal(badges[0][2], true);
  assert.deepEqual(badges[1], [null, null, false]);
  await request('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await evaluate("document.querySelector('.cs-template-warning').focus()");
  await wait("[...document.querySelectorAll('.button-hint:popover-open')].some(hint => hint.textContent.startsWith('Template assembly includes'))");

  await click('Switch to Chinese');
  await wait("document.querySelector('.cs-template-label')?.textContent === '模板组装'");
  assert.match((await templateBadges())[0][1], /^模板组装包含参考模板、框架模板或未解析的占位残基/);
  await click('切换至 English');
  await wait("document.querySelector('.cs-template-label')?.textContent === 'Template assembly'");
  await click('Download FASTA');
  await click('Download PDF');
  for (const ext of ['fasta', 'pdf']) {
    await until(async () => (await readdir(directory)).includes(`multiab-chains.${ext}`), `${ext} download`);
  }
  const fasta = await readFile(join(directory, 'multiab-chains.fasta'), 'utf8');
  assert.match(fasta, /^>chain_1 TEMPLATE\n/);
  assert.match(fasta, /\n>chain_2\n/);
  assert.deepEqual(fasta.trim().split(/^>.*\n/gm).slice(1).map(s => s.replace(/\s/g, '')), chains);
  const text = pdfText(join(directory, 'multiab-chains.pdf'));
  const fullLength = [...text.matchAll(/Full-length sequence\s+([A-Z\s]+?)\s+Domain details/g)];
  assert.deepEqual(fullLength.map(([, sequence]) => sequence.replace(/\s/g, '')), chains);
  assert.match(text, /Chain 1\s+107 aa \/ Template assembly/);
  assert.match(text, /VH\(1\) \/ Residues 1-9 \/ 9 aa/);
  assert.match(text, /CH1\(2\) \/ Residues 10-107 \/ 98 aa/);
  const firstDomains = /VH\(1\) \/ Residues 1-9 \/ 9 aa\s+([A-Z\s]+?)\s+CH1\(2\) \/ Residues 10-107 \/ 98 aa\s+([A-Z\s]+?)\s+Chain 2/.exec(text);
  assert.ok(firstDomains, 'Domain headings are followed directly by their sequences');
  assert.deepEqual(firstDomains.slice(1).map(sequence => sequence.replace(/\s/g, '')), [chains[0].slice(0, 9), chains[0].slice(9)]);
  assert.match(text, /Chain 2\s+4 aa/);
  assert.doesNotMatch(text, /Supplied sequence|ASEQ:|\(continued\)/);
  const { contents: allContent } = pdfStructure(await readFile(join(directory, 'multiab-chains.pdf')));
  const content = allContent.join('\n');
  const secondTitle = content.lastIndexOf('(Chain 2) Tj');
  const templateChain = content.slice(0, secondTitle), suppliedChain = content.slice(secondTitle);
  const firstTitle = templateChain.lastIndexOf('(Chain 1) Tj');
  const beforeChainTitle = templateChain.slice(0, firstTitle), afterChainTitle = templateChain.slice(firstTitle);
  const [beforeFullLength, templateResidues] = afterChainTitle.split('(Full-length sequence) Tj');
  assert.equal(countTemplateWarnings(beforeChainTitle), 1);
  assert.equal(countTemplateWarnings(beforeFullLength), 1);
  assert.equal(countTemplateWarnings(templateResidues), 0);
  assert.equal(countTemplateWarnings(suppliedChain), 0);
  verifyCompactPdf(text);
  await unlink(join(directory, 'multiab-chains.pdf'));
  await unlink(join(directory, 'multiab-chains.fasta'));
  await evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(sourceField)});
    field.select();
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'H(1)-CH2(2)-CH3(3)');
    field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  })()`);
  await click('Modification');
  await click('Select CH3(3) in chain 1');
  await loadProject('H(1)-CH2(2)-CH3>(3)[NOTE:KIH-knob]', {1:{subclass:'IgG4'},2:{subclass:'IgG4'},
    3:{subclass:'IgG4',fcEdits:[{preset:'KIH-knob',subclass:'IgG4',mode:'ref',fromChars:'T',owned:[0],annotation:true}]}},'fc4.json');
  await click('Select CH3(3) in chain 1');
  await click('Modification');
  const preset = name => `[data-fc-action="${name}"]`;
  for (const name of ['S228P', 'YTE', 'N297A']) {
    if (name !== 'N297A') await click(`Select ${name === 'S228P' ? 'H(1)' : name === 'YTE' ? 'CH2(2)' : 'CH3(3)'} in chain 1`);
    const selector = preset(name);
    await wait(`document.querySelector('${selector}')?.disabled === false`);
    await evaluate(`document.querySelector('${selector}').click()`);
  }
  await click('Select CH3(3) in chain 1');
  const highlights = await evaluate(`[...document.querySelectorAll('.cs-residue-change')].map(n => [n.dataset.category, n.textContent])`);
  assert.deepEqual(highlights, [['other', 'P'], ['fcrn', 'Y'], ['fcrn', 'T'], ['fcrn', 'E'], ['effector', 'A'], ['kih', 'W']]);
  const mutatedHinge = await hover(`document.querySelector('.cs-residue-change[data-category="other"]')`);
  assert.match(mutatedHinge, /IMGT H\d+EU 228.*Others.*S228P.*S → P · engineered/);
  await click('Help & Legend');
  await wait("document.querySelector('.help-dialog')?.matches(':modal')");
  const categories = await evaluate(`[...document.querySelectorAll('.help-dialog .cs-color-help li')].map(li => li.textContent)`);
  assert.deepEqual(categories, ['Disulfide', 'FcRn', 'Effector function', 'KiH / Heterodimerization', 'Others']);
  const browserSwatches = await evaluate(`[...document.querySelectorAll('.help-dialog .cs-color-help li')].map(li => ({
    label: li.textContent, channels: getComputedStyle(li.querySelector('i')).backgroundColor.match(/\\d+/g).map(Number),
  }))`);
  await click('Close help');
  await wait("!document.querySelector('.help-dialog')");
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.fc-mutation-group[data-category] > summary')].map(summary => summary.textContent)`), categories.filter(label=>label!=='Effector function'));
  const beforeDeletion = await evaluate(`[...document.querySelectorAll('.cs-sequence code')].map(n => n.textContent).join('')`);
  const review = 'details:has(summary)';
  const engineering = `[...document.querySelectorAll('${review}')].find(element => element.querySelector('summary').textContent.startsWith('Engineering review'))`;
  assert.equal(await evaluate("document.querySelectorAll('.cs-numbering').length"), 0);
  const templateReview = await evaluate(`${engineering}?.textContent ?? ''`);
  assert.equal(await evaluate(`${engineering}.querySelectorAll('details').length`), 0);
  // Only warning-level review items are listed; informational notes (S228P, YTE) are no longer shown.
  assert.match(templateReview, /^Engineering review \(2\)/);
  assert.match(templateReview, /additional cysteine without a mapped bond/);
  assert.doesNotMatch(templateReview, /Engineering notes|EU P228|YTE/);
  const deletion = preset('K447del');
  await wait(`document.querySelector('${deletion}')?.disabled === false`);
  await evaluate(`document.querySelector('${deletion}').click()`);
  const terminal = await hover(`${row('Select CH3(3) in chain 1 · Modified')}.querySelector('.cs-residue:last-child')`);
  assert.match(terminal, /EU 446.*Others.*K447del.*K → — · engineered · deletion/);
  await verifyReadOnly();
  await click('Download FASTA');
  await until(async () => (await readdir(directory)).includes('multiab-chains.fasta'), 'FASTA without terminal lysine');
  const afterDeletion = (await readFile(join(directory, 'multiab-chains.fasta'), 'utf8')).trim().split('\n').slice(1).join('');
  assert.ok(beforeDeletion.endsWith('K'));
  assert.equal(afterDeletion, beforeDeletion.slice(0, -1));
  await click('Download PDF');
  await until(async () => (await readdir(directory)).includes('multiab-chains.pdf'), 'colored PDF download');
  const editedPath = join(directory, 'multiab-chains.pdf');
  const edited = pdfText(editedPath).replace(/\s+/g, ' ').replace(/MultiAb \/ Chain sequences \d+ /g, '');
  assert.match(edited, /Bold colored text marks mutated residues: Disulfide FcRn Effector function KiH \/ Heterodimerization Others/);
  const { contents, outline: editedOutline } = pdfStructure(await readFile(editedPath));
  assert.deepEqual(editedOutline.map(({ title }) => title), ['Format', 'Chain 1', 'Sequence guide','AbML']);
  const swatchFills = contents.flatMap(page => [...page.matchAll(/^([\d.]+ [\d.]+ [\d.]+) rg\n[\d.]+ [\d.]+ 7\. -7\. re\nf$/gm)]
    .map(([, fill]) => fill));
  assert.equal(swatchFills.length, 6);
  assert.ok(matchesRgb(swatchFills[0], lightCdrChannels), 'CDR guide swatch matches the light warning token');
  browserSwatches.forEach(({ label, channels }, i) => {
    assert.ok(matchesRgb(swatchFills[i + 1], channels), `PDF color for ${label} matches browser legend`);
  });
  for (const section of chainSections(contents)) {
    const coloredResidues = [...section.matchAll(/^([\d.]+ [\d.]+ [\d.]+) rg\n[^\n]+ Td\n\(([A-Z])\) Tj\nET$/gm)];
    for (const [label, residue] of [['Others', 'P'], ['FcRn', 'Y'], ['FcRn', 'T'], ['FcRn', 'E'], ['Effector function', 'A'], ['KiH / Heterodimerization', 'W']]) {
      const { channels } = browserSwatches[categories.indexOf(label)];
      assert.ok(coloredResidues.some(([, color, text]) => text === residue && matchesRgb(color, channels)), `PDF residue ${residue} uses the ${label} legend color`);
    }
  }
  verifyCompactPdf(edited);
  assert.doesNotMatch(edited, /\[IGG4-HINGE\]|\[FCRN-DESIGN\]/);
  assert.match(edited, /H\(1\) \/ Residues \d+-\d+ \/ \d+ aa [A-Z\s]+ Mutations: S228P \(EU\) CH2\(2\)/);
  assert.match(edited, /CH2\(2\) \/ Residues \d+-\d+ \/ \d+ aa [A-Z\s]+ Mutations: YTE \(M252Y\/S254T\/T256E, EU\); N297A \(EU\) CH3\(3\)/);
  assert.match(edited, /CH3\(3\) \/ Residues \d+-\d+ \/ \d+ aa [A-Z\s]+ Mutations: K447del \(EU\); KIH knob \(T366W, EU\) Sequence guide/);
  assert.equal(chainSections(contents).join('\n').match(/\bK447del\b/g)?.length, 1);
  await unlink(join(directory, 'multiab-chains.fasta'));
  await unlink(join(directory, 'multiab-chains.pdf'));
  await input('[aria-label="AbML source"]', 'VHH(1)|VHH(2)|X(3)|VHH(4)|VHH(5)\nASEQ(1)=ACDE;\nASEQ(2)=FGHI;\nASEQ(3)=ACDE;\nASEQ(4)=ACDF;');
  await wait(`document.querySelectorAll('.cs-chain').length === 5`);
  const verifyKeyboardResidues = async () => {
    assert.equal(await evaluate("document.querySelectorAll('.cs-sequence code:first-child')[0].querySelectorAll('[tabindex=\"0\"]').length"), 1);
    await evaluate("document.querySelector('.cs-residue').focus()");
    await request('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await wait("document.activeElement.dataset.residue === '1' && !!document.querySelector('.cs-residue-tooltip')");
    await request('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', windowsVirtualKeyCode: 27 });
    await wait("!document.querySelector('.cs-residue-tooltip')");
  };
  await verifyKeyboardResidues();
  await click('Unique');
  await wait(`document.querySelectorAll('.cs-unique-chain').length === 4`);
  await verifyKeyboardResidues();
  for (const field of ['textContent', 'ariaLabel']) {
    const heading = await evaluate(`document.querySelector('.cs-unique-chain').${field}`);
    assert.match(heading, /4 aa \/ Chains 1, 3 \/ 2 copies/);
    assert.doesNotMatch(heading, /Supplied sequence/);
  }
  assert.equal(await evaluate(`document.querySelectorAll('.cs-unique-chain button[aria-label^="Copy unique sequence"]').length`), 4);
  const uniqueBadges = await templateBadges();
  assert.deepEqual(uniqueBadges.slice(0, 3), Array.from({ length: 3 }, () => [null, null, false]));
  assert.equal(uniqueBadges[3][0], 'Template assembly');
  assert.match(uniqueBadges[3][1], englishWarning);
  await request('Browser.grantPermissions', { origin: base.origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
  await request('Page.bringToFront');
  await request('Emulation.setFocusEmulationEnabled', { enabled: true });
  const copyCenter = await evaluate(`(() => {
    const control = document.querySelector('[aria-label="Copy unique sequence 1"]');
    control.scrollIntoView({ block: 'center' });
    const rect = control.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  await request('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...copyCenter });
  await request('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...copyCenter });
  const clipboardResult = await until(() => evaluate(`document.querySelector('.cs-copy-sequence')?.textContent === 'Copied' && 'Copied'`), 'clipboard result');
  assert.equal(clipboardResult, 'Copied');
  assert.equal(await evaluate('navigator.clipboard.readText()'), 'ACDE');
  await click('Download FASTA');
  await click('Download PDF');
  for (const ext of ['fasta', 'pdf']) await until(async () => (await readdir(directory)).includes(`multiab-chains.${ext}`), `unique ${ext} download`);
  const uniqueFasta = await readFile(join(directory, 'multiab-chains.fasta'), 'utf8');
  assert.match(uniqueFasta, /^>unique_1 copies=2 chains=1,3 note=domain-boundaries-differ\nACDE\n>unique_2 copies=1 chains=2\nFGHI\n>unique_3 copies=1 chains=4\nACDF\n>unique_4 copies=1 chains=5 TEMPLATE\n/);
  const uniquePdf = pdfText(join(directory, 'multiab-chains.pdf'));
  assert.match(uniquePdf, /Unique 1\s+4 aa \/ Chains 1, 3 \/ 2 copies/);
  assert.match(uniquePdf.replace(/\s+/g, ' '), /Unique 1: These chains have different domain boundaries or types\..*? Full-length sequence/);
  assert.doesNotMatch(uniquePdf, /Chain 3\s+4 aa/);
  const { contents: uniqueContent } = pdfStructure(await readFile(join(directory, 'multiab-chains.pdf')));
  const [uniqueOverview, uniqueTemplate] = uniqueContent.join('\n').split('(Unique 3) Tj');
  assert.equal(countTemplateWarnings(uniqueOverview), 0);
  assert.equal(countTemplateWarnings(uniqueTemplate), 2);
  verifyCompactPdf(uniquePdf);
  await setName(moleculeName);
  await click('Download FASTA');
  const namedUnique = await until(() => readFile(namedFastaPath, 'utf8'), 'unique-chain FASTA with molecule name');
  assert.equal(namedUnique, uniqueFasta.replace(/^>.*$/gm, '$& molecule=候选分子 / A&B'));
  await setName('');
  await click('Sequences');
  await click('Sequences');
  assert.equal(await evaluate(`${button('Unique')}.getAttribute('aria-pressed')`), 'true');
  await request('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  assert.equal(await evaluate('document.documentElement.scrollWidth === window.innerWidth'), true);
  await click('All chains');
  await wait(`document.querySelectorAll('.cs-chain').length === 5`);
  await request('Emulation.clearDeviceMetricsOverride');
  const numberedAbml = 'X(3)-VH(1:2)|VL(2:1)\nASEQ(3)=GG;\nASEQ(1)=CG;\nASEQ(2)=AC;';
  const legacyNote = '[NOTE:@MultiAb:variableNumbering=v1:Kabat:Legacy:CG:1 44 C,2 44A G]';
  const vh = 'Select VH(1) in chain 1';
  const heavy = row(vh);
  const light = row('Select VL(2) in chain 2');
  const staleHeavy = `${heavy}?.querySelector('.cs-warning')?.textContent.includes('numbering is stale')`;
  const heavySite = residue(heavy, 1), lightSite = residue(light, 1);
  const waitLabels = hover;
  const evidence = (domain_id, domain_type, aseq, scheme, unnumbered, sites) => ({
    domain_id, domain_type,
    variable_numbering: [{
      scheme, source: 'ANARCI', source_version: 'fixture', aseq_sha256: createHash('sha256').update(aseq).digest('hex'), unnumbered,
      residues: sites.map(([domain_position, position, insertion, observed]) => ({ domain_position, position, insertion, observed })),
    }],
  });
  const originalHeavy = evidence(1, 'VH', 'CG', 'Kabat', 0, [[1, 44, '', 'C'], [2, 44, 'A', 'G']]);
  originalHeavy.variable_numbering.push(...evidence(1, 'VH', 'CG', 'IMGT', 0, [[1, 38, '', 'C'], [2, 48, '', 'G']]).variable_numbering);
  const originalLight = evidence(2, 'VL', 'AC', 'Kabat', 1, [[2, 100, '', 'C']]);
  const refreshedHeavy = evidence(1, 'VH', 'CA', 'Kabat', 0, [[1, 44, '', 'C'], [2, 44, 'A', 'A']]);
  const annotationUrl = 'http://127.0.0.1:8274/v1/annotate';
  const fixtureMolecule = { id: 'Numbering fixture', abml: numberedAbml, pending: [], specificity_note: '', domain_annotations: [originalHeavy, originalLight] };
  await evaluate(`(() => {
    const originalFetch = window.fetch;
    const mock = window.numberingService = { requests: [], offline: false, hold: false };
    mock.restore = () => { window.fetch = originalFetch; };
    window.fetch = async (url, options) => {
      if (String(url) !== ${JSON.stringify(annotationUrl)}) return originalFetch(url, options);
      const body = JSON.parse(options.body);
      mock.requests.push({ method: options.method, body });
      if (mock.offline) throw new TypeError('Numbering service is offline');
      if (body.format === 'fasta') return Response.json({ molecules: [${JSON.stringify(fixtureMolecule)}] });
      if (mock.hold) {
        mock.signal = options.signal;
        await new Promise(resolve => { mock.release = resolve; });
      }
      return Response.json({ domain_annotation: ${JSON.stringify(refreshedHeavy)} });
    };
  })()`);
  const requests = () => evaluate('window.numberingService.requests');
  await input(sourceField, numberedAbml.replace('VH(1:2)', `VH(1:2)${legacyNote}`));
  await wait(`!document.querySelector('[aria-label="AbML source"]').value.includes('@MultiAb:')`);
  assert.match(await hover(heavySite), /Kabat —IMGT —/);
  assert.match(await hover(lightSite), /Kabat —IMGT —/);
  await verifyReadOnly();
  assert.deepEqual(await requests(), []);

  await click('Start from sequences');
  await input('dialog input[type=url]', annotationUrl);
  await input('dialog [aria-label="Chain 1 sequence"]', 'GGCG');
  await click('Add chain');
  await input('dialog [aria-label="Chain 2 sequence"]', 'AC');
  await click('Annotate sequences');
  await click('Load into Editor');
  const heavyLabels = /G VH\(1\) · Domain 2 · Chain 1, residue 4.*FR2Kabat 44AIMGT 48.*backend annotation/;
  const lightLabels = /C VL\(2\) · Domain 2 · Chain 2, residue 2.*Kabat 100IMGT —/;
  const importRequest = { method: 'POST', body: { format: 'fasta', text: '>Chain 1\nGGCG\n>Chain 2\nAC' } };
  assert.deepEqual(await requests(), [importRequest]);
  await waitLabels(heavySite, heavyLabels);
  await waitLabels(lightSite, lightLabels);
  const firstHeavy = residue(heavy, 0);
  assert.equal(await evaluate(`${firstHeavy}.dataset.region`), 'CDR1');
  const regionBackground = site => evaluate(`getComputedStyle(${site}).backgroundColor`);
  assert.notEqual(await regionBackground(firstHeavy), 'rgba(0, 0, 0, 0)');
  assert.equal(await regionBackground(heavySite), 'rgba(0, 0, 0, 0)');
  assert.match(await hover(firstHeavy), /CDR1Kabat 44IMGT 38/);
  await click('Kabat');
  assert.equal(await evaluate(`${button('Kabat')}.getAttribute('aria-pressed')`), 'true');
  await wait(`${firstHeavy}?.dataset.region === 'FR2'`);
  assert.equal(await regionBackground(firstHeavy), 'rgba(0, 0, 0, 0)');
  assert.match(await hover(firstHeavy), /FR2Kabat 44IMGT 38/);
  await click('IMGT');
  await wait(`${firstHeavy}?.dataset.region === 'CDR1'`);
  await verifyReadOnly();

  await input(sourceField, numberedAbml.replace('VH(1:2)|VL(2:1)', 'VH(1)[NOTE:Review]|VL(2)'));
  await waitLabels(heavySite, heavyLabels);
  await waitLabels(lightSite, lightLabels);
  await click('Undo');
  await waitLabels(heavySite, heavyLabels);
  await waitLabels(lightSite, lightLabels);

  const moveDomain = async node => {
    const location = () => evaluate(`(() => {
      const rect = document.querySelector('.diagram [data-node="${node}"] [data-glyph]').getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    const point = await location();
    const moved = { x: point.x + 28, y: point.y + 12 };
    await request('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
    await request('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, ...moved });
    await request('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...moved });
    await until(async () => Math.abs((await location()).x - point.x) > 10, `moved ${node}`);
  };
  await click('Fit diagram');
  await moveDomain('c0d1');
  await waitLabels(heavySite, heavyLabels);
  await waitLabels(lightSite, lightLabels);
  assert.deepEqual(await requests(), [importRequest]);

  await input(sourceField, numberedAbml.replace('VH(1:2)', 'VH*(1:2)[MOD:DISULFIDE,NOTE:DSFV-H44C]'));
  // dsFv review notes are informational and no longer shown in Sequences; engineering-review.test.ts covers their text.
  await waitLabels(heavySite, heavyLabels);
  assert.deepEqual(await requests(), [importRequest]);
  await click(vh);
  await click('Info');
  const replaceHeavy = async value => {
    await input(sourceField, `${await sourceValue()}\nASEQ(3)=GG;\nASEQ(1)=${value};\nASEQ(2)=AC;`);
    await wait(staleHeavy);
    await waitLabels(heavySite, /Kabat —IMGT —/);
    await waitLabels(lightSite, lightLabels);
  };
  await replaceHeavy('CA');
  assert.deepEqual(await requests(), [importRequest]);
  await evaluate('window.numberingService.hold = true');
  await click('Numbering unavailable · Retry');
  await wait('!!window.numberingService.release');
  const refreshRequest = { method: 'POST', body: { format: 'domain', domain_id: 1, domain_type: 'VH', aseq: 'CA' } };
  assert.deepEqual(await requests(), [importRequest, refreshRequest]);
  await replaceHeavy('CC');
  assert.equal(await evaluate('window.numberingService.signal.aborted'), true);
  await evaluate("window.numberingService.hold = false; window.numberingService.release()");
  assert.doesNotMatch(await evaluate(`document.querySelector(${JSON.stringify(sourceField)}).value`), /ASEQ\(/);
  assert.ok((await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1'))?.sequences ?? []")).some(({ id, value }) => id === 1 && value === 'CC'));
  await click('Undo');
  await wait(staleHeavy);
  await waitLabels(lightSite, lightLabels);
  await click(vh);
  await click('Numbering unavailable · Retry');
  await waitLabels(heavySite, /A VH\(1\) · Domain 2 · Chain 1, residue 4.*Kabat 44AIMGT —/);
  await waitLabels(lightSite, lightLabels);
  assert.deepEqual(await requests(), [importRequest, refreshRequest, refreshRequest]);
  await click('Undo');
  await wait(staleHeavy);
  await waitLabels(lightSite, lightLabels);
  await click('Undo');
  await waitLabels(heavySite, heavyLabels);
  await unlink(join(directory, 'multiab-chains.pdf'));
  await unlink(join(directory, 'multiab-chains.fasta'));
  await click('Download PDF');
  await click('Download FASTA');
  for (const ext of ['fasta', 'pdf']) await until(async () => (await readdir(directory)).includes(`multiab-chains.${ext}`), `numbered ${ext} download`);
  const numberingPdf = pdfText(join(directory, 'multiab-chains.pdf'));
  verifyCompactPdf(numberingPdf);
  assert.doesNotMatch(numberingPdf, /ANARCI\s+fixture/);
  assert.doesNotMatch(numberingPdf, /\[DSFV-SITES\]/);
  assert.match(numberingPdf, /Mutations: VH H44C \(Kabat\)/);
  assert.match(numberingPdf, /Mutations: VL L100C \(Kabat\)/);
  const numberingStructure = pdfStructure(await readFile(join(directory, 'multiab-chains.pdf')));
  assert.deepEqual(numberingStructure.outline.map(({ title }) => title), ['Format', 'Chain 1', 'Chain 2', 'Sequence guide','AbML']);
  for (const section of chainSections(numberingStructure.contents)) {
    verifyCdr(section, lightCdrChannels, browserSwatches[0].channels, 'C');
  }
  await click('Kabat');
  await unlink(pdfPath);
  await click('Download PDF');
  const kabatPdf = await until(async () => {
    const bytes = await readFile(pdfPath);
    return bytes.includes('%%EOF') && bytes;
  }, 'PDF with Kabat CDR regions');
  verifyCompactPdf(pdfText(pdfPath), 'Kabat');
  for (const section of chainSections(pdfStructure(kabatPdf).contents)) assert.doesNotMatch(section, /-12\. re\nf/);
  await click('IMGT');
  assert.equal(await readFile(join(directory, 'multiab-chains.fasta'), 'utf8'), '>chain_1\nGGCG\n>chain_2\nAC\n');
  await click('Export session');
  const projectPath = join(directory, await sessionDownload(directory, until));
  await until(async () => (await readdir(directory)).includes('multiab-session.json'), 'numbered session JSON');
  const project = await until(async () => { const value=await readFile(projectPath,'utf8'); JSON.parse(value); return value; },'complete session JSON');
  const saved = JSON.parse(project).editor;
  assert.equal(saved.format, 'MultiAb session');
  assert.equal(saved.version, 1);
  assert.doesNotMatch(saved.abml, /ASEQ\(/);
  assert.ok(saved.sequences.some(({ id, value }) => id === 1 && value === 'CG'));
  assert.deepEqual(saved.domainAnnotations, [originalHeavy, originalLight]);
  assert.doesNotMatch(saved.abml, /@MultiAb:variableNumbering|aseq_sha256|ANARCI/);
  await input(sourceField, 'VHH');
  await wait(`!(${heavy})`);
  await evaluate(`(() => {
    window.numberingService.offline = true;
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(project)}], 'numbered.json', { type: 'application/json' }));
    document.querySelector('.viewport').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: files }));
  })()`);
    await confirmSession();
  await waitLabels(heavySite, heavyLabels);
  await waitLabels(lightSite, lightLabels);
  await unlink(projectPath);
  await click('Export session');
  const reopenedProject = await until(() => readFile(projectPath, 'utf8'), 'reopened session export');
  await unlink(projectPath);
  assert.deepEqual(JSON.parse(reopenedProject).editor, saved);
  assert.deepEqual(await requests(), [importRequest, refreshRequest, refreshRequest]);
  await evaluate('window.numberingService.restore()');

  // A display-only fixture long enough to span both full-length and domain pages.
  await unlink(join(directory, 'multiab-chains.pdf'));
  const long = 'ACDEFGHIKLMNPQRSTVWY'.repeat(248);
  await input('[aria-label="AbML source"]', `X(1)-L(2)-VHH(3)|VL(4)\nASEQ(1)=${long};\nASEQ(2)=GSG;\nASEQ(3)=TTQA;\nASEQ(4)=MNPK;`);
  await wait(`!!document.querySelector('.diagram [data-linker="c0d0:c0d2"]')`);
  await click('Fit diagram');
  const linker = () => evaluate(`document.querySelector('.diagram [data-linker]').getAttribute('d')`);
  const originalLinker = await linker();
  const domain = await evaluate(`(() => {
    const shape = document.querySelector('.diagram [data-node=c0d2] [data-glyph]');
    const rect = shape.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  await request('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...domain });
  await request('Input.dispatchMouseEvent', { type: 'mouseMoved', buttons: 1, x: domain.x + 28, y: domain.y + 12 });
  await request('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x: domain.x + 28, y: domain.y + 12 });
  await until(async () => (await linker()) !== originalLinker, 'Linker follows moved VHH');
  assert.equal(await evaluate(`document.querySelectorAll('.diagram line').length`), 0);
  for (let i = 0; i < 6; i++) await click('Zoom in');
  await click('Download PDF');
  const multipagePath = join(directory, 'multiab-chains.pdf');
  const multipagePdf = await until(() => readFile(multipagePath), 'multipage sequence PDF');
  const multipage = pdfText(multipagePath);
  const fullSection = multipage.split('Full-length sequence')[1].split('Domain details')[0];
  const residues = fullSection.split(/\r?\n/).map(line => line.replace(/\s/g, '')).filter(line => /^[A-Z]+$/.test(line));
  assert.equal(residues.join(''), `${long}GSGTTQA`);
  assert.doesNotMatch(multipage, /\(continued\)/);
  assert.match(multipage, /L\(2\) \/ Residues 4961-4963 \/ 3 aa/);
  assert.match(multipage, /VHH\(3\) \/ Residues 4964-4967 \/ 4 aa/);
  const { format, outline } = pdfStructure(multipagePdf);
  const diagramText=multipage.split('Full-length sequence')[0];
  for(const label of ['Chain 1','Chain 2','VHH']) assert.ok(diagramText.includes(label), label);
  assert.match(format, /(?:-?\d+(?:\.\d*)?\s+){6}c\s+S\b/, 'Format includes a stroked vector curve for the Linker');
  assert.doesNotMatch(format, /\[5\.?\s+3\.?\] 0\.? d/, 'The Linker is no longer dashed');
  assert.deepEqual(outline.slice(0, 5).map(({ title }) => title), ['Format', 'Chain 1', 'Chain 2', 'Sequence guide','AbML']);
  const [overview, chain1, chain2] = outline;
  assert.equal(overview.page, 1);
  assert.equal(chain1.page, 1);
  const [full, details] = chain1.children;
  assert.deepEqual([full.title, details.title], ['Full-length sequence', 'Domain details']);
  assert.equal(full.page, chain1.page);
  assert.ok(full.top < chain1.top);
  assert.ok(details.page > full.page);
  assert.deepEqual(details.children.map(({ title }) => title), ['X(1)', 'L(2)', 'VHH(3)']);
  const [, linkerMark, vhhMark] = details.children;
  assert.equal(linkerMark.page, vhhMark.page);
  assert.ok(linkerMark.top > vhhMark.top);
  assert.ok(chain2.page >= vhhMark.page);
  assert.deepEqual(chain2.children.map(({ title }) => title), ['Full-length sequence', 'Domain details']);
  if (process.env.MULTIAB_TEST_CHAIN_PDF) await writeFile(process.env.MULTIAB_TEST_CHAIN_PDF, multipagePdf);
  console.log('Sequence PDF acceptance passed: two-chain vector Format after zoom and drag, exact 4,967 aa across pages, and same-page outline coordinates.');

  if (process.env.MULTIAB_REM_URL) {
    const endpoint = loopbackEndpoint(process.env.MULTIAB_REM_URL);
    // ENA Y14737 CH1–Fc. CH1 supplies EU R214 to distinguish the REM allotype.
    const sequence = 'ASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTQTYICNVNHKPSNTKVDKRV' +
      'EPKSCDKTHTCPPCPAPELLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREEQYNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKALPAPIEKTISKAKG' +
      'QPREPQVYTLPPSREEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPGK';
    await click('Start from sequences');
    await input('dialog input[type=url]', endpoint);
    await input('dialog .sequence-chains li textarea', sequence);
    await click('Annotate sequences');
    await click('Load into Editor');
    await click('Modification');
    await wait(`document.querySelector('.summary')?.textContent.includes('IgG1(REM)')`);
    if (await evaluate(`document.querySelector('[aria-label="Sequences"]')?.getAttribute('aria-expanded') === 'false'`)) {
      await click('Sequences');
    }
    await wait("document.querySelector('.cs-sequence code') !== null");
    assert.equal(await evaluate("[...document.querySelectorAll('.cs-sequence code')].map(el => el.textContent).join('')"), sequence);
    assert.equal(await evaluate("document.querySelectorAll('.cs-residue-change').length"), 0);
    assert.doesNotMatch(await sourceValue(), /@MultiAb:/);
    assert.equal(await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1')).domainMetadata[4].subclass"), 'IgG1(REM)');
    console.log('REM browser acceptance passed: real HMM annotation, reference choice, exact supplied residues and no false mutation highlights.');
  }
  // UniProt Ig-like 1 domains for P01876, P01871 and P01854, respectively.
  for (const [isotype, sequence] of [
    ['IgA', 'PKVFPLSLCSTQPDGNVVIACLVQGFFPQEPLSVTWSESGQGVTARNFPPSQDASGDLYTTSSQLTLPATQCLAGKSVTCHVKHYTNPSQDVT'],
    ['IgM', 'PTLFPLVSCENSPSDTSSVAVGCLAQDFLPDSITFSWKYKNNSDISSTRGFPSVLRGGKYAATSQVLLPSKDVMQGTDEHVVCKVQHPNGNKEKNVP'],
    ['IgE', 'PSVFPLTRCCKNIPSNATSVTLGCLATGYFPEPVMVTWDTGSLNGTTMTLPATTLTLSGHYATISLLTVSGAWAKQMFTCRVAHTPSSTDWVDNKTFS'],
  ]) {
    const source = 'VH(1)-CH1(2)-CH2(3)';
    await loadProject(source, { 2: { subclass: isotype }, 3: { subclass: isotype } }, `${isotype}.json`);
    if (await evaluate(`${button('Sequences')}.getAttribute('aria-expanded') === 'false'`)) await click('Sequences');
    await wait(`document.querySelector('.non-igg-banner')?.textContent.includes('${isotype}')`);
    const ch1 = row('Select CH1(2) in chain 1');
    await wait(`!!${ch1} && ${button('Download FASTA')}.disabled`);
    assert.equal(await evaluate(`${ch1}.querySelector('.cs-sequence code')?.textContent ?? ''`), '');
    await click('Export session');
    const svgPath = join(directory, await sessionDownload(directory, until));
    const svg = await until(() => readFile(svgPath, 'utf8'), `${isotype} session JSON`);
    await unlink(svgPath);
    await input(sourceField, 'VHH');
    await evaluate(`(() => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([${JSON.stringify(svg)}], 'isotype.json', {type: 'application/json'}));
      document.querySelector('.viewport').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
    })()`);
    await confirmSession();
    await wait(`document.querySelector('.toast-message')?.textContent.includes('Loaded isotype.json')`);
    assert.equal(await sourceValue(), source);
    const supplied = `${source}\nASEQ(2)=${sequence};`;
    await input(sourceField, supplied);
    await wait(`${ch1}.querySelector('.cs-sequence code')?.textContent === ${JSON.stringify(sequence)}`);
    assert.equal(await evaluate(`${button('Download FASTA')}.disabled`), true);
  }
  console.log('Sequence browser acceptance passed: chain views, clipboard, migrated reference selectors, Fc edits, Kabat/IMGT and constant numbering hover, dsFv numbering evidence, session reopening, FASTA and PDF.');
});
