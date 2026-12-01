import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { withBrowser } from './local-browser.mjs';
import { loopbackEndpoint } from './verify-sequence-http.mjs';

function pdfText(path) {
  if (process.platform === 'darwin') {
    const extract = 'import Foundation; import PDFKit; let doc = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1]))!; print(doc.string!)';
    return execFileSync('swift', ['-e', extract, path], { encoding: 'utf8' });
  }
  return execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' });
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
  const formatStream = objects.get(reference(pages[0]?.[1], 'Contents'));
  const stream = /\/Length (\d+)\s*\/Filter \/FlateDecode\s*>>\s*stream\r?\n/.exec(formatStream);
  const start = stream.index + stream[0].length;
  return {
    outline: children(objects.get(reference(catalog, 'Outlines'))),
    format: inflateSync(Buffer.from(formatStream.slice(start, start + Number(stream[1])), 'latin1')).toString('latin1'),
  };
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
  };
  await request('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  await request('Page.navigate', { url: base.href });
  await wait(`!!document.querySelector('[aria-label="AbML source"]')`);
  await input('[aria-label="AbML source"]', 'VH-CH1-H-CH2-CH3|VL-CL|VL-CH1|VH-CL|VHH-L[LENGTH:3]-VHH');
  await click('Sequences');
  await wait(`document.querySelectorAll('.cs-sequence').length === 14`);
  assert.equal(await evaluate(`document.querySelectorAll('.cs-chain').length`), 5);
  assert.equal(await evaluate(`${button('Download FASTA')}.disabled`), false);
  const lightSource = 'VL(1)[NOTE:@MultiAb:lightType=kappa]-CL(2)[NOTE:@MultiAb:lightType=lambda]';
  await input('[aria-label="AbML source"]', lightSource);
  await wait(`document.querySelector('.cs-warning')?.textContent.includes('Light type mismatch')`);
  await evaluate(`(() => {
    const select = document.querySelector('[aria-label="CL(2) type in chain 1"]');
    select.value = 'kappa';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await wait(`!document.querySelector('.cs-warning') && document.querySelector('[aria-label="CL(2) type in chain 1"]').value === 'kappa'`);
  assert.equal(await evaluate(`document.querySelector('[aria-label="VL(1) type in chain 1"]').value`), 'kappa');
  const crossed = 'VH(1:3)-CL(2:4)[NOTE:@MultiAb:lightType=lambda]|VL(3:1)[NOTE:@MultiAb:lightType=kappa]-CH1(4:2)';
  await input('[aria-label="AbML source"]', crossed);
  await wait(`document.querySelector('.cs-warning')?.textContent.includes('VL(3) on chain 2 is kappa')`);
  await input('[aria-label="AbML source"]', crossed.replace('VL(3:1)', 'VL(3)'));
  await wait(`!document.querySelector('.cs-warning')`);
  await input('[aria-label="AbML source"]', 'VH(1)-CH1(2)[NOTE:@MultiAb:subclass=unsupported]|VHH(3) ASEQ(3)=GGGG;');
  await wait(`document.querySelector('.cs-warning')?.textContent.includes('chain 1, CH1')`);
  assert.equal(await evaluate(`${button('Download FASTA')}.disabled`), true);
  await evaluate(`document.querySelector('.cs-domain-select').click()`);
  await wait(`!!document.querySelector('.cs-replacement textarea')`);
  await input('.cs-replacement textarea', 'ACDEFGHIK');
  await click('Apply ASEQ');
  for (const [choice, accession] of [['IgG1', 'P01857'], ['IgG1 REM', 'Y14737'], ['IgG4', 'P01861']]) {
    await evaluate(`(() => {
      const select = document.querySelector('.cs-chain select');
      select.value = '${choice}';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await wait(`document.querySelector('.cs-chain').textContent.includes('${accession}')`);
  }
  const chains = await evaluate(`[...document.querySelectorAll('.cs-chain')].map(c => [...c.querySelectorAll('.cs-sequence code')].map(n => n.textContent).join(''))`);
  assert.ok(chains[0].startsWith('ACDEFGHIK'));
  assert.equal(chains[0].length, 107);
  assert.equal(chains[1], 'GGGG');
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
  assert.match(text, /Chain 2\s+4 aa \/ Supplied sequence/);
  await unlink(join(directory, 'multiab-chains.pdf'));
  await unlink(join(directory, 'multiab-chains.fasta'));
  await input('[aria-label="AbML source"]', 'H(1)-CH2(2)-CH3(3)');
  await click('Modification');
  const choose = (name, value) => evaluate(`(() => {
    const select = document.querySelector('[aria-label="${name}"]');
    select.value = '${value}';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await choose('Fc preset chain', '0');
  await choose('Fc preset subclass', 'IgG4');
  for (const name of ['S228P', 'YTE', 'N297A', 'KIH knob']) {
    const selector = `[aria-label="${name} on selected chain"]`;
    await wait(`!document.querySelector('${selector}').disabled`);
    await evaluate(`document.querySelector('${selector}').click()`);
  }
  const highlights = await evaluate(`[...document.querySelectorAll('.cs-residue-change')].map(n => [n.dataset.category, n.textContent])`);
  assert.deepEqual(highlights, [['disulfide', 'P'], ['fcrn', 'Y'], ['fcrn', 'T'], ['fcrn', 'E'], ['effector', 'A'], ['other', 'W']]);
  const beforeDeletion = await evaluate(`[...document.querySelectorAll('.cs-sequence code')].map(n => n.textContent).join('')`);
  const review = 'details:has(summary)';
  const engineering = `[...document.querySelectorAll('${review}')].find(element => element.querySelector('summary').textContent.startsWith('Engineering review'))`;
  await wait(`!!${engineering}`);
  await evaluate(`${engineering}.querySelector('summary').click()`);
  await wait(`${engineering}.open && ${engineering}.textContent.includes('YTE, EU M252Y/S254T/T256E')`);
  assert.match(await evaluate(`${engineering}.textContent`), /IgG4 hinge.*EU P228/);
  const deletion = '[aria-label="K447del on selected chain"]';
  await wait(`!document.querySelector('${deletion}').disabled`);
  await evaluate(`document.querySelector('${deletion}').click()`);
  await wait(`document.querySelector('.cs-mutation-notes:last-of-type') && [...document.querySelectorAll('.cs-mutation-notes')].some(node => node.textContent.includes('K447del (EU'))`);
  await click('Download FASTA');
  await until(async () => (await readdir(directory)).includes('multiab-chains.fasta'), 'FASTA without terminal lysine');
  const afterDeletion = (await readFile(join(directory, 'multiab-chains.fasta'), 'utf8')).trim().split('\n').slice(1).join('');
  assert.ok(beforeDeletion.endsWith('K'));
  assert.equal(afterDeletion, beforeDeletion.slice(0, -1));
  await click('Download PDF');
  await until(async () => (await readdir(directory)).includes('multiab-chains.pdf'), 'colored PDF download');
  const edited = pdfText(join(directory, 'multiab-chains.pdf'));
  assert.match(edited, /\[FCRN-DESIGN\] Chain 1 YTE, EU M252Y\/S254T\/T256E/);
  assert.match(edited, /\[FC-K447\] Chain 1\. The terminal EU K447 deletion is a recorded sequence edit/);
  for (const label of ['K447del (EU; Other residue edit', 'S228P (EU; Disulfide', 'M252Y (EU; FcRn', 'S254T (EU; FcRn', 'T256E (EU; FcRn', 'N297A (EU; Effector function', 'T366W (EU; Other residue edit']) assert.ok(edited.includes(label), label);
  await unlink(join(directory, 'multiab-chains.fasta'));
  await unlink(join(directory, 'multiab-chains.pdf'));
  await input('[aria-label="AbML source"]', 'VHH(1)|VHH(2)|VHH(3)|VHH(4)|VHH(5)\nASEQ(1)=ACDE;\nASEQ(2)=FGHI;\nASEQ(3)=ACDE;\nASEQ(4)=ACDF;');
  await wait(`document.querySelectorAll('.cs-chain').length === 5`);
  await click('Unique');
  await wait(`document.querySelectorAll('.cs-unique-chain').length === 4`);
  assert.match(await evaluate(`document.querySelector('.cs-unique-chain').textContent`), /Chains 1, 3 \/ 2 copies/);
  assert.equal(await evaluate(`document.querySelectorAll('.cs-unique-chain button').length`), 3);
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
  const clipboardResult = await until(() => evaluate(`document.querySelector('.cs-copy-status, .cs-warning[role="alert"]')?.textContent`), 'clipboard result');
  assert.equal(clipboardResult, 'Copied unique sequence 1.');
  assert.equal(await evaluate('navigator.clipboard.readText()'), 'ACDE');
  await click('Download FASTA');
  await click('Download PDF');
  for (const ext of ['fasta', 'pdf']) await until(async () => (await readdir(directory)).includes(`multiab-chains.${ext}`), `unique ${ext} download`);
  const uniqueFasta = await readFile(join(directory, 'multiab-chains.fasta'), 'utf8');
  assert.match(uniqueFasta, /^>unique_1 copies=2 chains=1,3\nACDE\n>unique_2 copies=1 chains=2\nFGHI\n>unique_3 copies=1 chains=4\nACDF\n>unique_4 copies=1 chains=5 TEMPLATE\n/);
  const uniquePdf = pdfText(join(directory, 'multiab-chains.pdf'));
  assert.match(uniquePdf, /Unique 1\s+4 aa \/ Chains 1, 3 \/ 2 copies/);
  assert.doesNotMatch(uniquePdf, /Chain 3\s+4 aa/);
  await click('Sequences');
  await click('Sequences');
  assert.equal(await evaluate(`${button('Unique')}.getAttribute('aria-pressed')`), 'true');
  await request('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await click('Dark theme');
  assert.equal(await evaluate('document.documentElement.scrollWidth === window.innerWidth'), true);
  await click('All chains');
  await wait(`document.querySelectorAll('.cs-chain').length === 5`);
  await request('Emulation.clearDeviceMetricsOverride');
  await input('[aria-label="AbML source"]', 'X(3)-VH(1:2)|VL(2:1)\nASEQ(3)=GG;ASEQ(1)=CG;ASEQ(2)=AC;');
  const numbering = async (domain, source, rows, invalidRows) => {
    await click(domain);
    await evaluate(`document.querySelector('details:has([aria-describedby="variable-numbering-row-format"]) > summary').click()`);
    await input('.cs-replacement input', source);
    const field = '[aria-describedby="variable-numbering-row-format"]';
    if (invalidRows) {
      await input(field, invalidRows);
      await click('Apply numbering');
      await wait(`document.querySelector('.cs-replacement [role=alert]')?.textContent.includes('residue mismatch')`);
      assert.equal(await evaluate("document.querySelector('.cs-numbering')"), null);
    }
    await input(field, rows);
    await click('Apply numbering');
    await wait(`[...document.querySelectorAll('.cs-numbering')].some(d => d.textContent.includes(${JSON.stringify(source)}))`);
  };
  const vh = 'Select VH(1) in chain 1';
  await numbering(vh, 'Reference VH', '1 44 C G\n2 44A G', '1 44 A');
  await numbering('Select VL(2) in chain 2', 'Reference VL', '2 100 C Q');
  await click(vh);
  await wait(`!!document.querySelector('.cs-detail input[type=checkbox]')`);
  await evaluate(`document.querySelector('.cs-detail input[type=checkbox]').click()`);
  await wait(`${engineering}.textContent.includes('Both specified cysteines are present. Connectivity is unconfirmed.')`);
  assert.ok(await evaluate(`document.querySelector('.cs-numbering').textContent.includes('44A G, domain residue 2, chain residue 4')`));
  await input('.cs-domain[data-selected=true] textarea:not([aria-describedby])', 'CA');
  await click('Apply ASEQ');
  await wait(`document.querySelector('.cs-warning')?.textContent.includes('different ASEQ')`);
  await click('Undo');
  await wait(`!document.querySelector('.cs-warning') && ${engineering}.textContent.includes('Both specified cysteines are present')`);
  await unlink(join(directory, 'multiab-chains.pdf'));
  await unlink(join(directory, 'multiab-chains.fasta'));
  await click('Download PDF');
  await click('Download FASTA');
  for (const ext of ['fasta', 'pdf']) await until(async () => (await readdir(directory)).includes(`multiab-chains.${ext}`), `numbered ${ext} download`);
  const numberingPdf = pdfText(join(directory, 'multiab-chains.pdf'));
  assert.match(numberingPdf, /Kabat numbering \(Reference VH\)/);
  assert.match(numberingPdf, /44A G, domain residue 2, chain residue 4/);
  assert.match(numberingPdf, /\[DSFV-SITES\]/);
  assert.equal(await readFile(join(directory, 'multiab-chains.fasta'), 'utf8'), '>chain_1\nGGCG\n>chain_2\nAC\n');
  await click('Export SVG');
  const projectPath = join(directory, 'multiab.svg');
  await until(async () => (await readdir(directory)).includes('multiab.svg'), 'numbered project SVG');
  const project = await readFile(projectPath, 'utf8');
  assert.match(project, /@MultiAb:variableNumbering=v1:Kabat:/);
  assert.doesNotMatch(project, /<line [^>]*><title>.*disulfide bond/);
  await input('[aria-label="AbML source"]', 'VHH');
  await evaluate(`(() => {
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(project)}], 'numbered.svg', { type: 'image/svg+xml' }));
    document.querySelector('.viewport').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: files }));
  })()`);
  await wait(`document.querySelector('.cs-numbering')?.textContent.includes('44A G, domain residue 2, chain residue 4')`);
  await wait(`${engineering}.textContent.includes('Both specified cysteines are present')`);

  // A display-only fixture long enough to span both full-length and domain pages.
  await unlink(join(directory, 'multiab-chains.pdf'));
  const long = 'ACDEFGHIKLMNPQRSTVWY'.repeat(248);
  await input('[aria-label="AbML source"]', `X(1)-L(2)-VHH(3)|VL(4)\nASEQ(1)=${long};\nASEQ(2)=GSG;\nASEQ(3)=TTQA;\nASEQ(4)=MNPK;`);
  await wait(`!!document.querySelector('.diagram [data-linker="c0d0:c0d2"]')`);
  await click('Fit');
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
  assert.match(fullSection, /Chain 1 \(continued\)/);
  assert.match(multipage, /L\(2\) \/ Residues 4961-4963 \/ 3 aa/);
  assert.match(multipage, /VHH\(3\) \/ Residues 4964-4967 \/ 4 aa/);
  const { format, outline } = pdfStructure(multipagePdf);
  assert.match(format, /\(Chain 1\).*Tj/);
  assert.match(format, /\(Chain 2\).*Tj/);
  assert.match(format, /\(VHH\).*Tj/);
  assert.match(format, /\[5\.?\s+3\.?\] 0\.? d/, 'Format includes a vector dashed Linker');
  assert.deepEqual(outline.slice(0, 4).map(({ title }) => title), ['Format', 'Chain 1', 'Chain 2', 'Sequence guide']);
  const [overview, chain1, chain2] = outline;
  assert.equal(overview.page, 1);
  assert.equal(chain1.page, 2);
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
    // ENA Y14737 Fc, in mature chain order with the terminal GK intact.
    const sequence = 'PELLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREEQYNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKALPAPIEKTISKAKG' +
      'QPREPQVYTLPPSREEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPGK';
    await click('Start from sequences');
    await input('dialog input[type=url]', endpoint);
    await input('dialog .sequence-chains li textarea', sequence);
    await click('Annotate sequences');
    await click('Load into Editor');
    await wait(`document.querySelector('.cs-chain select')?.value === 'IgG1 REM'`);
    assert.equal(await evaluate("[...document.querySelectorAll('.cs-sequence code')].map(el => el.textContent).join('')"), sequence);
    assert.equal(await evaluate("document.querySelectorAll('.cs-residue-change').length"), 0);
    assert.match(await evaluate("document.querySelector('[aria-label=\"AbML source\"]').value"), /CH3\(2\)\[NOTE:@MultiAb:subclass=IgG1 REM\]/);
    console.log('REM browser acceptance passed: real HMM annotation, reference choice, exact supplied residues and no false mutation highlights.');
  }
  console.log('Sequence browser acceptance passed: chain views, clipboard, reference selectors, Fc edits, Kabat numbering, dsFv review, SVG reopening, FASTA and PDF.');
});
