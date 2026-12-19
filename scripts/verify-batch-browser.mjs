const exportDate = new Date().toISOString().slice(0,10);
import { sessionDownload } from './local-browser.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { pdfText, withBrowser } from './local-browser.mjs';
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
    if (['Results CSV','PNG ZIP','AbML ZIP','Batch summary PDF','Download all sequence PDFs (ZIP)'].includes(label)) {
      await until(() => evaluate(`(() => {
        document.querySelectorAll('.bd-export').forEach(m=>m.open=false);
        const menu = document.querySelector('.bd-group:has([aria-expanded=true]) .bd-export');
        if (!menu || menu.querySelector('summary').ariaDisabled === 'true') return false;
        menu.open = true;
        return true;
      })()`), 'open batch export');
    }
    const expr = `Array.from(document.querySelectorAll('button')).find(button => !button.closest('[inert],.bd-export:not([open])') && button.offsetWidth && !button.disabled && (button.textContent.trim() === ${JSON.stringify(label)} || button.getAttribute('aria-label') === ${JSON.stringify(label)}))`;
    await until(() => evaluate(`(() => { const button = ${expr}; if (!button) return false; button.click(); return true; })()`), label);
    await evaluate('new Promise(resolve => requestAnimationFrame(() => resolve(true)))');
    if (/Download (sequence PDF for row|all sequence PDFs)|下载第/.test(label)) {
      await evaluate('new Promise(resolve => requestAnimationFrame(() => resolve(true)))');
      const action = await evaluate("document.querySelector('.confirm-dialog[open] :is(.primary,.danger)')?.textContent");
      if (action) {
        assert.match(action, /Download anyway|仍然下载/);
        await evaluate("document.querySelector('.confirm-dialog[open] :is(.primary,.danger)').click()");
      }
    }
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
  const subclassSelect = `document.querySelector('.workspace-view[data-active=true] > .editor-app [aria-label="Fc preset subclass"]')`;
  const status = () => evaluate("document.querySelector('.batch-main [role=status]')?.textContent");
  const setEndpoint = (endpoint) => evaluate(`(() => {
    const field = document.querySelector('.batch-main input[type=url]');
    if (field.disabled) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(endpoint)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  let sessionCount = 0;
  async function rowSession() {
    const session = JSON.parse((await download(await sessionDownload(directory, until))).toString());
    assert.equal(session.version, 3);
    await rename(join(directory, await sessionDownload(directory, until)),join(directory, 'v2-'+(++sessionCount)+'.json'));
    const row = session.groups.filter(g=>g.origin==='parsed')[0].rows[0];
    return {...row, abml:row.source};
  }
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
  const original = await evaluate("document.querySelector('.editor-app textarea[aria-label=\"AbML source\"]').value");
  const topBar = "document.querySelector('.topbar')";
  await evaluate(`window.sharedTopBar = ${topBar}; true`);
  const geometry = () => evaluate(`(() => {
    const { x, y, width, height } = document.querySelector('.editor-app .viewport').getBoundingClientRect();
    return { x, y, width, height };
  })()`);
  await until(() => evaluate("getComputedStyle(document.querySelector('.workspace-view')).position === 'absolute'"), 'editor styles load');
  await until(() => evaluate("getComputedStyle(document.querySelector('.workspace-view')).transform === 'none'"), 'initial editor transition completes');
  const viewport = await geometry();

  await click('Start from sequences');
  const modalFrame = () => evaluate(`(() => {
    const dialog = document.querySelector('.sequence-dialog');
    return [...dialog.querySelectorAll('header, footer')].map(node => node.getBoundingClientRect().top);
  })()`);
  const frame = await modalFrame();
  for (let i = 0; i < 3; i++) await click('Add chain');
  await until(() => evaluate(`(() => {
    const dialog = document.querySelector('.sequence-dialog');
    return dialog.querySelector('.sequence-dialog-body').scrollTop > 0
      && document.activeElement === dialog.querySelector('li:last-child textarea');
  })()`), 'new chain scrolls and takes focus');
  assert.deepEqual(await modalFrame(), frame);
  await evaluate(`(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['>Replacement\\nACDE'], 'replacement.fasta'));
    document.querySelector('.sequence-dialog header').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
  })()`);
  await until(() => evaluate(`(() => {
    const rows = document.querySelectorAll('.sequence-chains li');
    return rows.length === 1 && rows[0].querySelector('textarea').value === 'ACDE';
  })()`), 'dialog header drop replaces the entire chain list');
  await click('Cancel');
  await evaluate("document.querySelector('.confirm-dialog[open] .danger').click()");
  await click('Clear canvas');
  await evaluate("document.querySelector('.confirm-dialog[open] .danger').click()");
  await until(() => evaluate("Boolean(document.querySelector('.toast-action'))"), 'clear notification includes Undo');
  const toast = await evaluate(`(() => {
    const layer = document.querySelector('.toast-layer');
    const { right, bottom } = layer.getBoundingClientRect();
    const bounds = layer.firstElementChild.getBoundingClientRect();
    return { x: bounds.left + 20, y: bounds.top + 18, right: innerWidth - right, bottom: innerHeight - bottom };
  })()`);
  assert.equal(toast.right, 12);
  assert.equal(toast.bottom, 12);
  await request('Input.dispatchMouseEvent', { type: 'mouseMoved', x: toast.x, y: toast.y });
  await until(() => evaluate("Boolean(document.querySelector('.toast[data-paused]'))"), 'toast timer paused by hover');
  await new Promise(resolve => setTimeout(resolve, 3650));
  assert.equal(await evaluate("Boolean(document.querySelector('.toast-action'))"), true);
  await evaluate("document.querySelector('.toast-dismiss').focus()");
  await request('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 20, y: 20 });
  assert.equal(await evaluate("Boolean(document.querySelector('.toast[data-paused]'))"), true, 'focus keeps the timer paused after the pointer leaves');
  await evaluate("document.querySelector('.toast-dismiss').blur()");
  await until(() => evaluate("!document.querySelector('.toast')"), 'success notification expires when both pause conditions clear');
  await click('Undo');
  assert.equal(await evaluate("document.querySelector('.editor-app textarea[aria-label=\"AbML source\"]').value"), original);

  await click('Collection');
  assert.equal(await evaluate(`window.sharedTopBar === ${topBar}`), true);
  await until(() => evaluate("getComputedStyle(document.querySelector('.workspace-view[inert]')).visibility === 'hidden'"), 'inactive editor fades out');
  const inactiveViewport = await geometry();
  assert.deepEqual([inactiveViewport.width, inactiveViewport.height], [viewport.width, viewport.height], 'inactive canvas keeps its measured size');
  await click('Editor');
  await until(() => evaluate("getComputedStyle(document.querySelector('.workspace-view[data-active=true]')).transform === 'none'"), 'editor transition completes');
  assert.deepEqual(await geometry(), viewport);
  await click('Collection');
  assert.equal(await unloadPrevented(), false, 'Opening an empty Batch does not add an unload guard');
  await evaluate("window.testBatchWorker.dispatchEvent(new MessageEvent('message', { data: { kind: 'fastaRows', mode: 'replace', rows: [] } }))");
  await until(() => evaluate(`(() => {
    const exports = [...document.querySelectorAll('[aria-label="Batch exports"] button')];
    return ['Results CSV', 'AbML ZIP'].every(label => exports.find(button => button.textContent === label)?.disabled);
  })()`), 'CSV and AbML exports are disabled with no result rows');

  const referenceFab = 'VH(1)-CH1(2:5)-H(3)|VL(4)-CL(5:2)';
  const englishRows = [
    'English one,"VH.a(1:2){1}-CH1(3:4){1}|VL.a(2:1){1}-CL(4:3){1}"',
    ...['IgG1', 'IgG4'].map(subclass => `${subclass},"${referenceFab}"`),
  ];
  await upload(`ID,AbML\r\n${englishRows.join('\r\n')}\r\n`, 'english.csv');
  await until(() => evaluate("document.querySelectorAll('.batch-main .mapping select:not(:disabled)').length === 2"), 'English mapping');
  await click('Render rows');
  await until(async () => (await status())?.includes('Rendered 3 / 3 rows'), 'English rows rendered');
  assert.equal(await unloadPrevented(), true);
  await click('Editor');
  assert.equal(await unloadPrevented(), true, 'Loaded Batch work remains protected while Editor is visible');
  await click('Collection');
  assert.equal(await unloadPrevented(), true, 'Returning to Batch keeps its unload guard');
  assert.match(await status(), /Rendered 3 \/ 3 rows/);
  await click('Render rows');
  await until(async () => (await status())?.includes('Rendered 3 / 3 rows'), 'English rows rerendered without duplicates');
  const rowPdfContrast = () => evaluate(`(async () => {
    const button = document.querySelector('.batch-download-pdf');
    await Promise.all(button.getAnimations().map(animation => animation.finished));
    const style = getComputedStyle(button);
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const paint = color => {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const luminance = rgb => rgb.map(value => value / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
      .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    paint(getComputedStyle(button.closest('.batch-table')).backgroundColor);
    const background = luminance(paint(style.backgroundColor));
    const foreground = luminance(paint(style.color));
    return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
  })()`);
  const lightPdfContrast = await rowPdfContrast();
  assert.ok(lightPdfContrast >= 4.5, `Light row PDF button contrast: ${lightPdfContrast.toFixed(2)}`);
  assert.match(await evaluate("document.querySelector('.batch-thumb button').dataset.hint"), /Exports render on light paper/);
  const sequenceToggle = "document.querySelector('.batch-results .check input[type=checkbox]')";
  assert.equal(await evaluate('!!'+sequenceToggle),false);
  for (const width of [960, 640]) {
    await request('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    assert.equal(await evaluate("document.querySelector('.batch-table').getBoundingClientRect().right <= innerWidth"), true, `Batch table fits at ${width}px`);
  }
  await request('Emulation.clearDeviceMetricsOverride');
  await click('Open structure for row 1: English one');
  assert.match(await evaluate("document.querySelector('.row-context').textContent"), /English one/);
  const currentName = "document.querySelector('.workspace-view[data-active=true] > .editor-app .toolbar-name-input')";
  assert.equal(await evaluate(`${currentName}.value`), 'English one');
  const rowSource = "document.querySelector('.workspace-view[data-active=true] > .editor-app textarea.source')";
  const priorSource = await evaluate(`${rowSource}.value`);
  await click('Mini');
  assert.equal(await evaluate(`(() => {
    const field = ${rowSource};
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'VHH-L-VHH');
    field.focus();
    field.setSelectionRange(0, 0);
    return !field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  })()`), true);
  await until(() => evaluate(`!${rowSource}.readOnly && ${rowSource}.value === 'VHH-L-VHH'`), 'row Mini replacement');
  assert.equal(await evaluate(`${currentName}.value`), 'English one');
  await click('Undo');
  assert.equal(await evaluate(`${rowSource}.value`), priorSource);
  await evaluate(`${currentName}.focus()`);
  await evaluate(`${currentName}.select()`);
  await request('Input.insertText', { text: 'Row-only title' });
  await until(() => evaluate(`document.activeElement === ${currentName} && ${currentName}.value === 'Row-only title'`), 'typing a row name');
  await evaluate(`${currentName}.blur()`);
  await click('Back to Batch');
  await click('Open structure for row 1: Row-only title');
  assert.equal(await evaluate(`${currentName}.value`), 'Row-only title');
  await click('Export session');
  assert.equal((await rowSession()).moleculeName, 'Row-only title');
  await click('Back to Batch');
  await click('IgG1');
  assert.match(await evaluate("document.querySelector('.row-context').textContent"), /IgG1/);
  assert.equal(await evaluate(`${currentName}.value`), 'IgG1');
  await click('Back to Batch');
  await click('Batch summary PDF');
  const englishPdf = await download('multiab-batch-' + exportDate + '.pdf');
  assert.equal(englishPdf.subarray(0, 5).toString(), '%PDF-');
  assert.deepEqual(await evaluate("performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => name.includes('NotoSansSC'))"), []);
  assert.ok(englishPdf.length < 300000, `English-only PDF is ${englishPdf.length} bytes`);
  const streams = pdfStreams(englishPdf).map(([, stream]) => stream);
  assert.match(streams.join('\n'), /Row-only title/);
  // Intrinsic PDF coordinates: the Fv spans facing edges, the CL–CH1 arc joins the lower edges.
  const fvPath = /94(?:\.0*)? 78(?:\.0*)? m\s+132(?:\.0*)? 78(?:\.0*)? l\s+S/;
  const constantPath = /167(?:\.0*)? 254(?:\.0*)? m\s+(?:[\d.]+ ){4}59(?:\.0*)? 254(?:\.0*)? c\s+S/;
  const goldStroke = /4\.5 w\s+0\.75 0\.48 0\.06 RG/g;
  const igg1Page = streams.find(stream => stream.includes('(IgG1) Tj') && stream.includes('(Row 2 - warning) Tj'));
  const igg4Page = streams.find(stream => stream.includes('(IgG4) Tj') && stream.includes('(Row 3 - warning) Tj'));
  const declaredPage = streams.find(stream => stream.includes('(Row-only title) Tj') && stream.includes('(Row 1 - pass) Tj'));
  assert.equal(declaredPage?.match(goldStroke)?.length, 2);
  assert.match(declaredPage ?? '', fvPath, 'Declared VH to VL disulfide is drawn in the detail PDF');
  assert.match(declaredPage ?? '', constantPath, 'Declared CH1 to CL disulfide is drawn in the detail PDF');
  for (const page of [igg1Page, igg4Page]) {
    assert.ok(page, 'Expected an exported row for the subclass fixture');
    assert.doesNotMatch(page, goldStroke, 'Subclass notes alone must not draw any disulfide');
  }
  assert.doesNotMatch(streams.join('\n'), /Payload sites|Nonspecific ADC|\bADC\b/);
  await rename(join(directory, 'multiab-batch-' + exportDate + '.pdf'), join(directory, 'english.pdf'));
  await upload('ID,AbML\nSubclass source,H(1)-CH2(2)-CH3(3)\n', 'subclass-source.csv');
  await click('Render rows');
  await click('Subclass source');
  await click('Modification');
  assert.equal(await evaluate(subclassSelect), null);
  await evaluate(`(() => {
    const field = document.querySelector('.workspace-view[data-active=true] > .editor-app textarea[aria-label="AbML source"]');
    field.select();
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', field.value);
    field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  })()`);
  assert.equal(await evaluate(subclassSelect), null);
  await click('Back to Batch');
  await click('Subclass source');
  await click('Modification');
  assert.equal(await evaluate(subclassSelect), null);
  await click('Back to Batch');

  await upload(csv, 'mixed.csv');
  await until(() => evaluate("document.querySelectorAll('.batch-main .mapping select:not(:disabled)').length === 2"), 'batch mapping');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.batch-main .mapping select')].map(select => select.value)"), ['0', '1']);
  await click('Render rows');
  await click('错误样本');
  assert.equal(await evaluate("document.querySelector('.workspace-view[data-active=true] > .editor-app [aria-label=\"AbML source\"]').value"), retiredAbml);
  await click('Back to Batch');
  await click('中文样本甲');
  await evaluate(`(() => {
    const input = document.querySelector('.workspace-view[data-active=true] > .editor-app [aria-label="AbML source"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, 'VHH.c(1)');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const rowButton = async (label) => {
    const { x, y } = await evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((item) => !item.closest('[inert]') && item.offsetWidth && (item.textContent === ${JSON.stringify(label)} || item.getAttribute('aria-label') === ${JSON.stringify(label)}));
      const rect = button.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await request('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await request('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  await click('1VHH');
  assert.equal(await evaluate(`!!document.querySelector('.workspace-view[data-active=true] > .editor-app [aria-label="Domain ASEQ"]')`), false);
  const setSequence = (value) => evaluate(`(() => {
    const field = document.querySelector('.workspace-view[data-active=true] > .editor-app [aria-label="AbML source"]');
    field.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify('VHH.c(1)\nASEQ(1)=' + value + ';')});
    field.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await setSequence('ACDE');
  await rowButton('Export session');
  const exportedRow = await rowSession();
  assert.equal(exportedRow.abml, 'VHH.c(1)');
  assert.deepEqual(exportedRow.sequences, [{ kind: 'ASEQ', id: 1, value: 'ACDE' }]);
  await setSequence('FGHI');
  await rowButton('Back to Batch');
  await until(async () => (await status())?.includes('Rendered 3 / 3 rows'), 'edited row saved');
  await click('Editor');
  assert.equal(await unloadPrevented(), true, 'Saved Batch row edits remain protected while Editor is visible');
  await click('Collection');
  await click('中文样本甲');
  assert.equal(await evaluate("document.querySelector('.workspace-view[data-active=true] > .editor-app [aria-label=\"AbML source\"]').value"), 'VHH.c(1)');
  await click('Back to Batch');
  await click('Results CSV');
  const results = (await download('multiab-results-' + exportDate + '.csv')).toString();
  const [header] = results.split(/\r?\n/);
  assert.match(header, /Resolved binding sites.*Binding targets/);
  assert.doesNotMatch(header, /Payload sites|Nonspecific ADC|Template reference disulfides/);
  assert.match(results, /中文样本甲.*VHH\.c\(1\)/);
  assert.doesNotMatch(results, /ASEQ\(/);
  assert.match(results, /错误样本","error","",/);
  assert.match(results, /Unsupported domain type: VG/);
  assert.match(header, /Diagnostic Codes,Diagnostics/);
  assert.doesNotMatch(results, /NGT 2-4/);
  await click('AbML ZIP');
  await download('multiab-abml-' + exportDate + '.zip');
  const abmlArchive = join(directory, 'multiab-abml-' + exportDate + '.zip');
  const abmlEntries = JSON.parse(execFileSync('python3', ['-c', `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    print(json.dumps([(name, archive.read(name).decode('utf-8')) for name in archive.namelist()]))
`, abmlArchive], { encoding: 'utf8' }));
  assert.deepEqual(abmlEntries, [
    ['1-中文样本甲.abml', 'VHH.c(1)'],
    ['3-中文样本丙.abml', 'VHH.b(1)[NOTE:demo, label]'],
  ]);
  assert.equal(await evaluate("document.body.innerText.includes('SVG ZIP')"), false);
  const thumbnail = index => evaluate(`fetch(document.querySelectorAll('.batch-thumb img')[${index}].src).then(r=>r.text())`);
  await click('PNG ZIP');
  await download('multiab-png-' + exportDate + '.zip');
  assert.match(execFileSync('unzip', ['-t', join(directory, 'multiab-png-' + exportDate + '.zip')], { encoding: 'utf8' }), /No errors detected/);
  const entries = execFileSync('python3', ['-c', 'import json, sys, zipfile; print(json.dumps(zipfile.ZipFile(sys.argv[1]).namelist()))',
    join(directory, 'multiab-png-' + exportDate + '.zip')], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(entries), ['1-中文样本甲.png', '3-中文样本丙.png','abml-manifest.csv']);
  const firstPng = execFileSync('unzip', ['-p', join(directory, 'multiab-png-' + exportDate + '.zip'), '1-*.png']);
  assert.equal(firstPng.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const lastSvg = await thumbnail(1);
  assert.doesNotMatch(lastSvg, /<title/);
  assert.ok(await evaluate(`(async () => {
    const img = new Image();
    img.src = 'data:image/png;base64,${firstPng.toString('base64')}';
    await img.decode();
    return img.width > 0 && img.height > 0;
  })()`));
  assert.doesNotMatch(lastSvg, /NOTE: demo/);
  assert.match(lastSvg, /font-size="18"[^>]*>Chain 1</);
  await click('Download sequence PDF for row 2: 错误样本');
  const failedReport = pdfStreams(await download('错误样本.pdf')).map(([, stream]) => stream).join('\n');
  assert.doesNotMatch(failedReport, /Diagnostics/);
  assert.match(failedReport, /Unsupported domain type: VG/);

  await click('Batch summary PDF');
  const pdf = await download('multiab-batch-' + exportDate + '.pdf');
  const rawPdf = pdf.toString('latin1');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal([...rawPdf.matchAll(/\/Type\s*\/Page\b/g)].length, 4);
  const pageTree = rawPdf.match(/\/Type \/Pages\s+\/Kids \[([^\]]+)\]/);
  assert.ok(pageTree, 'Missing PDF page tree');
  const pageIds = [...pageTree[1].matchAll(/(\d+) 0 R/g)].map((match) => match[1]);
  const destinations = [...rawPdf.matchAll(/\/Subtype \/Link\b[^\r\n]*\/Dest \[(\d+) 0 R/g)].map((match) => match[1]);
  assert.deepEqual(destinations, pageIds.slice(1, 4));
  assert.match(rawPdf, /\/ToUnicode/);
  const reportPages = pdfStreams(pdf).map(([, stream]) => stream);
  const content = reportPages.join('\n');
  assert.ok(content.includes(retiredAbml), 'invalid original topology retained');
  assert.doesNotMatch(content, /ASEQ|DSEQ|QNGTNGTP/);
  assert.doesNotMatch(content, /Engineering information|Potential N-linked glycosylation|Errors and warnings|Unsupported domain type: VG/);
  if (process.env.MULTIAB_TEST_PDF) await writeFile(process.env.MULTIAB_TEST_PDF, pdf);
  await rename(join(directory, 'multiab-batch-' + exportDate + '.pdf'), join(directory, 'mixed.pdf'));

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
  await click('Back to Batch');

  await upload('Name\tAbML\nTSV sample\tVHH.a(1)\n', 'sample.tsv');
  await click('Render rows');
  await click('TSV sample');
  await click('Back to Batch');
  await upload('Name,Expression,Alternate\n' + Array.from({ length: 1000 }, (_, i) => `Sample ${i + 1},VH.a(1:6)-CH1(2:7){1}-H(3:10){2}-CH2(4:11)-CH3(5:12)|VL.a(6:1)-CL(7:2){1}|VH.a(8:13)-CH1(9:14){1}-H(10:3){2}-CH2(11:4)-CH3(12:5)|VL.a(13:8)-CL(14:9){1},Alternate ${i + 1}`).join('\n'), 'scale.csv');
  await until(() => evaluate("document.querySelectorAll('.batch-main .mapping select option').length === 8"), 'CSV mapping');
  await evaluate(`(() => {
    const selects = document.querySelectorAll('.batch-main .mapping select');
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
    await click('Batch summary PDF');
    const scalePdf = await until(() => readFile(join(directory, 'multiab-batch-' + exportDate + '.pdf')), '1,000-row PDF', 60000);
    assert.equal([...scalePdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length, 1042);
    console.log(`1,000-row PDF downloaded in ${Math.round(performance.now() - startedPdf)} ms (${scalePdf.length} bytes).`);
    await rename(join(directory, 'multiab-batch-' + exportDate + '.pdf'), join(directory, 'scale.pdf'));
  }

  await upload('ID,AbML\n' + Array.from({ length: 21 }, (_, i) => `Invalid ${i + 1},BROKEN`).join('\n'), 'filtered.csv');
  await click('Render rows');
  await until(() => evaluate("[...document.querySelectorAll('.filters button')].some(button => button.textContent === 'Error 21' && !document.querySelector('.batch-main input[aria-label=\"Table file\"]').disabled)"), 'error filter ready');
  await click('Error 21');
  await click('Next');
  await click('Invalid 21');
  await evaluate(`(() => {
    const source = document.querySelector('.workspace-view[data-active=true] > .editor-app textarea[aria-label="AbML source"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(source, 'VHH.a');
    source.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await click('Back to Batch');
  await until(() => evaluate("document.querySelector('.batch-pages span')?.textContent === 'Rows 1–20 of 20'"), 'clamped error page');
  assert.equal(await evaluate("document.querySelectorAll('.batch-table tbody tr').length"), 20);

  if (process.env.MULTIAB_SEQUENCE_TEST_URL) {
    const endpoint = loopbackEndpoint(process.env.MULTIAB_SEQUENCE_TEST_URL);
    const folder = join(directory, 'sequence-batch');
    execFileSync(process.env.PYTHON_BIN ?? 'python3', ['-m', 'apps.sequence_service.mock_acceptance', '--output', folder]);
    const [header, first, second, third] = (await readFile(join(folder, 'mock-truth.csv'), 'utf8')).trim().split(/\r?\n/);
    const expected = JSON.parse(await readFile(join(folder, 'mock-response.json'), 'utf8')).molecules;
    await upload('ID,Chain,Sequence\nInvalid,chain,AC1\n', 'invalid-sequences.csv');
    await until(() => evaluate("[...document.querySelectorAll('.batch-main button')].some(button => button.textContent === 'Annotate and render')"), 'sequence columns detected');
    assert.equal(await setEndpoint(endpoint), true);
    await click('Annotate and render');
    await until(() => evaluate("document.querySelector('.batch-main .alert')?.textContent.includes('Invalid amino-acid sequence')"), 'API error retained');
    assert.ok(await evaluate("document.querySelectorAll('.batch-table tbody tr').length") > 0);

    await upload([header, first, third, second].join('\r\n'), 'molecule-sequences.csv');
    await click('Annotate and render');
    await until(async () => (await status())?.includes('Rendered 2 molecules'), 'two annotated molecules');
    assert.equal(await setEndpoint(new URL('/batch-rerun-missing', endpoint).href), true);
    await click('Annotate and render');
    await until(() => evaluate("!!document.querySelector('.batch-main .alert')"), 'changed endpoint fails on re-annotation');
    assert.equal(await setEndpoint(endpoint), true);
    await click('Annotate and render');
    await until(async () => (await status())?.includes('Rendered 2 molecules'), 're-annotation recovers without another upload');
    const displayed = await evaluate("Array.from(document.querySelectorAll('.batch-table tbody tr'), row => ({ id: row.querySelector('th button.link').textContent, diagram: row.querySelector('img').naturalWidth, notes: row.lastElementChild.textContent }))");
    assert.deepEqual(displayed.map(({ id }) => id), expected.map(({ id }) => id));
    assert.ok(displayed.every(({ diagram, notes }) => diagram > 0 && !notes.includes('Stoichiometry is not inferred')));
    await click(expected[0].id);
    assert.equal(await evaluate("document.querySelector('.workspace-view[data-active=true] > .editor-app [aria-label=\"AbML source\"]').value"), expected[0].abml);
    await click('Modification');
    assert.equal(await evaluate(subclassSelect), null);
    await click('Back to Batch');
    await rename(join(directory, 'multiab-results-' + exportDate + '.csv'), join(directory, 'mixed-results.csv'));
    await click('Results CSV');
    const sequenceResults = (await download('multiab-results-' + exportDate + '.csv')).toString();
    for (const { id, abml } of expected) {
      assert.ok(sequenceResults.includes(`"${id}","`));
      assert.ok(!abml.includes('ASEQ('));
    }
    assert.doesNotMatch(sequenceResults, /ASEQ\(/);
    assert.doesNotMatch(sequenceResults, /Stoichiometry is not inferred|specificity is unconfirmed/i);
    const annotatedSvg = await thumbnail(0);
    assert.match(annotatedSvg, /<svg/);
    assert.doesNotMatch(annotatedSvg, /<metadata>/);

    await click('Batch summary PDF');
    const sequencePdf = await download('multiab-batch-' + exportDate + '.pdf');
    assert.ok([...sequencePdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length === 1 + expected.length);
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
        const editor = document.querySelector('.workspace-view[data-active=true] > .editor-app');
        const domain = editor.querySelector('[aria-label^="Select ${type}("]')?.closest('.cs-domain');
        const site = domain?.querySelector('.cs-residue[data-residue="10"]');
        site?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      })()`);
      return evaluate(`document.querySelector('.workspace-view[data-active=true] > .editor-app .cs-residue-tooltip')?.textContent ?? ''`);
    };
    await until(async () => /Kabat \d+[A-Z]*IMGT \d+[A-Z]*.*backend annotation/.test(await hover('VH')), 'verified backend Kabat and IMGT tooltip');
    await until(async () => /IMGT [\d.]+EU \d+.*backend annotation/.test(await hover('CH1')), 'verified backend EU and IMGT C-domain tooltip');

    await rowButton('Export session');
    const before = await rowSession();
    assert.deepEqual(before.provenance, { source: 'batch-sequences', backendAnnotation: 'whole-chain' });
    const sequences = new Map((before.sequences ?? []).map(({ id, value }) => [id, value]));
    const numbered = before.domainAnnotations.flatMap(({ domain_id, eu, variable_numbering }) =>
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
      const source = document.querySelector('.workspace-view[data-active=true] > .editor-app textarea[aria-label="AbML source"]');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(source, ${JSON.stringify(updated)});
      source.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await click('Back to Batch');
    const svg = await thumbnail(0);
    assert.doesNotMatch(svg, /<metadata>/);
    await click('trastuzumab');
    await rowButton('Export session');
    const saved = await rowSession();
    assert.equal(saved.abml, updated);
    assert.deepEqual(saved.domainAnnotations, before.domainAnnotations);
    await click('Back to Batch');
    console.log('Batch numbering acceptance passed: real EU, Kabat and IMGT, exact ASEQ binding, row session and thumbnails.');

  }

  // A dedicated loopback fixture exercises the Worker from the browser without external sequence data.
  const calls = [];
  const server = createServer(async (req, res) => {
    const cors = { 'Access-Control-Allow-Origin': base.origin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { text } = JSON.parse(Buffer.concat(chunks).toString());
    const groups = new Map();
    for (const line of text.split('\r\n').slice(1)) {
      const [, id, chain, sequence] = line.match(/^"([^"]+)","([^"]+)","([A-Z]+)"$/);
      const records = groups.get(id) ?? [];
      records.push({ chain, sequence });
      groups.set(id, records);
    }
    calls.push([...groups]);
    const molecules = [...groups].map(([id, records]) => {
      const abml = id === 'IgG-half' ? records.length === 1 ? 'H(1)-CH2(2)-CH3(3)'
        : 'H(1:4)-CH2(2)-CH3(3)|H(4:1)-CH2(5)-CH3(6)' : 'VHH(1)';
      const domain_sequences = id === 'IgG-half' ? undefined : { '1': records[0].sequence };
      if (id === 'Review') {
        const { sequence } = records[0];
        const message = 'Original domain classification evidence';
        const variable_numbering = ['Kabat', 'IMGT'].map(scheme => ({
          scheme, source: 'ANARCI', source_version: 'test', aseq_sha256: createHash('sha256').update(sequence, 'ascii').digest('hex'),
          unnumbered: sequence.length - 1, residues: [{ domain_position: 1, position: 1, insertion: '', observed: sequence[0] }],
        }));
        return {
          id, abml, domain_sequences, pending: [message, 'Stoichiometry is not inferred'],
          specificity_note: '',
          warnings: [{ code: 'vhh_classification', message, domain_ids: [1] }],
          domain_annotations: [{
            domain_id: 1, domain_type: 'VHH', variable_numbering,
            classification_review: { current: 'VHH', alternate: 'VH', rule: 'topology' },
          }],
        };
      }
      if (id === 'Boundary') return { id, abml, ...(domain_sequences ? { domain_sequences } : {}), pending: ['Tentative Fab pairing'], specificity_note: '',
        warnings: ['Unassigned residues 8-12', 'Competing Fab partners', 'Unresolved disulfide'].map(message => ({ code: 'review', message })) };
      return { id, abml, ...(domain_sequences ? { domain_sequences } : {}), pending: ['Stoichiometry is not inferred'], warnings: [], specificity_note: '' };
    });
    res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify({ molecules }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    assert.equal(await setEndpoint(`http://127.0.0.1:${server.address().port}/v1/annotate`), true);
    const uploadFasta = (files, drop = false) => evaluate(`(() => {
      const input = document.querySelector('.batch-main input[multiple]');
      const dataTransfer = new DataTransfer();
      for (const [name, text] of ${JSON.stringify(files)}) dataTransfer.items.add(new File([text], name));
      if (${drop}) input.closest('label').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
      else {
        input.files = dataTransfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    })()`);
    const names = () => evaluate("[...document.querySelectorAll('.batch-table tbody .link')].map(link => link.textContent)");
    await uploadFasta([['IgG-half.fa', '>HC\nACDE'], ['VHH.fasta', '>A\nQRST']], true);
    await until(async () => (await status())?.includes('Rendered 2 molecules'), 'FASTA replace and rendering');
    assert.deepEqual(await names(), ['IgG-half', 'VHH']);
    assert.deepEqual(calls.map(groups => groups.map(([id, chains]) => [id, chains.length])), [[['IgG-half', 1], ['VHH', 1]], [['IgG-half', 2]]]);
    assert.equal(await evaluate("document.querySelector('.batch-table .paired-tag').textContent"), 'Auto-paired');
    assert.equal(await evaluate("document.querySelector('.fasta-chip-list')"), null);

    await click('Rename VHH');
    const setName = (selector, name) => evaluate(`(() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(name)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await setName('.inline-name-input', 'Bench');
    await click('Save name');
    await click('Bench');
    assert.equal(await evaluate(`${currentName}.value`), 'Bench');
    const setRowSource = (value) => evaluate(`(() => {
      const input = document.querySelector('.batch-row-view textarea[aria-label="AbML source"]');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await setRowSource('VHH(1)\nASEQ(1)=FGHI;');
    await setName('.batch-row-view .toolbar-name-input', 'Latest construct');
    await evaluate(`${currentName}.blur()`);
    assert.equal(await evaluate("document.querySelector('nav [aria-current=page]').textContent"),'Collection');
    await click('Editor');
    assert.equal(await evaluate("document.querySelector('nav [aria-current=page]').textContent"),'Editor');
    await click('Collection');
    await click('IgG-half');
    assert.equal(await evaluate("document.querySelector('.topbar [aria-label=Undo]').disabled"), true, 'another row has its own empty history');
    await click('Back to Batch');
    await click('Latest construct');
    assert.equal(await evaluate(`${currentName}.value`), 'Latest construct');
    await click('Undo');
    assert.notEqual(await evaluate(`${currentName}.value`), 'Latest construct');
    await click('Redo');
    assert.equal(await evaluate(`${currentName}.value`), 'Latest construct');
    assert.equal(await evaluate("document.querySelector('.batch-row-view textarea[aria-label=\"AbML source\"]').value"), 'VHH(1)');
    await click('Back to Batch');

    await evaluate("document.querySelector('.switch-control input').click()");
    await uploadFasta([['Third.fa', '>HC\nACDE'], ['third.fasta', '>HC\nACDE']]);
    await until(() => evaluate(`document.querySelector('.batch-main .alert')?.textContent.includes('“third” already exists')`), 'duplicate within upload');
    assert.deepEqual(await names(), ['IgG-half', 'Latest construct']);
    assert.equal(calls.length, 2);
    await uploadFasta([['Third.faa', '>HC\nACDE']]);
    await until(async () => (await status())?.includes('Rendered 1 molecule'), 'FASTA starts another batch');
    assert.deepEqual(await names(), ['Third']);
    await evaluate("document.querySelectorAll('.bd-group .bd-bar button[aria-expanded]')[1].click()");
    await until(async () => (await names()).join(',')==='IgG-half,Latest construct','prior edits retained');
    assert.equal(calls.length, 3, 'disabled auto-pair makes only one request for this upload');

    await click('Download sequence PDF for row 2: Latest construct');
    const singlePdf = await download('Latest construct.pdf');
    assert.match(singlePdf.toString('latin1'), /\/Title \(Latest construct\)/);
    const singleContents = pdfStreams(singlePdf).map(([, stream]) => stream);
    assert.match(singleContents.join('\n'), /\(FGHI\) Tj/);
    assert.doesNotMatch(singleContents.join('\n'), /Stoichiometry/);
    if (process.env.MULTIAB_TEST_ROW_PDF) await writeFile(process.env.MULTIAB_TEST_ROW_PDF, singlePdf);
    await click('Download all sequence PDFs (ZIP)');
    const zip = 'multiab-chain-reports-' + exportDate + '.zip';
    await download(zip);
    const listing = execFileSync('unzip', ['-Z1', join(directory, zip)], { encoding: 'utf8' }).trim().split('\n');
    assert.deepEqual(listing, ['IgG-half.pdf', 'Latest construct.pdf']);
    const editedPdf = execFileSync('unzip', ['-p', join(directory, zip), listing[1]]);
    assert.match(editedPdf.toString('latin1'), /\/Title \(Latest construct\)/);
    assert.deepEqual(pdfStreams(editedPdf).map(([, stream]) => stream), singleContents);

    await rename(join(directory, 'multiab-batch-' + exportDate + '.pdf'), join(directory, 'previous-summary.pdf')).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    await click('Batch summary PDF');
    assert.match(pdfStreams(await download('multiab-batch-' + exportDate + '.pdf')).map(([, stream]) => stream).join('\n'), /Latest construct/);

    // docs/stage-5-status.md#batch-状态与导出

    await uploadFasta([['Certain.fa', '>A\nQRST'], ['Boundary.fa', '>A\nQRST'], ['Review.fa', '>A\nACDE']]);
    await until(async () => (await names()).join(',') === 'Certain,Boundary,Review', 'VH/VHH fixtures rendered');
    const row = number => `document.querySelector('.batch-table tbody tr:nth-child(${number})')`;
    assert.equal(await evaluate("document.querySelectorAll('.batch-table thead th').length"), 4);
    assert.equal(await evaluate(`${row(1)}.querySelector('.batch-pass .status-pill').textContent`), 'Passed');
    assert.equal(await evaluate(`Boolean(${row(1)}.querySelector('.status-reasons, .vhh-review-inline'))`), false);
    assert.equal(await evaluate(`${row(2)}.querySelectorAll('.status-reasons li').length`), 2);
    assert.equal(await evaluate(`${row(2)}.querySelector('details').open`), false);
    await evaluate(`${row(2)}.querySelector('summary').click()`);
    assert.equal(await evaluate(`${row(2)}.querySelector('details').open`), true);
    assert.match(await evaluate(`${row(2)}.querySelector('details li').textContent`), /Unresolved disulfide/);

    const switchedSource = "document.querySelector('.batch-row-view textarea[aria-label=\"AbML source\"]').value";
    const banner = "document.querySelector('.batch-row-view .vhh-banner')";
    await click('Review');
    assert.equal(await evaluate(`${banner}.getAttribute('aria-label')`), 'Review VH/VHH classification');
    await click('Keep VHH');
    assert.equal(await evaluate(`Boolean(${banner})`), false);
    await click('Undo');
    assert.equal(await evaluate(`Boolean(${banner})`), true);
    await click('Switch to VH');
    assert.equal(await evaluate(switchedSource), 'VH(1)');
    await click('Undo');
    assert.equal(await evaluate(`Boolean(${banner})`), true);
    await click('Redo');
    assert.equal(await evaluate(`Boolean(${banner})`), false);
    await click('Undo');
    await click('Back to Batch');
    await click('Switch to VH');
    await until(() => evaluate(`Boolean(${row(3)}.querySelector('.batch-pass'))`), 'Batch switch resolves review warning');
    assert.equal(await evaluate(`Boolean(${row(3)}.querySelector('.vhh-review-inline'))`), false);
    await click('Review');
    assert.equal(await evaluate(switchedSource), 'VH(1)');
    await click('Undo');
    await click('Back to Batch');
    await until(() => evaluate(`Boolean(${row(3)}.querySelector('.batch-warning .vhh-review-inline'))`), 'Editor undo restores Batch review');

    await rename(join(directory, 'multiab-batch-' + exportDate + '.pdf'), join(directory, 'fasta-summary.pdf'));
    await click('Batch summary PDF');
    const reviewPages = pdfStreams(await download('multiab-batch-' + exportDate + '.pdf')).map(([, stream]) => stream);
    const reviewReport = reviewPages.join('\n');
    for (const note of ['Review VH/VHH classification', 'Unresolved disulfide']) {
      assert.doesNotMatch(reviewReport, new RegExp(note));
    }
    assert.doesNotMatch(reviewReport, /Stoichiometry is not inferred|Tentative Fab pairing/);
    assert.doesNotMatch(reviewReport, /Errors and warnings|Unassigned residues 8-12/);

    await request('Emulation.setDeviceMetricsOverride', { width: 320, height: 720, deviceScaleFactor: 1, mobile: false });
    await click('Switch to Chinese');
    await until(() => evaluate("document.documentElement.lang === 'zh'"), 'Batch language saved across workspaces');
    assert.doesNotMatch(await evaluate("document.querySelector('.batch-results').innerText"), /SVG/);
    assert.equal(await evaluate("[...document.querySelectorAll('.batch-results button')].some(button => button.textContent === 'AbML 压缩包' && !button.disabled)"), true);
    assert.equal(await evaluate(`(() => {
      const header = document.querySelector('.topbar');
      const section = document.querySelector('.batch-main .batch-setup');
      return header.scrollWidth <= innerWidth && section.getBoundingClientRect().right <= innerWidth
        && document.querySelector('.compact-dropzone').textContent.includes('拖入 FASTA');
    })()`), true);
    assert.equal(await evaluate(`${row(3)}.querySelector('.vhh-review-inline button').textContent`), '保留 VHH');
    await click('下载第 3 行含序列 PDF：Review');
    await download('Review.pdf');
    const pendingPdf = pdfText(join(directory, 'Review.pdf')).replace(/\s+/g, '');
    assert.doesNotMatch(pendingPdf, /Diagnostics/);
    assert.equal(pendingPdf.match(/复核VH\/VHH分类/g)?.length, 1);
    assert.equal(await evaluate(`(() => {
      const table = document.querySelector('.batch-table');
      return table.getBoundingClientRect().right <= innerWidth && table.scrollWidth === table.clientWidth;
    })()`), true, 'Review controls fit inside the narrow table');
    if (process.env.MULTIAB_VHH_SCREENSHOT) {
      await evaluate(`${row(3)}.scrollIntoView({ block: 'center' })`);
      const shot = await request('Page.captureScreenshot', { format: 'png' });
      await writeFile(process.env.MULTIAB_VHH_SCREENSHOT, Buffer.from(shot.data, 'base64'));
    }
    if (process.env.MULTIAB_UX_SCREENSHOT) {
      const shot = await request('Page.captureScreenshot', { format: 'png' });
      await writeFile(process.env.MULTIAB_UX_SCREENSHOT, Buffer.from(shot.data, 'base64'));
    }
    await request('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await evaluate(`['.workspace-view', '.sliding-thumb'].every(selector =>
      getComputedStyle(document.querySelector(selector)).transitionDuration === '0s')`), true);
    await request('Emulation.setEmulatedMedia', { features: [] });
    await click('切换至 English');
    await request('Emulation.clearDeviceMetricsOverride');
  } finally {
    server.close();
  }

  const dense = 'CH3*(1)[MOD:ENHANCEFCRN,NOTE:LS][MOD:OTHER,NOTE:cFAE-F405L][MOD:NOPROTEINA,NOTE:RF]';
  await upload(`ID,AbML\nDense,"${dense}"\n`, 'dense.csv');
  await click('Render rows');
  await until(async () => (await status())?.includes('Rendered 1 / 1 rows'), 'dense mutation structure rendered');
  const thumb = await evaluate("fetch(document.querySelector('.batch-thumb img').src).then(r=>r.text())");
  assert.doesNotMatch(thumb, /data-pdf-mutation-key|MOD:|NOTE:/);
  await rename(join(directory, 'multiab-batch-' + exportDate + '.pdf'), join(directory, 'review-summary.pdf'));
  await click('Batch summary PDF');
  const denseReport = await download('multiab-batch-' + exportDate + '.pdf');
  assert.match(denseReport.toString('latin1'), /BaseFont \/DiagramSans/);
  for (const name of ['LS', 'cFAE F405L', 'RF']) {
    assert.ok(thumb.includes(`data-mutation-label="${name}"`), name);
    assert.ok(pdfText(join(directory, 'multiab-batch-' + exportDate + '.pdf')).replace(/\s/g,'').includes(name.replace(/\s/g,'')), name);
  }

  const endpointKey = 'multiab.annotation-endpoint.v1';
  const customEndpoint = 'http://localhost:8274/v1/alternate';
  assert.equal(await evaluate("document.querySelector('.batch-service').open"), false);
  await evaluate("document.querySelector('.batch-service summary').click()");
  assert.equal(await setEndpoint(customEndpoint), true);
  await evaluate(`document.querySelector('.batch-service input').dispatchEvent(new FocusEvent('focusout', { bubbles: true }))`);
  assert.equal(await evaluate(`localStorage.getItem(${JSON.stringify(endpointKey)})`), customEndpoint);

  await evaluate("window.testBatchWorker.dispatchEvent(new ErrorEvent('error'))");
  await until(() => evaluate("document.querySelector('.batch-main .alert')?.textContent.includes('worker stopped')"), 'worker failure shown');
  assert.equal(await evaluate(`(() => {
    const batch = document.querySelector('.batch-main');
    return batch.querySelector('[aria-label="Table file"]').disabled &&
      [...batch.querySelectorAll('.batch-step button, .batch-table button, [aria-label="Batch exports"] button')]
        .filter((button) => !['Batch summary PDF', 'Download all sequence PDFs (ZIP)', 'AbML ZIP', 'PNG ZIP'].includes(button.textContent)).every((button) => button.disabled);
  })()`), true);

  console.log(`Batch browser acceptance passed. Mixed-row exports and four-page linked PDF. 1,000 rows in ${elapsed} ms, maximum frame gap ${Math.round(rendering.maxGap)} ms.`);

});
await withBrowser(async ({request,evaluate:e,until,base,directory})=>{
 await request('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:directory});
 await request('Page.navigate',{url:base.href});
 const click=async selector=>{
 const q=JSON.stringify(selector);
 await until(()=>e(`(()=>{const el=document.querySelector(${q});if(!el||el.disabled)return false;el.click();return true})()`),selector);
 await e("new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))");
 };
 const upload=async(selector,name,content)=>{
 await e(`(()=>{const f=document.querySelector(${JSON.stringify(selector)});const dt=new DataTransfer();dt.items.add(new File([${JSON.stringify(content)}],${JSON.stringify(name)}));f.files=dt.files;f.dispatchEvent(new Event('change',{bubbles:true}))})()`);
 };
 const count=async(selector,n)=>until(()=>e(`document.querySelectorAll(${JSON.stringify(selector)}).length===${n}`),selector+' × '+n);
 const session=async n=>{
 await click('.session-actions button:last-child');
 const file=directory+'/'+await sessionDownload(directory, until);
 const json=await until(()=>readFile(file,'utf8').catch(()=>false),'global session');
 await rename(file,file+n);return JSON.parse(json);
 };
 const restore=async s=>{await upload('.session-actions input','session.json',JSON.stringify(s));await click('.confirm-dialog[open] :is(.primary,.danger)')};
 const parse='nav.sliding-segmented button:nth-of-type(3)';

 try{
 await click(parse);
 for(let i=1;i<=2;i++){
 await upload('.batch-main input[accept*=".xlsx"]','case.csv','ID,AbML\nsame,VHH.a(1)\n');
 await click('.batch-run');await count('.bd-group',i);
 }
 await click('nav.sliding-segmented button:nth-of-type(2)');
 assert.equal(await e("document.querySelector('nav [aria-current=page]').textContent"),'Assemble');
 assert.ok(await e("document.querySelector('.bd-generate').parentElement.dataset.reason"));
 await click('.bd-panel:nth-child(2) .bd-bar button:last-child');
 await e(`(()=>{const el=document.querySelector('.bd-modal [name=name]');el.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'unsaved');el.dispatchEvent(new Event('input',{bubbles:true}))})()`);
 await click('.bd-modal footer button');
 await click('.confirm-dialog[open] footer button');
 assert.equal(await e("document.querySelector('.bd-modal [name=name]').value"),'unsaved');
 await click('.bd-modal footer button');
 await click('.confirm-dialog[open] .danger');
 await count('.bd-modal',0);
 await click('.bd-panel .bd-bar button:last-child');await e("[...document.querySelectorAll('.bd-modal .bd-card')].find(x=>x.innerText.includes('KiH')).querySelector('input').click()");await click('.bd-modal .primary');
 await click('.bd-swap');await click('.bd-swap');await count('.bd-panel article',2);
 await e(`window.fetch=async(_,opts)=>{const {text}=JSON.parse(opts.body);const [,h,,l]=text.split('\\n');return Response.json({molecules:[{id:'unit',pending:[],specificity_note:'',abml:'VH.a(1:2)|VL.a(2:1)',domain_sequences:{1:h,2:l},domain_metadata:{2:{lightType:'kappa'}}}]})}`);
 await click('.bd-panel:nth-child(2) .bd-bar button');
 await upload('.bd-modal input','units.csv','group,name,vh_or_vhh,vl,cl_override,notes\nPanel A,One,GAA,GGG,,\nPanel B,Two,GTT,GAA,,\n');
 await click('.bd-modal footer .primary');await count('.bd-units summary b',2);
 assert.deepEqual(await e("[...document.querySelectorAll('.bd-units .unit-handle')].map(b=>[b.textContent.trim(),getComputedStyle(b,'::before').content])"), [['⠿','none'],['⠿','none']]);
 await until(()=>e("document.querySelector('.bd-units').innerText.split('Ready').length===3"),'annotated');
 for(let i=1;i<=2;i++){await click('.bd-slots>div:nth-child('+i+') button');await click('.bd-modal .bd-body>button:nth-of-type('+i+')')}
 const firstCard=await e("document.querySelector('.bd-card').id");
 await click('.bd-card .bd-remove');await count('.bd-panel article',1);
 await click('.toast-action');await count('.bd-panel article',2);
 assert.equal(await e("document.querySelector('.bd-card').id"),firstCard);
 await click('.bd-slots button');await click('.bd-modal footer button:last-of-type');
 assert.equal(await e("document.querySelector('.bd-generate').disabled"),true);
 await click('.bd-slots button');await click('.bd-body button');
 const antigen=async value=>e(`(()=>{const el=document.querySelector('.bd-slots input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}))})()`);
 await antigen('A,B');await count('.bd-slots [aria-invalid=true]',1);
 assert.equal(await e("document.querySelector('.bd-generate').disabled"),true);
 await antigen('CD3ε');await count('.bd-slots [aria-invalid=true]',0);
 await click('.bd-generate');await count('.bd-group',3);
 const design='.workspace-view[data-active=true]>.batch-workspace .batch-thumb img';
 await until(()=>e(`[...document.querySelectorAll('${design}')].filter(x=>x.offsetWidth).length===2`),'generated diagrams');
 const s=await session(1);assert.equal(s.groups.filter(g=>g.origin==='parsed').length,2);assert.equal(s.groups.filter(g=>g.origin==='assembled')[0].rows.length,2);
 assert.equal(s.groups.filter(g=>g.origin==='assembled')[0].rows[0].svg,undefined);
 const interrupted=structuredClone(s);
 interrupted.activeView='assemble';
 interrupted.design.units[0].state='pending';
 await restore(interrupted);
 await until(()=>e("document.querySelector('.bd-units')?.textContent.includes('Annotation was interrupted')"),'interrupted unit reason');
 await e("[...document.querySelectorAll('.bd-panel button')].find(b=>b.textContent.trim().startsWith('Retry')).click()");
 await until(()=>e("document.querySelector('.confirm-dialog[open]')?.textContent.includes('/v1/annotate')"),'retry service confirmation');
 await click('.confirm-dialog[open] footer button');
 assert.ok(await e("document.querySelector('.bd-units').textContent.includes('Annotation was interrupted')"));
 s.groups[0].name='Restored group';
 await restore(s);
 await until(()=>e("document.querySelector('.bd-group > .bd-bar > input')?.value === 'Restored group'"),'restored group name');
 assert.equal(await e(`(()=>{const input=document.querySelector('.bd-group > .bd-bar > input');input.focus();input.value='draft';input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return input.value})()`),'Restored group');
 await until(()=>e(`[...document.querySelectorAll('${design}')].filter(x=>x.offsetWidth).length===2`),'hydrated design');
 const exportGroup='.workspace-view[data-active=true] > .batch-workspace .bd-group .bd-export';
 await click(exportGroup+' summary');
 await click(exportGroup+' button:nth-of-type(2)');
 if(await e('!!document.querySelector(".confirm-dialog[open]")'))await click('.confirm-dialog[open] :is(.primary,.danger)');
 await until(()=>readFile(directory+'/multiab-fasta-' + exportDate + '.zip').catch(()=>false),'restored FASTA');
 await restore(s.editor);
 const v=await session(2);assert.equal(v.groups.filter(g=>g.origin==='parsed').length,2);assert.equal(v.groups.filter(g=>g.origin==='assembled').length,1);
 await click(parse);
 await click('.results-bar .bd-export summary');
 await click('.results-bar .bd-export button:nth-of-type(6)');
 const all=await until(()=>readFile(directory+'/multiab-results-' + exportDate + '.csv','utf8').catch(()=>false),'all batches CSV');
 assert.equal(all.match(/same/g)?.length,2);
 const clear='.batch-results .results-bar .row>button:last-child';
 await click(clear);await click('.confirm-dialog[open] footer button');await count('.bd-group',3);
 await e(`(()=>{
   const filter=document.querySelector('.batch-results>.bd-bar select');
   filter.value='parsed';
   filter.dispatchEvent(new Event('change',{bubbles:true}));
 })()`);
 await count('.bd-group',2);
 await click('.bd-group[data-selected=false]>.bd-bar>button:last-child');
 await click('.confirm-dialog[open] .danger');
 await count('.bd-group',1);
 const remaining=await session(4);
 assert.equal(remaining.activeGroup,remaining.groups.find(g=>g.origin==='parsed').id);
 await restore(remaining);
 await count('.bd-group',2);
 await click('.bd-group[data-selected=true] button[aria-expanded]');
 await count('.bd-group[data-selected=true]',0);
 await click('.bd-group>.bd-bar>button:last-child');
 await click('.confirm-dialog[open] .danger');
 await count('.bd-group',1);
 const collapsed=await session(5);
 assert.equal(collapsed.activeGroup,undefined);
 await restore(collapsed);
 await count('.bd-group',1);
 await click(clear);await click('.confirm-dialog[open] .danger');await count('.bd-group',0);
 const after=await session(3);assert.equal(after.groups.filter(g=>g.origin==='parsed').length,0);await restore(after);await count('.bd-group',0);
 await click('nav.sliding-segmented button:nth-of-type(2)');
 await click('.topbar [aria-label="Switch to Chinese"]');
 await request('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
 await until(()=>e("document.body.innerText.includes('特异性结构域')"),'Chinese design');
 assert.equal(await e("document.querySelector('.bd-grid').scrollWidth<=innerWidth"),true);
 console.log('Global session v3, isolated v1 import, design and parse batches passed.');
 }catch(error){console.log((await e('document.body.innerText')).slice(-1200));throw error}
});

await withBrowser(async ({request, evaluate, until, base}) => {
  await request('Page.navigate', {url: base.href});
  const click = label => until(() => evaluate(`(() => {
    const b = [...document.querySelectorAll('button')].find(el => !el.closest('[inert]') && el.offsetWidth && !el.disabled && el.textContent.trim() === ${JSON.stringify(label)});
    if (!b) return false;
    b.click();
    return true;
  })()`), label);
  await until(() => evaluate("!!document.querySelector('.chain-list .domain-chip')"), 'domain chip');
  for (const width of [1440, 1024]) {
    await request('Emulation.setDeviceMetricsOverride', {width, height: 850, mobile: false, deviceScaleFactor: 1});
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    const ratios = await evaluate(`(() => {
      const luminance = color => color.match(/[.\\d]+/g).slice(0,3).reduce((sum,v,i) => {
        const x = Number(v)/255;
        return sum + [0.2126,0.7152,0.0722][i]*(x <= 0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4);
      },0);
      return ['heavy','light','other'].map(family => {
        const chip = document.querySelector('.chain-list .domain-chip[data-family='+family+']');
        const copy = chip.cloneNode(true);
        copy.setAttribute('aria-pressed','true');
        copy.style.transition='none';
        document.querySelector('.app').append(copy);
        const style=getComputedStyle(copy);
        const a=luminance(style.color), b=luminance(style.backgroundColor);
        copy.remove();
        return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
      });
    })()`);
    assert.ok(ratios.every(v => v >= 4.5), JSON.stringify(ratios));
    console.log(width, 'selected domain contrast', ratios);
  }
  await request('Emulation.setEmulatedMedia', {features:[{name:'forced-colors',value:'active'}]});
  assert.ok(await evaluate("matchMedia('(forced-colors: active)').matches"));
  await request('Emulation.setEmulatedMedia', {features:[]});
  await evaluate(`window.Worker = class extends Worker {
    constructor(...args) { super(...args); window.qaWorker = this; }
    postMessage(msg) {
      if (msg.kind !== 'annotate') return super.postMessage(msg);
      window.jobs = [...(window.jobs || []), msg];
      const ids = [...new Set(msg.table.rows.map(r=>r[msg.columns[0]]))];
      const rows = ids.map((id,index) => ({ id, index, status: window.jobs.length === 1 && id === 'B' ? 'unfinished' : 'pass',
        source:'VH', original:'VH', messages:[], warnings:[], classificationReviews:[], statusReasons:[] }));
      queueMicrotask(() => {
        for (const data of [{kind:'rows',rows},{kind:'done'}])
          this.dispatchEvent(new MessageEvent('message',{data}));
      });
    }
  };true`);
  await click('Collection');
  const upload = async data => {
    await until(() => evaluate(`(() => {
      const f=document.querySelector('.batch-main input[aria-label="Table file"]');
      if (!f || f.disabled) return false;
      const dt=new DataTransfer();
      dt.items.add(new File([${JSON.stringify(data)}], 'rows.csv'));
      f.files=dt.files;f.dispatchEvent(new Event('change',{bubbles:true}));return true;
    })()`), 'table input');
    await click('Annotate and render');
  };
  await upload('ID,Chain,Sequence\nB,H,AAA\nA,H,CCC\nB,L,GGG');
  await until(()=>evaluate('window.jobs?.length===1'),'first run');
  await upload('ID,Chain,Sequence\nC,H,DDD');
  await until(()=>evaluate('window.jobs?.length===2'),'second run');
  await click('Editor');
  await click('Collection');
  await evaluate("document.querySelectorAll('.bd-group .bd-bar button[aria-expanded]')[1].click()");
  await click('Retry annotation');
  await until(()=>evaluate('window.jobs?.length===3'),'resume');
  assert.deepEqual(await evaluate('window.jobs[2].table.rows'), [['B','H','AAA'],['B','L','GGG']]);
  assert.equal(await evaluate("document.querySelectorAll('.bd-group').length"),2);
  await evaluate("window.oldWorker=window.qaWorker; window.qaWorker.dispatchEvent(new ErrorEvent('error'))");
  await click('Restart batch worker');
  await until(()=>evaluate("window.oldWorker!==window.qaWorker && !document.querySelector('.batch-main .alert')"),'worker recovered');
});

await withBrowser(async ({request,evaluate,until,base,directory})=>{
  await request('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:directory});
  await request('Page.navigate',{url:base.href});
  await until(()=>evaluate('!!document.querySelector("textarea.source")'),'editor');
  await evaluate(`(()=>{
    const field=document.querySelector("textarea.source");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'VHH.a(1)[NOTE:target=x]\\nASEQ(1)=ACDE;');
    field.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  const click=label=>until(()=>evaluate(`(()=>{
    const el=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled&&b.offsetWidth);
    if(!el)return false;
    el.click();return true;
  })()`),label);
  await click('Save to Collection');
  await click('Save to Collection');
  await click('Update existing row…');
  await click('Cancel');
  await click('Save to Collection');
  await click('Save a copy');
  await evaluate(`(()=>{
    const field=document.querySelector("textarea.source");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'VHH.a(1)|X(2)\\nASEQ(1)=ACDE;');
    field.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  await click('Save to Collection');
  await click('Save a copy');
  await click('Collection');
  await until(()=>evaluate("document.querySelectorAll('.batch-thumb img').length===3"),'independent editor snapshots');
  await evaluate("document.querySelector('.bd-group .bd-export summary').click()");
  await click('Complete archive');
  const path=join(directory,'multiab-bundle-' + exportDate + '.zip');
  await until(async()=>{
    await evaluate("document.querySelector('.confirm-dialog[open] :is(.primary,.danger)')?.click()");
    return readFile(path).catch(()=>false);
  },'complete archive');
  execFileSync('python3',['-c',`
import csv, io, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    rows=list(csv.DictReader(io.StringIO(z.read('abml-manifest.csv').decode('utf-8-sig'))))
    assert len(rows)==3 and len({r['ID'] for r in rows})==3
    results=list(csv.DictReader(io.StringIO(z.read('results.csv').decode('utf-8-sig'))))
    assert [r['Normalized AbML'] for r in results]==[r['AbML'] for r in rows]
    assert 'INCOMPLETE-CHAINS' in results[2]['Diagnostic Codes']
    assert rows[2]['AbML']=='VHH.a(1)|X(2)'
    incomplete='3-'+rows[2]['ID']
    assert 'fasta/'+incomplete+'.fasta' not in z.namelist()
    assert z.read('abml/'+incomplete+'.abml').decode()==rows[2]['AbML']
    assert z.read('reports/'+incomplete+'.pdf').startswith(b'%PDF')
    chains=list(csv.DictReader(io.StringIO(z.read('chains.csv').decode('utf-8-sig'))))
    assert [r['ID'] for r in chains]==[r['ID'] for r in rows[:2]]
    assert 'ACDE' in z.read('chains.csv').decode()
    assert 'ASEQ(' not in z.read('results.csv').decode()
    for i,row in enumerate(rows[:2],1):
        key=str(i)+'-'+row['ID']
        assert row['AbML']==z.read('abml/'+key+'.abml').decode()=='VHH.a(1)[NOTE:target=x]'
        assert b'ACDE' in z.read('fasta/'+key+'.fasta')
        assert z.read('reports/'+key+'.pdf').startswith(b'%PDF')
`,path]);
  console.log('Editor snapshots and complete archive passed.');
});
