import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { withBrowser } from './local-browser.mjs';
import { loopbackEndpoint, verifySequenceHttp } from './verify-sequence-http.mjs';

const galleryReferences = {
  Dupilumab: symmetric(451, 219, 'd88360969aa77d542c3fc86742ba5dee093a44ea27f556397cc5c35f6b32996b', 'a511572151a3a734b63ef5339a44784b3aeb851f74fedc717adb0f2a2118788e'),
  Abdakibart: symmetric(447, 214, '46811583f30f1e1ba7349666e8eb00157938825d6e8ffd0f66362bdef91dcbe7', '130687f9f8106b395c1c6d429d60926d7e657a9c8e7c1f6e29d94c56f1a30e84'),
  Bimekizumab: symmetric(455, 214, '0e32e7d68e45fd53fd6f5948a12b372db137502489aa0e85bb7bbf1d58b95e15', '665b952cc11253d8c07da14b14bd26a8caf4287c02456bf25054bc64b1758c44'),
  Sonelokimab: [[378, '16a033cf6d4e359f7cc758ce2f3edc02fa561b5e961513d212e52f8471ef133a']],
  Faricimab: [
    [453, 'ba1e9db8bc9a51495f65a3d7370ae7402e8f03a177f7aa8f81736485ceade74a'],
    [214, 'c677851d063181e81c434540e4850c453c5d7adee338fff8262aee500f6a88ab'],
    [463, 'e19cf09b4a1e3ee33bf0d47c5cdd579d4303a8a6864b685462f955fabb0d153a'],
    [213, '357effe3fb142c267cfeadabb12ce43dfe44c790bc20b65ba16eba0da0570c3e'],
  ],
  Glofitamab: [
    [674, 'b030fd2a6f6a90ee20f6e1a3fe3a21f40a54401d9fe2afb8b17c71fd28f98f6f'],
    [449, '036dc8033adaacd3d108f7ec640381ee6b4ad19cdc2142627a9b85269bc9922b'],
    [219, '2d75775aee4d3c816fab48b0697c6047479b79cd3418cf93fd40c9ab266e00d3'],
    [219, '2d75775aee4d3c816fab48b0697c6047479b79cd3418cf93fd40c9ab266e00d3'],
    [232, 'a53764aae5e8c7f7f15d5df75387f753088fdfcef8945e2f09aa1c883cbf4116'],
  ],
  Ivonescimab: [
    [719, 'f604418059c35af13b9cd227c4130067d2d17b60fa8690d5bc7cd196e94f06c2'],
    [719, 'f604418059c35af13b9cd227c4130067d2d17b60fa8690d5bc7cd196e94f06c2'],
    [214, 'd1950121c2bcab186d1d8628b672b63b54d4bf6fd61c8868036323f4b638330f'],
    [214, 'd1950121c2bcab186d1d8628b672b63b54d4bf6fd61c8868036323f4b638330f'],
  ],
  Pumitamig: symmetric(578, 214, 'df5aae190be4be2ceb5818b5c38b82625975086e1b990c597a33dab97fe50ff7', 'd1950121c2bcab186d1d8628b672b63b54d4bf6fd61c8868036323f4b638330f'),
  CVL006: null,
};

function symmetric(heavyLength, lightLength, heavyHash, lightHash) {
  const arm = [[heavyLength, heavyHash], [lightLength, lightHash]];
  return [...arm, ...arm];
}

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
  await request('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  for (const [name, reference] of Object.entries(galleryReferences)) {
    await button(name);
    await until(() => evaluate(`(() => {
      const image = document.querySelector('.gallery-detail img');
      return image?.alt === ${quote(`${name} format`)} && image.naturalWidth > 0;
    })()`), `${name} preview`);
    assert.equal(await source(), original);
    assert.ok(await evaluate(`document.querySelector('.gallery-detail a[href^="https:"]')?.href`));
    if (!reference) assert.match(await evaluate(`document.querySelector('.gallery-detail').textContent`), /Published topology only: 0 of 4/);
    await button('Open in Editor');
    await until(() => evaluate(`document.querySelector('[role=status]')?.textContent.includes(${quote(`Loaded ${name}.`)})`), `${name} loaded`);
    assert.notEqual(await source(), original);
    if (name === 'Faricimab') {
      assert.equal(await evaluate(`Boolean(document.querySelector('.diagram [data-bond][aria-label*="Cys213"][aria-label*="Cys236"]'))`), true);
    }
    if (name === 'Faricimab' || name === 'Glofitamab') {
      const geometry = await evaluate(`(() => {
        const image = document.querySelector('.gallery-detail img');
        const gallery = new DOMParser().parseFromString(decodeURIComponent(image.src.split(',')[1]), 'image/svg+xml');
        const editor = document.querySelector('.diagram svg');
        return [gallery, editor].map(svg => {
          const glyph = (key) => svg.querySelector('[data-node="' + key + '"] [data-glyph=constant]');
          const num = (element, name) => Number(element.getAttribute(name));
          const bondCount = [...svg.querySelectorAll('[data-interaction] > title')].filter(title => title.textContent.includes('disulfide bond(s)')).length;
          const endsOnCL = [['2', 'c1d1'], ['14', 'c2d1']].map(([id, key]) => {
            const point = svg.querySelector('[data-bond="' + id + '"] circle:nth-of-type(2)');
            const cl = glyph(key);
            return point && num(point, 'cx') === num(cl, 'x') + num(cl, 'width') / 2
              && num(point, 'cy') === num(cl, 'y') + num(cl, 'height');
          });
          const aligned = ['c0d8', 'c1d3'].every(key => Boolean(glyph(key))) && num(glyph('c0d8'), 'y') === num(glyph('c1d3'), 'y');
          return { bondCount, endsOnCL, aligned };
        });
      })()`);
      assert.deepEqual(geometry[0], geometry[1]);
      if (name === 'Faricimab') assert.deepEqual(geometry[0], { bondCount: 2, endsOnCL: [true, true], aligned: false });
      else assert.deepEqual(geometry[0], { bondCount: 5, endsOnCL: [null, null], aligned: true });
    }
    await button('Sequences');
    if (reference) {
      await button('Download FASTA');
      const path = join(directory, 'multiab-chains.fasta');
      const downloaded = await until(() => readFile(path, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return false;
      }), `${name} FASTA`);
      assert.doesNotMatch(downloaded, /TEMPLATE|^[A-Z]*X/m);
      const chains = downloaded.trim().split(/^>.*\n/gm).slice(1).map(sequence => sequence.replace(/\s/g, ''));
      const displayed = await evaluate(`[...document.querySelectorAll('.cs-chain')].map(c => [...c.querySelectorAll('.cs-sequence code')].map(n => n.textContent).join(''))`);
      assert.deepEqual(chains, displayed);
      assert.deepEqual(chains.map(sequence => [sequence.length, createHash('sha256').update(sequence).digest('hex')]), reference);
      await unlink(path);
    } else {
      assert.doesNotMatch(await source(), /ASEQ\(/);
      assert.equal(await evaluate(`[...document.querySelectorAll('.cs-toolbar button')].find(button => button.textContent === 'Download FASTA')?.disabled`), true);
      assert.match(await evaluate(`document.querySelector('.cs-warning').textContent`), /Export blocked: unresolved length or sequence/);
    }
    await button('Sequences');
    await button('Undo');
    assert.equal(await source(), original);
  }

  const primaryControl = (scope, name) => `[...document.querySelectorAll(${quote(`${scope} button`)})].find(item => item.textContent.trim() === ${quote(name)})`;
  const moveToPrimary = async (scope, name) => {
    const point = await evaluate(`(() => {
      const item = ${primaryControl(scope, name)};
      item.scrollIntoView({ block: 'nearest' });
      const { x, y, width, height } = item.getBoundingClientRect();
      return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
    })()`);
    await request('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
    return point;
  };
  const luminance = (rgb) => {
    assert.match(rgb, /^rgb\(\d+, \d+, \d+\)$/);
    const channels = rgb.match(/\d+/g).map((channel) => {
      const value = Number(channel) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  const primaryHoverContrast = async (scope, name) => {
    const style = await until(() => evaluate(`(() => {
      const item = ${primaryControl(scope, name)};
      if (!item?.matches('.primary:hover:not(:disabled)')) return false;
      const { backgroundColor, backgroundImage, color } = getComputedStyle(item);
      return { backgroundColor, backgroundImage, color };
    })()`), `${name} hovered`);
    assert.equal(style.backgroundImage, 'none');
    const shades = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => b - a);
    const contrast = (shades[0] + 0.05) / (shades[1] + 0.05);
    assert.ok(contrast >= 4.5, `${name} hover contrast ${contrast.toFixed(2)}:1`);
    return contrast.toFixed(2);
  };
  const hoverGalleryPrimary = async () => {
    await moveToPrimary('.gallery-detail', 'Open in Editor');
    return primaryHoverContrast('.gallery-detail', 'Open in Editor');
  };
  const annotateWithStationaryPointer = async () => {
    const point = await moveToPrimary('dialog', 'Annotate sequences');
    const annotate = await primaryHoverContrast('dialog', 'Annotate sequences');
    await request('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await request('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
    await waitForPreview();
    const load = await primaryHoverContrast('dialog', 'Load into Editor');
    return { annotate, load };
  };
  const lightGallery = await hoverGalleryPrimary();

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
  // Keep the dialog height constrained so its sticky footer stays under the pointer as the preview appears.
  await request('Emulation.setDeviceMetricsOverride', { width: 1480, height: 480, deviceScaleFactor: 1, mobile: false });
  const lightImport = await annotateWithStationaryPointer();
  assert.match(await evaluate("document.querySelector('.sequence-result').textContent"), /Review chain assignment.*Antigen specificity is unconfirmed/);
  assert.equal(await source(), original);
  await button('Cancel');
  await until(() => evaluate("!document.querySelector('dialog')"), 'cancelled dialog');
  await button('Dark theme');
  await until(() => evaluate("document.querySelector('.editor-app').dataset.theme === 'dark'"), 'dark Editor');
  const darkGallery = await hoverGalleryPrimary();
  await button('Start from sequences');
  await upload('﻿>Chain 1\r\nAC\r\nDE\r\n>Chain 2\r\nFGHI\r\n');
  await until(() => evaluate("document.querySelectorAll('.sequence-chains textarea').length === 2"), 'FASTA records');
  const darkImport = await annotateWithStationaryPointer();
  const calls = await evaluate('window.annotationCalls');
  assert.deepEqual(calls, Array(6).fill({ format: 'fasta', text: fasta }));
  await button('Load into Editor');
  await until(() => evaluate("!document.querySelector('dialog')"), 'closed after import');
  assert.equal(await source(), response.molecules[0].abml);
  await button('Undo');
  assert.equal(await source(), original);
  await request('Emulation.clearDeviceMetricsOverride');
  await button('Light theme');
  console.log(`Primary button hover contrast (Annotate / Load with stationary pointer / Gallery): light ${lightImport.annotate} / ${lightImport.load} / ${lightGallery}, dark ${darkImport.annotate} / ${darkImport.load} / ${darkGallery}.`);

  await button('Start from sequences');
  await button('Use Faricimab example');
  const exampleChains = await evaluate(`Array.from(document.querySelectorAll('dialog .sequence-chains li'), row => ({
    name: row.querySelector('input').value,
    sequence: row.querySelector('textarea').value,
  }))`);
  assert.deepEqual(exampleChains.map(({ name }) => name), ['VEGF-HC', 'VEGF-LC', 'ANG2-HC', 'ANG2-LC']);
  assert.deepEqual(exampleChains.map(({ sequence }) => [sequence.length, createHash('sha256').update(sequence).digest('hex')]), galleryReferences.Faricimab);
  assert.equal(await source(), original);
  assert.equal(await evaluate('window.annotationCalls.length'), calls.length);
  await button('Annotate sequences');
  await waitForPreview();
  const exampleFasta = exampleChains.map(({ name, sequence }) => `>${name}\n${sequence}`).join('\n');
  assert.deepEqual(await evaluate('window.annotationCalls.at(-1)'), { format: 'fasta', text: exampleFasta });
  await button('Cancel');
  console.log('Faricimab example passed: four reference chains and matching annotation FASTA.');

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
  console.log('Editor acceptance passed: Gallery entries, chain input and FASTA parity, failed requests preserve the document, and undo restores it.');
});
