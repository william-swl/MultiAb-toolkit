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
  const button = (name) => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(name)})`;
  const click = async (name) => {
    await wait(`!!${button(name)} && !${button(name)}.disabled`);
    await evaluate(`${button(name)}.click()`);
  };
  await request('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  await request('Page.navigate', { url: base.href });
  await wait(`!!document.querySelector('[aria-label="AbML source"]')`);
  await input('[aria-label="AbML source"]', 'VH(1)-CH1(2)|VHH(3) ASEQ(3)=GGGG;');
  await click('Sequences');
  await wait(`document.querySelector('.cs-warning')?.textContent.includes('chain 1, CH1')`);
  assert.equal(await evaluate(`${button('Download FASTA')}.disabled`), true);
  await evaluate(`document.querySelector('.cs-domain-select').click()`);
  await wait(`!!document.querySelector('.cs-replacement textarea')`);
  await input('.cs-replacement textarea', 'ACDEFGHIK');
  await click('Apply ASEQ');
  for (const [choice, accession] of [['IgG1', 'P01857'], ['IgG4', 'P01861']]) {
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
  await click('Download PDF');
  await until(async () => (await readdir(directory)).includes('multiab-chains.pdf'), 'colored PDF download');
  const edited = pdfText(join(directory, 'multiab-chains.pdf'));
  for (const label of ['S228P (EU; Disulfide', 'M252Y (EU; FcRn', 'S254T (EU; FcRn', 'T256E (EU; FcRn', 'N297A (EU; Effector function', 'T366W (EU; Other residue edit']) assert.ok(edited.includes(label), label);
  console.log('FASTA and PDF match both displayed chains. Fc edits highlight the six expected residues across all four functional categories in the Editor and export with EU positions.');
});
