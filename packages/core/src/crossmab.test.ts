import { expect, test } from 'vitest';
import { annotateCrossMabArm, assembleChains, crossMabDetails, duplicateAbmlDomain, editAbmlDisulfide, exchangeCrossMabArm, layoutAbml, parseAbml, readStructureAnnotations, renderAbmlSvg, renderBatchRow, serializeAbml, summarizeAbml, validatedStructureAnnotations } from '@multiab/core';
import type { StructureAnnotations } from '@multiab/core';

const source = ['VH(1)-CH1(2:7)-H(3)[LENGTH:8]-CH2(4)-CH3(5)|VL(6)-CL(7:2)|VHH(8)',
  'ASEQ(1)=AAAA;', 'ASEQ(2)=DKKV;', 'ASEQ(3)=EPKSCDKT;', 'ASEQ(6)=LLLL;', 'ASEQ(7)=GEC;'].join('\n');

test('keeps the hinge suffix with CH1 during one-arm exchange and attaches the bond to the moved upper hinge', () => {
  const { molecule, arm } = annotateCrossMabArm(parseAbml(source).molecule, 2, 'EPKSC', 'Reviewed sample');
  const annotations: StructureAnnotations = { version: 1, arms: [arm] };
  const abml = serializeAbml(molecule);
  const parsed = parseAbml(abml).molecule;
  const [conventional] = crossMabDetails(parsed, annotations);
  expect(conventional).toMatchObject({ crossed: false, upperEnd: 13, clEnd: 7 });
  if (!conventional) throw new Error('Missing conventional annotation');
  const swappedText = exchangeCrossMabArm(abml, conventional);
  expect(swappedText.split('\n')[0]).toBe('VH(1)-CL(7:2)-H(3)[LENGTH:3]-CH2(4)-CH3(5)|VL(6)-CH1(2:7)|VHH(8)');
  expect(swappedText.split('\n').slice(1)).toEqual(abml.split('\n').slice(1));
  const next = parseAbml(swappedText).molecule;
  expect(crossMabDetails(next, annotations)[0]).toMatchObject({ crossed: true, ch1: { chain: 1 }, cl: { chain: 0 }, upperEnd: 13, clEnd: 7 });
  const layout = layoutAbml(next);
  const svg = renderAbmlSvg(next, { annotations, layout });
  expect(svg).toContain('data-node="c1d1"');
  expect(svg).toContain('data-part="upper-hinge"');
  expect(svg).not.toMatch(/Cys\d+/);
  const bond = svg.match(/<g data-bond="2"[^>]*><title>[^<]*<\/title><line data-bond-line="true" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/)?.slice(1).map(Number);
  const cl = layout.nodes.find(({ key }) => key === 'c0d1')!;
  const ch1 = layout.nodes.find(({ key }) => key === 'c1d1')!;
  expect(bond).toEqual([cl.x + cl.width / 2, cl.y + cl.height / 2, ch1.x + ch1.width / 2, ch1.y + ch1.height + 11]);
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
  expect(linker).toMatch(/d="M[^C]+C[^"]+"/);
  expect(linker).not.toContain('stroke-dasharray');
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
    expect(editAbmlDisulfide(molecule, annotations, a, { chain: 0, index: 1 }, true).molecule).toBe(molecule);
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

test('preserves upper-hinge ownership when duplicating CH1 or removing the reference bond', () => {
  const { molecule, arm } = annotateCrossMabArm(parseAbml(source).molecule, 2, 'EPKSC', 'Reviewed sample');
  const annotations: StructureAnnotations = { version: 1, arms: [arm] };
  const ch1 = { chain: 0, index: 1 };
  const cl = { chain: 1, index: 1 };
  const duplicate = duplicateAbmlDomain(molecule, ch1);
  expect(duplicate.chains[0]?.domains[2]).toMatchObject({ type: 'CH1', id: 9, partners: [], disulfides: [] });
  expect(duplicate.sequences.find(({ id }) => id === 9)?.value).toBe(arm.ch1Sequence);
  expect(crossMabDetails(duplicate, annotations)[0]?.canExchange).toBe(false);
  expect(renderAbmlSvg(duplicate, { annotations }).match(/data-part="upper-hinge"/g)).toHaveLength(1);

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
  expect(() => annotateCrossMabArm(parseAbml(source).molecule, 2, 'EPKS', 'Reviewed sample')).toThrow(/ending in C/);
});

test('preserves glyph identity and encoding in monochrome and with glycan suppressed', () => {
  const { molecule } = parseAbml('VH(1:6){1}-CH1+-H-L-CH2!-CH3>|VL(6:1)-CL_|X-C-J');
  const svg = renderAbmlSvg(molecule, { theme: 'dark' });
  for (const type of ['variable', 'constant', 'charge', 'H', 'L', 'X', 'C', 'J']) {
    expect(svg).toContain(`data-glyph="${type}"`);
  }
  expect(svg).not.toContain('data-glyph="glycan"');
  expect(svg).toContain('data-disulfide="declared"');
  const linker = svg.match(/<path data-linker="[^"]+"[^>]+>/)?.[0];
  expect(linker).toMatch(/d="M[^C]+C[^"]+"/);
  expect(linker).not.toContain('stroke-dasharray');
});
