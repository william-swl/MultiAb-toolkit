import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { withBrowser } from './local-browser.mjs';
import { loopbackEndpoint } from './verify-sequence-http.mjs';

const retiredAbml = 'VH-CH1|VG-CG';
const csv = `编号,AbML,Alias\r\n中文样本甲,VHH.a(1),甲\r\n错误样本,${retiredAbml},乙\r\n中文样本丙,"VHH.b(1)[NOTE:demo, label]\nASEQ(1)=QNGTNGTP;",丙\r\n`;

function pdfStreams(pdf) {
  const raw = pdf.toString('latin1');
  return [...raw.matchAll(/(\d+) 0 obj\s*<<(?:(?!endobj)[\s\S])*?\/Length (\d+)\s*\/Filter \/FlateDecode\s*>>\s*stream\r?\n/g)]
    .map(match => {
      const start = match.index + match[0].length;
      return [Number(match[1]), inflateSync(pdf.subarray(start, start + Number(match[2]))).toString('latin1')];
    });
}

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
  const subclassSelect = `document.querySelector('div:not([hidden]) > .app [aria-label="Fc preset subclass"]')`;
  const projectMetadata = svg => evaluate(`JSON.parse(new DOMParser().parseFromString(${JSON.stringify(svg)}, 'image/svg+xml').querySelector('metadata').textContent)`);
  const status = () => evaluate("document.querySelector('.batch-main [role=status]')?.textContent");
  const setEndpoint = (endpoint) => evaluate(`(() => {
    const field = document.querySelector('.batch-main input[type=url]');
    if (field.disabled) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(endpoint)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  const download = async (name) => {
    try { return await until(async () => { const bytes = await readFile(join(directory, name)); return bytes.length ? bytes : false; }, name); }
    catch (error) {
      const state = await evaluate(`({error: document.querySelector('[role=alert]')?.textContent, status: document.querySelector('[role=status]')?.textContent})`);
      throw new Error(`${name}: ${JSON.stringify(state)}`, { cause: error });
    }
  };

  await until(() => evaluate("location.href !== 'about:blank' && !!document.querySelector('.editor-app')"), 'editor ready');
  const unloadPrevented = () => evaluate("!window.dispatchEvent(new Event('beforeunload', { cancelable: true }))");
  assert.equal(await unloadPrevented(), false, 'No Batch work needs an unload guard initially');
  await evaluate(`window.Worker = class extends Worker {
    constructor(...args) { super(...args); window.testBatchWorker = this; }
  }; true`);
  await click('Batch');
  assert.equal(await unloadPrevented(), false, 'Opening an empty Batch does not add an unload guard');
  await click('Dark theme');
  assert.equal(await evaluate("document.querySelector('div:not([hidden]) > .app').dataset.theme"), 'dark');
  await click('Light theme');

  const referenceFab = subclass => `VH(1)-CH1(2:5)[NOTE:@MultiAb:referenceFab][NOTE:@MultiAb:subclass=${subclass}]-H(3)[NOTE:@MultiAb:subclass=${subclass}]|VL(4)-CL(5:2)`;
  const englishRows = [
    'English one,"VH.a(1:2){1}-CH1(3:4){1}|VL.a(2:1){1}-CL(4:3){1}"',
    ...['IgG1', 'IgG4'].map(subclass => `${subclass},"${referenceFab(subclass)}"`),
  ];
  await upload(`ID,AbML\r\n${englishRows.join('\r\n')}\r\n`, 'english.csv');
  await until(() => evaluate("document.querySelectorAll('.batch-main select:not(:disabled)').length === 2"), 'English mapping');
  await click('Render rows');
  await until(async () => (await status())?.includes('Rendered 3 / 3 rows'), 'English rows rendered');
  assert.equal(await unloadPrevented(), true);
  await click('Editor');
  assert.equal(await unloadPrevented(), true, 'Loaded Batch work remains protected while Editor is visible');
  await click('Batch');
  assert.equal(await unloadPrevented(), true, 'Returning to Batch keeps its unload guard');
  assert.match(await status(), /Rendered 3 \/ 3 rows/);
  await click('Re-render rows');
  await until(async () => (await status())?.includes('Rendered 3 / 3 rows'), 'English rows rerendered without duplicates');
  await click('Dark theme');
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.batch-thumb img')).backgroundColor"), 'rgb(232, 236, 241)');
  assert.match(await evaluate("document.querySelector('.batch-thumb button').title"), /Exports render on light paper/);
  for (const width of [960, 640]) {
    await request('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    assert.equal(await evaluate("document.querySelector('.batch-table').getBoundingClientRect().right <= innerWidth"), true, `Batch table fits at ${width}px`);
  }
  await request('Emulation.clearDeviceMetricsOverride');
  await click('Open structure for row 1: English one');
  assert.match(await evaluate("document.querySelector('.row-context').textContent"), /Editing row English one/);
  const currentName = "document.querySelector('div:not([hidden]) > .app .molecule-name-field input')";
  assert.equal(await evaluate(`${currentName}.value`), '');
  await evaluate(`${currentName}.focus()`);
  await request('Input.insertText', { text: 'Row-only title' });
  await until(() => evaluate(`document.activeElement === ${currentName} && ${currentName}.value === 'Row-only title'`), 'typing a row name');
  await evaluate(`${currentName}.blur()`);
  await click('Save row');
  await click('Open structure for row 1: English one');
  assert.equal(await evaluate(`${currentName}.value`), 'Row-only title');
  await click('SVG');
  assert.match((await download('Row-only title.svg')).toString(), /data-molecule-name="true"[^>]*><tspan[^>]*>Row-only title/);
  await click('Cancel row edit');
  await click('Edit row 2: IgG1');
  assert.match(await evaluate("document.querySelector('.row-context').textContent"), /Editing row IgG1/);
  assert.equal(await evaluate(`${currentName}.value`), '');
  await click('Cancel row edit');
  await click('Light theme');
  await click('Download batch PDF');
  const englishPdf = await download('multiab-batch.pdf');
  assert.equal(englishPdf.subarray(0, 5).toString(), '%PDF-');
  assert.deepEqual(await evaluate("performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => name.includes('NotoSansSC'))"), []);
  assert.ok(englishPdf.length < 300000, `English-only PDF is ${englishPdf.length} bytes`);
  const streams = pdfStreams(englishPdf).map(([, stream]) => stream);
  assert.doesNotMatch(streams.join('\n'), /Row-only title/);
  // PDF operators use intrinsic diagram coordinates. The two Fab notes must not add a bond.
  const igg1Path = /63(?:\.0*)? 137(?:\.0*)? m\s+157(?:\.0*)? 89(?:\.0*)? l\s+S/;
  const igg4Path = /63(?:\.0*)? 89(?:\.0*)? m\s+157(?:\.0*)? 89(?:\.0*)? l\s+S/;
  const igg1Page = streams.find(stream => stream.includes('(IgG1) Tj') && stream.includes('(Row 2 - pass) Tj'));
  const igg4Page = streams.find(stream => stream.includes('(IgG4) Tj') && stream.includes('(Row 3 - pass) Tj'));
  const declaredPage = streams.find(stream => stream.includes('(English one) Tj') && stream.includes('(Row 1 - pass) Tj'));
  assert.match(declaredPage ?? '', igg4Path, 'Declared CH1 to CL disulfide is drawn in the detail PDF');
  for (const page of [igg1Page, igg4Page]) {
    assert.ok(page, 'Expected an exported row for the subclass fixture');
    assert.doesNotMatch(page, igg1Path);
    assert.doesNotMatch(page, igg4Path);
  }
  assert.doesNotMatch(streams.join('\n'), /Payload sites|Nonspecific ADC|\bADC\b/);
  await rename(join(directory, 'multiab-batch.pdf'), join(directory, 'english.pdf'));
  await upload('ID,AbML\nSubclass source,H(1)-CH2(2)[NOTE:@MultiAb:subclass=IgG1]-CH3(3)\n', 'subclass-source.csv');
  await click('Render rows');
  await click('Subclass source');
  await click('Modification');
  assert.equal(await evaluate(`${subclassSelect}.disabled`), false);
  assert.equal(await evaluate(`${subclassSelect}.value`), 'IgG1');
  await evaluate(`(() => {
    const field = document.querySelector('div:not([hidden]) > .app textarea[aria-label="AbML source"]');
    field.select();
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', field.value);
    field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  })()`);
  assert.equal(await evaluate(`${subclassSelect}.disabled`), false);
  await click('Save row');
  await click('Subclass source');
  await click('Modification');
  assert.equal(await evaluate(`${subclassSelect}.disabled`), false);
  await click('Cancel row edit');

  await upload(csv, 'mixed.csv');
  await until(() => evaluate("document.querySelectorAll('.batch-main select:not(:disabled)').length === 2"), 'batch mapping');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.batch-main select')].map(select => select.value)"), ['0', '1']);
  await click('Render rows');
  await click('错误样本');
  assert.equal(await evaluate("document.querySelector('div:not([hidden]) > .app [aria-label=\"AbML source\"]').value"), retiredAbml);
  await click('Cancel row edit');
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
  assert.equal(await evaluate(`!!document.querySelector('div:not([hidden]) > .app [aria-label="Domain ASEQ"]')`), false);
  const setSequence = (value) => evaluate(`(() => {
    const field = document.querySelector('div:not([hidden]) > .app [aria-label="AbML source"]');
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify('VHH.c(1)\nASEQ(1)=' + value + ';')});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await setSequence('ACDE');
  await rowButton('SVG');
  assert.match((await download('multiab.svg')).toString(), /ASEQ\(1\)=ACDE;/);
  await setSequence('FGHI');
  await rowButton('Save row');
  await until(async () => (await status())?.includes('Rendered 3 / 3 rows'), 'edited row saved');
  await click('Editor');
  assert.equal(await unloadPrevented(), true, 'Saved Batch row edits remain protected while Editor is visible');
  await click('Batch');
  await click('中文样本甲');
  assert.equal(await evaluate("document.querySelector('div:not([hidden]) > .app [aria-label=\"AbML source\"]').value"), 'VHH.c(1)\nASEQ(1)=FGHI;');
  await click('Cancel row edit');
  await click('Results CSV');
  const results = (await download('multiab-results.csv')).toString();
  const [header] = results.split(/\r?\n/);
  assert.match(header, /Resolved binding sites.*Binding targets/);
  assert.doesNotMatch(header, /Payload sites|Nonspecific ADC|Template reference disulfides/);
  assert.match(results, /中文样本甲.*VHH\.c\(1\)/);
  assert.match(results, /ASEQ\(1\)=FGHI;/);
  assert.match(results, /错误样本","error","",/);
  assert.match(results, /Unsupported domain type: VG/);
  assert.match(results, /\[N-SEQUON\].*NGT 2-4/);
  await click('SVG ZIP');
  await download('multiab-svg.zip');
  const svgListing = execFileSync('unzip', ['-t', join(directory, 'multiab-svg.zip')], { encoding: 'utf8' });
  assert.match(svgListing, /No errors detected/);
  await click('PNG ZIP');
  await download('multiab-png.zip');
  assert.match(execFileSync('unzip', ['-t', join(directory, 'multiab-png.zip')], { encoding: 'utf8' }), /No errors detected/);
  for (const format of ['svg', 'png']) {
    const entries = execFileSync('unzip', ['-Z1', join(directory, `multiab-${format}.zip`)], { encoding: 'utf8' });
    assert.deepEqual(entries.trim().split('\n').map(entry => entry.split('-', 1)[0]), ['1', '3']);
  }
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
  const reviewPage = pdfStreams(pdf).map(([, stream]) => stream).find(stream => stream.includes('[N-SEQUON]'));
  const reviewText = [...(reviewPage ?? '').matchAll(/\(((?:\\.|[^\\()])*)\) Tj/g)].map(([, text]) => text).join(' ');
  assert.match(reviewText, /NGT 2-4/, 'Batch detail PDF must include the sequence review and physical chain range');
  assert.match(reviewText, /NGT 5-7.*following Pro reduces glycosylation likelihood/);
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
  assert.equal(await evaluate("document.querySelector('.batch-table tbody tr th button.link').textContent"), 'Sample 21');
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
    await rename(join(directory, 'multiab-batch.pdf'), join(directory, 'scale.pdf'));
  }

  await upload('ID,AbML\n' + Array.from({ length: 21 }, (_, i) => `Invalid ${i + 1},BROKEN`).join('\n'), 'filtered.csv');
  await click('Render rows');
  await until(() => evaluate("[...document.querySelectorAll('.filters button')].some(button => button.textContent === 'Error21' && !document.querySelector('.batch-main input[aria-label=\"Table file\"]').disabled)"), 'error filter ready');
  await click('Error21');
  await click('Next');
  await click('Edit row 21: Invalid 21');
  await evaluate(`(() => {
    const source = document.querySelector('div:not([hidden]) > .app textarea[aria-label="AbML source"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(source, 'VHH.a');
    source.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await click('Save row');
  await until(() => evaluate("document.querySelector('.batch-pages span')?.textContent === 'Page 1 of 1'"), 'clamped error page');
  assert.equal(await evaluate("document.querySelectorAll('.batch-table tbody tr').length"), 20);

  if (process.env.MULTIAB_SEQUENCE_TEST_URL) {
    const endpoint = loopbackEndpoint(process.env.MULTIAB_SEQUENCE_TEST_URL);
    const folder = join(directory, 'sequence-batch');
    execFileSync(process.env.PYTHON_BIN ?? 'python3', ['-m', 'apps.sequence_service.mock_acceptance', '--output', folder]);
    const [header, first, second, third] = (await readFile(join(folder, 'mock-truth.csv'), 'utf8')).trim().split(/\r?\n/);
    const expected = JSON.parse(await readFile(join(folder, 'mock-response.json'), 'utf8')).molecules;
    await upload('ID,Chain,Sequence\nInvalid,chain,AC1\n', 'invalid-sequences.csv');
    await until(() => evaluate("!!document.querySelector('.batch-main input[type=url]')"), 'sequence columns detected');
    assert.equal(await setEndpoint(endpoint), true);
    await click('Annotate and render');
    await until(() => evaluate("document.querySelector('.batch-main [role=alert]')?.textContent.includes('Invalid amino-acid sequence')"), 'API error retained');
    assert.equal(await evaluate("document.querySelectorAll('.batch-table tbody tr').length"), 0);

    await upload([header, first, third, second].join('\r\n'), 'molecule-sequences.csv');
    await click('Annotate and render');
    await until(async () => (await status())?.includes('Rendered 2 molecules'), 'two annotated molecules');
    assert.equal(await setEndpoint(new URL('/batch-rerun-missing', endpoint).href), true);
    await click('Re-annotate and render');
    await until(() => evaluate("!!document.querySelector('.batch-main [role=alert]')"), 'changed endpoint fails on re-annotation');
    assert.equal(await setEndpoint(endpoint), true);
    await click('Annotate and render');
    await until(async () => (await status())?.includes('Rendered 2 molecules'), 're-annotation recovers without another upload');
    const displayed = await evaluate("Array.from(document.querySelectorAll('.batch-table tbody tr'), row => ({ id: row.querySelector('th button.link').textContent, diagram: row.querySelector('img').naturalWidth, notes: row.lastElementChild.textContent }))");
    assert.deepEqual(displayed.map(({ id }) => id), expected.map(({ id }) => id));
    assert.ok(displayed.every(({ diagram, notes }) => diagram > 0 && notes.includes('Stoichiometry is not inferred')));
    await click(expected[0].id);
    assert.equal(await evaluate("document.querySelector('div:not([hidden]) > .app [aria-label=\"AbML source\"]').value"), expected[0].abml);
    await click('Modification');
    assert.equal(await evaluate(`${subclassSelect}.disabled`), true, 'This fixture has no Fc chain');
    await click('Save row');
    await rename(join(directory, 'multiab-results.csv'), join(directory, 'mixed-results.csv'));
    await click('Results CSV');
    const sequenceResults = (await download('multiab-results.csv')).toString();
    for (const { id, abml } of expected) {
      assert.ok(sequenceResults.includes(`"${id}","warning"`));
      for (const sequence of abml.matchAll(/ASEQ\(\d+\)=[A-Z]+;/g)) assert.ok(sequenceResults.includes(sequence[0]));
    }
    assert.match(sequenceResults, /Sequence import: Stoichiometry is not inferred/);
    await rename(join(directory, 'multiab-svg.zip'), join(directory, 'mixed-svg.zip'));
    await click('SVG ZIP');
    await download('multiab-svg.zip');
    const annotatedSvg = execFileSync('unzip', ['-p', join(directory, 'multiab-svg.zip'), '1-*.svg'], { encoding: 'utf8' });
    const annotated = await projectMetadata(annotatedSvg);
    assert.equal(annotated.abml, expected[0].abml);
    assert.deepEqual(annotated.provenance, { source: 'batch-sequences' });
    assert.ok(!(annotated.annotations.domains ?? []).some(domain => ['H', 'CH2', 'CH3'].includes(domain.domain_type) && domain.eu));

    await click('Download batch PDF');
    const sequencePdf = await download('multiab-batch.pdf');
    assert.equal([...sequencePdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length, 4);
    console.log('Batch sequence CSV acceptance passed with FastAPI/HMMER: invalid input, interleaved chains, two diagrams, Editor, CSV and PDF.');
  }

  if (process.env.MULTIAB_NUMBERING_TEST_URL) {
    const endpoint = loopbackEndpoint(process.env.MULTIAB_NUMBERING_TEST_URL);
    const publicFixture = await readFile(new URL('../apps/sequence_service/acceptance/patent-truth.csv', import.meta.url), 'utf8');
    const chains = publicFixture.split(/\r?\n/).filter(line => line.startsWith('trastuzumab,'));
    assert.equal(chains.length, 2);
    await upload(['ID,Chain,Sequence', ...chains.map(line => line.split(',').slice(0, 3).join(','))].join('\n'), 'numbering.csv');
    await until(() => evaluate("!!document.querySelector('.batch-main input[type=url]')"), 'numbering sequence columns');
    assert.equal(await setEndpoint(endpoint), true);
    await click('Annotate and render');
    await click('trastuzumab');
    await click('Sequences');
    const hover = async type => {
      await evaluate(`(() => {
        const editor = document.querySelector('div:not([hidden]) > .app');
        const domain = editor.querySelector('[aria-label^="Select ${type}("]')?.closest('.cs-domain');
        const site = domain?.querySelector('.cs-residue[data-residue="10"]');
        site?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      })()`);
      return evaluate(`document.querySelector('div:not([hidden]) > .app .cs-residue-tooltip')?.textContent ?? ''`);
    };
    await until(async () => /Kabat \d+[A-Z]*IMGT \d+[A-Z]*.*backend annotation/.test(await hover('VH')), 'verified backend Kabat and IMGT tooltip');
    await until(async () => /IMGT [\d.]+EU \d+.*backend annotation/.test(await hover('CH1')), 'verified backend EU and IMGT C-domain tooltip');

    await rename(join(directory, 'multiab.svg'), join(directory, 'previous-row.svg'));
    await rowButton('SVG');
    const before = await projectMetadata((await download('multiab.svg')).toString());
    assert.equal(before.version, 2);
    assert.deepEqual(before.provenance, { source: 'batch-sequences', backendAnnotation: 'whole-chain' });
    const sequences = new Map(Array.from(before.abml.matchAll(/ASEQ\((\d+)\)=([A-Z]+);/g), ([, id, aseq]) => [Number(id), aseq]));
    const numbered = before.annotations.domains.flatMap(({ domain_id, eu, variable_numbering }) =>
      [...(eu ? [eu] : []), ...(variable_numbering ?? [])].map(map => [domain_id, map]));
    assert.deepEqual([...new Set(numbered.map(([, map]) => map.scheme))].sort(), ['EU', 'IMGT', 'Kabat']);
    for (const [id, map] of numbered) {
      const aseq = sequences.get(id);
      assert.equal(map.aseq_sha256, createHash('sha256').update(aseq, 'ascii').digest('hex'));
      assert.ok(map.residues.every(site => aseq[site.domain_position - 1] === site.observed));
    }

    const updated = before.abml.replace(/VH[^\r\n|]*?(?=-)/, '$&[NOTE:Batch review]');
    assert.notEqual(updated, before.abml);
    await evaluate(`(() => {
      const source = document.querySelector('div:not([hidden]) > .app textarea[aria-label="AbML source"]');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(source, ${JSON.stringify(updated)});
      source.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await click('Save row');
    await rename(join(directory, 'multiab-svg.zip'), join(directory, 'mixed-svg.zip'));
    await click('SVG ZIP');
    await download('multiab-svg.zip');
    const saved = await projectMetadata(execFileSync('unzip', ['-p', join(directory, 'multiab-svg.zip'), '1-trastuzumab.svg'], { encoding: 'utf8' }));
    assert.equal(saved.abml, updated);
    assert.deepEqual(saved.annotations.domains, before.annotations.domains);
    console.log('Batch numbering acceptance passed: real EU, Kabat and IMGT, exact ASEQ binding, row edit and project SVG ZIP.');
  }

  await evaluate("window.testBatchWorker.dispatchEvent(new ErrorEvent('error'))");
  await until(() => evaluate("document.querySelector('.batch-main [role=alert]')?.textContent.includes('worker stopped')"), 'worker failure shown');
  assert.equal(await evaluate(`(() => {
    const batch = document.querySelector('.batch-main');
    return batch.querySelector('[aria-label="Table file"]').disabled &&
      [...batch.querySelectorAll('.batch-step button, .batch-table button, [aria-label="Batch exports"] button')]
        .filter((button) => !['Download batch PDF', 'SVG ZIP', 'PNG ZIP'].includes(button.textContent)).every((button) => button.disabled);
  })()`), true);

  console.log(`Batch browser acceptance passed. Mixed-row exports and five-page linked PDF. 1,000 rows in ${elapsed} ms, maximum frame gap ${Math.round(rendering.maxGap)} ms.`);
});
