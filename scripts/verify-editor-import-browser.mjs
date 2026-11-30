import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withBrowser } from './local-browser.mjs';
import { loopbackEndpoint, verifySequenceHttp } from './verify-sequence-http.mjs';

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
