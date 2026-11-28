import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withBrowser } from './local-browser.mjs';
import { loopbackEndpoint, verifySequenceHttp } from './verify-sequence-http.mjs';

const csv = '编号,AbML,Alias\r\n中文样本甲,VHH.a(1),甲\r\n错误样本,BROKEN,乙\r\n中文样本丙,"VHH.b(1)[NOTE:demo, label]",丙\r\n';

await withBrowser(async ({ request, evaluate, until, base, directory }) => {
  await request('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  await request('Page.navigate', { url: base.href });
  const click = async (label) => {
    const expr = `Array.from(document.querySelectorAll('button')).find(button => button.offsetWidth && !button.disabled && button.textContent.trim() === ${JSON.stringify(label)})`;
    await until(() => evaluate(`(() => { const button = ${expr}; if (!button) return false; button.click(); return true; })()`), label);
    await evaluate('new Promise(resolve => requestAnimationFrame(() => resolve(true)))');
  };
  const upload = (contents, name) => until(() => evaluate(`(() => {
    const input = document.querySelector('.batch-main > .batch-controls input[type=file]');
    if (!input || input.disabled) return false;
    const transfer = new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(contents)}], ${JSON.stringify(name)}));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`), `upload ${name}`);
  const status = () => evaluate("document.querySelector('.batch-main [role=status]')?.textContent");
  const download = (name) => until(() => readFile(join(directory, name)), name);

  await click('Batch');
  await upload(csv, 'mixed.csv');
  await until(() => evaluate("document.querySelectorAll('.batch-main select').length === 2"), 'batch mapping');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.batch-main select')].map(select => select.value)"), ['0', '1']);
  await click('Render rows');
  await click('中文样本甲');
  await evaluate(`(() => {
    const input = document.querySelector('div:not([hidden]) > .app [aria-label="AbML source"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'VHH.c(1)');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await click('Save row');
  await click('中文样本甲');
  assert.equal(await evaluate("document.querySelector('div:not([hidden]) > .app [aria-label=\"AbML source\"]').value"), 'VHH.c(1)');
  await click('Cancel row edit');
  await click('Results CSV');
  const results = (await download('multiab-results.csv')).toString();
  assert.match(results, /中文样本甲.*VHH\.c\(1\)/);
  assert.match(results, /错误样本","error/);
  await click('SVG ZIP');
  await download('multiab-svg.zip');
  const svgListing = execFileSync('unzip', ['-t', join(directory, 'multiab-svg.zip')], { encoding: 'utf8' });
  assert.match(svgListing, /No errors detected/);
  await click('PNG ZIP');
  await download('multiab-png.zip');
  assert.match(execFileSync('unzip', ['-t', join(directory, 'multiab-png.zip')], { encoding: 'utf8' }), /No errors detected/);
  const firstPng = execFileSync('unzip', ['-p', join(directory, 'multiab-png.zip'), '1-*.png']);
  assert.equal(firstPng.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');

  await evaluate(`(() => {
    const append = document.body.append.bind(document.body);
    document.body.append = (...nodes) => {
      const frame = nodes.find(node => node instanceof HTMLIFrameElement);
      if (frame) window.batchPrintUrl = frame.src;
      else append(...nodes);
    };
  })()`);
  await click('Print batch PDF');
  const printUrl = await until(() => evaluate('window.batchPrintUrl'), 'batch print markup');
  const markup = await evaluate(`fetch(${JSON.stringify(printUrl)}).then(response => response.text())`);
  assert.match(markup, /href="#row-1"/);
  assert.match(markup, /Original AbML\nVHH\.a\(1\)\n\nEdited AbML\nVHH\.c\(1\)/);
  assert.match(markup, /<section id="row-2"[^>]*><h1>错误样本/);
  const htmlFile = join(directory, 'batch.html');
  await writeFile(htmlFile, markup);

  await upload('Name\tAbML\nTSV sample\tVHH.a(1)\n', 'sample.tsv');
  await click('Render rows');
  await click('TSV sample');
  await click('Cancel row edit');
  await upload('Name,Expression,Alternate\n' + Array.from({ length: 1000 }, (_, i) => `Sample ${i + 1},VH.a(1:6)-CH1(2:7){1}-H(3:10){2}-CH2(4:11)-CH3(5:12)|VL.a(6:1)-CL(7:2){1}|VH.a(8:13)-CH1(9:14){1}-H(10:3){2}-CH2(11:4)-CH3(12:5)|VL.a(13:8)-CL(14:9){1},Alternate ${i + 1}`).join('\n'), 'scale.csv');
  await until(() => evaluate("document.querySelectorAll('.batch-main select option').length === 8"), 'CSV mapping');
  await evaluate(`(() => {
    const selects = document.querySelectorAll('.batch-main select');
    selects[1].value = '1';
    selects[1].dispatchEvent(new Event('change', { bubbles: true }));
    window.frameGaps = [];
    window.lastFrame = performance.now();
    function measure(now) { window.frameGaps.push(now - window.lastFrame); window.lastFrame = now; requestAnimationFrame(measure); }
    requestAnimationFrame(measure);
  })()`);
  const started = performance.now();
  await click('Render rows');
  await until(async () => (await status())?.includes('Rendered 1000 / 1000'), '1000 rows', 60000);
  const elapsed = Math.round(performance.now() - started);
  const rendering = await evaluate('({ frames: window.frameGaps.length, maxGap: Math.max(...window.frameGaps) })');
  assert(rendering.frames >= 2 && rendering.maxGap < 500, `Main-thread frame gap ${rendering.maxGap} ms`);
  await click('Next');
  assert.equal(await evaluate("document.querySelector('.batch-table tbody tr th').textContent"), 'Sample 21');
  assert.equal(await evaluate("document.querySelectorAll('.batch-table tbody tr').length"), 20);
  assert.equal(await evaluate("document.querySelectorAll('.batch-table tbody tr .batch-pass').length"), 20);
  assert.equal(await evaluate("document.querySelectorAll('.batch-table tbody img').length"), 20);
  if (process.env.MULTIAB_BATCH_SCREENSHOT) {
    const shot = await request('Page.captureScreenshot', { format: 'png' });
    await writeFile(process.env.MULTIAB_BATCH_SCREENSHOT, Buffer.from(shot.data, 'base64'));
  }

  const endpoint = process.env.MULTIAB_SEQUENCE_TEST_URL ? loopbackEndpoint(process.env.MULTIAB_SEQUENCE_TEST_URL) : null;
  const useHmmFixture = endpoint !== null || process.env.MULTIAB_SEQUENCE_MOCK === '1';
  let fixture = {
    text: '>fixture\nACDE', name: 'fixture.fasta', format: 'fasta', id: 'Annotated fixture',
    response: { molecules: [{ id: 'Annotated fixture', abml: 'X(1)[LENGTH:4]\nASEQ(1)=ACDE;', pending: ['Unassigned residues'], specificity_note: 'Test response' }] },
  };
  if (useHmmFixture) {
    const folder = join(directory, 'sequence-mock');
    execFileSync(process.env.PYTHON_BIN ?? 'python3', ['-m', 'apps.sequence_service.mock_acceptance', '--output', folder]);
    fixture = { text: await readFile(join(folder, 'mock-truth.csv'), 'utf8'), name: 'mock-truth.csv', format: 'csv', id: '模拟未识别', response: JSON.parse(await readFile(join(folder, 'mock-response.json'), 'utf8')) };
  }
  if (endpoint) await verifySequenceHttp(endpoint, base.origin, fixture);
  await evaluate(`(() => {
    const fixture = ${JSON.stringify(fixture)};
    const endpoint = ${JSON.stringify(endpoint)};
    const panel = document.querySelector('.sequence-import');
    panel.open = true;
    if (endpoint) {
      const field = panel.querySelector('input[type=url]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, endpoint);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const file = panel.querySelector('input[type=file]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([fixture.text], fixture.name));
    file.files = transfer.files;
    file.dispatchEvent(new Event('change', { bubbles: true }));
    if (!endpoint) window.fetch = async (url, options) => {
      const body = JSON.parse(options.body);
      if (String(url) !== 'http://localhost:8000/v1/annotate' || options.method !== 'POST' || body.format !== fixture.format || body.text !== fixture.text) throw new Error('Unexpected sequence request');
      return Response.json(fixture.response);
    };
  })()`);
  await click('Send for annotation');
  await click('Use annotation results');
  await click('Render rows');
  if (useHmmFixture) {
    await click('模拟配对');
    assert.match(await evaluate("document.querySelector('div:not([hidden]) > .app [aria-label=\"AbML source\"]').value"), /^VH\.a\(1\)\|VL\.b\(2\)\nASEQ\(1\)=/);
    await click('Cancel row edit');
  }
  await click(fixture.id);
  assert.match(await evaluate("document.querySelector('div:not([hidden]) > .app [aria-label=\"AbML source\"]').value"), /ASEQ\(1\)=ACDE/);

  await request('Page.navigate', { url: pathToFileURL(htmlFile).href });
  await until(() => evaluate("document.querySelectorAll('section').length === 5"), 'batch report');
  await evaluate('document.fonts.ready.then(() => true)');
  const printed = await request('Page.printToPDF', { preferCSSPageSize: true, printBackground: true });
  const pdf = Buffer.from(printed.data, 'base64');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal([...pdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length, 5);
  assert.match(pdf.toString('latin1'), /\/Dest \/row-1\b/);
  if (process.env.MULTIAB_TEST_PDF) await writeFile(process.env.MULTIAB_TEST_PDF, pdf);
  if (endpoint) console.log('Sequence acceptance passed: real FastAPI/HMMER, CSV/FASTA, 422 responses, CORS, and browser-to-editor import. Synthetic reference data only.');
  console.log(`Batch browser acceptance passed. Mixed-row exports and five-page linked PDF. 1,000 rows in ${elapsed} ms, maximum frame gap ${Math.round(rendering.maxGap)} ms.`);
});
