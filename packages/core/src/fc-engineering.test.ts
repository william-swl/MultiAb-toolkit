import { expect, test } from 'vitest';
import { applyFcPreset, fcReferenceSubclass, findFcUnits, listDomainFcMutations, parseAbml,
  planFcMutationAction, removeDomainFcMutation, reviewAntibodyEngineering, reviewFcSubclassBatch,
  serializeAbml, swapDomainFcMutation } from './index.js';
import { aseqSha256, bindDomainAnnotations } from './domain-annotations.js';
import type { BackendEuNumbering } from './domain-annotations.js';
import { FC_MUTATION_GROUPS } from './fc-engineering.js';
import { fcPresetCategory } from './fc-sequence.js';
import { MUTATION_CATEGORIES } from './mutation-categories.js';
import { HEAVY_REFERENCES, HUMAN_SUBCLASSES, referenceEuPosition } from './sequence-references.js';
import type { AbmlMolecule, HumanSubclass } from './index.js';

const pair = 'H(1:4)-CH2(2:5)-CH3(3:6)|H(4)-CH2(5)-CH3(6)';
const double = `${pair}|H(7)-CH2(8)-CH3(9)|H(10)-CH2(11)-CH3(12:9)`;
const molecule = (text: string): AbmlMolecule => parseAbml(text).molecule;
const typed = (text: string, subclass: HumanSubclass = 'IgG1', chains = [0, 1]): AbmlMolecule =>
  reviewFcSubclassBatch(molecule(text), chains, subclass).molecule;
const active = (m: AbmlMolecule, chain: number, index: number, id: string) =>
  listDomainFcMutations(m, { chain, index }).find(mutation => mutation.entry.id === id);

function toggle(m: AbmlMolecule, id: string, expected?: 'none' | 'partial' | 'all'): AbmlMolecule {
  const plan = planFcMutationAction(m, id);
  if (expected) expect(plan.state).toBe(expected);
  expect(plan.reason).toBeUndefined();
  expect(plan.molecule).toBeDefined();
  return plan.molecule!;
}

test('recognizes one-way Fc pairs and omits chains containing only split Fc domains', () => {
  expect(findFcUnits(molecule(`${double}|VH(13)-CH3(14)|VL(15)-CL(16)`))).toEqual([
    { chains: [0, 1] }, { chains: [2, 3] }, { chains: [4] },
  ]);
  const m = molecule('CH3(1)|CH3(2)');
  const split = { ...m, chains: [m.chains[0]!, { ...m.chains[1]!, domains: [{ ...m.chains[1]!.domains[0]!, split: 1 }] }] };
  expect(findFcUnits(split)).toEqual([{ chains: [0] }]);
});

test('reports mixed subclass, reviews all conflicts, and permits annotation-only edits without subclass', () => {
  const unspecified = molecule(pair);
  expect(fcReferenceSubclass(unspecified, [0, 1])).toBeNull();
  expect(planFcMutationAction(unspecified, 'YTE').reason).toMatch(/reference subclass/);
  expect(active(toggle(unspecified, 'Charge pair'), 0, 2, 'Charge pair')).toMatchObject({ local: 'charge-positive', partner: 'charge-negative' });
  const igg4 = toggle(typed(double, 'IgG4', [0, 1, 2, 3]), 'S228P');
  const first = reviewFcSubclassBatch(igg4, [0], 'IgG1');
  expect(fcReferenceSubclass(first.molecule, [0, 1])).toBe('mixed');
  const review = reviewFcSubclassBatch(first.molecule, [0, 1, 2, 3], 'IgG1');
  expect(review.conflicts).toEqual([2, 3, 4].map(chain => `Chain ${chain} · S228P on H (1)`));
  expect(fcReferenceSubclass(review.molecule, [0, 1, 2, 3])).toBe('IgG1');
  expect(serializeAbml(review.molecule)).not.toContain('S228P');
});

test.each([
  ['YTE', 'IgG1', 1], ['LALAPG', 'IgG1', 1], ['N297A', 'IgG1 REM', 1], ['S228P', 'IgG4', 0], ['K447del', 'IgG1', 2],
] as const)('completes and removes %s across two Fc units', (id, subclass, index) => {
  const original = typed(double, subclass, [0, 1, 2, 3]);
  const oneSide = applyFcPreset(original, 2, index, id, true);
  const all = toggle(oneSide, id, 'partial');
  [0, 1, 2, 3].forEach(chain => expect(active(all, chain, index, id)?.local).toBe(id));
  expect(serializeAbml(toggle(all, id, 'all'))).toBe(serializeAbml(original));
});

test('stages all targets atomically when a later target is incompatible or lacks evidence', () => {
  const m = typed(`${double}\nASEQ(8)=ACDE;`, 'IgG1', [0, 1, 2, 3]);
  const text = serializeAbml(m);
  expect(planFcMutationAction(m, 'YTE')).toMatchObject({ reason: expect.stringMatching(/Chain 3.*backend EU/) });
  expect(planFcMutationAction(m, 'YTE').molecule).toBeUndefined();
  expect(serializeAbml(m)).toBe(text);
  const dseq = typed(`${pair}\nDSEQ(5)=ACGT;`);
  expect(planFcMutationAction(dseq, 'YTE').reason).toMatch(/Chain 2.*DSEQ/);
  const mixed = reviewFcSubclassBatch(typed(pair), [1], 'IgG4').molecule;
  expect(planFcMutationAction(mixed, 'LALA', { chain: 0, index: 1 }).reason).toMatch(/Chain 2.*incompatible/);
});

test('aligns asymmetric roles to existing KiH and preserves partial placements', () => {
  const original = typed(double, 'IgG1', [0, 1, 2, 3]);
  const one = applyFcPreset(original, 0, 2, 'KIH-hole', true);
  let m = toggle(one, 'KiH', 'partial');
  expect(active(m, 0, 2, 'KiH')).toMatchObject({ local: 'KIH-hole', partner: 'KIH-knob' });
  expect(active(m, 2, 2, 'KiH')).toMatchObject({ local: 'KIH-knob', partner: 'KIH-hole' });
  m = toggle(toggle(m, 'KiH disulfide'), 'RF');
  expect(active(m, 0, 2, 'KiH disulfide')).toMatchObject({ local: 'KIH-Y349C', partner: 'KIH-S354C' });
  expect(active(m, 1, 2, 'RF')).toMatchObject({ local: undefined, partner: 'RF', canSwap: true });
  expect(active(m, 3, 2, 'RF')?.local).toBe('RF');
  expect(reviewAntibodyEngineering(m).filter(review => review.code === 'KIH-DISULFIDE'))
    .toEqual([[1, 2], [3, 4]].map(chains => expect.objectContaining({ chains, message: expect.stringMatching(/Connectivity is unconfirmed/) })));
  expect(active(toggle(original, 'RF'), 0, 2, 'RF')?.local).toBe('RF');
  const standalone = typed('CH3(1)', 'IgG1', [0]);
  for (const [id, role] of [['KiH', 'KIH-knob'], ['KiH disulfide', 'KIH-S354C'], ['Charge pair', 'charge-positive'], ['RF', 'RF']] as const) {
    const result = planFcMutationAction(standalone, id);
    expect(result.standaloneChains).toEqual([0]);
    expect(active(result.molecule!, 0, 0, id)?.local).toBe(role);
  }
});

test.each(['KiH', 'KiH disulfide', 'Charge pair', 'RF'])('swaps, removes one, and removes both roles for %s', id => {
  const original = typed(pair);
  const address = { chain: 0, index: 2 };
  const both = toggle(original, id);
  const before = active(both, 0, 2, id)!;
  const swapped = swapDomainFcMutation(both, address, before);
  expect(active(swapped, 0, 2, id)).toMatchObject({ local: before.partner, partner: before.local });
  const restored = swapDomainFcMutation(swapped, address, active(swapped, 0, 2, id)!);
  const single = removeDomainFcMutation(restored, address, active(restored, 0, 2, id)!, 'single');
  if (before.partner) {
    expect(active(single, 0, 2, id)).toMatchObject({ local: undefined, partner: before.partner });
    const moved = swapDomainFcMutation(single, address, active(single, 0, 2, id)!);
    expect(active(moved, 0, 2, id)).toMatchObject({ local: before.partner, partner: undefined });
  } else expect(active(single, 0, 2, id)).toBeUndefined();
  expect(serializeAbml(removeDomainFcMutation(swapped, address, active(swapped, 0, 2, id)!, 'pair')))
    .toBe(serializeAbml(original));
});

test('uses the exact selected domain and its explicit partner when a chain repeats CH3', () => {
  const m = typed('CH3(1:3)-CH3(2:4)|CH3(3)-CH3(4)');
  expect(planFcMutationAction(m, 'KiH').reason).toMatch(/specific CH3/);
  const selected = planFcMutationAction(m, 'KiH', { chain: 1, index: 1 }).molecule!;
  expect(active(selected, 1, 1, 'KiH')).toMatchObject({ local: 'KIH-knob', partner: 'KIH-hole' });
  expect(active(selected, 0, 0, 'KiH')).toBeUndefined();
});

test('keeps Fc groups, site coloring, and subclass restrictions in sync', () => {
  const groups = FC_MUTATION_GROUPS.filter(group => group.id !== 'crossmab');
  expect(MUTATION_CATEGORIES.map(({ id }) => id)).toEqual(['fr', 'disulfide', 'fcrn', 'effector', 'kih', 'other']);
  expect(groups.map(({ id, name }) => [id, name])).toEqual(MUTATION_CATEGORIES.slice(1).map(({ id, label }) => [id, label]));
  expect(FC_MUTATION_GROUPS.find(group => group.id === 'crossmab')?.entries).toEqual([]);
  expect(fcPresetCategory('S228P', 'S228P')).toBe('disulfide');
  expect(fcPresetCategory('KIH-S354C', 'S354C')).toBe('disulfide');
  expect(fcPresetCategory('KIH-knob', 'T366W')).toBe('kih');
  expect(fcPresetCategory('KIH-knob', 'T366S')).toBeUndefined();
  expect(fcPresetCategory('K447del', 'K447del')).toBe('other');
  for (const group of groups) for (const entry of group.entries) {
    for (const preset of entry.presets) if (preset) expect(fcPresetCategory(preset)).toBe(group.id);
    for (const subclass of HUMAN_SUBCLASSES) {
      const m = typed(`${entry.domain}(1)-${entry.domain === 'CH3' ? 'CH2' : 'CH3'}(2)`, subclass, [0]);
      const terminal = entry.domain === 'CH3' ? typed('CH3(1)', subclass, [0]) : m;
      const result = planFcMutationAction(terminal, entry.id);
      const supported = entry.supportedSubclasses?.includes(subclass) ?? true;
      if (supported) expect(result.molecule, `${entry.id} on ${subclass}`).toBeDefined();
      else expect(result.reason).toMatch(new RegExp(`${entry.supportedSubclasses?.[0]} only.*current: ${subclass}`));
    }
  }
});

type ImportedDomain = readonly [id: number, kind: 'H' | 'CH2' | 'CH3', subclass: HumanSubclass, changes: Readonly<Record<number, string>>];

async function importedFixture(text: string, specs: readonly ImportedDomain[]) {
  const references = specs.map(([id, kind, subclass, changes]) => {
    const frozen = HEAVY_REFERENCES[subclass][kind];
    const residues = Array.from(frozen.sequence, (reference, i) => {
      const eu = referenceEuPosition(subclass, kind, i)!;
      return { eu, reference, observed: changes[eu] ?? reference, domain_position: i + 1 };
    });
    return { id, kind, frozen, residues, sequence: residues.map(site => site.observed).join('') };
  });
  const original = molecule(`${text}\n${references.map(({ id, sequence }) => `ASEQ(${id})=${sequence};`).join('')}`);
  const records = await Promise.all(references.map(async ({ id, kind, frozen, residues, sequence }) => ({ domain_id: id, domain_type: kind, eu: {
    scheme: 'EU' as const, reference: frozen.accession.replace(/-1$/, ''), aseq_sha256: await aseqSha256(sequence),
    reference_sha256: await aseqSha256(frozen.sequence), unnumbered: 0, residues, deletions: [],
    substitutions: residues.filter(site => site.observed !== site.reference).map(site => ({ ...site, name: `${site.reference}${site.eu}${site.observed}` })),
  } })));
  const bindings = await bindDomainAnnotations(original, records);
  const maps = new Map([...bindings].map(([id, binding]): [number, BackendEuNumbering] => {
    expect(binding.status).toBe('valid');
    return [id, binding.eu!];
  }));
  return { original, maps, records };
}

test.each(HUMAN_SUBCLASSES)('infers %s from bound, non-ambiguous EU numbering and prefers explicit subclass', async subclass => {
  const { original, maps } = await importedFixture('CH3(1)', [[1, 'CH3', subclass, {}]]);
  expect(fcReferenceSubclass(original, [0], maps)).toBe(subclass);
  expect(fcReferenceSubclass(original, [0], new Map([[1, { ...maps.get(1)!, alternate_reference: 'other' }]]))).toBeNull();
  const override = reviewFcSubclassBatch(original, [0], subclass === 'IgG4' ? 'IgG1' : 'IgG4', maps).molecule;
  expect(fcReferenceSubclass(override, [0], maps)).toBe(subclass === 'IgG4' ? 'IgG1' : 'IgG4');
  expect(planFcMutationAction(override, 'LS', undefined, maps).reason).toMatch(/Sequence EU reference is .*not IgG/);
});

test('reverts imported S228P, clears preset metadata, and rejects stale maps and DSEQ', async () => {
  const { original, maps, records } = await importedFixture('H*(1)[MOD:STABILIZATION,NOTE:S228P; @MultiAb:flag]-CH2(2)', [[1, 'H', 'IgG4', { 228: 'P' }]]);
  const address = { chain: 0, index: 0 };
  const applied = listDomainFcMutations(original, address, maps)[0]!;
  expect(applied).toMatchObject({ local: 'S228P', localState: 'imported' });
  const result = planFcMutationAction(original, 'S228P', undefined, maps);
  expect(result).toMatchObject({ state: 'all', imported: true });
  expect(serializeAbml(result.molecule!)).not.toMatch(/S228P|STABILIZATION/);
  expect(result.molecule!.sequences[0]!.value).toBe(HEAVY_REFERENCES.IgG4.H.sequence);
  expect(removeDomainFcMutation(original, address, applied, 'single', maps)).toEqual(result.molecule);
  expect((await bindDomainAnnotations(result.molecule!, records)).get(1)?.status).toBe('stale');
  expect(listDomainFcMutations(original, address)[0]?.removeReason).toMatch(/Verified backend EU/);
  const withDseq = molecule(`${serializeAbml(original)}DSEQ(1)=ACGT;`);
  expect(planFcMutationAction(withDseq, 'S228P', undefined, maps)).toMatchObject({ imported: true, reason: expect.stringMatching(/DSEQ/) });
  expect(listDomainFcMutations(withDseq, address, maps)[0]?.removeReason).toMatch(/DSEQ/);
});

test('offers both completion and reversion for a partially imported Fc pair', async () => {
  const { original, maps } = await importedFixture(pair, [
    [2, 'CH2', 'IgG1 REM', { 234: 'A', 235: 'A' }], [5, 'CH2', 'IgG1 REM', {}],
  ]);
  const plan = planFcMutationAction(original, 'LALA', undefined, maps);
  expect(plan).toMatchObject({ state: 'partial', imported: true });
  expect(plan.molecule?.sequences.map(seq => seq.value.slice(2, 4))).toEqual(['AA', 'AA']);
  expect(plan.revertMolecule?.sequences.map(seq => seq.value.slice(2, 4))).toEqual(['LL', 'LL']);
  const address = { chain: 0, index: 1 };
  const list = listDomainFcMutations(original, address, maps);
  expect(removeDomainFcMutation(original, address, list[0]!, 'pair', maps)).toEqual(plan.revertMolecule);
});

test('preserves verified imported subsets when completing LALAPG and reverts only requested imported sites', async () => {
  const existing = 'CH2*(1)[MOD:NOFCGR,NOTE:LALA; @MultiAb:flag]';
  const imported = await importedFixture(existing, [[1, 'CH2', 'IgG1', { 234: 'A', 235: 'A', 297: 'Q' }]]);
  const completed = planFcMutationAction(imported.original, 'LALAPG', undefined, imported.maps).molecule!;
  const verified = await importedFixture(serializeAbml(completed).split('\n')[0]!, [[1, 'CH2', 'IgG1', { 234: 'A', 235: 'A', 297: 'Q', 329: 'G' }]]);
  expect(verified.original.sequences[0]?.value).toBe(completed.sequences[0]?.value);
  const restored = planFcMutationAction(verified.original, 'LALAPG', undefined, verified.maps).molecule!;
  expect(restored.sequences[0]?.value).toBe(imported.original.sequences[0]?.value);

  const allImported = await importedFixture('CH2*(1)[MOD:NOFCGR,NOTE:LALAPG; @MultiAb:flag]',
    [[1, 'CH2', 'IgG1', { 234: 'A', 235: 'A', 297: 'Q', 329: 'G' }]]);
  const result = planFcMutationAction(allImported.original, 'P329G', undefined, allImported.maps);
  expect(result).toMatchObject({ state: 'all', imported: true });
  expect(result.molecule?.sequences[0]?.value).toBe(imported.original.sequences[0]?.value);
  expect(serializeAbml(result.molecule!)).not.toMatch(/LALAPG|NOFCGR/);
});

test('aligns KiH disulfides on imported knob/hole sides and swaps imported roles with one map per domain', async () => {
  const reversedRoles = { 366: 'S', 368: 'A', 407: 'V' };
  const specs = [[3, 'CH3', 'IgG1', reversedRoles], [6, 'CH3', 'IgG1', { 366: 'W' }]] as const;
  const { original, maps } = await importedFixture(pair, specs);
  const planned = planFcMutationAction(original, 'KiH disulfide', undefined, maps);
  expect(planned.molecule?.sequences.map(seq => [seq.value[7], seq.value[12]])).toEqual([['C', 'S'], ['Y', 'C']]);

  const disulfides = await importedFixture(pair, [
    [3, 'CH3', 'IgG1', { ...reversedRoles, 349: 'C' }], [6, 'CH3', 'IgG1', { 366: 'W', 354: 'C' }],
  ]);
  const address = { chain: 0, index: 2 };
  const applied = listDomainFcMutations(disulfides.original, address, disulfides.maps);
  for (const id of ['KiH', 'KiH disulfide']) {
    const mutation = applied.find(({ entry }) => entry.id === id)!;
    expect(mutation).toMatchObject({ localState: 'imported', partnerState: 'imported', canSwap: true });
    expect(mutation.swapReason).toBeUndefined();
    const result = swapDomainFcMutation(disulfides.original, address, mutation, disulfides.maps);
    const indexes = id === 'KiH' ? [24, 26, 65] : [7, 12];
    expect(result.sequences.map(seq => indexes.map(i => seq.value[i]))).toEqual(disulfides.original.sequences.toReversed().map(seq => indexes.map(i => seq.value[i])));
    const kept = id === 'KiH' ? [7, 12] : [24, 26, 65];
    expect(result.sequences.map(seq => kept.map(i => seq.value[i]))).toEqual(disulfides.original.sequences.map(seq => kept.map(i => seq.value[i])));
  }
});
