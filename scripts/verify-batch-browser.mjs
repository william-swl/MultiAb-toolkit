import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withBrowser } from './local-browser.mjs';
import { loopbackEndpoint, verifySequenceHttp } from './verify-sequence-http.mjs';

const csv = '编号,AbML,Alias\r\n中文样本甲,VHH.a(1),甲\r\n错误样本,BROKEN,乙\r\n中文样本丙,"VHH.b(1)[NOTE:demo, label]",丙\r\n';

await withBrowser(async ({ request, evaluate, until, base, directory }) => {
  await request('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  await request('Page.navigate', { url: base.href });
  const click = async (label) => {
    const expr = `Array.from(document.querySelectorAll('button')).find(button => button.offsetWidth && !button.disabled && (button.textContent.trim() === ${JSON.stringify(label)} || button.getAttribute('aria-label') === ${JSON.stringify(label)}))`;
    await until(() => evaluate(`(() => { const button = ${expr}; if (!button) return false; button.click(); return true; })()`), label);
    await evaluate('new Promise(resolve => requestAnimationFrame(() => resolve(true)))');
  };
  const upload = (contents, name, binary = false) => until(() => evaluate(`(() => {
    const input = document.querySelector('.batch-main input[aria-label="Table file"]');
    if (!input || input.disabled) return false;
    const transfer = new DataTransfer();
    transfer.items.add(new File([${binary ? `Uint8Array.from(atob(${JSON.stringify(contents)}), c => c.charCodeAt(0))` : JSON.stringify(contents)}], ${JSON.stringify(name)}));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`), `upload ${name}`);
  const status = () => evaluate("document.querySelector('.batch-main [role=status]')?.textContent");
  const download = async (name) => {
    try { return await until(async () => { const bytes = await readFile(join(directory, name)); return bytes.length ? bytes : false; }, name); }
    catch (error) {
      const state = await evaluate(`({error: document.querySelector('[role=alert]')?.textContent, status: document.querySelector('[role=status]')?.textContent})`);
      throw new Error(`${name}: ${JSON.stringify(state)}`, { cause: error });
    }
  };

  await until(() => evaluate("location.href !== 'about:blank' && !!document.querySelector('.editor-app')"), 'editor ready');
  await evaluate(`window.Worker = class extends Worker {
    constructor(...args) { super(...args); window.testBatchWorker = this; }
  }; true`);
  await click('Batch');
  await click('Dark theme');
  assert.equal(await evaluate("document.querySelector('div:not([hidden]) > .app').dataset.theme"), 'dark');
  await click('Light theme');

  await upload('ID,AbML\r\nEnglish one,"VH.a(1:2){1}-CH1(3:4){1}|VL.a(2:1){1}-CL(4:3){1}"\r\n', 'english.csv');
  await until(() => evaluate("document.querySelectorAll('.batch-main select:not(:disabled)').length === 2"), 'English mapping');
  await click('Render rows');
  await click('Download batch PDF');
  const englishPdf = await download('multiab-batch.pdf');
  assert.equal(englishPdf.subarray(0, 5).toString(), '%PDF-');
  assert.deepEqual(await evaluate("performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => name.includes('NotoSansSC'))"), []);
  assert.ok(englishPdf.length < 300000, `English-only PDF is ${englishPdf.length} bytes`);
  await rename(join(directory, 'multiab-batch.pdf'), join(directory, 'english.pdf'));
  await upload(csv, 'mixed.csv');
  await until(() => evaluate("document.querySelectorAll('.batch-main select:not(:disabled)').length === 2"), 'batch mapping');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.batch-main select')].map(select => select.value)"), ['0', '1']);
  await click('Render rows');
  await click('中文样本甲');
  await evaluate(`(() => {
    const input = document.querySelector('div:not([hidden]) > .app [aria-label="AbML source"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'VHH.c(1)');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const rowButton = async (label) => {
    const { x, y } = await evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((item) => item.offsetWidth && item.textContent === ${JSON.stringify(label)});
      const rect = button.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await request('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await request('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  await click('VHH1');
  const setSequence = (value) => evaluate(`(() => {
    const field = document.querySelector('div:not([hidden]) > .app [aria-label="Domain ASEQ"]');
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await setSequence('ACDE');
  await rowButton('SVG');
  assert.match((await download('multiab.svg')).toString(), /ASEQ\(1\)=ACDE;/);
  await setSequence('FGHI');
  await rowButton('Save row');
  await click('中文样本甲');
  assert.equal(await evaluate("document.querySelector('div:not([hidden]) > .app [aria-label=\"AbML source\"]').value"), 'VHH.c(1)\nASEQ(1)=FGHI;');
  await click('Cancel row edit');
  await click('Results CSV');
  const results = (await download('multiab-results.csv')).toString();
  assert.match(results, /Resolved binding sites.*Binding targets.*Nonspecific ADC/);
  assert.match(results, /中文样本甲.*VHH\.c\(1\)/);
  assert.match(results, /ASEQ\(1\)=FGHI;/);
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

  await click('Download batch PDF');
  const pdf = await download('multiab-batch.pdf');
  const pdfText = pdf.toString('latin1');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal([...pdfText.matchAll(/\/Type\s*\/Page\b/g)].length, 5);
  const pageTree = pdfText.match(/\/Type \/Pages\s+\/Kids \[([^\]]+)\]/);
  assert.ok(pageTree, 'Missing PDF page tree');
  const pageIds = [...pageTree[1].matchAll(/(\d+) 0 R/g)].map((match) => match[1]);
  const destinations = [...pdfText.matchAll(/\/Subtype \/Link\b[^\r\n]*\/Dest \[(\d+) 0 R/g)].map((match) => match[1]);
  assert.deepEqual(destinations, [...pageIds.slice(1, 4), pageIds[2]]);
  assert.match(pdfText, /\/ToUnicode/);
  if (process.env.MULTIAB_TEST_PDF) await writeFile(process.env.MULTIAB_TEST_PDF, pdf);
  await rename(join(directory, 'multiab-batch.pdf'), join(directory, 'mixed.pdf'));

  const workbook = join(directory, 'workbook');
  await mkdir(join(workbook, 'xl', 'worksheets'), { recursive: true });
  await mkdir(join(workbook, 'xl', '_rels'));
  await mkdir(join(workbook, '_rels'));
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
  const sheet = `<worksheet xmlns="${main}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ID</t></is></c><c r="B1" t="inlineStr"><is><t>AbML</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>工作簿样本</t></is></c><c r="B2" t="inlineStr"><is><t>VHH.a(1)</t></is></c></row></sheetData></worksheet>`;
  await Promise.all([
    writeFile(join(workbook, '[Content_Types].xml'), '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    writeFile(join(workbook, '_rels', '.rels'), `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    writeFile(join(workbook, 'xl', 'workbook.xml'), `<workbook xmlns="${main}" xmlns:r="${office}"><sheets><sheet name="Batch" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    writeFile(join(workbook, 'xl', '_rels', 'workbook.xml.rels'), `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    writeFile(join(workbook, 'xl', 'worksheets', 'sheet1.xml'), sheet),
  ]);
  const xlsx = join(directory, 'sample.xlsx');
  execFileSync('zip', ['-q', '-r', xlsx, '.'], { cwd: workbook });
  await upload((await readFile(xlsx)).toString('base64'), 'sample.xlsx', true);
  await click('Render rows');
  await click('工作簿样本');
  await click('Cancel row edit');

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

  if (process.env.MULTIAB_TEST_LARGE_PDF === '1') {
    const startedPdf = performance.now();
    await click('Download batch PDF');
    const scalePdf = await until(() => readFile(join(directory, 'multiab-batch.pdf')), '1,000-row PDF', 60000);
    assert.equal([...scalePdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length, 1043);
    console.log(`1,000-row PDF downloaded in ${Math.round(performance.now() - startedPdf)} ms (${scalePdf.length} bytes).`);
  }

  await upload('ID,AbML\n' + Array.from({ length: 21 }, (_, i) => `Invalid ${i + 1},BROKEN`).join('\n'), 'filtered.csv');
  await click('Render rows');
  await until(() => evaluate("[...document.querySelectorAll('.filters button')].some(button => button.textContent === 'Error21' && !document.querySelector('.batch-main input[aria-label=\"Table file\"]').disabled)"), 'error filter ready');
  await click('Error21');
  await click('Next');
  await click('Invalid 21');
  await evaluate(`(() => {
    const source = document.querySelector('div:not([hidden]) > .app textarea[aria-label="AbML source"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(source, 'VHH.a');
    source.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await click('Save row');
  await until(() => evaluate("document.querySelector('.batch-pages span')?.textContent === 'Page 1 of 1'"), 'clamped error page');
  assert.equal(await evaluate("document.querySelectorAll('.batch-table tbody tr').length"), 20);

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

  await click('Cancel row edit');
  await evaluate("window.testBatchWorker.dispatchEvent(new ErrorEvent('error'))");
  await until(() => evaluate("document.querySelector('.batch-main [role=alert]')?.textContent.includes('worker stopped')"), 'worker failure shown');
  assert.equal(await evaluate(`(() => {
    const batch = document.querySelector('.batch-main');
    return batch.querySelector('[aria-label="Table file"]').disabled &&
      [...batch.querySelectorAll('button')].filter((button) => ['Render rows', 'Results CSV', ${JSON.stringify(fixture.id)}].includes(button.textContent)).every((button) => button.disabled);
  })()`), true);

  if (endpoint) console.log('Sequence acceptance passed: real FastAPI/HMMER, CSV/FASTA, 422 responses, CORS, and browser-to-editor import. Synthetic reference data only.');
  console.log(`Batch browser acceptance passed. Mixed-row exports and five-page linked PDF. 1,000 rows in ${elapsed} ms, maximum frame gap ${Math.round(rendering.maxGap)} ms.`);
});
