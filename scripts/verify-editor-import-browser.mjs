import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { sessionDownload, withBrowser } from './local-browser.mjs';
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
  CVL006: symmetric(452,335,'001fa6ba020421633c278f8c83418eb79b63a05da4c7a4109fe27bfe94dbbebe','2aeafd0e7e9341b440c66894861556e97749d315cc57d3e881f4a6cf0bc0bf91'),
};

function symmetric(heavyLength, lightLength, heavyHash, lightHash) {
  const arm = [[heavyLength, heavyHash], [lightLength, lightHash]];
  return [...arm, ...arm];
}

const galleryEndpoint = loopbackEndpoint(process.env.MULTIAB_GALLERY_TEST_URL ?? 'http://127.0.0.1:8274/v1/annotate');
const galleryAntigens = {
  Dupilumab: ['IL-4Rα'], Abdakibart: ['IL-1β'], Bimekizumab: ['IL-17A/F'], Sonelokimab: ['IL-17F', 'Albumin', 'IL-17A/F'],
  Faricimab: ['VEGF-A', 'Ang-2'], Glofitamab: ['CD20', 'CD3ε'], Ivonescimab: ['VEGF-A', 'PD-1'], Pumitamig: ['VEGF-A', 'PD-L1'],
  CVL006: ['VEGF', 'PD-L1'],
};
const galleryBonds = {
  Dupilumab: [0, 0, 4], Abdakibart: [0, 0, 4], Bimekizumab: [0, 0, 4], Sonelokimab: [0, 0, 0],
  Faricimab: [0, 2, 3], Glofitamab: [0, 2, 4], Ivonescimab: [0, 0, 4], Pumitamig: [0, 0, 4], CVL006: [0, 0, 4],
};

const response = { molecules: [{
  id: 'Synthetic fixture', abml: 'X(1)[LENGTH:4]|X(2)[LENGTH:4]',
  domain_sequences: { '1': 'ACDE', '2': 'FGHI' },
  pending: ['Stoichiometry is not inferred', 'Review chain assignment'],
  warnings: [{ code: 'fab_pairing', message: 'Review chain assignment' }],
  specificity_note: 'Antigen specificity is unconfirmed.',
}] };
const fasta = '>Chain 1\nACDE\n>Chain 2\nFGHI';

await withBrowser(async ({ base, directory, evaluate, request, until }) => {
  await request('Emulation.setFocusEmulationEnabled', { enabled: true });
  const quote = JSON.stringify;
  const button = async (name) => {
    await until(() => evaluate(`(() => {
      const label = ${quote(name)};
      const element = [...document.querySelectorAll('button')].find((item) => item.offsetWidth && !item.disabled && !item.closest('fieldset[disabled]') && (item.textContent.trim() === label || item.getAttribute('aria-label') === label));
      if (!element) return false;
      element.click();
      return true;
    })()`), name);
    if (name === 'Load into Editor' || name === '载入编辑器') {
      await until(() => evaluate(`!document.querySelector('.sequence-dialog')`), 'sequence import dialog unmounted');
    }
  };
  const source = () => evaluate("document.querySelector('textarea.source').value");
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
  const waitForAlert = (message) => until(() => evaluate(`[...document.querySelectorAll('dialog [role=alert]')].some(el => el.textContent.includes(${quote(message)}))`), message);
  const waitForPreview = () => until(() => evaluate(`document.querySelector('dialog .structure-preview')?.naturalWidth > 0`), 'annotation diagram');
  const storedNumbering = () => evaluate(`JSON.parse(localStorage.getItem('multiab.editor.v1')).domainAnnotations`);
  const canvasMutations = selector => evaluate(`document.querySelector(${quote(`.diagram [data-node="${selector}"]`)})?.dataset.domainMutations ?? ''`);
  const downloadProject = async () => {
    await button('Export session');
    const path = join(directory, await sessionDownload(directory, until));
    const svg = await until(() => readFile(path, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    }), 'session JSON');
    await unlink(path);
    return svg;
  };
  const reopenProject = async svg => { await evaluate(`(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([${quote(svg)}], 'project.json', { type: 'application/json' }));
    document.querySelector('.viewport').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
  })()`);
    await until(()=>evaluate("!!document.querySelector('.confirm-dialog[open] :is(.primary,.danger)')"),'session preview');
    await evaluate("document.querySelector('.confirm-dialog[open] :is(.primary,.danger)').click()");
  };
  const luminance = (rgb) => {
    assert.match(rgb, /^rgb\(\d+, \d+, \d+\)$/);
    const channels = rgb.match(/\d+/g).map((channel) => {
      const value = Number(channel) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };

  await request('Page.navigate', { url: base.href });
  await until(() => evaluate(`Boolean(document.querySelector('[aria-label="AbML source"]'))`), 'editor ready');
  const original = await source();
  if (process.argv.includes('--same-origin')) {
    await button('Start from sequences');
    assert.equal(await evaluate("document.querySelector('dialog input[type=url]').value"), base.origin + '/v1/annotate');
    await upload(fasta);
    await until(() => evaluate("document.querySelectorAll('.sequence-chains textarea').length === 2"), 'FASTA records');
    await button('Annotate sequences');
    await waitForPreview();
    await button('Load into Editor');
    assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1')).sequences.map(s => s.value)"), ['ACDE', 'FGHI']);
    console.log('Default same-origin import passed at ' + base.origin);
    return;
  }
  if (process.argv.includes('--symmetric-igg-only')) {
    // docs/feature-map.md#对称-fc-序列导入
    const fixtures = [
      {
        name: 'IgG', chains: [['HC', 'ACDE'], ['LC', 'FGHI']],
        half: 'VH(1:6)-CH1(2:7)-H(3)-CH2(4)-CH3(5)|VL(6:1)-CL(7:2)',
        full: 'VH(1:6)-CH1(2:7)-H(3:10){2}-CH2(4)-CH3(5)|VL(6:1)-CL(7:2)|VH(8:13)-CH1(9:14)-H(10:3){2}-CH2(11)-CH3(12)|VL(13:8)-CL(14:9)',
      }, {
        name: 'scFv-Fc', chains: [['Fusion', 'KLMN']],
        half: 'VH(1:3)-L(2)-VL(3:1)-H(4)-CH2(5)-CH3(6)',
        full: 'VH(1:3)-L(2)-VL(3:1)-H(4:10){2}-CH2(5)-CH3(6)|VH(7:9)-L(8)-VL(9:7)-H(10:4){2}-CH2(11)-CH3(12)',
        failOnce: true,
      }, {
        name: 'IgG-scFv', chains: [['Fusion HC', 'ACDEKLMN'], ['LC', 'FGHI']],
        half: 'VH(1:6)-CH1(2:7)-H(3)-CH2(4)-CH3(5)-L(8)-VH(9:11)-L(10)-VL(11:9)|VL(6:1)-CL(7:2)',
        full: 'VH(1:6)-CH1(2:7)-H(3:14){2}-CH2(4)-CH3(5)-L(8)-VH(9:11)-L(10)-VL(11:9)|VL(6:1)-CL(7:2)|VH(12:17)-CH1(13:18)-H(14:3){2}-CH2(15)-CH3(16)-L(19)-VH(20:22)-L(21)-VL(22:20)|VL(17:12)-CL(18:13)',
      },
    ];
    const expectRows = (count) => until(() => evaluate(`document.querySelectorAll('.sequence-chains textarea').length === ${count}`),
      `${count} explicit chain records`);
    const setupResponse = ({ name, chains, half, full, failOnce }) => evaluate(`(() => {
      window.symmetricFcCalls = [];
      let fail = ${quote(Boolean(failOnce))};
      window.fetch = async (_url, { body }) => {
        const { text } = JSON.parse(body);
        window.symmetricFcCalls.push(text);
        const assembly = (text.match(/^>/gm).length === ${2 * chains.length});
        const abml = assembly && !fail ? ${quote(full ?? half)} : ${quote(half)};
        if (assembly) fail = false;
        return Response.json({ molecules: [{ id: ${quote(name)}, abml, pending: [], specificity_note: '' }] });
      };
    })()`);
    const startPreview = async (fixture, language = 'en') => {
      await setupResponse(fixture);
      await button(language === 'zh' ? '从序列开始' : 'Start from sequences');
      await upload(fixture.chains.map(([name, sequence]) => `>${name}\n${sequence}*`).join('\n'));
      await expectRows(fixture.chains.length);
      await button(language === 'zh' ? '注释序列' : 'Annotate sequences');
      await waitForPreview();
      assert.equal(await source(), original);
    };
    for (const fixture of fixtures) {
      const { name, chains, full, failOnce } = fixture;
      await startPreview(fixture);
      const label = `Assemble symmetric Fc (${chains.length} → ${2 * chains.length} chains)`;
      const requested = chains.map(([chain, sequence]) => `>${chain}\n${sequence}`);
      const assembled = [...requested, ...chains.map(([chain, sequence]) => `>${chain} (copy 2)\n${sequence}`)].join('\n');
      await button(label);
      if (failOnce) {
        await waitForAlert('The sequence service returned 1 chain. Expected 2 chains after assembly.');
        await expectRows(chains.length);
        assert.equal(await source(), original);
        await button(label);
      }
      await expectRows(2 * chains.length);
      assert.deepEqual(await evaluate('window.symmetricFcCalls'), [requested.join('\n'), ...(failOnce ? [assembled] : []), assembled], name);
      assert.equal(await source(), original);
      assert.doesNotMatch(await evaluate("document.querySelector('.sequence-result').textContent"), /Assemble symmetric Fc/);
      await button('Load into Editor');
      assert.equal(await source(), full);
      await button('Undo');
      assert.equal(await source(), original);
    }

    await startPreview({ name: 'Single KiH Fc', chains: [['Fusion', 'KLMN']], half: 'X(1)-H(2)-CH2(3)-CH3>(4)' });
    assert.match(await evaluate("document.querySelector('.sequence-result').textContent"), /Add the complementary Fc chain/);
    assert.doesNotMatch(await evaluate("document.querySelector('.sequence-result').textContent"), /Assemble symmetric Fc/);
    assert.equal(await evaluate('window.symmetricFcCalls.length'), 1);
    await button('Cancel');
  await evaluate("document.querySelector('.confirm-dialog[open] .danger')?.click()");
    assert.equal(await source(), original);
    await until(() => evaluate("!document.querySelector('.sequence-dialog')"), 'import closed');
    await request('Emulation.setDeviceMetricsOverride', { width: 320, height: 720, deviceScaleFactor: 1, mobile: false });
    await button('Switch to Chinese');
    await startPreview({ ...fixtures[1], failOnce: false }, 'zh');
    await until(() => evaluate("document.querySelector('.sequence-dialog').lang === 'zh'"), 'Chinese import dialog');
    assert.match(await evaluate("document.querySelector('.sequence-result').textContent"), /组装对称 Fc（1 → 2 条链）/);
    assert.equal(await evaluate(`(() => {
      const dialog = document.querySelector('.sequence-dialog');
      return dialog.scrollWidth <= dialog.clientWidth;
    })()`), true, 'the dialog fits a narrow screen');
    const shades = await evaluate(`[
      getComputedStyle(document.querySelector('.sequence-result .hint')).color,
      getComputedStyle(document.querySelector('.sequence-dialog')).backgroundColor
    ]`);
    const [bright, dim] = shades.map(luminance).sort((left, right) => right - left);
    assert.ok((bright + 0.05) / (dim + 0.05) >= 4.5, 'preview text meets AA contrast');
    await button('取消');
    await evaluate("document.querySelector('.confirm-dialog[open] .danger').click()");
    await until(() => evaluate("!document.querySelector('.sequence-dialog')"), 'Chinese import closed');
    await button('从序列开始');
    assert.equal(await evaluate("document.querySelector('.sequence-dialog').lang"), 'zh');
    await button('取消');
    await button('切换至 English');
    await request('Emulation.clearDeviceMetricsOverride');
    console.log('Symmetric Fc import verified for IgG, scFv-Fc and IgG-scFv, including retry, undo, heterodimer guidance and Chinese on a narrow layout.');
    return;
  }
  // docs/feature-map.md#inspector-参考依据
  const project = () => evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1'))");
  const beforeCL = await project();
  await evaluate(`(() => {
    window.originalFetch = window.fetch.bind(window);
    window.fetch = (_,options) => window.originalFetch(${quote(galleryEndpoint)},options);
    document.querySelector('.chain-list li:nth-child(2) .domain-chip:nth-child(2)').click();
  })()`);
  await button('λ · IGLC2');
  await until(async () => (await project()).domainMetadata[7].lightType === 'lambda', 'CL template replacement');
  const changed = await project();
  assert.deepEqual(changed.sequences.filter(r => r.id !== 7), beforeCL.sequences.filter(r => r.id !== 7));
  assert.equal(changed.sequences.find(r => r.id === 7).value.length, 106);
  assert.equal(changed.domainAnnotations.find(r => r.domain_id === 7).eu.reference, 'P0DOY2');
  assert.equal(changed.annotations.disulfides.length, 4);
  await evaluate('window.fetch = () => Promise.reject(new TypeError("offline"))');
  await button('κ · IGKC');
  await until(() => evaluate("document.querySelector('.bottom-panel-tools').textContent.includes('light chain')"), 'failed CL replacement');
  assert.deepEqual(await project(), changed);
  await evaluate('window.fetch = window.originalFetch');
  await button('Undo');
  assert.deepEqual((await project()).sequences, beforeCL.sequences);

  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.source-panel [role=tab]'), (tab) => tab.textContent)`), ['Chains', 'Library', 'Gallery']);
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.inspector [role=tab]'), (tab) => tab.textContent)`), ['Info', 'Modification']);
  await evaluate(`(() => {
    const fetch = window.fetch.bind(window);
    window.galleryCalls = [];
    window.fetch = (url, options) => {
      if (String(url) !== location.origin + '/v1/annotate') return fetch(url, options);
      window.galleryCalls.push(JSON.parse(options.body));
      return fetch(${quote(galleryEndpoint)}, options);
    };
  })()`);
  await button('Library');
  await evaluate(`document.querySelector('[data-tab=library]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));`);
  await until(() => evaluate(`document.activeElement?.dataset.tab === 'gallery' && document.activeElement.getAttribute('aria-selected') === 'true'`), 'gallery keyboard navigation');
  await request('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
  const selectReference = async name => {
    await setField('.gallery-panel input[type=search]', name);
    await until(() => evaluate(`document.querySelector('.gallery-pick strong')?.textContent === ${quote(name)}`), name);
    await evaluate("document.querySelector('.gallery-panel .icon-button').click()");
  };
  await selectReference('Dupilumab');
  assert.equal(await evaluate('window.galleryCalls.length'), 0);
  const svgBonds = `(svg) => ['[data-disulfide=annotated]', '[data-disulfide=predicted]', '[data-disulfide=canonical]']
    .map(selector => [...svg.querySelectorAll(selector)].flatMap(group => [...group.querySelectorAll('[data-bond-line]')].map(() => group.dataset.interaction)))`;
  const editorBonds = () => evaluate(`(${svgBonds})(document.querySelector('.diagram svg'))`);
  const originalSnapshot = await evaluate(`localStorage.getItem('multiab.editor.v1')`);
  for (const [name, reference] of Object.entries(galleryReferences)) {
    const beforeGallery = await evaluate('window.galleryCalls.length');
    await button('Gallery');
    if (name !== 'Dupilumab') await selectReference(name);
    await until(() => evaluate(`(() => {
      const image = document.querySelector('.gallery-detail img');
      return image?.alt === ${quote(`${name} format`)} && image.naturalWidth > 0;
    })()`), `${name} preview`);
    assert.equal(await source(), original);
    assert.equal(await evaluate("document.querySelector('.gallery-detail img').getBoundingClientRect().height"), 156);
    assert.ok(await evaluate(`document.querySelector('.gallery-detail a[href^="https:"]')?.href`));

    const previewImage = await evaluate("fetch(document.querySelector('.gallery-detail img').src).then(r=>r.text())");
    await button('Open in Editor');
    await until(() => evaluate(`document.querySelector('[role=status]')?.textContent.includes(${quote(`Loaded ${name}.`)})`), `${name} loaded`);
    assert.notEqual(await evaluate(`localStorage.getItem('multiab.editor.v1')`), originalSnapshot);
    assert.doesNotMatch(await evaluate(`document.querySelector('.diagram svg').textContent`), /Cys\d+/);
    assert.equal(await evaluate("document.querySelectorAll('.diagram [data-bond-line][stroke-dasharray]').length"), 0, name);
    assert.equal(await evaluate("document.querySelectorAll('.diagram svg title').length"), 0);    const bonds = await editorBonds();
    assert.deepEqual(bonds.map(group => group.length), galleryBonds[name], `${name} rendered bonds`);
    assert.deepEqual(await evaluate(`(() => {
      const image = document.querySelector('.gallery-detail img');
      const svg = new DOMParser().parseFromString(${quote(previewImage)}, 'image/svg+xml');
      return (${svgBonds})(svg);
    })()`), bonds, `${name} Gallery preview matches the Editor`);
    if (galleryBonds[name][2]) {
      await button('Info');
      await button('Chains');
      const evidence = await evaluate(`(() => {
        const bond = document.querySelector('.diagram [data-disulfide="canonical"]');
        const [, chain, index] = /^c(\\d+)d(\\d+)$/.exec(bond.dataset.interaction.split(':')[0]);
        document.querySelectorAll('.chain-list > li')[Number(chain)].querySelectorAll('.domain-chip')[Number(index)].click();
        return bond.querySelector('[data-bond-line]').getAttribute('stroke-dasharray');
      })()`);
      assert.equal(evidence, null, `${name} canonical bonds are solid`);
      await until(() => evaluate(`!!document.querySelector('.diagram [data-hint*="canonical bond"]') && !document.querySelector('.annotations')?.textContent.includes('Canonical · confirmed')`), `${name} confirmed domain evidence`);
      await button('Gallery');
    }
    if (name === 'Sonelokimab') assert.equal((await source()).split('\n')[0].match(/VHH/g)?.length, 3);
    if (name === 'Pumitamig') {
      const copies = (await project()).domainAnnotations.filter(r => r.domain_type === 'VHH');
      assert.equal(copies.length, 2);
      for (const copy of copies) {
        assert.deepEqual(['hmm_species', 'v_species', 'j_species'].map(k => copy.germline[k]), ['alpaca', 'alpaca', 'alpaca']);
        assert.deepEqual(copy.classification_review, { current: 'VHH', alternate: 'VH', rule: 'alpaca' });
      }
    }
    if (name === 'Ivonescimab') {
      for (const chain of [0, 1]) {
        const ys = await evaluate(`[6,8].map(j => document.querySelector('.diagram [data-node="c${chain}d'+j+'"] [data-glyph]').getBoundingClientRect().y)`);
        assert.ok(Math.abs(ys[0] - ys[1]) < 1, 'paired C-terminal scFv folds at equal height');
      }
      assert.deepEqual((await project()).sequences.filter(r => [10, 20].includes(r.id)).map(r => r.value), ['R','R']);
    }
    if (name === 'Ivonescimab') assert.equal((await source()).split('\n')[0].match(/VH/g)?.length, 4);
    const annotated = (await source()).replace(/\[ANTI:[^\]]*\]/g, '');
    assert.equal(await evaluate("document.querySelector('.toolbar-name-input').value"), name);
    assert.equal(await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1')).specificityDisplay"), 'antigen');
    assert.deepEqual(await evaluate(`[...new Set([...document.querySelectorAll('.diagram [data-specificity-antigen]')]
      .map(node => node.dataset.specificityAntigen))].sort()`), galleryAntigens[name].slice().sort(), `${name} antigen names`);
    if (['Dupilumab', 'Abdakibart'].includes(name)) {
      assert.equal(await evaluate(`document.querySelectorAll('.diagram [data-mutation-label="S228P"]').length`), 2);
      assert.equal(await evaluate(`document.querySelectorAll('.diagram [data-mutation-key] [data-mutation-label="S228P"]').length`), 0);
    }
    const callsBeforeExport = await evaluate('window.galleryCalls.length');
    assert.equal(callsBeforeExport, beforeGallery);
    let galleryRequest;
    await button('Sequences');
    {
      if (name === 'Faricimab') {
        await until(() => evaluate(`document.querySelector('.cs-chain') && document.body.textContent.includes('H(10) → CH1(15) · EPKSC')`), 'verified upper hinge transfer');
      }
      await button('Download FASTA');
      const path = join(directory, `${name}-chains.fasta`);
      const downloaded = await until(() => readFile(path, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return false;
      }), `${name} FASTA`);
      assert.doesNotMatch(downloaded, /TEMPLATE|^[A-Z]*X/m);
      const chains = downloaded.trim().split(/^>.*\n/gm).slice(1).map(sequence => sequence.replace(/\s/g, ''));
      const displayed = await evaluate(`[...document.querySelectorAll('.cs-chain')].map(c => [...c.querySelectorAll('.cs-sequence code')].map(n => n.textContent).join(''))`);
      assert.deepEqual(chains, displayed);
      galleryRequest = { format: 'fasta', text: chains.map((seq, i) => `>${name === "Faricimab" ? ["VEGF-HC","VEGF-LC","ANG2-HC","ANG2-LC"][i] : "Chain-" + (i+1)}\n${seq}`).join('\n') };
      assert.deepEqual(chains.map(sequence => [sequence.length, createHash('sha256').update(sequence).digest('hex')]), reference);
      await unlink(path);
    }
    await button('Sequences');
    if (name === 'Dupilumab') {
      assert.equal(await evaluate("document.querySelector('.toast-action')?.textContent"), 'Undo');
      await evaluate("document.querySelector('.toast-action').click()");
    } else {
      await button('Undo');
    }
    assert.equal(await source(), original);
    assert.equal(await evaluate('window.galleryCalls.length'), callsBeforeExport);
    {
      await button('Start from sequences');
      await upload(galleryRequest.text);
      await button('Annotate sequences');
      await waitForPreview();
      assert.deepEqual(await evaluate('window.galleryCalls.at(-1)'), galleryRequest);
      await button('Load into Editor');
      assert.equal(await source(), annotated, `${name} sequence import matches Gallery AbML`);
      assert.deepEqual(await editorBonds(), bonds, `${name} sequence import matches Gallery bonds`);
      if (name === 'Sonelokimab' || name === 'Bimekizumab') {
        await button('Modification');
        assert.equal(await evaluate("!!document.querySelector('[data-fc-action]')"), name === 'Bimekizumab');
      }
      if (name === 'Dupilumab') {
        await button('Modification');
        const pe = `document.querySelector('[data-fc-action="IgG4-PE"]')`;
        await until(() => evaluate(`${pe}?.closest('li').textContent.includes('S228P')`), 'imported hinge bound');
        for (const combo of ['IgG4-PE', 'IgG4-PAA', 'SPLE-PG', 'PAA-PG']) {
          const row = await evaluate(`document.querySelector('[data-fc-action="${combo}"]').closest('li').textContent`);
          assert.match(row, /Present.*S228P/);
          assert.doesNotMatch(row, /Imported|Revert/);
        }
        const sequences = () => evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1')).sequences");
        const prior = await sequences();
        await evaluate(`${pe}.click()`);
        await until(() => evaluate(`${pe}?.textContent === 'Remove addition' && !${pe}.disabled`), 'completion preserves both imported hinges');
        assert.notDeepEqual(await sequences(), prior);
        const mixedCard = `document.querySelector('.applied-mutations [data-mutation="IgG4-PE"]')`;
        assert.match(await evaluate(`${mixedCard}.textContent`), /Initial.*Added in editor.*Revert/);
        await evaluate(`${mixedCard}.querySelector(':scope > .row button').click()`);
        await evaluate("document.querySelector('.mutation-scope button:last-of-type').click()");

        assert.deepEqual(await sequences(), prior);
        await button('Undo');
        await button('Undo');
      }
      if (name === 'Faricimab') {
        await button('Undo');
        await button('Start from sequences');
        const rows = galleryRequest.text.split(/^>/m).slice(1).map(record => record.trimEnd().split('\n'));
        for (let index = 0; index < rows.length; index++) {
          if (index > 0) await button('Add chain');
          const [chain, ...lines] = rows[index];
          await setField(`dialog .sequence-chains > li:nth-child(${index + 1}) .field input`, chain);
          await setField(`dialog [aria-label="Chain ${index + 1} sequence"]`, lines.join(''));
        }
        await button('Annotate sequences');
        await waitForPreview();
        assert.deepEqual(await evaluate('window.galleryCalls.at(-1)'), galleryRequest);
        await button('Load into Editor');
        assert.equal(await source(), annotated, 'Faricimab manual entry matches Gallery and FASTA');
        assert.deepEqual(await editorBonds(), bonds);
        await button('Modification');
        for (const id of ['LALAPG', 'IHH-AAA', 'KiH', 'KiH disulfide']) {
          const cards = await evaluate(`Array.from(document.querySelectorAll('.applied-mutations [data-mutation="' + ${quote(id)} + '"]'), el => el.textContent)`);
          assert.equal(cards.length, 1, id);
          assert.match(cards[0], /Initial.*Chain 1.*Chain 3.*Revert/);
          assert.doesNotMatch(cards[0], /Partner|Restore reference/);
        }
        await evaluate(`document.querySelector('.applied-mutations [data-mutation="IHH-AAA"] > .row button').click()`);
        assert.equal(await evaluate("document.querySelectorAll('.mutation-scope button').length"), 7);
        await evaluate("document.querySelectorAll('.mutation-scope button')[6].focus()");
        await until(async () => await evaluate("document.querySelector('.mutation-preview').textContent.includes('Chain 3')"), 'pair preview');
        const preview = await evaluate("document.querySelector('.mutation-preview').textContent");
        assert.match(preview, /Chain 1.*A253.*Chain 3.*A253/s);
        assert.doesNotMatch(preview, /ASEQ/);
        await evaluate("document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
        assert.equal(await source(), annotated);
        const action = preset => `document.querySelector('[data-fc-action="' + ${quote(preset)} + '"]')`;
        const presetLabel = preset => evaluate(`${action(preset)}?.textContent.trim()`);
        const clickPreset = async (preset, label) => {
          assert.equal(await presetLabel(preset), label);
          await evaluate(`(() => { const group = ${action(preset)}.closest('details'); if (!group.open) group.querySelector('summary').click(); })()`);
          await evaluate(`${action(preset)}.click()`);

        };
        const aseq = async () => evaluate("(JSON.parse(localStorage.getItem('multiab.editor.v1'))?.sequences ?? []).map(({ id, value }) => `ASEQ(${id})=${value};`)");
        assert.doesNotMatch(annotated, /ASEQ\(/);
        const baseline = await aseq();
        await clickPreset('KiH disulfide', 'Revert pair');
        assert.equal((await editorBonds()).flat().length, bonds.flat().length - 1);
        await clickPreset('KiH disulfide', 'Apply pair');
        assert.equal(await evaluate(`document.querySelectorAll('.diagram [data-disulfide="declared"] [data-bond-line][stroke-dasharray]').length`), 0);
        assert.deepEqual(await aseq(), baseline);
        await button('Undo');
        await button('Undo');
        assert.equal(await source(), annotated);

        const rfControl = action('RF');
        assert.equal(await evaluate(`${rfControl}.disabled`), true);
        assert.match(await evaluate(`${rfControl}.closest('li').querySelector('[data-blocked]').textContent`),
          /EU 435.*IHH-AAA.*RF.*Remove the existing modification first/);
        assert.deepEqual(await aseq(), baseline);
        await clickPreset('IHH-AAA', 'Revert all');
        assert.notDeepEqual(await aseq(), baseline);
        assert.equal(await evaluate(`${rfControl}.disabled`), false);
        await button('Undo');
        assert.equal(await source(), annotated);
        await clickPreset('K447del', 'Apply all');
        const clipped = await aseq();
        assert.deepEqual(clipped, baseline.map(line => line.replace(/GK;$/, 'G;')));
        await button('Undo');
        assert.equal(await source(), annotated);

        const clippedFasta = galleryRequest.text.split('\n').map((line, index, lines) =>
          index > 0 && lines[index - 1].endsWith('-HC') ? line.replace(/GK$/, 'G') : line).join('\n');
        assert.notEqual(clippedFasta, galleryRequest.text);
        await button('Start from sequences');
        await upload(clippedFasta);
        await button('Annotate sequences');
        await waitForPreview();
        await button('Load into Editor');
        assert.match(await source(), /NOTE:K447del/);
        const suppliedChains = () => evaluate(`[...document.querySelectorAll('.cs-chain')].map(chain => [...chain.querySelectorAll('.cs-sequence code')].map(domain => domain.textContent).join(''))`);
        const fastaChains = text => text.split('\n').filter(line => !line.startsWith('>'));
        await button('Sequences');
        assert.deepEqual(await suppliedChains(), fastaChains(clippedFasta));
        await clickPreset('K447del', 'Revert all');
        assert.deepEqual(await suppliedChains(), fastaChains(galleryRequest.text), 'Reverting imported K447del restores both terminal lysines');
        await button('Sequences');
        await button('Undo');
        await button('Undo');
        assert.equal(await source(), annotated);
        console.log('Faricimab Fc acceptance passed: imported KiH bond, IHH-AAA, RF mutual exclusion and K447del apply/reimport/revert.');
      }
      if (name === 'Pumitamig' || name === 'Ivonescimab') {
        const restoring = name === 'Pumitamig';
        const aseq = async () => evaluate("(JSON.parse(localStorage.getItem('multiab.editor.v1'))?.sequences ?? []).map(({ id, value }) => `ASEQ(${id})=${value};`)");
        const baseline = await aseq();
        const ch3s = [...annotated.split('\n')[0].matchAll(/CH3\*?\((\d+)/g)].map((match) => match[1]);
        assert.equal(ch3s.length, 2);
        const expected = baseline.map((line) => ch3s.some((id) => line.startsWith(`ASEQ(${id})=`))
          ? line.replace(restoring ? /G;$/ : /GK;$/, restoring ? 'GK;' : 'G;') : line);
        assert.equal(expected.filter((line, index) => line !== baseline[index]).length, 2);
        await button('Modification');
        assert.equal(await evaluate(`document.querySelector('[data-fc-action="K447del"]')?.textContent.trim()`),
          restoring ? 'Revert all' : 'Apply all');
        await evaluate(`(() => { const group = document.querySelector('[data-fc-action="K447del"]').closest('details'); if (!group.open) group.querySelector('summary').click(); })()`);
        await evaluate(`document.querySelector('[data-fc-action="K447del"]').click()`);

        assert.deepEqual(await aseq(), expected, `${name}: only the two internal CH3 ASEQs change`);
        await button('Undo');
        assert.equal(await source(), annotated);
        console.log(`${name} K447del acceptance passed: both internal CH3 tails, downstream ASEQ and Undo.`);
      }
      if (name === 'Bimekizumab') {
        const records = galleryRequest.text.split('\n');
        for (const line of [3, 7]) {
          assert.match(records[line], /C$/);
          records[line] = records[line].replace(/C$/, 'S');
        }
        const result = await fetch(galleryEndpoint, {
          method: 'POST', headers: { 'content-type': 'application/json' }, redirect: 'error',
          signal: AbortSignal.timeout(30_000), body: JSON.stringify({ format: 'fasta', text: records.join('\n') }),
        });
        assert.equal(result.status, 200);
        const { molecules: [molecule] } = await result.json();
        assert.equal(molecule.structure_annotations.disulfides.length, 2, 'Only the hinge bonds remain');
        assert.ok(molecule.structure_annotations.disulfides.every(({ evidence }) => evidence === 'canonical'));
        assert.deepEqual(molecule.pending.filter(message => message.includes('Fab disulfide requires review')), [
          'Chain-1 / Chain-2: Fab disulfide requires review; local cysteine evidence is incomplete.',
          'Chain-3 / Chain-4: Fab disulfide requires review; local cysteine evidence is incomplete.',
        ]);
      }
      console.log(`${name}: matching Gallery and import topology, ${bonds.flat().length} rendered disulfides and verified FASTA.`);
      await button('Undo');
      assert.equal(await source(), original);
    }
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
  await button('Gallery');
  await selectReference('CVL006');
  await until(() => evaluate("document.querySelector('dialog[open] .primary:not(:disabled)') && document.querySelector('dialog[open] img')?.naturalWidth > 0"), 'CVL006 detail ready');
  const lightGallery = await hoverGalleryPrimary();
  await button('Close details');

  await evaluate(`(() => {
    const fallback = window.fetch.bind(window);
    const fixture = ${quote(response)};
    window.annotationCalls = [];
    window.annotationMode = 'single';
    window.fetch = async (url, options) => {
      if (String(url) !== location.origin + '/v1/annotate') return fallback(url, options);
      if (window.annotationMode === 'hold') return new Promise(resolve => {
        window.heldSignal = options.signal;
        window.releaseHeld = () => resolve(Response.json(fixture));
      });
      window.annotationCalls.push(JSON.parse(options.body));
      if (window.annotationMode === 'decode-error') return { ok: true, json() { throw new TypeError('Response decoding failed'); } };
      if (window.annotationMode === 'network-error') throw new TypeError('Network error');
      if (window.annotationMode === 'timeout') throw new DOMException('Timed out', 'TimeoutError');
      if (window.annotationMode === 'multiple') return Response.json({ molecules: [...fixture.molecules, ...fixture.molecules] });
      if (window.annotationMode === 'invalid') return Response.json({ molecules: [{ ...fixture.molecules[0], abml: 'BROKEN' }] });
      if (window.annotationMode === 'clean') return Response.json({ molecules: [{ ...fixture.molecules[0], warnings: [] }] });
      if (window.annotationMode === 'partial' || window.annotationMode === 'unreadable-numbering') {
        const domain_annotations = window.annotationMode === 'partial' ? [
          { domain_id: 7, domain_type: 'CL', eu: {} }, { domain_id: 8, domain_type: 'H' }, { domain_id: 8, domain_type: 'H' }, {},
        ] : {};
        return Response.json({ molecules: [{ ...fixture.molecules[0], domain_annotations }] });
      }
      return Response.json(fixture);
    };
  })()`);
  await button('Start from sequences');
  const paste = text => evaluate(`(() => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', ${quote(text)});
    document.querySelector('.sequence-import-dialog textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  })()`);
  await paste('>A\nACDE\n>B\nFGHI');
  await until(() => evaluate("document.querySelector('.sequence-import-dialog textarea[aria-label=\"Chain 2 sequence\"]')?.value === 'FGHI'"), 'split pasted FASTA');
  await evaluate("document.querySelector('.sequence-import-dialog textarea').focus()");
  await paste('>C\nGGG');
  await until(()=>evaluate("!!document.querySelector('.confirm-dialog[open]')"),'FASTA replace confirmation');
  await evaluate("document.querySelector('.confirm-dialog footer button').click()");
  await until(()=>evaluate("document.activeElement===document.querySelector('.sequence-import-dialog textarea')"),'return to FASTA input');
  assert.equal(await evaluate("document.querySelector('.sequence-import-dialog textarea').value"),'ACDE');
  await paste('>A\nACDE\n>B\nFGHI');
  await until(()=>evaluate("!!document.querySelector('.confirm-dialog[open]')"),'confirm replacement');
  await evaluate("document.querySelector('.confirm-dialog :is(.primary,.danger)').click()");
  await paste('>A\nACDE\n>A\nFGHI');
  assert.equal(await evaluate("document.querySelector('.sequence-import-dialog textarea').value"), 'ACDE');
  await evaluate("window.annotationMode = 'hold'");
  await button('Annotate sequences');
  await until(() => evaluate('!!window.heldSignal'), 'annotation request started');
  await button('Stop annotation');
  assert.equal(await evaluate('window.heldSignal.aborted'), true);
  await evaluate("window.releaseHeld(); window.annotationMode = 'single'");
  await waitForAlert('Stopped waiting');
  assert.equal(await evaluate("document.querySelector('.sequence-import-dialog textarea').value"), 'ACDE');
  await button('Cancel');
  await evaluate("document.querySelector('.confirm-dialog[open] .danger')?.click()");
  await until(() => evaluate("!document.querySelector('.sequence-import-dialog')"), "closed after stopping");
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

  for (const [mode, message] of [['decode-error', 'Response decoding failed'], ['network-error', 'Could not reach'], ['timeout', 'timed out'], ['multiple', 'exactly one molecule'], ['invalid', 'invalid AbML']]) {
    await evaluate(`window.annotationMode = ${quote(mode)}`);
    await button('Annotate sequences');
    await waitForAlert(message);
    assert.equal(await source(), original);
  }
  await evaluate("window.annotationMode = 'single'");
  // Keep the dialog height constrained so its sticky footer stays under the pointer as the preview appears.
  await request('Emulation.setDeviceMetricsOverride', { width: 1480, height: 480, deviceScaleFactor: 1, mobile: false });
  const lightImport = await annotateWithStationaryPointer();
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.sequence-result ul li')].map(node => node.textContent)"), ['Review chain assignment']);
  assert.equal(await source(), original);
  await button('Cancel');
  await evaluate("document.querySelector('.confirm-dialog[open] .danger')?.click()");
  await until(() => evaluate("!document.querySelector('dialog')"), 'cancelled dialog');
  await button('Start from sequences');
  await upload('﻿>Chain 1\r\nAC\r\nDE\r\n>Chain 2\r\nFGHI\r\n');
  await until(() => evaluate("document.querySelectorAll('.sequence-chains textarea').length === 2"), 'FASTA records');
  await annotateWithStationaryPointer();
  const calls = await evaluate('window.annotationCalls');
  assert.deepEqual(calls, Array(7).fill({ format: 'fasta', text: fasta }));
  await button('Load into Editor');
  await until(() => evaluate("!document.querySelector('dialog')"), 'closed after import');
  assert.equal(await source(), response.molecules[0].abml);
  await button('Undo');
  assert.equal(await source(), original);
  await request('Emulation.clearDeviceMetricsOverride');
  console.log(`Primary button hover contrast (Annotate / Load with stationary pointer / Gallery): ${lightImport.annotate} / ${lightImport.load} / ${lightGallery}.`);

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
  await evaluate("window.annotationMode = 'clean'");
  await button('Annotate sequences');
  await waitForPreview();
  assert.equal(await evaluate("Boolean(document.querySelector('.sequence-result ul'))"), false);
  const exampleFasta = exampleChains.map(({ name, sequence }) => `>${name}\n${sequence}`).join('\n');
  assert.deepEqual(await evaluate('window.annotationCalls.at(-1)'), { format: 'fasta', text: exampleFasta });
  await button('Load into Editor');
  await until(() => evaluate("!document.querySelector('.sequence-dialog')"), 'example import closed');
  assert.equal(await evaluate("document.querySelector('.toolbar-name-input').value"), 'Faricimab');
  await button('Undo');
  console.log('Faricimab example passed: four reference chains and matching annotation FASTA.');

  const previewNotes = () => evaluate(`[...document.querySelectorAll('.sequence-result ul li')].map(node => node.textContent)`);
  const numberingNotes = {
    en: [
      'Some domain numbering is unavailable. Damaged domain record: ID 7.',
      'Some domain numbering is unavailable. Conflicting records: ID 8.',
      'Some domain numbering is unavailable. Damaged record at position 4.',
    ],
    zh: ['部分域编号不可用。域记录损坏（ID 7）。', '部分域编号不可用。域记录冲突（ID 8）。', '部分域编号不可用。第 4 条记录损坏。'],
  };
  await request('Emulation.setDeviceMetricsOverride', { width: 320, height: 720, deviceScaleFactor: 1, mobile: false });
  for (const language of ['en', 'zh']) {
    if (await evaluate('document.documentElement.lang') !== language) await button('Switch to Chinese');
    await evaluate("window.annotationMode = 'partial'");
    await button(language === 'zh' ? '从序列开始' : 'Start from sequences');
    assert.equal(await evaluate("document.querySelector('.sequence-dialog').lang"), language);
    await upload(fasta);
    await until(() => evaluate("document.querySelectorAll('.sequence-chains textarea').length === 2"), 'numbering preview FASTA records');
    await button(language === 'zh' ? '注释序列' : 'Annotate sequences');
    await waitForPreview();
    assert.deepEqual((await previewNotes()).slice(-3), numberingNotes[language]);
    const shades = await evaluate(`(() => {
      const dialog = document.querySelector('.sequence-dialog');
      const note = dialog.querySelector('.sequence-result ul li:last-child');
      return { color: getComputedStyle(note).color, background: getComputedStyle(dialog).backgroundColor,
        fits: dialog.scrollWidth <= dialog.clientWidth && note.scrollWidth <= note.clientWidth };
    })()`);
    assert.equal(shades.fits, true);
    const [bright, dim] = [shades.color, shades.background].map(luminance).sort((left, right) => right - left);
    assert.ok((bright + 0.05) / (dim + 0.05) >= 4.5, `${language} numbering hints meet AA contrast`);
    if (language === 'en') {
      await button(language === 'zh' ? '取消' : 'Cancel');
      await evaluate("document.querySelector('.confirm-dialog[open] .danger').click()");
      await until(() => evaluate("!document.querySelector('.sequence-dialog')"), 'import closed');
    }
  }
  await evaluate("window.annotationMode = 'unreadable-numbering'");
  await button('注释序列');
  await waitForPreview();
  assert.equal((await previewNotes()).at(-1), '无法读取序列服务返回的域编号列表。');
  await button('载入编辑器');
  await button('切换至 English');
  assert.equal(await source(), response.molecules[0].abml);
  await button('Undo');
  assert.equal(await source(), original);
  await request('Emulation.clearDeviceMetricsOverride');
  await evaluate("window.annotationMode = 'single'");
  console.log('Partial numbering preview passed in English and Chinese on a narrow layout.');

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
    assert.doesNotMatch(await source(), /ASEQ\(/);
    assert.deepEqual(await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1'))?.sequences"), [
      { kind: 'ASEQ', id: 1, value: 'ACDE' }, { kind: 'ASEQ', id: 2, value: 'FGHI' },
    ]);
    console.log('Sequence HTTP acceptance passed with FastAPI/HMMER and synthetic data.');
  }
  if (process.env.MULTIAB_GALLERY_TEST_URL) {
    const publicChain = async (file, id, chain) => {
      const csv = await readFile(new URL(`../apps/sequence_service/acceptance/${file}.csv`, import.meta.url), 'utf8');
      return csv.split(/\r?\n/).find(line => line.startsWith(`${id},${chain},`)).split(',')[2];
    };
    const hc = await publicChain('patent-truth', 'trastuzumab', 'HC');
    const lambda2 = await publicChain('independent-full-chain-v2', 'teclistamab', 'BCMA-LC');
    const lambda3 = lambda2.replace('WKSHRSY', 'WKSHKSY');
    const constant7 = 'GQPKAAPSVTLFPPSSEELQANKATLVCLVSDFNPGAVTVAWKADGSPVKVGVETTKPSKQSNNKYAASSYLSLTPEQWKSHRSYSCRVTHEGSTVEKTVAPAECS';
    const lambda7 = lambda2.slice(0, -constant7.length) + constant7;
    assert.notEqual(lambda2, lambda3);
    const annotate = async (text, chainCount) => {
      await button('Start from sequences');
      await setField('dialog input[type=url]', galleryEndpoint);
      await upload(text);
      await until(() => evaluate(`document.querySelectorAll('.sequence-chains textarea').length === ${chainCount}`), 'FASTA records');
      await button('Annotate sequences');
      await waitForPreview();
      await button('Load into Editor');
    };
    await annotate(exampleFasta, 4);
    const annotated = await source();
    await button('Modification');
    const action = preset => `document.querySelector('[data-fc-action="' + ${quote(preset)} + '"]')`;
    const first = (await storedNumbering()).find(record => record.domain_type === 'CH2');
    const key = 'c0d3';
    assert.match(await canvasMutations(key), /LALAPG.*IHH-AAA/s);
    const other = (await storedNumbering()).find(record => record.domain_type === 'CH3');
    const spaced = annotated.replace(new RegExp(`-CH3([^\n|]*\\(${other.domain_id}(?:[):])[^\n|]*)`), '-X[LENGTH:20]-CH3$1');
    assert.notEqual(spaced, annotated);
    await setField('[aria-label="AbML source"]', spaced);
    await until(async () => (await canvasMutations(key)).includes('I253A / H310A') && !(await canvasMutations(key)).includes('IHH-AAA'),
      'Faricimab CH2 retains local changes after losing adjacency');
    assert.equal(await evaluate(`${action('IHH-AAA')}?.disabled`), true);
    await button('Undo');
    await until(async () => (await canvasMutations(key)).includes('IHH-AAA'), 'restored adjacent signature');
    const wt = first.eu.residues.map(({ reference }) => reference).join('');
    assert.equal(wt.length, 110);
    const savedSequences = await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1'))?.sequences ?? []");
    const editedStructure = annotated
      .replace(/\[MOD:NOFCGR,NOTE:LALAPG\]/, '')
      .replace(/\[MOD:OTHER,NOTE:IHH-AAA-CH2\]/, '');
    const edited = `${editedStructure}\n${savedSequences.map(({ id, value }) => `ASEQ(${id})=${id === first.domain_id ? wt : value};`).join('\n')}`;
    const editedSequence = () => evaluate(`JSON.parse(localStorage.getItem('multiab.editor.v1')).sequences?.find(({ id }) => id === ${first.domain_id})?.value`);
    await setField('[aria-label="AbML source"]', edited);
    await until(async () => (await editedSequence()) === wt, 'manually edited Faricimab ASEQ');
    const appliedStructure = await source();
    assert.doesNotMatch(appliedStructure, /ASEQ\(/);
    assert.doesNotMatch(await canvasMutations(key), /LALAPG|IHH-AAA|rapid clearance/i);
    const project = await downloadProject();
    assert.doesNotMatch(await canvasMutations(key), /LALAPG|IHH-AAA|rapid clearance/i);
    await button('Undo');
    await until(async () => (await canvasMutations(key)).includes('LALAPG'), 'verified Faricimab after undo');
    await button('Redo');
    await until(async () => (await source()) === appliedStructure && (await editedSequence()) === wt, 'edited Faricimab after redo');
    await reopenProject(project);
    await until(() => evaluate(`document.querySelector('.toast-message')?.textContent.includes('Loaded project.json')`), 'edited Faricimab project reopened');
    assert.doesNotMatch(await canvasMutations(key), /LALAPG|IHH-AAA|rapid clearance/i);
    await setField('[aria-label="AbML source"]', `${annotated}\n${savedSequences.map(({ id, value }) => `ASEQ(${id})=${value};`).join('\n')}`);
    await until(async () => (await canvasMutations(key)).includes('LALAPG'), 'old evidence rebinds to the restored sequence');
    for (const [light, accession] of [[lambda2, 'P0DOY2'], [lambda3, 'P0DOY3'], [lambda7, 'A0M8Q6']]) {
      await annotate(`>HC\n${hc}\n>LC\n${light}`, 2);
      const records = await storedNumbering();
      assert.equal(records.length, 7);
      assert.ok(records.every(record => record.eu?.residues.length || record.variable_numbering?.length));
      const cl = records.find(record => record.domain_type === 'CL');
      assert.equal(cl.eu.reference, accession);
      assert.equal(cl.eu.coordinate_system, 'Kabat');
      if (accession === 'A0M8Q6') assert.deepEqual(cl.eu.substitutions, []);
      const cysteine = cl.eu.residues.find(site => site.eu === 214);
      assert.equal(cysteine.observed, 'C');
      await button('Sequences');
      const residue = `.cs-domain:has(.cs-domain-select[aria-label="Select CL(${cl.domain_id}) in chain 2"]) .cs-residue[data-residue="${cysteine.domain_position - 1}"]`;
      await until(() => evaluate(`Boolean(document.querySelector(${quote(residue)}))`), 'numbered light chain');
      await evaluate(`document.querySelector(${quote(residue)}).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`);
      await until(() => evaluate(`document.querySelector('.cs-residue-tooltip')?.textContent.includes('Kabat 214')`), 'Kabat Cys214');
      await button('Sequences');
      const project = await downloadProject();
      await reopenProject(project);
      assert.deepEqual(await storedNumbering(), records);
      if (accession === 'P0DOY3') {
        const damaged = JSON.parse(project);
        damaged.editor.domainAnnotations.find(record => record.domain_id === cl.domain_id).eu.aseq_sha256 = 'damaged';
        await reopenProject(JSON.stringify(damaged));
        await until(async () => (await storedNumbering())?.length === 6, 'six independent annotations survive a damaged CL record');
        await until(() => evaluate(`document.querySelector('.toast[data-tone="warning"] [role=status]')?.textContent.includes('Damaged domain record: ID ${cl.domain_id}.')`),
          'damaged numbering warning on reopen');
        assert.deepEqual(await storedNumbering(), records.filter(record => record.domain_id !== cl.domain_id));
        assert.doesNotMatch(await source(), /ASEQ\(/);
        assert.ok((await evaluate("JSON.parse(localStorage.getItem('multiab.editor.v1'))?.sequences ?? []")).some(({ id }) => id === cl.domain_id));
      }
    }
    for (const [motif, expected] of [['NST', 1], ['AST', 0], ['DST', 0], ['NSA', 0]]) {
      const heavy = hc.replace('QYNSTY', `QY${motif}Y`);
      await annotate(`>HC\n${heavy}`, 1);
      const count = () => evaluate(`document.querySelectorAll('.diagram [data-glyph="glycan"]').length`);
      assert.equal(await count(), expected, motif);
      const project = await downloadProject();
      await reopenProject(project);
      assert.equal(await count(), expected, motif);
    }
    console.log('Default-model browser acceptance passed for Cλ2, Cλ3 and Cλ7 Kabat Cys214, N297 rendering and session JSON round trips.');
  }
  console.log('Editor acceptance passed: Gallery entries, chain input and FASTA parity, failed requests preserve the document, and undo restores it.');
});
