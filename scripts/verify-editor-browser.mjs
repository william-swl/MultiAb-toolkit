import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { withBrowser } from './local-browser.mjs';

await withBrowser(async ({ request, evaluate, until, directory, base }) => {
  const insert = (selector, value, blur = false) => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector)});
    if (!field) throw new Error('Missing editor field');
    field.focus();
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event('input', { bubbles: true }));
    if (${blur}) field.blur();
  })()`);
  const click = async (selector) => {
    const key = JSON.stringify(selector);
    await until(() => evaluate(`(() => { const button = document.querySelector(${key}); return !!button && !button.disabled; })()`), selector);
    await evaluate(`document.querySelector(${key}).click()`);
    await evaluate('new Promise((resolve) => requestAnimationFrame(() => resolve(true)))');
  };
  const text = () => evaluate("document.querySelector('[aria-label=\"AbML source\"]').value");
  const source = '[aria-label="AbML source"]';
  const selector = (name) => `[aria-label=${JSON.stringify(name)}]`;
  await request('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  await request('Page.navigate', { url: base.href });
  await until(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(source)}))`), 'editor mount');
  assert.equal(await evaluate("document.querySelectorAll('.library-card').length"), 0);
  assert.equal(await evaluate(`(() => {
    const active = document.querySelector('[role=tab][aria-selected=true]');
    return document.getElementById(active.getAttribute('aria-controls')).getAttribute('aria-labelledby') === active.id;
  })()`), true);
  const original = await text();
  assert.match(original, /CH3/);

  await insert(source, 'VHH.a(1)');
  await until(() => evaluate("document.querySelectorAll('svg [data-node]').length === 1"), 'single domain canvas');
  await insert(source, 'VHH.a(1)-BROKEN');
  await until(() => evaluate("document.querySelector('[role=status]').textContent.includes('last valid')"), 'validation fallback');
  assert.equal(await evaluate("document.querySelectorAll('svg [data-node]').length"), 1);
  const button = (name) => evaluate(`(() => { const match = [...document.querySelectorAll('button')].find((item) => (item.textContent === ${JSON.stringify(name)} || item.getAttribute('aria-label') === ${JSON.stringify(name)}) && !item.disabled); if (!match) throw new Error('Missing button ' + ${JSON.stringify(name)}); match.click(); })()`);
  await button('Undo');
  assert.equal(await text(), 'VHH.a(1)');
  await button('Redo');
  assert.match(await text(), /BROKEN/);
  await insert(source, original);
  await until(() => evaluate("document.querySelectorAll('svg [data-node]').length === 14"), 'IgG canvas');

  await evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(source)});
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  })()`);
  await request('Input.insertText', { text: ' ' });
  await request('Input.insertText', { text: ' ' });
  await until(async () => (await text()) === `${original}  `, 'grouped typing');
  const shortcut = (key) => evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, ctrlKey: true, bubbles: true, cancelable: true }))`);
  await shortcut('z');
  assert.equal(await text(), original);
  await shortcut('y');
  assert.equal(await text(), `${original}  `);
  await shortcut('z');

  const wheel = await evaluate(`(() => {
    const viewport = document.querySelector('.viewport');
    const { left, top, width, height } = viewport.getBoundingClientRect();
    return { x: Math.round(left + width / 3), y: Math.round(top + height / 3), deltaX: 0, deltaY: -120, type: 'mouseWheel' };
  })()`);
  const graphPoint = () => evaluate(`(() => {
    const { left, top, width, height } = document.querySelector('.viewport .diagram').getBoundingClientRect();
    return { x: (${wheel.x} - left) / width, y: (${wheel.y} - top) / height };
  })()`);
  const zoomLevel = () => evaluate(`parseInt(document.querySelector('[aria-label="Zoom level"]').textContent, 10)`);
  const zoomBefore = await zoomLevel();
  const beforeZoom = await graphPoint();
  await request('Input.dispatchMouseEvent', wheel);
  await until(async () => (await zoomLevel()) > zoomBefore, 'wheel zoom');
  const afterZoom = await graphPoint();
  assert.ok(Math.abs(beforeZoom.x - afterZoom.x) < 0.005 && Math.abs(beforeZoom.y - afterZoom.y) < 0.005);
  await button('Fit');
  await button('Dark theme');
  await until(() => evaluate("document.querySelector('.app').dataset.theme === 'dark'"), 'dark theme');
  const previousDocument = await evaluate('performance.timeOrigin');
  await request('Page.reload');
  await until(() => evaluate(`performance.timeOrigin !== ${previousDocument} && document.querySelector('.app')?.dataset.theme === 'dark'`), 'persisted dark theme after reload');
  await button('Light theme');

  await click(selector('YTE on all Fc domains'));
  await click(selector('LALAPG on all Fc domains'));
  await button('VH8');
  await insert(selector('Specificity'), 'b', true);
  await button('VL13');
  await insert(selector('Specificity'), 'b', true);
  await button('CH35');
  await click(selector('KIH knob on selected domain'));
  await click(selector('RF on selected domain'));
  await button('CH312');
  await click(selector('KIH hole on selected domain'));
  assert.match(await text(), /VH\.b\(8:13\)/);
  assert.match(await text(), /VL\.b\(13:8\)/);
  assert.match(await text(), /CH3>\*\(5:12\).*NOPROTEINA/);
  assert.match(await text(), /CH3@\(12:5\)/);
  assert.equal((await text()).match(/LALAPG/g)?.length, 2);
  await button('Clear selection');
  await click(selector('YTE on all Fc domains'));
  assert.doesNotMatch(await text(), /YTE|ENHANCEFCRN/);
  assert.equal((await text()).match(/LALAPG/g)?.length, 2);
  await click(selector('YTE on all Fc domains'));

  await button('CH312');
  await insert(selector('Annotation value'), 'Unrelated retained text');
  await button('Add');
  await insert(selector('Annotation value'), 'Remove just this text');
  await button('Add');
  const removeIndex = "[aria-label='Remove NOTE annotation']";
  await evaluate(`(() => { const annotations = [...document.querySelectorAll('.annotation')]; annotations.find((a) => a.textContent.includes('Remove just this text')).querySelector(${JSON.stringify(removeIndex)}).click(); })()`);
  assert.match(await text(), /Unrelated retained text/);
  assert.doesNotMatch(await text(), /Remove just this text/);

  const beforeSequenceEdits = await text();
  const leaveField = async () => {
    const { x, y } = await evaluate(`(() => {
      const rect = [...document.querySelectorAll('button')].find((item) => item.textContent === 'Fit').getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`);
    await request('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await request('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  await button('CH312');
  await insert(selector('Domain ASEQ'), '12*');
  await leaveField();
  await until(() => evaluate("document.querySelector('[role=status]').textContent.includes('letters only')"), 'invalid sequence notice');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector('Domain ASEQ'))}).value`), '');
  assert.doesNotMatch(await text(), /12\*/);
  await insert(selector('Domain ASEQ'), 'acde');
  await leaveField();
  assert.match(await text(), /ASEQ\(12\)=ACDE;/);
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector('Domain ASEQ'))}).value`), 'ACDE');

  await button('VH8');
  await button('Insert within domain');
  assert.match(await text(), /VH'1.*VH'2/s);
  await evaluate(`(() => {
    const field = [...document.querySelectorAll('select')].find((item) => [...item.options].some((option) => option.value === 'VHH') && item.value === 'VH');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(field, 'VL');
    field.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const splitText = await text();
  assert.match(splitText, /VL'1.*VL'2/s);
  assert.doesNotMatch(splitText, /VH'[12]/);
  await insert(source, beforeSequenceEdits);

  const beforeDock = await text();
  const dock = (type, shiftKey = false) => evaluate(`(() => {
    const chip = [...document.querySelectorAll('.dock .domain-chip')].find((item) => item.textContent === ${JSON.stringify(type)});
    chip.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: ${shiftKey} }));
  })()`);
  const key = (name) => evaluate(`(() => {
    const viewport = document.querySelector('.viewport');
    viewport.focus();
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true }));
  })()`);
  const selectedChip = () => evaluate("document.querySelector('.chain-list .domain-chip[aria-pressed=\"true\"]')?.textContent ?? null");
  await insert(source, 'VH(1)');
  await until(() => evaluate("document.querySelectorAll('svg [data-node]').length === 1"), 'single VH');
  await button('VH1');
  await dock('CH1');
  await until(async () => (await text()) === 'VH(1)-CH1', 'dock inserts after the selection');
  assert.equal(await selectedChip(), 'CH1');
  await dock('VL', true);
  await until(async () => (await text()) === 'VH(1)-VL-CH1', 'shift-click inserts before');
  assert.equal(await selectedChip(), 'VL');
  await key('ArrowLeft');
  assert.equal(await selectedChip(), 'VH1');
  await key('Delete');
  await until(async () => (await text()) === 'VL-CH1', 'Delete removes the selected domain');
  assert.equal(await selectedChip(), null);
  await key('ArrowRight');
  assert.equal(await selectedChip(), 'VL');
  await evaluate(`(() => {
    const toolbar = document.querySelector('[aria-label="Zoom in"]');
    toolbar.focus();
    toolbar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
  })()`);
  assert.equal(await text(), 'VL-CH1');
  await key('Escape');
  assert.equal(await selectedChip(), null);
  await click(selector('Keyboard shortcuts'));
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), 'Close shortcuts');
  await evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), 'Keyboard shortcuts');
  assert.equal(await evaluate("Boolean(document.querySelector('.inspector .summary'))"), true);
  await dock('VHH');
  await until(async () => (await text()) === 'VL-CH1|VHH', 'no selection starts a new chain');
  await evaluate(`(() => {
    const tab = document.querySelector('[role=tab][aria-selected=true]');
    tab.focus();
    tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  })()`);
  assert.equal(await evaluate("document.activeElement.textContent"), 'Library');
  await until(() => evaluate("document.querySelectorAll('.library-card').length === 56"), 'library thumbnails');
  assert.equal(await evaluate("new Set([...document.querySelectorAll('.library-card')].map(card => card.getAttribute('aria-label'))).size"), 56);
  await evaluate("document.querySelector('.library-card[title=\"IgG · Base\"]').click()");
  await until(async () => (await text()).startsWith('VH.a(1:6)-CH1(2:7){1}'), 'library loads a structure');
  await until(() => evaluate("document.querySelector('[role=status]').textContent.includes('Loaded IgG · Base')"), 'library notice');
  await evaluate("[...document.querySelectorAll('[role=tab]')].find((tab) => tab.textContent === 'AbML').click()");
  await insert(source, beforeDock);

  await click(selector('Dark theme'));
  assert.match(await evaluate("document.querySelector('.diagram svg').outerHTML"), /fill="#1a1a19"/);
  await click(selector('Export SVG'));
  const svg = await until(() => readFile(join(directory, 'multiab.svg'), 'utf8'), 'SVG download');
  assert.match(svg, /<metadata>.*YTE/);
  assert.match(svg, /fill="#fcfcfb"/);
  await click(selector('Export PNG'));
  const png = await until(() => readFile(join(directory, 'multiab.png')), 'PNG download');
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');

  const printUrl = await evaluate(`(() => { const append = document.body.append.bind(document.body); let output; document.body.append = (...nodes) => { const frame = nodes.find((node) => node instanceof HTMLIFrameElement); if (frame) output = frame.src; else append(...nodes); }; document.querySelector('[aria-label="Export PDF"]').click(); document.body.append = append; return output; })()`);
  const printMarkup = await evaluate(`fetch(${JSON.stringify(printUrl)}).then(response => response.text())`);
  assert.match(printMarkup, /<svg/);
  await request('Page.navigate', { url: 'about:blank' });
  await until(() => evaluate("location.href === 'about:blank'"), 'print document');
  const { frameTree } = await request('Page.getFrameTree');
  await request('Page.setDocumentContent', { frameId: frameTree.frame.id, html: printMarkup });
  const result = await request('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
  const pdf = Buffer.from(result.data, 'base64');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal([...pdf.toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length, 1);
  if (process.env.MULTIAB_TEST_PDF) await writeFile(process.env.MULTIAB_TEST_PDF, pdf);
  console.log('Browser acceptance passed: AbML/diagram sync, grouped undo/redo, wheel zoom, theme persistence, domain dock and keyboard editing, library, sequence input rollback, split-group edits, bispecific presets, annotation removal, SVG/PNG downloads, one-page PDF print.');
});
