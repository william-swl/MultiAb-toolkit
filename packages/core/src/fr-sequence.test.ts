import { extractDomainMetadata } from './project-domain-metadata.js';
import { projectFixture, reopenProject } from './project-fixture.js';
import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { parseAbml } from './abml-parser.js';
import { setAbmlPair, setDomainAseq } from './abml-edit.js';
import { ABML_PRESETS, setAbmlPreset, visibleAbmlComments } from './abml-presets.js';
import { serializeAbml } from './abml-serializer.js';
import { summarizeAbml } from './abml-summary.js';
import { renderAbmlSvg } from './abml-svg.js';
import { assembleChains } from './chain-sequences.js';
import { readStructureAnnotations, residueDisulfideDetails } from './crossmab.js';
import type { StructureAnnotations } from './crossmab.js';
import { bindDomainAnnotations, carryForwardDomainAnnotations } from './domain-annotations.js';
import type { BackendVariableNumbering, DomainAnnotation } from './domain-annotations.js';
import { reviewDsFv } from './dsfv-review.js';
import { applyFrPreset, changeFrLightType, findFvUnits, frPresetStatus, projectFrSequence, removeFrPreset } from './fr-sequence.js';
import type { FrEditResult } from './fr-sequence.js';
import { FRAMEWORK_REFERENCES } from './sequence-references.js';

const molecule = projectFixture;
const single = 'VH(1:2)|VL(2:1)';
const good = (result: FrEditResult) => {
  if (!result.ok) throw Error(result.reason);
  return result;
};

const fixtures = [
  { source: 'VH(1:2)-CH1-H-CH2-CH3|VL(2:1)-CL', count: 1, light: 'Q' },
  { source: 'VL(2:1)-L[LENGTH:15]-VH(1:2)', count: 1, light: 'G' },
  { source: 'VH(1:2)-CH1-H-CH2-CH3|VL(2:1)-CL|VH(3:4)-CH1-H-CH2-CH3|VL(4:3)-CL', count: 2, light: 'Q' },
];

test.each(fixtures)('projects only the selected framework Fv and commits one declared bond: $source', ({ source, count, light }) => {
  const base = molecule(source, light === 'G' ? { 2: { lightType: 'lambda' } } : undefined);
  const units = findFvUnits(base);
  expect(units).toHaveLength(count);
  const unit = units[0]!;
  expect(frPresetStatus(base, unit).status).toBe('available');
  const applied = good(applyFrPreset(base, undefined, unit));
  expect(frPresetStatus(applied.molecule, unit).status).toBe('applied');
  expect(applied.molecule.sequences).toEqual([]);
  expect(applied.annotations).toBeUndefined();
  expect(summarizeAbml(applied.molecule, applied.annotations).disulfideCount).toBe(1);
  const svg = renderAbmlSvg(applied.molecule, { annotations: applied.annotations });
  expect(svg).toContain('data-disulfide="declared"');
  expect(svg).not.toMatch(/data-disulfide="proposed"|S–S\?/);
  const chains = assembleChains(applied.molecule);
  const changes = [unit.vh, unit.vl].flatMap(({ chain, index }) => chains[chain]!.segments[index]!.changes);
  expect(changes).toEqual([
    expect.objectContaining({ kabat: 44, from: 'G', to: 'C', category: 'disulfide', origin: 'engineered' }),
    expect.objectContaining({ kabat: 100, from: light, to: 'C', category: 'disulfide', origin: 'engineered' }),
  ]);
  expect(chains.flatMap(chain => chain.segments.flatMap(segment => segment.changes))).toHaveLength(2);
  const projected = reviewDsFv(chains);
  expect(projected).toHaveLength(1);
  expect(projected[0]?.message).toContain('Both specified cysteines are present. A VH–VL disulfide is declared in AbML.');
  expect(serializeAbml(base)).not.toContain('@MultiAb:frEdit:');
  const opened = reopenProject(applied.molecule);
  const removed = good(removeFrPreset(opened, applied.annotations, unit));
  expect(serializeAbml(removed.molecule)).toBe(serializeAbml(base));
  expect(removed.annotations).toBeUndefined();
});

test.each(['VH(1)|VL(2)', 'VH(1:2)|VL(2)', 'VH(1:2)|VL(2:1)|VH(3:2)',
  'VH(1:2)|VL(2:1,3)|VH(3)', 'VH(1:2)|VL(2:1)|X(2)', "VH'1(1:2)|VL(2:1)"])('rejects unsafe Fv topology: %s', source => {
  const base = molecule(source);
  expect(findFvUnits(base)).toEqual([]);
  expect(applyFrPreset(base, undefined, { vh: { chain: 0, index: 0, id: 1 }, vl: { chain: 1, index: 0, id: 2 } })).toMatchObject({
    ok: false, reason: expect.stringContaining('unique, reciprocal'),
  });
});

test('single removal clears only the targeted edit and its owned bond; remaining preset can be completed again', () => {
  const base = molecule(single);
  const [unit] = findFvUnits(base);
  const applied = good(applyFrPreset(base, undefined, unit!));
  const removed = good(removeFrPreset(applied.molecule, applied.annotations, unit!, undefined, 1));
  expect(frPresetStatus(removed.molecule, unit!)).toMatchObject({ status: 'partial', endpoints: [
    { id: 1, status: 'available' }, { id: 2, status: 'applied' },
  ] });
  expect(removed.molecule.chains[0]?.domains[0]?.partners).toEqual([2]);
  expect(removed.annotations).toBeUndefined();
  expect(reviewDsFv(assembleChains(removed.molecule))[0]?.message).toContain('The specified cysteine pair is not verified.');
  const appliedAgain = good(applyFrPreset(removed.molecule, removed.annotations, unit!));
  expect(serializeAbml(appliedAgain.molecule)).toBe(serializeAbml(applied.molecule));
  expect(appliedAgain.annotations).toEqual(applied.annotations);
});

test('keeps an existing declared bond and unrelated manual annotation', () => {
  const base = molecule('VH*(1:2){1}[NOTE:manual]|VL(2:1){1}');
  const [unit] = findFvUnits(base);
  const applied = good(applyFrPreset(base, undefined, unit!));
  expect(applied.annotations).toBeUndefined();
  const comments = visibleAbmlComments(applied.molecule.chains[0]!.domains[0]!);
  expect(comments.map(comment => comment.value)).toEqual(['manual', 'DISULFIDE', 'DSFV-H44C']);
  const removed = good(removeFrPreset(applied.molecule, applied.annotations, unit!));
  expect(removed.annotations).toBeUndefined();
  expect(serializeAbml(removed.molecule)).toBe(serializeAbml(base));
});

function domainEvidence(id: 1 | 2, sequence: string, scheme: BackendVariableNumbering['scheme'] = 'Kabat', insertion = ''): DomainAnnotation {
  const variable_numbering: readonly BackendVariableNumbering[] = [{ scheme, source: 'ANARCI', source_version: 'fixture',
    aseq_sha256: createHash('sha256').update(sequence).digest('hex'), unnumbered: sequence.length - 2, residues: [
      { domain_position: 1, position: id === 1 ? 43 : 99, insertion: '', observed: sequence[0]! },
      { domain_position: 2, position: id === 1 ? 44 : 100, insertion, observed: sequence[1]! },
    ] }];
  return { domain_id: id, domain_type: id === 1 ? 'VH' : 'VL', variable_numbering };
}

function supplied(heavy: string, light: string, extra = '') {
  return molecule(`${single}\nASEQ(1)=${heavy};\nASEQ(2)=${light};${extra}`, { 2: { lightType: 'lambda' } });
}

test.each([[1, 2, 3, 1], [2, 2, 3, 1], [1, 2, 2, 3], [1, 3, 2, 2]] as const)(
  'rejects an occupied dsFv endpoint even within the same domain pair (%i:%i to %i:%i)', async (leftId, leftPosition, rightId, rightPosition) => {
    const original = molecule(`${single}|H(3)\nASEQ(1)=ACC;ASEQ(2)=ACC;ASEQ(3)=C;`);
    const base = setAbmlPair(original, leftId, rightId, 1);
    const bindings = await bindDomainAnnotations(base, [domainEvidence(1, 'ACC'), domainEvidence(2, 'ACC')]);
    const endpoint = (domainId: number, position: number) => ({ domainId, position, sequence: domainId === 3 ? 'C' : 'ACC',
      chain: String(domainId), chainPosition: position });
    const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{
      left: endpoint(leftId, leftPosition), right: endpoint(rightId, rightPosition), evidence: 'annotated', source: 'existing connectivity',
    }] };
    expect(residueDisulfideDetails(base, annotations)).toHaveLength(1);
    const before = serializeAbml(base);
    expect(applyFrPreset(base, annotations, findFvUnits(base)[0]!, bindings)).toMatchObject({
      ok: false, reason: expect.stringContaining('already participates in another disulfide'),
    });
    expect(serializeAbml(base)).toBe(before);
    expect(residueDisulfideDetails(base, annotations)).toHaveLength(1);
  });

test('allows the exact existing dsFv residue connection and remains idempotent', async () => {
  const base = setAbmlPair(supplied('AC', 'AC'), 1, 2, 1);
  const bindings = await bindDomainAnnotations(base, [domainEvidence(1, 'AC'), domainEvidence(2, 'AC')]);
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 2, position: 2, sequence: 'AC', chain: 'B', chainPosition: 2 },
    right: { domainId: 1, position: 2, sequence: 'AC', chain: 'A', chainPosition: 2 }, evidence: 'annotated', source: 'existing dsFv',
  }] };
  const unit = findFvUnits(base)[0]!;
  const applied = good(applyFrPreset(base, annotations, unit, bindings));
  expect(residueDisulfideDetails(applied.molecule, applied.annotations)).toHaveLength(1);
  expect(summarizeAbml(applied.molecule, applied.annotations).disulfideCount).toBe(1);
  expect(good(applyFrPreset(applied.molecule, applied.annotations, unit, bindings))).toEqual(applied);
});

test('keeps a locally occupied Cys reserved when upstream chain length is unresolved', async () => {
  const base = setAbmlPair(molecule(`X(4)-${single}|H(3)\nASEQ(1)=AC;ASEQ(2)=AQ;ASEQ(3)=C;`), 1, 3, 1);
  const bindings = await bindDomainAnnotations(base, [domainEvidence(1, 'AC'), domainEvidence(2, 'AQ')]);
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 1, position: 2, sequence: 'AC', chain: 'A', chainPosition: 2 },
    right: { domainId: 3, position: 1, sequence: 'C', chain: 'C', chainPosition: 1 }, evidence: 'annotated', source: 'local connectivity',
  }] };
  expect(residueDisulfideDetails(base, annotations)).toEqual([]);
  expect(applyFrPreset(base, annotations, findFvUnits(base)[0]!, bindings)).toMatchObject({
    ok: false, reason: expect.stringContaining('already participates in another disulfide'),
  });
  const stale = { ...annotations, disulfides: annotations.disulfides!.map(bond => ({ ...bond,
    left: { ...bond.left, sequence: 'CC' },
  })) };
  expect(applyFrPreset(base, stale, findFvUnits(base)[0]!, bindings).ok).toBe(true);
});

test('does not hide a competing endpoint behind an earlier exact dsFv annotation', async () => {
  let base = molecule(`${single}|H(3)\nASEQ(1)=AC;ASEQ(2)=AC;ASEQ(3)=C;`);
  base = setAbmlPair(setAbmlPair(base, 1, 2, 1), 1, 3, 1);
  const bindings = await bindDomainAnnotations(base, [domainEvidence(1, 'AC'), domainEvidence(2, 'AC')]);
  const left = { domainId: 1, position: 2, sequence: 'AC', chain: 'A', chainPosition: 2 };
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [
    { left, right: { domainId: 2, position: 2, sequence: 'AC', chain: 'B', chainPosition: 2 }, evidence: 'annotated', source: 'dsFv' },
    { left, right: { domainId: 3, position: 1, sequence: 'C', chain: 'C', chainPosition: 1 }, evidence: 'annotated', source: 'competing bond' },
  ] };
  expect(residueDisulfideDetails(base, annotations)).toHaveLength(1);
  expect(applyFrPreset(base, annotations, findFvUnits(base)[0]!, bindings)).toMatchObject({
    ok: false, reason: expect.stringContaining('already participates in another disulfide'),
  });
});

test('reopens and reverses saved lambda FR edits using the former accession', () => {
  const base = molecule(single, { 2: { lightType: 'lambda' } });
  const unit = findFvUnits(base)[0]!;
  const applied = good(applyFrPreset(base, undefined, unit));
  const encoded = applied.molecule.chains[1]!.domains[0]!.metadata!;
  const saved = molecule(serializeAbml(applied.molecule), {
    ...extractDomainMetadata(applied.molecule), 2: { ...encoded, frEdit: { ...encoded.frEdit!, signature: 'WO2025128706A1_4' } },
  });
  const segment = assembleChains(saved)[1]!.segments[0]!;
  expect(segment.source).toContain('SEQ ID NO 3');
  expect(segment.mutationWarnings).toEqual([]);
  expect(segment.sequence).toBe(assembleChains(applied.molecule)[1]!.sequence);
  expect(frPresetStatus(saved, unit).status).toBe('applied');
  expect(serializeAbml(good(removeFrPreset(saved, undefined, unit)).molecule)).toBe(serializeAbml(base));
  const light = saved.chains[1]!.domains[0]!;
  expect(() => changeFrLightType(light, 'kappa')).not.toThrow();
});

test('edits only verified Kabat positions and can immediately remove managed edits after the old bindings go stale', async () => {
  const base = supplied('AD', 'AG');
  const evidence = [domainEvidence(1, 'AD'), domainEvidence(2, 'AG')];
  const bindings = await bindDomainAnnotations(base, evidence);
  const [unit] = findFvUnits(base);
  const applied = good(applyFrPreset(base, undefined, unit!, bindings));
  expect(applied.molecule.sequences.map(record => record.value)).toEqual(['AC', 'AC']);
  const reopened = reopenProject(applied.molecule);
  const stale = await bindDomainAnnotations(reopened, evidence);
  expect(stale.get(1)?.status).toBe('stale');
  expect(frPresetStatus(reopened, unit!, stale).status).toBe('applied');
  const chains = assembleChains(reopened, stale);
  expect(chains[0]?.segments[0]?.changes).toEqual([expect.objectContaining({ index: 1, from: 'D', origin: 'engineered' })]);
  expect(reviewDsFv(chains)[0]?.message).toContain('managed FR change from D');
  const restored = good(removeFrPreset(reopened, applied.annotations, unit!, stale));
  expect(serializeAbml(restored.molecule)).toBe(serializeAbml(base));
  expect(restored.annotations).toBeUndefined();
  const manuallyEdited = reopenProject(reopened, false, source => source.replace('ASEQ(1)=AC', 'ASEQ(1)=GC'));
  expect(removeFrPreset(manuallyEdited, applied.annotations, unit!, stale)).toMatchObject({
    ok: false, reason: expect.stringContaining('Stale or conflicting FR ownership'),
  });
  expect(projectFrSequence(manuallyEdited.chains[0]!.domains[0]!, 'GC').changes).toEqual([]);
});

test('controlled FR apply and removal preserve imported Kabat and IMGT evidence', async () => {
  const base = supplied('AD', 'AG');
  const evidence = ([1, 2] as const).map((id, index): DomainAnnotation => {
    const seq = ['AD', 'AG'][index]!;
    const kabat = domainEvidence(id, seq);
    const imgt = domainEvidence(id, seq, 'IMGT').variable_numbering![0]!;
    return { ...kabat, variable_numbering: [...kabat.variable_numbering!, imgt] };
  });
  const [unit] = findFvUnits(base);
  const applied = good(applyFrPreset(base, undefined, unit!, await bindDomainAnnotations(base, evidence)));
  const carried = carryForwardDomainAnnotations(base, applied.molecule, evidence);
  const bindings = await bindDomainAnnotations(applied.molecule, carried);
  for (const id of [1, 2]) {
    expect(bindings.get(id)?.status).toBe('valid');
    expect(bindings.get(id)?.variable_numbering.map(map => map.residues[1]?.observed)).toEqual(['C', 'C']);
  }
  const restored = good(removeFrPreset(applied.molecule, applied.annotations, unit!, bindings));
  expect(carryForwardDomainAnnotations(applied.molecule, restored.molecule, carried)).toEqual(evidence);
});

test('keeps the managed dsFv annotation and restoration after an unrelated equal-length edit', async () => {
  const base = supplied('AD', 'AG');
  const bindings = await bindDomainAnnotations(base, [domainEvidence(1, 'AD'), domainEvidence(2, 'AG')]);
  const [unit] = findFvUnits(base);
  const applied = good(applyFrPreset(base, undefined, unit!, bindings)).molecule;
  const target = [{ chain: 0, index: 0 }];
  const edited = setDomainAseq(applied, target, 'GC').molecule;
  expect(frPresetStatus(edited, unit!).status).toBe('applied');
  expect(serializeAbml(edited)).toContain('DSFV-H44C');
  expect(good(removeFrPreset(edited, undefined, unit!)).molecule.sequences[0]?.value).toBe('GD');
  expect(serializeAbml(setDomainAseq(applied, target, 'GD').molecule)).not.toContain('DSFV-H44C');
});

test('preserves the imported dsFv annotation through a sequence edit with bound Kabat numbering', async () => {
  const base = supplied('AC', 'AC');
  const preset = ABML_PRESETS.find(({ id }) => id === 'DSFV-H44C')!;
  const [heavy, ...others] = base.chains;
  const tagged = { ...base, chains: [
    { ...heavy!, domains: [setAbmlPreset(heavy!.domains[0]!, preset, true)] }, ...others,
  ] };
  const bindings = await bindDomainAnnotations(tagged, [domainEvidence(1, 'AC')]);
  const edited = setDomainAseq(tagged, [{ chain: 0, index: 0 }], 'GC', undefined, bindings).molecule;
  expect(serializeAbml(edited)).toContain('DSFV-H44C');
});

test.each(['G', 'A', 'E', 'R', 'S'])('allows imported VH44C restoration to %s', async residue => {
  const base = supplied('AC', 'AC');
  const bindings = await bindDomainAnnotations(base, [domainEvidence(1, 'AC'), domainEvidence(2, 'AC')]);
  const [unit] = findFvUnits(base);
  const result = good(removeFrPreset(base, undefined, unit!, bindings, 1, { 1: residue }));
  expect(result.molecule.sequences.map(({ value }) => value)).toEqual([`A${residue}`, 'AC']);
});

test('recognizes imported cysteines and reverts only the intended domains to selected reference residues', async () => {
  const base = supplied('AC', 'AC');
  const evidence = [domainEvidence(1, 'AC'), domainEvidence(2, 'AC')];
  const bindings = await bindDomainAnnotations(base, evidence);
  const [unit] = findFvUnits(base);
  expect(frPresetStatus(base, unit!, bindings).status).toBe('imported');
  expect(assembleChains(base, bindings)[1]?.segments[0]?.changes).toEqual([
    expect.objectContaining({ kabat: 100, origin: 'observed', from: '', to: 'C' }),
  ]);
  const singleRevert = good(removeFrPreset(base, undefined, unit!, bindings, 2, { 2: 'T' }));
  expect(singleRevert.molecule.sequences.map(record => record.value)).toEqual(['AC', 'AT']);
  const pairRevert = good(removeFrPreset(base, undefined, unit!, bindings, undefined, { 1: 'G', 2: 'G' }));
  expect(pairRevert.molecule.sequences.map(record => record.value)).toEqual(['AG', 'AG']);
  expect(pairRevert.annotations).toBeUndefined();
});

test('drops the legacy FR proposed sidecar on removal', () => {
  const base = molecule(single);
  const [unit] = findFvUnits(base);
  const applied = good(applyFrPreset(base, undefined, unit!));
  const oldProject = readStructureAnnotations({ version: 1, arms: [], designedDisulfides: [{ from: 1, to: 2, createdPair: false }] });
  expect(oldProject).toEqual({ version: 1, arms: [] });
  const removed = good(removeFrPreset(applied.molecule, oldProject, unit!));
  expect(removed.annotations).toBeUndefined();
  expect(serializeAbml(removed.molecule)).toBe(serializeAbml(base));
});

test.each([undefined, 2])('reverting imported FR cysteines clears their declared bond (selected %s)', async target => {
  const base = molecule('VH*(1:2){1}[MOD:DISULFIDE,NOTE:DSFV-H44C]|VL*(2:1){1}[MOD:DISULFIDE,NOTE:DSFV-L100C]\nASEQ(1)=AC;ASEQ(2)=AC;', { 1: { presets: { 'DSFV-H44C': true } }, 2: { lightType: 'lambda', presets: { 'DSFV-L100C': true } } });
  const [unit] = findFvUnits(base);
  const bindings = await bindDomainAnnotations(base, [domainEvidence(1, 'AC'), domainEvidence(2, 'AC')]);
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 1, position: 2, sequence: 'AC', chain: 'A', chainPosition: 2 },
    right: { domainId: 2, position: 2, sequence: 'AC', chain: 'B', chainPosition: 2 }, evidence: 'canonical', source: 'fixture',
  }] };
  const removed = good(removeFrPreset(base, annotations, unit!, bindings, target, { 1: 'G', 2: 'G' }));
  expect(removed.annotations).toBeUndefined();
  expect(summarizeAbml(removed.molecule).disulfideCount).toBe(0);
  expect(removed.molecule.chains[0]?.domains[0]?.partners).toEqual([2]);
  expect(removed.molecule.chains[1]?.domains[0]?.modifiers).not.toContain('*');
  expect(removed.molecule.sequences.map(record => record.value)).toEqual([target ? 'AC' : 'AG', 'AG']);
});

test('keeps a previously imported cysteine when removing an edit that only replaced its partner', async () => {
  const base = supplied('AG', 'AC');
  const bindings = await bindDomainAnnotations(base, [domainEvidence(1, 'AG'), domainEvidence(2, 'AC')]);
  const [unit] = findFvUnits(base);
  expect(frPresetStatus(base, unit!, bindings).status).toBe('partial');
  const next = good(applyFrPreset(base, undefined, unit!, bindings));
  expect(next.molecule.sequences.map(record => record.value)).toEqual(['AC', 'AC']);
  const removed = good(removeFrPreset(next.molecule, next.annotations, unit!));
  expect(serializeAbml(removed.molecule)).toBe(serializeAbml(base));
  expect(removed.annotations).toBeUndefined();
});

test('rejects stale, missing, insertion-only, and IMGT-only evidence without partial edits', async () => {
  const base = supplied('AG', 'AQ');
  const [unit] = findFvUnits(base);
  for (const light of [undefined, domainEvidence(2, 'DG'), domainEvidence(2, 'AQ', 'Kabat', 'A'), domainEvidence(2, 'AQ', 'IMGT')]) {
    const bindings = await bindDomainAnnotations(base, [domainEvidence(1, 'AG'), ...(light ? [light] : [])]);
    expect(applyFrPreset(base, undefined, unit!, bindings)).toMatchObject({ ok: false, reason: expect.stringContaining('Kabat') });
  }
  expect(serializeAbml(base)).not.toContain('DSFV-');
});

test('blocks DSEQ conflicts and preserves the ownership of an existing AbML preset', async () => {
  const provided = supplied('AG', 'AQ', '\nDSEQ(2)=AQ;');
  const [suppliedPair] = findFvUnits(provided);
  const bindings = await bindDomainAnnotations(provided, [domainEvidence(1, 'AG'), domainEvidence(2, 'AQ')]);
  expect(applyFrPreset(provided, undefined, suppliedPair!, bindings)).toMatchObject({ ok: false, reason: expect.stringContaining('DSEQ') });
  const base = molecule(single);
  const [unit] = findFvUnits(base);
  const preset = ABML_PRESETS.find(preset => preset.id === 'DSFV-H44C')!;
  const modified = { ...base, chains: base.chains.map((chain, i) => i ? chain : {
    ...chain, domains: [setAbmlPreset(chain.domains[0]!, preset, true)],
  }) };
  const next = good(applyFrPreset(modified, undefined, unit!));
  const restored = good(removeFrPreset(next.molecule, next.annotations, unit!));
  expect(serializeAbml(restored.molecule)).toBe(serializeAbml(modified));
  expect(projectFrSequence(restored.molecule.chains[0]!.domains[0]!, FRAMEWORK_REFERENCES.VH.sequence, FRAMEWORK_REFERENCES.VH).changes).toEqual([]);
});

test('recognizes imported C even when the VL revert reference is unspecified', async () => {
  const base = molecule(`${single}\nASEQ(1)=AC;\nASEQ(2)=AC;`);
  const [unit] = findFvUnits(base);
  const bindings = await bindDomainAnnotations(base, [domainEvidence(1, 'AC'), domainEvidence(2, 'AC')]);
  expect(frPresetStatus(base, unit!, bindings)).toMatchObject({ status: 'imported' });
  expect(removeFrPreset(base, undefined, unit!, bindings)).toMatchObject({ ok: false, reason: expect.stringContaining('Choose a restoration residue') });
  expect(good(removeFrPreset(base, undefined, unit!, bindings, 1, { 1: 'G' })).molecule.sequences.map(record => record.value)).toEqual(['AG', 'AC']);
});

test('removes a stale framework edit without changing the newer light reference', () => {
  const base = molecule(single);
  const [unit] = findFvUnits(base);
  const applied = good(applyFrPreset(base, undefined, unit!));
  const metadata = extractDomainMetadata(applied.molecule)!;
  const switched = molecule(serializeAbml(applied.molecule), { ...metadata, 2: { ...metadata[2], lightType: 'lambda' } });
  expect(frPresetStatus(switched, unit!)).toMatchObject({ status: 'applied', reason: expect.stringContaining('previous framework') });
  const removed = good(removeFrPreset(switched, applied.annotations, unit!));
  expect(serializeAbml(removed.molecule)).toBe(single);
  expect(removed.annotations).toBeUndefined();
});


test('remaps the active VL framework edit when switching kappa and lambda', () => {
  const base = molecule(single);
  const [unit] = findFvUnits(base);
  const applied = good(applyFrPreset(base, undefined, unit!));
  for (const light of ['lambda', 'kappa'] as const) {
    const chain = applied.molecule.chains[1]!;
    const domain = changeFrLightType(chain.domains[0]!, light);
    const switched = { ...applied.molecule, chains: [applied.molecule.chains[0]!, { ...chain, domains: [domain] }] };
    const vl = assembleChains(switched)[1]!.segments[0]!;
    expect(vl.changes).toMatchObject([{ kabat: 100, from: light === 'lambda' ? 'G' : 'Q', to: 'C' }]);
    expect(vl.sequence).not.toBeNull();
    expect(summarizeAbml(switched).disulfideCount).toBe(1);
  }
});
