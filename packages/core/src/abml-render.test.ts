import { domainAnchor } from './abml-layout.js';
import { projectFixture } from './project-fixture.js';
import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import type { DomainAnnotation, StructureAnnotations } from '@multiab/core';
import { ABML_LIBRARY, boxesOverlap, appendAbmlMolecule, assembleChains, bindDomainAnnotationsSync, autoPairAbml, exportChainsFasta, checkDiagramGeometry, diagramNodeBoxes, fabSubclassBondWarnings, fabTruncationWarnings, FRAMEWORK_REFERENCES, HEAVY_REFERENCES, layoutAbml, listDomainFcMutations, parseAbml, renderAbmlDomainIcon, renderAbmlLegend, renderAbmlSvg, residueDisulfideDetails, reviewFcSubclass, serializeAbml, summarizeAbml, validateAbml, validatedStructureAnnotations, withDomainMetadata, withDomainSequences } from '@multiab/core';
import { antigenWidth } from './abml-antigen-label.js';

const defaultIgG = 'VH.a(1:6)-CH1(2:7)-H(3:10)-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2)|VH.a(8:13)-CH1(9:14)-H(10:3)-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9)';
const digest = (sequence: string) => createHash('sha256').update(sequence, 'ascii').digest('hex');

// docs/feature-map.md#分子名称与单分子导出
test('renders a wrapped, escaped molecule name above the structure with Labels disabled', () => {
  const molecule = parseAbml('VHH').molecule;
  const title = `候选分子 <A&B> ${'对'.repeat(48)}`;
  const svg = renderAbmlSvg(molecule, { moleculeName: title, labels: false });
  const heading = svg.match(/<text data-molecule-name="true"[^>]*>(.*)<\/text>/)?.[1];
  expect(heading).toContain('候选分子 &lt;A&amp;B&gt;');
  expect(heading?.match(/<tspan/g)).toHaveLength(3);
  expect(heading?.match(/对/g)).toHaveLength(48);
  expect(renderAbmlSvg(molecule, { title: 'Batch row', moleculeName: '   ' })).not.toContain('data-molecule-name');
});

test('prints manual comment text without repeating managed mutation annotations', () => {
  const { molecule } = parseAbml('CH2*(1)[MOD:NOFCGR,NOTE:LALAPG][NOTE:Keep this][NOTE:Manual remark]');
  const svg = renderAbmlSvg(molecule, { comments: true, chainLabels: true });
  expect(svg).toContain('>LALAPG</text>');
  expect(svg).toContain('>NOTE: Keep this</text>');
  expect(svg).toContain('>NOTE: Manual remark</text>');
  expect(svg).not.toMatch(/MOD: NOFCGR|NOTE: LALAPG|@MultiAb:/);
  expect(serializeAbml(molecule)).toContain('[NOTE:Keep this]');
});

test('both diagram and export discard annotation presets when ASEQ changes', () => {
  const residues = [{ domain_position: 1, eu: 234, observed: 'A', reference: 'L' },
    { domain_position: 2, eu: 235, observed: 'A', reference: 'L' }, { domain_position: 3, eu: 329, observed: 'G', reference: 'P' }];
  const domainAnnotations: readonly DomainAnnotation[] = [{ domain_id: 1, domain_type: 'CH2', eu: {
    scheme: 'EU', reference: 'P01857', aseq_sha256: digest('AAG'), reference_sha256: digest('LLP'),
    residues, substitutions: residues.map(site => ({ ...site, name: `${site.reference}${site.eu}${site.observed}` })),
    deletions: [], unnumbered: 0, presets: ['LALAPG'],
  } }];
  for (const interactive of [true, false]) {
    const svg = (sequence: string) => renderAbmlSvg(parseAbml(`CH2(1)\nASEQ(1)=${sequence};`).molecule, { domainAnnotations, interactive });
    expect(svg('AAG')).toContain('LALAPG');
    expect(svg('LLP')).not.toContain('LALAPG');
  }
  const declared = parseAbml('CH2*(1)[MOD:NOFCGR, NOTE:LALAPG]\nASEQ(1)=LLP;').molecule;
  const svg = renderAbmlSvg(declared, { domainAnnotations, interactive: true });
  expect(svg).toContain('NOTE: LALAPG');
  expect(svg).not.toContain('Reduces FcγR / C1q effector function');
});

// docs/feature-map.md#构型导出的备注与突变标签
test('keeps dense CH labels colored, separate and leader-free across outputs', () => {
  const residues = [
    { domain_position: 1, eu: 354, observed: 'C', reference: 'S', name: 'S354C' },
    { domain_position: 2, eu: 405, observed: 'L', reference: 'F', name: 'F405L' },
    { domain_position: 3, eu: 428, observed: 'L', reference: 'M', name: 'M428L' },
    { domain_position: 4, eu: 434, observed: 'S', reference: 'N', name: 'N434S' },
    { domain_position: 5, eu: 435, observed: 'R', reference: 'H', name: 'H435R' },
    { domain_position: 6, eu: 436, observed: 'F', reference: 'Y', name: 'Y436F' },
  ];
  const single = 'CH3(1)[NOTE:Fixture note]';
  const source = `${single}|CH3(2)|CH3(3)\nASEQ(1)=CLLSRF; ASEQ(2)=SFLSHY; ASEQ(3)=CLLSRF;`;
  const { molecule } = parseAbml(source);
  const domainAnnotations: readonly DomainAnnotation[] = [1, 2, 3].map(domain_id => ({ domain_id, domain_type: 'CH3', eu: {
    scheme: 'EU', reference: 'P01857', aseq_sha256: digest(domain_id === 2 ? 'SFLSHY' : 'CLLSRF'), reference_sha256: digest('SFMNHY'),
    residues: domain_id === 2 ? residues.map(r => [428, 434].includes(r.eu) ? r : { ...r, observed: r.reference }) : residues,
    substitutions: domain_id === 2 ? residues.slice(2, 4) : residues, deletions: [], unnumbered: 0,
    presets: domain_id === 2 ? ['LS'] : ['LS', 'cFAE-F405L', 'RF', 'KIH-S354C'],
  } }));
  const options = { domainAnnotations, comments: false };
  const image = renderAbmlSvg(molecule, options);
  const pdf = renderAbmlSvg(molecule, { ...options, chainLabels: true });
  for (const diagram of [image, pdf]) {
    expect(diagram).not.toContain('textLength=');
    expect(diagram.match(/data-mutation-label="LS"/g)).toHaveLength(3);
    for (const name of ['cFAE F405L', 'RF', 'S354C']) {
      expect(diagram.split(`data-mutation-label="${name}"`)).toHaveLength(3);
    }
    expect(diagram).not.toContain('<line ');
    expect(diagram).toMatch(/fill="#184F95"[^>]+>S354C</);
  }
  expect(renderAbmlSvg(molecule, { ...options, labels: false })).not.toContain('data-mutation-label');
});

test.each([['NST', 1], ['AST', 0], ['DST', 0], ['NSA', 0], ['NPT', 0], ['NGTP', 1]] as const)(
  'uses the current EU 297 sequon %s for the SVG and its layout footprint', (motif, expected) => {
    const molecule = parseAbml(`CH2(1)-CH3|X\nASEQ(1)=${motif};`).molecule;
    const n297 = { domain_position: 1, eu: 297, observed: motif[0]!, reference: 'N' };
    const domainAnnotations: readonly DomainAnnotation[] = [{ domain_id: 1, domain_type: 'CH2', eu: {
      scheme: 'EU', reference: 'P01857', aseq_sha256: digest(motif), reference_sha256: digest('NST'),
      residues: [n297], substitutions: [], deletions: [], unnumbered: motif.length - 1,
    } }];
    for (const interactive of [true, false]) {
      expect(renderAbmlSvg(molecule, { domainAnnotations, interactive }).match(/data-glyph="glycan"/g) ?? []).toHaveLength(expected);
    }
    expect(renderAbmlSvg(molecule, { domainAnnotations, glycans: false })).not.toContain('data-glyph="glycan"');
    expect(renderAbmlSvg(molecule)).toContain('data-glyph="glycan"');
  });

test('does not infer bonds in a generic IgG when a reference subclass is selected', () => {
  const molecule = projectFixture(defaultIgG, { 2: { subclass: 'IgG1' } });
  expect(summarizeAbml(molecule).disulfideCount).toBe(0);
  expect(renderAbmlSvg(molecule)).not.toMatch(/data-disulfide|data-reference-fab|@MultiAb:/);
});

test('manually declared Fab bonds survive a conflicting subclass change, without a second reference bond', () => {
  const source = defaultIgG.replace('CL(7:2)', 'CL(7:2){1}').replace('CH1(2:7)', 'CH1(2:7){1}');
  const { molecule } = reviewFcSubclass(parseAbml(source).molecule, 0, 'IgG1');
  expect(serializeAbml(molecule)).toContain('CL(7:2){1}');
  expect(renderAbmlSvg(molecule)).not.toContain('data-reference-fab');
  expect(summarizeAbml(molecule)).toMatchObject({ disulfideCount: 1 });
  expect(fabSubclassBondWarnings(molecule, 0)).toEqual([expect.stringContaining('conventional IgG1 reference')]);
});

test('keeps default auto-pair noncovalent and does not project a reference onto supplied constants', () => {
  const generic = autoPairAbml(parseAbml('CH1(1)-H(2)|CL(3)|H(4)').molecule);
  expect(serializeAbml(generic)).toBe('CH1(1:3)-H(2:4)|CL(3:1)|H(4:2)');
  const selected = reviewFcSubclass(parseAbml(`${defaultIgG}\nASEQ(3)=EPKSADK;`).molecule, 0, 'IgG1').molecule;
  expect(renderAbmlSvg(selected)).not.toContain('data-reference-fab');
});

test.each(['IgG1', 'IgG1(REM)'] as const)('reviews %s Fab truncation without projecting a bond on supplied chains', subclass => {
  const ch1 = HEAVY_REFERENCES[subclass].CH1.sequence;
  for (const [tail, retained] of [['', false], ['EPKS', false], ['EPKSC', true]] as const) {
    const source = `VH(1)-CH1(2:4)${tail ? '-H(5)' : ''}|VL(3)-CL(4:2)\nASEQ(2)=${ch1};${tail ? `ASEQ(5)=${tail};` : ''}`;
    const molecule = projectFixture(source, { 2: { subclass } });
    expect(fabTruncationWarnings(molecule, 0)).toEqual([expect.stringContaining(retained ? 'retains EU C220' : 'ends before the conventional EU C220')]);
    expect(summarizeAbml(molecule)).toMatchObject({ disulfideCount: 0 });
    expect(renderAbmlSvg(molecule)).not.toContain('data-reference-fab');
  }
});

test.each([1, 2, 3])('draws %i separate tracks with spacing around the domain centers', count => {
  const { molecule } = parseAbml(`H(1:2){${count}}|H(2:1){${count}}`);
  const layout = layoutAbml(molecule);
  const svg = renderAbmlSvg(molecule, { layout });
  const lines = [...svg.matchAll(/<line data-bond-line="true" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/g)]
    .map(match => match.slice(1).map(Number));
  expect(lines).toHaveLength(count);
  expect(lines.every(([, y1, , y2]) => y1 === y2)).toBe(true);
  const heights = lines.map(line => line[1]!).sort((a, b) => a - b);
  expect(heights.slice(1).map((height, i) => height - heights[i]!)).toEqual(Array(count - 1).fill(count === 2 ? 26 : 5));
  expect((heights[0]! + heights.at(-1)!) / 2).toBe(layout.nodes[0]!.y + layout.nodes[0]!.height / 2);
});

test.each(['predicted', 'annotated'] as const)('renders a same-chain ds-scFv with a %s bridge across the folded pair', evidence => {
  const { molecule } = parseAbml('VH(1:3)-L[LENGTH:15]-VL(3:1)');
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 1, position: 44, chainPosition: 44, chain: 'First', sequence: 'C' },
    right: { domainId: 3, position: 100, chainPosition: 232, chain: 'First', sequence: 'C' },
    evidence, source: 'Fixture',
  }] };
  const svg = renderAbmlSvg(molecule, { annotations });
  const bond = svg.match(/<g data-interaction="c0d0:c0d2"[^\n]+/)?.[0];
  expect(bond).toContain(`data-disulfide="${evidence}"`);
  expect(bond).toContain('<line data-bond-line="true" x1="94" y1="118" x2="128" y2="118"');
  // Unified Fv style: gold end dots and a centred S–S badge, no outside leader.
  const group = svg.split('<g data-bond-ends="c0d0 c0d2"')[1]!.split('</g>')[0]!;
  expect(group.match(/<circle /g)).toHaveLength(2);
  expect(group).toContain('S–S');
  expect(group).not.toContain('<path d=');
  expect(bond?.includes('stroke-dasharray')).toBe(false);
  expect(/data-bond-label="S–S"[^>]*><rect[^>]*stroke-dasharray/.test(svg)).toBe(false);
  expect(svg).toContain('data-linker="c0d0:c0d2"');
});

// docs/antibody-engineering-qa.md#library-固定参考序列
const expectedLibrary = {
  // Valency, residue-level disulfides, transferred upper hinges, domain count.
  core: { igg1: [2, 4, 0, 14], igg4: [2, 4, 0, 14], 'vhh-fc-igg1': [2, 2, 0, 8], 'vhh-fc-igg4': [2, 2, 0, 8] },
  '1+1': {
    'igg1-kih-crossmab-ch1-cl': [2, 5, 1, 15], 'igg4-kih-crossmab-ch1-cl': [2, 5, 0, 15],
    'igg1-kih-crossmab-fab': [2, 5, 1, 14], 'igg4-kih-crossmab-fab': [2, 5, 0, 14],
    'igg1-kih-crossmab-vh-vl': [2, 5, 0, 15], 'igg4-kih-crossmab-vh-vl': [2, 5, 0, 15],
    'common-light-igg1-kih': [2, 5, 0, 14], 'common-light-igg4-kih': [2, 5, 0, 14],
    'fab-scfv-fc-igg1-kih': [2, 4, 0, 13], 'fab-scfv-lh-fc-igg1-kih': [2, 4, 0, 13], 'fab-scfv-fc-igg4-kih': [2, 4, 0, 13], 'fab-scfv-lh-fc-igg4-kih': [2, 4, 0, 13], bite: [2, 0, 0, 7], 'bite-lh-lh': [2, 0, 0, 7], 'tandem-vhh-1-1': [2, 0, 0, 3],
  },
  '2+1': {
    'igg1-kih-crossmab-2-1': [3, 6, 1, 21], 'igg4-kih-crossmab-2-1': [3, 6, 0, 20],
    'igg1-scfv-kih-2-1': [3, 5, 0, 18], 'igg1-scfv-lh-kih-2-1': [3, 5, 0, 18], 'igg4-scfv-kih-2-1': [3, 5, 0, 18], 'igg4-scfv-lh-kih-2-1': [3, 5, 0, 18],
  },
  '1+1+1': { 'tandem-vhh-1-1-1': [3, 0, 0, 5] },
  '2+2': {
    'igg1-scfv-2-2': [4, 4, 0, 22], 'igg1-scfv-lh-2-2': [4, 4, 0, 22], 'igg4-scfv-2-2': [4, 4, 0, 22], 'igg4-scfv-lh-2-2': [4, 4, 0, 22],
    'igg1-vhh-2-2': [4, 4, 0, 18], 'igg4-vhh-2-2': [4, 4, 0, 18], 'dvd-ig-igg1': [4, 4, 0, 22], 'dvd-ig-igg4': [4, 4, 0, 22],
  },
  blocks: {
    'fab-igg1': [1, 1, 0, 5], 'fab-igg4': [1, 1, 0, 4], 'fab2-igg1': [2, 4, 0, 10], 'fab2-igg4': [2, 4, 0, 10],
    'fc-igg1': [0, 2, 0, 6], 'fc-igg4': [0, 2, 0, 6], scfv: [1, 0, 0, 3], 'scfv-lh': [1, 0, 0, 3],
  },
} as const;
const expectedLibraryCounts = new Map(Object.values(expectedLibrary).flatMap(group => Object.entries(group)));

test('ships 42 distinct formats in the approved catalog order', () => {
  expect(ABML_LIBRARY.map(({ group, id }) => [group, id])).toEqual(
    Object.entries(expectedLibrary).flatMap(([group, ids]) => Object.keys(ids).map(id => [group, id])));
  expect(new Set(ABML_LIBRARY.map(({ abml, domainMetadata }) => JSON.stringify({ abml, domainMetadata }))).size).toBe(42);
});

const libraryMolecule = (id: string) => {
  const entry = ABML_LIBRARY.find(entry => entry.id === id)!;
  return withDomainSequences(parseAbml(entry.abml).molecule, entry.sequences);
};

test.each(['fab2-igg1', 'fab2-igg4'])('%s places both heavy chains between their respective light chains', id => {
  const layout = layoutAbml(libraryMolecule(id), false);
  expect(layout.nodes.filter(node => node.index === 0).toSorted((a, b) => a.x - b.x).map(node => node.chain)).toEqual([1, 0, 2, 3]);
  expect(checkDiagramGeometry(layout)).toEqual([]);
});

test('P5.9–11 IgG1 places EU 220 above both core bonds and keeps N297 in the glycan hint', () => {
  const entry = ABML_LIBRARY.find(item => item.id === 'igg1')!;
  const model = withDomainMetadata(libraryMolecule(entry.id), entry.domainMetadata);
  const svg = renderAbmlSvg(model, { annotations: entry.annotations!, domainAnnotations: entry.domainAnnotations, interactive: true });
  const y = (ends: string) => svg.split(`data-bond-ends="${ends}"`).slice(1).map(part => Number(part.match(/<circle [^>]*cy="([^"]+)"/)?.[1]));
  const core = y('c0d2 c2d2');
  expect(core).toHaveLength(2);
  expect(core[0]).toBeLessThan(core[1]!);
  for (const ends of ['c0d2 c1d1', 'c2d2 c3d1']) expect(y(ends)[0]).toBeLessThan(core[0]!);
  expect(svg).not.toContain('>N297</text>');
  expect(svg).toContain('data-hint="CH2 · EU N297 · N-X-S/T"');
});

test('P6.1 mirrors straight CL–H paths and tilts the labels between the anchors', () => {
  const entry = ABML_LIBRARY.find(item => item.id === 'igg1')!;
  const svg = renderAbmlSvg(libraryMolecule('igg1'), { annotations: entry.annotations! });
  for (const ends of ['c0d2 c1d1', 'c2d2 c3d1']) {
    const group = svg.split(`data-bond-ends="${ends}"`)[1]!;
    const [[hx, hy], [x, y]] = [...group.matchAll(/<circle cx="([^"]+)" cy="([^"]+)"/g)]
      .slice(0, 2).map(m => [+m[1]!, +m[2]!]) as [[number, number], [number, number]];
    expect(svg).toContain(`d="M${x} ${y} L${hx} ${hy}"`);
    const angle = Math.atan((hy - y) / (hx - x)) * 180 / Math.PI;
    expect(+group.match(/rotate\(([^ ]+)/)![1]!).toBeCloseTo(angle, 6);
  }
});

test.each(['igg1', 'common-light-igg1-kih', 'igg1-kih-crossmab-ch1-cl', 'igg1-kih-crossmab-2-1',
  'dvd-ig-igg1', 'igg1-scfv-2-2', 'igg1-vhh-2-2'])('%s exits each CL toward the hinge without an elbow', id => {
  const entry = ABML_LIBRARY.find(item => item.id === id)!;
  const model = libraryMolecule(id);
  const layout = layoutAbml(model);
  const svg = renderAbmlSvg(model, { layout, annotations: entry.annotations! });
  const arms = [...svg.matchAll(/data-bond-ends="([^"]+)"/g)].flatMap(match => {
    const ends = match[1]!.split(' ').map(key => layout.nodes.find(node => node.key === key)!);
    const cl = ends.find(node => node.domain.type === 'CL');
    return cl && ends.some(node => node.domain.type === 'H') ? [cl] : [];
  });
  expect(arms.length).toBeGreaterThan(0);
  for (const cl of arms) {
    const [x, y] = domainAnchor(cl, 'end');
    const tangent = svg.split(`d="M${x} ${y} `)[1]!.match(/^[LQ]([^ ]+) ([^ "]+)/)!;
    const radians = (cl.angle ?? 0) * Math.PI / 180;
    expect((+tangent[2]! - y) * Math.cos(radians) - (+tangent[1]! - x) * Math.sin(radians)).toBeGreaterThan(0);
  }
});

test.each([-7, -6, -5, 0, 5, 6, 7])('CL–H follows a vertical offset of %i px without snapping', dy => {
  const model = libraryMolecule('igg1');
  const layout = layoutAbml(model);
  const hinge = layout.nodes.find(node => node.key === 'c0d2')!;
  const targetY = hinge.y + hinge.height / 2 - 22;
  const nodes = layout.nodes.map(node => node.key === 'c1d1'
    ? { ...node, y: node.y + targetY - dy - domainAnchor(node, 'end')[1] } : node);
  const [x, y] = domainAnchor(nodes.find(node => node.key === 'c1d1')!, 'end');
  const svg = renderAbmlSvg(model, { layout: { ...layout, nodes }, annotations: ABML_LIBRARY.find(e => e.id === 'igg1')!.annotations! });
  expect(svg).toContain(`d="M${x} ${y} L${hinge.x} ${targetY}"`);
});

const igg4Library = ABML_LIBRARY.filter(({ subclass }) => subclass === 'IgG4');

test.each(igg4Library)('$id carries S228P where present and connects every Fab at CH1 EU C131', entry => {
  const molecule = withDomainMetadata(libraryMolecule(entry.id), entry.domainMetadata);
  const domains = molecule.chains.flatMap(chain => chain.domains);
  const bindings = bindDomainAnnotationsSync(molecule, entry.domainAnnotations);
  const euById = new Map([...bindings.values()].map(({ evidence, eu }) => [evidence.domain_id, eu]));
  const bonds = validatedStructureAnnotations(molecule, entry.annotations)?.disulfides ?? [];
  const ch1Ids = domains.filter(({ type }) => type === 'CH1').map(({ id }) => id);
  const clIds = new Set(domains.filter(({ type }) => type === 'CL').map(({ id }) => id));
  const fabEnds = bonds.flatMap(({ left, right }) => {
    if (clIds.has(left.domainId)) return [right];
    if (clIds.has(right.domainId)) return [left];
    return [];
  });
  expect(fabEnds.map(({ domainId }) => domainId).sort()).toEqual(ch1Ids.sort());
  for (const site of fabEnds) {
    expect(euById.get(site.domainId)?.residues.find(({ domain_position }) => domain_position === site.position))
      .toMatchObject({ eu: 131, observed: 'C' });
  }
  for (const { type, id, modifiers } of domains) {
    if (type === 'H') expect(euById.get(id!)?.residues.find(({ eu }) => eu === 228)?.observed).toBe('P');
    if (type === 'CH3' && modifiers.includes('>')) {
      expect(euById.get(id!)?.substitutions.map(({ name }) => name)).toEqual(['S354C', 'T366W']);
    }
    if (type === 'CH3' && modifiers.includes('@')) {
      expect(euById.get(id!)?.substitutions.map(({ name }) => name)).toEqual(['Y349C', 'T366S', 'L368A', 'Y407V']);
    }
  }
  expect(molecule.chains.flatMap((_, chain) => fabSubclassBondWarnings(molecule, chain))).toEqual([]);
});

function libraryTopology(id: string) {
  const { chains, sequences } = libraryMolecule(id);
  // Subclass-specific hinge parts can change domain numbering and Fab bond endpoints.
  const withoutHinge = chains.map(chain => chain.domains.filter(({ type }) => type !== 'H'));
  const indexes = new Map(withoutHinge.flat().map(({ id }, index) => [id, index]));
  const byDomain = new Map(sequences.map(({ id, value }) => [id, value]));
  return withoutHinge.map(chain => chain.map(({ type, specificity, id, partners }) => ({
    type, specificity, partners: partners.map(partner => indexes.get(partner)).filter(index => index !== undefined).sort(),
    sharedSequence: ['CH1', 'CH2', 'CH3'].includes(type) ? undefined : byDomain.get(id!),
  })));
}

test.each(igg4Library)('$id preserves the non-hinge topology and shared sequences of its IgG1 counterpart', ({ id }) => {
  expect(libraryTopology(id)).toEqual(libraryTopology(id.replace('igg4', 'igg1')));
});

// Project both partners onto the tilted arm axis, measured from the Fc midline.
function armRow(n: import('./abml-layout.js').DiagramNode, layout: ReturnType<typeof layoutAbml>) {
  const radians = (n.angle ?? 0) * Math.PI / 180;
  const stems = layout.nodes.filter(node => node.domain.type === 'CH2');
  const mid = stems.reduce((sum, node) => sum + node.x + node.width / 2, 0) / (stems.length || 1);
  return (n.y + n.height / 2) * Math.cos(radians) - (n.x + n.width / 2 - mid) * Math.sin(radians) - n.height / 2;
}

test('reserves the prototype elbow offset only for VL preceding a two-residue linker', () => {
  const layout = layoutAbml(libraryMolecule('igg1-kih-crossmab-vh-vl'), false);
  const variableRows = layout.nodes.filter(node => ['VH', 'VL'].includes(node.domain.type)).map(n => armRow(n, layout).toFixed(5));
  const sorted = variableRows.map(Number).sort((a,b) => a - b);
  expect(sorted).toHaveLength(4);
  expect(sorted[1]! - sorted[0]!).toBeCloseTo(15);
  expect(new Set(sorted.slice(1)).size).toBe(1);
  expect(checkDiagramGeometry(layout)).toEqual([]);
});

test('aligns the Glofitamab tandem elbow with its crossed light chain without overlap', () => {
  const source = 'VH.a(1:16)-CH1(2:17)-H(3:17){1}-L(4)-VL.b(5:18)-L(6)[LENGTH:2]-CH1(7:19)-H(8:19,13){1,2}-CH2(9)-CH3>(10:15){1}'
    + '|VH.a(11:20)-CH1(12:21)-H(13:8,21){2,1}-CH2(14)-CH3@(15:10){1}'
    + '|VL.a(16:1)-CL(17:2,3){0,1}|VH.b(18:5)-CL(19:7,8){0,1}|VL.a(20:11)-CL(21:12,13){0,1}';
  const layout = layoutAbml(parseAbml(source).molecule, false);
  const y = (id: number) => armRow(layout.nodes.find(node => node.domain.id === id)!, layout);
  expect(layout.scaffold).toBe('fc-dimer');
  expect(y(5) + 15).toBeCloseTo(y(18));
  expect(y(7)).toBeCloseTo(y(19));
  expect(y(5) + 15).toBeCloseTo(y(11));
  expect(checkDiagramGeometry(layout)).toEqual([]);
});

test('retains all three Fab sites of the five-chain constant-domain CrossMab', () => {
  const molecule = libraryMolecule('igg1-kih-crossmab-2-1');
  const entry = ABML_LIBRARY.find(entry => entry.id === 'igg1-kih-crossmab-2-1')!;
  expect(molecule.chains).toHaveLength(5);
  expect(summarizeAbml(molecule, entry.annotations)).toMatchObject({ specificityValency: { a: 2, b: 1 }, disulfideCount: 6 });
});

test.each([['igg1', 'scfv'], ['igg1', 'fab-igg1'], ['fc-igg1', 'fab2-igg1'], ['igg1', 'fc-igg1']] as const)(
  'preserves the base Fc positions when appending %s + %s', (baseId, blockId) => {
    const base = libraryMolecule(baseId);
    const original = layoutAbml(base, false);
    const layout = layoutAbml(appendAbmlMolecule(base, libraryMolecule(blockId)).molecule, false);
    expect(layout.scaffold).toBe('fc-dimer');
    expect(layout.nodes.filter(node => node.chain < base.chains.length)).toEqual(original.nodes);
    expect(checkDiagramGeometry(layout)).toEqual([]);
  },
);

test('binds a residue-level split-domain bond to the physical segment owning its cysteine', () => {
  const { molecule } = parseAbml("VH'1.a(1:2){1}[LENGTH:2]-X(3)[LENGTH:3]-VH'2.a(1)[LENGTH:2]|VL.a(2:1){1}\nASEQ(1)=ADGC;ASEQ(2)=CS;");
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 1, sequence: 'ADGC', position: 4, chain: 'a', chainPosition: 7 },
    right: { domainId: 2, sequence: 'CS', position: 1, chain: 'b', chainPosition: 1 },
    evidence: 'predicted', source: 'Fixture',
  }] };
  expect(residueDisulfideDetails(molecule, validatedStructureAnnotations(molecule, annotations))).toMatchObject([{ leftPosition: 7, rightPosition: 1 }]);
  expect(renderAbmlSvg(molecule, { annotations })).toContain('data-interaction="c0d2:c1d0" data-disulfide="predicted" data-bond-count="1"');
  expect(summarizeAbml(molecule, annotations).disulfideCount).toBe(1);
});

test('leaves hinge topology unchanged when both reference subclasses are selected', () => {
  const { molecule } = parseAbml('H(1:4)-CH2(2)-CH3(3:6)|H(4:1)-CH2(5)-CH3(6:3)');
  expect(summarizeAbml(molecule).disulfideCount).toBe(0);
  const one = reviewFcSubclass(molecule, 0, 'IgG1').molecule;
  expect(summarizeAbml(one).disulfideCount).toBe(0);
  const pair = reviewFcSubclass(one, 1, 'IgG1(REM)').molecule;
  expect(summarizeAbml(pair).disulfideCount).toBe(0);
  expect(summarizeAbml(reviewFcSubclass(pair, 0, null).molecule).disulfideCount).toBe(0);
});

test.each(ABML_LIBRARY)('$id renders all annotated bonds without overlap and preserves valency', ({ id, abml, sequences, title, annotations, domainAnnotations }) => {
  expect(abml).not.toContain('ASEQ(');
  const parsed = parseAbml(abml, { strict: true });
  expect(parsed.diagnostics).toEqual([]);
  const molecule = withDomainSequences(parsed.molecule, sequences);
  expect(validateAbml(molecule)).toEqual([]);
  const bindings = bindDomainAnnotationsSync(molecule, domainAnnotations);
  expect(checkDiagramGeometry(layoutAbml(molecule, true, bindings))).toEqual([]);
  const [valency, bonds, transferredArms, domainCount] = expectedLibraryCounts.get(id)!;
  const details = residueDisulfideDetails(molecule, validatedStructureAnnotations(molecule, annotations));
  expect(details).toHaveLength(bonds);
  expect(annotations?.arms.length ?? 0).toBe(transferredArms);
  expect(summarizeAbml(molecule, annotations)).toMatchObject({ valency, domainCount, disulfideCount: bonds, unresolvedVariableDomains: [] });
  const options = { title, ...(annotations ? { annotations } : {}), domainAnnotations };
  const svg = renderAbmlSvg(molecule, options);
  for (const diagram of [svg, renderAbmlSvg(molecule, { ...options, interactive: true })]) {
    expect(diagram).not.toContain('<title');
    expect(diagram).toMatch(/^<svg [^>]*aria-label="[^"]+"[^>]*>\s*<desc>[^<]+<\/desc>/);
    expect(diagram).toMatch(/<\/defs>\s*<rect [^>]*fill="#ffffff"\/>/);
  }
  expect([...svg.matchAll(/data-bond-count="(\d+)"/g)].reduce((sum, match) => sum + Number(match[1]), 0)).toBe(bonds);
  expect(svg).toBe(renderAbmlSvg(withDomainSequences(parseAbml(abml).molecule, sequences), options));
});

function springPath(svg: string): string {
  return svg.match(/<path data-linker="[^"]+"[^>]* d="([^"]+)"/)?.[1] ?? '';
}

test('joins consecutive linkers with one spring and one hit path per linker', () => {
  const { molecule } = parseAbml('VH(1:4)-L-L-VL(4:1)-CH1');
  const layout = layoutAbml(molecule, false);
  const moved = { ...layout, nodes: layout.nodes.map(node => node.index === 3 ? { ...node, x: node.x - 130, y: node.y - 230 } : node) };
  const stale = { ...moved, nodes: moved.nodes.map(node => node.domain.type === 'L' ? { ...node, x: 200, y: 400 } : node) };
  const [start, , , end] = moved.nodes;
  const exported = renderAbmlSvg(molecule, { layout: moved });
  const interactive = renderAbmlSvg(molecule, { layout: moved, interactive: true, selected: 'c0d1' });
  const path = springPath(exported);
  expect(path).toMatch(/^M[^Q]+Q/);
  expect(path.split('Q')[0]).toBe(`M${start!.x + start!.width / 2} ${start!.y + start!.height}`);
  expect(path.split(' ').slice(-2).join(' ')).toBe(`${end!.x + end!.width / 2} ${end!.y + 8}`);
  expect(springPath(interactive)).toBe(path);
  expect(springPath(renderAbmlSvg(molecule, { layout: stale }))).toBe(path);
  expect(springPath(renderAbmlSvg(molecule, { layout })).match(/Q/g)).toHaveLength(path.match(/Q/g)!.length);
  expect(interactive.match(/data-linker=/g)).toHaveLength(1);
  expect(interactive.match(/data-linker-hit=/g)).toHaveLength(2);
  for (const key of ['c0d1', 'c0d2']) expect(interactive).toMatch(new RegExp(`data-node="${key}"[^>]* data-domain-hint="Chain 1, L[^>]*">\\s*<path data-linker-hit`));
  expect(interactive).toMatch(/data-glyph="L"[^>]+stroke-width="7"/);
  expect(exported).not.toMatch(/data-chain=|data-linker-hit|stroke-dasharray/);
  expect(exported).toMatch(/viewBox="-\d+ -\d+ /);
});

test.each(['L-VL', 'VL-L'])('keeps the free end attached to the movement of the module in %s', source => {
  const { molecule } = parseAbml(source);
  const layout = layoutAbml(molecule);
  const moved = { ...layout, nodes: layout.nodes.map(node => node.domain.type !== 'L' ? { ...node, x: node.x + 10, y: node.y - 70 } : node) };
  const endpoints = (svg: string): number[] => {
    const path = springPath(svg);
    return [...path.slice(1).split('Q')[0]!.split(' '), ...path.split(' ').slice(-2)].map(Number);
  };
  expect(endpoints(renderAbmlSvg(molecule, { layout: moved })))
    .toEqual(endpoints(renderAbmlSvg(molecule, { layout })).map((value, index) => value + (index % 2 ? -70 : 10)));
});

test('attaches an outgoing spring to the moved CrossMab upper hinge', () => {
  const { molecule } = parseAbml('VH(1)-CL(2:7)-H(3)-CH2(4)-CH3(5)|VL(6)-CH1(7:2)-L\nASEQ(2)=AC;\nASEQ(3)=CD;\nASEQ(7)=ADC;');
  const annotations: StructureAnnotations = { version: 1, arms: [{ ch1: 7, cl: 2, hinge: 3, longName: 'Long arm', shortName: 'Short arm',
    upper: 'C', ch1Sequence: 'ADC', clSequence: 'AC', hingeSequence: 'CD', eu: 220, bond: 'annotated', source: 'Fixture', endpoints: { ch1: 3, cl: 2 } }] };
  const automatic = layoutAbml(molecule, false);
  const nodes = automatic.nodes.map(node => node.domain.id === 7 ? { ...node, x: node.x - 160, y: node.y - 160 } : node);
  const ch1 = nodes.find(node => node.domain.id === 7)!;
  const svg = renderAbmlSvg(molecule, { layout: { ...automatic, nodes }, annotations });
  expect(svg).toContain('data-part="upper-hinge"');
  expect(svg).toContain('data-bond="7"');
  expect(springPath(svg).split('Q')[0]).toBe(`M${ch1.x + ch1.width / 2} ${ch1.y + ch1.height + 24}`);
  expect(svg).not.toContain('stroke="transparent"');
});

test.each([0, 0.001, -32])('keeps a spring finite with an end displacement of %s', distance => {
  const { molecule } = parseAbml('VH-L-VL');
  const layout = layoutAbml(molecule);
  const start = layout.nodes[0]!;
  const endY = start.y + start.height + distance;
  const nodes = layout.nodes.map(node => node.index === 2 ? { ...node, x: start.x, y: endY } : node);
  const path = springPath(renderAbmlSvg(molecule, { layout: { ...layout, nodes } }));
  expect(path).not.toMatch(/NaN|Infinity/);
  expect(path.endsWith(`${start.x + start.width / 2} ${endY + 8}`)).toBe(true);
});

test.each(['L', 'L-L'])('uses automatic anchors and the shared spring glyph for %s', source => {
  const { molecule } = parseAbml(source);
  const layout = layoutAbml(molecule);
  const standalone = renderAbmlSvg(molecule, { interactive: true, selected: 'c0d0' });
  expect(springPath(renderAbmlSvg(molecule, { layout: { ...layout, nodes: layout.nodes.map(node => ({ ...node, x: node.x + 15 })) } })))
    .toBe(springPath(standalone));
  expect(standalone.match(/data-linker-hit=/g)).toHaveLength(layout.nodes.length);
  for (const svg of [standalone, renderAbmlDomainIcon('L'), renderAbmlLegend()]) {
    const glyph = svg.match(/<path [^>]*data-glyph="L"[^>]+>/)?.[0];
    expect(glyph).toMatch(/d="M[^Q]+Q[^"]+"/);
    expect(glyph).not.toContain('stroke-dasharray');
  }
});

test('keeps the accessible SVG name and domain hover details in interactive mode', () => {
  const { molecule } = parseAbml('VH[NOTE:Example]-CH1');
  const interactive = renderAbmlSvg(molecule, { interactive: true });
  expect(interactive).toMatch(/^<svg [^>]*aria-label="AbML domain schematic"[^>]*>\s*<desc>/);
  expect(interactive).toMatch(/data-node="c0d0" data-chain="0" tabindex="0" data-domain-hint="Chain 1, VH" data-domain-comments="NOTE: Example">\s*<path/);
  expect(interactive).toMatch(/data-node="c0d1" data-chain="0" tabindex="0" data-domain-hint="Chain 1, CH1">\s*<rect/);
  for (const svg of [interactive, renderAbmlSvg(molecule)]) {
    expect(svg).toMatch(/^<svg [^>]*aria-label="[^"]+"[^>]*>\s*<desc>[^<]+<\/desc>/);
    expect(svg).not.toContain('<title');
  }
});

test('keeps mutation descriptions independent of comments and preserves full domain identity', () => {
  const { molecule } = parseAbml('CH2*.longSpecificity(4)[MOD:NOFCGR,NOTE:LALAPG][NOTE:Unrelated retained text]-CH3(5)[MOD:NOPROTEINA]\nASEQ(4)=AAG;');
  const substitutions = [{ domain_position: 1, eu: 234, observed: 'A', reference: 'L', name: 'L234A' },
    { domain_position: 2, eu: 235, observed: 'A', reference: 'L', name: 'L235A' },
    { domain_position: 3, eu: 329, observed: 'G', reference: 'P', name: 'P329G' }];
  const domainAnnotations: readonly DomainAnnotation[] = [{ domain_id: 4, domain_type: 'CH2', eu: {
    scheme: 'EU', reference: 'P01857', aseq_sha256: digest('AAG'), reference_sha256: digest('LLP'),
    residues: substitutions, substitutions, deletions: [], unnumbered: 0, presets: ['LALAPG'],
  } }];
  const withComments = renderAbmlSvg(molecule, { interactive: true, domainAnnotations });
  const withoutComments = renderAbmlSvg(molecule, { interactive: true, domainAnnotations, comments: false });
  for (const svg of [withComments, withoutComments]) {
    expect(svg).toContain('data-domain-hint="Chain 1, CH2 (ID 4) · specificity longspecificity"');
    expect(svg).toContain('data-domain-mutations="LALAPG — L234A / L235A / P329G (EU)&#10;Reduces FcγR / C1q effector function"');
    expect(svg).toContain('>.long…</text>');
    expect(svg).not.toMatch(/NOTE: LALAPG|MOD: NOFCGR|@MultiAb:/);
    expect(svg).not.toContain('<title>CH2 N-glycan</title>');
  }
  expect(withComments).toContain('data-domain-comments="NOTE: Unrelated retained text"');
  expect(withComments).toContain('data-domain-comments="MOD: No Protein A binding (NOPROTEINA)"');
  expect(withoutComments).toBe(withComments);
  expect(renderAbmlSvg(molecule, { domainAnnotations })).not.toMatch(/data-domain-(?:hint|comments|mutations)=/);
});

test('describes named junction and charge glyphs without attributing edits to bare symbols', () => {
  const { molecule } = parseAbml('CH3>(1)[NOTE:KIH-knob]|CH3+(2)[NOTE:DDKK-pos-D]|CH3@(3)|CH3_(4)|CH2*(5)[MOD:NOFCGR,NOTE:FALA]');
  const interactive = renderAbmlSvg(molecule, { interactive: true, comments: false });
  expect(interactive).toContain('data-domain-mutations="KIH knob — T366W (EU)&#10;');
  expect(interactive).toContain('data-domain-mutations="DD–KK (+) D356K — D356K / D399K (EU)&#10;');
  expect(interactive).toContain('data-domain-mutations="Hole symbol (@) · no sequence edit"');
  expect(interactive).toContain('data-domain-mutations="Negative charge symbol (_) · no sequence edit"');
  expect(interactive).toContain('data-mutation-label="FALA">FALA</text>');
  expect(interactive).not.toMatch(/<title>|Knob symbol|Positive charge symbol/);
});

test('renders a stable compact SVG', () => {
  const { molecule } = parseAbml('VHH.a(5)[ANTI:Target A]');
  expect(renderAbmlSvg(molecule)).toMatchSnapshot();
});

test('separates specificity, variable type and constants in diagrams', () => {
  const { molecule } = parseAbml('VH.a-VL.a-VH.b-VL.b-VH.c-VL.c-VHH.a-CH1-CL-CH2-CH3-CH4-CH5-CHS');
  const svg = renderAbmlSvg(molecule);
  const colors = Array.from(svg.matchAll(/data-glyph="(?:variable|constant)"[^>]*?fill="(#[\da-f]+|url\(#abml-[a-z]+\))"/g), match => match[1]);
  expect(colors).toHaveLength(14);
  expect(new Set(colors.slice(0, 6)).size).toBe(6);
  expect(colors[6]).toBe(colors[0]);
  expect(new Set(colors.slice(7)).size).toBe(1);
  expect(colors.slice(0, 7)).not.toContain(colors[7]);
});

test('renders an Fc dimer scaffold and bounds long annotations', () => {
  const { molecule } = parseAbml(`VH-CH1-H-CH2-CH3|VL-CL|VH-CH1-H-CH2-CH3|VL-CL[NOTE:${'中A'.repeat(100)}]|[ADC]`);
  const layout = layoutAbml(molecule);
  expect(layout.scaffold).toBe('fc-dimer');
  expect(checkDiagramGeometry(layout)).toEqual([]);
  expect(layout.labels[0]?.lines.length).toBeGreaterThan(6);
});

// docs/antibody-engineering-qa.md#fc-配对和工程编辑
test.each([
  ['H(1)-CH2(2)-CH3(3)|H(4)-CH2(5)-CH3(6)', 'lanes'],
  ['H(1)-CH2(2)-CH3(3:6)|H(4)-CH2(5)-CH3(6:3)', 'fc-dimer'],
  ['H-CH2-CH3|H-CH2-CH3', 'fc-dimer'],
])('chooses the scaffold for %s', (source, scaffold) => {
  expect(layoutAbml(parseAbml(source).molecule).scaffold).toBe(scaffold);
});

test('escapes user title and comments as text', () => {
  const input = 'VHH[NOTE:<script>alert(1)</script>]';
  const svg = renderAbmlSvg(parseAbml(input).molecule, { interactive: true, title: '"<title>' });
  expect(svg).not.toContain('<script>');
  expect(svg).toContain('&lt;script&gt;');
  expect(svg).toContain('&quot;&lt;title&gt;');
});

test.each([[defaultIgG, 'CH2'], ['VH-CH1-CH2-CH3-CH4|VH-CH1-CH2-CH3-CH4', 'CH3']] as const)(
  'mirrors CH2 inward and CH3 outward in %s', (source, site) => {
    const { molecule } = parseAbml(source);
    const layout = layoutAbml(molecule, false);
    expect(checkDiagramGeometry(layout)).toEqual([]);
    const [left, right] = layout.nodes.filter(({ domain }) => domain.type === site);
    const svg = renderAbmlSvg(molecule, { layout });
    const marks = [...svg.matchAll(/<g data-glyph="glycan" transform="translate\(([^ ]+) ([^)]+)\) scale\(([^ ]+) [^)]+\)">/g)];
    expect(marks).toHaveLength(2);
    for (const [index, node] of [left!, right!].entries()) {
      const [, x, y, sx] = marks[index]!;
      expect(Number(x)).toBe((index === 0) !== (site === 'CH2') ? node.x : node.x + node.width);
      expect(Number(y)).toBe(node.y + node.height / 2 + 18);
      expect(Math.sign(Number(sx))).toBe((index === 0) !== (site === 'CH2') ? -1 : 1);
    }
    const leftGlycan = diagramNodeBoxes(left!)[1]!;
    const rightGlycan = diagramNodeBoxes(right!)[1]!;
    expect(leftGlycan.x < left!.x).toBe(site !== 'CH2');
    expect(rightGlycan.x > right!.x).toBe(site !== 'CH2');
    for (const chain of [left!.chain, right!.chain]) {
      const stem = layout.nodes.filter(node => node.chain === chain && ['H', 'CH2', 'CH3', 'CH4'].includes(node.domain.type));
      expect(new Set(stem.map(node => node.x + node.width / 2)).size).toBe(1);
    }
    expect(renderAbmlSvg(molecule, { layout, glycans: false })).not.toContain('data-glyph="glycan"');
  },
);

test('includes the horizontal glycan in collision geometry without treating its own attachment as an overlap', () => {
  const layout = layoutAbml(parseAbml('CH2-CH3').molecule);
  const [a, b] = layout.nodes;
  expect(checkDiagramGeometry({ ...layout, width: layout.width + a!.width, nodes: [a!, { ...b!, x: a!.x + a!.width + 8, y: a!.y }] }))
    .toEqual(['overlap:glycan:c0d0:c0d1']);
  for (const source of ['CH2', 'CH2!-CH3', 'CH2!-CH3-CH4']) {
    const example = parseAbml(source).molecule;
    expect(checkDiagramGeometry(layoutAbml(example))).toEqual([]);
    expect(renderAbmlSvg(example).includes('data-glyph="glycan"')).toBe(source !== 'CH2!-CH3');
  }
});

test('keeps a deliberately declared Fab S–S label clear of both domain bodies', () => {
  const { molecule } = parseAbml('VH.a(1:3)-CH1(2:4){1}|VL.a(3:1)-CL(4:2){1}');
  const layout = layoutAbml(molecule);
  const svg = renderAbmlSvg(molecule, { layout });
  const match = svg.match(/data-bond-label="S–S"[^>]*><rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/);
  expect(match).toBeTruthy();
  const [x, y, w, h] = match!.slice(1).map(Number);
  const overlaps = layout.nodes.some(node => node.x < x! + w! && x! < node.x + node.width && node.y < y! + h! && y! < node.y + node.height);
  expect(overlaps).toBe(false);
});

test('detects overlap and boxes outside the viewBox', () => {
  const layout = layoutAbml(parseAbml('VL-CL').molecule);
  const [first, second] = layout.nodes;
  if (!first || !second) throw new Error('Expected two nodes');
  expect(checkDiagramGeometry({ ...layout, nodes: [first, { ...second, x: first.x, y: first.y }, { ...second, key: 'out', x: -99 }] })).toEqual(['overlap:c0d0:c0d1', 'out-of-bounds:out']);
});

test('CrossMab light chains and inward-facing KIH marks retain the Fc scaffold', () => {
  const { molecule } = parseAbml('VH-CL-H-CH2-CH3>|VH-CH1-H-CH2-CH3@|VL-CH1|VL-CL');
  const layout = layoutAbml(molecule);
  expect(layout.scaffold).toBe('fc-dimer');
  const svg = renderAbmlSvg(molecule, { layout });
  expect(svg.match(/scale\(-1 1\)/g)).toHaveLength(1);
  expect(svg).toMatch(/data-node="c1d4"[^]*?<path transform="translate\(/);
});

test.each([
  ['fc-dimer', 'VH.a(1:6)-CL(2:8)-H-CH2-CH3>|VH.b(3:9)-CH1(4:10)-H-CH2-CH3@|VL.a(6:1)-L-CH1(8:2)[NOTE:Crossed arm]|VL.b(9:3)-CL(10:4)'],
  ['lanes', 'VH.a(1:3)-CL(2:4)|VL.a(3:1)-L-CH1(4:2)'],
  ['lanes', 'VL.a(3:1)-L-L-CH1(4:2)|VH.a(1:3)-CL(2:4)'],
] as const)('floats paired CrossMab linkers in %s layout (%s)', (scaffold, source) => {
  const { molecule } = parseAbml(source);
  const layout = layoutAbml(molecule);
  const ch1 = layout.nodes.find(node => node.domain.id === (scaffold === 'fc-dimer' ? 8 : 4))!;
  const cl = layout.nodes.find(node => node.domain.id === 2)!;
  const short = layout.nodes.filter(node => node.chain === ch1.chain);
  const [vl, firstLinker] = short;
  const lastLinker = short.at(-2)!;
  const gapStart = armRow(vl!,layout) + vl!.height;
  expect(layout.scaffold).toBe(scaffold);
  expect(armRow(ch1,layout)).toBeCloseTo(armRow(cl,layout));
  expect(armRow(ch1,layout) - gapStart).toBeCloseTo(short.length === 3 ? 22 : 34);
  expect(armRow(firstLinker!,layout) - gapStart).toBeCloseTo(armRow(ch1,layout) - armRow(lastLinker,layout) - lastLinker.height);
  expect(armRow(layout.nodes.find(node => node.chain !== ch1.chain && node.domain.type === 'VH')!,layout)).toBeCloseTo(armRow(vl!,layout));
  if (scaffold === 'fc-dimer') {
    expect(armRow(layout.nodes.find(node => node.domain.id === 10)!,layout)).toBeCloseTo(armRow(cl,layout));
    expect(renderAbmlSvg(molecule, { layout, comments: true })).toContain('>NOTE: Crossed arm</text>');
  }
  expect(checkDiagramGeometry(layout)).toEqual([]);
});

test.each([
  'VH-CL-H-CH2-CH3|VH-CH1-H-CH2-CH3|VL-L-CH1|VL-CL',
  'VH-CL|VL-L-CH1',
])('aligns the crossed Fab in bare topology %s', source => {
  const { molecule } = parseAbml(source);
  const layout = layoutAbml(molecule);
  const ch1 = layout.nodes.find(node => node.role === 'light' && node.domain.type === 'CH1')!;
  const cl = layout.nodes.find(node => node.chain === 0 && node.domain.type === 'CL')!;
  expect(armRow(ch1,layout)).toBeCloseTo(armRow(cl,layout));
  expect(renderAbmlSvg(molecule, { layout })).not.toContain('data-bond-line');
  expect(checkDiagramGeometry(layout)).toEqual([]);
});

test('keeps both short chains stable beside inward Fc glycans', () => {
  const source = 'VH-CH1-H-CH2-CH3|VH-CH1-H-CH2-CH3|VL-CL-X-X|VL-CL';
  const layout = layoutAbml(parseAbml(source).molecule);
  const withoutGlycans = layoutAbml(parseAbml(source.replaceAll('CH2', 'CH2!')).molecule);
  const relativeX = (diagram: ReturnType<typeof layoutAbml>, key: string): number =>
    diagram.nodes.find(node => node.key === key)!.x - diagram.nodes.find(node => node.key === 'c0d3')!.x;
  expect(relativeX(layout, 'c2d0')).toBeCloseTo(relativeX(withoutGlycans, 'c2d0'));
  expect(relativeX(layout, 'c3d0')).toBeCloseTo(relativeX(withoutGlycans, 'c3d0'));
  expect(checkDiagramGeometry(layout)).toEqual([]);
});

test('split fragments share one interaction and public labels hide preset metadata', () => {
  const { molecule } = parseAbml("VL'1(1)-X(2)-VL'2(1:4)|VH(4:1){1}|CH2*[MOD:ENHANCEFCRN, NOTE:YTE][MOD:NOFCGR, NOTE:LALAPG]");
  const layout = layoutAbml(molecule);
  expect(layout.edges.filter(({ kind }) => kind === 'interaction')).toEqual([
    { from: 'c1d0', to: 'c0d2', kind: 'interaction', disulfides: 1 },
  ]);
  const svg = renderAbmlSvg(molecule, { layout });
  expect(svg).not.toContain('YTE / LALAPG');
  expect(svg).not.toContain('@MultiAb:');
});


test('keeps the confirmed S228P in the hover detail of a slim hinge', () => {
  const { molecule } = parseAbml('CH1-H*(1)[MOD:STABILIZATION,NOTE:S228P]-CH2\nASEQ(1)=P;');
  const substitution = { domain_position: 1, eu: 228, observed: 'P', reference: 'S', name: 'S228P' };
  const domainAnnotations: readonly DomainAnnotation[] = [{ domain_id: 1, domain_type: 'H', eu: {
    scheme: 'EU', reference: 'P01861', aseq_sha256: digest('P'), reference_sha256: digest('S'),
    residues: [substitution], substitutions: [substitution], deletions: [], unnumbered: 0, presets: ['S228P'],
  } }];
  expect(renderAbmlSvg(molecule, { comments: false })).not.toContain('>S228P</text>');
  const svg = renderAbmlSvg(molecule, { comments: false, domainAnnotations });
  expect(svg.match(/<g data-node="c0d1">[\s\S]*?<\/g>/)?.[0]).toMatch(/<rect data-glyph="H"[^>]+height="66"[\s\S]*>H<\/text>/);
  expect(renderAbmlSvg(molecule, { interactive: true, domainAnnotations })).toContain("S228P");
  expect(checkDiagramGeometry(layoutAbml(molecule))).toEqual([]);
});

test.each(['+_', '_+'])('faces both signs inward at the Fc interface (%s)', signs => {
  const { molecule } = parseAbml(`CH2-CH3${signs[0]}|CH2-CH3${signs[1]}`);
  const layout = layoutAbml(molecule);
  const svg = renderAbmlSvg(molecule, { layout });
  const [left, right] = layout.nodes.filter(({ domain }) => domain.type === 'CH3');
  const badges = [...svg.matchAll(/<g data-glyph="charge"><circle cx="([^"]+)"/g)];
  expect(svg.match(/r="11" fill="#fff(?:fff)?"\/><path d="[^"]+h10[^"]*"[^>]+stroke-width="2.2"/gi)).toHaveLength(2);
  expect(badges.map(match => Number(match[1]))).toEqual([left!.x + left!.width - 12, right!.x + 12]);
});

test.each([['VH', 'VL', 28], ['VHH', 'VHH', 45], ['CH2', 'VH', 28]] as const)(
  'compacts %s–L–%s independently of LENGTH, with clearance for glycans', (first, last, gap) => {
    for (const length of [1, 99]) {
      const layout = layoutAbml(parseAbml(`${first}-L[LENGTH:${length}]-${last}`).molecule, false);
      const [start, linker, end] = layout.nodes;
      expect(linker).toMatchObject({ width: 18, height: 12 });
      expect(end!.y - (start!.y + start!.height)).toBe(gap);
      expect(checkDiagramGeometry(layout)).toEqual([]);
    }
  },
);

test('changes neither layout nor comment-free SVG when AbML sequences and notes change', () => {
  const topology = 'CH1(1:3)-H(2)|CL(3:1)|CH2*(4)';
  const altered = 'CH1(1:3)[NOTE:Example seam]-H(2)|CL(3:1)|CH2*(4)[MOD:ENHANCEFCRN,NOTE:YTE]';
  const sources = [`${topology}\nASEQ(4)=YTE;`, `${altered}\nASEQ(4)=YTE; ASEQ(1)=AC; DSEQ(2)=GCT;`, `${altered}\nASEQ(4)=YTE; ASEQ(1)=GG;`];
  const molecules = sources.map(source => parseAbml(source).molecule);
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 1, position: 1, chainPosition: 1, chain: 'First', sequence: 'C' },
    right: { domainId: 3, position: 1, chainPosition: 1, chain: 'Second', sequence: 'C' },
    evidence: 'predicted', source: 'Fixture',
  }] };
  const substitutions = [{ domain_position: 1, eu: 252, observed: 'Y', reference: 'M', name: 'M252Y' },
    { domain_position: 2, eu: 254, observed: 'T', reference: 'S', name: 'S254T' },
    { domain_position: 3, eu: 256, observed: 'E', reference: 'T', name: 'T256E' }];
  const domainAnnotations: readonly DomainAnnotation[] = [{ domain_id: 4, domain_type: 'CH2', eu: {
    scheme: 'EU', reference: 'P01857', aseq_sha256: digest('YTE'), reference_sha256: digest('MST'),
    residues: substitutions, substitutions, deletions: [], unnumbered: 0, presets: ['YTE'],
  } }];
  const render = { comments: false, annotations, domainAnnotations };
  const baseline = renderAbmlSvg(molecules[0]!, render);
  expect(baseline).toContain('>YTE</text>');
  expect(baseline).toMatch(/data-disulfide="predicted"[^\n]+data-bond-line="true"/);
  expect(baseline).not.toMatch(/data-bond-line="true"[^>]*stroke-dasharray/);
  expect(renderAbmlSvg(molecules[1]!, { comments: false })).not.toMatch(/data-disulfide|>YTE<|upper-hinge/);
  for (const molecule of molecules.slice(1)) {
    expect(JSON.stringify(layoutAbml(molecule, false))).toBe(JSON.stringify(layoutAbml(molecules[0]!, false)));
    expect(renderAbmlSvg(molecule, render)).toBe(baseline);
  }
  expect(renderAbmlSvg(molecules[1]!, { domainAnnotations })).toContain('>YTE</text>');
  expect(renderAbmlSvg(molecules[1]!, { domainAnnotations })).not.toContain('>NOTE: YTE</text>');
  expect(renderAbmlSvg(molecules[1]!)).not.toContain('@MultiAb:');
});


test('warns when a tandem IgG1 Fab has no adjacent hinge and keeps its declared bond', () => {
  const molecule = projectFixture(`VH-CH1(1:2){1}-L-VH-CH1-H|VL-CL(2:1){1}\nASEQ(1)=${HEAVY_REFERENCES.IgG1.CH1.sequence};`, { 1: { subclass: 'IgG1' } });
  expect(fabTruncationWarnings(molecule, 0)[0]).toContain('without an adjacent hinge');
  expect(fabSubclassBondWarnings(molecule, 0)[0]).toContain('heavy endpoint differs');
  expect(summarizeAbml(molecule).disulfideCount).toBe(1);
});

test('selecting a reference Fab subclass preserves the bond declaration and gold solid path', () => {
  const molecule = projectFixture(defaultIgG.replace('CL(7:2)', 'CL(7:2){1}').replace('CH1(2:7)', 'CH1(2:7){1}'));
  for (const subclass of ['IgG1(REM)', 'IgG4', null] as const) {
    const typed = reviewFcSubclass(molecule, 0, subclass).molecule;
    expect(summarizeAbml(typed).disulfideCount).toBe(1);
    const bond = renderAbmlSvg(typed).match(/<g data-interaction="[^"]+" data-disulfide="declared"[^\n]+/)?.[0];
    expect(bond).toContain('data-bond-count="1"');
    expect(bond).not.toContain('stroke-dasharray');
  }
});

test('a sequence-free VHH split stays unresolved without explicit ASEQ', () => {
  const molecule = projectFixture("VHH'1.a(1)[LENGTH:12]-L[LENGTH:15]-VHH'2.a(1)[LENGTH:99]");
  const split = assembleChains(molecule)[0]!.segments.filter(segment => segment.domain.split !== undefined);
  expect(split.map(segment => segment.origin)).toEqual(['unknown', 'unknown']);
  expect(split.map(segment => segment.sequence)).toEqual([null, null]);
});

test('still reads a legacy directly paired CH2 dimer without diagnostics', () => {
  const source = 'H(1:4){2}-CH2(2:5)-CH3(3:6)|H(4:1){2}-CH2(5:2)-CH3(6:3)';
  const { molecule, diagnostics } = parseAbml(source, { strict: true });
  expect(diagnostics).toEqual([]);
  expect(validateAbml(molecule)).toEqual([]);
  expect(serializeAbml(molecule)).toBe(source);
});

test('fans Fc C-terminal VHH and scFv fusions symmetrically outward without collisions', () => {
  const scfv = 'VH.a(1:10)-CH1(2:11){1}-H(3:14){2}-CH2(4)-CH3(5:16)-L(6)-VL.b(7:9){1}-L(8)-VH.b(9:7){1}|VL.a(10:1)-CL(11:2){1}|VH.a(12:21)-CH1(13:22){1}-H(14:3){2}-CH2(15)-CH3(16:5)-L(17)-VL.b(18:20){1}-L(19)-VH.b(20:18){1}|VL.a(21:12)-CL(22:13){1}';
  const { molecule: scfvMol } = parseAbml(scfv);
  const scfvLayout = layoutAbml(scfvMol, false);
  expect(checkDiagramGeometry(scfvLayout)).toEqual([]);
  const byId = new Map(scfvLayout.nodes.map(node => [node.domain.id, node]));
  const [lCh3, lVl, lVh, rCh3, rVl, rVh] = [5, 7, 9, 16, 18, 20].map(id => byId.get(id)!);
  expect(lVh.x).toBeLessThan(lVl.x);
  expect(lVl.x).toBeLessThan(lCh3.x);
  expect(rCh3.x).toBeLessThan(rVl.x);
  expect(rVl.x).toBeLessThan(rVh.x);
  expect(lCh3.x + 4 - lVl.x).toBe(rVl.x - 4 - rCh3.x);
  expect(lVl.x - lVh.x).toBe(rVh.x - rVl.x);
  const annotations = {
    version: 1 as const,
    arms: [],
    disulfides: [
      { left: { domainId: 7, position: 100, residue: 'C' }, right: { domainId: 9, position: 44, residue: 'C' }, evidence: 'predicted' as const, source: 'dsFv' },
      { left: { domainId: 18, position: 100, residue: 'C' }, right: { domainId: 20, position: 44, residue: 'C' }, evidence: 'predicted' as const, source: 'dsFv' },
    ],
  };
  const svg = renderAbmlSvg(scfvMol, { layout: scfvLayout, comments: false, annotations });
  const labels = [...svg.matchAll(/<text x="([^"]+)" y="([^"]+)"[^>]*>S–S<\/text>/g)]
    .map(([, x, y]) => ({ x: Number(x), y: Number(y) }))
    .filter(({ y }) => y > lCh3.y + lCh3.height);
  expect(labels).toHaveLength(2);
  expect(labels[0]!.y).toBe(labels[1]!.y);
  // The dsFv bond never moves the pair: VH and VL sit side by side exactly as without it, and the badge sits between them.
  expect(lVh.y).toBe(lVl.y);
  expect(labels[0]!.y).toBeGreaterThanOrEqual(lVl.y);
  expect(labels[0]!.y).toBeLessThanOrEqual(lVl.y + lVl.height);
  const plain = layoutAbml(parseAbml(scfv.replace(/(V[LH]\.b\(\d+:\d+\))\{1\}/g, '$1')).molecule, false);
  const fusion = (layout: typeof scfvLayout) => layout.nodes.filter(node => [7, 9, 18, 20].includes(node.domain.id!)).map(({ x, y }) => [x, y]);
  expect(fusion(scfvLayout)).toEqual(fusion(plain));

  const vhh = 'VH.a(1:8)-CH1(2:9){1}-H(3:12){2}-CH2(4)-CH3(5:14)-L(6)-VHH.b(7)|VL.a(8:1)-CL(9:2){1}|VH.a(10:17)-CH1(11:18){1}-H(12:3){2}-CH2(13)-CH3(14:5)-L(15)-VHH.b(16)|VL.a(17:10)-CL(18:11){1}';
  const vhhLayout = layoutAbml(parseAbml(vhh).molecule, false);
  expect(checkDiagramGeometry(vhhLayout)).toEqual([]);
  const vhhById = new Map(vhhLayout.nodes.map(node => [node.domain.id, node]));
  // Approved prototype: a C-terminal VHH steps 64 units outward from the CH3 axis, left chain left, right chain right.
  const mid = (id: number) => vhhById.get(id)!.x + vhhById.get(id)!.width / 2;
  expect(mid(5) - mid(7)).toBe(64);
  expect(mid(16) - mid(14)).toBe(64);
  expect(mid(5) + mid(14)).toBeCloseTo(mid(7) + mid(16), 9);
  expect(vhhById.get(5)!.x).toBe(vhhById.get(4)!.x);
  expect(vhhById.get(14)!.x).toBe(vhhById.get(13)!.x);
  expect(vhhById.get(7)!.y).toBeGreaterThan(vhhById.get(5)!.y + vhhById.get(5)!.height);

  // The whole scFv pair moves out with its VH–VL spacing and chain order intact.
  const scfvMid = (id: number) => byId.get(id)!.x + byId.get(id)!.width / 2;
  expect(scfvMid(5) - scfvMid(7)).toBe(64);
  expect(scfvMid(18) - scfvMid(16)).toBe(64);

  // Light chain with long C-terminal extension still clears the fanned-out Fc tail.
  const crowded = 'VH-CH1-H-CH2-CH3-L-VL-L-VH|VL-CL-X-X-X-X-X|VH-CH1-H-CH2-CH3-L-VL-L-VH|VL-CL-X-X-X-X-X';
  expect(checkDiagramGeometry(layoutAbml(parseAbml(crowded).molecule, false))).toEqual([]);
});

// docs/abml-grammar.md#特异性抗原标注
test('renders optional antigen labels with code fallback and XML escaping', () => {
  const { molecule } = parseAbml('VHH.a[ANTI:Target A]|VH.b[ANTI:A&B]|VL.b|X.c');
  const code = renderAbmlSvg(molecule, { comments: false });
  expect(code).toMatch(/>\.a<\/text>/);
  expect(code).not.toContain('Target A');
  const named = renderAbmlSvg(molecule, { comments: false, specificityDisplay: 'antigen' });
  expect(named.match(/>A&amp;B<\/text>/g)).toHaveLength(2);
  expect(named).toMatch(/>\.c<\/text>/);
});

// docs/abml-grammar.md#特异性抗原标注
test.each([['VEGF-A'], ['PD-L1'], ['CD3ε'], ['HER2']])('writes %s inside the domain at 16–18 units, never truncated', (name) => {
  const { molecule } = parseAbml(`VHH.a[ANTI:${name}]`);
  const svg = renderAbmlSvg(molecule, { comments: false, specificityDisplay: 'antigen' });
  const text = svg.match(new RegExp(`<text[^>]*font-size="(\\d+)"[^>]*data-specificity-antigen="${name}" textLength="([\\d.]+)"[^>]*>${name}</text>`));
  expect(text).not.toBeNull();
  expect(Number(text![1])).toBeGreaterThanOrEqual(16);
  expect(Number(text![1])).toBeLessThanOrEqual(18);
  expect(Number(text![2])).toBeLessThanOrEqual(60);
  expect(svg).not.toContain('data-antigen-label');
  expect(svg).not.toContain('…');
});

// docs/abml-grammar.md#特异性抗原标注
test('moves an antigen name that cannot fit inside to a full-size label beside its domain', () => {
  const label = 'Vascular endothelial growth factor A 受体抗原'.repeat(2);
  const { molecule } = parseAbml(`VHH.a[ANTI:${label}]`);
  const svg = renderAbmlSvg(molecule, { comments: false, specificityDisplay: 'antigen' });
  const group = svg.match(/<g data-antigen-label="([^"]+)"[^>]*>(.*?)<\/g>/s);
  expect(group?.[1]).toBe(label);
  expect(group![2]).toMatch(/<text [^>]*font-size="18"/);
  expect(svg).not.toContain('…');
  const lines = [...group![2].matchAll(/<tspan x="([^"]+)" y="([^"]+)">([^<]+)<\/tspan>/g)];
  expect(lines.map(line => line[3]).join(' ').replace(/\s+/g, '')).toBe(label.replace(/\s+/g, ''));
  // The label and its leader stay inside the exported viewBox.
  const [, vx, vy, vw, vh] = svg.match(/viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/)!.map(Number) as [number, number, number, number, number];
  for (const [, x, y] of lines) {
    expect(Number(x)).toBeGreaterThan(vx!);
    expect(Number(x)).toBeLessThan(vx! + vw!);
    expect(Number(y)).toBeGreaterThan(vy!);
    expect(Number(y)).toBeLessThan(vy! + vh!);
  }
  expect(group![2]).toMatch(/<line /);
});

// docs/abml-grammar.md#特异性抗原标注
test('shares one outside antigen label across a scFv pair and keeps it clear of domains', () => {
  const { molecule } = parseAbml('VH.a-CH1-H-CH2-CH3-L-VL.b[ANTI:Vascular endothelial growth factor A]-L-VH.b|VL.a-CL|VH.a-CH1-H-CH2-CH3-L-VL.b-L-VH.b|VL.a-CL');
  const layout = layoutAbml(molecule, false);
  const svg = renderAbmlSvg(molecule, { comments: false, specificityDisplay: 'antigen', layout });
  expect(svg.match(/data-antigen-label=/g)).toHaveLength(2);
  const boxes = layout.nodes.filter(node => node.domain.type !== 'L').flatMap(node => diagramNodeBoxes(node));
  for (const [, x, y, text] of svg.matchAll(/<tspan x="([^"]+)" y="([^"]+)">([^<]+)<\/tspan>/g)) {
    const width = antigenWidth(text!, 18);
    const box = { x: Number(x) - width / 2, y: Number(y) - 15, width, height: 18 };
    expect(boxes.filter(other => boxesOverlap(box, other))).toEqual([]);
  }
});

// docs/abml-grammar.md#特异性抗原标注
test.each(ABML_LIBRARY.map(entry => [entry.id]))('%s keeps long antigen names clear of every domain, glycan and linker', (id) => {
  const molecule = structuredClone(libraryMolecule(id!));
  const named = new Set<string>();
  for (const chain of molecule.chains) for (const domain of chain.domains) {
    const code = domain.specificity;
    if (code === undefined || named.has(code)) continue;
    named.add(code);
    domain.commentGroups = [[{ key: 'ANTI', value: `Antigen ${code} with a deliberately long full name`, span: { start: 0, end: 0 } }], ...domain.commentGroups];
  }
  const layout = layoutAbml(molecule, false);
  const svg = renderAbmlSvg(molecule, { comments: false, chainLabels: true, specificityDisplay: 'antigen', layout });
  const boxes = layout.nodes.filter(node => node.domain.type !== 'L').flatMap(node => diagramNodeBoxes(node));
  const [, vx, vy, vw, vh] = svg.match(/viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/)!.map(Number) as number[];
  const headings = [...svg.matchAll(/<text data-chain-label="(\d+)" x="([^"]+)" y="([^"]+)"[^>]*>Chain (\d+)</g)];
  expect(headings).toHaveLength(molecule.chains.length);
  for (const [, id, x, y, label] of headings) {
    expect(id).toBe(label);
    const width = antigenWidth('Chain ' + label, 18);
    const box = { x: Number(x) - width / 2, y: Number(y) - 17, width, height: 22 };
    expect(boxes.filter(other => boxesOverlap(box, other))).toEqual([]);
    expect(box.x).toBeGreaterThanOrEqual(vx!);
    expect(box.x + width).toBeLessThanOrEqual(vx! + vw!);
    expect(box.y).toBeGreaterThanOrEqual(vy!);
    expect(box.y + box.height).toBeLessThanOrEqual(vy! + vh!);
    boxes.push(box);
  }
  for (const [, x, y, text] of svg.matchAll(/<tspan x="([^"]+)" y="([^"]+)">([^<]+)<\/tspan>/g)) {
    const width = antigenWidth(text!, 18);
    const box = { x: Number(x) - width / 2, y: Number(y) - 15, width, height: 18 };
    expect(boxes.filter(other => boxesOverlap(box, other))).toEqual([]);
    expect(box.x).toBeGreaterThanOrEqual(vx!);
    expect(box.x + box.width).toBeLessThanOrEqual(vx! + vw!);
    expect(box.y).toBeGreaterThanOrEqual(vy!);
    expect(box.y + box.height).toBeLessThanOrEqual(vy! + vh!);
  }
});

// IgG1 pairs its light chain at hinge C220, so a chain with no light chain there would carry a
// free cysteine. IgG4 needs no equivalent: it has G220 and pairs at CH1 C131.
test.each([
  ['vhh-fc-igg1', ['1:C220S', '2:C220S']],
  ['fc-igg1', ['1:C220S', '2:C220S']],
  ['fab-scfv-fc-igg1-kih', ['3:C220S']],
] as const)('%s carries C220S and no free upper-hinge cysteine', (id, expected) => {
  const entry = ABML_LIBRARY.find(item => item.id === id)!;
  const molecule = withDomainSequences(parseAbml(entry.abml).molecule, entry.sequences);
  const bindings = bindDomainAnnotationsSync(molecule, entry.domainAnnotations);
  const maps = new Map([...bindings].flatMap(([key, binding]) => binding.eu ? [[key, binding.eu] as const] : []));
  expect(molecule.chains.flatMap(({ domains }, chain) => domains.flatMap((domain, index) =>
    domain.type === 'H' ? listDomainFcMutations(molecule, { chain, index }, maps)
      .filter(item => item.localState === 'imported').map(item => `${chain + 1}:${item.local}`) : []))).toEqual(expected);
});

test('Editor Fc geometry matches the approved equal-width prototype independently of evidence', () => {
  for (const id of ['igg1', 'igg1-kih-crossmab-ch1-cl']) {
    const molecule = libraryMolecule(id);
    const layout = layoutAbml(molecule);
    const chain = layout.nodes.filter(node => node.chain === 0);
    expect(chain.find(n => n.domain.type === 'H')).toMatchObject({ width: 28, height: 66 });
    for (const node of chain.filter(n => ['CH2','CH3'].includes(n.domain.type))) expect(node.width).toBe(78);
    expect(renderAbmlSvg(molecule)).toContain('rotate(-28 ');
    expect(checkDiagramGeometry(layout)).toEqual([]);
  }
});

test('Editor diagram exposes distinct hinge partners and never invents residue numbers', () => {
  const entry = ABML_LIBRARY.find(item => item.id === 'igg1-kih-crossmab-ch1-cl')!;
  const molecule = libraryMolecule(entry.id);
  const svg = renderAbmlSvg(molecule, { interactive: true, annotations: entry.annotations!, domainAnnotations: entry.domainAnnotations });
  expect(svg.match(/data-bond-ends=/g)).toHaveLength(5);
  expect(svg).toMatch(/data-hint="H C226 \(EU\) – H C226 \(EU\)/);
  expect(svg).toMatch(/data-hint="H C229 \(EU\) – H C229 \(EU\)/);
  expect(renderAbmlSvg(parseAbml(entry.abml).molecule, { interactive: true })).not.toMatch(/C22[069] \(EU\)/);
});

test.each(['bite', 'scfv', 'fab-scfv-fc-igg1-kih','igg1-scfv-kih-2-1','igg1-scfv-2-2'])('%s folds paired variable domains around individual linker hits', id => {
  const molecule = libraryMolecule(id);
  const svg = renderAbmlSvg(molecule, { interactive: true });
  expect(svg.match(/data-linker-loop/g)).toHaveLength(['bite','igg1-scfv-2-2'].includes(id) ? 2 : 1);
  expect(svg.match(/data-linker-hit/g)).toHaveLength(molecule.chains.flatMap(c => c.domains.filter(d => d.type === 'L')).length);
});

// docs/stage-2-acceptance.md
test.each(['>@', '@>'])('includes the inward KiH protrusion without widening the CH3 body (%s)', roles => {
  const molecule = parseAbml(`H-CH2-CH3${roles[0]}|H-CH2-CH3${roles[1]}`).molecule;
  const layout = layoutAbml(molecule);
  for (const node of layout.nodes.filter(n => n.domain.type === 'CH3')) {
    const ch2 = layout.nodes.find(n => n.chain === node.chain && n.domain.type === 'CH2')!;
    expect([node.x, node.width]).toEqual([ch2.x, ch2.width]);
    const box = diagramNodeBoxes(node)[0]!;
    const reach = roles[node.chain] === '>' ? 22 : 0;
    expect(box.width).toBe(78 + reach);
    expect(box.x).toBe(node.x - (node.fcInward === -1 ? reach : 0));
  }
  expect(checkDiagramGeometry(layout)).toEqual([]);
});

// .specs/prototype/editor-antibody.svg — dimensions in the unscaled SVG viewBox.
test('matches approved domain, bridge and linker proportions', () => {
  const entry = ABML_LIBRARY.find(item => item.id === 'igg1-kih-crossmab-ch1-cl')!;
  const svg = renderAbmlSvg(libraryMolecule(entry.id), { annotations: entry.annotations!, domainAnnotations: entry.domainAnnotations });
  expect(svg).toMatch(/data-glyph="variable"[^>]*stroke-width="4"/);
  expect(svg).toMatch(/font-size="28"[^>]*>VH</);
  expect(svg).toMatch(/font-size="25"[^>]*>\.a</);
  expect(svg).toMatch(/font-size="15"[^>]*>S–S</);
  expect(svg).toMatch(/data-bond-line="true" d="M[^"]+Q[^"]+"[^>]*stroke-width="4.5"/);
  expect(svg).toMatch(/data-linker="[^"]+"[^>]*stroke-width="6"/);
  expect(springPath(svg).match(/Q/g)).toHaveLength(2);
  expect(springPath(renderAbmlSvg(libraryMolecule('tandem-vhh-1-1'))).match(/Q/g)).toHaveLength(4);
});

test('terminal linker preserves folded scFv pairs without losing the terminal node', () => {
  for (const [id, loops] of [['scfv', 1], ['bite', 2], ['igg1-scfv-kih-2-1', 1], ['igg1-scfv-2-2', 2]] as const) {
    const entry = ABML_LIBRARY.find(item => item.id === id)!;
    const source = entry.abml.replace(/VL\.[ab]\(\d+:\d+\)(?=\||$)/, '$&-L(99)[LENGTH:1]');
    const layout = layoutAbml(parseAbml(source).molecule, false);
    expect(layout.nodes.filter(node => node.loop), id).toHaveLength(loops);
    expect(layout.nodes.some(node => node.domain.id === 99)).toBe(true);
    expect(checkDiagramGeometry(layout)).toEqual([]);
  }
});

test.each([['ANST', 2], ['AAST', -1], ['ANPT', -1]] as const)('anchors split CH2 once at EU 297 in %s', (sequence, owner) => {
  const model = parseAbml(`CH2'2(1)[LENGTH:3]-L-CH2'1(1)[LENGTH:1]-CH3 ASEQ(1)=${sequence};`).molecule;
  const domainAnnotations: DomainAnnotation[] = [{ domain_id: 1, domain_type: 'CH2', eu: {
    scheme: 'EU', reference: 'P01857', aseq_sha256: digest(sequence), reference_sha256: digest('ANST'),
    residues: [{ domain_position: 2, eu: 297, observed: sequence[1]!, reference: 'N' }],
    substitutions: [], deletions: [], unnumbered: 3,
  } }];
  const bindings = bindDomainAnnotationsSync(model, domainAnnotations);
  const layout = layoutAbml(model, false, bindings);
  const across = parseAbml(`CH2'1(1)[LENGTH:2]-L-CH2'2(1)[LENGTH:2]-CH3 ASEQ(1)=${sequence};`).molecule;
  expect(layoutAbml(across, false, bindings).nodes.filter(node => node.glycanAtN297)
    .map(node => node.domain.split)).toEqual(owner < 0 ? [] : [1]);
  const incomplete = parseAbml("CH2'2(1)-L-CH2'1(1)-CH3").molecule;
  const fallback = layoutAbml(incomplete, false, bindings).nodes.filter(node => node.glycanDirection !== undefined);
  expect(fallback.map(node => node.domain.split)).toEqual([1]);
  expect(fallback[0]?.glycanAtN297).toBeUndefined();
  expect(layout.nodes.filter(node => node.glycanAtN297).map(node => node.domain.split)).toEqual(owner < 0 ? [] : [owner]);
  expect(renderAbmlSvg(model, { domainAnnotations }).match(/data-glyph="glycan"/g) ?? []).toHaveLength(owner < 0 ? 0 : 1);
  expect(renderAbmlSvg(model).match(/data-glyph="glycan"/g) ?? []).toHaveLength(1);
});

test.each([1, 2, 4, 11])('keeps %i explicit hinge bonds distinct and consistent with the summary', count => {
  const source = `H(1:4){${count}}-CH2(2)-CH3(3:6)|H(4:1){${count}}-CH2(5)-CH3(6:3)`;
  const model = parseAbml(source).molecule;
  const svg = renderAbmlSvg(model);
  if (count > 3) expect(svg).toContain(`data-bond-label="S–S×${count}"`);
  const paths = renderAbmlSvg(model, { labels: false }).match(/<(?:line|path) data-bond-line="true"[^>]+>/g) ?? [];
  expect(paths).toHaveLength(count);
  expect(new Set(paths).size).toBe(count);
  expect(svg).toContain(`data-bond-count="${count}"`);
  expect(summarizeAbml(model)).toMatchObject({ disulfideCount: count, conflictingDisulfidePairs: 0 });
});

test('P5.10 preserves mixed evidence with a single solid badge', () => {
  const { molecule } = parseAbml('VH(1:3){3}-L[LENGTH:15]-VL(3:1){3}');
  const bonds = (['annotated', 'predicted', 'canonical'] as const).map((evidence, index) => ({
    left: { domainId: 1, position: 44 + index, chainPosition: 44 + index, chain: 'A', sequence: 'C' },
    right: { domainId: 3, position: 100 + index, chainPosition: 232 + index, chain: 'A', sequence: 'C' },
    evidence, source: 'Fixture',
  }));
  const svg = renderAbmlSvg(molecule, { annotations: { version: 1, arms: [], disulfides: bonds }, interactive: true });
  expect(svg).toContain('data-disulfide="mixed"');
  expect(svg).not.toMatch(/data-bond-line="true"[^>]*stroke-dasharray/);
  expect(svg.match(/data-bond-label=/g)?.length ?? 0).toBeLessThanOrEqual(1);
  expect(svg).toContain('data-bond-count="3"');
  expect(svg).toContain('predicted bond');
  expect(svg).toContain('canonical bond');
});

test('P7 keeps evidence on bonds and names each chain once', () => {
  const entry = ABML_LIBRARY.find(item => item.id === 'igg1')!;
  const svg = renderAbmlSvg(libraryMolecule(entry.id), { interactive: true, chainLabels: true,
    annotations: entry.annotations!, domainAnnotations: entry.domainAnnotations });
  expect(svg).not.toMatch(/data-domain-comments="[^"]*C(214|220|226|229) /);
  expect(svg).toMatch(/data-hint="[^"]*C220 /);
  expect(svg.match(/font-size="18"[^>]*>Chain \d+<\/text>/g)).toHaveLength(4);
});

test('P7 separates chain headings for two-digit numbers', () => {
  const svg = renderAbmlSvg(parseAbml(Array(12).fill('VHH').join('|')).molecule, { chainLabels: true });
  expect(svg).toMatch(/font-size="18"[^>]*>Chain 12<\/text>/);
});

test.each(['VH','VL','VHH'])('P7 shows the %s antigen once and keeps the note', type => {
  const svg = renderAbmlSvg(parseAbml(`${type}.a(1)[ANTI:CD3,NOTE:Manual]`).molecule, { interactive: true, specificityDisplay: 'antigen' });
  expect(svg).toMatch(/data-domain-hint="[^"]*CD3"/);
  expect(svg).toContain('data-domain-comments="NOTE: Manual"');
});

test.each([['[LENGTH:10]', '', '10'], ['', ' ASEQ(2)=GGGG;', '4'], ['', '', '?']])('P7 linker %s %s', (length, sequence, size) => {
  const svg = renderAbmlSvg(parseAbml(`H(1)-L(2)${length}-VL(3)${sequence}`).molecule, { interactive: true });
  expect(svg).toContain(`data-domain-comments="H → VL · ${size} aa"`);
});

test.each([
  ['igg1-kih-crossmab-ch1-cl', 'c2d1', 'c3d2', 5],
  ['igg1-kih-crossmab-2-1', 'c2d5', 'c4d2', 6],
  ['igg4', 'c0d1', 'c1d1', 4],
] as const)('%s draws the declared constant-domain bridge without site annotations', (id, a, b, total) => {
  const molecule = parseAbml(ABML_LIBRARY.find(entry => entry.id === id)!.abml).molecule;
  const layout = layoutAbml(molecule, false);
  const reversed = { ...layout, edges: layout.edges.map(edge =>
    edge.from === a && edge.to === b ? { ...edge, from: b, to: a } : edge) };
  for (const options of [{}, { interactive: true }, { layout: reversed }]) {
    const svg = renderAbmlSvg(molecule, { ...options, labels: true });
    const pair = (sep: string) => `(?:${a}${sep}${b}|${b}${sep}${a})`;
    expect(svg).toMatch(new RegExp(`data-interaction="${pair(':')}" data-disulfide="declared"[^>]*><path data-bond-line="true"`));
    const front = svg.match(new RegExp(`<g data-bond-ends="${pair(' ')}"[^>]*>(.*?)</g>`, 's'))?.[1];
    expect(front?.match(/fill="#ffdf83"/g)).toHaveLength(2);
    expect(front?.match(/data-bond-label="S–S"/g)).toHaveLength(1);
    expect(svg.match(/data-bond-label="S–S"/g)).toHaveLength(total);
    expect(svg).not.toContain('data-part="upper-hinge"');
  }
  expect(renderAbmlSvg(molecule, { labels: false })).not.toContain('data-bond-label=');
});

test.each([
  ['fab-igg1', ['c0d2 c1d1'], 1],
  ['fab2-igg1', ['c0d2 c1d1', 'c2d2 c3d1'], 4],
  ['VH.a(1:2){1}|VL.a(2:1){1}', ['c0d0 c1d0'], 1],
  ['VL.a(2:1){1}|VH.a(1:2){1}', ['c0d0 c1d0'], 1],
] as const)('%s gives each interchain bridge two visible endpoints', (sample, pairs, count) => {
  const { molecule } = parseAbml(ABML_LIBRARY.find(item => item.id === sample)?.abml ?? sample);
  for (const interactive of [true, false]) {
    const svg = renderAbmlSvg(molecule, { interactive });
    for (const pair of pairs) {
      const front = svg.match(new RegExp(`<g data-bond-ends="${pair}"[^>]*>(.*?)</g>`, 's'))?.[1];
      expect(front?.match(/fill="#ffdf83"/g)).toHaveLength(2);
      expect(front).toContain('data-bond-label="S–S"');
      if (interactive) expect(front).toContain('pointer-events="stroke"');
      expect(svg).toContain(`data-interaction="${pair.replace(' ', ':')}"`);
    }
    expect(svg.match(/data-bond-label=/g)).toHaveLength(count);
  }
  const plain = renderAbmlSvg(molecule, { labels: false });
  expect(plain).not.toContain('data-bond-label=');
  expect(plain.match(/fill="#ffdf83"/g)).toHaveLength(count * 2);
});

test('does not add bridges for a pairing alone or change single-chain and multi-bond Fv paths', () => {
  for (const code of ['VH(1:2)|VL(2:1)', 'VH(1:2){2}|VL(2:1){2}']) {
    expect(renderAbmlSvg(parseAbml(code).molecule)).not.toContain('data-bond-ends=');
  }
});

test.each([
  [defaultIgG, 2],
  ['VL.a(2:1)|VH.a(1:2)', 1],
  ['VH.a(1)|VL.a(2)', 2],
  ['VH.a(1:2,3)|VL.a(2:1)|VL.a(3:1)', 3],
  ['VHH.a|VHH.a', 2],
  ['VL.a-L-VH.a-L-VL.a-L-VH.a', 2],
] as const)('external labels only merge unambiguous pairs in %s', (code, count) => {
  const { molecule } = parseAbml(code.replace(/^[^|-]+/, '$&[ANTI:Claudin 18.2]'));
  const svg = renderAbmlSvg(molecule, { specificityDisplay: 'antigen' });
  expect(svg.match(/data-antigen-label="Claudin 18.2"/g)).toHaveLength(count);
  expect(renderAbmlSvg(molecule)).not.toContain('data-antigen-label=');
});

test('only static opt-in renders callouts, interactive notes remain accessible', () => {
  const { molecule } = parseAbml('CH2(1)[NOTE:Review & verify]-CH3(2)[MOD:NOPROTEINA]');
  for (const options of [{}, { comments: false }, { comments: true }]) {
    const svg = renderAbmlSvg(molecule, options);
    expect(svg.includes('fill="#f1f5f9"')).toBe('comments' in options && options.comments);
    expect(svg).not.toContain('data-domain-comments');
    const canvas = renderAbmlSvg(molecule, { ...options, interactive: true });
    expect(canvas).not.toContain('fill="#f1f5f9"');
    expect(canvas).toContain('data-domain-comments="NOTE: Review &amp; verify"');
    expect(canvas).toContain('MOD: No Protein A binding');
  }
});

test.each([[214, undefined], [107, 'A']] as const)('formats Kabat C%s with its insertion and preserves domain fallback', (eu, insertion) => {
  const { molecule } = parseAbml('CH1(1:2){1}|CL(2:1){1}\nASEQ(1)=C;ASEQ(2)=C;');
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 1, position: 1, sequence: 'C', chain: 'A', chainPosition: 1 },
    right: { domainId: 2, position: 1, sequence: 'C', chain: 'B', chainPosition: 1 }, evidence: 'annotated', source: 'fixture',
  }] };
  const domainAnnotations: DomainAnnotation[] = [{ domain_id: 2, domain_type: 'CL', eu: {
    scheme: 'EU', coordinate_system: 'Kabat', reference: 'P0CG04', reference_sha256: digest('C'), aseq_sha256: digest('C'),
    residues: [{ domain_position: 1, eu, ...(insertion ? { insertion } : {}), observed: 'C', reference: 'C' }],
    substitutions: [], deletions: [], unnumbered: 0,
  } }];
  const site = `CL C${eu}${insertion ?? ''} (Kabat)`;
  const svg = renderAbmlSvg(molecule, { interactive: true, annotations, domainAnnotations });
  expect(svg).toContain(`CH1 C1 (Domain position) – ${site}`);
  const heavy: DomainAnnotation = { domain_id: 1, domain_type: 'CH1', eu: {
    scheme: 'EU', reference: 'P01857', reference_sha256: digest('C'), aseq_sha256: digest('C'),
    residues: [{ domain_position: 1, eu: 131, observed: 'C', reference: 'C' }],
    substitutions: [], deletions: [], unnumbered: 0,
  } };
  const both = renderAbmlSvg(molecule, { interactive: true, annotations, domainAnnotations: [heavy, ...domainAnnotations] });
  expect(both).toContain(`aria-label="CH1 C131 (EU) – ${site}`);
  const stale = { ...domainAnnotations[0]!, eu: { ...domainAnnotations[0]!.eu!, aseq_sha256: digest('A') } };
  const fallback = renderAbmlSvg(molecule, { interactive: true, annotations, domainAnnotations: [heavy, stale],
    formatHoverText: text => text === 'Domain position' ? '域内位置' : text });
  expect(fallback).toContain('CH1 C131 (EU) – CL C1 (域内位置)');
  expect(fallback).not.toContain('(Kabat)');
});

test('keeps a tight dsFv badge centred between its anchors inside the exported view', () => {
  const { molecule } = parseAbml('VH(1:2){1}|VL(2:1){1}');
  const frame = layoutAbml(molecule, false);
  const nodes = frame.nodes.map(node => node.chain === 1 ? { ...node, x: 108 } : node);
  const svg = renderAbmlSvg(molecule, { layout: { ...frame, nodes } });
  const [, x, y] = svg.match(/data-bond-label="S–S"[^>]*><rect x="([^"]+)" y="([^"]+)"/) ?? [];
  expect(x).toBeDefined();
  const box = { x: Number(x), y: Number(y), width: 30, height: 19 };
  const edges = svg.match(/viewBox="([^"]+)"/)![1]!.split(' ').map(Number);
  expect(box.y).toBeGreaterThanOrEqual(edges[1]!);
  expect(box.y + box.height).toBeLessThanOrEqual(edges[1]! + edges[3]!);
});

test('places the two external Fab labels on opposite sides at variable-domain height', () => {
  const { molecule } = parseAbml(defaultIgG.replace('VH.a(1:6)', 'VH.a(1:6)[ANTI:Target A]'));
  const layout = layoutAbml(molecule, false);
  const svg = renderAbmlSvg(molecule, { layout, specificityDisplay: 'antigen' });
  const labels = [...svg.matchAll(/data-antigen-label="Target A"[^>]*><line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/g)];
  expect(labels).toHaveLength(2);
  expect(labels.map(m => Math.sign(Number(m[3]) - Number(m[1]))).sort()).toEqual([-1, 1]);
  for (const m of labels) expect(Number(m[2])).toBeCloseTo(Number(m[4]));
});

// docs/en/dev/setup-and-architecture.md — Local scFv layout
test.each(['-L', '-L[LENGTH:1]', '-L-VHH', '-L-X', '-L-VL(23:24)-L-VH(24:23)'])('folds extended Fc tail %s', suffix => {
  const abml = ABML_LIBRARY.find(x => x.id === 'igg1-scfv-2-2')!.abml;
  const molecule = parseAbml(abml.replace('|', suffix + '|')).molecule;
  const layout = layoutAbml(molecule);
  const [a, , b, next] = layout.nodes.slice(6);
  expect(renderAbmlSvg(molecule, { layout }).match(/data-linker-loop/g)).toHaveLength(suffix.includes('VL') ? 3 : 2);
  expect([a!.x - b!.x, a!.y - b!.y]).toEqual([104, 0]);
  expect(next!.y).toBeGreaterThan(b!.y + b!.height);
  expect(checkDiagramGeometry(layout)).toEqual([]);
});

test.each(['VHH-L-VH(1:2)-L-VL(2:1)', 'VH(1:2)-L-VL(2:1)-L'])('folds extended arm %s', prefix => {
  const layout = layoutAbml(parseAbml(prefix + '-H-CH2-CH3|H-CH2-CH3').molecule);
  const a = layout.nodes.find(n => n.domain.id === 1)!;
  const b = layout.nodes.find(n => n.domain.id === 2)!;
  expect(layout.nodes.filter(n => n.loop)).toHaveLength(1);
  expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(104);
  const first = layout.nodes[0]!;
  if (first.domain.type === 'VHH') expect(Math.hypot(a.x - first.x, a.y - first.y)).toBeLessThan(210);
  expect(checkDiagramGeometry(layout)).toEqual([]);
});

test.each(['-L', '-L-X', '-L-X|VHH', '-L-VH(3:4)-L-VL(4:3)-L-X'])('folds extended lane %s', tail => {
  const layout = layoutAbml(parseAbml('VL(1:2)-L-VH(2:1)' + tail).molecule);
  expect(layout.nodes.filter(n => n.loop)).toHaveLength(tail.includes('VL') ? 2 : 1);
  expect(layout.nodes[2]!.y).toBe(layout.nodes[0]!.y);
  expect(checkDiagramGeometry(layout)).toEqual([]);
});

test.each(['VH-L-VL', 'VH(1:2)-L-VL(2)', 'VH(1:2,3)-L-VL(2:1)-VL(3:1)', 'VH(1:2)-VL(2:1)', 'VH(1:2)-L|VL(2:1)'])('rejects ambiguous local fold %s', source => {
  expect(layoutAbml(parseAbml(source).molecule).nodes.some(n => n.loop)).toBe(false);
});

test('sketch mode keeps geometry and drops every text label and callout', () => {
  const molecule = parseAbml(defaultIgG + '[NOTE:callout]').molecule;
  const full = renderAbmlSvg(molecule, { chainLabels: true, comments: true, moleculeName: 'Name' });
  const sketch = renderAbmlSvg(molecule, { chainLabels: true, comments: true, moleculeName: 'Name', sketch: true });
  expect(full).toMatch(/<text/);
  expect(sketch).not.toMatch(/<text/);
  expect(sketch.length).toBeLessThan(full.length);
  expect(sketch).toMatch(/<path|<rect|<line/);
});

test('transparent format sketch omits surface and label space', () => {
  const draw = (name: string) => renderAbmlSvg(parseAbml('VH.' + name).molecule,
    { transparent: true, labels: false, chainLabels: false, comments: false });
  expect(draw('a')).not.toMatch(/<text|<\/defs>\s*<rect/);
  expect(draw('a').match(/viewBox="[^"]+"/)?.[0]).toEqual(draw('LongTarget').match(/viewBox="[^"]+"/)?.[0]);
  expect(renderAbmlSvg(parseAbml('VH').molecule)).toMatch(/<\/defs>\s*<rect/);
});

test.each(['IgG2','IgG3','IgG4'] as const)('reviews non-IgG1 Fab declarations without assigning C220 to %s', subclass => {
  const model = (s: string) => withDomainMetadata(parseAbml(s).molecule, {2:{subclass}});
  const ch1 = model('VH(1)-CH1(2:5){1}|VL(4)-CL(5:2){1}');
  expect(fabTruncationWarnings(ch1,0)).toEqual([]);
  expect(fabSubclassBondWarnings(ch1,0)).toEqual([]);
  const hinge = model('VH(1)-CH1(2:5)-H(3:5){1}|VL(4)-CL(5:2,3){0,1}');
  expect(fabSubclassBondWarnings(hinge,0)).toHaveLength(1);
});

test('routes the 35 aa scFab linker between columns and draws a straight CL–H bond', () => {
  const source = 'VL.a(1:4)-CL(2:5,6){0,1}-L(3)[LENGTH:35]-VH.a(4:1)-CH1(5:2)-H(6:2,16){1,2}-CH2(7)-CH3>(8:18)|H(16:6){2}-CH2(17)-CH3@(18:8)';
  const svg = renderAbmlSvg(parseAbml(source).molecule, { interactive: true });
  expect(svg).toMatch(/data-linker="c0d1:c0d3"[^>]*d="M[^"]+C[^"]+L[^"]+C[^"]+"[^>]*data-linker-loop="true"/);
  expect(svg).toMatch(/data-interaction="c0d1:c0d5"[^>]*><line data-bond-line="true"/);
});

const linkedFab = 'VL(1:4){1}-CL(2:5){1}-L(3)[LENGTH:35]-VH(4:1){1}-CH1(5:2){1}';
test.each([
  [linkedFab, 0],
  [linkedFab + '-H(6:16){2}-CH2(7)-CH3(8:18)|H(16:6){2}-CH2(17)-CH3(18:8)', 0],
  ['H(6:16){2}-CH2(7)-CH3(8:18)-L(9)-' + linkedFab + '|H(16:6){2}-CH2(17)-CH3(18:8)', 4],
] as const)('draws straight same-module scFab bonds in %s', (source, offset) => {
  const svg = renderAbmlSvg(parseAbml(source).molecule, { interactive: true });
  for (const i of [offset, offset + 1]) {
    const group = svg.split(`data-interaction="c0d${i}:c0d${i + 3}"`)[1];
    const line = group?.match(/^[^>]*><line data-bond-line="true" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/);
    expect(line).toBeTruthy();
    const [x, y, u, v] = line!.slice(1).map(Number);
    expect(Math.hypot(x! - u!, y! - v!)).toBeCloseTo(i === offset ? 22 : 92);
  }
  const badge = svg.split(`data-bond-ends="c0d${offset} c0d${offset + 3}"`)[1]?.split('</g>')[0];
  expect(badge).toContain('data-bond-label="S–S"');
  expect(badge).not.toContain('stroke-width="1.5"');
  if (offset) expect(svg.match(/data-linker="c0d2:c0d4"[^>]+/)?.[0]).toContain(' C');
});

test('uses a regular wave entering a tilted scFab', () => {
  const source = 'VHH(9)-L(10)-' + linkedFab + '-H(6:16){2}-CH2(7)-CH3(8:18)|H(16:6){2}-CH2(17)-CH3(18:8)';
  const svg = renderAbmlSvg(parseAbml(source).molecule, { interactive: true });
  expect(svg.match(/data-linker="c0d0:c0d2"[^>]+/)?.[0]).toContain('Q');
});

test.each([0, 4, 5])('selects the upright scFab entry curve at %i units of offset', offset => {
  const molecule = parseAbml('H(6:16){2}-CH2(7)-CH3(8:18)-L(9)-' + linkedFab + '|H(16:6){2}-CH2(17)-CH3(18:8)').molecule;
  const layout = layoutAbml(molecule, false);
  const start = domainAnchor(layout.nodes.find(n => n.key === 'c0d2')!, 'end');
  const end = domainAnchor(layout.nodes.find(n => n.key === 'c0d4')!, 'start');
  const nodes = layout.nodes.map(n => n.key === 'c0d2' ? { ...n, x: n.x + end[0] - start[0] + offset } : n);
  const svg = renderAbmlSvg(molecule, { layout: { ...layout, nodes }, interactive: true });
  expect(svg.match(/data-linker="c0d2:c0d4"[^>]+/)?.[0]).toContain(offset > 4 ? ' C' : 'Q');
});

test('keeps H44C/L100C evidence and draws no VH–VL bond without it', () => {
  const molecule = parseAbml(linkedFab.replaceAll('{1}', '')).molecule;
  expect(renderAbmlSvg(molecule)).not.toContain('data-interaction="c0d0:c0d3"');
  const svg = renderAbmlSvg(molecule, { annotations: { version: 1, arms: [], disulfides: [{
    left: { domainId: 1, position: 100, residue: 'C' }, right: { domainId: 4, position: 44, residue: 'C' },
    evidence: 'predicted', source: 'dsFv',
  }] } });
  expect(svg).toMatch(/data-interaction="c0d0:c0d3" data-disulfide="predicted"[^>]*><line data-bond-line="true"/);
});

test('paints all gold bridges above domains and below their hit targets', () => {
  const svg = renderAbmlSvg(parseAbml(ABML_LIBRARY.find(entry => entry.id === 'igg4')!.abml).molecule,{interactive:true});
  expect(svg.indexOf('data-interaction=')).toBeGreaterThan(svg.lastIndexOf('data-node='));
  expect(svg.lastIndexOf('data-interaction=')).toBeLessThan(svg.indexOf('data-bond-ends='));
});

test('faces paired interfaces and rotates charges with the arm', () => {
  const source = 'VH>+.a(1:6)-CH1@(2:7)-H(3:10){2}-CH2>(4:11)-CH3@(5:12)|VL@_.a(6:1)-CL>(7:2)|VH.b(8:13)-CH1(9:14)-H(10:3){2}-CH2@(11:4)-CH3>(12:5)|VL.b(13:8)-CL(14:9)';
  const svg = renderAbmlSvg(parseAbml(source).molecule);
  const node = (key: string) => svg.split('data-node="'+key+'"')[1]!.split('data-node=')[0]!;
  // Knob chain 2 sits left, Hole chain 0 right; mirroring follows the swapped sides.
  for (const key of ['c0d3','c0d4','c1d0','c1d1']) expect(node(key)).toContain('scale(-1 1)');
  for (const key of ['c0d0','c0d1','c2d3','c2d4']) expect(node(key)).not.toContain('scale(-1 1)');
  for (const key of ['c0d0','c1d0']) expect(node(key)).toMatch(/rotate\(28(?:(?!<\/g>)[\s\S])*data-glyph="charge"/);
});

test.each([linkedFab, ABML_LIBRARY.find(e => e.id === 'igg4')!.abml])('raises aligned CL–CH1 endpoints without shrinking the badge in %s', source => {
  const mol = parseAbml(source).molecule;
  const layout = layoutAbml(mol, false);
  const svg = renderAbmlSvg(mol, { layout, interactive: true });
  const cl = layout.nodes.find(n => n.domain.type === 'CL')!;
  const group = svg.split('<g data-bond-ends=').slice(1).find(g => g.split('"')[1]?.split(' ').includes(cl.key))!.split('</g>')[0]!;
  const [x,y] = domainAnchor(cl,'end');
  const r = (cl.angle ?? 0)*Math.PI/180;
  const dots = [...group.matchAll(/<circle cx="([^"]+)" cy="([^"]+)" r="4.5"/g)];
  expect(dots).toHaveLength(2);
  expect(Math.min(...dots.map(d => Math.hypot(+d[1]! - x - 14*Math.sin(r), +d[2]! - y + 14*Math.cos(r))))).toBeCloseTo(0);
  expect(group).toContain('font-size="15"');
  expect(group).toContain('width="30" height="19"');
  expect(group).toContain('stroke-width="24"');
});

test('draws every VH–VL bridge as dots plus a rotated S–S badge low on the facing sides', () => {
  const sources = ['VH(1:3){1}-L[LENGTH:15]-VL(3:1){1}', 'VH.a(1:2){1}|VL.a(2:1){1}'];
  for (const source of sources) {
    const { molecule } = parseAbml(source);
    const layout = layoutAbml(molecule, false);
    const svg = renderAbmlSvg(molecule, { layout, interactive: true });
    const group = svg.split('<g data-bond-ends=')[1]!.split('</g>')[0]!;
    expect(group.match(/<circle /g), source).toHaveLength(2);
    expect(group).toContain('S–S');
    const [, x1, y1, x2, y2] = svg.match(/<line data-bond-line="true" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/)!.map(Number) as number[];
    const [a, b] = layout.nodes;
    expect(y1).toBeCloseTo(a!.y + a!.height - 14, 5);
    expect(y1).toBe(y2);
    expect(Math.abs(x2! - x1!)).toBeGreaterThan(0);
    expect(b).toBeDefined();
  }
});

test('keeps rotated + and _ charge badges in sketch mode', () => {
  const source = 'VH>+.a(1:6)-CH1@(2:7)-H(3:10){2}-CH2>(4:11)-CH3@(5:12)|VL@_.a(6:1)-CL>(7:2)|VH.b(8:13)-CH1(9:14)-H(10:3){2}-CH2@(11:4)-CH3>(12:5)|VL.b(13:8)-CL(14:9)';
  const svg = renderAbmlSvg(parseAbml(source).molecule, { sketch: true });
  expect(svg).not.toMatch(/<text/);
  expect(svg).toMatch(/rotate\(28(?:(?!<\/g>)[\s\S])*data-glyph="charge"/);
  expect(svg.match(/data-glyph="charge"/g)).toHaveLength(2);
});
