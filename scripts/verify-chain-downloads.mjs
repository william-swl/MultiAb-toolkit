import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { withBrowser } from './local-browser.mjs';

function pdfText(path) {
  if (process.platform === 'darwin') {
    const extract = 'import Foundation; import PDFKit; let doc = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1]))!; print(doc.string!)';
    return execFileSync('swift', ['-e', extract, path], { encoding: 'utf8' });
  }
  return execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' });
}

await withBrowser(async ({ request, evaluate, until, directory, base }) => {
  const wait = (expression) => until(() => evaluate(expression), expression);
  const input = (selector, value) => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(value)});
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
  for (const [index, chain] of chains.entries()) {
    const section = text.split(`Chain ${index + 1} /`)[1]?.split(/Chain \d+ \//)[0];
    assert.ok(section, `PDF section for chain ${index + 1}`);
    const residues = section.split(/\r?\n/).map(line => line.replace(/\s/g, '')).filter(line => /^[ACDEFGHIKLMNPQRSTVWYX]+$/.test(line)).join('');
    assert.equal(residues, chain);
  }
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
  assert.match(uniquePdf, /Unique 1 \/ Chains 1, 3 \/ 2 copies/);
  assert.doesNotMatch(uniquePdf, /Chain 3 \/ 4 aa/);
  await click('Sequences');
  await click('Sequences');
  assert.equal(await evaluate(`${button('Unique')}.getAttribute('aria-pressed')`), 'true');
  await request('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await click('Dark theme');
  assert.equal(await evaluate('document.documentElement.scrollWidth === window.innerWidth'), true);
  await click('All chains');
  await wait(`document.querySelectorAll('.cs-chain').length === 5`);
  console.log('Sequence browser acceptance passed: physical and Unique views, actual clipboard, template coverage, reference selectors, Fc edits, and matching FASTA and PDF exports.');
});
