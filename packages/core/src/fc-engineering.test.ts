import { projectFixture, reopenProject } from './project-fixture.js';
import { expect, test } from 'vitest';
import { applyFcPreset, applyFrPreset, assembleChains, describeDomainMutations, describeFcMutationEntry, describePreset,
  fcReferenceSubclass, findFcUnits, findFvUnits, formatFcRuleSites, listDomainFcMutations, referenceSubclassChains,
  planDomainFcMutationSwap, planFcMutationAction, removeDomainFcMutation, reviewAntibodyEngineering, reviewFcSubclassBatch,
  fcHingeGuardrails, renderAbmlSvg, serializeAbml, validateAbml, summarizeAbml, swapDomainFcMutation, validatedStructureAnnotations } from './index.js';
import { aseqSha256, bindDomainAnnotations, carryForwardDomainAnnotations } from './domain-annotations.js';
import type { BackendEuNumbering } from './domain-annotations.js';
import { ABML_PRESETS, hasAbmlPreset, setAbmlPreset } from './abml-presets.js';
import { FC_MUTATION_GROUPS } from './fc-engineering.js';
import { fcPresetCategory } from './fc-sequence.js';
import { MUTATION_CATEGORIES } from './mutation-categories.js';
import { HEAVY_REFERENCES, HUMAN_SUBCLASSES, referenceEuPosition } from './sequence-references.js';
import type { AbmlMolecule, HumanSubclass, StructureAnnotations } from './index.js';

const pair = 'H(1:4)-CH2(2:5)-CH3(3:6)|H(4:1)-CH2(5:2)-CH3(6:3)';
const double = `${pair}|H(7)-CH2(8)-CH3(9:12)|H(10)-CH2(11)-CH3(12:9)`;
const molecule = projectFixture;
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

test('describes every named preset with the registered reference sites and a functional summary', () => {
  const euSites: Record<string, string> = {
    'FES': 'L234F / L235E / P331S',
    'FEA': 'L234F / L235E / D265A',
    'DAPA': 'D265A / P329A',
    'LALAPA': 'L234A / L235A / P329A',
    'L235E-P329G': 'L235E / P329G',
    'FALA-P329G': 'F234A / L235A / P329G',
    'LALAGA': 'L234A / L235A / G237A',
    'AEASS': 'L234A / L235E / G237A / A330S / P331S',
    'D265A': 'D265A',
    'DE': 'S239D / I332E',
    'DLE': 'S239D / A330L / I332E',
    'GAALIE': 'G236A / A330L / I332E',
    'GASDALIE': 'G236A / S239D / A330L / I332E',
    'SELF': 'S267E / L328F',
    'LPLIL-CH2': 'F243L / R292P / Y300L / V305I',
    'QL-CH2': 'T250Q',
    'HEXABODY-E430G': 'E430G',
    'HEXABODY-E345R': 'E345R',
    'LPLIL-CH3': 'P396L',
    'IgG4-R409K': 'R409K',
    'GKdel': 'Δ446–447 GK',
    'QL-CH3': 'M428L',
    'N434A': 'N434A',
    'ZW1-A': 'T350V / L351Y / F405A / Y407V',
    'ZW1-B': 'T350V / T366L / K392L / T394W',
    'EW-RVT-A': 'K360E / K409W',
    'EW-RVT-B': 'Q347R / D399V / F405T',
    YTE: 'M252Y / S254T / T256E', LS: 'M428L / N434S', LALA: 'L234A / L235A', LALAPG: 'L234A / L235A / P329G',
    FALA: 'F234A / L235A', L235E: 'L235E', P329G: 'P329G', N297A: 'N297A', N297Q: 'N297Q', N297G: 'N297G',
    S228P: 'S228P', K447del: 'K447del', RF: 'H435R / Y436F', 'IHH-AAA-CH2': 'I253A / H310A', 'IHH-AAA-CH3': 'H435A',
    C220S: 'C220S', 'H-upper-del': 'Δ216–220 EPKSC',
    'KIH-knob': 'T366W', 'KIH-hole': 'T366S / L368A / Y407V', 'KIH-S354C': 'S354C', 'KIH-Y349C': 'Y349C',
    'cFAE-F405L': 'F405L', 'cFAE-K409R': 'K409R', 'cFAE-R409K': 'R409K', 'cFAE-F405L-R409K': 'F405L / R409K',
    'DDKK-pos-D': 'D356K / D399K', 'DDKK-pos-E': 'E356K / D399K',
    'DDKK-neg-K': 'K392D / K409D', 'DDKK-neg-R': 'K392D / R409D',
    'ARTS3-pos-D': 'D356K', 'ARTS3-pos-E': 'E356K', 'ARTS3-neg': 'K439E',
  };
  const otherSites: Record<string, string> = {
    'DSFV-H44C': 'VH H44C (Kabat)', 'DSFV-L100C': 'VL L100C (Kabat)', 'charge-positive': '', 'charge-negative': '',
  };
  expect(ABML_PRESETS.map(({ id }) => id).sort()).toEqual(Object.keys({ ...euSites, ...otherSites }).sort());
  for (const { id } of ABML_PRESETS) {
    const sites = euSites[id] ? `${euSites[id]} (EU)` : otherSites[id];
    expect(formatFcRuleSites(id), id).toBe(sites);
    expect(describePreset(id), id).toEqual({ name: expect.any(String), sites, summary: expect.stringMatching(/\S/) });
  }
  expect(describePreset('FALA').name).toBe('FALA');
  expect(describePreset('user-preset')).toEqual({ name: 'user-preset', sites: '', summary: '' });
});

test('aggregates symmetric, paired and multi-domain Fc entries by role', () => {
  const entry = (id: string) => FC_MUTATION_GROUPS.flatMap(({ entries }) => entries).find(candidate => candidate.id === id)!;
  expect(describeFcMutationEntry(entry('YTE'))).toBe('YTE\nM252Y / S254T / T256E (EU)\nEnhances FcRn binding to extend serum half-life');
  expect(describeFcMutationEntry(entry('KiH'))).toContain('KIH knob: T366W (EU)\nKIH hole: T366S / L368A / Y407V (EU)');
  expect(describeFcMutationEntry(entry('IHH-AAA'))).toContain('CH2: I253A / H310A (EU)\nCH3: H435A (EU)');
  expect(describeFcMutationEntry(entry('cFAE'))).toContain('F405L / R409K (EU)');
  expect(describePreset('KiH disulfide').sites).toBe('S354C\nY349C');
});

test('describes applied Fc and dsFv annotations only on their addressed domain', () => {
  const base = typed('CH2(1)-CH3*(2)[MOD:OTHER,NOTE:cFAE-R409K]|CH2(3)[NOTE:YTE]', 'IgG1');
  const edited = applyFcPreset(base, 0, 0, 'YTE', true);
  const eu: BackendEuNumbering = {
    scheme: 'EU', reference: 'Fixture', aseq_sha256: '0'.repeat(64), reference_sha256: '0'.repeat(64),
    residues: [], substitutions: [], deletions: [], unnumbered: 0, presets: ['YTE', 'LALAPG', 'LALA', 'P329G', 'LS'],
  };
  expect(describeDomainMutations(edited, 0, 0, new Map([[1, eu]]))).toEqual(
    ['YTE', 'LALAPG'].map(id => ({ id, ...describePreset(id) })));
  expect(describeDomainMutations(edited, 0, 1)).toEqual([{ id: 'cFAE-R409K', declaredOnly: true, ...describePreset('cFAE-R409K') }]);
  expect(describeDomainMutations(edited, 1, 0)).toEqual([]); // A plain NOTE is not an applied mutation.
  expect(describeDomainMutations(edited, 5, 0)).toEqual([]);

  const fv = molecule('VH(1:2)|VL(2:1)');
  const result = applyFrPreset(fv, undefined, findFvUnits(fv)[0]!);
  if (!result.ok) throw Error(result.reason);
  const markOnly = reopenProject(result.molecule, false, source => source.replace(/\[MOD:DISULFIDE,\s*NOTE:DSFV-[^\]]+\]/g, ''));
  expect(serializeAbml(markOnly)).not.toContain('DSFV-');
  expect(describeDomainMutations(markOnly, 0, 0)).toEqual([{ id: 'DSFV-H44C', ...describePreset('DSFV-H44C') }]);
  expect(describeDomainMutations(markOnly, 1, 0)).toEqual([{ id: 'DSFV-L100C', ...describePreset('DSFV-L100C') }]);
});

test('recognizes reciprocal Fc pairs and omits chains containing only split Fc domains', () => {
  expect(findFcUnits(molecule(`${double}|VH(13)-CH3(14)|VL(15)-CL(16)`))).toEqual([
    { chains: [0, 1] }, { chains: [2, 3] }, { chains: [4] },
  ]);
  const m = molecule('CH3(1)|CH3(2)');
  const split = { ...m, chains: [m.chains[0]!, { ...m.chains[1]!, domains: [{ ...m.chains[1]!.domains[0]!, split: 1 }] }] };
  expect(findFcUnits(split)).toEqual([{ chains: [0] }]);
});

// docs/antibody-engineering-qa.md#fc-配对和工程编辑
test.each(['CH4', 'CHS'])('excludes chains with raw %s topology from IgG Fc engineering', marker => {
  const source = molecule(`CH1(1)-CH2(2)-CH3(3:6)-${marker}|CH2(5)-CH3(6:3)`);
  expect(findFcUnits(source)).toEqual([{ chains: [1] }]);
  expect(referenceSubclassChains(source)).toEqual([1]);
  const marked = molecule(`CH2(2)-CH3>(3)-${marker}`);
  expect(listDomainFcMutations(marked, { chain: 0, index: 1 })).toEqual([]);
  expect(planFcMutationAction(source, 'KiH', { chain: 0, index: 2 }).molecule).toBeUndefined();
});

test.each(['KiH', 'Charge pair (DD–KK)', 'Charge pair (ART-S3)', 'cFAE', 'KiH disulfide'])(
  'requires pairing before applying %s to multiple independent Fc chains', id => {
    const source = typed('CH2(1)-CH3(2)|CH2(3)-CH3(4)');
    expect(planFcMutationAction(source, id)).toMatchObject({
      reason: 'Pair the Fc chains before applying this mutation to multiple chains.',
      standaloneChains: [0, 1],
    });
    expect(planFcMutationAction(source, id, { chain: 1, index: 1 }).reason).toMatch(/unique complementary/);
  },
);

test.each([
  ['H(1:4)-CH2(2)-CH3(3)|H(4)-CH2(5)-CH3(6)', 'H(4)', 'H(4:1)'],
  ['CH2(1:3)-CH3(2)|CH2(3)-CH3(4)', 'CH2(3)', 'CH2(3:1)'],
  ['CH2(1)-CH3(2:4)|CH2(3)-CH3(4)', 'CH3(4)', 'CH3(4:2)'],
])('requires reciprocal Fc references in %s', (input, unilateral, reciprocal) => {
  expect(findFcUnits(molecule(input))).toEqual([{ chains: [0] }, { chains: [1] }]);
  expect(findFcUnits(molecule(input.replace(unilateral, reciprocal)))).toEqual([{ chains: [0, 1] }]);
});

test('reports mixed subclass, reviews all conflicts, and keeps legacy charge annotations remove-only', () => {
  const unspecified = molecule(pair);
  expect(fcReferenceSubclass(unspecified, [0, 1])).toBeNull();
  expect(planFcMutationAction(unspecified, 'YTE').reason).toMatch(/reference subclass/);
  expect(planFcMutationAction(unspecified, 'Charge pair (DD–KK)').reason).toMatch(/reference subclass/);
  const legacy = molecule('CH3+(1:2)[NOTE:charge-positive]|CH3_(2:1)[NOTE:charge-negative]', { 1: { presets: { 'charge-positive': true } }, 2: { presets: { 'charge-negative': true } } });
  const legacyMutation = active(legacy, 0, 0, 'Charge pair')!;
  expect(legacyMutation).toMatchObject({ local: 'charge-positive', partner: 'charge-negative', canSwap: false });
  expect(serializeAbml(removeDomainFcMutation(legacy, { chain: 0, index: 0 }, legacyMutation, 'pair'))).toBe('CH3(1:2)|CH3(2:1)');
  const igg4 = toggle(typed(double, 'IgG4', [0, 1, 2, 3]), 'S228P');
  const first = reviewFcSubclassBatch(igg4, [0], 'IgG1');
  expect(fcReferenceSubclass(first.molecule, [0, 1])).toBe('mixed');
  const review = reviewFcSubclassBatch(first.molecule, [0, 1, 2, 3], 'IgG1');
  expect(review.conflicts).toEqual([2, 3, 4].map(chain => `Chain ${chain} · S228P on H (1)`));
  expect(fcReferenceSubclass(review.molecule, [0, 1, 2, 3])).toBe('IgG1');
  expect(serializeAbml(review.molecule)).not.toContain('S228P');
});

test.each([
  ['YTE', 'IgG1', 1], ['LALAPG', 'IgG1', 1], ['N297A', 'IgG1(REM)', 1], ['S228P', 'IgG4', 0], ['K447del', 'IgG1', 2],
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
  expect(planFcMutationAction(mixed, 'LALA', { chain: 0, index: 1 }).molecule?.chains[1]).toEqual(mixed.chains[1]);
  expect(planFcMutationAction(mixed, 'LALA').reason).toMatch(/Chain 2.*incompatible/);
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
  for (const id of ['KiH', 'KiH disulfide', 'Charge pair (DD–KK)', 'Charge pair (ART-S3)', 'RF']) {
    expect(planFcMutationAction(standalone, id)).toMatchObject({ standaloneChains: [0], reason: expect.stringMatching(/unique complementary/) });
  }
});

test('KiH preserves an explicitly reversed disulfide orientation and does not move knob-side RF', () => {
  const address = { chain: 0, index: 2 };
  let applied = toggle(toggle(toggle(typed(pair), 'KiH'), 'KiH disulfide'), 'RF');
  for (const id of ['KiH disulfide', 'RF']) {
    applied = swapDomainFcMutation(applied, address, active(applied, 0, 2, id)!);
  }
  const swapped = swapDomainFcMutation(applied, address, active(applied, 0, 2, 'KiH')!);
  expect(active(swapped, 0, 2, 'KiH')).toMatchObject({ local: 'KIH-hole', partner: 'KIH-knob' });
  expect(active(swapped, 0, 2, 'KiH disulfide')).toMatchObject({ local: 'KIH-S354C', partner: 'KIH-Y349C' });
  expect(active(swapped, 0, 2, 'RF')?.local).toBe('RF');
  expect(summarizeAbml(swapped).disulfideCount).toBe(1);
});

test.each(['KiH', 'KiH disulfide', 'Charge pair (DD–KK)', 'Charge pair (ART-S3)', 'RF'])('swaps, removes one, and removes both roles for %s', id => {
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
    expect(() => swapDomainFcMutation(single, address, active(single, 0, 2, id)!)).toThrow(/complementary chain/);
  } else expect(active(single, 0, 2, id)).toBeUndefined();
  const removed = removeDomainFcMutation(swapped, address, active(swapped, 0, 2, id)!, 'pair');
  expect(serializeAbml(removed)).toBe(serializeAbml(original));
});

test('uses the exact selected domain and its explicit partner when a chain repeats CH3', () => {
  const m = typed('CH3(1:3)-CH3(2:4)|CH3(3:1)-CH3(4:2)');
  expect(planFcMutationAction(m, 'KiH').reason).toMatch(/specific CH3/);
  const selected = planFcMutationAction(m, 'KiH', { chain: 1, index: 1 }).molecule!;
  expect(active(selected, 1, 1, 'KiH')).toMatchObject({ local: 'KIH-knob', partner: 'KIH-hole' });
  expect(active(selected, 0, 0, 'KiH')).toBeUndefined();
});

test('keeps Fc groups, site coloring, and subclass restrictions in sync', () => {
  const groups = FC_MUTATION_GROUPS.filter(group => group.id !== 'crossmab');
  expect(MUTATION_CATEGORIES.map(({ id }) => id)).toEqual(['disulfide', 'fcrn', 'effector', 'kih', 'other']);
  expect(MUTATION_CATEGORIES.map(c => c.color)).toEqual(['#184F95', '#B54A20', '#6250D6', '#A6347A', '#1B7F3A']);
  expect(groups.map(({ id, name }) => [id, name])).toEqual(MUTATION_CATEGORIES.map(({ id, label }) => [id, label]));
  expect(FC_MUTATION_GROUPS.find(group => group.id === 'crossmab')?.entries).toEqual([]);
  expect(fcPresetCategory('S228P', 'S228P')).toBe('other');
  expect(fcPresetCategory('KIH-S354C', 'S354C')).toBe('disulfide');
  expect(fcPresetCategory('KIH-knob', 'T366W')).toBe('kih');
  expect(fcPresetCategory('KIH-knob', 'T366S')).toBeUndefined();
  expect(fcPresetCategory('K447del', 'K447del')).toBe('other');
  for (const group of groups) for (const entry of group.entries) {
    for (const preset of entry.presets) if (preset) expect(fcPresetCategory(preset)).toBe(group.id);
    for (const subclass of HUMAN_SUBCLASSES) {
      const m = typed(`${entry.domain}(1)-${entry.domain === 'CH3' ? 'CH2' : 'CH3'}(2)`, subclass, [0]);
      const terminal = entry.parts || entry.presets[1] || entry.id === 'RF' ? typed(pair, subclass) : entry.domain === 'CH3' ? typed('CH3(1)', subclass, [0]) : m;
      const result = planFcMutationAction(terminal, entry.id);
      const supported = entry.supportedSubclasses?.includes(subclass) ?? true;
      if (entry.recognitionOnly) expect(result.reason).toMatch(/recognized on import/);
      else if (supported) expect(result.molecule, `${entry.id} on ${subclass}`).toBeDefined();
      else expect(result.reason).toContain(`${entry.supportedSubclasses?.join(' / ')} only (current: ${subclass})`);
    }
  }
});

type ImportedDomain = readonly [id: number, kind: 'H' | 'CH2' | 'CH3', subclass: HumanSubclass, changes: Readonly<Record<number, string>>, presets?: readonly string[]];

async function importedFixture(text: string, specs: readonly ImportedDomain[]) {
  const references = specs.map(([id, kind, subclass, changes, presets]) => {
    const frozen = HEAVY_REFERENCES[subclass][kind];
    const residues = Array.from(frozen.sequence, (reference, i) => {
      const eu = referenceEuPosition(subclass, kind, i)!;
      return { eu, reference, observed: changes[eu] ?? reference, domain_position: i + 1 };
    });
    return { id, kind, frozen, residues, presets, sequence: residues.map(site => site.observed).join('') };
  });
  const parsed = molecule(`${text}\n${references.map(({ id, sequence }) => `ASEQ(${id})=${sequence};`).join('')}`);
  const original = { ...parsed, chains: parsed.chains.map(chain => ({ ...chain, domains: chain.domains.map(domain => {
    const presets: Record<string, boolean> = {};
    const flags = new Set();
    for (const group of domain.commentGroups) for (const preset of ABML_PRESETS) {
      if (!group.some(comment => comment.key === 'NOTE' && comment.value === preset.id) || !hasAbmlPreset(domain, preset)) continue;
      presets[preset.id] = !flags.has(preset.flag);
      flags.add(preset.flag);
    }
    return Object.keys(presets).length ? { ...domain, metadata: { ...domain.metadata, presets } } : domain;
  }) })) };
  const records = await Promise.all(references.map(async ({ id, kind, frozen, residues, sequence, presets }) => ({ domain_id: id, domain_type: kind, eu: {
    scheme: 'EU' as const, reference: frozen.accession.replace(/-1$/, ''), aseq_sha256: await aseqSha256(sequence),
    ...(presets ? { presets } : {}),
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

test('managed AbML presets replace every direct rival but keep nonconflicting notes', () => {
  const preset = (id: string) => ABML_PRESETS.find(item => item.id === id)!;
  const ch2 = molecule('CH2').chains[0]!.domains[0]!;
  const split = setAbmlPreset(setAbmlPreset(ch2, preset('LALA'), true), preset('P329G'), true);
  expect(hasAbmlPreset(split, preset('LALA'))).toBe(true);
  expect(hasAbmlPreset(split, preset('P329G'))).toBe(true);
  const combined = setAbmlPreset(split, preset('LALAPG'), true);
  expect(hasAbmlPreset(combined, preset('LALA'))).toBe(false);
  expect(hasAbmlPreset(combined, preset('P329G'))).toBe(false);
  expect(combined.modifiers).toEqual(['*']);
  const ch3 = molecule('CH3').chains[0]!.domains[0]!;
  const rf = setAbmlPreset(setAbmlPreset(ch3, preset('IHH-AAA-CH3'), true), preset('RF'), true);
  expect(hasAbmlPreset(rf, preset('IHH-AAA-CH3'))).toBe(false);
  expect(hasAbmlPreset(rf, preset('RF'))).toBe(true);
});

test('toggles both PE sites together and preserves the standalone L235E action', () => {
  const original = typed(pair, 'IgG4');
  const applied = toggle(original, 'IgG4-PE', 'none');
  for (const chain of [0, 1]) {
    expect(active(applied, chain, 0, 'S228P')?.local).toBe('S228P');
    expect(active(applied, chain, 1, 'L235E')?.local).toBe('L235E');
  }
  expect(serializeAbml(toggle(applied, 'IgG4-PE', 'all'))).toBe(serializeAbml(original));
});

test('L235E coexists with S228P and P329G, but replaces FALA', () => {
  const original = toggle(toggle(typed(pair, 'IgG4'), 'S228P'), 'P329G');
  const fala = toggle(original, 'FALA');
  const pe = toggle(fala, 'L235E');
  expect(active(pe, 0, 0, 'S228P')?.local).toBe('S228P');
  expect(active(pe, 0, 1, 'P329G')?.local).toBe('P329G');
  expect(active(pe, 0, 1, 'L235E')?.local).toBe('L235E');
  expect(active(pe, 0, 1, 'FALA')).toBeUndefined();
  expect(serializeAbml(toggle(pe, 'L235E'))).toBe(serializeAbml(original));
  expect(planFcMutationAction(typed(pair), 'L235E').reason).toMatch(/IgG4 only/);
});

test.each(['IgG1', 'IgG1(REM)'] as const)('applies, completes, swaps and reverts cFAE on %s', async subclass => {
  const secondary = 'cFAE-K409R';
  const reference = HEAVY_REFERENCES[subclass].CH3.sequence;
  const original = typed(pair, subclass);
  const applied = toggle(original, 'cFAE', 'none');
  const address = { chain: 0, index: 2 };
  expect(active(applied, 0, 2, 'cFAE')).toMatchObject({ local: 'cFAE-F405L', partner: secondary, canSwap: true });
  const notes = pair.replace('CH3(3:6)', 'CH3*(3:6)[MOD:OTHER,NOTE:cFAE-F405L]')
    .replace('CH3(6:3)', `CH3*(6:3)[MOD:OTHER,NOTE:${secondary}]`);
  const { original: imported, maps, records } = await importedFixture(notes, [[3, 'CH3', subclass, { 405: 'L' }], [6, 'CH3', subclass, { 409: 'R' }]]);
  expect(assembleChains(applied).map(chain => chain.segments[2]?.sequence)).toEqual(imported.sequences.map(seq => seq.value));
  const mutation = listDomainFcMutations(imported, address, maps).find(item => item.entry.id === 'cFAE')!;
  expect(mutation).toMatchObject({ local: 'cFAE-F405L', partner: secondary, localState: 'imported', partnerState: 'imported' });
  const swapped = swapDomainFcMutation(imported, address, mutation, maps);
  expect(swapped.sequences.map(seq => seq.value)).toEqual(imported.sequences.toReversed().map(seq => seq.value));
  const carried = await carryMaps(imported, swapped, records);
  expect(carried.maps.get(3)?.presets).toEqual([secondary]);
  expect(carried.maps.get(6)?.presets).toEqual(['cFAE-F405L']);
  const revert = planFcMutationAction(imported, 'cFAE', undefined, maps);
  expect(revert).toMatchObject({ state: 'all', imported: true });
  expect(revert.molecule?.sequences.map(seq => seq.value)).toEqual([reference, reference]);
  expect(serializeAbml(revert.molecule!)).not.toContain('cFAE');
  const reopened = reopenProject(applied);
  const partial = removeDomainFcMutation(reopened, address, active(reopened, 0, 2, 'cFAE')!, 'single');
  expect(active(partial, 0, 2, 'cFAE')).toMatchObject({ local: undefined, partner: secondary });
  expect(serializeAbml(toggle(partial, 'cFAE', 'partial'))).toBe(serializeAbml(applied));
  expect(serializeAbml(toggle(reopened, 'cFAE', 'all'))).toBe(serializeAbml(original));
});

test('blocks mixed-subclass cFAE and still detects duplicate IgG1 roles', () => {
  const original = typed(pair);
  const mixed = reviewFcSubclassBatch(original, [1], 'IgG4').molecule;
  const address = { chain: 0, index: 2 };
  expect(planFcMutationAction(mixed, 'cFAE', address)).toMatchObject({ state: 'none', reason: expect.stringMatching(/IgG4 CH3 on both chains/) });
  const duplicate = applyFcPreset(applyFcPreset(original, 0, 2, 'cFAE-K409R', true), 1, 2, 'cFAE-K409R', true);
  expect(planFcMutationAction(duplicate, 'cFAE', address).reason).toMatch(/same role on both chains/);
  expect(active(duplicate, 0, 2, 'cFAE')?.canSwap).toBe(false);
});

test('applies and swaps IgG4 cFAE on only one side of a template Fc', () => {
  const id = 'cFAE-F405L-R409K';
  const original = typed(pair, 'IgG4');
  const address = { chain: 1, index: 2 };
  const plan = planFcMutationAction(original, 'cFAE', address);
  expect(plan).toMatchObject({ state: 'none', warnings: expect.arrayContaining([expect.stringMatching(/Chain 1.*F405\/R409/)]) });
  expect(plan.molecule!.chains[0]).toBe(original.chains[0]);
  const reopened = reopenProject(plan.molecule!);
  const mutation = active(reopened, 1, 2, 'cFAE')!;
  expect(mutation).toMatchObject({ local: id, partner: undefined, canSwap: true });
  const swap = planDomainFcMutationSwap(reopened, address, mutation);
  expect(swap.warnings).toEqual([expect.stringMatching(/Chain 2.*F405\/R409/)]);
  expect(active(swap.molecule, 0, 2, 'cFAE')).toMatchObject({ local: id, partner: undefined });
  expect(serializeAbml(swap.molecule).split('|')[1]).toBe(serializeAbml(original).split('|')[1]);
  expect(serializeAbml(toggle(swap.molecule, 'cFAE', 'all'))).toBe(serializeAbml(original));
});

test('requires verified IgG4 WT sites on a supplied partner and swaps an imported double mutant', async () => {
  const id = 'cFAE-F405L-R409K';
  const notes = pair.replace('CH3(3:6)', `CH3*(3:6)[MOD:OTHER,NOTE:${id}]`);
  const { original, maps } = await importedFixture(notes, [[3, 'CH3', 'IgG4', { 405: 'L', 409: 'K' }], [6, 'CH3', 'IgG4', {}]]);
  const address = { chain: 0, index: 2 };
  const mutation = listDomainFcMutations(original, address, maps).find(item => item.entry.id === 'cFAE')!;
  expect(mutation).toMatchObject({ local: id, localState: 'imported', partner: undefined });
  expect(mutation.swapReason).toBeUndefined();
  const swapped = swapDomainFcMutation(original, address, mutation, maps);
  expect(swapped.sequences.map(seq => seq.value)).toEqual(original.sequences.toReversed().map(seq => seq.value));
  const wt = maps.get(6)!;
  const incomplete = new Map(maps).set(6, { ...wt, unnumbered: 1, residues: wt.residues.filter(site => site.eu !== 409) });
  expect(listDomainFcMutations(original, address, incomplete).find(item => item.entry.id === 'cFAE')?.swapReason)
    .toMatch(/verified IgG4 CH3 F405\/R409/);
  const { original: wrong, maps: wrongMaps } = await importedFixture(pair, [[3, 'CH3', 'IgG4', {}], [6, 'CH3', 'IgG4', { 409: 'D' }]]);
  expect(planFcMutationAction(wrong, 'cFAE', address, wrongMaps).reason).toMatch(/Chain 2.*F405\/R409/);
});

test('removes a standard R409K preset note while preserving a manual note', () => {
  const original = molecule('CH3*(1)[MOD:OTHER,NOTE:cFAE-R409K][NOTE:Review cFAE-R409K later]');
  const address = { chain: 0, index: 0 };
  const mutation = active(original, 0, 0, 'cFAE')!;
  expect(mutation).toMatchObject({ local: 'cFAE-R409K', localState: 'annotation', canSwap: false });
  expect(serializeAbml(removeDomainFcMutation(original, address, mutation, 'single')))
    .toBe('CH3*(1)[MOD:OTHER][NOTE:Review cFAE-R409K later]');
});

test('requires evidence to undo imported IgG4 cFAE edits', async () => {
  const notes = pair.replace('CH3(3:6)', `CH3*(3:6)[MOD:OTHER,NOTE:cFAE-F405L]`)
    .replace('CH3(6:3)', `CH3*(6:3)[MOD:OTHER,NOTE:cFAE-R409K]`);
  const { original, maps } = await importedFixture(notes, [[3, 'CH3', 'IgG4', { 405: 'L' }], [6, 'CH3', 'IgG4', { 409: 'K' }]]);
  const reopened = reopenProject(original);
  const address = { chain: 0, index: 2 };
  const archived = listDomainFcMutations(reopened, address).find(item => item.entry.id === 'cFAE')!;
  expect(archived).toMatchObject({ swapReason: expect.stringMatching(/retired/) });
  expect(() => removeDomainFcMutation(reopened, address, archived, 'pair')).toThrow(/Verified backend EU/);
  const revert = planFcMutationAction(reopened, 'cFAE', address, maps);
  expect(revert).toMatchObject({ state: 'all', imported: true });
  expect(revert.molecule?.sequences.map(seq => seq.value)).toEqual(Array(2).fill(HEAVY_REFERENCES.IgG4.CH3.sequence));
  expect(serializeAbml(revert.molecule!)).not.toContain('cFAE');
});

test('reverts imported S228P, clears preset metadata, and rejects stale maps and DSEQ', async () => {
  const { original, maps, records } = await importedFixture('H*(1)[MOD:STABILIZATION,NOTE:S228P]-CH2(2)', [[1, 'H', 'IgG4', { 228: 'P' }]]);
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
  const withDseq = reopenProject(original, false, source => `${source}DSEQ(1)=ACGT;`);
  expect(planFcMutationAction(withDseq, 'S228P', undefined, maps)).toMatchObject({ imported: true, reason: expect.stringMatching(/DSEQ/) });
  expect(listDomainFcMutations(withDseq, address, maps)[0]?.removeReason).toMatch(/DSEQ/);
});

test('offers completion only for a partially imported Fc pair', async () => {
  const { original, maps } = await importedFixture(pair, [
    [2, 'CH2', 'IgG1(REM)', { 234: 'A', 235: 'A' }], [5, 'CH2', 'IgG1(REM)', {}],
  ]);
  const plan = planFcMutationAction(original, 'LALA', undefined, maps);
  expect(plan).toMatchObject({ state: 'partial', imported: false });
  expect(plan.molecule?.sequences.map(seq => seq.value.slice(2, 4))).toEqual(['AA', 'AA']);
  expect(plan).not.toHaveProperty('revertMolecule');
  const address = { chain: 0, index: 1 };
  const list = listDomainFcMutations(original, address, maps);
  expect(removeDomainFcMutation(original, address, list[0]!, 'pair', maps).sequences.map(seq => seq.value.slice(2, 4))).toEqual(['LL', 'LL']);
});

test('preserves imported subsets during LALAPG completion and requires review when switching to P329G alone', async () => {
  const existing = 'CH2*(1)[MOD:NOFCGR,NOTE:LALA]';
  const imported = await importedFixture(existing, [[1, 'CH2', 'IgG1', { 234: 'A', 235: 'A', 297: 'Q' }]]);
  const completed = planFcMutationAction(imported.original, 'LALAPG', undefined, imported.maps).molecule!;
  const verified = await importedFixture(serializeAbml(completed).split('\n')[0]!, [[1, 'CH2', 'IgG1', { 234: 'A', 235: 'A', 297: 'Q', 329: 'G' }]]);
  expect(verified.original.sequences[0]?.value).toBe(completed.sequences[0]?.value);
  const restored = planFcMutationAction(reopenProject(completed), 'LALAPG', undefined, verified.maps).molecule!;
  expect(restored.sequences[0]?.value).toBe(imported.original.sequences[0]?.value);

  const allImported = await importedFixture('CH2*(1)[MOD:NOFCGR,NOTE:LALAPG]',
    [[1, 'CH2', 'IgG1', { 234: 'A', 235: 'A', 297: 'Q', 329: 'G' }]]);
  const address = { chain: 0, index: 0 };
  expect(listDomainFcMutations(allImported.original, address, allImported.maps).map(item => item.entry.id)).toEqual(['LALAPG', 'N297Q']);
  const fes = planFcMutationAction(allImported.original, 'FES', address, allImported.maps);
  expect(fes.overrideNote).toContain('LALAPG');
  expect(fes.overrideNote).toContain('234/235');
  expect(fes.warnings).toContainEqual(expect.stringMatching(/FES conflicts with LALAPG · EU 234\/235/));
  expect(fes.molecule?.sequences[0]?.value[97]).toBe('G');
  for (const fixture of [allImported, verified]) {
    const result = planFcMutationAction(fixture.original, 'P329G', address, fixture.maps);
    expect(result).toMatchObject({ state: 'none', warnings: [expect.stringMatching(/LALAPG.*removes L234A\/L235A/)] });
    const sequence = result.molecule!.sequences[0]!.value;
    expect([sequence.slice(2, 4), sequence[65], sequence[97]]).toEqual(['LL', 'Q', 'G']);
    expect(serializeAbml(result.molecule!)).not.toMatch(/LALAPG|NOTE:LALA;/);
  }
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
    if (id === 'KiH') {
      expect(result.sequences.map(seq => seq.value)).toEqual(disulfides.original.sequences.toReversed().map(seq => seq.value));
    } else {
      expect(result.sequences.map(seq => [24, 26, 65].map(i => seq.value[i])))
        .toEqual(disulfides.original.sequences.map(seq => [24, 26, 65].map(i => seq.value[i])));
    }
  }
});

async function carryMaps(before: AbmlMolecule, after: AbmlMolecule, records: Awaited<ReturnType<typeof importedFixture>>['records']) {
  const carried = carryForwardDomainAnnotations(before, after, records);
  const bindings = await bindDomainAnnotations(after, carried);
  for (const binding of bindings.values()) expect(binding.status).toBe('valid');
  return { carried, maps: new Map([...bindings].map(([id, binding]) => [id, binding.eu!])) };
}

// Each chain resolves to the role variant its own reference background supports: EU356 is D in
// the IgG1 G1m1 allotype and E in nG1m1 / IgG4, while EU409 is K in IgG1 and R in IgG4.
const chargeDesigns = [
  { name: 'Charge pair (DD–KK)', family: 'DDKK',
    roles: (sc: HumanSubclass): readonly [string, string] => [`DDKK-pos-${sc === 'IgG1' ? 'D' : 'E'}`, `DDKK-neg-${sc === 'IgG4' ? 'R' : 'K'}`],
    positive: { 356: 'K', 399: 'K' }, negative: { 392: 'D', 409: 'D' } },
  { name: 'Charge pair (ART-S3)', family: 'ARTS3',
    roles: (sc: HumanSubclass): readonly [string, string] => [`ARTS3-pos-${sc === 'IgG1' ? 'D' : 'E'}`, 'ARTS3-neg'],
    positive: { 356: 'K' }, negative: { 439: 'E' } },
] as const;

test('does not treat symmetric K439E as an imported ART-S3 design', async () => {
  const { original, maps } = await importedFixture(pair, [
    [3, 'CH3', 'IgG1', { 439: 'E' }], [6, 'CH3', 'IgG1', { 439: 'E' }],
  ]);
  expect(listDomainFcMutations(original, { chain: 0, index: 2 }, maps)
    .some(({ entry }) => entry.id === 'Charge pair (ART-S3)')).toBe(false);
});

for (const { name, family, roles: rolesFor, positive, negative } of chargeDesigns) {
  test.each(HUMAN_SUBCLASSES)(`${name} edits, imports, swaps and reverts on %s`, async subclass => {
    const roles = rolesFor(subclass);
    const original = typed(pair, subclass);
    const applied = toggle(original, name, 'none');
    const charges = renderAbmlSvg(applied).match(/<g data-glyph="charge">.*?<\/g>/g);
    expect(charges?.some(mark => mark.includes('h10m-5,-5v10'))).toBe(true);
    expect(charges?.some(mark => mark.includes('h10"'))).toBe(true);
    const positiveReference = subclass === 'IgG1' ? 'D' : 'E';
    const negativeReference = subclass === 'IgG4' ? 'R' : 'K';
    const signature = (m: AbmlMolecule) => assembleChains(m).slice(0, 2).map(chain => chain.segments[2]?.changes.map(change =>
      [referenceEuPosition(subclass, 'CH3', change.index), change.from, change.to, change.presetId]));
    expect(signature(applied)).toEqual(name.includes('DD') ? [
      [[356, positiveReference, 'K', roles[0]], [399, 'D', 'K', roles[0]]],
      [[392, 'K', 'D', roles[1]], [409, negativeReference, 'D', roles[1]]],
    ] : [[[356, positiveReference, 'K', roles[0]]], [[439, 'K', 'E', roles[1]]]]);
    const notes = pair.replace('CH3(3:6)', `CH3+(3:6)[NOTE:${roles[0]}]`)
      .replace('CH3(6:3)', `CH3_(6:3)[NOTE:${roles[1]}]`);
    const fixture = await importedFixture(notes, [[3, 'CH3', subclass, positive, [roles[0]]], [6, 'CH3', subclass, negative, [roles[1]]]]);
    const { original: imported, maps, records } = fixture;
    expect(planFcMutationAction(imported, name, undefined, maps)).toMatchObject({ state: 'all', imported: true });
    if (family === 'DDKK') {
      expect(planFcMutationAction(imported, 'Charge pair (ART-S3)', undefined, maps).state).toBe('none');
    }
    const address = { chain: 0, index: 2 };
    const mutation = listDomainFcMutations(imported, address, maps).find(item => item.entry.id === name)!;
    const swapped = swapDomainFcMutation(imported, address, mutation, maps);
    expect(swapped.sequences.map(seq => seq.value)).toEqual(imported.sequences.toReversed().map(seq => seq.value));
    const after = await carryMaps(imported, swapped, records);
    expect(after.maps.get(3)?.presets).toEqual([roles[1]]);
    expect(after.maps.get(6)?.presets).toEqual([roles[0]]);
    const reverted = planFcMutationAction(imported, name, undefined, maps).molecule!;
    expect(reverted.sequences.map(seq => seq.value)).toEqual(Array(2).fill(HEAVY_REFERENCES[subclass].CH3.sequence));
    expect(renderAbmlSvg(reverted)).not.toContain('data-glyph="charge"');
    const alternate = chargeDesigns.find(design => design.name !== name)!;
    const switched = planFcMutationAction(imported, alternate.name, undefined, maps).molecule!;
    const alternateFixture = await importedFixture(pair, [[3, 'CH3', subclass, alternate.positive], [6, 'CH3', subclass, alternate.negative]]);
    expect(switched.sequences).toMatchObject(alternateFixture.original.sequences.map(({ value }) => ({ value })));
  });
}

test('IHH-AAA acts atomically across CH2 and CH3 and permits chain or domain removal', () => {
  const original = typed(pair);
  const selected = { chain: 0, index: 2 };
  const applied = toggle(original, 'IHH-AAA', 'none');
  const item = active(applied, 0, 2, 'IHH-AAA')!;
  expect(item).toMatchObject({ local: 'IHH-AAA-CH3', partner: 'IHH-AAA-CH3', canRemoveChain: true });
  expect(active(applied, 0, 1, 'IHH-AAA')).toMatchObject({ local: 'IHH-AAA-CH2', partner: 'IHH-AAA-CH2' });
  const chainOnly = removeDomainFcMutation(applied, selected, item, 'chain');
  expect(active(chainOnly, 0, 1, 'IHH-AAA')?.local).toBeUndefined();
  expect(active(chainOnly, 0, 2, 'IHH-AAA')?.local).toBeUndefined();
  const oneDomain = removeDomainFcMutation(applied, selected, item, 'single');
  expect(active(oneDomain, 0, 1, 'IHH-AAA')?.local).toBe('IHH-AAA-CH2');
  expect(active(oneDomain, 0, 2, 'IHH-AAA')?.local).toBeUndefined();
  expect(toggle(oneDomain, 'IHH-AAA', 'partial')).toEqual(applied);
  expect(serializeAbml(removeDomainFcMutation(applied, selected, item, 'pair'))).toBe(serializeAbml(original));
  const incomplete = typed('CH2(1)-CH3(2:3)|CH3(3:2)');
  expect(planFcMutationAction(incomplete, 'IHH-AAA')).toMatchObject({ reason: 'Chain 2 has no eligible CH2 target.' });
  expect(planFcMutationAction(incomplete, 'IHH-AAA').molecule).toBeUndefined();
});

test.each([
  ['IHH-AAA', 'CH2(1)-CH3(2)', 'IgG1', ['CH2(1)-X[LENGTH:20]-CH3(2)', 'CH2(1)-L[LENGTH:20]-CH3(2)', 'CH3(2)-CH2(1)', 'CH2(1)|CH3(2)']],
  ['IgG4-PE', 'H(1)-CH2(2)', 'IgG4', ['H(1)-X[LENGTH:20]-CH2(2)', 'H(1)-L[LENGTH:20]-CH2(2)', 'CH2(2)-H(1)', 'H(1)|CH2(2)']],
] as const)('requires adjacent same-chain domains for %s', (presetId, source, subclass, invalid) => {
  const original = typed(source, subclass, [0]);
  const applied = toggle(original, presetId);
  expect(planFcMutationAction(applied, presetId).state).toBe('all');
  for (const topology of invalid) {
    const candidate = typed(topology, subclass, topology.includes('|') ? [0, 1] : [0]);
    const plan = planFcMutationAction(candidate, presetId);
    expect(plan.state).toBe('none');
    expect(plan.molecule).toBeUndefined();
  }
  const changed = reopenProject(applied, false, source => source.replace(/-(CH[23])/u, '-X[LENGTH:20]-$1'));
  expect(planFcMutationAction(changed, presetId)).toMatchObject({ state: 'none', reason: expect.any(String) });
  expect(active(changed, 0, 0, presetId)).toBeUndefined();
});

test('reverts imported IHH-AAA on all domains and blocks an RF overwrite', async () => {
  const specs = [2, 3, 5, 6].map((id): ImportedDomain => id === 2 || id === 5
    ? [id, 'CH2', 'IgG1', { 253: 'A', 310: 'A' }, ['IHH-AAA-CH2']] : [id, 'CH3', 'IgG1', { 435: 'A' }, ['IHH-AAA-CH3']]);
  const notes = pair.replace(/(CH[23])(\([^)]+\))/g, (_, kind, address) => `${kind}*${address}[MOD:REDUCEFCRN,NOTE:IHH-AAA-${kind}]`);
  const { original, maps } = await importedFixture(notes, specs);
  const plan = planFcMutationAction(original, 'IHH-AAA', undefined, maps);
  expect(plan).toMatchObject({ state: 'all', imported: true });
  expect(plan.molecule?.sequences.map(seq => seq.value)).toEqual(specs.map(([, kind]) => HEAVY_REFERENCES.IgG1[kind].sequence));
  expect(serializeAbml(plan.molecule!)).not.toContain('IHH-AAA');
  const local = { chain: 0, index: 1 };
  const active = listDomainFcMutations(original, local, maps).find(item => item.entry.id === 'IHH-AAA')!;
  const partial = removeDomainFcMutation(original, local, active, 'single', maps);
  const current = new Map(maps);
  current.delete(2);
  const remaining = listDomainFcMutations(partial, { chain: 0, index: 2 }, current).find(item => item.entry.id === 'IHH-AAA');
  expect(remaining).toMatchObject({ localState: 'imported', canRemoveChain: false, mixedParts: false, hasPartner: false });
  const stale = new Map(maps);
  stale.delete(3);
  expect(() => removeDomainFcMutation(original, local, active, 'chain', stale)).toThrow(/Verified backend EU numbering/);
  const selection = { chain: 0, index: 2 };
  const rf = planFcMutationAction(original, 'RF', selection, maps);
  expect(rf.molecule).toBeUndefined();
  expect(rf.reason).toMatch(/EU 435.*IHH-AAA.*RF/);
});

test('switches LALAPG to LALA for imported and managed sequences and reports the restored P329', async () => {
  const { original, maps } = await importedFixture('CH2*(1)[MOD:NOFCGR,NOTE:LALAPG]', [
    [1, 'CH2', 'IgG1', { 234: 'A', 235: 'A', 329: 'G' }, ['LALAPG']],
  ]);
  for (const [input, evidence] of [[original, maps], [toggle(molecule('CH2(1)', { 1: { subclass: 'IgG1' } }), 'LALAPG'), undefined]] as const) {
    const result = planFcMutationAction(input, 'LALA', { chain: 0, index: 0 }, evidence);
    expect(result.warnings?.[0]).toContain('removes P329G');
    expect(serializeAbml(result.molecule!)).not.toContain('NOTE:LALAPG');
    expect(serializeAbml(result.molecule!)).toContain('NOTE:LALA');
  }
});

test('reverting imported N297Q restores the glycan glyph', async () => {
  const { original, maps } = await importedFixture('CH2!(1)[NOTE:N297Q]', [[1, 'CH2', 'IgG1', { 297: 'Q' }]]);
  expect(renderAbmlSvg(original)).not.toContain('data-glyph="glycan"');
  const plan = planFcMutationAction(original, 'N297Q', undefined, maps);
  expect(plan).toMatchObject({ state: 'all', imported: true });
  expect(renderAbmlSvg(plan.molecule!)).toContain('data-glyph="glycan"');
});

test('KiH disulfide apply declares one bond even if the Fc pair is linked only at the hinge', () => {
  const original = typed('H(1:2)-CH3|H(2:1)-CH3');
  const applied = toggle(original, 'KiH disulfide');
  expect(summarizeAbml(applied).disulfideCount).toBe(1);
  expect(renderAbmlSvg(applied)).toContain('data-disulfide="declared"');
  expect(renderAbmlSvg(applied)).not.toContain('S–S?');
});

test('removes the owned KiH bond after sequential renumbering', () => {
  const applied = toggle(typed('CH3(8:4)|CH3(4:8)'), 'KiH disulfide');
  const reopened = reopenProject(applied, true);
  expect(summarizeAbml(reopened).disulfideCount).toBe(1);
  expect(summarizeAbml(toggle(reopened, 'KiH disulfide')).disulfideCount).toBe(0);
});

test.each([1, 2])('managed KiH disulfide preserves %s existing CH3 bond(s) after project round-trip and removal', count => {
  const original = typed(`CH3(1:2){${count}}|CH3(2:1){${count}}`);
  const applied = reopenProject(toggle(original, 'KiH disulfide'));
  expect(summarizeAbml(applied).disulfideCount).toBe(count);
  const address = { chain: 0, index: 0 };
  const mutation = active(applied, 0, 0, 'KiH disulfide')!;
  expect(mutation.removeWarning).toMatch(/unpaired cysteine/);
  for (const mode of ['single', 'pair'] as const) {
    const removed = removeDomainFcMutation(applied, address, mutation, mode);
    expect(summarizeAbml(removed).disulfideCount).toBe(count);
  }
});

test('preserves a residue-resolved imported CH3 bond assigned to other cysteines', async () => {
  const { original, maps } = await importedFixture('CH3(1:2){1}|CH3(2:1){1}', [
    [1, 'CH3', 'IgG1', { 354: 'C' }], [2, 'CH3', 'IgG1', { 349: 'C' }],
  ]);
  const endpoint = (id: number) => {
    const sequence = original.sequences[id - 1]!.value;
    const position = sequence.lastIndexOf('C') + 1;
    return { domainId: id, position, sequence, chain: String(id), chainPosition: position };
  };
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [
    { left: endpoint(1), right: endpoint(2), evidence: 'annotated', source: 'provided' },
  ] };
  const removed = planFcMutationAction(original, 'KiH disulfide', undefined, maps, annotations).molecule!;
  expect(removed.sequences.map(seq => seq.value)).toEqual(Array(2).fill(HEAVY_REFERENCES.IgG1.CH3.sequence));
  expect(summarizeAbml(removed).disulfideCount).toBe(1);
});

test('warns about FcRn combinations and blocks an incompatible EU 435 edit', () => {
  const original = typed(pair);
  const yte = toggle(original, 'YTE');
  const ls = toggle(original, 'LS');
  const ihh = toggle(original, 'IHH-AAA');
  expect(planFcMutationAction(yte, 'LS').warnings).toHaveLength(2);
  expect(planFcMutationAction(ls, 'YTE').warnings?.[0]).toMatch(/YTE and LS/);
  for (const [m, id] of [[yte, 'IHH-AAA'], [ls, 'IHH-AAA'], [ihh, 'YTE'], [ihh, 'LS']] as const) {
    expect(planFcMutationAction(m, id).warnings).toEqual([1, 2].map(chain => expect.stringMatching(new RegExp(`Chain ${chain}:.*opposing effects`))));
  }
  const rf = planFcMutationAction(ihh, 'RF');
  expect(rf.molecule).toBeUndefined();
  expect(rf.reason).toMatch(/EU 435/);
  expect(planFcMutationAction(toggle(original, 'RF'), 'IHH-AAA').reason).toMatch(/EU 435/);
  expect(planFcMutationAction(ls, 'RF').warnings).toContainEqual(expect.stringMatching(/N434S.*RF/));
  const s228p = toggle(typed(pair, 'IgG4'), 'S228P');
  expect(active(s228p, 0, 0, 'S228P')?.removeWarning).toMatch(/Fab-arm exchange/);
});

test.each([1, 2])('KiH imported single- or both-side Revert decrements %s declared bond(s), while Swap keeps the count', async count => {
  const { original, maps } = await importedFixture(`CH3(1:2){${count}}|CH3(2:1){${count}}`, [
    [1, 'CH3', 'IgG1', { 354: 'C' }], [2, 'CH3', 'IgG1', { 349: 'C' }],
  ]);
  const left = { domainId: 1, position: 13, sequence: original.sequences[0]!.value };
  const right = { domainId: 2, position: 8, sequence: original.sequences[1]!.value };
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{ left, right, source: 'inferred' }] };
  expect(validatedStructureAnnotations(original, annotations)).toBe(annotations);
  const address = { chain: 0, index: 0 };
  const mutation = listDomainFcMutations(original, address, maps).find(({ entry }) => entry.id === 'KiH disulfide')!;
  const removed = [planFcMutationAction(original, 'KiH disulfide', undefined, maps).molecule!,
    ...(['single', 'pair'] as const).map(mode => removeDomainFcMutation(original, address, mutation, mode, maps))];
  for (const result of removed) {
    expect(summarizeAbml(result).disulfideCount).toBe(count - 1);
    expect(validatedStructureAnnotations(result, annotations)).toBeUndefined();
    expect(result.chains[0]?.domains[0]?.partners).toEqual([2]);
  }
  expect(summarizeAbml(swapDomainFcMutation(original, address, mutation, maps)).disulfideCount).toBe(count);
});

test('blocks an upper-hinge edit that removes a declared Fab disulfide', () => {
  const igg = typed('VH.a(1:6)-CH1(2:7)-H(3:7,10){1,2}-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2,3){0,1}'
    + '|VH.a(8:13)-CH1(9:14)-H(10:14,3){1,2}-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9,10){0,1}', 'IgG1', [0, 2]);
  const selection = { chain: 0, index: 2 };
  for (const id of ['C220S', 'H-upper-del']) {
    const plan = planFcMutationAction(igg, id, selection);
    expect(plan.reason).toContain('UNPAIRED-CL-C214');
    expect(plan.molecule).toBeUndefined();
    expect(planFcMutationAction(igg, id).reason).toContain('UNPAIRED-CL-C214');
    const singleSide = typed('VH(1)-CH1(2)-H(3)-CH2(4)-CH3(5)|VL(6)-CL(7:3){1}', 'IgG1', [0]);
    expect(planFcMutationAction(singleSide, id, selection).reason).toContain('UNPAIRED-CL-C214');
  }
  // A homodimeric Fc has no light-chain partner at EU 220, which is why the edit exists.
  const fc = typed('H(1:4){2}-CH2(2)-CH3(3:6)|H(4:1){2}-CH2(5)-CH3(6:3)');
  for (const id of ['C220S', 'H-upper-del']) {
    const plan = planFcMutationAction(fc, id);
    expect(plan.molecule).toBeDefined();
    expect(plan.warnings).toBeUndefined();
    expect(active(plan.molecule!, 0, 0, id)?.local).toBe(id);
    expect(active(plan.molecule!, 1, 0, id)?.local).toBe(id);
  }
});

test('Fc enhancements use the complete signature and can be edited and removed', () => {
  const original = typed(pair);
  const edited = toggle(original, 'DLE');
  expect(serializeAbml(edited)).toContain('[MOD:ENHANCEFCGR,NOTE:DLE]');
  expect(describeDomainMutations(edited, 0, 1).map(({ id }) => id)).toEqual(['DLE']);
  expect(toggle(edited, 'DLE')).toEqual(original);
});

test('GKdel is one reversible edit to the last two CH3 residues', () => {
  const original = typed(pair, 'IgG4');
  const edited = toggle(original, 'GKdel');
  const ch3 = assembleChains(edited)[0]?.segments[2];
  expect(ch3?.sequence).toBe(HEAVY_REFERENCES.IgG4.CH3.sequence.slice(0, -2));
  expect(describeDomainMutations(edited, 0, 2).map(({ id }) => id)).toEqual(['GKdel']);
  expect(toggle(edited, 'GKdel')).toEqual(original);
});

test('recognizes the full IgG4-PAA, SPLE-PG and PAA-PG combinations and reports missing S228P', () => {
  const original = typed(pair, 'IgG4');
  expect(fcHingeGuardrails(original).map(item => item.chain)).toEqual([0, 1]);
  const incomplete = toggle(original, 'FALA');
  expect(fcHingeGuardrails(incomplete)).toEqual([0, 1].map(chain => expect.objectContaining({
    chain, hinge: expect.objectContaining({ index: 0 }),
  })));
  expect(fcHingeGuardrails(toggle(original, 'cFAE')).map(({ chain }) => chain)).toEqual([0, 1]);
  for (const name of ['IgG4-PAA', 'SPLE-PG', 'PAA-PG']) {
    const edited = toggle(original, name);
    expect(fcHingeGuardrails(edited)).toEqual([]);
    expect(active(edited, 0, 1, name)).toMatchObject({ localState: 'sequence' });
    expect(toggle(edited, name)).toEqual(original);
  }
});

test('keeps the M428L shared by LS and QL when disabling either complete design', () => {
  const original = typed(pair);
  const both = toggle(toggle(original, 'QL'), 'LS');
  for (const [removed, retained] of [['QL', 'LS'], ['LS', 'QL']] as const) {
    const projected = toggle(both, removed);
    expect(assembleChains(projected).map(({ sequence }) => sequence))
      .toEqual(assembleChains(toggle(original, retained)).map(({ sequence }) => sequence));
    expect(describeDomainMutations(projected, 0, 2).map(({ id }) => id)).toContain(retained === 'QL' ? 'QL-CH3' : retained);
  }
});

test.each(['ZW1', 'EW-RVT'])('applies distinct %s roles, requires a partner, and supports swaps', name => {
  expect(planFcMutationAction(typed('CH3(1)', 'IgG1', [0]), name).reason).toMatch(/complementary chain/);
  const original = typed(pair);
  const edited = toggle(original, name);
  const addr = { chain: 0, index: 2 };
  const design = active(edited, 0, 2, name)!;
  expect(design).toMatchObject({ local: `${name}-A`, partner: `${name}-B`, canSwap: true });
  const swapped = swapDomainFcMutation(edited, addr, design);
  expect(active(swapped, 0, 2, name)).toMatchObject({ local: `${name}-B`, partner: `${name}-A` });
  expect(toggle(swapped, name)).toEqual(original);
});

test('recognizes LPLIL on import only when both adjacent domains have matching evidence', async () => {
  const fixture = await importedFixture('CH2(2)-CH3(3)', [
    [2, 'CH2', 'IgG1', { 243: 'L', 292: 'P', 300: 'L', 305: 'I' }, ['LPLIL-CH2']],
    [3, 'CH3', 'IgG1', { 396: 'L' }, ['LPLIL-CH3']],
  ]);
  expect(listDomainFcMutations(fixture.original, { chain: 0, index: 0 }, fixture.maps).find(item => item.entry.id === 'LPLIL')?.entry.recognitionOnly).toBe(true);
  expect(listDomainFcMutations(fixture.original, { chain: 0, index: 0 }, new Map([[2, fixture.maps.get(2)!]])).find(item => item.entry.id === 'LPLIL')).toBeUndefined();
  expect(describeDomainMutations(fixture.original, 0, 0, new Map([[2, fixture.maps.get(2)!]]))
    .some(item => item.name === 'LPLIL-CH2')).toBe(false);
  expect(planFcMutationAction(fixture.original, 'LPLIL', undefined, fixture.maps).molecule).toBeUndefined();
});

test('reverting imported LS retains its shared site until the applied QL is removed', async () => {
  const { original, maps, records } = await importedFixture('CH2(2)-CH3*(3)[MOD:ENHANCEFCRN,NOTE:LS]', [
    [2, 'CH2', 'IgG1', {}],
    [3, 'CH3', 'IgG1', { 428: 'L', 434: 'S' }, ['LS']],
  ]);
  const ql = planFcMutationAction(original, 'QL', undefined, maps);
  expect(ql.reason).toBeUndefined();
  const qlMap = await carryMaps(original, ql.molecule!, records);
  const reverted = planFcMutationAction(ql.molecule!, 'LS', undefined, qlMap.maps);
  expect(reverted.reason).toBeUndefined();
  expect(reverted.molecule?.sequences[1]?.value).toBe(HEAVY_REFERENCES.IgG1.CH3.sequence.replace('MHEAL', 'LHEAL'));
  const revertedMap = await carryMaps(ql.molecule!, reverted.molecule!, qlMap.carried);
  const restored = planFcMutationAction(reverted.molecule!, 'QL', undefined, revertedMap.maps);
  expect(restored.reason).toBeUndefined();
  expect(restored.molecule?.sequences.map(seq => seq.value)).toEqual((['CH2', 'CH3'] as const).map(kind =>
    HEAVY_REFERENCES.IgG1[kind].sequence));
});

test('rejects incompatible EU 435 declarations and accepts all four Fc AbML terms', () => {
  const conflicting = molecule('CH3*(1)[MOD:REDUCEFCRN,NOTE:IHH-AAA-CH3][MOD:NOPROTEINA,NOTE:RF]');
  expect(validateAbml(conflicting)).toEqual([expect.objectContaining({ code: 'fc-eu435-conflict', severity: 'error' })]);
  const valid = molecule('CH2*(1)[MOD:ENHANCEFCGR][MOD:ENHANCEFCGR2B]-CH3*(2)[MOD:ENHANCECDC][MOD:REDUCEFCRN]');
  expect(validateAbml(valid)).toEqual([]);
});

test('selected CH2 edits only that domain and never falls back to every Fc', () => {
  const start = typed(double, 'IgG1', [0, 1, 2, 3]);
  const address = { chain: 1, index: 1 };
  const next = planFcMutationAction(start, 'YTE', address).molecule!;
  expect(active(next, 1, 1, 'YTE')).toBeDefined();
  for (const chain of [0, 2, 3]) expect(next.chains[chain]).toEqual(start.chains[chain]);
  expect(planFcMutationAction(start, 'YTE', { chain: 4, index: 1 }).molecule).toBeUndefined();
  expect(planFcMutationAction(start, 'YTE', { chain: 1, index: 2 }).molecule).toBeUndefined();
  expect(active(planFcMutationAction(next, 'YTE', address).molecule!, 1, 1, 'YTE')).toBeUndefined();
});

test('previews and reverses the second pair independently', () => {
  const start = typed(double, 'IgG1', [0, 1, 2, 3]);
  const next = planFcMutationAction(start, 'KiH', undefined, undefined, undefined, [2]);
  expect(next.directions?.map(d => d.roles.map(r => r.preset))).toEqual([['KIH-knob', 'KIH-hole'], ['KIH-hole', 'KIH-knob']]);
  expect(active(next.molecule!, 2, 2, 'KiH')?.local).toBe('KIH-hole');
});

test('selected combination changes only the adjacent domains on that chain', () => {
  const start = typed(pair, 'IgG4');
  const address = { chain: 1, index: 1 };
  const next = planFcMutationAction(start, 'IgG4-PE', address).molecule!;
  expect(next.chains[0]).toEqual(start.chains[0]);
  expect(active(next, 1, 0, 'S228P')?.local).toBe('S228P');
  expect(active(next, 1, 1, 'L235E')?.local).toBe('L235E');
  expect(next.chains[1]?.domains[2]).toEqual(start.chains[1]?.domains[2]);
  expect(serializeAbml(planFcMutationAction(next, 'IgG4-PE', address).molecule!)).toBe(serializeAbml(start));
});

test('an unlinked repeat cannot borrow an occupied CH3 or expose its partner controls', () => {
  const repeated = typed('CH3(1:3)-CH3(2)|CH3(3:1)');
  const free = { chain: 0, index: 1 };
  expect(planFcMutationAction(repeated, 'KiH', free).molecule).toBeUndefined();
  const applied = planFcMutationAction(repeated, 'KiH', { chain: 0, index: 0 }).molecule!;
  expect(active(applied, 0, 1, 'KiH')).toBeUndefined();
  expect(planFcMutationAction(applied, 'KiH', free).molecule).toBeUndefined();
  expect(planFcMutationAction(typed(pair), 'YTE', free).standaloneChains).toEqual([]);
});

test('RF reverses independently per pair, while repeated combinations use the adjacent site', () => {
  const both = typed(double, 'IgG1', [0, 1, 2, 3]);
  const next = planFcMutationAction(both, 'RF', undefined, undefined, undefined, [2]).molecule!;
  expect(next.chains.map((_, chain) => active(next, chain, 2, 'RF')?.local)).toEqual(['RF', undefined, undefined, 'RF']);
  const repeated = typed('CH2(1)-CH3(2)-CH2(3)-CH3(4)', 'IgG1', [0]);
  const edit = planFcMutationAction(repeated, 'QL', { chain: 0, index: 1 }).molecule!;
  expect(edit.chains[0]!.domains.slice(2)).toEqual(repeated.chains[0]!.domains.slice(2));
  expect(active(edit, 0, 0, 'QL')?.local).toBeDefined();
});

test('hinge and CH labels are identical in interactive, raster source and PDF diagrams', () => {
  const model = toggle(toggle(typed(pair, 'IgG4'), 'S228P'), 'YTE');
  for (const options of [{interactive:true}, {comments:false}, {chainLabels:true}]) {
    const svg = renderAbmlSvg(model, options);
    for (const name of ['S228P', 'YTE']) expect(svg.split('data-mutation-label="' + name + '"')).toHaveLength(3);
  }
});

test('a shared chain can resolve an explicit pair but a contested domain cannot be used', () => {
  const separate = typed('CH3(1:3)-CH3(2:4)|CH3(3:1)|CH3(4:2)', 'IgG1', [0, 1, 2]);
  const applied = planFcMutationAction(separate, 'KiH', {chain: 0, index: 1}).molecule!;
  expect(applied.chains[1]).toEqual(separate.chains[1]);
  expect(active(applied, 2, 0, 'KiH')?.partner).toBe('KIH-knob');
  const contested = typed('CH3(1:2,3)|CH3(2:1)|CH3(3:1)', 'IgG1', [0, 1, 2]);
  expect(planFcMutationAction(contested, 'KiH', {chain: 1, index: 0}).molecule).toBeUndefined();
  const partial = planFcMutationAction(typed(pair), 'YTE', {chain: 1, index: 1}).molecule!;
  expect(planFcMutationAction(partial, 'YTE').remaining).toEqual([{ chain: 0, index: 1 }]);
});

test('completion preserves imported hinge on both catalog and applied paths after reopening', async () => {
  const { original, maps } = await importedFixture(pair, [
    [1, 'H', 'IgG4', { 228: 'P' }], [2, 'CH2', 'IgG4', {}],
    [4, 'H', 'IgG4', { 228: 'P' }], [5, 'CH2', 'IgG4', {}],
  ]);
  const address = { chain: 0, index: 0 };
  for (const name of ['IgG4-PE', 'IgG4-PAA', 'SPLE-PG', 'PAA-PG']) {
    const partial = planFcMutationAction(original, name, address, maps);
    expect(partial).toMatchObject({ state: 'partial', imported: false });
    expect(partial).not.toHaveProperty('revertMolecule');
    const edited = reopenProject(partial.molecule!);
    expect(planFcMutationAction(edited, name, address, maps).reason).toMatch(/Stale/);
    const verified = await importedFixture(pair, [[2, 'CH2', 'IgG4', {
      ...(name.includes('PAA') ? { 234: 'A', 235: 'A' } : { 235: 'E' }), ...(name.endsWith('PG') ? { 329: 'G' } : {}),
    }]]);
    const current = new Map([...maps, ...verified.maps]);
    const full = planFcMutationAction(edited, name, address, current);
    const values = (m: AbmlMolecule) => m.sequences.map(({ id, value }) => [id, value]);
    expect(values(full.molecule!)).toEqual(values(original));
    const applied = listDomainFcMutations(edited, address, current).find(m => m.entry.id === name)!;
    expect(values(removeDomainFcMutation(edited, address, applied, 'chain', current))).toEqual(values(original));
  }
  expect(planFcMutationAction(original, 'S228P', address, maps).warnings?.join()).toMatch(/Fab-arm/);
});

test('completing an independently edited hinge leaves the earlier edit intact', () => {
  const start = toggle(typed(pair, 'IgG4'), 'S228P');
  const edited = toggle(start, 'IgG4-PE');
  expect(toggle(edited, 'IgG4-PE')).toEqual(start);
});

test('standard IgG4 keeps both hinge labels beside the domains without a key', () => {
  const model = toggle(typed('VH.a(1:6)-CH1(2:7)-H(3:10)-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2)|VH.a(8:13)-CH1(9:14)-H(10:3)-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9)', 'IgG4', [0, 2]), 'S228P');
  for (const options of [{interactive:true}, {comments:false}, {chainLabels:true}]) {
    const svg = renderAbmlSvg(model, options);
    expect(svg.includes('data-mutation-key')).toBe(false);
    expect(svg.split('data-mutation-label="S228P"')).toHaveLength(3);
  }
});

test.each(['QL', 'IHH-AAA'])('requires locally adjacent halves to name %s after a linker edit', id => {
  const applied = toggle(typed(pair), id);
  const domains = applied.chains[0]!.domains;
  const separated = { ...applied, chains: [{ ...applied.chains[0]!, domains: [
    ...domains.slice(0, 2), { ...domains[1]!, type: 'L' as const, id: 100 }, ...domains.slice(2),
  ] }, ...applied.chains.slice(1)] };
  const name = (model: AbmlMolecule) => describeDomainMutations(model, 0, 1).find(m => m.id === id + '-CH2')?.name;
  expect(name(applied)).toBeDefined();
  expect(name(separated)).not.toBe(name(applied));
  expect(name(applied)).toBe(name({ ...separated, chains: applied.chains }));
});

import { areExclusiveAbmlPresets } from './abml-presets.js';
import { fcRules } from './fc-preset-rules.js';
test('restricts the three reviewed enhancement presets to IgG1 templates', () => {
  for (const id of ['SELF','HEXABODY-E430G','HEXABODY-E345R'])
    expect(fcRules.find(rule=>rule.id===id)?.supportedSubclasses).toEqual(['IgG1','IgG1(REM)']);
});
test.each([['ZW1-A','ZW1-B'],['EW-RVT-A','EW-RVT-B'],['GKdel','K447del'],['FES','FEA'],
  ['LALAGA','AEASS'],['FALA-P329G','P329G'],['L235E-P329G','FALA-P329G'],['DE','DLE'],['GAALIE','GASDALIE']])(
  'excludes %s with %s on one domain without requiring sequence data', (a,b)=>{
    expect(areExclusiveAbmlPresets(a,b)).toBe(true);
    expect(areExclusiveAbmlPresets(b,a)).toBe(true);
    expect(areExclusiveAbmlPresets(a,a)).toBe(false);
  });

test('reviews incompatible annotation groups on one domain without ASEQ and allows complementary chains',()=>{
  const a='[MOD:OTHER,NOTE:ZW1-A]', b='[MOD:OTHER,NOTE:ZW1-B]';
  for(const groups of [a+b,b+a]){
    expect(validateAbml(molecule('CH3*(1)'+groups)).map(d=>d.code)).toContain('fc-preset-conflict');
  }
  expect(validateAbml(molecule('CH3*(1)'+a+'|CH3*(2)'+b)).map(d=>d.code)).not.toContain('fc-preset-conflict');
});

test('reports incompatible residues at 434 and 409 before replacing them', () => {
  for (const [subclass, first, next, site] of [
    ['IgG1', 'LS', 'N434A', 434], ['IgG1', 'N434A', 'LS', 434],
    ['IgG4', 'IgG4-R409K', 'Charge pair (DD–KK)', 409],
  ] as const) {
    const edited = toggle(typed(pair, subclass), first);
    const plan = planFcMutationAction(edited, next);
    expect([plan.reason, ...plan.warnings ?? []].join(' '), first).toContain(String(site));
  }
});

test('protects a conventional Fab even when the H–CL declaration is omitted', () => {
  const model = typed('VH(1:6)-CH1(2:7)-H(3)-CH2(4)-CH3(5)|VL(6:1)-CL(7:2)', 'IgG1', [0]);
  expect(planFcMutationAction(model, 'C220S', { chain: 0, index: 2 }).reason).toContain('UNPAIRED-CL-C214');
});

test('upper hinge selection follows the arm across a linker', () => {
  const model = typed('VH(1:6)-CH1(2:7)-L(8)-H(3)-CH2(4)-CH3(5)|VL(6:1)-CL(7:2)', 'IgG1', [0]);
  expect(planFcMutationAction(model, 'C220S', { chain: 0, index: 3 }).reason).toContain('UNPAIRED-CL-C214');
});
