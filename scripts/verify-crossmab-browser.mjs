import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withBrowser } from './local-browser.mjs';
import { loopbackEndpoint } from './verify-sequence-http.mjs';

const endpoint = loopbackEndpoint(process.env.MULTIAB_CROSSMAB_URL ?? 'http://localhost:8274/v1/annotate');
const truth = await readFile(new URL('../apps/sequence_service/acceptance/patent-holdout-truth.csv', import.meta.url), 'utf8');
const sequences = new Map(truth.split(/\r?\n/).filter((line) => line.startsWith('faricimab,')).map((line) => {
  const [, name, sequence] = line.split(',');
  return [name, sequence];
}));
const names = ['VEGF-LC', 'ANG2-LC', 'VEGF-HC', 'ANG2-HC'];
assert.equal(sequences.size, names.length);
const fasta = names.map((name, index) => `>Reference ${index + 1}\n${sequences.get(name)}`).join('\n');
const bondWithSource = /Reference 2 Cys213 ↔ Reference 4 Cys236 · [^<"]+ \(source notation: EU Cys220\)/;

await withBrowser(async ({ base, directory, evaluate, request, until }) => {
  const q = JSON.stringify;
  const source = () => evaluate(`document.querySelector('div:not([hidden]) > .app [aria-label="AbML source"]').value`);
  const click = (label) => until(() => evaluate(`(() => {
    const element = Array.from(document.querySelectorAll('button')).find((button) => button.offsetWidth && !button.disabled &&
      !button.closest('fieldset[disabled]') && (button.textContent.trim() === ${q(label)} || button.getAttribute('aria-label') === ${q(label)}));
    if (!element) return false;
    element.click();
    return true;
  })()`), label);
  const upload = (selector, content, name) => evaluate(`(() => {
    const input = document.querySelector(${q(selector)});
    const transfer = new DataTransfer();
    transfer.items.add(new File([${q(content)}], ${q(name)}));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const dropSvg = (svg) => evaluate(`(() => {
    const canvas = document.querySelector('div:not([hidden]) > .app .viewport');
    const files = new DataTransfer();
    files.items.add(new File([${q(svg)}], 'reopened.svg', { type: 'image/svg+xml' }));
    canvas.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: files }));
  })()`);
  const waitText = (selector, text) => until(() => evaluate(`document.querySelector(${q(selector)})?.textContent.includes(${q(text)})`), text);
  const download = (file) => until(async () => {
    const data = await readFile(join(directory, file)).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    return data?.length ? data : false;
  }, file, 25000);

  await request('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  await request('Emulation.setDeviceMetricsOverride', { width: 1440, height: 920, deviceScaleFactor: 1, mobile: false });
  await request('Page.navigate', { url: base.href });
  await click('Start from sequences');
  await upload('dialog input[type=file]', fasta, 'faricimab.fasta');
  await waitText('dialog .sequence-chains', 'Chain 4 name');
  await evaluate(`(() => {
    const field = document.querySelector('dialog input[type=url]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${q(endpoint)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await click('Annotate sequences');
  await until(() => evaluate(`(() => {
    const error = document.querySelector('dialog [role=alert]');
    if (error) return { error: error.textContent };
    const image = document.querySelector('dialog .structure-preview');
    return image?.naturalWidth > 0 && { svg: decodeURIComponent(image.src.split(',')[1]) };
  })()`), 'reference annotation preview').then(({ svg, error }) => {
    assert.ok(svg, error);
    assert.match(svg, bondWithSource);
  });
  await click('Load into Editor');
  const original = await source();
  const parts = original.split('\n');
  const records = new Map(parts.slice(1).map((record) => /^ASEQ\((\d+)\)=([A-Z]+);$/.exec(record)).filter(Boolean).map((match) => match.slice(1)));
  const chainText = parts[0].split('|');
  assert.deepEqual(chainText.map((line) => [...line.matchAll(/\((\d+)/g)].map((match) => records.get(match[1])).join('')), names.map((name) => sequences.get(name)));

  const crossedBond = '.diagram [data-bond][aria-label*="Cys213"]';
  const crossArm = 'div:not([hidden]) > .app [aria-label="Fab transfer details"]';
  await evaluate(`document.querySelector(${q(crossedBond)}).focus()`);
  assert.match(await evaluate(`document.activeElement.getAttribute('aria-label')`), /Cys213 .*Cys236/);
  await request('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await request('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await waitText(crossArm, '209–213 · chain end');
  assert.equal(await evaluate(`document.querySelector('.diagram [data-node="c1d1"] [data-part]').textContent.includes('EPKSC')`), true);
  await click('Comments');
  await click('Fit');
  if (process.env.MULTIAB_CROSSMAB_SCREENSHOT) {
    const { data } = await request('Page.captureScreenshot', { format: 'png' });
    await writeFile(process.env.MULTIAB_CROSSMAB_SCREENSHOT, Buffer.from(data, 'base64'));
  }
  await click('Restore conventional Fab');
  await waitText(crossArm, 'proposed bond');
  const [conventionalTopology, ...conventionalRecords] = (await source()).split('\n');
  const conventional = conventionalTopology.split('|');
  assert.deepEqual(conventionalRecords, parts.slice(1));
  assert.equal(conventional[0], chainText[0]);
  assert.equal(conventional[2], chainText[2]);
  assert.match(conventional[1], /-CL/);
  assert.match(conventional[3], /-CH1[^-]*-H/);
  await click('Undo');
  assert.equal(await source(), original);
  await click('Redo');
  assert.deepEqual((await source()).split('\n')[0].split('|'), conventional);
  await evaluate(`(() => {
    const mark = document.querySelector('.diagram [data-bond][aria-label*="Reference 4 Cys"] path');
    mark.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
  })()`);
  await click('Create CrossMab arm');
  await waitText(crossArm, '209–213 · chain end');
  assert.equal(await source(), original);
  await click('Tidy');
  assert.equal(await evaluate(`document.querySelectorAll('.diagram [data-bond]').length`), 2);
  await click('Dark theme');
  assert.equal(await evaluate(`document.querySelector('.editor-app').dataset.theme`), 'dark');
  await request('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await click('Fit');
  assert.equal(await evaluate(`document.querySelectorAll('.diagram [data-bond]').length`), 2);
  assert.equal(await evaluate('document.documentElement.scrollWidth === window.innerWidth'), true);
  await request('Emulation.setDeviceMetricsOverride', { width: 1440, height: 920, deviceScaleFactor: 1, mobile: false });
  await click('Light theme');
  await request('Page.reload', { ignoreCache: true });
  await until(() => evaluate(`document.querySelectorAll('.diagram [data-bond]').length === 2`), 'browser storage restored');
  await click('Export SVG');
  const saved = (await download('multiab.svg')).toString('utf8');
  assert.match(saved, /MultiAb project/);
  assert.match(saved, /&quot;bond&quot;:&quot;designed&quot;/);
  assert.match(saved, bondWithSource);

  await click('Batch');
  await upload('.batch-main input[aria-label="Table file"]', 'ID,AbML\r\nCrossMab,VHH\r\n', 'crossmab.csv');
  await click('Render rows');
  await click('CrossMab');
  await dropSvg(saved);
  await until(() => evaluate(`document.querySelectorAll('div:not([hidden]) > .app .diagram [data-bond]').length === 2`), 'project SVG reopened in batch row');
  await click('Save row');
  await until(() => evaluate(`decodeURIComponent(document.querySelector('.batch-thumb img').src).includes('Reference 2 Cys213')`), 'batch thumbnail kept exact Cys endpoints');
  await click('Download batch PDF');
  const pdf = await download('multiab-batch.pdf');
  if (process.env.MULTIAB_CROSSMAB_PDF) await writeFile(process.env.MULTIAB_CROSSMAB_PDF, pdf);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  // The full-length edited AbML spans two detail pages between the overview and issue summary.
  const pdfText = pdf.toString('latin1');
  assert.equal([...pdfText.matchAll(/\/Type\s*\/Page\b/g)].length, 4);
  assert.match(pdfText, /\/Subtype\s*\/Link\b/);
  console.log('CrossMab browser acceptance passed: real FASTA annotation, Cys213 ↔ Cys236, one-arm exchange, history, Tidy, reload, SVG reopen, 375 px dark mode, batch thumbnail and four-page linked PDF.');
});
