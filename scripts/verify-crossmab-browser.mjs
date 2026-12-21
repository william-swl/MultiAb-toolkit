import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sessionDownload, withBrowser } from './local-browser.mjs';
import { loopbackEndpoint } from './verify-sequence-http.mjs';
import { readSheet } from 'read-excel-file/node';

const endpoint = loopbackEndpoint(process.env.MULTIAB_CROSSMAB_URL ?? 'http://localhost:8274/v1/annotate');
const truth = await readFile(new URL('../apps/sequence_service/acceptance/patent-holdout-truth.csv', import.meta.url), 'utf8');
const sequences = new Map(truth.split(/\r?\n/).filter((line) => line.startsWith('faricimab,')).map((line) => {
  const [, name, sequence] = line.split(',');
  return [name, sequence];
}));
const names = ['VEGF-LC', 'ANG2-LC', 'VEGF-HC', 'ANG2-HC'];
assert.equal(sequences.size, names.length);
const fasta = names.map((name, index) => `>Reference ${index + 1}\n${sequences.get(name)}`).join('\n');
const bondSummary = /Reference 2 C213 ↔ Reference 4 C236 · predicted bond/;

await withBrowser(async ({ base, directory, evaluate, request, until }) => {
  const q = JSON.stringify;
  const source = () => evaluate(`document.querySelector('.workspace-view[data-active=true] > .editor-app [aria-label="AbML source"]').value`);
  const click = (label, arm) => until(() => evaluate(`(() => {
    const arm = ${q(arm ?? '')};
    const group = [...document.querySelectorAll('[role=tabpanel]:not([hidden]) .fc-mutation-group > summary')]
      .find(heading => heading.textContent.trim() === 'CrossMab')?.parentElement;
    const row = arm ? [...(group?.querySelectorAll('li') ?? [])].find(item => item.textContent.includes(arm)) : document;
    const element = [...(row?.querySelectorAll('button') ?? [])].find(button => !button.closest('[inert]') && button.offsetWidth && !button.disabled &&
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
  const dropSession = (svg) => evaluate(`(() => {
    const canvas = document.querySelector('.workspace-view[data-active=true] > .editor-app .viewport');
    const files = new DataTransfer();
    files.items.add(new File([${q(svg)}], 'reopened.json', { type: 'application/json' }));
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
  await waitText('dialog .sequence-service-settings summary', endpoint);
  await click('Annotate sequences');
  await until(() => evaluate(`(() => {
    const error = document.querySelector('dialog [role=alert]');
    if (error) return { error: error.textContent };
    const image = document.querySelector('dialog .structure-preview');
    return image?.naturalWidth > 0 && { svg: decodeURIComponent(image.src.split(',')[1]) };
  })()`), 'reference annotation preview').then(({ svg, error }) => {
    assert.ok(svg, error);
    assert.doesNotMatch(svg, /Cys\d+/);
  });
  await click('Load into Editor');
  const original = await source();
  assert.doesNotMatch(original, /ASEQ\(/);
  const chainText = original.split('|');
  const shortChain = /^VL[^-(]*\((\d+)(?::\d+)?\).*?-L\((\d+)\)\[LENGTH:2\]-CH1/.exec(chainText[1]);
  assert.ok(shortChain, chainText[1]);
  const [, vlId, linkerId] = shortChain;
  const savedSequences = await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1')).sequences");
  const arm = await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1')).annotations.arms.find(item => item.upper)");
  const conventionalSequences = savedSequences.map(record => record.id === arm.ch1
    ? { ...record, value: record.value.slice(0, -arm.upper.length) } : record.id === arm.hinge
      ? { ...record, value: arm.upper + record.value } : record);
  const records = new Map(savedSequences.map(({ id, value }) => [String(id), value]));
  assert.equal(records.get(vlId), sequences.get('ANG2-LC').slice(0, 108));
  assert.equal(records.get(linkerId), 'SS');
  assert.doesNotMatch(chainText[1], /@MultiAb:/);
  const metadata = await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1')).domainMetadata");
  assert.ok(Object.values(metadata).some(entry => entry.observedJunction?.placement === 'linker' && entry.observedJunction.observed === 'SS'));

  assert.equal(await evaluate(`document.querySelector('[aria-label="Fc preset subclass"]') === null`), true);

  // E03: exchange the Ang-2 Fab from Modification with no selected domain.
  const assertUnselected = async () => assert.equal(await evaluate(`Boolean(document.querySelector('.inspector .selection'))`), false);
  await click('Modification');
  assert.equal(await evaluate(`document.querySelector('[aria-label="Fc preset subclass"]') === null`), true);
  await assertUnselected();
  await click('Restore conventional Fab', 'Chains 2 & 4');
  await evaluate("document.querySelector('.confirm-dialog[open] .primary').click()");
  const restoredTopology = await source();
  const restored = restoredTopology.split('|');
  assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1')).sequences"), conventionalSequences);
  assert.equal(restored[0], chainText[0]);
  assert.equal(restored[2], chainText[2]);
  assert.match(restored[1], /-CL/);
  assert.match(restored[3], /-L\(\d+\)\[LENGTH:2\]-CH1.*?-H\(/);
  await evaluate(`document.querySelector('.viewport').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await assertUnselected();
  await click('Create CrossMab arm', 'Chains 4 & 2');
  await evaluate("document.querySelector('.confirm-dialog[open] .primary').click()");
  assert.equal(await source(), original);
  await click('Undo');
  assert.equal(await source(), restoredTopology);
  await click('Redo');
  assert.equal(await source(), original);
  console.log('E03 CrossMab controls passed. Create and restore without selecting a domain.');
  await click('Info');

  const fcBonds = () => evaluate(`[...document.querySelectorAll('.workspace-view[data-active=true] > .editor-app .diagram [data-disulfide]')]
    .map(group => ({ status: group.dataset.disulfide, ends: group.dataset.interaction, lines: group.querySelectorAll('[data-bond-line]').length }))
    .filter(({ ends }) => ends.split(':').every(key => /, (H|CH3) /.test(document.querySelector('.diagram [data-node="' + key + '"]').dataset.domainHint)))`);
  const assertBondStyles = async () => assert.ok(await evaluate(`[...document.querySelectorAll('.diagram [data-bond-line]')]
    .every(line => !line.hasAttribute('stroke-dasharray'))`));
  const originalFcBonds = await fcBonds();
  await assertBondStyles();
  assert.deepEqual(originalFcBonds.map(({ lines }) => lines).sort(), [1, 2]);
  assert.ok(originalFcBonds.some(({ status, lines }) => lines === 2 && status.endsWith('canonical')));
  assert.ok(originalFcBonds.some(({ status, lines }) => lines === 1 && status.endsWith('predicted')));
  assert.equal(await evaluate(`document.querySelectorAll('.diagram [data-disulfide=canonical]').length`), 2);
  assert.equal(await evaluate(`Boolean(document.querySelector('.annotations'))`), false);
  const selectDomain = (key) => evaluate(`(() => {
    const target = document.querySelector('.diagram [data-node="' + ${q(key)} + '"]');
    const viewport = target.closest('.viewport');
    const setCapture = viewport.setPointerCapture;
    viewport.setPointerCapture = () => {};
    const options = { bubbles: true, button: 0, pointerId: 10 };
    try { target.dispatchEvent(new PointerEvent('pointerdown', options)); }
    finally {
      viewport.dispatchEvent(new PointerEvent('pointerup', options));
      viewport.setPointerCapture = setCapture;
    }
  })()`);
  await selectDomain('c2d2');
  await click('Modification');
  const evidence = '.domain-evidence';
  await waitText(evidence, 'C232');
  assert.equal(await evaluate(`document.querySelector('.domain-evidence').matches('details')`), false);
  const hingeEvidence = await evaluate(`document.querySelector(${q(evidence)}).textContent`);
  for (const position of [232, 242, 235, 245]) assert.match(hingeEvidence, new RegExp(`C${position}`));
  await selectDomain('c3d4');
  await waitText(evidence, 'C365');
  assert.match(await evaluate(`document.querySelector(${q(evidence)}).textContent`), /C360/);
  assert.deepEqual(chainText.map((line) => [...line.matchAll(/\((\d+)/g)].map((match) => records.get(match[1])).join('')), names.map((name) => sequences.get(name)));

  const crossArm = '.workspace-view[data-active=true] > .editor-app .fc-arm-list li';
  await selectDomain('c1d2');
  await waitText(crossArm, 'EPKSC (209–213) · chain end');
  assert.equal(await evaluate(`document.querySelectorAll(${q(crossArm)}).length`), 2);
  assert.equal(await evaluate(`document.querySelector(${q(crossArm)}).hasAttribute("aria-current")`), true);
  assert.match(await evaluate(`document.querySelector(${q(crossArm)}).textContent`), bondSummary);
  assert.equal(await evaluate(`document.querySelector('.diagram [data-node="c1d2"] [data-part]').dataset.hint.includes('EPKSC')`), true);
  assert.equal(await evaluate("document.querySelectorAll('.diagram svg title, .fc-arm-list details').length"), 0);
  const inspector = await evaluate("document.querySelector('.domain-evidence').textContent");
  assert.equal(inspector.match(/C213/g)?.length, 1);
  assert.doesNotMatch(inspector, /source notation|P01857/);
  await request("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", windowsVirtualKeyCode: 9 });
  await request("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", windowsVirtualKeyCode: 9 });
  await evaluate("document.querySelector('.diagram [data-part=upper-hinge]').focus()");
  await until(() => evaluate("document.querySelectorAll('.button-hint:popover-open').length === 1 && document.querySelector('.button-hint:popover-open').textContent.includes('EPKSC')"), 'single upper hinge hint');
  await evaluate('document.activeElement.blur()');
  const hingePoint = await evaluate(`(() => {
    const { x, y, width, height } = document.querySelector('.diagram [data-part=upper-hinge] rect').getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  })()`);
  await request('Input.dispatchMouseEvent', { type: 'mouseMoved', ...hingePoint });
  await until(() => evaluate("document.querySelector('.button-hint:popover-open')?.textContent.includes('EPKSC')"), 'hover upper hinge');
  await request('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', windowsVirtualKeyCode: 27 });
  await request('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', windowsVirtualKeyCode: 27 });
  assert.equal(await evaluate("document.querySelectorAll('.button-hint:popover-open').length"), 0);
  await request('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
  const crossedLayout = await evaluate(`(() => {
    const svg = document.querySelector('.diagram svg');
    const glyphBox = (key, glyph) => svg.querySelector('[data-node="' + key + '"] [data-glyph="' + glyph + '"]').getBBox();
    const vl = glyphBox('c1d0', 'variable');
    const ch1 = glyphBox('c1d2', 'constant');
    const cl = glyphBox('c3d1', 'constant');
    const angle = svg.querySelector('[data-node="c1d2"] [data-glyph=constant]').parentNode.transform.baseVal.getItem(0).angle * Math.PI / 180;
    const along = (a,b) => (a.y-b.y)*Math.cos(angle)-(a.x-b.x)*Math.sin(angle);
    const upperLabel = svg.querySelector('[data-node="c1d2"] [data-part="upper-hinge"] rect').getBoundingClientRect();
    const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    return {
      aligned: Math.abs(along(ch1,cl)) < .01,
      gap: Math.round(along(ch1, { x: vl.x, y: vl.y + vl.height - 108 }) - 108),
      labelOverlap: [...svg.querySelectorAll('[data-bond-label]')].some(label => overlaps(label.getBoundingClientRect(), upperLabel)),
    };
  })()`);
  assert.deepEqual(crossedLayout, { aligned: true, gap: 30, labelOverlap: false });
  await request("Emulation.setFocusEmulationEnabled", { enabled: true });
  const bridges = '.diagram [data-bond-ends][data-hint^="H C"]';
  const hingeHints = await evaluate(`[...document.querySelectorAll('${bridges}')].filter(g => g.dataset.hint.includes(' – H C')).map(g => g.dataset.hint)`);
  assert.equal(new Set(hingeHints).size, 2);
  for (const hint of hingeHints) {
    await evaluate(`[...document.querySelectorAll('${bridges}')].find(g => g.dataset.hint === ${q(hint)}).focus()`);
    await until(() => evaluate(`(() => {
      const keys = [...document.querySelectorAll('.diagram [data-node][data-domain-highlight]')].map(g => g.dataset.node);
      return keys.length === 2 && keys.every(key => document.activeElement.dataset.bondEnds?.split(' ').includes(key));
    })()`), 'hinge bridge focus highlights only its endpoints');
    await evaluate('document.activeElement.blur()');
    await until(() => evaluate("!document.querySelector('.diagram [data-node][data-domain-highlight]')"), 'bridge blur clears highlight');
  }
  await selectDomain('c1d2');
  await waitText('.cs-junction', 'Observed insertion (SS) is already included in the Linker ASEQ.');
  await click('Fit diagram');
  if (process.env.MULTIAB_CROSSMAB_SCREENSHOT) {
    const { data } = await request('Page.captureScreenshot', { format: 'png' });
    await writeFile(process.env.MULTIAB_CROSSMAB_SCREENSHOT, Buffer.from(data, 'base64'));
  }
  await click('Restore conventional Fab');
  await evaluate("document.querySelector('.confirm-dialog[open] .primary').click()");
  await waitText(crossArm, 'predicted bond');
  const conventional = (await source()).split('|');
  assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1')).sequences"), conventionalSequences);
  assert.equal(conventional[0], chainText[0]);
  assert.equal(conventional[2], chainText[2]);
  assert.match(conventional[1], /-CL/);
  assert.match(conventional[3], /-L\(\d+\)\[LENGTH:2\]-CH1.*?-H\(/);
  await click('Undo');
  assert.equal(await source(), original);
  await click('Redo');
  assert.deepEqual((await source()).split('\n')[0].split('|'), conventional);
  await selectDomain('c3d2');
  await click('Create CrossMab arm');
  await evaluate("document.querySelector('.confirm-dialog[open] .primary').click()");
  await waitText(crossArm, 'EPKSC (209–213) · chain end');
  assert.equal(await source(), original);
  assert.equal(await evaluate(`document.querySelectorAll('.diagram [data-bond][data-disulfide=predicted]').length`), 1);
  await request('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await click('Fit diagram');
  assert.equal(await evaluate(`document.querySelectorAll('.diagram [data-bond][data-disulfide=predicted]').length`), 1);
  assert.equal(await evaluate('document.documentElement.scrollWidth === window.innerWidth'), true);
  await request('Emulation.setDeviceMetricsOverride', { width: 1440, height: 920, deviceScaleFactor: 1, mobile: false });
  await request('Page.reload', { ignoreCache: true });
  await until(async () => {
    try {
      return await evaluate(`performance.getEntriesByType('navigation')[0]?.type === 'reload'
        && document.querySelectorAll('.diagram [data-bond][data-disulfide=predicted]').length === 1`);
    } catch (error) {
      if (error instanceof Error && /Inspected target navigated or closed|Cannot find context with specified id/.test(error.message)) return false;
      throw error;
    }
  }, 'browser storage restored after reload');
  await click('Export session');
  const saved = (await download(await sessionDownload(directory, until))).toString('utf8');
  const session = JSON.parse(saved);
  assert.equal(session.format, 'MultiAb session');
  assert.ok(session.editor.annotations.disulfides.some(bond => bond.evidence === 'predicted'
    && [bond.left, bond.right].some(endpoint => endpoint.chainPosition === 365)));


  const { abml, ...project } = session.editor;
  session.activeView = 'collection';
  session.groups = [{origin:'parsed',id:'fixture',name:'CrossMab',filename:'crossmab.csv',created:new Date(0).toISOString(),
    rows:[{...project,index:0,id:'CrossMab',source:abml,original:abml,status:'pass',messages:[],warnings:[],classificationReviews:[],statusReasons:[]}]}];
  await dropSession(JSON.stringify(session));
  await until(()=>evaluate("!!document.querySelector('.confirm-dialog[open] :is(.primary,.danger)')"),'session preview');
  await evaluate("document.querySelector('.confirm-dialog[open] :is(.primary,.danger)').click()");
  await until(()=>evaluate("!!document.querySelector('.batch-thumb img')"),'restored row');
  await click('CrossMab');
  await until(() => evaluate(`document.querySelectorAll('.workspace-view[data-active=true] > .editor-app .diagram [data-bond][data-disulfide=predicted]').length === 1`), 'session JSON reopened in batch row');
  assert.deepEqual(await fcBonds(), originalFcBonds);
  await assertBondStyles();
  await click('Back to Batch');
  await until(() => evaluate(`fetch(document.querySelector('.batch-thumb img').src).then(r=>r.text()).then(svg=>svg.includes('data-bond-count="2"'))`), 'batch thumbnail kept both hinge lines');
  await evaluate("document.querySelector('.bd-group .bd-export').open=true");
  await click('Summary Excel (.xlsx)');
  const today = new Date();
  const name = `multiab-summary-${[today.getFullYear(), today.getMonth() + 1, today.getDate()].map(n => String(n).padStart(2, '0')).join('-')}.xlsx`;
  const workbook = await download(name);
  if (process.env.MULTIAB_CROSSMAB_XLSX) await writeFile(process.env.MULTIAB_CROSSMAB_XLSX, workbook);
  const [headers, row] = await readSheet(join(directory, name), 'Summary');
  assert.deepEqual([row[headers.indexOf('ID')], row[headers.indexOf('Status')]], ['CrossMab', 'Passed']);
  assert.equal(row[headers.indexOf('Chains')], 4);
  assert.ok(workbook.includes(Buffer.from('xl/media/')), 'CrossMab sketch embedded');
  console.log('CrossMab browser acceptance passed: real FASTA annotation, domain tracks and selected-domain Cys evidence, one-arm exchange, undo/redo, reload, session reopen, 375 px layout, batch thumbnail and Summary Excel.');
});
