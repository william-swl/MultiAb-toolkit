import assert from 'node:assert/strict';
import { readFile, unlink, writeFile } from 'node:fs/promises';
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
    await until(() => evaluate(`(() => { const button = document.querySelector(${key}); return !!button?.getClientRects().length && !button.matches(':disabled'); })()`), selector);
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
  assert.equal(await evaluate(`(() => {
    const glycans = [...document.querySelectorAll('.diagram [data-glyph=glycan]')];
    return glycans.length === 2 && glycans.every((glycan) => {
      const domain = glycan.parentElement.querySelector('[data-glyph=constant]').getBoundingClientRect();
      return glycan.querySelector('rect').getBoundingClientRect().top > domain.bottom;
    });
  })()`), true);

  await insert(source, 'VHH.a(1)');
  await until(() => evaluate("document.querySelectorAll('svg [data-node]').length === 1"), 'single domain canvas');
  await insert(source, 'VHH.a(1)-BROKEN');
  await until(() => evaluate("document.querySelector('[role=status]').textContent.includes('last valid')"), 'validation fallback');
  assert.equal(await evaluate("document.querySelectorAll('svg [data-node]').length"), 1);
  const button = (name) => evaluate(`(() => {
    const match = [...document.querySelectorAll('button')].find((item) => item.getClientRects().length && !item.matches(':disabled')
      && (item.textContent === ${JSON.stringify(name)} || item.getAttribute('aria-label') === ${JSON.stringify(name)}));
    if (!match) throw new Error('Missing visible button ' + ${JSON.stringify(name)});
    match.click();
  })()`);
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

  await button('Modification');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('[role=tabpanel]:not([hidden]) .panel-section h3')].map(item => item.textContent)"),
    ['Disulfide', 'Fc function presets', 'Fc assembly', 'Glycosylation', 'Other modifiers']);
  await button('Hide source panel');
  await button('Hide inspector');
  for (const [label, panel] of [['Show source panel', '.source-panel'], ['Show inspector', '.inspector']]) {
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector(label))}).closest(${JSON.stringify(panel)}) !== null`), true);
    await button(label);
  }
  assert.equal(await evaluate("document.querySelector('.inspector [role=tab][aria-selected=true]').textContent"), 'Modification');
  assert.equal(await evaluate("document.querySelector('.source-panel .chain-list').children.length"), 4);
  await button('Legend');
  assert.match(await evaluate("document.querySelector('.diagram-legend:not([hidden])').textContent"), /Proposed disulfide/);
  await button('Modification');
  await button('About Disulfide');
  assert.match(await evaluate("document.querySelector('.inspector [role=tabpanel]:not([hidden]) .help-note:not([hidden])').textContent"), /Ordinary pairing/);
  await button('About Disulfide');
  await click('.layout-menu > summary');
  await click('.layout-help > summary');
  assert.match(await evaluate("document.querySelector('.layout-help[open] p').textContent"), /keeps pinned domains fixed/);
  await click('.layout-menu > summary');

  await click(selector('YTE on all Fc domains'));
  await click(selector('LALAPG on all Fc domains'));
  await button('Info');
  await button('VH8');
  await insert(selector('Specificity'), 'b', true);
  await button('VL13');
  await insert(selector('Specificity'), 'b', true);
  await button('CH35');
  await button('Modification');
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

  await button('Info');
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
  await click('.domain-actions > summary');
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
  assert.equal(await evaluate("document.querySelector('.dock button[data-glyph-chip] [data-glyph=variable]') !== null"), true);

  const snapshot = () => evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1'))");
  const fixture = 'VH(12:24)-CH1(16)[NOTE:copy me]|VL(24:12)-CL(30)\nASEQ(16)=ACDE;\nDSEQ(16)=GCTTGTGATGAA;';
  await insert(source, fixture);
  await button('CH116');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector('Domain DSEQ'))})`), null);
  await button('Duplicate domain');
  assert.match(await text(), /CH1\(16\)\[NOTE:copy me\]-CH1\(31\)\[NOTE:copy me\]/);
  assert.match(await text(), /ASEQ\(31\)=ACDE;/);
  assert.match(await text(), /DSEQ\(31\)=GCTTGTGATGAA;/);
  assert.equal(await selectedChip(), 'CH131');
  await button('Undo');
  assert.equal(await text(), fixture);

  await button('Auto-pair');
  assert.match(await text(), /CH1\(16:30\)/);
  assert.doesNotMatch(await text(), /\{\d+\}/);
  await button('CH116');
  await button('Modification');
  const otherDomain = '.inspector [role=tabpanel]:not([hidden]) .panel-section:first-child select';
  assert.deepEqual(await evaluate(`[...document.querySelector(${JSON.stringify(otherDomain)}).options].map(item => item.value)`), ['', 'c1d0', 'c1d1']);
  const chooseCl = () => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(otherDomain)});
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(field, 'c1d1');
    field.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await chooseCl();
  await button('Add S–S');
  assert.match(await text(), /CH1\(16:30\)\{1\}/);
  assert.equal(await evaluate("document.querySelectorAll('.diagram [data-disulfide=proposed]').length"), 1);
  await button('Remove S–S');
  assert.match(await text(), /CH1\(16:30\)/);
  assert.doesNotMatch(await text(), /\{\d+\}/);
  await button('Add S–S');
  await button('Fit');
  const anchor = await evaluate(`(() => {
    const { x, y, width, height } = document.querySelector('.diagram [data-node="c0d0"] [data-glyph]').getBoundingClientRect();
    return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
  })()`);
  await request('Input.dispatchMouseEvent', { type: 'mousePressed', ...anchor, button: 'left', clickCount: 1 });
  await request('Input.dispatchMouseEvent', { type: 'mouseMoved', x: anchor.x + 10, y: anchor.y + 6, buttons: 1 });
  await request('Input.dispatchMouseEvent', { type: 'mouseReleased', x: anchor.x + 10, y: anchor.y + 6, button: 'left', clickCount: 1 });
  await until(async () => (await snapshot()).pins.c0d0, 'drag records a pin');
  const project = await snapshot();
  await button('Clear canvas');
  assert.equal(await text(), '');
  assert.equal(await evaluate("document.querySelectorAll('.diagram [data-node]').length"), 0);
  assert.deepEqual(await snapshot(), { text: '', validText: '', pins: {} });
  await button('Undo');
  assert.deepEqual(await snapshot(), project);
  await insert(source, `${project.text}-BROKEN`);
  await until(async () => (await snapshot()).text.endsWith('BROKEN'), 'invalid text remains visible');
  await button('Clear canvas');
  assert.equal(await text(), '');
  await button('Undo');
  assert.deepEqual(await snapshot(), { ...project, text: `${project.text}-BROKEN` });
  await button('Undo');
  assert.deepEqual(await snapshot(), project);

  await button('Tidy');
  assert.deepEqual((await snapshot()).annotations.designedDisulfides, [{ from: 2, to: 4, createdPair: false }]);
  await click(selector('Export SVG'));
  const savedProjectPath = join(directory, 'multiab.svg');
  const savedProject = await until(() => readFile(savedProjectPath, 'utf8'), 'proposed bond SVG download');
  assert.match(savedProject, /designedDisulfides/);
  await unlink(savedProjectPath);
  await button('Clear canvas');
  await evaluate(`(() => {
    const files = new DataTransfer();
    files.items.add(new File([${JSON.stringify(savedProject)}], 'disulfide.svg', { type: 'image/svg+xml' }));
    document.querySelector('.viewport').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: files }));
  })()`);
  await until(() => evaluate("Boolean(document.querySelector('.diagram [data-disulfide=proposed]'))"), 'proposed bond SVG reopened');
  await button('Info');
  await evaluate("document.querySelector('.dock-head button:last-child').focus({ preventScroll: true })");
  await request('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await request('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await until(() => evaluate("document.querySelector('[role=tooltip]:popover-open')?.textContent === 'Add Heavy-chain variable'"), 'keyboard tooltip');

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
  console.log('Editor browser acceptance passed: panels and tabs, layout help and keyboard hints, clear and undo with pins, domain duplication and sequence records, proposed S–S round trip, AbML editing and presets, library, glycan and dock glyphs, SVG/PNG and one-page PDF.');
});
