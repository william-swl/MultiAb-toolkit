import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
  await click('Select CH3(3) in chain 1');
  await choose('Fc preset subclass', 'IgG4');
  const preset = name => `[aria-label="${name} on selected Fc unit"]`;
  for (const name of ['S228P', 'YTE', 'N297A', 'KiH']) {
    const selector = preset(name);
    await wait(`document.querySelector('${selector}')?.disabled === false`);
    await evaluate(`document.querySelector('${selector}').click()`);
  }
  const highlights = await evaluate(`[...document.querySelectorAll('.cs-residue-change')].map(n => [n.dataset.category, n.textContent])`);
  assert.deepEqual(highlights, [['disulfide', 'P'], ['fcrn', 'Y'], ['fcrn', 'T'], ['fcrn', 'E'], ['effector', 'A'], ['other', 'W']]);
  const beforeDeletion = await evaluate(`[...document.querySelectorAll('.cs-sequence code')].map(n => n.textContent).join('')`);
  const review = 'details:has(summary)';
  const engineering = `[...document.querySelectorAll('${review}')].find(element => element.querySelector('summary').textContent.startsWith('Engineering review'))`;
  assert.equal(await evaluate("document.querySelectorAll('.cs-numbering').length"), 0);
  assert.doesNotMatch(await evaluate(`${engineering}?.textContent ?? ''`), /IGG4-HINGE|FCRN-DESIGN|FC-K447/);
  const deletion = preset('K447del');
  await wait(`document.querySelector('${deletion}')?.disabled === false`);
  await evaluate(`document.querySelector('${deletion}').click()`);
  const terminalDeletion = 'Domain deletion of K (CH3(3) residue 107; residue deleted; engineered; K447del)';
  await wait(`[...document.querySelectorAll('.cs-mutation-notes')].some(node => node.textContent.includes(${JSON.stringify(terminalDeletion)}))`);
  await click('Download FASTA');
  await until(async () => (await readdir(directory)).includes('multiab-chains.fasta'), 'FASTA without terminal lysine');
  const afterDeletion = (await readFile(join(directory, 'multiab-chains.fasta'), 'utf8')).trim().split('\n').slice(1).join('');
  assert.ok(beforeDeletion.endsWith('K'));
  assert.equal(afterDeletion, beforeDeletion.slice(0, -1));
  await click('Download PDF');
  await until(async () => (await readdir(directory)).includes('multiab-chains.pdf'), 'colored PDF download');
  const edited = pdfText(join(directory, 'multiab-chains.pdf')).replace(/\s+/g, ' ');
  assert.doesNotMatch(edited, /EU numbering|\[(?:IGG4-HINGE|FCRN-DESIGN|FC-K447)\]|\b[STMNK]\d+(?:[A-Z]|del) \(EU;/);
  for (const label of [
    terminalDeletion,
    'Domain substitution S to P (H(1) residue 10; chain position 10; engineered; S228P)',
    'Domain substitution M to Y (CH2(2) residue 21; chain position 34; engineered; YTE)',
    'Domain substitution S to T (CH2(2) residue 23; chain position 36; engineered; YTE)',
    'Domain substitution T to E (CH2(2) residue 25; chain position 38; engineered; YTE)',
    'Domain substitution N to A (CH2(2) residue 66; chain position 79; engineered; N297A)',
    'Domain substitution T to W (CH3(3) residue 26; chain position 148; engineered; KIH-knob)',
  ]) assert.ok(edited.includes(label), label);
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
  const numberedAbml = 'X(3)-VH(1:2)|VL(2:1)\nASEQ(3)=GG;\nASEQ(1)=CG;\nASEQ(2)=AC;';
  const legacyNote = '[NOTE:@MultiAb:variableNumbering=v1:Kabat:Legacy:CG:1 44 C,2 44A G]';
  const sourceField = '[aria-label="AbML source"]';
  const row = label => `document.querySelector(${JSON.stringify(`[aria-label="${label}"]`)})?.closest('.cs-domain')`;
  const vh = 'Select VH(1) in chain 1';
  const heavy = row(vh);
  const light = row('Select VL(2) in chain 2');
  const status = expression => `${expression}?.querySelector('.cs-numbering-actions')?.dataset.status`;
  const evidence = (domain_id, domain_type, aseq, scheme, unnumbered, sites) => ({
    domain_id, domain_type,
    variable_numbering: [{
      scheme, source: 'ANARCI', source_version: 'fixture', aseq_sha256: createHash('sha256').update(aseq).digest('hex'), unnumbered,
      residues: sites.map(([domain_position, position, insertion, observed]) => ({ domain_position, position, insertion, observed })),
    }],
  });
  const originalHeavy = evidence(1, 'VH', 'CG', 'Kabat', 0, [[1, 44, '', 'C'], [2, 44, 'A', 'G']]);
  originalHeavy.variable_numbering.push(...evidence(1, 'VH', 'CG', 'IMGT', 0, [[1, 47, '', 'C'], [2, 48, '', 'G']]).variable_numbering);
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
  await wait(`${heavy}.querySelector('.cs-warning')?.textContent.includes('legacy manual numbering note')`);
  assert.equal(await evaluate(status(heavy)), 'not-annotated');
  assert.equal(await evaluate(status(light)), 'not-annotated');
  assert.equal(await evaluate("document.querySelectorAll('.cs-numbering').length"), 0);
  assert.deepEqual(await requests(), []);

  await click('Start from sequences');
  await input('dialog input[type=url]', annotationUrl);
  await input('dialog [aria-label="Chain 1 sequence"]', 'GGCG');
  await click('Add chain');
  await input('dialog [aria-label="Chain 2 sequence"]', 'AC');
  await click('Annotate sequences');
  await click('Load into Editor');
  await wait(`${status(heavy)} === 'valid' && ${status(light)} === 'valid'`);
  const importRequest = { method: 'POST', body: { format: 'fasta', text: '>Chain 1\nGGCG\n>Chain 2\nAC' } };
  assert.deepEqual(await requests(), [importRequest]);
  assert.match(await evaluate(`${heavy}.textContent`), /IMGT numbering \(ANARCI fixture\)/);
  assert.match(await evaluate(`${heavy}.textContent`), /44A G, domain residue 2, chain residue 4/);
  assert.match(await evaluate(`${light}.textContent`), /100 C, domain residue 2, chain residue 2/);

  const numberedLabels = () => evaluate(`[${heavy}, ${light}].map(row => [...row.querySelectorAll('.cs-numbering')].map(details => details.textContent))`);
  const originalLabels = await numberedLabels();
  await input(sourceField, numberedAbml.replace('VH(1:2)|VL(2:1)', 'VH(1)[NOTE:Review]|VL(2)'));
  await wait(`${status(heavy)} === 'valid' && ${status(light)} === 'valid'`);
  assert.deepEqual(await numberedLabels(), originalLabels);
  await click('Undo');
  await wait(`${status(heavy)} === 'valid' && ${status(light)} === 'valid'`);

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
  await click('Fit');
  await moveDomain('c0d1');
  assert.deepEqual(await numberedLabels(), originalLabels);
  assert.deepEqual(await requests(), [importRequest]);

  await click(vh);
  await wait(`!!document.querySelector('.cs-detail input[type=checkbox]')`);
  await evaluate(`document.querySelector('.cs-detail input[type=checkbox]').click()`);
  const reviewVerified = `${engineering}?.textContent.includes('Both specified cysteines are present. Connectivity is unconfirmed.')`;
  await wait(reviewVerified);
  assert.deepEqual(await requests(), [importRequest]);
  const replaceHeavy = async value => {
    await input('.cs-domain[data-selected=true] .cs-replacement textarea', value);
    await click('Apply ASEQ');
    await wait(`${status(heavy)} === 'stale' && ${status(light)} === 'valid'`);
    assert.equal(await evaluate(`${heavy}.querySelectorAll('.cs-numbering').length`), 0);
    assert.match(await evaluate(`${light}.textContent`), /100 C, domain residue 2, chain residue 2/);
  };
  await replaceHeavy('CA');
  await wait(`${engineering}?.textContent.includes('The specified cysteine pair is not verified.')`);
  assert.deepEqual(await requests(), [importRequest]);
  await evaluate('window.numberingService.hold = true');
  await click('Re-annotate');
  await wait('!!window.numberingService.release');
  const refreshRequest = { method: 'POST', body: { format: 'domain', domain_id: 1, domain_type: 'VH', aseq: 'CA' } };
  assert.deepEqual(await requests(), [importRequest, refreshRequest]);
  await replaceHeavy('CC');
  assert.equal(await evaluate('window.numberingService.signal.aborted'), true);
  await evaluate("window.numberingService.hold = false; window.numberingService.release()");
  assert.match(await evaluate(`document.querySelector(${JSON.stringify(sourceField)}).value`), /ASEQ\(1\)=CC;/);
  await click('Undo');
  await wait(`${status(heavy)} === 'stale' && ${status(light)} === 'valid'`);
  await click('Re-annotate');
  await wait(`${status(heavy)} === 'valid' && ${status(light)} === 'valid'`);
  assert.match(await evaluate(`${heavy}.textContent`), /44A A, domain residue 2, chain residue 4/);
  await wait(reviewVerified);
  assert.deepEqual(await requests(), [importRequest, refreshRequest, refreshRequest]);
  await click('Undo');
  await wait(`${status(heavy)} === 'stale' && ${status(light)} === 'valid'`);
  await click('Undo');
  await wait(`${status(heavy)} === 'valid' && ${reviewVerified}`);
  await unlink(join(directory, 'multiab-chains.pdf'));
  await unlink(join(directory, 'multiab-chains.fasta'));
  await click('Download PDF');
  await click('Download FASTA');
  for (const ext of ['fasta', 'pdf']) await until(async () => (await readdir(directory)).includes(`multiab-chains.${ext}`), `numbered ${ext} download`);
  const numberingPdf = pdfText(join(directory, 'multiab-chains.pdf'));
  assert.match(numberingPdf, /Kabat numbering \(ANARCI fixture\)/);
  assert.match(numberingPdf, /IMGT numbering \(ANARCI fixture\)/);
  assert.match(numberingPdf, /44A G, domain residue 2, chain residue 4/);
  assert.match(numberingPdf, /\[DSFV-SITES\]/);
  assert.equal(await readFile(join(directory, 'multiab-chains.fasta'), 'utf8'), '>chain_1\nGGCG\n>chain_2\nAC\n');
  await click('Export SVG');
  const projectPath = join(directory, 'multiab.svg');
  await until(async () => (await readdir(directory)).includes('multiab.svg'), 'numbered project SVG');
  const project = await readFile(projectPath, 'utf8');
  const metadata = markup => evaluate(`JSON.parse(new DOMParser().parseFromString(${JSON.stringify(markup)}, 'image/svg+xml').querySelector('metadata').textContent)`);
  const saved = await metadata(project);
  assert.equal(saved.format, 'MultiAb project');
  assert.equal(saved.version, 2);
  assert.match(saved.abml, /ASEQ\(1\)=CG;/);
  assert.deepEqual(saved.annotations, { domains: [originalHeavy, originalLight] });
  assert.doesNotMatch(saved.abml, /@MultiAb:variableNumbering|aseq_sha256|ANARCI/);
  assert.doesNotMatch(project, /<line [^>]*><title>.*disulfide bond/);
  await input(sourceField, 'VHH');
  await wait(`!document.querySelector('.cs-numbering')`);
  await evaluate(`(() => {
    window.numberingService.offline = true;
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(project)}], 'numbered.svg', { type: 'image/svg+xml' }));
    document.querySelector('.viewport').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: files }));
  })()`);
  await wait(`${status(heavy)} === 'valid' && ${status(light)} === 'valid'`);
  await wait(reviewVerified);
  assert.match(await evaluate(`${heavy}.textContent`), /44A G, domain residue 2, chain residue 4/);
  assert.match(await evaluate(`${heavy}.textContent`), /Kabat numbering \(ANARCI fixture\)/);
  assert.match(await evaluate(`${light}.textContent`), /100 C, domain residue 2, chain residue 2/);
  await unlink(projectPath);
  await click('Export SVG');
  const reopenedProject = await until(() => readFile(projectPath, 'utf8'), 'reopened SVG export');
  assert.deepEqual(await metadata(reopenedProject), saved);
  assert.deepEqual(await requests(), [importRequest, refreshRequest, refreshRequest]);
  await evaluate('window.numberingService.restore()');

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
