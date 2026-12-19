import { describeCrossMabBond, exchangeEvidence, restoreFabBoundary } from "./crossmab.js";
import { projectFixture } from './project-fixture.js';
import { expect, test } from 'vitest';
import { annotateCrossMabArm, assembleChains, crossMabDetails, editAbmlDisulfide, exchangeCrossMabArm, findFvUnits, layoutAbml, parseAbml, readStructureAnnotations, residueDisulfideDetails, fabCrossoverTopology, reviewAntibodyEngineering, renderAbmlDiagram, renderAbmlSvg, renderBatchRow, serializeAbml, summarizeAbml, validatedStructureAnnotations } from '@multiab/core';
import type { StructureAnnotations } from '@multiab/core';

const source = ['VH(1)-CH1(2:7)-H(3)[LENGTH:8]-CH2(4)-CH3(5)|VL(6)-CL(7:2)|VHH(8)',
  'ASEQ(1)=AAAA;', 'ASEQ(2)=DKKV;', 'ASEQ(3)=EPKSCDKT;', 'ASEQ(6)=LLLL;', 'ASEQ(7)=GEC;'].join('\n');

test('does not display a residue bond when a stale junction invalidates its assembled segment', () => {
  const text = 'VH(1)-CH1(2:3){1}|CL(3:2){1}\nASEQ(1)=AA;ASEQ(2)=AC;ASEQ(3)=C;';
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 2, position: 2, sequence: 'AC', chain: 'A', chainPosition: 4 },
    right: { domainId: 3, position: 1, sequence: 'C', chain: 'B', chainPosition: 1 }, evidence: 'annotated', source: 'fixture',
  }] };
  expect(residueDisulfideDetails(parseAbml(text).molecule, annotations)).toHaveLength(1);
  const stale = projectFixture(text, { 2: { junctionEdit: { edit: { kind: 'insert', residue: 'S' }, v: 'VH',
    c: 'CH1', source: 'ASEQ', size: 2, prefix: 'AC' } } });
  expect(assembleChains(stale)[0]!.segments[1]!.sequence).toBeNull();
  expect(residueDisulfideDetails(stale, annotations)).toEqual([]);
  expect(validatedStructureAnnotations(stale, annotations)).toBeUndefined();
});

test('keeps the hinge suffix with CH1 during one-arm exchange and attaches the bond to the moved upper hinge', () => {
  const { molecule, arm } = annotateCrossMabArm(parseAbml(source).molecule, 2, 'EPKSC', 'Reviewed sample');
  const annotations: StructureAnnotations = { version: 1, arms: [arm] };
  const abml = serializeAbml(molecule);
  const parsed = {...parseAbml(abml).molecule,sequences:molecule.sequences};
  const [conventional] = crossMabDetails(parsed, annotations);
  expect(conventional).toMatchObject({ crossed: false, upperEnd: 13, clEnd: 7 });
  if (!conventional) throw new Error('Missing conventional annotation');
  expect(describeCrossMabBond(conventional)).toMatch(/C13 ↔ .* C7 · [^·]+$/);
  const swappedText = exchangeCrossMabArm(abml, conventional);
  expect(swappedText.split('\n')[0]).toBe('VH(1)-CL(7:2)-H(3)[LENGTH:3]-CH2(4)-CH3(5)|VL(6)-CH1(2:7)|VHH(8)');
  expect(swappedText.split('\n').slice(1)).toEqual(abml.split('\n').slice(1));
  const next = {...parseAbml(swappedText).molecule,sequences:parsed.sequences};
  expect(crossMabDetails(next, annotations)[0]).toMatchObject({ crossed: true, ch1: { chain: 1 }, cl: { chain: 0 }, upperEnd: 13, clEnd: 7 });
  const layout = layoutAbml(next);
  const svg = renderAbmlSvg(next, { annotations, layout });
  expect(svg).toContain('data-node="c1d1"');
  expect(svg).toContain('data-part="upper-hinge"');
  for (const diagram of [svg, renderAbmlSvg(next, { annotations, interactive: true })]) {
    expect(diagram).not.toContain('<title');
    expect(diagram).toMatch(/aria-label="[^"]+"[^>]*>\s*<desc>[^<]+/);
  }
  expect(svg).not.toMatch(/Cys\d+/);
  const bond = svg.match(/<g data-bond="2"[^>]*><line data-bond-line="true" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/)?.slice(1).map(Number);
  const cl = layout.nodes.find(({ key }) => key === 'c0d1')!;
  const ch1 = layout.nodes.find(({ key }) => key === 'c1d1')!;
  for (const angle of [0, -28, 28]) {
    const node = { ...ch1, angle, x: 750, y: 900 };
    const isolated = { ...layout, nodes: [node], edges: [], labels: [], width: 1, height: 1 };
    const { bounds, svg: detail } = renderAbmlDiagram(next, { layout: isolated, annotations });
    expect(detail).toContain(`viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}"`);
    const theta = angle * Math.PI / 180;
    for (const dx of [-6, 6]) for (const dy of [node.height / 2, node.height / 2 + 24]) {
      const x = node.x + node.width / 2 + dx * Math.cos(theta) - dy * Math.sin(theta);
      const y = node.y + node.height / 2 + dx * Math.sin(theta) + dy * Math.cos(theta);
      expect(bounds.x + bounds.width).toBeGreaterThanOrEqual(x + 4);
      expect(bounds.y + bounds.height).toBeGreaterThanOrEqual(y + 4);
    }
  }
  expect(bond).toEqual([cl.x + cl.width / 2, cl.y + cl.height / 2, ch1.x + ch1.width / 2, ch1.y + ch1.height + 24]);
  expect(bond?.[1]).not.toBe(bond?.[3]);
  expect(renderAbmlSvg(next)).not.toContain('data-bond');
  const edited = parseAbml(swappedText.split('\n')[0]!.replace('CH1(2:7)', 'CH1(2:7)[NOTE:@MultiAb:junction=ignored]')
    + '\nASEQ(2)=GG;').molecule;
  expect(crossMabDetails(edited, annotations)).toEqual([]);
  expect(renderAbmlSvg(edited, { annotations, comments: false })).toBe(renderAbmlSvg(next, { annotations, comments: false }));
});

const igg4Boundary = [
  'VH(1)-CL(2:7)-H(3)-CH2(4)-CH3(5)|VL(6)-CH1(7:2)|VHH(8)',
  // Patent SEQ IDs 169/166 at the disclosed junction. Surrounding modules are shortened fixtures.
  'ASEQ(1)=VVVV;', 'ASEQ(2)=APTECS;', 'ASEQ(3)=ESKYGPPCPSCPA;', 'ASEQ(4)=PEF;', 'ASEQ(5)=GQP;',
  'ASEQ(6)=YYYY;', 'ASEQ(7)=FPLAPCSRDKKV;', 'ASEQ(8)=QQQQ;',
].join('\n');

test('holds a known IgG4 CH1–CL-only transfer apart from any disulfide evidence', () => {
  const raw = parseAbml(igg4Boundary).molecule;
  const { molecule, arm } = annotateCrossMabArm(raw, 7, '', 'US20220227876A1 §6.4.2, SEQ IDs 169/166');
  const annotations = readStructureAnnotations(JSON.parse(JSON.stringify({ version: 1, arms: [arm] })));
  const [details] = crossMabDetails(molecule, annotations);
  expect(details).toMatchObject({ crossed: true, canExchange: true, arm: { upper: '', bond: 'unknown' } });
  expect(details?.bondPositions).toBeUndefined();
  expect(summarizeAbml(molecule, annotations).disulfideCount).toBe(0);
  expect(renderAbmlSvg(molecule, { annotations })).not.toMatch(/data-bond|data-part="upper-hinge"/);
  const swapped = exchangeCrossMabArm(igg4Boundary, details!);
  const back = parseAbml(swapped).molecule;
  expect(assembleChains(back).map(chain => chain.sequence)).toEqual(['VVVVFPLAPCSRDKKVESKYGPPCPSCPAPEFGQP', 'YYYYAPTECS', 'QQQQ']);
  expect(exchangeCrossMabArm(swapped, crossMabDetails(back, annotations)[0]!)).toBe(igg4Boundary);
  const unknown = annotateCrossMabArm(raw, 7, null, 'Topology only');
  const [unresolved] = crossMabDetails(unknown.molecule, { version: 1, arms: [unknown.arm] });
  expect(describeCrossMabBond(unresolved!)).toBe('Bond positions unknown');
  expect(unresolved?.canExchange).toBe(false);
  expect(exchangeCrossMabArm(igg4Boundary, unresolved!)).toBe(igg4Boundary);
});

test('keeps individually declared IgG4/λ cysteines in evidence while drawing a domain bond', () => {
  const tagged = igg4Boundary.replace('CL(2:7)-H(3)', 'CL(2:7)-L(9)-H(3)') + '\nASEQ(9)=GSC;';
  const base = annotateCrossMabArm(parseAbml(tagged).molecule, 7, '', 'Explicit Cys positions', { endpoints: { ch1: 6, cl: 5 } });
  const raw = base.molecule;
  const annotations = { version: 1, arms: [base.arm] } as const;
  expect(crossMabDetails(raw, annotations)[0]).toMatchObject({ canExchange: false, bondPositions: { ch1: 10, cl: 9 } });
  const layout = layoutAbml(raw);
  const svg = renderAbmlSvg(raw, { annotations, layout });
  expect(svg).toMatch(/<g data-bond="7"[^>]*data-bond-count="1"/);
  const linker = svg.match(/<path data-linker="c0d1:c0d3"[^>]+>/)?.[0];
  expect(linker).toMatch(/d="M[^Q]+Q[^"]+"/);
  expect(linker).not.toContain('stroke-dasharray');
  for (const diagram of [svg, renderAbmlSvg(raw, { annotations, interactive: true })]) {
    expect(diagram).not.toContain('<title');
    expect(diagram).toMatch(/aria-label="[^"]+"[^>]*>\s*<desc>[^<]+/);
  }
  expect(svg).not.toMatch(/Cys\d+/);
  expect(() => annotateCrossMabArm(base.molecule, 7, '', 'Swapped position', { endpoints: { ch1: 6, cl: 6 } })).toThrow(/cysteine/);
});

test('counts an annotated Fab bond only once even with an explicit declaration', () => {
  const { molecule, arm } = annotateCrossMabArm(parseAbml(source).molecule, 2, 'EPKSC', 'Reviewed sample');
  const abml = serializeAbml(molecule);
  const summary = (value: string) => renderBatchRow(
    { index: 0, id: 'Fab', source: value, original: value }, { annotations: { version: 1, arms: [arm] } },
  ).summary;
  expect(summary(abml)?.disulfideCount).toBe(1);
  expect(summary(abml.replace('CH1(2:7)', 'CH1(2:7){1}'))?.disulfideCount).toBe(1);
});

test('edits one generic disulfide and preserves ordinary pairing and existing domain IDs', () => {
  const a = { chain: 0, index: 0 };
  const b = { chain: 1, index: 0 };
  for (const source of ['CH1(12)-H|CL(30)', 'CH1(12:30)-H|CL(30:12)']) {
    const raw = parseAbml(source).molecule;
    const { molecule, annotations } = editAbmlDisulfide(raw, undefined, a, b, true);
    expect(serializeAbml(molecule)).toBe('CH1(12:30){1}-H(1)|CL(30:12){1}');
    expect(annotations).toBeUndefined();
    const bond = renderAbmlSvg(molecule, { annotations }).match(/<g[^>]+data-disulfide="declared"[^>]*>.*?<\/g>/)?.[0];
    expect(bond).toContain('data-bond-count="1"');
    expect(bond).not.toContain('stroke-dasharray');
    expect(summarizeAbml(molecule, annotations).disulfideCount).toBe(1);
    expect(editAbmlDisulfide(molecule, annotations, b, a, true).molecule).toBe(molecule);
    expect(editAbmlDisulfide(molecule, annotations, a, a, true).molecule).toBe(molecule);
    const removed = editAbmlDisulfide(molecule, annotations, b, a, false);
    expect(serializeAbml(removed.molecule)).toBe('CH1(12:30)-H(1)|CL(30:12)');
    expect(removed.annotations).toBeUndefined();
  }
});

test('removing an annotation-only bond does not introduce a pairing', () => {
  const raw = parseAbml('X(1)|X(2)').molecule;
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 1, position: 1, sequence: 'C', chain: 'A', chainPosition: 1 },
    right: { domainId: 2, position: 1, sequence: 'C', chain: 'B', chainPosition: 1 },
    evidence: 'canonical', source: 'fixture',
  }] };
  expect(editAbmlDisulfide(raw, annotations, { chain: 0, index: 0 }, { chain: 1, index: 0 }, false))
    .toEqual({ molecule: raw, annotations: undefined });
});

test('ignores legacy proposal metadata while keeping explicit declarations and conflicts', () => {
  const legacy = parseAbml('H(12:30){2}|H(30:12){2}').molecule;
  const annotations = readStructureAnnotations({ version: 1, arms: [], designedDisulfides: [{ from: 12, to: 30, createdPair: false }] });
  expect(annotations).toEqual({ version: 1, arms: [] });
  expect(validatedStructureAnnotations(legacy, annotations)).toBeUndefined();
  expect(summarizeAbml(legacy, annotations).disulfideCount).toBe(2);
  const conflicting = parseAbml('H(12:30){1}|H(30:12){2}').molecule;
  expect(summarizeAbml(conflicting, annotations).conflictingDisulfidePairs).toBe(1);
});

test('preserves upper-hinge ownership when removing the reference bond', () => {
  const { molecule, arm } = annotateCrossMabArm(parseAbml(source).molecule, 2, 'EPKSC', 'Reviewed sample');
  const annotations: StructureAnnotations = { version: 1, arms: [arm] };
  const ch1 = { chain: 0, index: 1 };
  const cl = { chain: 1, index: 1 };
  const removed = editAbmlDisulfide(molecule, annotations, ch1, cl, false);
  expect(removed.annotations?.arms[0]?.bond).toBe('removed');
  expect(renderAbmlSvg(removed.molecule, { annotations: removed.annotations })).not.toContain('data-bond=');
  expect(crossMabDetails(removed.molecule, removed.annotations)[0]?.upperEnd).toBe(13);
  const restored = editAbmlDisulfide(removed.molecule, removed.annotations, ch1, cl, true);
  expect(restored.annotations?.arms[0]?.bond).toBe('unknown');
  expect(serializeAbml(restored.molecule)).toContain('CH1(2:7){1}');
  expect(renderAbmlSvg(restored.molecule, { annotations: restored.annotations })).toContain('data-disulfide="declared"');
  expect(summarizeAbml(restored.molecule, restored.annotations).disulfideCount).toBe(1);
  expect(readStructureAnnotations({ version: 1, arms: [{ ...arm, bond: 'designed' }] })?.arms[0]?.bond).toBe('unknown');
});

test('rejects overlapping ownership, unsupported versions and stale sequence references', () => {
  const { molecule, arm } = annotateCrossMabArm(parseAbml(source).molecule, 2, 'EPKSC', 'Reviewed sample');
  expect(readStructureAnnotations({ version: 2, arms: [arm] })).toBeUndefined();
  expect(readStructureAnnotations({ version: 1, arms: [arm, { ...arm, ch1: 9 }] })).toBeUndefined();
  const edited = parseAbml(serializeAbml(molecule).replace('DKKVEPKSC;', 'DKKVEPKST;')).molecule;
  expect(crossMabDetails(edited, { version: 1, arms: [arm] })).toEqual([]);
  expect(() => annotateCrossMabArm(parseAbml(source).molecule, 2, 'EPKS', 'Reviewed sample')).toThrow(/cysteine offsets/);
});

test('preserves glyph identity and encoding in monochrome and with glycan suppressed', () => {
  const { molecule } = parseAbml('VH(1:6){1}-CH1+-H-L-CH2!-CH3>|VL(6:1)-CL_|X-C-J');
  const svg = renderAbmlSvg(molecule);
  for (const type of ['variable', 'constant', 'charge', 'H', 'L', 'X', 'C', 'J']) {
    expect(svg).toContain(`data-glyph="${type}"`);
  }
  expect(svg).not.toContain('data-glyph="glycan"');
  expect(svg).toContain('data-disulfide="declared"');
  const linker = svg.match(/<path data-linker="[^"]+"[^>]+>/)?.[0];
  expect(linker).toMatch(/d="M[^Q]+Q[^"]+"/);
  expect(linker).not.toContain('stroke-dasharray');
});


test('transfers the declared IgG1 Fab bond and CH1 length to a lambda CrossMab', () => {
  const raw = parseAbml(source.replace('CH1(2:7)', 'CH1(2:7)[LENGTH:4]').replace('H(3)', 'H(3:7){1}')
    .replace('CL(7:2)', 'CL(7:2,3){0,1}').replace('GEC;', 'APTECS;')).molecule;
  const { molecule, arm } = annotateCrossMabArm(raw, 2, 'EPKSC', 'Local fixture');
  expect(arm.endpoints).toEqual({ ch1: 9, cl: 5 });
  expect(serializeAbml(molecule)).toMatch(/CH1\(2:7\)\{1\}\[LENGTH:9\]-H\(3\)\[LENGTH:3\]/);
  expect(summarizeAbml(molecule).disulfideCount).toBe(1);
});

test('uses verified IgG4 EU C131 without transferring the upper hinge', async () => {
  const { aseqSha256 } = await import('@multiab/core');
  const raw = parseAbml(igg4Boundary).molecule;
  const sequence = raw.sequences.find(record => record.id === 7)!.value;
  const hash = await aseqSha256(sequence);
  const result = annotateCrossMabArm(raw, 7, '', 'Reviewed IgG4', { ch1Eu: {
    scheme: 'EU', reference: 'P01861', reference_sha256: hash, aseq_sha256: hash, unnumbered: sequence.length - 1,
    residues: [{ domain_position: 6, eu: 131, observed: 'C', reference: 'C' }], substitutions: [], deletions: [],
  } });
  expect(result.arm).toMatchObject({ upper: '', bond: 'annotated', eu: 131, endpoints: { ch1: 6, cl: 5 } });
  expect(result.molecule).toBe(raw);
});

test.each([['P01861', 'APTECS'], ['P01861', 'APAECS']])('uses verified %s EU C131 with CL ending %s', async (accession, cl) => {
  const { aseqSha256 } = await import('@multiab/core');
  const raw = parseAbml(igg4Boundary.replace('APTECS', cl)).molecule;
  const sequence = raw.sequences.find(record => record.id === 7)!.value;
  const hash = await aseqSha256(sequence);
  const result = annotateCrossMabArm(raw, 7, '', 'Reviewed', { ch1Eu: {
    scheme: 'EU', reference: accession, reference_sha256: hash, aseq_sha256: hash, unnumbered: sequence.length - 1,
    residues: [{ domain_position: 6, eu: 131, observed: 'C', reference: 'C' }], substitutions: [], deletions: [],
  } });
  expect(result.arm).toMatchObject({ bond: 'annotated', eu: 131, endpoints: { ch1: 6, cl: 5 } });
});

test('assigns a tandem Fab hinge only to the adjacent inner arm', () => {
  const tandem = source.replace('VH(1)-CH1(2:7)', 'VH(9)-CH1(10:12)-L(13)-VH(1)-CH1(2:7)')
    .replace('|VHH(8)', '|VL(11)-CL(12:10)') + '\nASEQ(9)=AA;ASEQ(10)=DKKV;ASEQ(11)=LL;ASEQ(12)=GEC;ASEQ(13)=GS;';
  const raw = parseAbml(tandem).molecule;
  expect(() => annotateCrossMabArm(raw, 10, 'EPKSC', 'Outer Fab')).toThrow(/numbered hinge/);
  expect(annotateCrossMabArm(raw, 2, 'EPKSC', 'Inner Fab').arm.hinge).toBe(3);
});

test('round trips intrachain residue evidence and allows H–H count changes', () => {
  const a = { chain: 0, index: 0 };
  const b = { chain: 0, index: 2 };
  const raw = parseAbml('VH(1:3)-L(2)-VL(3:1)ASEQ(1)=AC;ASEQ(2)=GG;ASEQ(3)=CA;').molecule;
  const bonded = editAbmlDisulfide(raw, undefined, a, b, true).molecule;
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 1, position: 2, sequence: 'AC', chain: 'A', chainPosition: 2 },
    right: { domainId: 3, position: 1, sequence: 'CA', chain: 'A', chainPosition: 5 }, evidence: 'predicted', source: 'fixture',
  }] };
  const opened = {...parseAbml(serializeAbml(bonded)).molecule,sequences:bonded.sequences};
  expect(residueDisulfideDetails(opened, readStructureAnnotations(JSON.parse(JSON.stringify(annotations))))[0])
    .toMatchObject({ leftChain: 0, rightChain: 0, leftPosition: 2, rightPosition: 5 });
  expect(serializeAbml(editAbmlDisulfide(opened, annotations, a, b, false).molecule)).toBe(serializeAbml(raw));
  const hinge = parseAbml('H(1)|H(2)').molecule;
  const other = { chain: 1, index: 0 };
  const two = editAbmlDisulfide(hinge, undefined, a, other, true).molecule;
  expect(serializeAbml(two)).toBe('H(1:2){2}|H(2:1){2}');
  expect(serializeAbml(editAbmlDisulfide(two, undefined, a, other, true, 3).molecule)).toContain('{3}');
});

// docs/abml-grammar.md#二硫键校验和编辑
test.each([undefined, 2])('repairs inconsistent counts to the larger declaration (%s)', count => {
  const { molecule } = parseAbml('H(1:2){2}|H(2:1){1}');
  const edited = editAbmlDisulfide(molecule, undefined, { chain: 0, index: 0 }, { chain: 1, index: 0 }, true, count);
  expect(serializeAbml(edited.molecule)).toBe('H(1:2){2}|H(2:1){2}');
});

test('distinguishes a variable crossover and warns when both Fab arms are crossed', () => {
  const molecule = parseAbml('VL(1)-CH1_(2:7)-H(3)-CH2(4)-CH3(5)|VH(6)-CL+(7:2)|VH(8)-CL(9:14)-H(10)-CH2(11)-CH3(12)|VL(13)-CH1(14:9)').molecule;
  expect(fabCrossoverTopology(molecule).map(arm => arm.kind)).toEqual(['CrossMab VH–VL', 'CrossMab CH1–CL']);
  expect(reviewAntibodyEngineering(molecule).map(review => review.code)).toEqual(expect.arrayContaining(['CROSSMAB-SYMMETRY', 'CROSSMAB-FC-PAIRING']));
});

test('calls a whole Fab crossover only when the CL side carries the downstream Fc', () => {
  const crossed = parseAbml('VH(1)-CH1(2:4)|VL(3)-CL(4:2)-H(5)-CH2(6)-CH3(7)').molecule;
  expect(fabCrossoverTopology(crossed)).toMatchObject([{ kind: 'CrossMab Fab', fcChain: 1 }]);
  const upstream = parseAbml('VH(1)-CH1(2:5)|CH3(3)-VL(4)-CL(5:2)').molecule;
  expect(fabCrossoverTopology(upstream)).toMatchObject([{ kind: 'Conventional Fab', fcChain: 0 }]);
});

// docs/antibody-engineering-qa.md#fc-配对和工程编辑
test.each(['VL(1:3)-CH1(2:4)|VH(3)-CL(4)', 'VL(1)-CH1(2)|VH(3:1)-CL(4:2)'])(
  'keeps one-way CrossMab references out of crossover and Fv units (%s)', source => {
    const model = parseAbml(`${source}-CH2(5)-CH3(6)`).molecule;
    expect(fabCrossoverTopology(model)).toEqual([]);
    expect(findFvUnits(model)).toEqual([]);
    expect(reviewAntibodyEngineering(model).map(item => item.code)).not.toContain('CROSSMAB-FC-PAIRING');
  },
);

test('prepares a single automatic exchange without touching the other arm', async () => {
  const { ABML_LIBRARY, automaticFabExchanges, bindDomainAnnotationsSync, withDomainSequences } = await import('@multiab/core');
  for (const id of ['igg1', 'igg4', 'fab-igg4']) {
    const entry = ABML_LIBRARY.find(e => e.id === id)!;
    const molecule = withDomainSequences(parseAbml(entry.abml).molecule, entry.sequences);
    const plans = automaticFabExchanges(molecule, entry.annotations, bindDomainAnnotationsSync(molecule, entry.domainAnnotations));
    expect(plans, id).toHaveLength(id === 'fab-igg4' ? 0 : 2);
    for (const { details, source, annotations, sequences } of plans) {
      expect(details.arm.upper).toBe(id === 'igg4' ? '' : 'EPKSC');
      const changed = exchangeCrossMabArm(source, details);
      expect(changed).not.toBe(source);
      const after = withDomainSequences(parseAbml(changed).molecule, sequences);
      const [back] = crossMabDetails(after, annotations);
      expect(back?.canExchange).toBe(true);
      expect(exchangeCrossMabArm(changed, back!)).toBe(source);
      expect(assembleChains(withDomainSequences(parseAbml(source).molecule, sequences)).map(c => c.sequence))
        .toEqual(assembleChains(molecule).map(c => c.sequence));
    }
  }
});

// docs/antibody-engineering-qa.md — CrossMab 交换与恢复
test('restores exchanged evidence per residue while respecting subsequent edits and undo', () => {
  const { arm } = annotateCrossMabArm(parseAbml(source).molecule, 2, 'EPKSC', 'Reviewed sample');
  const site = (domainId: number, position: number) => ({ domainId, position, sequence: 'CC', chain: 'A', chainPosition: position });
  const pair = { left: site(2, 1), right: site(7, 1), evidence: 'annotated' as const, source: 'original' };
  const hinge = { ...pair, left: site(3, 2), right: site(7, 2) };
  const other = { ...pair, left: site(4, 1), right: site(5, 1) };
  const moved = new Set([2, 7]);
  const swapped = exchangeEvidence([pair, hinge, other], moved);
  expect(swapped).toEqual([{ ...pair, evidence: 'predicted' }, other]);
  const restore = (current: typeof swapped) => exchangeEvidence(current, moved, [pair, hinge, other]);
  expect(restore([other])).toEqual([other, hinge]);
  const edited = { ...pair, left: pair.right, right: pair.left, source: 'edited' };
  const competing = { ...hinge, left: site(8, 1) };
  expect(restore([edited, competing, other])).toEqual([edited, competing, other]);
  expect(restore(swapped)).toEqual([pair, other, hinge]);
  expect(restore(swapped)).toEqual([pair, other, hinge]);
});

test('restores a documented CH1 suffix to its adjacent hinge and rebases cysteine endpoints atomically', () => {
  const { molecule, arm } = annotateCrossMabArm(parseAbml(source.replace("CH1(2:7)", "CH1(2:7){1}").replace("CL(7:2)", "CL(7:2){1}")).molecule, 2, 'EPKSC', 'Reviewed sample');
  const evidence: StructureAnnotations = { version: 1, arms: [arm], disulfides: [{
    left: { domainId: 2, position: 9, sequence: arm.ch1Sequence, chain: 'HC', chainPosition: 13 },
    right: { domainId: 7, position: 3, sequence: 'GEC', chain: 'LC', chainPosition: 7 },
    evidence: 'predicted', source: 'fixture',
  }] };
  const result = restoreFabBoundary(molecule, arm, evidence);
  expect(assembleChains(result.molecule).map(chain => chain.sequence)).toEqual(assembleChains(molecule).map(chain => chain.sequence));
  expect(serializeAbml(result.molecule)).toContain('H(3:7){1}[LENGTH:8]');
  expect(result.molecule.sequences).toContainEqual(expect.objectContaining({kind:'ASEQ',id:2,value:'DKKV'}));
  expect(result.annotations.arms).toEqual([]);
  expect(result.annotations.disulfides?.[0]?.left).toMatchObject({ domainId: 3, position: 5, sequence: 'EPKSCDKT', chainPosition: 13 });
  expect(() => restoreFabBoundary(molecule, { ...arm, upper: 'DKT' }, evidence)).toThrow();
  expect(() => restoreFabBoundary(parseAbml(source).molecule, arm, evidence)).toThrow();
});

test('distinguishes an Fc-terminal CrossFab from a variable crossover', () => {
  const model = parseAbml('CH2(1)-CH3(2)-L(3)-VH(4)-CL(5:7)|VL(6)-CH1(7:5)').molecule;
  expect(fabCrossoverTopology(model)).toMatchObject([{ kind: 'CrossFab', fcChain: 0 }]);
  expect(reviewAntibodyEngineering(model).map(r => r.code)).not.toContain('CROSSMAB-FC-PAIRING');
});

test.each([
  ['VL(4)-CL(5:7)|VH(6)-CH1(7:5)', 'CrossMab Fab'],
  ['VL(4)-CH1(5:7)|VH(6)-CL(7:5)', 'CrossMab VH–VL'],
  ['VH(4)-CH1(5:7)|VL(6)-CL(7:5)', 'Conventional Fab'],
])('classifies a C-terminal Fab attached through %s', (arm, kind) => {
  expect(fabCrossoverTopology(parseAbml('CH2(1)-CH3(2)-L(3)-' + arm).molecule)).toMatchObject([{ kind, fcChain: 0 }]);
});
