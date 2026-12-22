import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { sessionDownload, withBrowser } from './local-browser.mjs';

await withBrowser(async ({ request, evaluate, until, directory, base }) => {
  const reloadAndWait = async (condition, label) => {
    const { frameTree } = await request('Page.getFrameTree');
    await request('Page.reload');
    await until(async () => {
      const current = await request('Page.getFrameTree');
      return current.frameTree.frame.loaderId !== frameTree.frame.loaderId && await evaluate(condition);
    }, label);
  };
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
    await until(() => evaluate(`(() => {
      const button = document.querySelector(${key});
      const group = button?.closest('.fc-mutation-group');
      if (group && !group.open && group.getClientRects().length) group.querySelector('summary').click();
      return !!button?.getClientRects().length && !button.matches(':disabled') && (!group || group.open);
    })()`), selector);
    await evaluate(`document.querySelector(${key}).click()`);
    await evaluate('new Promise((resolve) => requestAnimationFrame(() => resolve(true)))');
  };
  const snapshot = () => evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1'))");
  const text = () => evaluate("document.querySelector('[aria-label=\"AbML source\"]').value");
  const source = '[aria-label="AbML source"]';
  const paste = (value, full = true) => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(source)});
    field.focus();
    field.setSelectionRange(${full ? '0, field.value.length' : 'field.value.length, field.value.length'});
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', ${JSON.stringify(value)});
    const handled = !field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    if (!handled) {
      field.setRangeText(${JSON.stringify(value)}, field.selectionStart, field.selectionEnd, 'end');
      field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
    }
    return handled;
  })()`);
  const selector = (name) => `[aria-label=${JSON.stringify(name)}]`;
  const mutationWarning = async (pattern, action = 'Continue') => {
    const dialog = 'dialog[open]';
    await until(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(dialog)}))`), 'mutation confirmation');
    assert.match(await evaluate(`document.querySelector(${JSON.stringify(dialog)}).textContent`), pattern);
    await button(action);
    await until(() => evaluate(`!document.querySelector(${JSON.stringify(dialog)})`), 'mutation confirmation dismissed');
  };
  const button = (name) => evaluate(`(() => {
    const match = [...document.querySelectorAll('button')].find((item) => item.getClientRects().length && !item.matches(':disabled')
      && (item.textContent === ${JSON.stringify(name)} || item.getAttribute('aria-label') === ${JSON.stringify(name)}));
    if (!match) throw new Error('Missing visible button ' + ${JSON.stringify(name)});
    match.click();
  })()`);
  async function clearCanvas() {
    await button('Clear canvas');
    await click('.confirm-dialog[open] .danger');
  }
  const key = (name) => evaluate(`(() => {
    const viewport = document.querySelector('.viewport');
    viewport.focus();
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true }));
  })()`);
  await request('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  await request('Page.navigate', { url: base.href });
  await until(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(source)}))`), 'editor mount');
  assert.equal(await evaluate("document.querySelectorAll('.library-card').length"), 0);
  assert.equal(await evaluate(`(() => {
    const active = document.querySelector('[role=tab][aria-selected=true]');
    return document.getElementById(active.getAttribute('aria-controls')).getAttribute('aria-labelledby') === active.id;
  })()`), true);
  const libraryDefault = await text();
  assert.doesNotMatch(libraryDefault, /ASEQ\(/);
  const defaultProject = await until(() => evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1'))"), 'annotated default project');
  assert.ok(defaultProject.sequences?.some(({ id }) => id === 1));
  assert.deepEqual(defaultProject.provenance, { source: 'library', backendAnnotation: 'whole-chain' });
  assert.equal(defaultProject.annotations.disulfides.length, 4);
  assert.ok(defaultProject.domainAnnotations.some(record => record.variable_numbering?.length === 2));
  assert.equal(await evaluate("document.querySelector('.inspector-reference')"), null);
  await button('Modification');
  const fabLine = () => evaluate(`!!document.querySelector('.diagram [data-interaction="c0d2:c1d1"] [data-bond-line]')`);
  for (const name of ['C220S', 'Upper hinge deletion']) {
    await button('3H');
    assert.equal(await fabLine(), true);
    const target = '[data-fc-action="' + name + '"]';
    await click(`.preset:has(${target}) .fc-details-button`);
    const details = await evaluate("document.querySelector('.fc-detail-dialog[open]').textContent");
    assert.doesNotMatch(details, /\bcounts?\b|Workbook estimate/i);
    assert.match(details, name === 'C220S' ? /Chain B only.*KEGG D13233/ : /Boundary example only/);
    await click('.fc-detail-dialog[open] header button');
    assert.equal(await evaluate(`document.querySelector('${target}').disabled`), true);
    assert.match(await evaluate(`document.querySelector('${target}').closest('.preset').textContent`), /UNPAIRED-CL-C214/);
    assert.deepEqual(await snapshot(), defaultProject);
    assert.equal(await fabLine(), true);
    await key('Escape');
  }
  await reloadAndWait("!!document.querySelector('.diagram svg')", "fresh editor");
  await button('Info');
  const selectedReference = () => evaluate("document.querySelector('.inspector-reference')?.textContent ?? ''");
  await click('.chain-list > li:nth-child(1) .domain-chip:nth-child(1)');
  assert.match(await selectedReference(), /human IGHV3-9, IGHJ5/);
  await click('.chain-list > li:nth-child(2) .domain-chip:nth-child(2)');
  assert.match(await selectedReference(), /Constant region.*IGKC.*P01834/);
  assert.match(await evaluate("document.querySelector('[aria-label=\"Light chain type\"]').textContent"), /IGKC.*IGLC2/);
  await click('.chain-list > li:nth-child(1) .domain-chip:nth-child(5)');
  assert.match(await selectedReference(), /Subclass.*IgG1/);
  assert.equal(await evaluate("Boolean(document.querySelector('.inspector-reference select'))"), false);
  await click('.chain-list > li:nth-child(1) .domain-chip:nth-child(1)');
  assert.match(await selectedReference(), /human IGHV3-9/);
  assert.doesNotMatch(await text(), /IGHV3-9/);
  const original = 'VH.a(1:6)-CH1(2:7)-H(3:10)-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2)|VH.a(8:13)-CH1(9:14)-H(10:3)-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9)';
  assert.equal(await paste(original), true);
  const inwardGlycans = (scope) => evaluate(`(() => {
    const glycans = [...document.querySelectorAll(${JSON.stringify(scope + ' [data-glyph=glycan]')})];
    if (glycans.length !== 2) return false;
    const entries = glycans.map(glycan => ({
      glycan,
      domain: glycan.closest('[data-node]').querySelector('[data-glyph=constant]').getBoundingClientRect(),
    })).sort((a, b) => a.domain.left - b.domain.left);
    return entries.every(({ glycan, domain }, index) => {
      const matrix = glycan.getScreenCTM();
      const outline = 0.7 * Math.hypot(matrix.a, matrix.c);
      const ends = [...glycan.querySelectorAll('circle')].map(end => end.getBoundingClientRect());
      return ends.length === 3 && ends.every(end => end.top >= domain.top && end.bottom <= domain.bottom
        && (index === 1 ? end.right + outline < domain.left : end.left - outline > domain.right));
    });
  })()`);
  assert.equal(await inwardGlycans('.diagram'), true);
  assert.equal(await evaluate("document.querySelectorAll('.canvas-toolbar .sliding-segmented').length"), 1);
  assert.equal(await evaluate("document.querySelectorAll('.topbar .session-menu button').length"), 2);
  assert.equal(await evaluate("document.querySelectorAll('.source-editor button').length"), 1);
  assert.equal(await evaluate("Boolean(document.querySelector('.source-feedback'))"), false);

  await insert(source, 'VHH.a(1)');
  await until(() => evaluate("document.querySelectorAll('svg [data-node]').length === 1"), 'single domain canvas');
  await insert(source, 'VH-VL');
  await until(() => evaluate("document.querySelector('.source-state[aria-expanded]')?.textContent.trim() === 'AbML 1.3 · Warning (1)'"), 'a warning shows a count');
  await button('AbML 1.3 · Warning (1)');
  assert.equal(await evaluate("document.querySelectorAll('.diagnostics [data-severity=warning]').length"), 1);
  await insert(source, 'VHH.a(1)');
  await insert(source, 'VHH.a(1)-BROKEN');
  await until(() => evaluate("document.querySelector('[role=status]').textContent.includes('last valid')"), 'validation fallback');
  assert.equal(await evaluate("document.querySelectorAll('svg [data-node]').length"), 1);
  const notesText = () => evaluate("document.querySelector('.domain-evidence')?.textContent ?? ''");
  await evaluate("document.querySelector('.source-state.is-error').click()");
  const diagnostic = '.diagnostics button[data-severity=error]';
  await click(diagnostic);
  await until(() => evaluate(`document.activeElement?.matches('${source}') && document.activeElement.selectionStart < document.activeElement.selectionEnd`), 'diagnostic selects the source span');
  await button('Switch to Chinese');
  await evaluate("document.querySelector('.source-state.is-error').click()");
  assert.match(await evaluate("document.querySelector('.diagnostics').textContent"), /不支持的结构域类型 BROKEN/);
  await button('切换至 English');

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
  await button('Fit diagram');
  await request('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  assert.equal(await evaluate("document.querySelector('[data-theme]')"), null);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.app')).colorScheme"), 'light');
  assert.match(await evaluate("document.querySelector('.diagram svg').outerHTML"), /fill="#ffffff"/);
  await request('Emulation.setEmulatedMedia', { features: [] });

  await button('Modification');
  const mutationGroups = '[role=tabpanel]:not([hidden]) .fc-mutation-group';
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(`${mutationGroups} > summary`)}), item => item.textContent.trim())`),
    ['Disulfide', 'FcRn', 'Effector function', 'KiH / Heterodimerization', 'CrossMab', 'Others']);
  await button('Hide source panel');
  await button('Hide inspector');
  for (const [label, panel] of [['Show source panel', '.source-panel'], ['Show inspector', '.inspector']]) {
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector(label))}).closest(${JSON.stringify(panel)}) !== null`), true);
    await button(label);
  }
  assert.equal(await evaluate("document.querySelector('.inspector [role=tab][aria-selected=true]').textContent"), 'Modification');
  assert.equal(await evaluate("document.querySelector('.source-panel .chain-list').children.length"), 4);
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.chain-heading'), el => el.textContent)"),
    ['Chain 1', 'Chain 2', 'Chain 3', 'Chain 4']);
  assert.equal(await evaluate("document.querySelectorAll('.chain-heading button').length"), 0);
  await button('Help & Legend');
  await until(() => evaluate("document.querySelector('.help-dialog')?.matches(':modal')"), 'modal help');
  const legend = await evaluate("document.querySelector('.legend-card').textContent");
  const residueLegendColors = await evaluate(`Object.fromEntries([...document.querySelectorAll('.legend-card .cs-color-help li')]
    .map(item => [item.textContent.trim(), getComputedStyle(item.querySelector('i')).backgroundColor]))`);
  assert.match(legend, /Disulfide/);
  assert.match(legend, /CDR.*amber/i);
  assert.doesNotMatch(legend, /(?:Template|Proposed) disulfide|Stretched domain pairing|Conjugation site/);
  await button('Close help');
  await button('Modification');
  const disulfideGroup = `${mutationGroups}[data-category=disulfide]`;
  assert.match(await evaluate(`document.querySelector(${JSON.stringify(disulfideGroup)}).textContent`), /Select a domain to edit its disulfide/);
  const openMutationGroups = () => evaluate(`Array.from(document.querySelectorAll(${JSON.stringify(`${mutationGroups}[open] > summary`)}), item => item.textContent.trim())`);
  // Every group starts collapsed; a group the user opens stays open while the selection changes.
  assert.deepEqual(await openMutationGroups(), []);
  for (const domain of ['1VH', '3H', '2CH1', '4CH2', '5CH3']) {
    await button(domain);
    assert.deepEqual(await openMutationGroups(), [], domain);
  }
  const toggleGroup = category => evaluate(`document.querySelector(${JSON.stringify(`${mutationGroups}[data-category=${category}] > summary`)}).click()`);
  await toggleGroup('fcrn');
  await until(async () => (await openMutationGroups()).join() === 'FcRn', 'FcRn opened by the user');
  await button('4CH2');
  assert.deepEqual(await openMutationGroups(), ['FcRn'], 'manual FcRn state survives a domain switch');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(`${mutationGroups}[data-category=effector] > summary .icon`)})).transform !== 'none'`), true,
    'collapsed group arrow points right');
  await button('5CH3');
  for (const category of ['disulfide', 'kih', 'other']) await toggleGroup(category);
  await until(async () => (await openMutationGroups()).length === 4, 'CH3 groups opened for the scroll check');
  const inspectHead = () => evaluate("document.querySelector('.selection-head').getBoundingClientRect().top");
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const headTop = await inspectHead();
  await evaluate("document.querySelector('.inspector-body').scrollTop = 300");
  assert.ok(await evaluate("document.querySelector('.inspector-body').scrollTop > 0"));
  await until(async () => Math.abs((await inspectHead()) - headTop) <= 1, 'sticky inspector heading stays in place');
  for (const category of ['disulfide', 'fcrn', 'kih', 'other']) await toggleGroup(category);
  await until(async () => (await openMutationGroups()).length === 0, 'groups collapsed again');
  await key('Escape');
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const selection = () => evaluate("document.querySelector('.chain-list .domain-chip[aria-pressed=true]')?.textContent ?? null");
  const layoutTrigger = selector('Reset layout');
  const layoutKey = async (key, windowsVirtualKeyCode) => {
    await request('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode, text: key === 'Enter' ? '\r' : '' });
    await request('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode });
  };
  const layoutPoint = (element) => evaluate(`(() => {
    const { x, y, width, height } = (${element}).getBoundingClientRect();
    return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
  })()`);
  const layoutHover = async (element) => request('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await layoutPoint(element) });
  const leavePointer = () => request('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
  const layoutClick = async (element) => {
    const point = await layoutPoint(element);
    await request('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await request('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  };
  const layoutHint = (hint) => until(() => evaluate(`document.querySelector('.button-hint:popover-open')?.textContent === ${JSON.stringify(hint)}`), hint);
  const focusLayoutTrigger = () => evaluate(`document.querySelector(${JSON.stringify(layoutTrigger)}).focus()`);
  const layoutTriggerFocused = () => evaluate(`document.activeElement.matches(${JSON.stringify(layoutTrigger)})`);

  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(layoutTrigger)}).textContent`), '');
  await leavePointer();
  await layoutHover(`document.querySelector(${JSON.stringify(layoutTrigger)})`);
  await layoutHint('Discard manual positions and fit the automatic layout');
  await focusLayoutTrigger();
  const zoomBeforeReset = await zoomLevel();
  await button('Zoom out');
  assert.ok((await zoomLevel()) < zoomBeforeReset);
  await layoutKey('Enter', 13);
  assert.equal(await layoutTriggerFocused(), true);
  assert.equal(await zoomLevel(), zoomBeforeReset);

  const choose = (name, value) => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(selector(name))});
    field.value = ${JSON.stringify(value)};
    field.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const preset = name => `[data-fc-action="${name}"]`;
  const disabled = (name, scope) => evaluate(`document.querySelector(${JSON.stringify(preset(name, scope))}).disabled`);
  const entryText = (name, scope) => evaluate(`document.querySelector(${JSON.stringify(preset(name, scope))}).closest('.preset').textContent`);
  const assertDisabledPresetHint = async (name, scope, reason) => {
    const control = `document.querySelector(${JSON.stringify(preset(name, scope))})`;
    assert.equal(await disabled(name, scope), true);
    const target = `(${control}).closest('.disabled-hint-wrapper')`;
    const hint = await evaluate(`${target}.dataset.hint`);
    assert.ok(hint.includes(reason), hint);
    assert.equal(await evaluate(`(${control}).hasAttribute('title')`), false);
    await evaluate(`(() => { const group = (${control}).closest('details'); if (group && !group.open) group.querySelector('summary').click(); })()`);
    await leavePointer();
    await evaluate(`${target}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await until(async () => {
      const point = await layoutPoint(target);
      return evaluate(`${target}.contains(document.elementFromPoint(${point.x}, ${point.y}))`);
    }, 'disabled preset hint target is reachable by pointer');
    const shown = await evaluate(`(() => {
      ${target}.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
      return document.querySelector('.button-hint:popover-open')?.textContent;
    })()`);
    assert.equal(shown, hint);
    await layoutKey('Escape', 27);
    await leavePointer();
  };
  const subclassLocked = () => evaluate('!document.querySelector("[data-reference-subclass]")');
  const loadReference = async subclass => {
    const current = await snapshot();
    const domainMetadata = Object.fromEntries([2,3,4,5,9,10,11,12].map(id => [id,{subclass}]));
    const session = JSON.stringify({format:'MultiAb session',version:1,abml:current.text, domainMetadata, sequences:current.sequences});
    await evaluate(`(() => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([${JSON.stringify(session)}], 'reference.json'));
      document.querySelector('.viewport').dispatchEvent(new DragEvent('drop', {bubbles:true,dataTransfer}));
    })()`);
    await confirmSession();
    await until(async () => (await snapshot()).domainMetadata?.[4]?.subclass === subclass, 'reference session');
    await button('Modification');
  };

  const renderedBondLines = () => evaluate(`[...document.querySelectorAll('.diagram [data-bond-line]')]
    .map(line => line.outerHTML)`);
  assert.equal(await disabled('YTE'), true);
  assert.deepEqual(await renderedBondLines(), []);
  assert.equal(await selection(), null);
  assert.equal(await subclassLocked(), true);
  assert.equal((await snapshot()).domainMetadata?.[4]?.subclass, undefined);

  assert.equal(await text(), original);
  assert.equal(await paste('BROKEN'), false);
  await button('Undo');
  assert.equal(await subclassLocked(), true);
  assert.equal(await paste(' ', false), false);
  assert.equal(await subclassLocked(), true);
  assert.equal(await paste(original), true);
  assert.equal(await subclassLocked(), true);
  await button('Undo');
  assert.equal(await subclassLocked(), true);
  await button('Redo');
  assert.equal(await subclassLocked(), true);
  assert.equal(await paste(' ', false), false);
  assert.equal(await subclassLocked(), true);
  const genericBonds = await renderedBondLines();
  assert.equal(genericBonds.length, 0);
  assert.deepEqual(await renderedBondLines(), genericBonds);

  // Real ASEQ is not a mutable reference; manual comments never belong to a managed preset.
  const conflictFixture = original.replace('H(3:10)', 'H(3:10)[NOTE:Manual hinge note]') + '\nASEQ(4)=ACDE;';
  await insert(source, conflictFixture);
  assert.equal(await disabled('YTE'), true);
  await loadReference('IgG4');
  await button('4CH2');
  assert.doesNotMatch(await entryText('YTE'), /Verified backend EU numbering/);
  await assertDisabledPresetHint('YTE', undefined, 'Verified backend EU numbering is required to edit a supplied ASEQ.');
  await key('Escape');
  assert.equal(await selection(), '4CH2');
  await key('Escape');
  await click(preset('S228P'));
  await button('3H');
  const beforeHingeRemoval = await text();
  await click('.applied-mutations [data-mutation="S228P"] > .row button');
  await click('.mutation-scope button');
  await mutationWarning(/asymmetric IgG4 hinge.*Fab-arm exchange/, 'Cancel');
  assert.equal(await text(), beforeHingeRemoval);
  await click(preset('S228P'));
  await click('.mutation-scope button:last-of-type');
  assert.equal(await evaluate("!!document.querySelector('dialog[open]')"), false);
  assert.doesNotMatch(await text(), /S228P/);
  await button('Undo');
  assert.equal(await text(), beforeHingeRemoval);
  await key('Escape');
  assert.match(await text(), /NOTE:Manual hinge note/);

  assert.equal(await paste(original), true);
  assert.equal(await selection(), null);
  assert.equal(await disabled('YTE'), true);
  await loadReference('IgG1');
  for (const name of ['YTE', 'LALAPG', 'KiH', 'KiH disulfide', 'RF']) await click(preset(name));
  await mutationWarning(/RF.*FcRn binding/);
  assert.equal(await selection(), null);
  const assertPresetChains = async (expected, subclass = 'IgG1') => {
    const { text: abml, domainMetadata } = await snapshot();
    for (const [name, chains] of Object.entries(expected)) {
      const actual = abml.split('|').flatMap((chain, index) =>
        [...chain.matchAll(/\((\d+)/g)].some(([, id]) => domainMetadata?.[id]?.fcEdits?.some(edit =>
          edit.preset === name && edit.subclass === subclass)) ? [index + 1] : []);
      assert.deepEqual(actual, chains, name);
    }
  };
  await assertPresetChains({ YTE: [1, 3], LALAPG: [1, 3], 'KIH-knob': [1], 'KIH-hole': [3], 'KIH-S354C': [1], 'KIH-Y349C': [3], RF: [3] });
  // Adding a preset grows the Applied list above the row; the clicked row must stay where it was.
  const hexa = '[data-fc-action="HexaBody (E430G)"]';
  await click(hexa);
  await evaluate(`document.querySelector('${hexa}').scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const hexaTop = () => evaluate(`document.querySelector('${hexa}').closest('.fc-catalog-preset').getBoundingClientRect().top`);
  const hexaBefore = await hexaTop();
  const appliedCards = () => evaluate("document.querySelectorAll('.applied-mutations li').length");
  const cardsBefore = await appliedCards();
  await click(hexa);
  await until(async () => (await appliedCards()) !== cardsBefore, 'Applied list changed');
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  assert.ok(Math.abs(await hexaTop() - hexaBefore) <= 2, 'clicked preset row stays put while Applied mutations change');
  const hoverHint = async (targetSelector, expected, scroll = true) => {
    const element = `document.querySelector(${JSON.stringify(targetSelector)})`;
    await leavePointer();
    if (scroll) await evaluate(`${element}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const point = await layoutPoint(element);
    assert.equal(await evaluate(`(${element}.closest('[data-node]') ?? ${element}).contains(document.elementFromPoint(${point.x}, ${point.y}))`), true, `reachable ${targetSelector}`);
    await request('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
    const popover = ".button-hint:popover-open";
    await until(async () => (await evaluate(`document.querySelector('${popover}')?.textContent ?? ''`)).includes(expected), `hover ${targetSelector}: ${expected}`);
    assert.equal(await evaluate(`document.querySelectorAll('${popover}').length`), 1);
    await leavePointer();
  };
  await hoverHint('.preset:has([data-fc-action="YTE"]) .fc-details-button', 'M252Y / S254T / T256E (EU)');
  await button('4CH2');
  await hoverHint('.chain-list [data-mutated="true"][aria-pressed="true"]', 'L234A / L235A / P329G (EU)');
  await hoverHint('.applied-mutations [data-mutation="YTE"] .fc-details-button', 'Chain 1 · CH2 · M252Y / S254T / T256E');
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.applied-mutations [data-mutation="YTE"] .fc-chain-tag')].map(tag => [tag.tagName, tag.textContent])`),
    [['SPAN', 'Chain 1 · CH2'], ['SPAN', 'Chain 3 · CH2']], 'applied chain ownership is a static label');
  await evaluate("document.querySelector('.fc-mutation-group[data-category=other]:not([open]) > summary')?.click()");
  await button('Fit diagram');
  await hoverHint('.diagram [data-node="c0d3"] [data-glyph="constant"]', 'M252Y / S254T / T256E (EU)', false);
  await button('Info');
  assert.equal(await evaluate(`[...document.querySelectorAll('.annotation')].filter(row =>
    row.textContent.includes('ENHANCEFCRN') && row.textContent.includes('YTE') && row.querySelectorAll('.annotation-lock').length === 1).length`), 0);
  const notesY = () => evaluate("document.querySelector('.annotation-form').getBoundingClientRect().top");
  const yBefore = await notesY();
  await button('About Notes');
  assert.equal(await evaluate("document.querySelector('.help-note').matches(':popover-open')"), true);
  assert.equal(await notesY(), yBefore);
  for (const kind of ['NOTE', 'MOD', 'ANTI', 'TYPE', 'LENGTH']) {
    assert.ok(await evaluate(`document.querySelector('.notes-help').textContent.includes('${kind}')`));
  }
  assert.doesNotMatch(await evaluate("document.querySelector('.annotations')?.textContent ?? ''"), /@MultiAb:/);
  assert.doesNotMatch(await evaluate("document.querySelector('.annotations')?.textContent ?? ''"), /M252Y/);
  assert.equal(await evaluate("document.querySelector('.inspector select option[value=CHS]')"), null);
  await request('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', windowsVirtualKeyCode: 27 });
  await request('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', windowsVirtualKeyCode: 27 });
  assert.equal(await selection(), '4CH2');
  await key('Escape');
  await button('Modification');
  assert.match((await text()).split('|')[2], /NOPROTEINA/);
  assert.doesNotMatch((await text()).split('|')[0], /NOPROTEINA/);
  assert.equal((await text()).match(/NOTE:LALAPG\]/g)?.length, 2);
  await click(preset('YTE'));
  assert.doesNotMatch(await text(), /YTE|ENHANCEFCRN/);
  await assertPresetChains({ LALAPG: [1, 3] });
  assert.equal((await text()).match(/NOTE:LALAPG\]/g)?.length, 2);
  await click(preset('YTE'));
  await mutationWarning(/RF.*FcRn binding/);
  await assertPresetChains({ YTE: [1, 3] });
  const beforeWarnings = await text();
  await click(preset('P329G'));
  await mutationWarning(/LALAPG already includes P329G.*removes L234A\/L235A/, 'Cancel');
  assert.equal(await text(), beforeWarnings);
  await click(preset('P329G'));
  await mutationWarning(/LALAPG already includes P329G/);
  await assertPresetChains({ LALAPG: [], P329G: [1, 3] });
  await button('Undo');
  assert.equal(await text(), beforeWarnings);
  await click(preset('LS'));
  await mutationWarning(/YTE and LS.*half-life/, 'Cancel');
  assert.equal(await text(), beforeWarnings);
  assert.equal(await disabled('IHH-AAA'), true);
  assert.match(await evaluate(`document.querySelector(${JSON.stringify(preset('IHH-AAA'))}).dataset.hint`), /EU 435/);
  await click(preset('RF'));
  const beforeIhh = await text();
  await click(preset('IHH-AAA'));
  await mutationWarning(/opposing effects.*half-life/, 'Cancel');
  assert.equal(await text(), beforeIhh);
  await click(preset('IHH-AAA'));
  await mutationWarning(/opposing effects.*half-life/);
  assert.equal(await disabled('RF'), true);
  assert.match(await evaluate(`document.querySelector(${JSON.stringify(preset('RF'))}).dataset.hint`), /EU 435/);
  for (let i = 0; i < 2; i++) await button('Undo');
  assert.equal(await text(), beforeWarnings);
  await click(selector('Details · LS'));
  await until(() => evaluate("document.querySelector('.fc-detail-dialog')?.open"), 'Fc details dialog');
  assert.match(await evaluate("document.querySelector('.fc-detail-dialog').textContent"), /M428L.*N434S.*US8367805B2.*2029-07-09.*freedom-to-operate/s);
  await request('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await request('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await until(() => evaluate("!document.querySelector('.fc-detail-dialog')"), 'Fc details dialog closes');
  assert.equal(await evaluate("document.activeElement.getAttribute('aria-label')"), 'Details · LS');
  await click(selector('Details · LS'));
  assert.equal(await evaluate("document.querySelector('.fc-detail-dialog header button').textContent"), '×');
  for (const type of ['mousePressed', 'mouseReleased']) {
    await request('Input.dispatchMouseEvent', { type, x: 1, y: 1, button: 'left', clickCount: 1 });
  }
  await until(() => evaluate("!document.querySelector('.fc-detail-dialog')"), 'backdrop closes details');
  await button('Switch to Chinese');
  await click(selector('详情 · LS'));
  await until(() => evaluate("document.querySelector('.fc-detail-dialog')?.open"), 'Chinese Fc details');
  await request('Emulation.setDeviceMetricsOverride', { width: 360, height: 760, deviceScaleFactor: 1, mobile: true });
  assert.match(await evaluate("document.querySelector('.fc-detail-dialog').textContent"), /EU 位点.*2029-07-09.*不构成 FTO/s);
  assert.equal(await evaluate(`(() => {
    const dialog = document.querySelector('.fc-detail-dialog');
    return dialog.scrollWidth <= dialog.clientWidth && dialog.getBoundingClientRect().width <= innerWidth;
  })()`), true);
  await request('Emulation.clearDeviceMetricsOverride');
  await button('关闭');
  await button('切换至 English');
  console.log('E01 passed. Fc placement, RF/IHH-AAA blocking, and source-linked preset details.');

  // E02: drive the selected CH3's applied controls and check each history step.
  await button('Sequences');
  const highlights = () => evaluate(`Object.fromEntries([...document.querySelectorAll('.cs-chain')]
    .filter(chain => ['Chain 1', 'Chain 3'].includes(chain.getAttribute('aria-label')))
    .map(chain => [chain.getAttribute('aria-label'), [...chain.querySelectorAll('.cs-residue-change')]
      .map(node => [node.dataset.category, node.textContent, node.dataset.preset])]))`);
  const mutationHighlights = async (id, category) => Object.fromEntries(Object.entries(await highlights()).map(([chain, residues]) =>
    [chain, residues.filter(([color, , presetId]) => color === category && presetId === id).map(([, residue]) => residue).join('')]));
  const assertHighlights = async (id, category, chain1, chain3) => {
    assert.deepEqual(await mutationHighlights(id, category), { 'Chain 1': chain1, 'Chain 3': chain3 }, id);
  };
  const state = async () => ({ abml: await text(), highlights: await highlights() });
  const applied = id => `.applied-mutations [data-mutation=${JSON.stringify(id)}]`;
  const editApplied = async (id, action, warning) => {
    const before = await state();
    await evaluate(`(() => {
      const control = [...document.querySelectorAll(${JSON.stringify(`${applied(id)} button`)})]
        .find(button => button.textContent.trim() === ${JSON.stringify(action === 'Remove pair' ? 'Remove' : action)} && button.getClientRects().length);
      if (!control) throw new Error(${JSON.stringify(`Missing ${action} for ${id}`)});
      if (control.disabled) throw new Error(${JSON.stringify(`${action} for ${id} is disabled`)} + ': ' + control.title);
      control.click();
    })()`);
    if (await evaluate("!!document.querySelector('.mutation-scope button')")) {
      await click(action === 'Remove pair' ? '.mutation-scope button:last-of-type' : '.mutation-scope button');
    }
    if (warning) {
      assert.deepEqual(await state(), before);
      await mutationWarning(warning);
    }
    const after = await state();
    assert.notEqual(after.abml, before.abml);
    assert.notDeepEqual(after.highlights, before.highlights);
    await button('Undo');
    assert.deepEqual(await state(), before);
    await button('Redo');
    assert.deepEqual(await state(), after);
  };
  assert.equal(await evaluate("document.querySelectorAll('.diagram text[data-chain-label]').length"), 4);
  const swapButton = '.applied-mutations [data-mutation="KiH disulfide"] > .row button:last-of-type';
  const swapElement = `document.querySelector('${swapButton}')`;
  await evaluate(`${swapElement}.scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await layoutHover(swapElement);
  await evaluate('new Promise(resolve => setTimeout(() => resolve(true), 550))');
  assert.equal(await evaluate("document.querySelectorAll('.mutation-scope:popover-open').length"), 1);
  assert.equal(await evaluate("document.querySelectorAll('.button-hint:popover-open').length"), 0);
  await leavePointer();
  await evaluate(`${swapElement}.focus()`);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.mutation-scope')).pointerEvents"), 'none');
  assert.equal(await evaluate(`document.activeElement.hasAttribute('data-hint-suppress')`), true);
  assert.equal(await evaluate("document.querySelectorAll('.button-hint:popover-open').length"), 0);
  await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  await click('.applied-mutations [data-mutation="KiH disulfide"] .fc-details-button');
  const infoText = await evaluate("document.querySelector('.fc-detail-dialog').innerText");
  assert.match(infoText, /Applicable Fc subclass/);
  assert.doesNotMatch(infoText, /S354C[: ·]+S354C|Y349C[: ·]+Y349C|Cys349/);
  assert.equal(await evaluate(`(() => {
    const head = document.querySelector('.fc-detail-dialog header');
    const x = head.querySelector('button').getBoundingClientRect();
    return x.right > head.getBoundingClientRect().right - 5 && x.top < head.querySelector('h2').getBoundingClientRect().bottom;
  })()`), true);
  await click('.fc-detail-dialog header button');
  await assertHighlights('KIH-knob', 'kih', 'W', '');
  await assertHighlights('KIH-hole', 'kih', '', 'SAV');
  await assertHighlights('KIH-S354C', 'disulfide', 'C', '');
  await assertHighlights('KIH-Y349C', 'disulfide', '', 'C');
  await assertHighlights('RF', 'other', '', 'RF');
  const beforeAppliedEdits = await state();
  await button('5CH3');
  assert.equal(await evaluate("!!document.querySelector('.applied-mutations [data-mutation=RF]')"), false);
  for (const name of ['KiH', 'KiH disulfide']) {
    assert.equal(await evaluate(`Boolean(document.querySelector(${JSON.stringify(applied(name))})?.getClientRects().length)`), true, name);
  }
  await editApplied('KiH disulfide', 'Swap applied chains');
  assert.match(await evaluate(`document.querySelector(${JSON.stringify(applied('KiH disulfide'))}).textContent`), /Chain 1 · Knob.*Chain 3 · Hole/);
  await assertPresetChains({ 'KIH-S354C': [3], 'KIH-Y349C': [1] });
  await button('Undo');
  await button('5CH3');
  await editApplied('KiH', 'Swap applied chains', /RF will move from the former Hole chain/);
  await assertPresetChains({ 'KIH-knob': [3], 'KIH-hole': [1], 'KIH-S354C': [3], 'KIH-Y349C': [1], RF: [1] });
  await assertHighlights('KIH-knob', 'kih', '', 'W');
  await assertHighlights('KIH-hole', 'kih', 'SAV', '');
  await assertHighlights('KIH-S354C', 'disulfide', '', 'C');
  await assertHighlights('KIH-Y349C', 'disulfide', 'C', '');
  await assertHighlights('RF', 'other', 'RF', '');
  await button('5CH3');
  await editApplied('RF', 'Swap applied chains');
  await assertPresetChains({ RF: [3] });
  await assertHighlights('RF', 'other', '', 'RF');
  await button('5CH3');
  await editApplied('KiH disulfide', 'Remove', /unpaired cysteine/);
  await assertPresetChains({ 'KIH-S354C': [3], 'KIH-Y349C': [] });
  await assertHighlights('KIH-S354C', 'disulfide', '', 'C');
  await assertHighlights('KIH-Y349C', 'disulfide', '', '');
  await button('5CH3');
  await editApplied('KiH', 'Remove pair');
  await assertPresetChains({ 'KIH-knob': [], 'KIH-hole': [] });
  await assertHighlights('KIH-knob', 'kih', '', '');
  await assertHighlights('KIH-hole', 'kih', '', '');
  for (let i = 0; i < 4; i++) await button('Undo');
  assert.deepEqual(await state(), beforeAppliedEdits);
  await button('5CH3');
  await click(preset('cFAE (DuoBody)'));
  await mutationWarning(/overlapping CH3 pairing designs/);
  await assertPresetChains({ 'cFAE-F405L': [1], 'cFAE-K409R': [3] });
  await assertHighlights('cFAE-F405L', 'kih', 'L', '');
  await assertHighlights('cFAE-K409R', 'kih', '', 'R');
  await button('5CH3');
  await editApplied('cFAE', 'Swap applied chains');
  await assertPresetChains({ 'cFAE-F405L': [3], 'cFAE-K409R': [1] });
  await button('Undo');
  await button('Undo');
  assert.deepEqual(await state(), beforeAppliedEdits);

  await insert(source, original);
  await loadReference('IgG4');
  assert.equal(await evaluate("document.querySelectorAll('.fc-guardrail').length"), 1);
  assert.match(await evaluate("document.querySelector('.fc-guardrail').textContent"), /Chain 1, Chain 3.*S228/);
  await click('.fc-guardrail button');
  assert.equal(await evaluate("!!document.querySelector('dialog[open]')"), false);
  await assertPresetChains({ S228P: [1, 3] }, 'IgG4');
  assert.equal(await evaluate("document.querySelectorAll('.fc-guardrail').length"), 0);
  await button('Undo');
  await button('5CH3');
  const igg4Before = await state();
  await click(preset('cFAE (DuoBody)'));
  assert.deepEqual(await state(), igg4Before);
  await mutationWarning(/F405\/R409/);
  const igg4Double = 'cFAE-F405L-R409K';
  await assertPresetChains({ [igg4Double]: [1], 'cFAE-F405L': [], 'cFAE-R409K': [], 'cFAE-K409R': [] }, 'IgG4');
  await assertHighlights(igg4Double, 'kih', 'LK', '');
  assert.equal((await text()).split('|')[2], igg4Before.abml.split('|')[2], 'IgG4 WT partner remains unchanged');
  await button('5CH3');
  await editApplied('cFAE', 'Swap applied chains', /F405\/R409/);
  await assertPresetChains({ [igg4Double]: [3] }, 'IgG4');
  await assertHighlights(igg4Double, 'kih', '', 'LK');
  for (let i = 0; i < 4; i++) await button('Undo');
  assert.deepEqual(await state(), beforeAppliedEdits);
  await button('Sequences');
  console.log('E02 passed. Applied mutations, IgG4 cFAE WT/double Swap, Undo/Redo, and sequence highlights.');
  const expectConfirmation = async (message, confirmLabel, action) => {
    await action();
    await mutationWarning(message, confirmLabel);
  };

  await button('Info');
  await button('8VH');
  await insert(selector('Specificity'), 'b2');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector('Specificity'))}).getAttribute('aria-invalid')`), 'true');
  assert.match(await evaluate("document.querySelector('.field-error').textContent"), /letters only/);
  await insert(selector('Specificity'), 'b', true);
  await button('13VL');
  await insert(selector('Specificity'), 'b', true);
  assert.match(await text(), /VH\.b\(8:13\)/);
  assert.match(await text(), /VL\.b\(13:8\)/);
  await button('12CH3');
  assert.equal(await evaluate("document.querySelector('.annotation-form').closest('section').querySelector('h3').textContent"), 'Notes');
  await insert(selector('Domain note'), 'Reserved ]');
  await button('Add');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector('Domain note'))}).getAttribute('aria-invalid')`), 'true');
  assert.doesNotMatch(await text(), /Reserved/);
  await insert(selector('Domain note'), 'Unrelated retained text');
  await button('Add');
  await insert(selector('Domain note'), 'Remove just this text');
  await button('Add');
  const removeIndex = "[aria-label='Remove NOTE comment']";
  await evaluate(`Array.from(document.querySelectorAll('.annotation')).find((comment) => comment.textContent.includes('Remove just this text')).querySelector(${JSON.stringify(removeIndex)}).click()`);
  assert.match(await text(), /Unrelated retained text/);
  assert.doesNotMatch(await text(), /Remove just this text/);
  const commentTarget = '.diagram [data-domain-comments*="Unrelated retained text"] [data-glyph]';
  const viewBox = () => evaluate("document.querySelector('.diagram svg').getAttribute('viewBox')");
  const tooltip = () => evaluate("document.querySelector('.button-hint[data-domain-comments]:popover-open')?.textContent ?? ''");
  assert.equal(await tooltip(), '');
  assert.doesNotMatch(await evaluate("document.querySelector('.diagram svg').textContent"), /Unrelated retained text/);
  await button('Fit diagram');
  const { x: hoverX, y: hoverY } = await evaluate(`(() => {
    const { left, top, width, height } = document.querySelector(${JSON.stringify(commentTarget)}).getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  })()`);
  const hoverDomain = () => request('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoverX, y: hoverY });
  const leaveDomain = () => request('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
  const commentViewBox = await viewBox();
  assert.equal(await evaluate(`(() => {
    const svg = document.querySelector('.diagram svg');
    return !svg.querySelector(':scope > title') && svg.getAttribute('aria-label') === 'AbML domain schematic';
  })()`), true, 'interactive SVG has an accessible name without a native root tooltip');
  const plainNode = '.diagram [data-node]:not([data-domain-comments])';
  const plainPoint = await evaluate(`(() => {
    for (const node of document.querySelectorAll(${JSON.stringify(plainNode)})) {
      const glyph = node.querySelector('[data-glyph]');
      if (!glyph) continue;
      const { left, top, width, height } = glyph.getBoundingClientRect();
      const x = Math.round(left + width / 2), y = Math.round(top + height / 2);
      if (document.elementFromPoint(x, y)?.closest('[data-node]') === node) return { x, y };
    }
    return null;
  })()`);
  assert.ok(plainPoint, 'an uncommented domain is reachable by pointer');
  await request('Input.dispatchMouseEvent', { type: 'mouseMoved', ...plainPoint });
  await until(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(`${plainNode}:hover`)}))`), 'uncommented domain hover');
  assert.equal(await tooltip(), '');
  await hoverDomain();
  await until(async () => (await tooltip()).includes('NOTE: Unrelated retained text'), 'domain comment tooltip');
  await leaveDomain();
  assert.equal(await tooltip(), '');
  await layoutKey('Tab', 9);
  await evaluate(`document.querySelector(${JSON.stringify(commentTarget)}).closest('[data-node]').focus()`);
  await until(async () => (await tooltip()).includes('NOTE: Unrelated retained text'), 'keyboard domain comment');
  await evaluate('document.activeElement.blur()');
  assert.equal(await tooltip(), '');
  assert.equal(await viewBox(), commentViewBox);

  const beforeSequenceEdits = await text();
  await button('12CH3');
  assert.equal(await evaluate(`!!document.querySelector('[aria-label="Domain ASEQ"]')`), false);
  assert.doesNotMatch(await evaluate(`document.querySelector('.inspector [role=tabpanel]:not([hidden])').textContent`), /Amino-acid sequence/);
  await button('13VL');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector('Light chain type'))})`), null);

  await insert(source, beforeSequenceEdits + '\nASEQ(12)=ACDE;');
  assert.doesNotMatch(await text(), /ASEQ\(/);
  assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1'))?.sequences"), [{ kind: 'ASEQ', id: 12, value: 'ACDE' }]);

  await insert(source, (await text()).replace('VH.b(8:13)', "VH'1.b(8:13)-X-VH'2.b(8)"));
  await button('8VH');
  assert.match(await text(), /VH'1.*VH'2/s);
  assert.equal(await evaluate("document.querySelector('.inspector select option[value=VHH]')"), null);

  assert.equal(await paste(beforeSequenceEdits), true);

  const beforeDock = await text();
  const dock = (type, shiftKey = false) => evaluate(`(() => {
    const chip = [...document.querySelectorAll('.dock .domain-chip')].find((item) => item.textContent === ${JSON.stringify(type)});
    chip.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: ${shiftKey} }));
  })()`);
  const selectedChip = () => evaluate("document.querySelector('.chain-list .domain-chip[aria-pressed=\"true\"]')?.textContent ?? null");
  await insert(source, 'VH(1)');
  await until(() => evaluate("document.querySelectorAll('svg [data-node]').length === 1"), 'single VH');
  const panelState = () => evaluate(`(() => {
    const controls = [...document.querySelectorAll('.bottom-panel-tools > button[aria-controls]')];
    return controls.map(control => [control.getAttribute('aria-expanded'), document.getElementById(control.getAttribute('aria-controls')).getBoundingClientRect().height > 0]);
  })()`);
  assert.deepEqual(await panelState(), [['false', false], ['false', false]]);
  await button('1VH');
  assert.deepEqual(await panelState(), [['false', false], ['false', false]]);
  await button('Add domains');
  assert.deepEqual(await panelState(), [['false', false], ['true', true]]);
  await button('Sequences');
  assert.deepEqual(await panelState(), [['true', true], ['false', false]]);
  await button('Add domains');
  assert.deepEqual(await panelState(), [['false', false], ['true', true]]);
  await button('Sequences');
  await button('Add domains');
  await dock('CH1');
  await until(async () => (await text()) === 'VH(1)-CH1(2)', 'dock inserts after the selection with a new ID');
  assert.equal(await selectedChip(), '2CH1');
  await dock('VL', true);
  await until(async () => (await text()) === 'VH(1)-VL(3)-CH1(2)', 'shift-click inserts before');
  assert.equal(await selectedChip(), '3VL');
  await key('ArrowLeft');
  assert.equal(await selectedChip(), '1VH');
  await key('Delete');
  await until(async () => (await text()) === 'VL(3)-CH1(2)', 'Delete removes the selected domain');
  assert.equal(await selectedChip(), null);
  await key('ArrowRight');
  assert.equal(await selectedChip(), '3VL');
  await evaluate(`(() => {
    const toolbar = document.querySelector('[aria-label="Zoom in"]');
    toolbar.focus();
    toolbar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
  })()`);
  assert.equal(await text(), 'VL(3)-CH1(2)');
  await key('Escape');
  assert.equal(await selectedChip(), '3VL');
  assert.equal(await evaluate("!!document.querySelector('.toast')"), false);
  await key('Escape');
  assert.equal(await selectedChip(), null);
  const helpLabel = 'Help & Legend';
  await evaluate(`document.querySelector(${JSON.stringify(selector(helpLabel))}).focus()`);
  await click(selector(helpLabel));
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), 'Close help');
  const help = await evaluate("document.querySelector('.help-dialog:modal').textContent");
  assert.ok(help.includes('Delete the selected domain'));
  assert.ok(help.includes('Residue colors'));
  await layoutKey('Escape', 27);
  await until(() => evaluate("!document.querySelector('.help-dialog')"), 'Escape closes Help');
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), helpLabel);
  assert.equal(await evaluate("Boolean(document.querySelector('.inspector .summary'))"), true);
  assert.equal(await evaluate("document.querySelectorAll('.inspector .summary > div:not(.summary-reference)').length"),4);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.inspector .summary')).gridTemplateColumns.split(' ').length"),2);
  await dock('VHH');
  await until(async () => (await text()) === 'VL(3)-CH1(2)|VHH(4)', 'no selection starts a new chain');
  assert.equal(await evaluate("document.querySelector('.dock button[data-glyph-chip] [data-glyph=variable]') !== null"), true);

  // A compact curated CrossMab: CH1 is on the VL chain, CL on the VH chain.
  const curated = 'VH(1)-CL(2:7)-H(3)-CH2(4)-CH3(5)|VL(6)-CH1(7:2)[LENGTH:3][NOTE:retain me]\nASEQ(1)=GG;\nASEQ(2)=AC;\nASEQ(3)=CD;\nASEQ(4)=EF;\nASEQ(5)=GH;\nASEQ(6)=VV;\nASEQ(7)=ADC;';
  const arm = { ch1:7, cl:2, hinge:3, longName:'Long arm', shortName:'Short arm', upper:'C', ch1Sequence:'ADC', clSequence:'AC', hingeSequence:'CD', eu:220, source:'Reviewed test record', bond:'annotated', endpoints:{ch1:3, cl:2} };
  async function confirmSession() {
    await until(() => evaluate("!!document.querySelector('.confirm-dialog[open] :is(.primary,.danger)')"), 'session preview');
    await evaluate("document.querySelector('.confirm-dialog[open] :is(.primary,.danger)').click()");
  }
  const dropFile = async (markup, filename) => { await evaluate(`(() => {
    const transfer = new DataTransfer(); transfer.items.add(new File([${JSON.stringify(markup)}], ${JSON.stringify(filename)}, {type: ${JSON.stringify(filename.endsWith('.json'))} ? 'application/json' : undefined}));
    document.querySelector('.viewport').dispatchEvent(new DragEvent('drop', {bubbles:true,dataTransfer:transfer}));
  })()`);
    if (filename.endsWith('.json') && !['mixed.json','wrong-version.json','invalid.json'].includes(filename)) await confirmSession();
  };
  const session = (abml, fields = {}) => JSON.stringify({ format: 'MultiAb session', version: 1, abml, ...fields });
  const linkerExample = 'VH(1)-CH1(2:7)-H(3)-CH2(4)-CH3(5)-L(8)-VHH(9)|VL(6)-CL(7:2)';
  await dropFile(session(linkerExample), 'linker.json');
  await until(async () => (await text()) === linkerExample, 'Linker example');
  await button('Modification');
  await button('8L');
  assert.equal(await evaluate("document.querySelectorAll('.applied-mutations, .fc-arm-list, .fc-mutation-group').length"), 0);
  assert.match(await evaluate("document.body.innerText"), /No presets for this linker/);
  await button('1VH');
  assert.equal(await evaluate("document.querySelectorAll('.fc-arm-list li[aria-current]').length"), 1);
  assert.equal(await evaluate("document.querySelectorAll('.fc-mutation-group[data-category=disulfide] option[value=c0d5]').length"), 0);
  if (await evaluate("!!document.querySelector('.toast')")) await key('Escape');
  await key('Escape');
  assert.equal(await evaluate("document.querySelectorAll('.fc-arm-list li[aria-current]').length"), 0);
  await button('Info');
  const curatedStructure = curated.split('\n')[0];
  await dropFile(session(curated, { annotations: { version: 1, arms: [arm] } }), 'reviewed.json');
  await until(async () => (await text()) === curatedStructure, 'curated CrossMab project');
  await button('7CH1');
  await button('Sequences');
  const residueTooltip = query => evaluate(`(() => {
    const residue = document.querySelector(${JSON.stringify(query)});
    if (!residue) return '';
    residue.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    return true;
  })()`).then(() => evaluate(`document.querySelector('.cs-residue-tooltip')?.textContent ?? ''`));
  await button('Modification');
  assert.equal(await evaluate(`!!document.querySelector('.fc-mutation-group[data-category=other] .cs-junction')`), true);
  const assertJunction = async (seq, chainLength, label, bondStatus) => {
    assert.doesNotMatch(await text(), /ASEQ\(/);
    assert.equal(((await snapshot()).sequences ?? []).find(({ id }) => id === 7)?.value, seq);
    assert.ok((await text()).includes(`[LENGTH:${seq.length}]`));
    assert.match(await text(), /NOTE:retain me/);
    assert.equal(await evaluate("document.querySelectorAll('.diagram [data-node]').length"), 7);
    const view = await evaluate("document.querySelector('[aria-label=\"Chain 2\"] header').textContent");
    assert.ok(view.includes(`${chainLength} aa`), view);
    const geometry = await evaluate("document.querySelector('.fc-arm-list li').textContent");
    assert.ok(geometry.includes(`Short arm C${chainLength} ↔ Long arm C4 · ${bondStatus}`), geometry);
    assert.equal(await evaluate("document.querySelector('[aria-label=\"Chain 2\"] .cs-residue-change')?.textContent"), 'S');
    assert.match(await residueTooltip('[aria-label="Chain 2"] .cs-residue-change'), label);
  };
  assert.equal(await evaluate("document.querySelector('.cs-junction input').value"), '');
  await insert('.cs-junction input', 'X');
  assert.equal(await evaluate("document.querySelector('.cs-junction .primary').disabled"), true);
  await insert('.cs-junction input', 'AS');
  assert.equal(await evaluate("document.querySelector('.cs-junction output').textContent"), 'AD → AS');
  await insert('.cs-junction input', 'S');
  assert.equal(await evaluate("document.querySelector('.cs-junction output').textContent"), 'AD → SD');
  await button('Apply junction edit');
  await assertJunction('SDC', 5, /Junction editA → S/, 'annotated bond');
  assert.match(await notesText(), /CrossMab CH1–CL/);
  assert.match(await notesText(), /Upper hinge · C \(5–5\).*Disulfides.*Short arm C5/);
  assert.doesNotMatch(await notesText(), /Reviewed test record|source notation/);
  assert.match(await notesText(), /Junction edit.*A → S/);
  const subState = await snapshot();
  await evaluate("(() => { const field = document.querySelector('.cs-junction select'); field.value = 'insert'; field.dispatchEvent(new Event('change', {bubbles:true})); })()");
  await insert('.cs-junction input', 'S');
  await button('Apply junction edit');
  await assertJunction('SADC', 6, /Junction edit.*S · engineered/, 'annotated bond');
  assert.match(await notesText(), /Junction edit.*∅ → S/);
  const insertedState = await snapshot();
  const junctionSelection = await selection();
  await button('Undo');
  assert.deepEqual(await snapshot(), subState);
  await button('Redo');
  assert.deepEqual(await snapshot(), insertedState);
  assert.equal(await selection(), junctionSelection);
  await button('Export session');
  const junctionPath = join(directory, await sessionDownload(directory, until));
  const junctionSession = await until(() => readFile(junctionPath, 'utf8'), 'junction session download');
  await unlink(junctionPath);
  await clearCanvas();
  assert.equal(await evaluate("document.querySelectorAll('.fc-mutation-group[data-category=disulfide], .fc-mutation-group > summary').length"), 0);
  await dropFile(junctionSession, 'junction.json');
  await until(async () => (await text()) === insertedState.text, 'junction project reopened');
  assert.deepEqual((await snapshot()).annotations, insertedState.annotations);
  await button('7CH1');
  await assertJunction('SADC', 6, /Junction edit.*S · engineered/, 'annotated bond');
  await button('Reset junction edit');
  assert.equal(((await snapshot()).sequences ?? []).find(({ id }) => id === 7)?.value, 'ADC');
  assert.doesNotMatch(await text(), /@MultiAb:junction|ASEQ\(/);
  await button('Info');
  await button('Sequences');
  const noTransfer = curated.replace('ASEQ(2)=AC;', 'ASEQ(2)=APTECS;').replace('ASEQ(3)=CD;', 'ASEQ(3)=ESKYGPPCPSCPA;');
  const untransferred = { ch1:7, cl:2, hinge:3, longName:'Long arm', shortName:'Short arm', upper:'',
    ch1Sequence:'ADC', clSequence:'APTECS', hingeSequence:'ESKYGPPCPSCPA', source:'Reviewed junction only', bond:'unknown' };
  await dropFile(session(noTransfer, { annotations: { version: 1, arms: [untransferred] } }), 'no-transfer.json');
  await until(async () => (await snapshot()).annotations?.arms[0]?.upper === '', 'read saved boundary evidence');
  await button('7CH1');
  await button('Modification');
  assert.equal(await evaluate("document.querySelector('.crossmab-details form, form.crossmab-details')"), null);
  assert.doesNotMatch(await evaluate("document.querySelector('.inspector').textContent"), /Record boundary and bond|Edit annotation/);
  const boundaryState = await snapshot();
  assert.deepEqual(boundaryState.annotations.arms.map(({ upper, bond }) => [upper, bond]), [['', 'unknown']]);
  assert.equal(await evaluate("document.querySelector('.diagram [data-bond]')"), null);
  await button('Restore conventional Fab');
  await click('.confirm-dialog[open] .primary');
  const restoredBoundary = await snapshot();
  assert.match(restoredBoundary.text, /^VH\(1\)-CH1\(7:2\).*\|VL\(6\)-CL\(2:7\)/);
  assert.equal(restoredBoundary.annotations.arms[0].bond, 'unknown');
  assert.equal((restoredBoundary.sequences ?? []).find(({ id }) => id === 2)?.value, 'APTECS');
  await button('Undo');
  assert.deepEqual(await snapshot(), boundaryState);
  await button('Redo');
  assert.deepEqual(await snapshot(), restoredBoundary);
  await button('Export session');
  const boundarySession = await until(() => readFile(junctionPath, 'utf8'), 'boundary session download');
  await unlink(junctionPath);
  await clearCanvas();
  await dropFile(boundarySession, 'boundary.json');
  await until(async () => (await text()) === restoredBoundary.text, 'boundary project reopened');
  assert.deepEqual((await snapshot()).annotations, restoredBoundary.annotations);
  assert.equal(await evaluate("document.querySelector('.diagram [data-bond]')"), null);

  const fixture = 'VH(12:24)-CH1(16)[NOTE:copy me]|VL(24:12)-CL(30)\nASEQ(16)=ACDE;\nDSEQ(16)=GCTTGTGATGAA;';
  await insert(source, fixture);
  await button('16CH1');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(selector('Domain DSEQ'))})`), null);
  assert.equal(await evaluate("Boolean(document.querySelector('.selection-actions, .domain-actions'))"), false);
  assert.doesNotMatch(await text(), /ASEQ\(|DSEQ\(/);
  assert.deepEqual((await snapshot()).sequences, [
    { kind: 'ASEQ', id: 16, value: 'ACDE' },
    { kind: 'DSEQ', id: 16, value: 'GCTTGTGATGAA' },
  ]);

  const otherDomain = `${disulfideGroup} select`;
  assert.deepEqual(await evaluate(`[...document.querySelector(${JSON.stringify(otherDomain)}).options].map(item => item.value)`), ['', 'c0d0', 'c1d0', 'c1d1']);
  assert.equal(await evaluate("document.querySelectorAll('.diagram [stroke-dasharray=\"1 5\"]').length"), 0);
  assert.deepEqual(await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(otherDomain)});
    return [el.labels[0].firstChild.textContent, el.options[0].textContent, el.closest('fieldset').nextElementSibling]; })()`),
    ['Connect to', 'Another domain', null]);
  const chooseCl = () => evaluate(`(() => {
    const field = document.querySelector(${JSON.stringify(otherDomain)});
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(field, 'c1d1');
    field.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await chooseCl();
  await expectConfirmation(/available cysteines/, 'Declare disulfide', () => button('Add S–S'));
  assert.match(await text(), /CH1\(16:30\)\{1\}/);
  const solidDeclarations = () => evaluate("document.querySelectorAll('.diagram [data-disulfide=declared] [data-bond-line]:not([stroke-dasharray])').length");
  assert.equal(await solidDeclarations(), 1);
  assert.match(await notesText(), /Declared in AbML.*Domain 30.*1 S–S/);
  assert.match(await evaluate(`document.querySelector(${JSON.stringify(disulfideGroup)}).textContent`), /Declared in AbML/);
  await button('Remove S–S');
  assert.match(await text(), /CH1\(16:30\)/);
  assert.doesNotMatch(await text(), /\{\d+\}/);
  await expectConfirmation(/available cysteines/, 'Declare disulfide', () => button('Add S–S'));
  await button('Fit diagram');
  const fitZoom = await zoomLevel();
  const layoutPan = () => evaluate("document.querySelector('.viewport .diagram').style.transform");
  const fitPan = await layoutPan();
  const sketchSrc = () => evaluate("document.querySelector('.sketch-image img').src");
  const unpinnedSketch = await sketchSrc();
  const anchor = await evaluate(`(() => {
    const { x, y, width, height } = document.querySelector('.diagram [data-node="c0d0"] [data-glyph]').getBoundingClientRect();
    return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
  })()`);
  await request('Input.dispatchMouseEvent', { type: 'mousePressed', ...anchor, button: 'left', clickCount: 1 });
  await request('Input.dispatchMouseEvent', { type: 'mouseMoved', x: anchor.x + 10, y: anchor.y + 6, buttons: 1 });
  assert.equal(await sketchSrc(), unpinnedSketch);
  await request('Input.dispatchMouseEvent', { type: 'mouseReleased', x: anchor.x + 10, y: anchor.y + 6, button: 'left', clickCount: 1 });
  await until(async () => (await snapshot()).pins.c0d0, 'drag records a pin');
  assert.notEqual(await sketchSrc(), unpinnedSketch);
  await request('Input.dispatchMouseEvent', wheel);
  await until(async () => { const value = await zoomLevel(); return value > fitZoom && value; }, 'zoom after pinning');
  const viewPan = await layoutPan();
  assert.notEqual(viewPan, fitPan);
  const pinned = await snapshot();
  await layoutClick(`document.querySelector(${JSON.stringify(layoutTrigger)})`);
  assert.deepEqual((await snapshot()).pins, {});
  await until(async () => (await zoomLevel()) === fitZoom && (await layoutPan()) === fitPan, 'Reset fits the automatic positions');
  await button('Undo');
  const project = await snapshot();
  assert.deepEqual(project, pinned);
  await clearCanvas();
  assert.equal(await text(), '');
  assert.equal(await evaluate("document.querySelectorAll('.diagram [data-node]').length"), 0);
  assert.deepEqual(await snapshot(), { text: '', validText: '', pins: {}, provenance: { source: 'unknown' } });
  await click('.toast-action');
  assert.deepEqual(await snapshot(), project);
  await insert(source, `${project.text}-BROKEN`);
  await until(async () => (await snapshot()).text.endsWith('BROKEN'), 'invalid text remains visible');
  await clearCanvas();
  assert.equal(await text(), '');
  await button('Undo');
  assert.deepEqual(await snapshot(), { ...project, text: `${project.text}-BROKEN` });
  await button('Undo');
  assert.deepEqual(await snapshot(), project);

  assert.match(await text(), /CH1\(16:30\)\{1\}/);
  assert.equal(await solidDeclarations(), 1);
  await button('Export session');
  const savedProject = await until(() => readFile(junctionPath, 'utf8'), 'declared bond session download');
  assert.match(JSON.parse(savedProject).editor.abml, /CH1\(16:30\)\{1\}/);
  await unlink(junctionPath);
  await clearCanvas();
  assert.equal(await evaluate("document.querySelector('.session-menu-panel button:last-child').disabled"), false);

  const pickerPath = join(directory, 'disulfide.json');
  await writeFile(pickerPath, savedProject);
  await request('Page.setInterceptFileChooserDialog', { enabled: true });
  await button('Import session');
  const { root } = await request('DOM.getDocument');
  const { nodeId } = await request('DOM.querySelector', { nodeId: root.nodeId, selector: '.session-menu input[type=file]' });
  await request('DOM.setFileInputFiles', { nodeId, files: [pickerPath] });
  await request('Page.setInterceptFileChooserDialog', { enabled: false });
  await confirmSession();
  await until(async () => (await solidDeclarations()) === 1, 'declared bond reopened through the file picker');
  const goodSession = await snapshot();
  const invalidDraft = `${goodSession.text}-BROKEN`;
  await insert(source, invalidDraft);
  await button('Export session');
  const draftSession = await until(() => readFile(junctionPath, 'utf8'), 'invalid draft session download');
  assert.equal(JSON.parse(draftSession).editor.draft, invalidDraft);
  await clearCanvas();
  await dropFile(draftSession, 'draft.json');
  await until(async () => (await text()) === invalidDraft && (await solidDeclarations()) === 1, 'invalid draft reopened with its last valid diagram');
  assert.equal(await evaluate("document.querySelector('.workspace-actions [aria-label=Undo]').disabled"),true,'global restore starts fresh history');
  await dropFile(savedProject, 'disulfide.json');
  await until(async () => (await text()) === goodSession.text, 'valid session restored after draft');
  await unlink(junctionPath);
  const reopened = await snapshot();
  for (const [name, content, message] of [
    ['legacy.abml', 'VA-CA|VB-CB', 'Unsupported domain type: VA'],
    ['legacy-adc.abml', 'VH|[ADC]', '[ADC] is no longer supported'],
    ['legacy-conjugation.abml', 'VH^', 'Conjugation site modifier (^) is no longer supported'],
    ['mixed.json', session('VH|VG-CG'), 'Invalid session field abml.'],
    ['wrong-version.json', session(reopened.text, { version: 9 }), 'Unsupported session version 9.'],
    ['invalid.json', '{', 'Could not read this MultiAb session JSON.'],
    ['legacy.svg', '<svg><metadata>VHH</metadata></svg>', 'Choose or drop a session JSON or an AbML text file.'],
  ]) {
    await dropFile(content, name);
    await until(() => evaluate(`document.querySelector('.toast-message').textContent.includes(${JSON.stringify(message)})`), `${name} rejection`);
    assert.deepEqual(await snapshot(), reopened);
  }
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.palette-group')].map(group => group.getAttribute('aria-label'))"),
    ['Heavy domains', 'Light domains', 'Single domain domains', 'Other domains']);
  assert.equal(await evaluate("document.querySelectorAll('[data-glyph=tcr]').length"), 0);
  await button('Info');
  if (await evaluate("document.querySelector('.dock').hidden")) await button('Add domains');
  await request('Page.bringToFront');
  await request('Emulation.setFocusEmulationEnabled', { enabled: true });
  await leavePointer();
  await until(() => evaluate(`(() => {
    const last = document.querySelector('.dock-head button:enabled:last-child');
    if (!last?.getClientRects().length) return false;
    last.focus({ preventScroll: true });
    return document.activeElement === last;
  })()`), 'dock controls can receive keyboard focus');
  await request('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await request('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await until(() => evaluate("document.querySelector('[role=tooltip]:popover-open')?.textContent === 'Add Heavy-chain variable'"), 'keyboard tooltip');

  await evaluate(`(() => {
    const tab = document.querySelector('[role=tab][aria-selected=true]');
    tab.focus();
    tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  })()`);
  assert.equal(await evaluate("document.activeElement.textContent"), 'Library');
  await until(() => evaluate("document.querySelectorAll('.library-card').length === 24"), '24 Library thumbnails');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.library-group-head h3')].map(node => node.textContent)"),
    ['Core Formats', '1+1 Formats', '2+1 Formats', '1+1+1 Formats', '2+2 Formats', 'Building Blocks']);
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.library-group-count')].map(node => Number(node.textContent))"), [2, 9, 3, 1, 4, 5]);
  assert.equal(await evaluate("new Set([...document.querySelectorAll('.library-card')].map(card => card.getAttribute('aria-label'))).size"), 24);
  assert.equal(await evaluate("document.querySelector('.library-group-hint').textContent"), 'Click to add to diagram');
  assert.equal(await evaluate("document.querySelectorAll('.library-add-mark').length"), 5);
  assert.equal(await evaluate("document.querySelector('.chain-outline')"), null);
  const search = '[aria-label="Search library"]';
  for (const term of ['LH','VL-VH','VL–VH']) {
    await insert(search, term);
    assert.equal(await evaluate("document.querySelectorAll('.library-card').length"), 5);
  }
  await insert(search, '常用元件 fab');
  assert.equal(await evaluate("document.querySelectorAll('.library-card').length"), 2);
  await insert(search, 'VHH-Fc IgG4');
  assert.equal(await evaluate("document.querySelector('.library-card')?.dataset.libraryId"), 'vhh-fc-igg4');
  await insert(search, 'F(ab′)₂');
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.library-card')].map(card => card.dataset.libraryId)"), ['fab2-igg1']);
  await insert(search, 'no such format');
  assert.match(await evaluate("document.querySelector('.library-panel [role=status]')?.textContent"), /No formats match/);
  await click('.library-panel [role=status] button');
  assert.equal(await evaluate("document.querySelector('.library-search input').value"), '');
  const crossCard = '[data-library-id="igg1-kih-crossmab-2-1"]';
  const thumb = await evaluate(`fetch(document.querySelector('${crossCard} img').src).then(r=>r.text())`);
  assert.equal(new Set([...thumb.matchAll(/data-node="c(\d+)d/g)].map(match => match[1])).size, 5);
  assert.equal([...thumb.matchAll(/data-bond-count="(\d+)"/g)].reduce((sum, match) => sum + Number(match[1]), 0), 6);
  const beforeLibrary = await text();
  await click(crossCard);
  const loadedCross = await snapshot();
  assert.deepEqual(loadedCross.provenance, { source: 'library', backendAnnotation: 'whole-chain' });
  assert.equal(loadedCross.annotations.arms.length, 1);
  assert.equal(loadedCross.annotations.disulfides.length, 6);
  assert.equal(loadedCross.text.split('|').length, 5);
  await click('.toast-action');
  assert.equal(await text(), beforeLibrary);

  await insert(search, 'CrossMab CH1–CL');
  const igg4Variant = '[data-library-id="igg1-kih-crossmab-ch1-cl"]';
  await evaluate(`document.querySelector('${igg4Variant}').closest('.format-card').querySelector('.variant-row button:nth-child(2)').click()`);
  const igg4Card = '[data-library-id="igg4-kih-crossmab-ch1-cl"]';
  assert.ok(await evaluate(`Boolean(document.querySelector('${igg4Card}'))`));
  await click(igg4Card);
  await button('Modification');
  assert.equal(await subclassLocked(), true);
  assert.equal((await snapshot()).domainMetadata[4].subclass, 'IgG4');
  assert.match(await entryText('S228P'), /Initial.*Revert/);
  assert.equal(await evaluate("document.querySelectorAll('.fc-guardrail').length"), 0);
  await click(preset('IgG4-PE'));
  await assertPresetChains({ L235E: [1, 3] }, 'IgG4');
  await button('Undo');
  await button('Library');
  await insert(search, '');

  const blockCard = id => `[data-library-id="${id}"]`;
  await click(blockCard('igg1'));
  const beforeBlock = await snapshot();
  const originalFcGeometry = () => evaluate(`[...document.querySelectorAll('.diagram [data-node]')]
    .filter(node => /^c[0-3]d/.test(node.dataset.node)).map(node => {
      const { x, y, width, height } = node.querySelector('[data-glyph]').getBBox();
      return [x, y, width, height];
    })`);
  const baseGeometry = await originalFcGeometry();
  for (const [id, number, title] of [['scfv', 5, 'scFv'], ['fab-igg1', 6, 'Fab']]) {
    assert.match(await evaluate(`document.querySelector(${JSON.stringify(blockCard(id))}).getAttribute('aria-label')`), /^Add .* to diagram$/);
    await click(blockCard(id));
    const added = await snapshot();
    assert.equal(added.text.split('|').length, number);
    assert.equal(added.text.split('|').slice(0, 4).join('|'), beforeBlock.text);
    assert.match(added.text.split('|')[4], /VH\.a/);
    assert.ok(added.sequences.length > beforeBlock.sequences.length);
    assert.deepEqual(await originalFcGeometry(), baseGeometry);
    assert.match(await evaluate("document.querySelector('.toast').textContent"), new RegExp(`Added ${title}`));
    await click('.toast-action');
    assert.deepEqual(await snapshot(), beforeBlock);
  }
  await button('Chains');
  await insert(source, 'BROKEN');
  await button('Library');
  await click(blockCard('scfv'));
  assert.equal(await text(), 'BROKEN');
  assert.match(await evaluate("document.querySelector('.toast').textContent"), /Fix AbML errors before adding a building block/);
  await button('Undo');
  assert.deepEqual(await snapshot(), beforeBlock);

  assert.deepEqual(await evaluate("Array.from(document.querySelector('.variant-row').children, el => el.textContent)"), ['IgG1', 'IgG4 (S228P)']);
  await button('Chains');
  assert.equal(await paste(original), true);
  await loadReference('IgG1(REM)');
  assert.equal((await snapshot()).domainMetadata[4].subclass, 'IgG1(REM)');
  const remAbml = await text();
  await click(preset('YTE'));
  await assertPresetChains({ YTE: [1, 3] }, 'IgG1(REM)');
  await button('Undo');
  assert.equal(await text(), remAbml);
  const legacyStructure = 'VH(1)-CH1(2)[NOTE:Retain this]-CH2(3)';
  const nonIgGProject = { format: 'MultiAb session', version: 1, abml: legacyStructure,
    sequences: [{ kind: 'ASEQ', id: 2, value: 'ACDE' }], domainMetadata: { 2: { subclass: 'IgA' }, 3: { subclass: 'IgM' } } };
  await dropFile(JSON.stringify(nonIgGProject), 'non-igg.json');
  await until(async () => (await snapshot()).domainMetadata?.[2]?.subclass === 'IgA', 'load non-IgG sidecar');
  assert.equal(await text(), legacyStructure);
  assert.match(await evaluate("document.querySelector('.non-igg-banner')?.textContent"), /IgA, IgM/);
  await click('.non-igg-clear-btn');
  assert.doesNotMatch(await text(), /@MultiAb:subclass|ASEQ\(/);
  assert.match(await text(), /Retain this/);
  assert.deepEqual((await snapshot()).sequences, [{ kind: 'ASEQ', id: 2, value: 'ACDE' }]);
  assert.equal(await evaluate("Boolean(document.querySelector('.non-igg-banner'))"), false);
  await click('.toast-action');
  assert.equal(await text(), legacyStructure);
  assert.deepEqual((await snapshot()).sequences, [{ kind: 'ASEQ', id: 2, value: 'ACDE' }]);
  await button('Switch to Chinese');
  assert.match(await evaluate("document.querySelector('.non-igg-banner')?.textContent"), /检测到非 IgG 恒定区亚型（IgA、IgM）/);
  await button('构型库');
  assert.equal(await evaluate("document.querySelector('.library-group-head h3')?.textContent"), '常规构型');
  await button('切换至 English');
  await button('Chains');
  assert.equal(await paste(beforeDock), true);
  assert.equal(await subclassLocked(), true);

  await button('Export session');
  const pastedSession = await until(() => readFile(junctionPath, 'utf8'), 'session download');
  await unlink(junctionPath);
  assert.match(JSON.parse(pastedSession).editor.abml, /YTE/);
  await dropFile(pastedSession, 'pasted-abml.json');
  await until(() => evaluate("document.querySelector('.toast-message')?.textContent.includes('Loaded pasted-abml.json')"), 'reopen pasted AbML SVG');
  assert.equal(await subclassLocked(), true);
  const glycanPixels = async (uri, svgMarkup) => evaluate(`(async () => {
    const svg = new DOMParser().parseFromString(${JSON.stringify(svgMarkup)}, 'image/svg+xml').documentElement;
    const image = new Image();
    image.src = ${uri};
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const scale = canvas.width / svg.width.baseVal.value;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return [...svg.querySelectorAll('[data-glyph=glycan] circle')].map(circle => {
      const transform = circle.closest('[data-glyph=glycan]').transform.baseVal.consolidate().matrix;
      const point = new DOMPoint(circle.cx.baseVal.value, circle.cy.baseVal.value).matrixTransform(transform);
      return [...context.getImageData(Math.round((point.x - svg.viewBox.baseVal.x) * scale), Math.round((point.y - svg.viewBox.baseVal.y) * scale), 1, 1).data];
    });
  })()`);
  // docs/en/guide/editor.md — Format sketch
  assert.doesNotMatch(decodeURIComponent(await sketchSrc()), /<text|<\/defs>\s*<rect/);
  await evaluate(`(() => {
    window.sketchCopies = [];
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async ([item]) => {
      const blob = await item.getType('image/png');
      const image = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      window.sketchCopies.push([image.width, image.height, pixels[3], pixels.some((v,i) => i%4 === 3 && v === 255),
        [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))]]);
    }});
  })()`);
  await click('.sketch-image');
  await until(() => evaluate('window.sketchCopies.length === 1'), 'preview PNG');
  await click('.sketch-toggle');
  assert.equal(await evaluate("!!document.querySelector('.sketch-image')"), false);
  assert.equal(await evaluate(`document.querySelectorAll('.canvas-toolbar button[aria-label="Copy format sketch"]').length`), 0);
  await click('.sketch-toggle');
  const copies = await evaluate('window.sketchCopies');
  assert.deepEqual(copies[0].slice(0,4), await evaluate(`(() => {
    const img = document.querySelector('.sketch-image img');
    return [img.naturalWidth * 2, img.naturalHeight * 2, 0, true];
  })()`));
  await evaluate('delete navigator.clipboard.write');
  // Capture the real PNG written by the UI without replacing the system clipboard.
  await evaluate(`(() => {
    const previous = Object.getOwnPropertyDescriptor(navigator.clipboard, 'write');
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async ([item]) => {
      window.copiedDiagram = URL.createObjectURL(await item.getType('image/png'));
      if (previous) Object.defineProperty(navigator.clipboard, 'write', previous);
      else delete navigator.clipboard.write;
    }});
  })()`);
  await click(selector('Copy diagram image'));
  await until(() => evaluate('Boolean(window.copiedDiagram)'), 'copied diagram PNG');
  const pixels = await glycanPixels('window.copiedDiagram', await evaluate("document.querySelector('.diagram svg').outerHTML"));
  assert.equal(pixels.length, 6);
  assert.ok(pixels.every(([r, g, b, a]) => g > r + 35 && g > b + 25 && a === 255), JSON.stringify(pixels));

  // docs/feature-map.md#分子名称与单分子导出
  const nameInput = '.toolbar-name-input';
  const readName = () => evaluate(`document.querySelector('${nameInput}').value`);
  const typeName = async (value) => {
    await evaluate(`(() => {
      const field = document.querySelector('${nameInput}');
      field.focus();
      field.select();
    })()`);
    await request('Input.insertText', { text: value });
  };
  const nameKey = (value) => evaluate(`document.querySelector('${nameInput}').dispatchEvent(
    new KeyboardEvent('keydown', { key: ${JSON.stringify(value)}, bubbles: true, cancelable: true }))`);
  assert.equal(await readName(), '');
  await typeName('Unsaved');
  await nameKey('Escape');
  assert.equal(await readName(), '');
  assert.equal((await snapshot()).moleculeName, undefined);
  const named = 'Run 07 <A&B>';
  const namedStem = 'Run 07 -A&B-';
  await typeName(`  ${named}  `);
  await nameKey('Enter');
  await until(async () => (await snapshot()).moleculeName === named, 'Enter saves the name');
  await button('Undo');
  assert.equal(await readName(), '');
  await button('Redo');
  assert.equal(await readName(), named);
  // docs/feature-map.md#特异性靶点和导出
  const initialStructure = await text();
  await insert(source, 'VH.a(1)-X.a(2)|VHH.b(3)[ANTI:VEGF]|VL.ab(4)|VHH.c(5)');
  await key('Escape');
  const antigenField = selector('Target for .a');
  const commitAntigen = () => evaluate(`document.querySelector(${JSON.stringify(antigenField)}).dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
  await insert(antigenField, 'bad,name');
  await commitAntigen();
  assert.doesNotMatch(await text(), /bad,name/);
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(antigenField)}).getAttribute('aria-invalid')`), 'true');
  await insert(antigenField, '抗原A');
  await until(() => evaluate(`document.querySelector(${JSON.stringify(antigenField)}).value === '抗原A'
    && !document.querySelector(${JSON.stringify(antigenField)}).hasAttribute('aria-invalid')`), 'valid antigen draft');
  await commitAntigen();
  await until(async () => (await text()).match(/\[ANTI:抗原A\]/g)?.length === 2, 'antigen applied to the entire specificity group');
  assert.equal(await evaluate("document.querySelectorAll('.diagram [data-specificity-antigen]').length"), 0);
  const toolbarWidths = () => evaluate(`[...document.querySelectorAll('.canvas-toolbar-right > *')]
    .map(el => el.getBoundingClientRect().width)`);
  const beforeLabels = await toolbarWidths();
  await button('Targets');
  assert.deepEqual(await toolbarWidths(), beforeLabels);
  assert.equal(await evaluate(`(() => {
    const options = [...document.querySelectorAll('.canvas-toolbar-right .sliding-segmented button')];
    return options.length === 2 && options[0].offsetWidth === options[1].offsetWidth;
  })()`), true);
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.diagram [data-specificity-antigen]')].map(el => el.dataset.specificityAntigen)"),
    ['抗原A', '抗原A', 'VEGF', '抗原A/VEGF']);
  assert.match(await evaluate("document.querySelector('.diagram [data-node=c3d0]').textContent"), /\.c/);
  await button('Undo');
  assert.equal(await evaluate("document.querySelectorAll('.diagram [data-specificity-antigen]').length"), 0);
  await button('Undo');
  assert.doesNotMatch(await text(), /抗原A/);
  await button('Redo');
  await button('Redo');
  assert.equal((await snapshot()).specificityDisplay, 'antigen');
  await button('Export session');
  const antigenPath = join(directory, await sessionDownload(directory, until));
  const antigenSession = await until(() => readFile(antigenPath, 'utf8'), 'session with targets');
  assert.equal(JSON.parse(antigenSession).editor.specificityDisplay, 'antigen');
  await unlink(antigenPath);
  await clearCanvas();
  await dropFile(antigenSession, 'antigens.json');
  await until(async () => (await snapshot()).specificityDisplay === 'antigen', 'session restores antigen mode');
  assert.equal((await text()).match(/\[ANTI:抗原A\]/g)?.length, 2);
  await button('.a / .b');
  await insert(source, initialStructure);
  const structure = await text();
  await insert(source, `${structure}\n`);
  assert.equal(await readName(), named, 'in-place source edits preserve the name');
  const chooseLanguage = async value => {
    if (await evaluate('document.documentElement.lang') !== value) await button(value === 'zh' ? 'Switch to Chinese' : '切换至 English');
  };
  await chooseLanguage('zh');
  await reloadAndWait(`document.querySelector('${nameInput}')?.placeholder === '分子名称'`, 'reload restores Chinese language and the name');
  assert.equal(await readName(), named);
  await button('从序列导入');
  assert.equal(await evaluate("document.querySelector('.sequence-dialog').lang"), 'zh');
  await button('取消');
  await chooseLanguage('en');
  assert.equal(await evaluate(`document.querySelector('${nameInput}').placeholder`), 'Molecular name');
  await button('Export session');
  const namedPath = join(directory, await sessionDownload(directory, until));
  assert.ok(namedPath.endsWith("Run 07 -A&B--session.json"));
  const namedSession = await until(() => readFile(namedPath, 'utf8'), 'named session download');
  assert.equal(JSON.parse(namedSession).editor.moleculeName, named);
  await unlink(namedPath);
  await clearCanvas();
  assert.equal(await readName(), '');
  await button('Undo');
  assert.equal(await readName(), named);
  assert.ok(await paste('VHH.a(1)'), 'pasting a different AbML replaces the project');
  assert.equal(await readName(), '');
  await dropFile(namedSession, 'named.json');
  await until(async () => (await readName()) === named, 'session restores the name');
  await typeName('  ');
  await evaluate(`document.querySelector('${nameInput}').blur()`);
  await until(async () => (await readName()) === '', 'blur saves the empty name');
  await button('Undo');
  assert.equal(await readName(), named);
  const inkInTitle = (url) => evaluate(`(async () => {
    const image = new Image();
    image.src = ${url};
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const height = Math.min(canvas.height, 44);
    const { data } = context.getImageData(0, 0, canvas.width, height);
    return data.filter((red, index) => index % 4 === 0 && red < 100 && data[index + 1] < 100 && data[index + 2] < 100).length;
  })()`);
  await evaluate(`Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async ([item]) => {
    window.namedCopiedDiagram = URL.createObjectURL(await item.getType('image/png'));
  }})`);
  await click(selector('Copy diagram image'));
  await until(() => evaluate('Boolean(window.namedCopiedDiagram)'), 'named clipboard PNG');
  assert.ok(await inkInTitle('window.namedCopiedDiagram') > 100, 'clipboard PNG contains visible title pixels above the structure');

  await request('Page.navigate', { url: base.href });
  await until(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(source)}))`), 'editor before legacy storage check');
  const legacyText = 'VA-CA|VB-CB';
  const legacySnapshot = { text: legacyText, validText: legacyText, pins: { c0d0: { x: 100, y: 100 } } };
  await evaluate(`localStorage.setItem('multiab.editor.v1', ${JSON.stringify(JSON.stringify(legacySnapshot))})`);
  await reloadAndWait(`document.querySelector(${JSON.stringify(source)})?.value === ${JSON.stringify(legacyText)}`, 'legacy source remains editable');
  await evaluate("document.querySelector('.source-state.is-error').click()");
  assert.match(await evaluate('document.querySelector(\'[aria-label="AbML diagnostics"]\').textContent'), /Unsupported domain type: VA/);
  await until(async () => (await snapshot()).validText === '', 'keep draft without a substitute canvas');
  assert.deepEqual(await snapshot(), { text: legacyText, validText: '', pins: {} });
  assert.equal(await evaluate("document.querySelectorAll('.diagram [data-node]').length"), 0);

  const portableAbml = 'X(2)-CH3(5)[NOTE:Retain this]|VH(3:8)|VL(8:3)';
  const annotatedStructure = portableAbml;
  const annotatedAbml = `${annotatedStructure}\nASEQ(2)=GG;\nASEQ(5)=AK;\nASEQ(8)=AC;\nDSEQ(8)=GCTTGT;`;
  const sha256 = value => createHash('sha256').update(value).digest('hex');
  const euEvidence = {
    domain_id: 5, domain_type: 'CH3',
    eu: {
      scheme: 'EU', source: 'Fixture aligner', source_version: 'fixture-v1', reference: 'P01857', reference_version: 'fixture reference',
      reference_sha256: sha256('AK'), aseq_sha256: sha256('AK'), unnumbered: 1,
      residues: [{ domain_position: 2, chain_position: 4, eu: 447, observed: 'K', reference: 'K' }], substitutions: [], deletions: [],
    },
  };
  await insert(source, annotatedAbml);
  if (!await evaluate("!!document.querySelector('.chain-sequence-panel')")) await button('Sequences');
  const euResidue = '.cs-residue[data-chain="0"][data-domain="1"][data-residue="1"]';
  assert.doesNotMatch(await residueTooltip(euResidue), /EU 447/);
  const euProject = { format: 'MultiAb session', version: 1, abml: annotatedAbml, domainAnnotations: [euEvidence], domainMetadata: { 5: { subclass: 'IgG1' } } };
  await dropFile(JSON.stringify(euProject), 'eu-evidence.json');
  const verifiedEu = chainPosition => until(async () => {
    const label = await residueTooltip(euResidue);
    return label.includes('EU 447') && label.includes('IMGT') && label.includes(`Chain 1, residue ${chainPosition}`) && label.includes('backend annotation');
  }, `verified EU evidence at chain position ${chainPosition}`);
  await verifiedEu(4);
  assert.deepEqual((await snapshot()).domainAnnotations, [euEvidence]);
  await insert(source, annotatedAbml.replace('ASEQ(2)=GG;', 'ASEQ(2)=GGG;'));
  await verifiedEu(5);
  await insert(source, annotatedAbml.replace('ASEQ(5)=AK;', 'ASEQ(5)=AA;'));
  await until(() => evaluate(`document.querySelector('[aria-label="Chain 1"] .cs-warning')?.textContent.includes('EU numbering is stale.')`), 'EU evidence stales when its ASEQ changes');
  assert.doesNotMatch(await residueTooltip(euResidue), /EU 447/);
  assert.deepEqual((await snapshot()).domainAnnotations, [euEvidence]);

  await insert(source, annotatedAbml);
  await verifiedEu(4);
  await evaluate(`Object.defineProperty(navigator.clipboard, 'writeText', {
    configurable: true, value: async text => { window.copiedAbml = text; },
  });`);
  await button('Copy AbML');
  await until(() => evaluate('window.copiedAbml'), 'portable AbML copied');
  assert.equal(await evaluate('window.copiedAbml'), portableAbml);
  assert.equal(await text(), annotatedStructure);
  assert.deepEqual((await snapshot()).domainAnnotations, [euEvidence]);
  const beforeMini = await snapshot();
  await button('Mini');
  const miniField = '[aria-label="Mini AbML source"]';
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(miniField)}).readOnly`), true);
  const miniText = 'X(1)-CH3(2)|VH(3:4)|VL(4:3)';
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(miniField)}).value`), miniText);
  await button('Copy Mini');
  assert.equal(await evaluate('window.copiedAbml'), miniText);
  assert.match(await evaluate("document.querySelector('.toast-action')?.textContent"), /Export session/);
  const miniPaste = async (value, selection) => {
    const handled = await evaluate(`(() => {
      const field = document.querySelector(${JSON.stringify(miniField)});
      field.focus();
      field.setSelectionRange(...${JSON.stringify(selection)});
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', ${JSON.stringify(value)});
      return !field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    })()`);
    assert.equal(handled, true);
    await until(() => evaluate(`document.activeElement.matches('${source}')`), 'paste returns focus to Standard');
  };
  const historyKey = async (key, modifiers = 2) => {
    for (const type of ['keyDown', 'keyUp']) await request('Input.dispatchKeyEvent', { type, key, code: 'Key' + key.toUpperCase(), modifiers, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) });
  };
  await hoverHint('.source-head [aria-pressed=true]', 'Paste to replace');
  assert.equal(await evaluate("document.querySelectorAll('.side [role=tab][data-hint]').length"), 0);
  await evaluate("document.querySelector('.topbar nav button').focus()");
  assert.equal(await evaluate("!!document.querySelector('.button-hint:popover-open')"), false);
  for (const bad of ['VH--CH1', '  \n', 'VH(1:99)\r\nASEQ(1)=AC;']) {
    await miniPaste(bad, [1, 2]);
    assert.equal(await text(), bad.replaceAll('\r\n', '\n'));
    assert.equal((await snapshot()).validText, beforeMini.validText);
    assert.ok(await evaluate("document.querySelector('.diagnostics').getBoundingClientRect().bottom <= document.querySelector('.source-editor').getBoundingClientRect().top"));
    assert.equal(await evaluate("!!document.querySelector('.diagnostics:not([hidden]) [data-severity=error]')"), true);
    await historyKey('z');
    assert.deepEqual(await snapshot(), beforeMini);
    await button('Mini');
  }
  await miniPaste('VH(1:2)|VL(2)', [0, 0]);
  assert.equal(await text(), 'VH(1:2)|VL(2)');
  await button('Mini');
  await evaluate(`document.querySelector('${miniField}').focus()`);
  await historyKey('z', 4);
  assert.deepEqual(await snapshot(), beforeMini);
  await historyKey('y');
  assert.equal((await snapshot()).text, 'VH(1:2)|VL(2)');
  await historyKey('z');
  assert.deepEqual(await snapshot(), beforeMini);
  await miniPaste('VHH(9)\nASEQ(9)=AC;', [0, 999]);
  assert.equal(await text(), 'VHH(9)');
  assert.deepEqual((await snapshot()).sequences, [{ kind: 'ASEQ', id: 9, value: 'AC' }]);
  await historyKey('z');
  assert.deepEqual(await snapshot(), beforeMini);
  await button('Mini');
  await button('Standard');
  assert.deepEqual(await snapshot(), beforeMini);
  const bondFixture = 'VH.a(12:18)-CH1(14:20){1}|VL.a(18:12)-CL(20:14){1}';
  assert.equal(await paste(bondFixture), true);
  await button('Info');
  await until(() => evaluate("document.querySelector('.bond-precision')?.textContent.includes('Cysteine positions are unverified')"), 'domain-only bond evidence');
  assert.match((await renderedBondLines()).join(''), /stroke="#be7a10"/);
  assert.doesNotMatch((await renderedBondLines()).join(''), /stroke-dasharray/);
  assert.equal(await subclassLocked(), true);

  assert.equal(await paste(bondFixture.replaceAll('{1}', '')), true);
  await button('Info');
  await until(() => evaluate("document.querySelector('.bond-precision')?.textContent.includes('No interdomain disulfide bonds declared')"), 'no bond declaration');
  await button('Undo');
  await button('Undo');
  assert.deepEqual(await snapshot(), beforeMini);

  await button('Modification');
  for (const [reference, subclass, aseq, observed] of [
    ['P01857', 'IgG1', 'EPKSCDKTHTCPPCPA', 'P'],
    ['P01861', 'IgG4', 'ESKYGPPCPPCPA', 'P'],
  ]) {
    const isoAbml = `H(1)-CH2(2)\nASEQ(1)=${aseq};`;
    const position = subclass === 'IgG4' ? 10 : 13;
    const site = { domain_position: position, eu: 228, observed, reference: subclass === 'IgG4' ? 'S' : observed };
    const substitutions = subclass === 'IgG4' ? [{ ...site, name: 'S228P' }] : [];
    const domain = { domain_id: 1, domain_type: 'H', eu: { scheme: 'EU', reference, reference_sha256: sha256(aseq),
      aseq_sha256: sha256(aseq), unnumbered: aseq.length - 1, residues: [site], substitutions, deletions: [],
      presets: substitutions.map(change => change.name) } };
    const project = { format: 'MultiAb session', version: 1, abml: isoAbml, domainAnnotations: [domain], provenance: { source: 'sequences', backendAnnotation: 'whole-chain' } };
    await dropFile(JSON.stringify(project), `${subclass}.json`);
  await until(() => evaluate(`document.querySelector('.summary')?.textContent.includes('${subclass}')`), 'inferred subclass');
    assert.equal(await subclassLocked(), true);
    for (const name of ['S228P', 'FALA', 'L235E', 'LALA', 'LALAPG']) {
      const visible = ['S228P', 'FALA', 'L235E'].includes(name) === (subclass === 'IgG4');
      assert.equal(await evaluate(`Boolean(document.querySelector('${preset(name)}'))`), visible, name);
      if (visible) assert.doesNotMatch(await entryText(name), /only/);
    }
    if (subclass === 'IgG4') {
      assert.match(await entryText('S228P'), /Initial.*Revert/);
      await button('1H');
      assert.match(await evaluate(`document.querySelector('.applied-mutations [data-mutation="S228P"]').textContent`), /Initial.*Revert/);
      await click('.applied-mutations [data-mutation="S228P"] > .row button');

      assert.doesNotMatch(await text(), /ASEQ\(/);
      assert.deepEqual((await snapshot()).sequences, [{ kind: 'ASEQ', id: 1, value: 'ESKYGPPCPSCPA' }]);
      await button('Undo');
      assert.equal(await text(), 'H(1)-CH2(2)');
      assert.deepEqual((await snapshot()).sequences, [{ kind: 'ASEQ', id: 1, value: aseq }]);
      await button('Redo');
      assert.deepEqual((await snapshot()).sequences, [{ kind: 'ASEQ', id: 1, value: 'ESKYGPPCPSCPA' }]);
    }
  }
  assert.doesNotMatch(await evaluate(`document.querySelector(${JSON.stringify(disulfideGroup)}).textContent`), /KiH disulfide/);

  const mixedProject = { format: 'MultiAb session', version: 1,
    abml: 'H(1)-CH2(2)-CH3(3:6)|H(4)-CH2(5)-CH3(6:3)',
    domainMetadata: Object.fromEntries([1,2,3,4,5,6].map(id => [id, { subclass: id < 4 ? 'IgG1' : 'IgG4' }])) };
  await dropFile(JSON.stringify(mixedProject), 'mixed-subclass.json');
  await button('Modification');
  assert.equal(await disabled('LALA'), true);
  assert.match(await entryText('LALA'), /IgG1 \/ IgG1\(REM\) only/);
  assert.equal(await disabled('YTE'), false);
  await button('2CH2');
  assert.equal(await evaluate(`document.querySelector('${preset('LALA')}').textContent`), 'Apply');
  await click(preset('LALA'));
  assert.equal((await snapshot()).domainMetadata[5].fcEdits, undefined);
  await button('5CH2');
  assert.equal(await evaluate(`document.querySelector('${preset('IgG4-PE')}').textContent`), 'Apply combination');
  await button('3CH3');
  const kih = `document.querySelector('${preset('KiH')}')`;
  assert.equal(await evaluate(`${kih}.textContent`), 'Apply pair');
  const preview = await entryText('KiH');
  await evaluate(`${kih}.closest('.preset').querySelector('.preset-info button').click()`);
  assert.notEqual(await entryText('KiH'), preview);
  await click('.fc-detail-dialog header button');
  const loadFcScope = async (abml, name) => {
    const domainMetadata = Object.fromEntries([...abml.matchAll(/\((\d+)/g)].map(([, id]) => [id, {subclass: 'IgG1'}]));
    await dropFile(JSON.stringify({ format: 'MultiAb session', version: 1, abml, domainMetadata }), name);
    await until(async () => (await text()) === abml, name);
    await button('Modification');
  };
  await loadFcScope('CH3(1:3)-CH3(2)|CH3(3:1)', 'repeat.json');
  await button('2CH3');
  for (const name of ['KiH', 'RF']) assert.equal(await disabled(name), true);
  await button('1CH3');
  assert.equal(await disabled('RF'), false);
  const twoPairs = 'H(1)-CH2(2)-CH3(3:6)|H(4)-CH2(5)-CH3(6:3)|H(7)-CH2(8)-CH3(9:12)|H(10)-CH2(11)-CH3(12:9)';
  await loadFcScope(twoPairs, 'pairs.json');
  const rf = `document.querySelector('${preset('RF')}')`;
  assert.equal(await evaluate(`${rf}.textContent`), 'Apply all pairs');
  await evaluate(`${rf}.closest('li').querySelectorAll('.row button[aria-label^="Flip preview chains"]')[1].click()`);
  await click(preset('RF'));
  await assertPresetChains({ RF: [1, 4] });
  assert.equal(await evaluate(`${rf}.textContent`), 'Remove all pairs');
  await button('3CH3');
  assert.equal(await evaluate(`${rf}.textContent`), 'Remove pair');
  await click(preset('RF'));
  await assertPresetChains({ RF: [4] });
  await button('Undo');
  await assertPresetChains({ RF: [1, 4] });
  await key('Escape');
  assert.equal(await selection(), null);
  assert.equal(await evaluate(`${rf}.textContent`), 'Remove all pairs');
  await click(preset('RF'));
  await assertPresetChains({ RF: [] });
  await button('2CH2');
  const beforeScope = await snapshot();
  await evaluate("document.querySelector('[data-fc-action=YTE]').focus()");
  assert.equal(await evaluate("!!document.querySelector('.mutation-scope')"), false);
  await click(preset('YTE'));
  assert.equal(await evaluate("document.querySelectorAll('.mutation-scope button').length"), 2);
  const menuKey = key => evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);
  await menuKey('ArrowDown');
  assert.match(await evaluate("document.querySelector('.mutation-preview').textContent"), /M252 → Y252.*M252 → Y252/s);
  await menuKey('Escape');
  assert.equal(await evaluate("document.activeElement.dataset.fcAction"), 'YTE');
  assert.deepEqual(await snapshot(), beforeScope);
  assert.equal(await evaluate("!!document.querySelector('.mutation-scope')"), false);
  await key('Escape');
  const scfv = 'VH(1:2)-L[LENGTH:3]-VL(2:1)';
  await insert(source, scfv);
  const fr = '.fc-mutation-group[data-category=disulfide] [data-mutation=dsfv] button.toggle';
  const frBonds = () => evaluate(`document.querySelectorAll('.diagram [data-disulfide="declared"] [data-bond-line]:not([stroke-dasharray])').length`);
  const frResidues = () => evaluate(`Array.from(document.querySelectorAll('.cs-residue-change[data-category="disulfide"]'), site => site.textContent).join('')`);
  const frGroup = '.fc-mutation-group[data-category=disulfide]';
  if (!await evaluate(`document.querySelector(${JSON.stringify(frGroup)}).open`)) await click(`${frGroup} > summary`);
  await click(fr);
  const engineered = await text();
  assert.match(engineered, /NOTE:DSFV-H44C/);
  assert.match(engineered, /NOTE:DSFV-L100C/);
  assert.equal(await frResidues(), 'CC');
  assert.equal(await frBonds(), 1);
  await button('1VH');
  assert.match(await evaluate("document.querySelector('.applied-mutations [data-mutation=dsfv] .fc-details-button').dataset.hint"), /H44C.*Kabat/s);
  assert.equal(await evaluate("[...document.querySelectorAll('.applied-mutations [data-mutation=dsfv] .preset-head button')].every(button => button.classList.contains('fc-details-button'))"), true,
    'dsFv endpoints are static labels');
  await button('Undo');
  assert.equal(await text(), scfv);
  assert.equal(await frBonds(), 0);
  assert.equal(await frResidues(), '');
  await button('Redo');
  assert.equal(await text(), engineered);
  assert.equal(await frBonds(), 1);
  await button('1VH');
  await click('.applied-mutations [data-mutation=dsfv] > .row button');
  await click('.mutation-scope button');
  await mutationWarning(/dsFv cysteine.*unpaired cysteine/, 'Cancel');
  assert.equal(await text(), engineered);
  await click('.applied-mutations [data-mutation=dsfv] > .row button');
  await click('.mutation-scope button');
  await mutationWarning(/dsFv cysteine.*unpaired cysteine/);
  assert.equal(await frResidues(), 'C');
  assert.equal(await frBonds(), 0);
  await button('Undo');
  assert.equal(await frBonds(), 1);
  await click(fr);
  await click('.mutation-scope button:last-of-type');
  assert.equal(await frBonds(), 0);
  assert.equal(await frResidues(), '');
  console.log('Sequence engineering acceptance passed: subclass filtering, imported S228P reversal, and atomic DSFV sequence/bond Undo/Redo.');

  // Portable evidence makes this an offline test of the same editor path used by imported projects.
  const numberedAbml = 'VH(1:2)-H(3)-CH2(4)-CH3(5)|VL(2:1)\nASEQ(1)=GAV;\nASEQ(2)=AS;\nASEQ(4)=LLMSTP;\nASEQ(5)=GK;';
  const variableEvidence = (domain_id, domain_type, sequence, coordinates) => ({
    domain_id, domain_type,
    variable_numbering: Object.entries(coordinates).map(([scheme, positions]) => ({
      scheme, source: 'ANARCI', source_version: 'browser fixture', aseq_sha256: sha256(sequence), unnumbered: 0,
      residues: positions.map((position, index) => ({ domain_position: index + 1, position, insertion: '', observed: sequence[index] })),
    })),
  });
  const constantEvidence = (domain_id, domain_type, sequence, positions) => ({
    domain_id, domain_type,
    eu: {
      scheme: 'EU', reference: 'P01857', reference_sha256: sha256(sequence), aseq_sha256: sha256(sequence), unnumbered: 0,
      residues: positions.map((eu, index) => ({ domain_position: index + 1, eu, observed: sequence[index], reference: sequence[index] })),
      substitutions: [], deletions: [],
    },
  });
  const ch3Evidence = constantEvidence(5, 'CH3', 'GK', [446, 447]);
  ch3Evidence.eu.dependencies = [{ domain_id: 4, aseq_sha256: sha256('LLMSTP') }];
  const numberedProject = { format: 'MultiAb session', version: 1, abml: numberedAbml, domainAnnotations: [
    variableEvidence(1, 'VH', 'GAV', { Kabat: [31, 44, 65], IMGT: [27, 49, 66] }),
    variableEvidence(2, 'VL', 'AS', { Kabat: [24, 100], IMGT: [27, 119] }),
    constantEvidence(4, 'CH2', 'LLMSTP', [234, 235, 252, 254, 256, 329]),
    ch3Evidence,
  ] };
  const importedPair = { ...numberedProject, abml: 'VH(1:2)|VL(2:1)\nASEQ(1)=GCV;\nASEQ(2)=AC;', domainAnnotations: [
    variableEvidence(1, 'VH', 'GCV', { Kabat: [31, 44, 65], IMGT: [27, 49, 66] }),
    variableEvidence(2, 'VL', 'AC', { Kabat: [24, 100], IMGT: [27, 119] }),
  ] };
  await dropFile(JSON.stringify(importedPair), 'initial-pair.json');
  await until(async () => (await text()) === 'VH(1:2)|VL(2:1)', 'imported pair');
  await button('Modification');
  const revertPair = '.applied-mutations [data-mutation=dsfv] > .row button';
  const pairBefore = await snapshot();
  await evaluate(`document.querySelector('${revertPair}').focus()`);
  assert.equal(await evaluate("!!document.querySelector('.mutation-scope')"), false);
  await click(revertPair);
  assert.equal(await evaluate("document.activeElement === document.querySelector('.mutation-scope select')"), true);
  await evaluate("document.querySelector('.mutation-scope').dispatchEvent(new MouseEvent('mouseout', { bubbles:true, relatedTarget:document.body }))");
  await evaluate("new Promise(resolve => setTimeout(resolve, 300))");
  assert.equal(await evaluate("document.querySelectorAll('.mutation-scope select').length"), 2);
  const pairPreview = () => evaluate("document.querySelector('.mutation-preview').textContent");
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.mutation-scope select'), s => s.value)"), ['G', 'Q']);
  await evaluate("document.querySelector('.mutation-scope button:last-of-type').focus()");
  assert.match(await pairPreview(), /VH: C44 → G44.*VL: C100 → Q100/s);
  await evaluate(`document.querySelectorAll('.mutation-scope select').forEach((select, i) => {
    select.value = i ? 'P' : 'A';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })`);
  assert.match(await pairPreview(), /VH: C44 → A44.*VL: C100 → P100/s);
  assert.deepEqual(await snapshot(), pairBefore);
  await click('.mutation-scope button:last-of-type');
  assert.deepEqual((await snapshot()).sequences.map(s => s.value), ['GAV', 'AP']);
  await button('Undo');
  assert.deepEqual(await snapshot(), pairBefore);
  await dropFile(JSON.stringify(numberedProject), 'numbered-mutations.json');
  await until(async () => (await text()) === 'VH(1:2)-H(3)-CH2(4)-CH3(5)|VL(2:1)', 'numbered mutation project imported');
  const residue = (chain, domain, index) => `.cs-residue[data-chain="${chain}"][data-domain="${domain}"][data-residue="${index}"]`;
  const cdrSite = residue(0, 0, 0);
  const heavyFrSite = residue(0, 0, 1);
  const lightFrSite = residue(1, 0, 1);
  const yteSite = residue(0, 2, 2);
  const lalaSite = residue(0, 2, 0);
  const ch3Anchor = residue(0, 3, 0);
  const terminalLys = residue(0, 3, 1);
  const verifyResidue = (site, label, ...expected) => until(async () => {
    const content = await residueTooltip(site);
    return content.includes('Numbering: backend annotation') && expected.every(pattern => pattern.test(content));
  }, label);
  const sequenceWarnings = () => evaluate("[...document.querySelectorAll('.chain-sequence-panel .cs-warning')].map(warning => warning.textContent).join(' ')");
  const assertFresh = async () => assert.doesNotMatch(await sequenceWarnings(), /numbering is stale/i);
  const assertVariableNumbering = async (engineered) => {
    await verifyResidue(cdrSite, 'CDR1 keeps both numbering schemes', /CDR1/, /Kabat 31/, /IMGT 27/);
    await verifyResidue(heavyFrSite, 'VH FR2 numbering and residue', /FR2/, /Kabat 44/, /IMGT 49/, engineered ? /^C VH.*A → C/ : /^A VH/);
    await verifyResidue(lightFrSite, 'VL FR4 numbering and residue', /FR4/, /Kabat 100/, /IMGT 119/, engineered ? /^C VL.*S → C/ : /^S VL/);
    assert.equal(await frResidues(), engineered ? 'CC' : '');
    assert.equal(await frBonds(), Number(engineered));
    await assertFresh();
  };
  const assertRegionStyles = async () => {
    const background = site => evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(site)})).backgroundColor`);
    for (const site of [heavyFrSite, lightFrSite]) assert.equal(await background(site), 'rgba(0, 0, 0, 0)');
    // Chromium can serialize color-mix in a different format from a plain CSS color.
    const channels = await evaluate(`(() => {
      const pixel = document.createElement('canvas').getContext('2d');
      pixel.fillStyle = getComputedStyle(document.querySelector(${JSON.stringify(cdrSite)})).backgroundColor;
      pixel.fillRect(0, 0, 1, 1);
      return [...pixel.getImageData(0, 0, 1, 1).data];
    })()`);
    const [red, green, blue, alpha] = channels;
    assert.ok(red > green && green > blue && alpha > 0 && alpha < 255, `CDR background is translucent amber: ${channels}`);
    assert.equal(await evaluate("document.querySelector('.chain-sequence-panel').textContent.includes('Sequence evidence')"), false);
    assert.match(legend, /CDR \(amber\)/);
    assert.doesNotMatch(legend, /FR \(neutral\)/);
  };
  await assertVariableNumbering(false);
  await verifyResidue(terminalLys, 'baseline CH3 numbering', /^K CH3/, /EU 447/);
  await click(fr);
  await assertVariableNumbering(true);
  await click(fr);
  await click('.mutation-scope button:last-of-type');
  await assertVariableNumbering(false);
  await button('Undo');
  await assertVariableNumbering(true);
  await button('Redo');
  await assertVariableNumbering(false);

  const assertCh2 = async (withYte, withLalapg) => {
    await verifyResidue(yteSite, 'CH2 keeps EU 252', /EU 252/, withYte ? /^Y CH2.*M252Y/ : /^M CH2/);
    await verifyResidue(lalaSite, 'CH2 keeps EU 234', /EU 234/, withLalapg ? /^A CH2.*L234A/ : /^L CH2/);
    await assertFresh();
  };
  await click(preset('YTE'));
  await assertCh2(true, false);
  await verifyResidue(terminalLys, 'CH3 numbering survives its CH2 dependency change', /EU 447/);
  await click(preset('LALAPG'));
  await assertCh2(true, true);
  await click(preset('YTE'));
  await assertCh2(false, true);
  await button('Undo');
  await assertCh2(true, true);
  const beforeDeletion = await snapshot();
  await click(preset('K447del'));
  const afterDeletion = await snapshot();
  const seqMap = async () => new Map(((await snapshot()).sequences ?? []).map(({ id, value }) => [id, value]));
  const assertDeletion = async () => {
    assert.doesNotMatch(await text(), /ASEQ\(/);
    assert.equal((await seqMap()).get(5), 'G');
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(terminalLys)}) === null`), true);
    await verifyResidue(ch3Anchor, 'terminal deletion is described at its numbered anchor', /EU 446/, /K447del/, /deletion/);
    await assertCh2(true, true);
  };
  await assertDeletion();
  await button('Undo');
  assert.deepEqual(await snapshot(), beforeDeletion);
  await verifyResidue(terminalLys, 'Undo restores the numbered terminal lysine', /^K CH3/, /EU 447/);
  await button('Redo');
  assert.deepEqual(await snapshot(), afterDeletion);
  await assertDeletion();
  await click(preset('K447del'));
  assert.equal((await seqMap()).get(5), 'GK');
  await verifyResidue(terminalLys, 'removing K447del restores EU 447', /^K CH3/, /EU 447/);
  await assertCh2(true, true);
  await button('Undo');
  await assertDeletion();
  await click(fr);
  await assertVariableNumbering(true);

  const assertInline = async (name, ...annotations) => {
    const row = await evaluate(`(() => {
      const entry = document.querySelector(${JSON.stringify(preset(name))}).closest('.preset');
      const label = entry.querySelector('b');
      const siblings = [...label.parentElement.children].filter(node => ${JSON.stringify(annotations)}.includes(node.textContent.trim()));
      const bounds = label.getBoundingClientRect();
      const head = label.parentElement.getBoundingClientRect();
      return siblings.map(node => {
        const rect = node.getBoundingClientRect();
        const inline = rect.left >= bounds.right - 1 && rect.top < bounds.bottom && rect.bottom > bounds.top;
        const wrappedBadge = node.classList.contains('fc-badge') && rect.top >= bounds.bottom && rect.left >= head.left - 1
          && rect.right <= head.right + 1 && rect.bottom <= head.bottom + 1;
        return [node.textContent.trim(), inline || wrappedBadge];
      });
    })()`);
    assert.deepEqual(row, annotations.map(annotation => [annotation, true]), `${name} inline annotations`);
  };
  await assertInline('LALAPG', 'CH2');
  await assertInline('C220S', 'H');
  await assertInline('K447del', 'CH3');
  const assertMutationColors = async (appliedCategories) => {
    const { legend, groups, names, appliedNames } = await evaluate(`(() => {
      const legend = ${JSON.stringify(residueLegendColors)};
      const categoryGroups = [...document.querySelectorAll(${JSON.stringify(`${mutationGroups}[data-category]`)})];
      const groups = categoryGroups.map(group => {
        const summary = group.querySelector('summary');
        return [summary.textContent.trim(), getComputedStyle(summary).color];
      });
      const names = categoryGroups.flatMap(group => [...group.querySelectorAll('.preset-list .preset b')].map(name =>
        [group.querySelector('summary').textContent.trim(), name.textContent.trim(), getComputedStyle(name).color]));
      const appliedNames = Object.fromEntries([...document.querySelectorAll('.applied-mutations [data-mutation]')]
        .map(item => [item.dataset.mutation, getComputedStyle(item.querySelector('b')).color]));
      return { legend, groups, names, appliedNames };
    })()`);
    if (appliedCategories.dsfv) assert.deepEqual(groups.map(([name]) => name), ['Disulfide']);
    else assert.deepEqual(groups.map(([name]) => name), ['Disulfide', 'FcRn', 'Effector function']);
    assert.equal(Object.keys(legend).length, 5);
    for (const [category, color] of groups) assert.equal(color, legend[category], `${category} heading color`);
    for (const [category, name, color] of names) assert.equal(color, legend[category], `${name} color`);
    for (const [name, category] of Object.entries(appliedCategories)) assert.equal(appliedNames[name], legend[category], `applied ${name} color`);
    return legend;
  };
  await assertRegionStyles();
  await button('1VH');
  await assertMutationColors({ dsfv: 'Disulfide' });
  await button('4CH2');
  await assertMutationColors({ YTE: 'FcRn', LALAPG: 'Effector function' });

  const numberedState = await snapshot();
  await button('Export session');
  const numberedSession = await until(() => readFile(junctionPath, 'utf8'), 'numbered session download');
  await unlink(junctionPath);
  await clearCanvas();
  await dropFile(numberedSession, 'numbered-edits.json');
  await until(async () => (await text()) === numberedState.text, 'edited numbered session reopened');
  assert.deepEqual((await snapshot()).domainAnnotations, numberedState.domainAnnotations);
  await assertVariableNumbering(true);
  await assertDeletion();

  const manualAbml = `${numberedState.text}\n${numberedState.sequences.map(({ id, value }) =>
    `ASEQ(${id})=${id === 1 ? 'GQV' : id === 4 ? 'AAQTEG' : value};`).join('\n')}`;
  assert.match(manualAbml, /ASEQ\(1\)=GQV;/);
  assert.match(manualAbml, /ASEQ\(4\)=AAQTEG;/);
  await evaluate(`document.querySelector(${JSON.stringify(source)}).select()`);
  await request('Input.insertText', { text: manualAbml });
  await until(async () => (await snapshot()).sequences?.some(record => record.id === 1 && record.value === 'GQV'), 'hand-edited ASEQ');
  assert.equal(await text(), numberedState.text);
  for (const scheme of ['EU', 'IMGT', 'Kabat']) {
    await until(async () => (await sequenceWarnings()).includes(`${scheme} numbering is stale`), `${scheme} evidence stales after manual edit`);
  }
  assert.doesNotMatch(await residueTooltip(heavyFrSite), /Kabat 44|IMGT 49/);
  assert.doesNotMatch(await residueTooltip(yteSite), /EU 252/);
  assert.deepEqual((await snapshot()).domainAnnotations, numberedState.domainAnnotations);
  await button('Undo');
  await assertVariableNumbering(true);
  await assertDeletion();
  console.log('Numbering polish passed. Controlled FR and Fc edits, dependencies, history, SVG reopen, manual staleness, and mutation and sequence presentation.');
  const synchronizedSource = 'VH(1)|VH(2)|VL(3)\nASEQ(1)=GAV;\nASEQ(2)=GAV;\nASEQ(3)=AS;';
  await clearCanvas();
  await insert(source, synchronizedSource, true);
  await button('Unique');
  const firstUnique = '.cs-unique-chain:first-of-type';
  const uniqueCount = () => evaluate(`document.querySelectorAll('.cs-unique-chain').length`);
  assert.equal(await uniqueCount(), 2);
  await evaluate(`document.querySelector('.cs-unique-chain header').scrollIntoView({ block: 'center' })`);
  await leavePointer();
  await layoutHover(`document.querySelector('.cs-unique-chain header')`);
  const highlighted = () => evaluate(`[...document.querySelectorAll('.diagram [data-node][data-chain-highlight]')].map(node => node.dataset.chain)`);
  await until(async () => (await highlighted()).join(',') === '0,1', 'Unique hover highlights both physical chains');
  assert.equal(await evaluate(`document.querySelectorAll('.chain-list li[data-highlighted]').length`), 2);
  await leavePointer();
  await until(async () => !(await highlighted()).length, 'leaving Unique clears the canvas highlight');

  const panelControl = async (scope, label) => {
    const action = `([...document.querySelectorAll(${JSON.stringify(`${scope} button`)} )].find(el => el.textContent.trim() === ${JSON.stringify(label)} && !el.disabled))`;
    await until(() => evaluate(`Boolean(${action})`), `${label} within ${scope}`);
    await evaluate(`${action}.click()`);
  };
  await evaluate(`(() => {
    const originalFetch = window.fetch;
    window.sequenceEditCalls = [];
    window.fetch = (url, options) => {
      if (!String(url).endsWith('/v1/annotate')) return originalFetch(url, options);
      const input = JSON.parse(options.body);
      if (input.format !== 'domain') return originalFetch(url, options);
      window.sequenceEditCalls.push(input);
      const evidence = ${JSON.stringify(variableEvidence(1, 'VH', 'GQV', { Kabat: [31, 44, 65], IMGT: [27, 49, 66] }))};
      return Promise.resolve(new Response(JSON.stringify({ domain_annotation: evidence }), { headers: { 'Content-Type': 'application/json' } }));
    };
  })()`);
  const modifiedDomain = () => evaluate(`document.querySelector("${firstUnique} .cs-domain-select")?.getAttribute('data-modified')`);
  assert.equal(await modifiedDomain(), null);
  await panelControl(firstUnique, 'Edit');
  const editorField = '.cs-inline-edit textarea';
  await insert(editorField, 'g qv');
  await panelControl(firstUnique, 'Confirm');
  await mutationWarning(/overwrites the same domain on chains 1, 2/, 'Save sequence');
  await until(async () => (await snapshot()).domainAnnotations?.length === 2, 'automatic numbering fills both edited domains');
  assert.equal(await evaluate('window.sequenceEditCalls.length'), 1);
  assert.deepEqual((await snapshot()).domainAnnotations.map(entry => entry.domain_id), [1, 2]);
  assert.doesNotMatch(await text(), /ASEQ\(/);
  assert.equal((await seqMap()).get(1), 'GQV');
  assert.equal((await seqMap()).get(2), 'GQV');
  assert.equal(await modifiedDomain(), 'true');
  await button('Undo');
  assert.equal(await text(), 'VH(1)|VH(2)|VL(3)');
  assert.equal((await seqMap()).get(1), 'GAV');
  assert.equal(await modifiedDomain(), null);
  assert.equal((await snapshot()).domainAnnotations, undefined);
  await button('Redo');
  assert.deepEqual((await snapshot()).domainAnnotations.map(entry => entry.domain_id), [1, 2]);

  assert.equal(await evaluate("Array.from(document.querySelectorAll('.chain-sequence-panel button')).some(button => ['Delete', '+ Add domain'].includes(button.textContent.trim()))"), false);
  await insert(source, 'VH(1)-L(4)[LENGTH:15]|VH(2)-L(5)[LENGTH:15]|VL(3)\nASEQ(1)=GQV;ASEQ(2)=GQV;', true);
  await panelControl(`${firstUnique} .cs-domain:nth-last-child(1)`, 'Edit');
  await panelControl(firstUnique, '×4');
  await panelControl(firstUnique, 'Confirm');
  await mutationWarning(/overwrites the same domain on chains 1, 2/, 'Save sequence');
  assert.equal((await seqMap()).get(4), 'GGGGSGGGGSGGGGSGGGGS');
  assert.equal((await seqMap()).get(5), 'GGGGSGGGGSGGGGSGGGGS');
  await button('All chains');
  const firstChain = '.cs-chain[aria-label="Chain 1"]';
  await panelControl(`${firstChain} .cs-domain:nth-last-child(1)`, 'Edit');
  await panelControl(firstChain, 'Custom');
  await insert(editorField, 'EAAAK');
  await panelControl(firstChain, 'Confirm');
  assert.equal((await seqMap()).get(4), 'EAAAK');
  assert.equal((await seqMap()).get(5), 'GGGGSGGGGSGGGGSGGGGS');
  await button('Unique');
  assert.equal(await uniqueCount(), 3);
  await insert(source, 'X(1)-X(2)|X(3)-X(4)\nASEQ(1)=AC;\nASEQ(2)=DE;\nASEQ(3)=A;\nASEQ(4)=CDE;', true);
  assert.equal(await uniqueCount(), 1);
  assert.match(await evaluate(`document.querySelector('.cs-unique-chain').textContent`), /different domain boundaries/i);
  assert.equal(await evaluate(`Array.from(document.querySelectorAll('.cs-unique-chain button')).filter(button => button.textContent.trim() === 'Edit').every(button => button.disabled)`), true);
  console.log('Sequence editing passed. Unique hover, linked edits with deduplicated numbering and one-step Undo, linker editing, physical-chain regrouping, and mismatched-boundary protection.');
  // Exercise the real import/annotate controls with local synthetic service responses.
  const importedFc = 'H(1)-CH2(2)-CH3(3)';
  const domainFc = 'VH(1)-H(2)-CH2(3)-CH3(4)\nASEQ(1)=AC;\nASEQ(3)=AC;';
  const importResult = { molecules: [{ id: 'Synthetic Fc', abml: importedFc, domain_metadata: { 2: { subclass: 'IgG1' } }, pending: [], specificity_note: '' }] };
  const variableResult = variableEvidence(1, 'VH', 'AC', { Kabat: [1, 2] });
  const fcResult = constantEvidence(3, 'CH2', 'AC', [252, 253]);
  await evaluate(`(() => {
    const previousFetch = window.fetch;
    window.fcResponseMode = 'valid';
    window.fetch = (url, options) => {
      if (!String(url).endsWith('/v1/annotate')) return previousFetch(url, options);
      const input = JSON.parse(options.body);
      if (input.format !== 'domain') {
        if (window.fcResponseMode === 'import-failed') return Promise.reject(new TypeError('Service unavailable'));
        return Promise.resolve(Response.json(${JSON.stringify(importResult)}));
      }
      if (window.fcResponseMode === 'failed') return Promise.resolve(new Response(null, { status: 503 }));
      if (window.fcResponseMode === 'late') return new Promise(resolve => {
        window.finishFcAnnotation = () => resolve(Response.json({ domain_annotation: ${JSON.stringify(fcResult)} }));
      });
      const evidence = input.domain_type === 'VH' ? ${JSON.stringify(variableResult)} : ${JSON.stringify(fcResult)};
      return Promise.resolve(Response.json({ domain_annotation: evidence }));
    };
  })()`);
  await button('Chains');
  assert.equal(await paste(domainFc), true);
  await button('Info');
  await button('1VH');
  await button('Numbering unavailable · Retry');
  await until(async () => (await snapshot()).domainAnnotations?.[0]?.domain_type === 'VH', 'applied variable result');
  await button('Modification');
  assert.equal(await subclassLocked(), true);
  await button('Info');
  await button('3CH2');
  await evaluate("window.fcResponseMode = 'failed'");
  await button('Numbering unavailable · Retry');
  await until(() => evaluate("document.querySelector('[role=status]')?.textContent.includes('503')"), 'failed Fc result');
  await button('Modification');
  assert.equal(await subclassLocked(), true);
  await button('Info');
  await evaluate("window.fcResponseMode = 'late'");
  await button('Numbering unavailable · Retry');
  await until(() => evaluate('Boolean(window.finishFcAnnotation)'), 'pending Fc result');
  await insert(source, domainFc.replace('ASEQ(3)=AC', 'ASEQ(3)=AA'));
  await evaluate('window.finishFcAnnotation()');
  await button('Modification');
  assert.equal(await subclassLocked(), true);
  assert.equal((await snapshot()).domainAnnotations?.length, 1);
  await insert(source, domainFc);
  await button('Info');
  await evaluate("window.fcResponseMode = 'valid'");
  await button('Numbering unavailable · Retry');
  await until(async () => (await snapshot()).provenance?.backendAnnotation === 'fc-domain', 'applied Fc result');
  await button('Modification');
  assert.equal(await subclassLocked(), true);
  await button('Undo');
  assert.equal(await subclassLocked(), true);
  await button('Redo');
  assert.equal(await subclassLocked(), true);
  await insert(source, domainFc.replace('ASEQ(3)=AC;', ''));
  assert.equal(await subclassLocked(), true);

  for (const viaFasta of [false, true]) {
    assert.equal(await paste(importedFc), true);
    await button('From sequences');
    await until(() => evaluate("Boolean(document.querySelector('dialog[open] input[type=file]'))"), 'sequence dialog opened');
    assert.equal(await evaluate("document.querySelector('.sequence-service-settings').open"), false);
    assert.ok(await evaluate("document.querySelector('.sequence-chains textarea').getBoundingClientRect().height >= 96"));
    if (viaFasta) await evaluate(`(() => {
      const field = document.querySelector('dialog input[type=file]');
      const files = new DataTransfer();
      files.items.add(new File(['>Synthetic\\nAC'], 'synthetic.fasta'));
      field.files = files.files;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    else await insert('[aria-label="Chain 1 sequence"]', 'AC');
    await until(() => evaluate(`document.querySelector('dialog [aria-label="Chain 1 sequence"]')?.value === 'AC'`), 'sequence entered');
    if (!viaFasta) {
      await evaluate("window.fcResponseMode = 'import-failed'");
      await button('Annotate sequences');
      await until(() => evaluate("document.querySelector('dialog [role=alert]')?.textContent.includes('Could not reach the sequence service')"), 'sequence service error');
      assert.equal(await evaluate("document.querySelector('.sequence-service-settings').open"), true);
      await evaluate("window.fcResponseMode = 'valid'");
    }
    await button('Annotate sequences');
    await until(() => evaluate("Boolean(document.querySelector('dialog .sequence-result'))"), 'successful synthetic import preview');
    await button('Load into Editor');
    await until(() => evaluate("!document.querySelector('dialog')"), 'sequence dialog closed');
    assert.equal(await subclassLocked(), true);
    assert.equal((await snapshot()).domainMetadata[2].subclass, 'IgG1');
    assert.deepEqual((await snapshot()).provenance, { source: 'sequences' });
    assert.equal((await snapshot()).domainAnnotations, undefined);
    assert.equal(await disabled('YTE'), false);
  }
  await button('Export session');
  const importedPath = join(directory, await sessionDownload(directory, until));
  assert.ok(importedPath.endsWith('synthetic-session.json'));
  const importedSession = await until(() => readFile(importedPath, 'utf8'), 'annotated project without numbering downloaded');
  await unlink(importedPath);
  assert.equal(await paste(importedFc), true);
  assert.equal(await subclassLocked(), true);
  await dropFile(importedSession, 'annotated-without-numbering.json');
  await until(() => evaluate("document.querySelector('.toast-message')?.textContent.includes('Loaded annotated-without-numbering.json')"), 'annotated project reopened');
  assert.equal(await subclassLocked(), true);
  assert.deepEqual((await snapshot()).provenance, { source: 'sequences' });
  await button('Gallery');
  await insert('.gallery-panel input[type=search]', 'Dupilumab');
  await until(() => evaluate('document.querySelectorAll(".gallery-pick").length === 1'), 'one matching card');
  await button('Library');
  await evaluate("window.beforeGallery = window.fetch; window.galleryAttempts = []; window.fetch = url => { if (String(url).endsWith('.woff2')) return window.beforeGallery(url); window.galleryAttempts.push(String(url)); return Promise.reject(new TypeError('Offline')); }");
  await button('Gallery');
  await insert('.gallery-panel input[type=search]', 'CVL006');
  await until(() => evaluate("document.querySelector('.gallery-pick')?.textContent.includes('CVL006')"), 'CVL006 card');
  await click('.gallery-panel .format-card > .icon-button');
  await until(() => evaluate("document.querySelector('.gallery-detail button.primary')?.disabled === false"), 'Gallery result');
  await button('Open in Editor');
  assert.equal(await subclassLocked(), true);
  assert.deepEqual(await evaluate('window.galleryAttempts'), []);
  await evaluate("window.fetch = window.beforeGallery; true");
  assert.deepEqual((await snapshot()).provenance, { source: 'gallery', backendAnnotation: 'whole-chain' });
  console.log('Fc source acceptance passed: full and partial paste, Library, local and SVG recovery, failed and late domain results, manual and FASTA imports, and offline Gallery.');
  const springFixture = 'VH(1)-L(2)-L(3)-VL(4)\nASEQ(1)=AC;\nASEQ(2)=GG;\nASEQ(3)=GS;\nASEQ(4)=VS;';
  const spring = '.diagram path[data-linker]';
  const glyph = '.diagram [data-node="c0d0"] [data-glyph="variable"]';
  const boxCenter = (query) => evaluate(`(() => {
    const { x, y, width, height } = document.querySelector(${JSON.stringify(query)}).getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  })()`);
  const viewportHeight = () => evaluate("document.querySelector('.viewport').clientHeight");
  const pointError = (actual, expected) => Math.hypot(actual.x - expected.x, actual.y - expected.y);
  const settleFrame = () => evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  const mouse = (type, point, count = 1) => request('Input.dispatchMouseEvent', {
    type, ...point, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1,
    ...(type === 'mouseMoved' ? {} : { clickCount: count }),
  });
  assert.equal(await paste(springFixture), true);
  await until(async () => (await text()) === 'VH(1)-L(2)-L(3)-VL(4)', 'spring drag fixture');
  let maxError = 0;
  for (const percent of [50, 100, 200]) {
    await button('Fit diagram');
    const start = await boxCenter(glyph);
    assert.equal(await zoomLevel(), 100);
    await request('Input.dispatchMouseEvent', { type: 'mouseWheel', ...start, deltaX: 0, deltaY: -Math.log(percent / 100) / .002 });
    await until(async () => (await zoomLevel()) === percent, `zoom ${percent}%`);
    for (const [dx, dy] of [[-82, 0], [0, -65], [82, 0], [0, 65]]) {
      const before = await boxCenter(glyph);
      const end = { x: before.x + dx, y: before.y + dy };
      const height = await viewportHeight();
      const originalPath = await evaluate(`document.querySelector('${spring}').getAttribute('d')`);
      await mouse('mousePressed', before);
      await mouse('mouseMoved', end);
      await settleFrame();
      const moved = await boxCenter(glyph);
      maxError = Math.max(maxError, pointError(moved, end));
      assert.ok(pointError(moved, end) <= 2, `drag at ${percent}% follows pointer: ${JSON.stringify({ moved, end })}`);
      assert.equal(await viewportHeight(), height);
      assert.notEqual(await evaluate(`document.querySelector('${spring}').getAttribute('d')`), originalPath);
      await mouse('mouseReleased', end);
      await until(async () => (await snapshot()).pins.c0d0, 'module drag stored');
      assert.ok(pointError(await boxCenter(glyph), moved) <= 2, 'releasing the pointer preserves the screen position');
      await button('Undo');
      assert.deepEqual((await snapshot()).pins, {});
      assert.ok(pointError(await boxCenter(glyph), before) <= 2, 'one Undo restores the module');
    }
  }
  await button('Fit diagram');
  assert.equal(await zoomLevel(), 100, 'Fit defines the zoom baseline');
  await button('Zoom in');
  assert.equal(await zoomLevel(), 125);
  await key('0');
  assert.equal(await zoomLevel(), 100);
  const linkerPoint = key => evaluate(`(() => {
    const path = document.querySelector('.diagram [data-node="' + ${JSON.stringify(key)} + '"] [data-linker-hit]');
    for (const fraction of [.5, .25, .75, .125, .875]) {
      const p = path.getPointAtLength(path.getTotalLength() * fraction).matrixTransform(path.getScreenCTM());
      if (document.elementFromPoint(p.x, p.y)?.closest('[data-node]')?.dataset.node === ${JSON.stringify(key)}) return { x: p.x, y: p.y };
    }
    throw new Error('Could not hit the spring section for ' + ${JSON.stringify(key)});
  })()`);
  const stationary = await boxCenter(glyph);
  for (const key of ['c0d1', 'c0d2']) {
    const start = await linkerPoint(key);
    const end = { x: start.x + 32, y: start.y + 22 };
    await mouse('mousePressed', start);
    await mouse('mouseMoved', end);
    await mouse('mouseReleased', end);
    assert.equal(await evaluate(`document.querySelector('${spring}').getAttribute('stroke-width')`), '7');
    assert.deepEqual((await snapshot()).pins, {});
    assert.deepEqual(await boxCenter(glyph), stationary);
  }
  const pinScale = await evaluate("document.querySelector('.diagram svg').getScreenCTM().a");
  const moved = { x: stationary.x - 115, y: stationary.y - 84 };
  await mouse('mousePressed', stationary);
  await mouse('mouseMoved', moved);
  await mouse('mouseReleased', moved);
  const negativePins = (await snapshot()).pins;
  assert.ok(pointError(negativePins.c0d0, { x: -115 / pinScale, y: -84 / pinScale }) <= 2);
  const pinnedAt = await boxCenter(glyph);
  await evaluate(`document.querySelector('.viewport').addEventListener('pointerdown', event => { window.dragPointer = event.pointerId; }, { once: true })`);
  const canceledAt = { x: pinnedAt.x + 50, y: pinnedAt.y + 30 };
  await mouse('mousePressed', pinnedAt);
  await mouse('mouseMoved', canceledAt);
  await settleFrame();
  assert.ok(pointError(await boxCenter(glyph), canceledAt) <= 2);
  await evaluate(`document.querySelector('.viewport').dispatchEvent(new PointerEvent('pointercancel', { pointerId: window.dragPointer, bubbles: true }))`);
  await mouse('mouseReleased', canceledAt);
  assert.deepEqual((await snapshot()).pins, negativePins);
  assert.ok(pointError(await boxCenter(glyph), pinnedAt) <= 2);
  await mouse('mousePressed', pinnedAt);
  await mouse('mouseReleased', pinnedAt);
  await mouse('mousePressed', pinnedAt, 2);
  await mouse('mouseReleased', pinnedAt, 2);
  await until(async () => !(await snapshot()).pins.c0d0, 'double-click resets the module');
  await button('Undo');
  assert.deepEqual((await snapshot()).pins, negativePins);
  if (await evaluate("document.querySelector('.editor-app').dataset.source === 'closed'")) await button('Show source panel');
  await button('Chains');
  await button('Export session');
  const layoutSessionPath = join(directory, await sessionDownload(directory, until));
  const layoutSession = await until(() => readFile(layoutSessionPath, 'utf8'), 'signed layout session download');
  assert.deepEqual(JSON.parse(layoutSession).editor.pins, negativePins);
  await dropFile(layoutSession, 'signed.json');
  await until(() => evaluate("document.querySelector('.toast-message').textContent.includes('Loaded signed.json')"), 'signed pins reopened');
  assert.deepEqual((await snapshot()).pins, negativePins);
  await evaluate(`Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async ([item]) => {
    window.signedClipboardDiagram = URL.createObjectURL(await item.getType('image/png'));
  }})`);
  await click(selector('Copy diagram image'));
  await until(() => evaluate('Boolean(window.signedClipboardDiagram)'), 'signed layout clipboard PNG');
  assert.equal(await evaluate(`(async () => {
    const svg = document.querySelector('.diagram svg');
    const path = svg.querySelector('[data-linker]');
    const point = path.getPointAtLength(path.getTotalLength() / 2);
    const image = new Image();
    image.src = window.signedClipboardDiagram;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const { x, y, width, height } = svg.viewBox.baseVal;
    const pixel = context.getImageData(Math.round((point.x - x) * canvas.width / width),
      Math.round((point.y - y) * canvas.height / height), 1, 1).data;
    return Math.abs(pixel[0] - 125) < 10 && Math.abs(pixel[1] - 82) < 10 && Math.abs(pixel[2] - 198) < 10 && pixel[3] === 255;
  })()`), true, 'PNG contains the spring at the signed SVG coordinates');
  if (!await evaluate("!!document.querySelector('.chain-sequence-panel')")) await button('Sequences');
  await button('Download PDF');
  const chainPdf = (await until(() => readFile(join(directory, 'multiab-chains.pdf')), 'signed layout sequence PDF')).toString('latin1');
  const vectorStreams = [...chainPdf.matchAll(/\/Length (\d+)\s*\/Filter \/FlateDecode\s*>>\s*stream\r?\n/g)].map(stream => {
    const start = stream.index + stream[0].length;
    return inflateSync(Buffer.from(chainPdf.slice(start, start + Number(stream[1])), 'latin1')).toString('latin1');
  });
  assert.ok(vectorStreams.some(stream => /(?:(?:-?[\d.]+ ){5}-?[\d.]+ c\r?\n){4}/.test(stream)), 'sequence PDF contains the four quadratic waves converted to cubics');
  const responsiveLayout = () => evaluate(`(() => {
    const viewport = document.querySelector('.viewport').getBoundingClientRect();
    const svg = document.querySelector('.diagram svg').getBoundingClientRect();
    const drawer = document.querySelector('.chain-sequence-drawer').getBoundingClientRect();
    const tools = document.querySelector('.bottom-panel-tools').getBoundingClientRect();
    const status = document.querySelector('.bottom-panel-tools').getBoundingClientRect();
    return { viewport: viewport.height, height: innerHeight, tools: tools.bottom, status: status.bottom,
      fullyVisible: svg.left >= viewport.left - 1 && svg.top >= viewport.top - 1 && svg.right <= viewport.right + 1 && svg.bottom <= viewport.bottom + 1,
      overflow: document.documentElement.scrollWidth - innerWidth, drawer: drawer.height,
      rows: [...document.querySelectorAll('.chain-sequence-drawer .cs-domain')].filter(row => {
        const { top, bottom, height } = row.getBoundingClientRect();
        return height > 0 && top >= drawer.top && bottom <= Math.min(drawer.bottom, innerHeight);
      }).length };
  })()`);
  const panel = async (name, expanded) => {
    if (await evaluate(`document.querySelector(${JSON.stringify(selector(name))}).getAttribute('aria-expanded')`) !== String(expanded)) await button(name);
  };
  const crossMabFixture = 'VH.a(1:6)-CL(2:8)-H-CH2-CH3>|VH.b(3:9)-CH1(4:10)-H-CH2-CH3@|VL.a(6:1)-L[LENGTH:15]-CH1(8:2)|VL.b(9:3)-CL(10:4)';
  const bispecific = original.replace('|VH.a(8:', '|VH.b(8:').replace('|VL.a(13:', '|VL.b(13:');
  const responsiveSizes = [[1366, 768], [1440, 900], [960, 800], [390, 844]];
  for (const [width, height] of responsiveSizes) {
    await request('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
    assert.equal(await evaluate("Boolean(document.querySelector('.sidebar-resize .resize-handle').getClientRects().length)"), width > 980);
    if (width === 390) {
      for (const lang of ['zh', 'en']) {
        await chooseLanguage(lang);
        await until(() => evaluate(`(() => {
          const row = document.querySelector('.canvas-toolbar-right');
          if (document.documentElement.lang !== '${lang}') return false;
          const field = row.querySelector('input'), toggle = row.querySelector('.sliding-segmented button[aria-pressed=true]');
          const bounds = row.getBoundingClientRect();
          const luminance = css => css.match(/\\d+/g).slice(0, 3).map(Number).reduce((sum, value, index) => {
            const channel = value / 255;
            const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
            return sum + linear * [0.2126, 0.7152, 0.0722][index];
          }, 0);
          const contrast = (color, background) => {
            const [bright, dim] = [luminance(color), luminance(background)].sort((a, b) => b - a);
            return (bright + 0.05) / (dim + 0.05);
          };
          const swatch = document.createElement('canvas').getContext('2d');
          swatch.fillStyle = getComputedStyle(row.closest('.canvas-toolbar')).backgroundColor;
          swatch.fillRect(0, 0, 1, 1);
          swatch.fillStyle = getComputedStyle(toggle).backgroundColor;
          swatch.fillRect(0, 0, 1, 1);
          const toggleBackground = 'rgb(' + [...swatch.getImageData(0, 0, 1, 1).data].slice(0, 3).join(',') + ')';
          return [field, toggle, ...row.querySelectorAll('.icon-button')].every(element => {
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.left >= bounds.left && rect.right <= bounds.right;
          }) && contrast(getComputedStyle(toggle).color, toggleBackground) >= 4.5
            && contrast(getComputedStyle(field, '::placeholder').color, getComputedStyle(field).backgroundColor) >= 4.5;
        })()`), `name row fits with AA contrast in ${lang}`);
        const actions = lang === 'zh' ? ['导入会话', '导出会话'] : ['Import session', 'Export session'];
        assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.topbar .session-menu-panel button'), button => {
          const { left, right, width } = button.getBoundingClientRect();
          return width > 0 && left >= 0 && right <= innerWidth ? button.textContent.trim() : '';
        })`), actions);
        await button(lang === 'zh' ? '帮助与图例' : 'Help & Legend');
        await until(() => evaluate("Boolean(document.querySelector('.help-dialog:modal'))"), `Help opens in ${lang}`);
        assert.ok(await evaluate(`(() => {
          const modal = document.querySelector('.help-dialog:modal');
          const rect = modal.getBoundingClientRect();
          const centered = Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 2
            && Math.abs(rect.top + rect.height / 2 - innerHeight / 2) < 2;
          const rows = [...modal.querySelectorAll('.shortcut-row')];
          const column = rows[0].querySelector('dd').getBoundingClientRect().left;
          return centered && rows.every(row => {
            const description = row.querySelector('dd').getBoundingClientRect();
            return Math.abs(description.left - column) < 1 && row.querySelector('kbd').getBoundingClientRect().right <= description.left;
          });
        })()`), `centered Help and shortcuts fit in ${lang}`);
        await button(lang === 'zh' ? '关闭帮助' : 'Close help');
        await until(() => evaluate("!document.querySelector('.help-dialog')"), `Help closes in ${lang}`);
      }
    }
    for (const [name, content] of [['Bispecific IgG', bispecific], ['CrossMab', crossMabFixture]]) {
      await panel('Sequences', false);
      await panel('Add domains', false);
      assert.equal(await paste(content), true);
      await settleFrame();
      const closed = await responsiveLayout();
      assert.ok(closed.fullyVisible, `${name} ${width}×${height} fits the canvas: ${JSON.stringify(closed)}`);
      assert.ok(closed.viewport > height * .55, `${name} uses the available canvas at ${width}×${height}: ${JSON.stringify(closed)}`);
      if (width > 980) assert.ok(Math.abs(closed.status - height) <= 1, `status anchored: ${JSON.stringify(closed)}`);
      assert.ok(closed.tools <= height && closed.overflow <= 1);
      await panel('Sequences', true);
      await evaluate("document.querySelector('.sequence-drawer-scroll').scrollTop = 0");
      const sequencesOnly = await responsiveLayout();
      assert.ok(sequencesOnly.drawer >= 180 && sequencesOnly.viewport >= 180 && sequencesOnly.overflow <= 1, JSON.stringify(sequencesOnly));
      await panel('Add domains', true);
      const open = await responsiveLayout();
      assert.equal(open.drawer, 0);
      assert.ok(open.overflow <= 1);
      if (width >= 600) assert.ok(open.tools <= height, `${name} tools remain visible at ${width}×${height}`);
      await button('Hide source panel');
      await button('Hide inspector');
      await settleFrame();
      assert.ok((await responsiveLayout()).fullyVisible);
      const collapsed = await evaluate(`(() => {
        const source = document.querySelector('.source-panel .side-heading');
        const inspector = document.querySelector('.inspector .side-heading');
        return { sourceLeft: source.getBoundingClientRect().left, inspectorRight: inspector.getBoundingClientRect().right,
          layoutWidth: document.documentElement.clientWidth,
          sourceTitle: !!source.querySelector('h2'),
          inspectorTitle: !!inspector.querySelector('h2') };
      })()`);
      assert.ok(collapsed.sourceLeft <= 1 && collapsed.inspectorRight >= collapsed.layoutWidth - 1, JSON.stringify(collapsed));
      assert.equal(collapsed.sourceTitle && collapsed.inspectorTitle, false);
      await button('Show source panel');
      await button('Show inspector');
      console.log(`Canvas ${name} ${width}×${height}: ${Math.round(closed.viewport)}px, ${sequencesOnly.rows} visible domain rows with Sequences; Add domains closes Sequences.`);
    }
  }
  await request('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate('window.scrollTo(0, 0)');
  await button('Chains');
  await panel('Sequences', true);
  await settleFrame();
  const layoutPrefs = () => evaluate("JSON.parse(localStorage.getItem('multiab.layout.v1'))");
  const layoutSize = element => evaluate(`(() => {
    const { width, height } = document.querySelector(${JSON.stringify(element)}).getBoundingClientRect();
    return { width, height };
  })()`);
  const sizes = [
    ['Resize source panel', '.source-panel', 'width', 'sourceWidth', 32, 0, 32],
    ['Resize inspector', '.inspector', 'width', 'inspectorWidth', -28, 0, 28],
    ['Resize AbML editor', '.source-body', 'height', 'sourceEditorHeight', 0, -40, 40],
    ['Resize sequence drawer', '.chain-sequence-drawer', 'height', 'sequenceDrawerHeight', 0, -48, 48],
  ];
  assert.ok((await layoutSize('.chain-outline')).height > (await layoutSize('.source-body')).height);
  for (const [label, element, dimension, key, dx, dy, delta] of sizes) {
    const beforeSize = (await layoutSize(element))[dimension];
    const beforePref = (await layoutPrefs())[key];
    const handle = `document.querySelector(${JSON.stringify(selector(label))})`;
    const point = await layoutPoint(handle);
    assert.equal(await evaluate(`${handle} === document.elementFromPoint(${point.x}, ${point.y})`), true, `${label} is reachable at ${JSON.stringify(point)}`);
    const end = { x: point.x + dx, y: point.y + dy };
    await request('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
    await until(() => evaluate(`document.querySelector('.editor-app').dataset.resizing === ${JSON.stringify(key)}`), `${label} captured the pointer`);
    await mouse('mouseMoved', end);
    assert.equal((await layoutPrefs())[key], beforePref, 'drag persists only on release');
    await request('Input.dispatchMouseEvent', { type: 'mouseReleased', ...end, button: 'left', buttons: 0, clickCount: 1 });
    await until(() => evaluate("!document.querySelector('.editor-app').dataset.resizing"), `${label} drag has ended`);
    await settleFrame();
    assert.equal((await layoutPrefs())[key], beforePref + delta, `${label} is persisted`);
    assert.ok(Math.abs((await layoutSize(element))[dimension] - beforeSize - delta) < 2, label);
  }
  const sourceSeparator = `document.querySelector(${JSON.stringify(selector('Resize source panel'))})`;
  await evaluate(`${sourceSeparator}.focus()`);
  await request('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  await request('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  await until(async () => (await layoutPrefs()).sourceWidth === 312, 'keyboard separator adjustment');
  const savedLayout = await layoutPrefs();
  await reloadAndWait("Boolean(document.querySelector('.source-editor textarea'))", 'AbML layout after reload');
  assert.deepEqual(await layoutPrefs(), savedLayout);
  await panel('Sequences', true);
  for (const [, element, dimension, key] of sizes) assert.ok(Math.abs((await layoutSize(element))[dimension] - savedLayout[key]) < 2, key);
  await button('Library');
  await until(() => evaluate("Boolean(document.querySelector('.library-card img'))"), 'Library ready at resized width');
  const librarySearchTop = () => evaluate("document.querySelector('.library-search').getBoundingClientRect().top");
  const searchTop = await librarySearchTop();
  await evaluate("document.querySelector('.library-body').scrollTop = 250");
  assert.ok(await evaluate("document.querySelector('.library-body').scrollTop > 0"));
  assert.ok(Math.abs((await librarySearchTop()) - searchTop) < 2);
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.library-grid')).gridTemplateColumns.split(' ').length"), 2);
  assert.ok(Math.abs((await layoutSize('.library-card img')).height - 88) < 0.5);

  await button('Chains');
  await panel('Sequences', false);
  const syncFixture = "VHH'1(20)[NOTE: A-B 🧬] - L(22)[LENGTH:3] - VHH'2(20)\n |  VL(44)";
  assert.equal(await paste(syncFixture), true);
  await button('Fit diagram');
  const sourceToken = key => `.source-token[data-source-domain="${key}"]`;
  const syncNode = key => `.diagram [data-node="${key}"]`;
  const splitChip = '.chain-outline li:first-child .domain-chip:nth-child(3)';
  const isHighlighted = key => evaluate(`document.querySelector(${JSON.stringify(sourceToken(key))}).dataset.highlighted === 'true'
    && document.querySelector(${JSON.stringify(syncNode(key))}).hasAttribute('data-domain-highlight')`);
  const movePointer = point => request('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  const sourcePoint = (key, edge = 'center') => evaluate(`(() => {
    const rect = document.querySelector(${JSON.stringify(sourceToken(key))}).getClientRects()[0];
    return { x: ${edge === 'start' ? 'rect.left + 1' : edge === 'end' ? 'rect.right - 1' : 'rect.x + rect.width / 2'}, y: rect.y + rect.height / 2 };
  })()`);
  const hoveredLinker = await linkerPoint('c0d1');
  await movePointer(hoveredLinker);
  await until(() => isHighlighted('c0d1'), 'canvas linker highlights AbML');
  assert.notEqual(await evaluate(`getComputedStyle(document.querySelector('${syncNode('c0d1')} [data-linker-hit]')).stroke`), 'rgba(0, 0, 0, 0)');
  // Highlighting one domain never fades the rest of the antibody.
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('.diagram [data-node], .diagram [data-node] text')]
    .map(node => getComputedStyle(node).opacity).filter(opacity => opacity !== '1')`), []);
  await mouse('mousePressed', hoveredLinker);
  await mouse('mouseReleased', hoveredLinker);
  assert.equal(await evaluate(`document.querySelector('${sourceToken('c0d1')}').dataset.selected`), 'true');
  await movePointer(await boxCenter(splitChip));
  await until(() => isHighlighted('c0d2'), 'outline highlights the second split part');
  assert.equal(await evaluate(`document.querySelector('${sourceToken('c0d0')}').hasAttribute('data-highlighted')`), false);
  const textLinker = await sourcePoint('c0d1');
  await movePointer(textLinker);
  await until(() => isHighlighted('c0d1'), 'AbML pointer highlights the linker');
  await mouse('mousePressed', textLinker);
  await mouse('mouseReleased', textLinker);
  assert.equal(await evaluate(`document.querySelector('${syncNode('c0d1')}').hasAttribute('data-domain-selected')`), true);
  await evaluate(`(() => {
    const field = document.querySelector('${source}');
    const start = field.value.indexOf("VHH'2") - 1;
    field.setSelectionRange(start, start);
  })()`);
  await layoutKey('ArrowRight', 39);
  await until(() => evaluate(`document.querySelector('${syncNode('c0d2')}').hasAttribute('data-domain-selected')`), 'keyboard caret movement selects the second split part');
  await mouse('mousePressed', await sourcePoint('c0d1', 'start'));
  await mouse('mouseMoved', await sourcePoint('c1d0', 'end'));
  await mouse('mouseReleased', await sourcePoint('c1d0', 'end'));
  const highlightedNodes = () => evaluate("[...document.querySelectorAll('.diagram [data-domain-highlight]')].map(node => node.dataset.node)");
  await until(async () => (await highlightedNodes()).join() === 'c0d1,c0d2,c1d0', 'native drag selection spans domains and chains');
  assert.equal(await evaluate("document.querySelectorAll('.chain-outline [data-domain-highlight]').length"), 3);

  await button('Mini');
  const miniLinker = await sourcePoint('c0d1');
  await mouse('mousePressed', miniLinker);
  await mouse('mouseReleased', miniLinker);
  await until(() => evaluate(`document.querySelector('${miniField}').readOnly
    && document.querySelector('${sourceToken('c0d1')}').textContent === 'L(2)'
    && document.querySelector('${syncNode('c0d1')}').hasAttribute('data-domain-selected')`), 'Mini selection maps by position after renumbering');
  await button('Standard');
  const longSource = syncFixture.replace('\n |', '\n'.repeat(18) + ' |');
  await insert(source, longSource, true);
  await evaluate(`document.querySelector('${source}').scrollTop = 0`);
  const lastGlyph = await boxCenter(`${syncNode('c1d0')} [data-glyph=variable]`);
  await mouse('mousePressed', lastGlyph);
  await mouse('mouseReleased', lastGlyph);
  await until(() => evaluate(`(() => {
    const field = document.querySelector('${source}');
    const scroller = document.querySelector('.source-scroll');
    const backdrop = document.querySelector('.source-backdrop');
    const token = document.querySelector('${sourceToken('c1d0')}');
    const visible = scroller.getBoundingClientRect(), rect = token.getBoundingClientRect();
    return scroller.scrollTop > 0 && backdrop.clientWidth === field.clientWidth
      && rect.top >= visible.top && rect.bottom <= visible.bottom && document.activeElement === document.querySelector('.viewport');
  })()`), 'canvas selection reveals the offscreen AbML token and preserves focus');
  await insert(source, longSource.replace('VL(44)', 'INVALID'));
  await until(() => evaluate(`document.querySelector('${source}').getAttribute('aria-invalid') === 'true'
    && !document.querySelector('.source-token, .diagram [data-domain-highlight], .diagram [data-domain-selected], .chain-outline [data-domain-highlight]')`), 'syntax errors suspend source sync');
  await movePointer(lastGlyph);
  assert.deepEqual(await highlightedNodes(), []);
  await insert(source, syncFixture, true);
  await until(() => evaluate(`!!document.querySelector('${sourceToken('c1d0')}')`), 'source sync resumes after correction');
  console.log('AbML synchronization passed: text, split domains, linker, outline, keyboard and drag selection, Mini, scroll alignment and syntax errors.');

  await evaluate(`(() => {
    const save = Storage.prototype.setItem;
    window.restoreSave = () => { Storage.prototype.setItem = save; };
    Storage.prototype.setItem = function(key, value) {
      if (key === 'multiab.editor.v1') throw new DOMException('full', 'QuotaExceededError');
      save.call(this, key, value);
    };
  })()`);
  await insert(source, 'VH(91)', true);
  await until(() => evaluate("document.querySelector('.bottom-panels > [role=alert]')?.textContent.includes('Session JSON')"), 'save failure warning');
  const protectedDraft = () => evaluate("!window.dispatchEvent(new Event('beforeunload', {cancelable:true}))");
  assert.equal(await protectedDraft(), true);
  await insert(source, 'VH(92)', true);
  assert.equal(await evaluate("document.querySelectorAll('.bottom-panels > [role=alert]').length"), 1);
  await evaluate('window.restoreSave()');
  await insert(source, 'VH(93)', true);
  await until(() => evaluate("!document.querySelector('.bottom-panels > [role=alert]') && localStorage.getItem('multiab.editor.v1').includes('VH(93)')"), 'autosave recovery');
  assert.equal(await protectedDraft(), false);

  console.log('Workbench ergonomics passed: default chain space, four drag handles, keyboard sizing, mutually exclusive drawers, panel size persistence, and sticky Library search.');
  console.log(`Linker and canvas acceptance passed. Maximum tracking error ${maxError.toFixed(2)} CSS px, stable release and Undo, selectable linker sections, signed SVG layout round trip, and responsive canvas.`);
  console.log('Editor browser acceptance passed: panels and tabs, layout controls and keyboard hints, clear and undo with pins, sequence records, declared S–S round trip, AbML editing and presets, library, retired project imports and saved state, glycan and dock glyphs, session JSON, clipboard PNG and sequence PDF, bound EU evidence and portable AbML.');
});
