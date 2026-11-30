import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { withBrowser } from './local-browser.mjs';
import { loopbackEndpoint, verifySequenceHttp } from './verify-sequence-http.mjs';

const galleryReferences = {
  Dupilumab: [451, 219, 'd88360969aa77d542c3fc86742ba5dee093a44ea27f556397cc5c35f6b32996b', 'a511572151a3a734b63ef5339a44784b3aeb851f74fedc717adb0f2a2118788e'],
  Abdakibart: [447, 214, '46811583f30f1e1ba7349666e8eb00157938825d6e8ffd0f66362bdef91dcbe7', '130687f9f8106b395c1c6d429d60926d7e657a9c8e7c1f6e29d94c56f1a30e84'],
  Bimekizumab: [455, 214, '0e32e7d68e45fd53fd6f5948a12b372db137502489aa0e85bb7bbf1d58b95e15', '665b952cc11253d8c07da14b14bd26a8caf4287c02456bf25054bc64b1758c44'],
  Sonelokimab: [378, null, '16a033cf6d4e359f7cc758ce2f3edc02fa561b5e961513d212e52f8471ef133a', null],
};

const faricimabReference = [
    [453, 'ba1e9db8bc9a51495f65a3d7370ae7402e8f03a177f7aa8f81736485ceade74a'],
    [214, 'c677851d063181e81c434540e4850c453c5d7adee338fff8262aee500f6a88ab'],
    [463, 'e19cf09b4a1e3ee33bf0d47c5cdd579d4303a8a6864b685462f955fabb0d153a'],
    [213, '357effe3fb142c267cfeadabb12ce43dfe44c790bc20b65ba16eba0da0570c3e'],
  ];

const response = { molecules: [{
  id: 'Synthetic fixture', abml: 'X(1)[LENGTH:4]|X(2)[LENGTH:4]\nASEQ(1)=ACDE;\nASEQ(2)=FGHI;',
  pending: ['Review chain assignment'], specificity_note: 'Antigen specificity is unconfirmed.',
}] };
const fasta = '>Chain 1\nACDE\n>Chain 2\nFGHI';

await withBrowser(async ({ base, directory, evaluate, request, until }) => {
  const quote = JSON.stringify;
  const button = async (name) => {
    await until(() => evaluate(`(() => {
      const label = ${quote(name)};
      const element = [...document.querySelectorAll('button')].find((item) => item.offsetWidth && !item.disabled && !item.closest('fieldset[disabled]') && (item.textContent.trim() === label || item.getAttribute('aria-label') === label));
      if (!element) return false;
      element.click();
      return true;
    })()`), name);
  };
  const source = () => evaluate('document.querySelector(\'[aria-label="AbML source"]\').value');
  const setField = (selector, value) => evaluate(`(() => {
    const field = document.querySelector(${quote(selector)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, ${quote(value)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const upload = (text) => evaluate(`(() => {
    const input = document.querySelector('dialog input[type=file]');
    const files = new DataTransfer();
    files.items.add(new File([${quote(text)}], 'molecule.fasta'));
    input.files = files.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const waitForAlert = (message) => until(() => evaluate(`document.querySelector('dialog [role=alert]')?.textContent.includes(${quote(message)})`), message);
  const waitForPreview = () => until(() => evaluate(`document.querySelector('dialog .structure-preview')?.naturalWidth > 0`), 'annotation diagram');

  await request('Page.navigate', { url: base.href });
  await until(() => evaluate(`Boolean(document.querySelector('[aria-label="AbML source"]'))`), 'editor ready');
  const original = await source();
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.source-panel [role=tab]'), (tab) => tab.textContent)`), ['AbML', 'Library', 'Gallery']);
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.inspector [role=tab]'), (tab) => tab.textContent)`), ['Info', 'Modification', 'Legend']);
  await button('Library');
  await evaluate(`document.querySelector('[data-tab=library]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));`);
  await until(() => evaluate(`document.activeElement?.dataset.tab === 'gallery' && document.activeElement.getAttribute('aria-selected') === 'true'`), 'gallery keyboard navigation');
  await request('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  for (const name of ['Dupilumab', 'Abdakibart', 'Bimekizumab', 'Sonelokimab']) {
    await button(name);
    await until(() => evaluate(`(() => {
      const image = document.querySelector('.gallery-detail img');
      return image?.alt === ${quote(`${name} format`)} && image.naturalWidth > 0;
    })()`), `${name} preview`);
    assert.equal(await source(), original);
    assert.ok(await evaluate(`document.querySelector('.gallery-detail a[href^="https:"]')?.href`));
    await button('Open in Editor');
    await until(() => evaluate(`document.querySelector('[role=status]')?.textContent.includes(${quote(`Loaded ${name}.`)})`), `${name} loaded`);
    assert.notEqual(await source(), original);
    await button('Sequences');
    await button('Download FASTA');
    const path = join(directory, 'multiab-chains.fasta');
    const downloaded = await until(() => readFile(path, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    }), `${name} FASTA`);
    assert.doesNotMatch(downloaded, /TEMPLATE|^[A-Z]*X/m);
    const chains = downloaded.trim().split(/^>.*\n/gm).slice(1).map(sequence => sequence.replace(/\s/g, ''));
    const displayed = await evaluate(`[...document.querySelectorAll('.cs-chain')].map(c => [...c.querySelectorAll('.cs-sequence code')].map(n => n.textContent).join(''))`);
    assert.deepEqual(chains, displayed);
    const [hcLength, lcLength, hcHash, lcHash] = galleryReferences[name];
    assert.deepEqual(chains.map(sequence => sequence.length), lcLength ? [hcLength, lcLength, hcLength, lcLength] : [hcLength]);
    assert.deepEqual(chains.map(sequence => createHash('sha256').update(sequence).digest('hex')), lcHash ? [hcHash, lcHash, hcHash, lcHash] : [hcHash]);
    await unlink(path);
    await button('Sequences');
    await button('Undo');
    assert.equal(await source(), original);
  }

  await evaluate(`(() => {
    const fallback = window.fetch.bind(window);
    const fixture = ${quote(response)};
    window.annotationCalls = [];
    window.annotationMode = 'single';
    window.fetch = async (url, options) => {
      if (String(url) !== 'http://localhost:8000/v1/annotate') return fallback(url, options);
      window.annotationCalls.push(JSON.parse(options.body));
      if (window.annotationMode === 'network-error') throw new TypeError('Network error');
      if (window.annotationMode === 'timeout') throw new DOMException('Timed out', 'TimeoutError');
      if (window.annotationMode === 'multiple') return Response.json({ molecules: [...fixture.molecules, ...fixture.molecules] });
      if (window.annotationMode === 'invalid') return Response.json({ molecules: [{ ...fixture.molecules[0], abml: 'BROKEN' }] });
      return Response.json(fixture);
    };
  })()`);
  await button('Start from sequences');
  await button('Annotate sequences');
  await waitForAlert('Enter an amino-acid sequence');
  await setField('[aria-label="Chain 1 sequence"]', 'AC1');
  await button('Annotate sequences');
  await waitForAlert('valid amino-acid sequence');
  await upload('ACDE');
  await waitForAlert('Start each FASTA record');
  assert.equal(await evaluate(`document.querySelector('[aria-label="Chain 1 sequence"]').value`), 'AC1');
  assert.equal(await evaluate('window.annotationCalls.length'), 0);
  await setField('[aria-label="Chain 1 sequence"]', 'ac\nde');
  await button('Add chain');
  await button('Add chain');
  await button('Remove chain 3');
  await setField('[aria-label="Chain 2 sequence"]', 'FGHI');

  for (const [mode, message] of [['network-error', 'Could not reach'], ['timeout', 'timed out'], ['multiple', 'exactly one molecule'], ['invalid', 'invalid AbML']]) {
    await evaluate(`window.annotationMode = ${quote(mode)}`);
    await button('Annotate sequences');
    await waitForAlert(message);
    assert.equal(await source(), original);
  }
  await evaluate("window.annotationMode = 'single'");
  await button('Annotate sequences');
  await waitForPreview();
  assert.match(await evaluate("document.querySelector('.sequence-result').textContent"), /Review chain assignment.*Antigen specificity is unconfirmed/);
  assert.equal(await source(), original);
  await button('Cancel');
  await until(() => evaluate("!document.querySelector('dialog')"), 'cancelled dialog');
  await button('Start from sequences');
  await upload('﻿>Chain 1\r\nAC\r\nDE\r\n>Chain 2\r\nFGHI\r\n');
  await until(() => evaluate("document.querySelectorAll('.sequence-chains textarea').length === 2"), 'FASTA records');
  await button('Annotate sequences');
  await waitForPreview();
  const calls = await evaluate('window.annotationCalls');
  assert.deepEqual(calls, Array(6).fill({ format: 'fasta', text: fasta }));
  await button('Load into Editor');
  await until(() => evaluate("!document.querySelector('dialog')"), 'closed after import');
  assert.equal(await source(), response.molecules[0].abml);
  await button('Undo');
  assert.equal(await source(), original);

  await button('Start from sequences');
  await button('Use Faricimab example');
  const exampleChains = await evaluate(`Array.from(document.querySelectorAll('dialog .sequence-chains li'), row => ({
    name: row.querySelector('input').value,
    sequence: row.querySelector('textarea').value,
  }))`);
  assert.deepEqual(exampleChains.map(({ name }) => name), ['VEGF-HC', 'VEGF-LC', 'ANG2-HC', 'ANG2-LC']);
  assert.deepEqual(exampleChains.map(({ sequence }) => [sequence.length, createHash('sha256').update(sequence).digest('hex')]), faricimabReference);
  assert.equal(await source(), original);
  assert.equal(await evaluate('window.annotationCalls.length'), calls.length);
  await button('Annotate sequences');
  await waitForPreview();
  const exampleFasta = exampleChains.map(({ name, sequence }) => `>${name}\n${sequence}`).join('\n');
  assert.deepEqual(await evaluate('window.annotationCalls.at(-1)'), { format: 'fasta', text: exampleFasta });
  await button('Cancel');
  console.log('Faricimab example passed: four reference chains and matching annotation FASTA.');

  if (process.env.MULTIAB_SEQUENCE_TEST_URL) {
    const endpoint = loopbackEndpoint(process.env.MULTIAB_SEQUENCE_TEST_URL);
    const folder = join(directory, 'sequence-mock');
    execFileSync(process.env.PYTHON_BIN ?? 'python3', ['-m', 'apps.sequence_service.mock_acceptance', '--output', folder]);
    await verifySequenceHttp(endpoint, base.origin, {
      text: await readFile(join(folder, 'mock-truth.csv'), 'utf8'),
      response: JSON.parse(await readFile(join(folder, 'mock-response.json'), 'utf8')),
    });
    await button('Start from sequences');
    await setField('dialog input[type=url]', endpoint);
    await upload(fasta);
    await until(() => evaluate("document.querySelectorAll('.sequence-chains textarea').length === 2"), 'real service FASTA records');
    await button('Annotate sequences');
    await waitForPreview();
    await button('Load into Editor');
    assert.match(await source(), /ASEQ\(1\)=ACDE;\s+ASEQ\(2\)=FGHI;/);
    console.log('Sequence HTTP acceptance passed with FastAPI/HMMER and synthetic data.');
  }
  console.log('Editor acceptance passed: four Gallery entries, chain input and FASTA parity, failed requests preserve the document, and undo restores it.');
});
