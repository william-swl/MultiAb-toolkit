import { expect, test } from 'vitest';
import { applyFcPreset, fcReferenceSubclass, findFcUnits, listDomainFcMutations, parseAbml,
  planFcMutationAction, removeDomainFcMutation, reviewAntibodyEngineering, reviewFcSubclassBatch,
  serializeAbml, swapDomainFcMutation } from './index.js';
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
