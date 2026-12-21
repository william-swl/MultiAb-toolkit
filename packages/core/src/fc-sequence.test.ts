import { projectFixture as mol, reopenProject } from './project-fixture.js';
import { expect, test } from 'vitest';
import { aseqSha256, bindDomainAnnotations, carryForwardDomainAnnotations } from './domain-annotations.js';
import type { BackendEuNumbering, DomainAnnotation } from './domain-annotations.js';
import { inspectSuppliedFcOwnership } from './fc-sequence.js';
import { applyFcPreset, assembleChains, getDomainSubclass, hasFcPresetEdit, HEAVY_REFERENCES, planFcMutationAction, reviewFcSubclass, serializeAbml } from './index.js';
import { referenceEuPosition } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

const text = (type: string) => `${type}(1)`;
const templateDomain = (type: string, subclass: HumanSubclass = 'IgG1') => mol(text(type), { 1: { subclass } });
const segment = (m: ReturnType<typeof mol>) => assembleChains(m)[0]!.segments[0]!;
const ch2 = HEAVY_REFERENCES.IgG1.CH2.sequence;
const supplied = (sequence: string) => mol(`${text('CH2')}\nASEQ(1)=${sequence};`, { 1: { subclass: 'IgG1' } });
const set = (s: string, index: number, aa: string) => s.slice(0, index) + aa + s.slice(index + 1);

type Site = readonly [domainPosition: number, eu: number, reference: string];
// Explicit fixture coordinates, not alignment. Noncontiguous evidence is supplied below.
const contiguousSites = (sequence: string, firstEu: number): Site[] => Array.from(sequence, (aa, i) => [i + 1, firstEu + i, aa]);
async function fixture(m: ReturnType<typeof mol>, id: number, reference: { accession: string; sequence: string; referenceVersion?: string }, sites: readonly Site[], deletions: BackendEuNumbering['deletions'] = []) {
  const domain = m.chains.flatMap(chain => chain.domains).find(domain => domain.id === id)!;
  const sequence = m.sequences.find(seq => seq.id === id && seq.kind === 'ASEQ')!.value;
  const residues = sites.map(([domain_position, eu, reference]) => ({ domain_position, eu, reference, observed: sequence[domain_position - 1]!, chain_position: 1000 + domain_position }));
  const eu: BackendEuNumbering = {
    scheme: 'EU', reference: reference.accession, reference_sha256: await aseqSha256(reference.sequence),
    aseq_sha256: await aseqSha256(sequence), unnumbered: sequence.length - residues.length,
    ...(reference.referenceVersion ? { reference_version: reference.referenceVersion } : {}),
    residues, deletions, substitutions: residues.filter(site => site.reference !== site.observed)
      .map(site => ({ ...site, name: `${site.reference}${site.eu}${site.observed}` })),
  };
  const records = [{ domain_id: id, domain_type: domain.type, eu }];
  const bindings = await bindDomainAnnotations(m, records);
  expect(bindings.get(id)?.status).toBe('valid');
  return { eu: bindings.get(id)!.eu!, bindings, records };
}
const ch2Evidence = (m: ReturnType<typeof mol>, sites = contiguousSites(ch2, 232)) => fixture(m, 1, HEAVY_REFERENCES.IgG1.CH2, sites);

type FrozenCase = [HumanSubclass, 'H' | 'CH2' | 'CH3', string, string, string];
test.each<FrozenCase>([
  ['IgG1', 'CH2', 'YTE', '20:MY 22:ST 24:TE', 'fcrn'], ['IgG1', 'CH2', 'LALAPG', '2:LA 3:LA 97:PG', 'effector'],
  ['IgG1', 'CH2', 'LALA', '2:LA 3:LA', 'effector'], ['IgG1', 'CH2', 'N297A', '65:NA', 'effector'],
  ['IgG1', 'CH2', 'N297G', '65:NG', 'effector'], ['IgG1', 'CH2', 'N297Q', '65:NQ', 'effector'],
  ['IgG1', 'CH2', 'P329G', '97:PG', 'effector'], ['IgG4', 'CH2', 'FALA', '2:FA 3:LA', 'effector'],
  ['IgG4', 'CH2', 'L235E', '3:LE', 'effector'],
  ['IgG1', 'CH3', 'cFAE-F405L', '63:FL', 'kih'], ['IgG1(REM)', 'CH3', 'cFAE-K409R', '67:KR', 'kih'],
  ['IgG4', 'CH3', 'cFAE-F405L-R409K', '64:FL 68:RK', 'kih'],
  ['IgG1', 'CH3', 'RF', '93:HR 94:YF', 'other'], ['IgG1', 'CH3', 'LS', '86:ML 92:NS', 'fcrn'],
  ['IgG1(REM)', 'CH3', 'LS', '86:ML 92:NS', 'fcrn'], ['IgG4', 'CH3', 'LS', '87:ML 93:NS', 'fcrn'],
  ['IgG1', 'CH3', 'KIH-knob', '24:TW', 'kih'], ['IgG1', 'CH3', 'KIH-hole', '24:TS 26:LA 65:YV', 'kih'],
  ['IgG1', 'CH3', 'KIH-S354C', '12:SC', 'disulfide'], ['IgG1', 'CH3', 'KIH-Y349C', '7:YC', 'disulfide'],
  ['IgG1(REM)', 'CH3', 'KIH-S354C', '12:SC', 'disulfide'], ['IgG1(REM)', 'CH3', 'KIH-Y349C', '7:YC', 'disulfide'],
  ['IgG4', 'CH3', 'KIH-S354C', '13:SC', 'disulfide'], ['IgG4', 'CH3', 'KIH-Y349C', '8:YC', 'disulfide'],
  ['IgG4', 'H', 'S228P', '9:SP', 'other'],
])('%s %s %s edits exactly the specified template offsets (%s)', (sc, kind, id, signature, category) => {
  const original = templateDomain(kind, sc);
  const edited = reopenProject(applyFcPreset(original, 0, 0, id, true));
  const seg = segment(edited);
  expect(seg.eu?.residues).toHaveLength(seg.sequence!.length);
  expect(seg.changes.map(change => `${change.index}:${change.from}${change.to}`).join(' ')).toBe(signature);
  for (const change of seg.changes) expect(seg.eu?.residues[change.index]).toMatchObject({
    eu: referenceEuPosition(sc, kind, change.index), observed: change.to, reference: change.from,
  });
  expect(seg.changes.every(change => change.eu === null && change.origin === 'engineered' && change.category === category && seg.sequence![change.index] === change.to)).toBe(true);
  const expected = signature.split(' ').reduce((sequence, site) => set(sequence, Number(site.split(':')[0]), site.at(-1)!), HEAVY_REFERENCES[sc][kind].sequence);
  expect(seg.sequence).toBe(expected);
  expect(serializeAbml(applyFcPreset(edited, 0, 0, id, false))).toBe(serializeAbml(original));
});

test.each(['IgG1', 'IgG1(REM)'])('does not apply the IgG4 double mutation to %s', subclass => {
  expect(() => applyFcPreset(templateDomain('CH3', subclass), 0, 0, 'cFAE-F405L-R409K', true)).toThrow(/IgG4 only/);
});

test.each([['cFAE-F405L', 64, 'F', 'L'], ['cFAE-R409K', 68, 'R', 'K']] as const)(
  'blocks new IgG4 %s edits and reverts a saved template edit', (id, index, from, to) => {
    const original = templateDomain('CH3', 'IgG4');
    expect(() => applyFcPreset(original, 0, 0, id, true)).toThrow(/retired/);
    const old = mol(`CH3*(1)[MOD:OTHER,NOTE:${id}]`, { 1: { subclass: 'IgG4', presets: { [id]: true },
      fcEdits: [{ preset: id, subclass: 'IgG4', mode: 'ref', owned: [0], fromChars: from, annotation: true }] } });
    expect(segment(old).sequence?.[index]).toBe(to);
    expect(serializeAbml(applyFcPreset(old, 0, 0, id, false))).toBe(serializeAbml(original));
  });

test.each<HumanSubclass>(['IgG1', 'IgG1(REM)', 'IgG4'])('swaps supplied %s KiH disulfide roles with one verified EU map', async subclass => {
  const reference = HEAVY_REFERENCES[subclass].CH3;
  const sites = contiguousSites(reference.sequence, subclass === 'IgG4' ? 341 : 342);
  const original = mol(`${text('CH3')}\nASEQ(1)=${reference.sequence};`);
  const initial = await fixture(original, 1, reference, sites);
  const knob = applyFcPreset(original, 0, 0, 'KIH-S354C', true, initial.eu);
  const knobEvidence = await fixture(knob, 1, reference, sites);
  expect(assembleChains(knob, knobEvidence.bindings)[0]?.segments[0]?.changes)
    .toMatchObject([{ eu: 354, presetId: 'KIH-S354C', category: 'disulfide' }]);
  const hole = applyFcPreset(knob, 0, 0, 'KIH-Y349C', true, knobEvidence.eu);
  const holeEvidence = await fixture(hole, 1, reference, sites);
  expect(assembleChains(hole, holeEvidence.bindings)[0]?.segments[0]?.changes)
    .toMatchObject([{ eu: 349, presetId: 'KIH-Y349C', category: 'disulfide' }]);
  expect(serializeAbml(applyFcPreset(hole, 0, 0, 'KIH-Y349C', false, holeEvidence.eu))).toBe(serializeAbml(original));
});

test('uses backend EU and current chain coordinates independently for the supplied IgG4 hinge', async () => {
  const source = 'X(1)-H(2)-CH2(3)';
  const original = mol(`${source}\nASEQ(1)=ACDE;ASEQ(2)=ESKYGPPCPPCPA;`, { 2: { subclass: 'IgG4' }, 3: { subclass: 'IgG4' } });
  const verified = await fixture(original, 2, HEAVY_REFERENCES.IgG4.H, [[6, 224, 'P'], [10, 228, 'S']]);
  const [unknown, hinge, template] = assembleChains(original, verified.bindings)[0]!.segments;
  expect(hinge!.eu).toMatchObject({ scheme: 'EU', reference: { accession: 'P01861-1' }, unnumbered: 11 });
  expect(hinge!.eu!.residues).toEqual([
    { eu: 224, position: '224', domainPosition: 6, chainPosition: 10, reference: 'P', observed: 'P' },
    { eu: 228, position: '228', domainPosition: 10, chainPosition: 14, reference: 'S', observed: 'P' },
  ]);
  expect(hinge!.changes).toMatchObject([{ eu: 228, origin: 'observed' }]);
  expect(template!.eu?.residues[0]).toMatchObject({ eu: 232, domainPosition: 1, chainPosition: 18 });
  expect(unknown!.eu).toBeUndefined();
  expect(() => applyFcPreset(original, 0, 2, 'LALA', true)).toThrow(/incompatible/);
  expect(() => applyFcPreset(original, 0, 1, 'S241P', true, verified.eu)).toThrow(/No supported/);
  expect(assembleChains(applyFcPreset(original, 0, 2, 'FALA', true))[0]!.segments[2]!.sequence![2]).toBe('A');
});

test('uses the verified IgG1(REM) allotype without inferring substitutions from a different selected template', async () => {
  const rem = HEAVY_REFERENCES['IgG1(REM)'].CH1;
  const reference = mol(`${text('CH1')}\nASEQ(1)=${rem.sequence};`);
  const verified = await fixture(reference, 1, rem, contiguousSites(rem.sequence, 118));
  const edited = reviewFcSubclass(reference, 0, 'IgG1').molecule;
  expect(edited.sequences).toBe(reference.sequences);
  for (const m of [reference, edited]) {
    const bindings = await bindDomainAnnotations(m, verified.records);
    const seg = assembleChains(m, bindings)[0]!.segments[0]!;
    expect(seg.eu?.reference.accession).toBe('Y14737');
    expect(seg.eu?.residues[96]).toMatchObject({ eu: 214, reference: 'R', observed: 'R' });
    expect(seg.changes).toEqual([]);
  }
});

test('legacy NOTE and modifier alone do not supply residues or ownership', () => {
  const m = mol('CH2*(1)[MOD:ENHANCEFCRN,NOTE:YTE]', { 1: { subclass: 'IgG1' } });
  expect(segment(m).sequence).toBe(ch2);
  expect(segment(m).changes).toEqual([]);
  expect(hasFcPresetEdit(segment(m).domain, 'YTE')).toBe(false);
  const next = applyFcPreset(m, 0, 0, 'YTE', true);
  expect(serializeAbml(applyFcPreset(next, 0, 0, 'YTE', false))).toBe(serializeAbml(m));
});

test('edits shifted backend coordinates and preserves pre-existing and unrelated residues on undo', async () => {
  const shifted = `${ch2.slice(0, 10)}A${ch2.slice(10)}`;
  const initial = set(set(shifted, 21, 'Y'), 51, 'C');
  const original = supplied(initial);
  const sites = contiguousSites(ch2, 232).map(([position, eu, reference]): Site => [position > 10 ? position + 1 : position, eu, reference]);
  const { eu: before } = await ch2Evidence(original, sites);
  const edited = reopenProject(applyFcPreset(original, 0, 0, 'YTE', true, before));
  expect(edited.sequences[0]!.value).toBe(set(set(initial, 23, 'T'), 25, 'E'));
  expect(hasFcPresetEdit(segment(edited).domain, 'YTE')).toBe(true);
  expect(segment(edited).eu).toBeUndefined();
  expect(segment(edited).changes).toEqual([]);
  expect(() => applyFcPreset(edited, 0, 0, 'YTE', false, before)).toThrow(/Stale/);
  const { eu: after, bindings } = await ch2Evidence(edited, sites);
  const domain = segment(edited).domain;
  const sequence = edited.sequences[0]!.value;
  expect(inspectSuppliedFcOwnership(domain, sequence, undefined, true)).toEqual([]);
  expect(inspectSuppliedFcOwnership(domain, sequence, before, true)).toEqual([]);
  expect(inspectSuppliedFcOwnership(domain, sequence, after, true)).toEqual([
    { index: 23, eu: 254, from: 'S', to: 'T', origin: 'engineered', category: 'fcrn', presetId: 'YTE' },
    { index: 25, eu: 256, from: 'T', to: 'E', origin: 'engineered', category: 'fcrn', presetId: 'YTE' },
  ]);
  const displayed = assembleChains(edited, bindings)[0]!.segments[0]!.changes;
  expect(displayed.map(change => [change.eu, change.origin]).toSorted((a, b) => Number(a[0]) - Number(b[0]))).toEqual([
    [252, 'observed'], [254, 'engineered'], [256, 'engineered'], [282, 'observed'],
  ]);
  expect(serializeAbml(applyFcPreset(edited, 0, 0, 'YTE', false, after))).toBe(serializeAbml(original));
});

test('refuses absent, incomplete, incompatible, or stale site evidence and DSEQ divergence', async () => {
  const original = supplied(ch2);
  const { eu, records } = await ch2Evidence(original);
  expect(() => applyFcPreset(original, 0, 0, 'LALA', true)).toThrow(/Verified backend EU/);
  expect(() => applyFcPreset(mol('CH2(1)'), 0, 0, 'LALA', true)).toThrow(/Import sequences with a supported subclass/);
  const incomplete = await ch2Evidence(original, [[3, 234, 'L']]);
  expect(() => applyFcPreset(original, 0, 0, 'LALA', true, incomplete.eu)).toThrow(/does not verify all reference residues/);
  const incompatible = await ch2Evidence(original, [[3, 234, 'F'], [4, 235, 'L']]);
  expect(() => applyFcPreset(original, 0, 0, 'LALA', true, incompatible.eu)).toThrow(/does not verify all reference residues/);
  const changed = supplied(set(ch2, 50, 'X'));
  expect((await bindDomainAnnotations(changed, records)).get(1)?.status).toBe('stale');
  expect(() => applyFcPreset(changed, 0, 0, 'LALA', true, eu)).toThrow(/Stale/);
  const dseq = mol(`${text('CH2')}\nASEQ(1)=${ch2};DSEQ(1)=AAA;`);
  expect(() => applyFcPreset(dseq, 0, 0, 'LALA', true, eu)).toThrow(/conflicting DSEQ/);
  expect(() => applyFcPreset(templateDomain('H'), 0, 0, 'S228P', true)).toThrow(/incompatible/);
  expect(() => applyFcPreset(templateDomain('CH3'), 0, 0, 'charge-negative', true)).toThrow(/No supported/);
});

test.each([
  ['G1m17,nG1m1', 'DDKK-pos-E'],
  ['G1m17,nG1m1', 'ARTS3-pos-E'],
  ['G1m17,nG1m1 / IGHG1*03', 'DDKK-pos-E'],
])('validates %s EU numbering and restores its reference on %s removal', async (referenceVersion, preset) => {
  const frozen = HEAVY_REFERENCES.IgG1.CH3;
  const reference = { ...frozen, sequence: set(set(frozen.sequence, 14, 'E'), 16, 'M'), referenceVersion };
  const sites = contiguousSites(reference.sequence, 342);
  const original = mol(`${text('CH3')}\nASEQ(1)=${reference.sequence};`);
  const { eu, records } = await fixture(original, 1, reference, sites);
  const overrides: string[] = [];
  const edited = applyFcPreset(original, 0, 0, preset, true, eu, undefined, notes => overrides.push(...notes));
  expect(overrides).toEqual([]);
  const changed = edited.sequences[0]!.value;
  expect(changed[14]).toBe('K');
  expect(changed[16]).toBe('M');
  expect(() => applyFcPreset(edited, 0, 0, preset, false, eu)).toThrow(/Stale/);

  const reopened = reopenProject(edited);
  const bindings = await bindDomainAnnotations(reopened, carryForwardDomainAnnotations(original, edited, records));
  const current = bindings.get(1)!.eu!;
  expect(current.reference_version).toBe(referenceVersion);
  expect(current.substitutions).toContainEqual(expect.objectContaining({ name: 'E356K' }));
  expect(inspectSuppliedFcOwnership(segment(reopened).domain, changed, current)).toContainEqual(
    expect.objectContaining({ eu: 356, from: 'E', to: 'K' }),
  );
  expect(serializeAbml(applyFcPreset(reopened, 0, 0, preset, false, current))).toBe(serializeAbml(original));

  const imported = mol(`${text('CH3')}\nASEQ(1)=${changed};`);
  const importedEu = { ...current, presets: [preset] };
  expect(serializeAbml(applyFcPreset(imported, 0, 0, preset, false, importedEu))).toBe(serializeAbml(original));
});

test('requires the named CH3 reference and matching EU 356 residue for the IgG1 allotype', async () => {
  const frozen = HEAVY_REFERENCES.IgG1.CH3;
  const sequence = set(set(frozen.sequence, 14, 'E'), 16, 'M');
  const original = mol(`${text('CH3')}\nASEQ(1)=${sequence};`);
  const { eu: unversioned } = await fixture(original, 1, { ...frozen, sequence }, contiguousSites(sequence, 342));
  const { eu: inconsistent } = await fixture(original, 1, { ...frozen, referenceVersion: 'G1m17,nG1m1' },
    contiguousSites(frozen.sequence, 342));
  // Each background variant is rejected for its own background, and the other variant is not
  // offered at all: the frozen G1m1 reference carries D356 and only a named nG1m1 map proves E356.
  for (const [evidence, preset] of [[unversioned, 'DDKK-pos-D'], [inconsistent, 'DDKK-pos-E']] as const) {
    expect(() => applyFcPreset(original, 0, 0, preset, true, evidence)).toThrow(/does not verify all reference residues/);
  }
  for (const [evidence, preset] of [[unversioned, 'DDKK-pos-E'], [inconsistent, 'DDKK-pos-D']] as const) {
    expect(() => applyFcPreset(original, 0, 0, preset, true, evidence)).toThrow(/incompatible reference residues/);
  }
});

test('sidecar restores actual overwritten residues after a project round trip', async () => {
  const original = supplied(set(ch2, 2, 'Y'));
  const { eu } = await ch2Evidence(original);
  const edited = reopenProject(applyFcPreset(original, 0, 0, 'LALA', true, eu));
  expect(edited.chains[0]?.domains[0]?.metadata?.fcEdits).toMatchObject([{ preset: 'LALA', mode: 'aseq', owned: [0, 1], fromChars: 'YL' }]);
  const { eu: editedEu } = await ch2Evidence(edited);
  expect(inspectSuppliedFcOwnership(segment(edited).domain, edited.sequences[0]!.value, editedEu, true)).toMatchObject([
    { eu: 234, from: 'Y', to: 'A' }, { eu: 235, from: 'L', to: 'A' },
  ]);
  expect(serializeAbml(applyFcPreset(edited, 0, 0, 'LALA', false, editedEu))).toBe(serializeAbml(original));
});

test('switches rival supplied edits atomically using the current domain map', async () => {
  const reference = HEAVY_REFERENCES.IgG1.CH3;
  const sites = contiguousSites(reference.sequence, 342);
  const original = mol(`${text('CH3')}|CH3(2)\nASEQ(1)=${reference.sequence};`, { 1: { subclass: 'IgG1' }, 2: { subclass: 'IgG1' } });
  const before = await fixture(original, 1, reference, sites);
  const knob = applyFcPreset(original, 0, 0, 'KIH-knob', true, before.eu);
  const after = await fixture(knob, 1, reference, sites);
  const hole = applyFcPreset(knob, 0, 0, 'KIH-hole', true, after.eu);
  expect(hole.sequences[0]!.value).toBe(set(set(set(reference.sequence, 24, 'S'), 26, 'A'), 65, 'V'));
  expect(assembleChains(hole)[1]!.sequence).toBe(reference.sequence);
  expect(hasFcPresetEdit(segment(hole).domain, 'KIH-knob')).toBe(false);
  expect(hasFcPresetEdit(segment(hole).domain, 'KIH-hole')).toBe(true);
});

test('review rescopes compatible frozen edits and identifies incompatible ones', () => {
  let m = mol('H(1)-CH3(2)', { 1: { subclass: 'IgG4' }, 2: { subclass: 'IgG4' } });
  m = applyFcPreset(applyFcPreset(m, 0, 0, 'S228P', true), 0, 1, 'LS', true);
  const result = reviewFcSubclass(m, 0, 'IgG1');
  expect(result.conflicts).toEqual([expect.stringContaining('S228P')]);
  expect(getDomainSubclass(segment(result.molecule).domain)).toBe('IgG1');
  expect(assembleChains(result.molecule)[0]!.segments.map(s => s.changes.length)).toEqual([0, 2]);
  expect(segment(m).changes).toHaveLength(1);
});

test('subclass review requires the matching map and reverts all verified managed edits in one transaction', async () => {
  const initial = set(ch2, 20, 'Y');
  const original = supplied(initial);
  const before = await ch2Evidence(original);
  const withYte = applyFcPreset(original, 0, 0, 'YTE', true, before.eu);
  const forLala = await ch2Evidence(withYte);
  const edited = applyFcPreset(withYte, 0, 0, 'LALA', true, forLala.eu);
  const current = await ch2Evidence(edited);
  expect(() => reviewFcSubclass(edited, 0, 'IgG4')).toThrow(/Verified backend EU/);
  expect(() => reviewFcSubclass(edited, 0, 'IgG4', new Map([[2, current.eu]]))).toThrow(/Verified backend EU/);
  expect(() => reviewFcSubclass(edited, 0, 'IgG4', new Map([[1, before.eu]]))).toThrow(/Stale/);
  const result = reviewFcSubclass(edited, 0, 'IgG4', new Map([[1, current.eu]]));
  expect(result.conflicts).toEqual([expect.stringContaining('YTE'), expect.stringContaining('LALA')]);
  expect(result.molecule.sequences[0]!.value).toBe(initial);
  expect(getDomainSubclass(segment(result.molecule).domain)).toBe('IgG4');
  expect(hasFcPresetEdit(segment(result.molecule).domain, 'LALA')).toBe(false);
  expect(hasFcPresetEdit(segment(result.molecule).domain, 'YTE')).toBe(false);
  expect(hasFcPresetEdit(segment(edited).domain, 'LALA')).toBe(true);
});

test('stale ownership cannot overwrite manually replaced ASEQ even with freshly verified numbering', async () => {
  const original = supplied(ch2);
  const { eu } = await ch2Evidence(original);
  const edited = applyFcPreset(original, 0, 0, 'LALA', true, eu);
  const corrupted = { ...edited, sequences: edited.sequences.map(seq => ({ ...seq, value: set(seq.value, 3, 'P') })) };
  const { eu: current } = await ch2Evidence(corrupted);
  expect(() => applyFcPreset(corrupted, 0, 0, 'LALA', false, current)).toThrow(/Stale.*ownership/);
  expect(segment(corrupted).sequence).toBe(corrupted.sequences[0]!.value);
});

test.each(['IgG1', 'IgG1(REM)', 'IgG4'] as const)('%s K447del updates frozen templates without EU numbering', subclass => {
  const { sequence } = HEAVY_REFERENCES[subclass].CH3;
  const template = text('CH3');
  const original = mol(`${template}|CH3(2)`, { 1: { subclass }, 2: { subclass } });
  const edited = reopenProject(applyFcPreset(original, 0, 0, 'K447del', true));
  const [first, second] = assembleChains(edited);
  expect(first!.sequence).toBe(sequence.slice(0, -1));
  expect(first!.length).toBe(sequence.length - 1);
  expect(first!.segments[0]!.changes).toEqual([{ index: sequence.length - 1, eu: null, from: 'K', to: '', category: 'other', presetId: 'K447del', origin: 'engineered' }]);
  expect(second!.sequence).toBe(sequence);
  expect(applyFcPreset(edited, 0, 0, 'K447del', true)).toBe(edited);
  expect(serializeAbml(applyFcPreset(edited, 0, 0, 'K447del', false))).toBe(serializeAbml(original));
  const fusion = mol(`${template}-L(2)-VHH(3)\nASEQ(2)=GGGGS; ASEQ(3)=QVQL;`, { 1: { subclass } });
  const shortened = applyFcPreset(fusion, 0, 0, 'K447del', true);
  expect(assembleChains(shortened)[0]!.segments.map(segment => segment.sequence)).toEqual([sequence.slice(0, -1), 'GGGGS', 'QVQL']);
  expect(serializeAbml(applyFcPreset(shortened, 0, 0, 'K447del', false))).toBe(serializeAbml(fusion));
});

test('edits and reverts measured CH3 lysine without changing a downstream linker or fusion domain', async () => {
  const reference = HEAVY_REFERENCES.IgG1.CH3;
  const length = reference.sequence.length;
  const fromFc = (residues: string) => mol(`${text('CH3')}-L(2)-VHH(3)\nASEQ(1)=${residues}; ASEQ(2)=GGGGSGGGGS; ASEQ(3)=QVQL;`);
  const clipped = fromFc(reference.sequence.slice(0, -1));
  const sites: Site[] = [[length - 1, 446, 'G'], [length, 447, 'K']];
  const clippedBinding = await fixture(clipped, 1, reference, sites.slice(0, 1), [{ eu: 447, reference: 'K', name: 'K447del' }]);
  const reverted = applyFcPreset(clipped, 0, 0, 'K447del', false, clippedBinding.eu);
  expect(serializeAbml(reverted)).toBe(serializeAbml(fromFc(reference.sequence)));
  const fullBinding = await fixture(reverted, 1, reference, sites);
  const removed = applyFcPreset(reverted, 0, 0, 'K447del', true, fullBinding.eu);
  expect(removed.sequences.map(({ value }) => value)).toEqual([reference.sequence.slice(0, -1), 'GGGGSGGGGS', 'QVQL']);
});

test.each(['IgG1', 'IgG1(REM)', 'IgG4'] as const)('%s supplied K447del requires a verified terminal site and explicit deletion to undo', async subclass => {
  const reference = HEAVY_REFERENCES[subclass].CH3;
  const length = reference.sequence.length;
  const withAseq = (residues: string) => mol(`${text('CH3')}[LENGTH:${residues.length}]|CH3(2)\nASEQ(1)=${residues};`, { 1: { subclass }, 2: { subclass } });
  const sites: Site[] = [[length - 1, 446, 'G'], [length, 447, 'K']];
  const original = withAseq(reference.sequence);
  const before = await fixture(original, 1, reference, sites);
  const edited = reopenProject(applyFcPreset(original, 0, 0, 'K447del', true, before.eu));
  const [first, second] = assembleChains(edited);
  expect(first!.sequence).toBe(reference.sequence.slice(0, -1));
  expect(first!.length).toBe(length - 1);
  expect(serializedLength(edited)).toBe(String(length - 1));
  expect(second!.sequence).toBe(reference.sequence);
  const deletion = [{ eu: 447, reference: 'K', name: 'K447del' }];
  const after = await fixture(edited, 1, reference, sites.slice(0, 1), deletion);
  expect(applyFcPreset(edited, 0, 0, 'K447del', true, after.eu)).toBe(edited);
  expect(serializeAbml(applyFcPreset(edited, 0, 0, 'K447del', false, after.eu))).toBe(serializeAbml(original));
  const noDeletion = await fixture(edited, 1, reference, sites.slice(0, 1));
  expect(() => applyFcPreset(edited, 0, 0, 'K447del', false, noDeletion.eu)).toThrow(/Stale.*ownership/);
  const noAnchor = await fixture(edited, 1, reference, [], deletion);
  expect(() => applyFcPreset(edited, 0, 0, 'K447del', false, noAnchor.eu)).toThrow(/Stale.*ownership/);
  const clipped = withAseq(reference.sequence.slice(0, -1));
  const clippedEvidence = await fixture(clipped, 1, reference, sites.slice(0, 1), deletion);
  expect(applyFcPreset(clipped, 0, 0, 'K447del', true, clippedEvidence.eu)).toBe(clipped);
  expect(serializeAbml(applyFcPreset(clipped, 0, 0, 'K447del', false, clippedEvidence.eu))).toBe(serializeAbml(original));
  expect(() => applyFcPreset(clipped, 0, 0, 'K447del', true, noDeletion.eu)).toThrow('K447 is absent');
  expect(applyFcPreset(clipped, 0, 0, 'K447del', false, noDeletion.eu)).toBe(clipped);
  const imported = planFcMutationAction(clipped, 'K447del', { chain: 0, index: 0 }, new Map([[1, clippedEvidence.eu]]));
  expect(imported).toMatchObject({ state: 'all', imported: true });
  const rebound = await bindDomainAnnotations(imported.molecule!, carryForwardDomainAnnotations(clipped, imported.molecule!, clippedEvidence.records));
  expect(rebound.get(1)?.eu?.residues.at(-1)).toMatchObject({ eu: 447, observed: 'K' });
  expect(rebound.get(1)?.eu?.deletions).toEqual([]);
  const substitute = withAseq(reference.sequence.slice(0, -1) + 'R');
  const substituteEvidence = await fixture(substitute, 1, reference, sites);
  expect(() => applyFcPreset(substitute, 0, 0, 'K447del', true, substituteEvidence.eu)).toThrow(/requires terminal lysine/);
  expect(applyFcPreset(substitute, 0, 0, 'K447del', false, substituteEvidence.eu)).toBe(substitute);
  const trailing = withAseq(reference.sequence + 'A');
  const trailingEvidence = await fixture(trailing, 1, reference, sites);
  expect(() => applyFcPreset(trailing, 0, 0, 'K447del', true, trailingEvidence.eu)).toThrow('K447 is absent');
});

function serializedLength(m: ReturnType<typeof mol>) {
  return segment(m).domain.commentGroups.flat().find(comment => comment.key === 'LENGTH')?.value;
}


test('stacks and reverses Fc edits with mutually dependent EU evidence', async () => {
  const ch3 = HEAVY_REFERENCES.IgG1.CH3;
  let molecule = mol(`${text('CH2')}-${text('CH3').replace('(1)', '(2)')}ASEQ(1)=${ch2};ASEQ(2)=${ch3.sequence};`);
  const original = molecule;
  const first = await ch2Evidence(molecule);
  const second = await fixture(molecule, 2, ch3, contiguousSites(ch3.sequence, 342));
  let records: readonly DomainAnnotation[] = [
    { domain_id: 1, domain_type: 'CH2', eu: { ...first.eu, dependencies: [{ domain_id: 2, aseq_sha256: second.eu.aseq_sha256 }] } },
    { domain_id: 2, domain_type: 'CH3', eu: { ...second.eu, dependencies: [{ domain_id: 1, aseq_sha256: first.eu.aseq_sha256 }] } },
  ];
  for (const [id, preset, apply, expected] of [
    [1, 'YTE', true, ['YTE']], [1, 'LALAPG', true, ['YTE', 'LALAPG']], [2, 'K447del', true, ['K447del']],
    [2, 'K447del', false, []], [1, 'YTE', false, ['LALAPG']], [1, 'LALAPG', false, []],
  ] as const) {
    const bindings = await bindDomainAnnotations(molecule, records);
    const next = applyFcPreset(molecule, 0, id - 1, preset, apply, bindings.get(id)?.eu);
    records = carryForwardDomainAnnotations(molecule, next, records);
    molecule = next;
    const rebound = await bindDomainAnnotations(molecule, records);
    expect([...rebound.values()].map(binding => binding.status)).toEqual(['valid', 'valid']);
    expect(rebound.get(id)?.eu?.presets).toEqual(expected);
    if (preset === 'K447del') {
      expect(rebound.get(id)?.eu?.deletions.map(site => site.name)).toEqual(expected);
      expect(rebound.get(id)?.eu?.residues.at(-1)?.eu).toBe(apply ? 446 : 447);
    }
  }
  expect(serializeAbml(molecule)).toBe(serializeAbml(original));
});

test.each(['IgG1', 'IgG1(REM)'] as const)('%s upper-hinge edits remove the free EU C220 on frozen templates', subclass => {
  const original = templateDomain('H', subclass);
  const hinge = HEAVY_REFERENCES[subclass].H.sequence;
  const substituted = reopenProject(applyFcPreset(original, 0, 0, 'C220S', true));
  expect(segment(substituted).sequence).toBe(set(hinge, 4, 'S'));
  expect(serializeAbml(applyFcPreset(substituted, 0, 0, 'C220S', false))).toBe(serializeAbml(original));
  const truncated = reopenProject(applyFcPreset(original, 0, 0, 'H-upper-del', true));
  expect(segment(truncated).sequence).toBe(hinge.slice(5));
  expect(segment(truncated).changes.map(change => `${change.index}:${change.from}${change.to}`).join(' '))
    .toBe('0:E 1:P 2:K 3:S 4:C');
  expect(serializeAbml(applyFcPreset(truncated, 0, 0, 'H-upper-del', false))).toBe(serializeAbml(original));
});

test.each(['C220S', 'H-upper-del'])('does not offer %s on the IgG4 hinge, which carries G220', id => {
  expect(() => applyFcPreset(templateDomain('H', 'IgG4'), 0, 0, id, true)).toThrow(/incompatible reference residues/);
});

test.each(['IgG1', 'IgG1(REM)'] as const)(
  '%s supplied upper-hinge deletion requires explicit deletions and a verified EU 221 anchor', async subclass => {
    const reference = HEAVY_REFERENCES[subclass].H;
    const hinge = reference.sequence;
    const withAseq = (residues: string) => mol(`H(1)[LENGTH:${residues.length}]\nASEQ(1)=${residues};`, { 1: { subclass } });
    const original = withAseq(hinge);
    const before = await fixture(original, 1, reference, contiguousSites(hinge, 216));
    const edited = reopenProject(applyFcPreset(original, 0, 0, 'H-upper-del', true, before.eu));
    expect(assembleChains(edited)[0]?.sequence).toBe(hinge.slice(5));
    expect(serializedLength(edited)).toBe(String(hinge.length - 5));
    const deletions = Array.from(hinge.slice(0, 5), (aa, i) => ({ eu: 216 + i, reference: aa, name: `${aa}${216 + i}del` }));
    const trimmed: Site[] = Array.from(hinge.slice(5), (aa, i) => [i + 1, 221 + i, aa]);
    const after = await fixture(edited, 1, reference, trimmed, deletions);
    expect(applyFcPreset(edited, 0, 0, 'H-upper-del', true, after.eu)).toBe(edited);
    expect(serializeAbml(applyFcPreset(edited, 0, 0, 'H-upper-del', false, after.eu))).toBe(serializeAbml(original));
    const noDeletions = await fixture(edited, 1, reference, trimmed);
    expect(() => applyFcPreset(edited, 0, 0, 'H-upper-del', false, noDeletions.eu)).toThrow(/Stale.*ownership/);
    const noAnchor = await fixture(edited, 1, reference, trimmed.slice(1), deletions);
    expect(() => applyFcPreset(edited, 0, 0, 'H-upper-del', false, noAnchor.eu)).toThrow(/Stale.*ownership/);
    // A crossed heavy chain lacks the same residues, so an import counts only once the service
    // has named the preset. Deletion records alone stay unattributed.
    const clipped = withAseq(hinge.slice(5));
    const unnamed = await fixture(clipped, 1, reference, trimmed, deletions);
    const clippedEvidence = { ...unnamed.eu, presets: ['H-upper-del'] };
    expect(applyFcPreset(clipped, 0, 0, 'H-upper-del', true, clippedEvidence)).toBe(clipped);
    expect(serializeAbml(applyFcPreset(clipped, 0, 0, 'H-upper-del', false, clippedEvidence))).toBe(serializeAbml(original));
    expect(applyFcPreset(clipped, 0, 0, 'H-upper-del', false, unnamed.eu)).toBe(clipped);
    for (const evidence of [unnamed.eu, noDeletions.eu]) {
      expect(() => applyFcPreset(clipped, 0, 0, 'H-upper-del', true, evidence))
        .toThrow('EU E216–C220 are absent or not verified at the start of the supplied hinge sequence');
    }
  });

test('carries verified GKdel coordinates through controlled supplied edits and restores both tail sites', async () => {
  const reference = HEAVY_REFERENCES.IgG1.CH3;
  const original = mol(`CH3(1)-L(2)-VHH(3)\nASEQ(1)=${reference.sequence}; ASEQ(2)=GGGGS; ASEQ(3)=QVQL;`);
  const start = reference.sequence.length - 2;
  const { eu, records } = await fixture(original, 1, reference, contiguousSites(reference.sequence, 342).slice(-3));
  const edited = applyFcPreset(original, 0, 0, 'GKdel', true, eu);
  const carried = carryForwardDomainAnnotations(original, edited, records);
  const binding = (await bindDomainAnnotations(edited, carried)).get(1)!;
  expect(binding.status).toBe('valid');
  expect(binding.eu?.presets).toEqual(['GKdel']);
  expect(binding.eu?.deletions.map(({ name }) => name)).toEqual(['G446del', 'K447del']);
  expect(edited.sequences.map(({ value }) => value)).toEqual([reference.sequence.slice(0, start), 'GGGGS', 'QVQL']);
  expect(serializeAbml(applyFcPreset(edited, 0, 0, 'GKdel', false, binding.eu))).toBe(serializeAbml(original));
});

test('names the missing CH3 tail when GKdel cannot verify EU G446/K447', async () => {
  const reference = HEAVY_REFERENCES.IgG1.CH3;
  const clipped = mol(`CH3(1)\nASEQ(1)=${reference.sequence.slice(0, -2)};`);
  const { eu } = await fixture(clipped, 1, reference, contiguousSites(reference.sequence, 342).slice(-5, -2));
  expect(() => applyFcPreset(clipped, 0, 0, 'GKdel', true, eu))
    .toThrow('EU G446/K447 are absent or not verified at the end of the supplied CH3 sequence');
});
