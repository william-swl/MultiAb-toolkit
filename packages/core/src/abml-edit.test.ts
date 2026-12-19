import { projectFixture } from './project-fixture.js';
import { expect, test } from 'vitest';
import {
  ABML_LIBRARY, ABML_PRESETS, DEFAULT_LINKER_SEQUENCE, appendAbmlMolecule, assembleChains, bindDomainAnnotationsSync, classificationReviewGroups, autoPairAbml, clearAbmlSplit, copyAbmlChain, collectSpecificityAntigens, setSpecificityAntigen,
  deleteAbmlDomain, deleteAbmlDomains, exportChainsFasta, getDomainLightType, getDomainSubclass, groupChainSequences,
  hasAbmlPreset, haveMatchingChainDomainStructure, insertAbmlDomains, isIsolatedAbmlSplit,
  layoutAbml, normalizeDomainAseq, parseAbml, readDomainAnnotations, reclassifyHeavyVariableDomains, resolveClassificationReview, serializeAbml, serializePortableAbml, setAbmlPair, setAbmlPreset, setAbmlDomainType, setDomainAseq,
  summarizeAbml, setDomainMetadata, updateAbmlDomainGroup, validateAbml, visibleAbmlComments,
} from '@multiab/core';
import type { DomainAnnotation } from '@multiab/core';

function preset(id: string) {
  const entry = ABML_PRESETS.find((item) => item.id === id);
  if (!entry) throw new Error(`Missing preset ${id}`);
  return entry;
}

function first(text: string) {
  const domain = parseAbml(text).molecule.chains[0]?.domains[0];
  if (!domain) throw new Error('Expected a domain');
  return domain;
}

function render(domain: ReturnType<typeof first>) {
  return serializeAbml({ chains: [{ domains: [domain], span: domain.span }], sequences: [] });
}

test('appends all chain records, partners and owned bonds with fresh IDs and unchanged specificity', () => {
  const base = parseAbml('VHH.a(1)|VH.b(2:7)').molecule;
  const addition = projectFixture('CH3(1:2){1}|CH3(2:1){1}|VH.a(3)\nASEQ(1)=AC;DSEQ(2)=TGCTGC;ASEQ(2)=CC;', { 1: { kihDisulfideOwned: 2 } });
  const { molecule, idMap, firstAdded } = appendAbmlMolecule(base, addition);
  expect(firstAdded).toEqual({ chain: 2, index: 0 });
  expect([...idMap]).toEqual([[1, 8], [2, 9], [3, 10]]);
  expect(serializeAbml(molecule)).toBe('VHH.a(1)|VH.b(2:7)|CH3(8:9){1}|CH3(9:8){1}|VH.a(10)');
  expect(molecule.sequences.map(r=>[r.kind,r.id,r.value])).toEqual([['ASEQ', 8, 'AC'], ['DSEQ', 9, 'TGCTGC'], ['ASEQ', 9, 'CC']]);
  expect(molecule.chains[2]?.domains[0]?.metadata?.kihDisulfideOwned).toBe(9);
  const empty = appendAbmlMolecule({ chains: [], sequences: [] }, addition);
  expect(empty.molecule).toBe(addition);
  expect(empty.firstAdded).toEqual({ chain: 0, index: 0 });
});

// docs/antibody-engineering-qa.md#vhvhh-分类与复核
test('reclassifies heavy copies while preserving ASEQ, specificity and ANARCI maps', () => {
  const { molecule } = parseAbml('VH.b(1:2){1}[ANTI:A]-L(4)[LENGTH:4]-VL.b(2:1){1}|VH.b(3)\nASEQ(1)=ACDE;\nASEQ(3)=ACDE;');
  const maps = (['Kabat', 'IMGT'] as const).map(scheme => ({
    scheme, aseq_sha256: 'f50b9a1db8767fb7cdc8b89cf1a78c9fac1e0e2d5bb5367aeec14709396d5c5e',
    source: 'ANARCI', source_version: 'test', unnumbered: 3,
    residues: [{ domain_position: 1, position: 1, insertion: '', observed: 'A' }],
  }));
  const records: DomainAnnotation[] = [1, 3].map(domain_id => ({
    domain_id, domain_type: 'VH', variable_numbering: maps,
    classification_review: { current: 'VH', alternate: 'VHH', rule: 'constant_junction' },
  }));
  expect(readDomainAnnotations(records)).toEqual(records);
  expect(readDomainAnnotations([{ ...records[0], domain_type: 'VL' }])).toEqual([]);
  const [group] = classificationReviewGroups(molecule, records);
  expect(group?.domainIds).toEqual([1, 3]);
  const kept = resolveClassificationReview(molecule, records, group!, 'keep');
  expect(kept.molecule).toBe(molecule);
  expect(classificationReviewGroups(kept.molecule, kept.domainAnnotations)).toEqual([]);
  const switched = resolveClassificationReview(molecule, records, group!, 'switch');
  expect(switched.molecule.sequences).toEqual(molecule.sequences);
  expect(switched.molecule.chains[0]?.domains[0]).toMatchObject({ type: 'VHH', specificity: 'b', partners: [], disulfides: [] });
  expect(switched.molecule.chains[0]?.domains[2]).toMatchObject({ type: 'VL', partners: [], disulfides: [] });
  expect(serializeAbml(switched.molecule)).toContain('[ANTI:A]');
  expect(classificationReviewGroups(switched.molecule, switched.domainAnnotations)).toEqual([]);
  for (const id of [1, 3]) {
    expect(bindDomainAnnotationsSync(switched.molecule, switched.domainAnnotations).get(id)?.variable_numbering).toEqual(maps);
  }
  expect(reclassifyHeavyVariableDomains(switched.molecule, [1, 2], 'VH').chains[0]!.domains.map(d => d.type)).toEqual(['VH', 'L', 'VL']);
});

test.each([1, 2])('aligns Fab pairs below a light-chain VHH with %i physical arm(s)', copies => {
  const arm = 'VH.a(1:8)-CH1(2:9)-H(3:9){1}-CH2(4)-CH3(5)|VHH.b(6)-L(7)[LENGTH:15]-VL.a(8:1)-CL(9:2,3){0,1}';
  const second = 'VH.a(10:17)-CH1(11:18)-H(12:18){1}-CH2(13)-CH3(14)|VHH.b(15)-L(16)[LENGTH:15]-VL.a(17:10)-CL(18:11,12){0,1}';
  const source = copies === 1 ? arm : `${arm}|${second}`;
  const { molecule } = parseAbml(source);
  const layout = layoutAbml(molecule);
  for (let copy = 0; copy < copies; copy++) {
    const [vh, ch1, vhh, vl, cl] = [1, 2, 6, 8, 9].map(id => layout.nodes.find(node => node.domain.id === id + 9 * copy)!);
    expect(vh!.y).toBe(vl!.y);
    expect(ch1!.y).toBe(cl!.y);
    expect(vhh!.y).toBeLessThan(vl!.y);
  }
});

test('Fc presets survive text round trips and removing one preserves the other and unrelated annotations', () => {
  const yte = preset('YTE');
  const lala = preset('LALAPG');
  const original = first('CH2[NOTE:Unrelated annotation]');
  const withBoth = setAbmlPreset(setAbmlPreset(original, yte, true), lala, true);
  const decoded = setDomainMetadata(first(render(withBoth)), withBoth.metadata ?? {});
  expect(hasAbmlPreset(decoded, yte)).toBe(true);
  expect(hasAbmlPreset(decoded, lala)).toBe(true);
  const withoutYte = setAbmlPreset(decoded, yte, false);
  expect(render(withoutYte)).not.toContain('ENHANCEFCRN');
  expect(render(withoutYte)).toContain('NOFCGR');
  expect(render(withoutYte)).toContain('Unrelated annotation');
  expect(render(setAbmlPreset(withoutYte, lala, false))).toBe(render(original));
});

test('removing a preset preserves a preexisting manual flag and earlier MOD', () => {
  const original = first('CH2*[MOD:ENHANCEFCRN][NOTE:Manual flag]');
  const yte = preset('YTE');
  const modified = setAbmlPreset(original, yte, true);
  expect(render(setAbmlPreset(setDomainMetadata(first(render(modified)), modified.metadata ?? {}), yte, false))).toBe(render(original));
});

test('preset modifier ownership transfers while manual notes are preserved', () => {
  const yte = preset('YTE');
  const lala = preset('LALAPG');
  const input = setAbmlPreset(setAbmlPreset(first('CH2[NOTE:before; YTE; after]'), yte, true), lala, true);
  expect(input.metadata?.presets).toEqual({ YTE: true, LALAPG: false });
  const withoutYte = setAbmlPreset(input, yte, false);
  expect(withoutYte.metadata?.presets).toEqual({ LALAPG: true });
  expect(render(withoutYte)).toBe('CH2*[NOTE:before; YTE; after][MOD:NOFCGR,NOTE:LALAPG]');
  expect(render(setAbmlPreset(withoutYte, lala, false))).toBe('CH2[NOTE:before; YTE; after]');
});

test.each(['manual; @MultiAb:flag', 'N297A; @MultiAb:flag; N297G', 'N297A; @MultiAb:flag; @MultiAb:preset', 'N297A; @MultiAb:flag suffix'])('preserves unrecognized or ambiguous marker-like notes: %s', (note) => {
  const domain = first(`CH2![NOTE:${note}]`);
  expect(visibleAbmlComments(domain)).toEqual([{ ...domain.commentGroups[0]![0]!, groupIndex: 0, commentIndex: 0, managed: false }]);
  expect(hasAbmlPreset(domain, preset('N297A'))).toBe(false);
  expect(setAbmlPreset(domain, preset('N297A'), false)).toBe(domain);
});

test('visible comments keep physical indexes and distinguish managed from manual comments', () => {
  const domain = first('CH2*[ANTI:Personal text][MOD:ENHANCEFCRN,MOD:ENHANCEFCRN,NOTE:YTE]');
  expect(visibleAbmlComments(domain).map(({ key, value, groupIndex, commentIndex, managed }) =>
    [key, value, groupIndex, commentIndex, managed])).toEqual([
    ['ANTI', 'Personal text', 0, 0, false],
    ['MOD', 'ENHANCEFCRN', 1, 0, true],
    ['MOD', 'ENHANCEFCRN', 1, 1, false],
    ['NOTE', 'YTE', 1, 2, true],
  ]);
  expect(render(domain)).toContain('NOTE:YTE]');
});

test('preset removal keeps an extra matching MOD annotation in the managed group', () => {
  const yte = preset('YTE');
  const input = setDomainMetadata(first('CH2*[MOD:ENHANCEFCRN,MOD:ENHANCEFCRN,NOTE:YTE]'), { presets: { YTE: true } });
  expect(render(setAbmlPreset(input, yte, false))).toBe('CH2[MOD:ENHANCEFCRN]');
});

test('pairs, adjusts and removes reciprocal edges without losing other bonds', () => {
  const { molecule } = parseAbml('J(1:2,3){1,2}|H(2:1){1}|H(3:1){2}');
  const updated = setAbmlPair(molecule, 1, 2, 3);
  expect(serializeAbml(updated)).toBe('J(1:2,3){3,2}|H(2:1){3}|H(3:1){2}');
  expect(serializeAbml(setAbmlPair(updated, 1, 2, null))).toBe('J(1:3){2}|H(2)|H(3:1){2}');
});

test('copying an Fc chain preserves internal split IDs and pairs free Fc positions', () => {
  const { molecule } = parseAbml("VHH'1(1)-X(2)-VHH'2(1)-H(3)-CH2(4)-CH3(5)\nASEQ(1)=ACDE;");
  const copied = copyAbmlChain(molecule, 0);
  expect(validateAbml(copied)).toEqual([]);
  expect(copied.chains[1]?.domains.map(({ id }) => id)).toEqual([6, 7, 6, 8, 9, 10]);
  expect(copied.sequences.map(({ id }) => id)).toEqual([1, 6]);
  expect(copied.chains[1]?.domains[3]).toMatchObject({ disulfides: [], partners: [3] });
});

test('copies a heavy chain with a Fab hinge bond and adds only an H–H and CH3–CH3 pair', () => {
  const { molecule } = parseAbml('VH(1:6)-CH1(2:7)-H(3:7){1}-CH2(4)-CH3(5)|VL(6:1)-CL(7:2,3){0,1}');
  const copy = copyAbmlChain(molecule, 0);
  expect(copy.chains[0]?.domains[2]).toMatchObject({ partners: [7, 10], disulfides: [1, 0] });
  expect(copy.chains[2]?.domains.slice(2)).toMatchObject([
    { partners: [3], disulfides: [] }, { partners: [] }, { partners: [5] },
  ]);
  expect(copyAbmlChain(copy, 0).chains[3]?.domains[2]?.partners).toEqual([]);
});

// docs/antibody-engineering-qa.md#fc-配对和工程编辑
test('copying an already paired Library IgG1 leaves both original arms unchanged', () => {
  const { molecule } = parseAbml(ABML_LIBRARY[0]!.abml);
  const copy = copyAbmlChain(molecule, 0);
  expect(copy.chains.slice(0, 4)).toEqual(molecule.chains);
  expect(copy.chains[4]?.domains.flatMap(domain => domain.partners)).toEqual([]);
});

test.each(['H(1)-CH2(2)-CH3(3:6)|H(4)-CH2(5)-CH3(6:3)', 'H(1)-CH2(2)-CH3(3)|H(4)-CH2(5:2)-CH3(6)'])(
  'leaves free Fc positions unlinked when the source chain is already connected (%s)', source => {
    const { molecule } = parseAbml(source);
    const copy = copyAbmlChain(molecule, 0);
    expect(copy.chains.slice(0, 2)).toEqual(molecule.chains);
    expect(copy.chains[2]?.domains.flatMap(domain => domain.partners)).toEqual([]);
  },
);

test.each(['SPPA', 'SPPC', 'EPKSCDKTHTCPPCPA', 'EPKSCDKTHTSPPSPA', 'ERKCCVECPPCP', 'ESKYGPPCPSCPA'])(
  'copying a chain does not infer hinge disulfides from sequence %s', sequence => {
    const { molecule } = parseAbml(`H(1)-CH2(2)-CH3(3)\nASEQ(1)=${sequence};`);
    const before = serializeAbml(molecule);
    const copied = copyAbmlChain(molecule, 0);
    expect(copied.chains[0]?.domains[0]).toMatchObject({ partners: [4], disulfides: [] });
    expect(copied.chains[1]?.domains[0]).toMatchObject({ partners: [1], disulfides: [] });
    expect(summarizeAbml(copied).disulfideCount).toBe(0);
    expect(copied.sequences.map(record => record.value)).toEqual([sequence, sequence]);
    expect(serializeAbml(molecule)).toBe(before);
  },
);

test('copy preserves the original Fab bond without declaring a new hinge disulfide', () => {
  const { molecule } = parseAbml('H(1:2){1}|CL(2:1){1}\nASEQ(1)=CPPC;');
  const copy = copyAbmlChain(molecule, 0);
  expect(copy.chains[0]?.domains[0]).toMatchObject({ partners: [2, 3], disulfides: [1, 0] });
  expect(copy.chains[2]?.domains[0]).toMatchObject({ partners: [1], disulfides: [] });
  expect(summarizeAbml(copy).disulfideCount).toBe(1);
});

test('copy retains explicit intrachain disulfides with remapped endpoints', () => {
  const { molecule } = parseAbml('VH(1:3){1}-L(2)-VL(3:1){1}-H(4)-CH2(5)-CH3(6)');
  const copied = copyAbmlChain(molecule, 0);
  expect(copied.chains[1]?.domains[0]).toMatchObject({ id: 7, partners: [9], disulfides: [1] });
  expect(copied.chains[1]?.domains[2]).toMatchObject({ id: 9, partners: [7], disulfides: [1] });
  expect(summarizeAbml(copied).disulfideCount).toBe(2);
  expect(validateAbml(copied)).toEqual([]);
});

test('leaves IgG4 S354C Fc chains unpaired when copied', () => {
  const { molecule } = parseAbml('H(1)-CH2(2)-CH3(3)\nASEQ(3)=TLPPCQ;');
  expect(copyAbmlChain(molecule, 0).chains[1]?.domains.flatMap(domain => domain.partners)).toEqual([]);
});

test.each(['cFAE-F405L', 'cFAE-K409R', 'cFAE-R409K', 'cFAE-F405L-R409K'])('does not homopair a copied %s chain', id => {
  const { molecule } = parseAbml(`H(1)-CH2(2)-CH3*(3)[MOD:OTHER,NOTE:${id}]`);
  expect(copyAbmlChain(molecule, 0).chains[1]?.domains.flatMap(domain => domain.partners)).toEqual([]);
});

test('generic CH3 modification flags and manual notes do not prevent homopairing on copy', () => {
  const { molecule } = parseAbml('H(1)-CH2(2)-CH3*(3)[NOTE:Review cFAE-F405L later]');
  expect(copyAbmlChain(molecule, 0).chains[1]?.domains[2]?.partners).toEqual([3]);
});


test('deleting the last occurrence of a domain removes its references and sequence', () => {
  const { molecule } = parseAbml('VH(1:2)|VL(2:1)\nASEQ(1)=ACDE;');
  expect(serializeAbml(deleteAbmlDomain(molecule, { chain: 0, index: 0 }))).toBe('VL(2)');
});

// docs/abml-grammar.md#二硫键校验和编辑
test('removes all-zero bond lists after deleting an endpoint or copying a chain', () => {
  const source = parseAbml('CH1(2:7)-CL(7:2,3){0,1}|H(3:7){1}').molecule;
  expect(serializeAbml(deleteAbmlDomain(source, { chain: 1, index: 0 }))).toBe('CH1(2:7)-CL(7:2)');
  const copied = copyAbmlChain(source, 0);
  expect(copied.chains[2]?.domains[1]).toMatchObject({ partners: [8], disulfides: [] });
});

// docs/abml-grammar.md#二硫键校验和编辑
test.each([['', '', 0], ['-CH4', '', 0], ['-CH4', '-CH4', 1]])(
  'retains CH2 pairing and keeps a bond only with CH4 on both chains (%s / %s)', (a, b, count) => {
    const molecule = parseAbml(`X(1:2){1}${a}|CH2(2:1){1}${b}`).molecule;
    const edited = setAbmlDomainType(molecule, { chain: 0, index: 0 }, 'CH2');
    expect(edited.chains[0]?.domains[0]).toMatchObject({ type: 'CH2', partners: [2], disulfides: count ? [count] : [] });
    expect(edited.chains[1]?.domains[0]).toMatchObject({ partners: [1], disulfides: count ? [count] : [] });
  },
);

test('copy leaves a legacy CH2 pair in the original chain without reproducing it', () => {
  const { molecule } = parseAbml('CH2(1:2)-CH2(2:1)');
  expect(serializeAbml(copyAbmlChain(molecule, 0))).toBe('CH2(1:2)-CH2(2:1)|CH2(3)-CH2(4)');
});

test('autopair does not guess among multiple candidates', () => {
  const input = 'VH.a(1)|VL.a(2)|VL.a(3)|VHH.b(4)';
  expect(serializeAbml(autoPairAbml(parseAbml(input).molecule))).toBe(input);
  expect(serializeAbml(autoPairAbml(parseAbml('VH.a(1)|VL.a(2)').molecule))).toBe('VH.a(1:2)|VL.a(2:1)');
  expect(serializeAbml(autoPairAbml(parseAbml('VH.a(1)|VL.ab(2)').molecule))).toBe('VH.a(1:2)|VL.ab(2:1)');
  expect(serializeAbml(autoPairAbml(parseAbml('VH.a(1)|VL.a(2)|VH.b(3:2)').molecule))).toBe('VH.a(1)|VL.a(2)|VH.b(3:2)');
  expect(serializeAbml(autoPairAbml(parseAbml('H(1)-CH2(2)-CH3(3)|H(4)-CH2(5)-CH3(6)').molecule, true)))
    .toBe('H(1:4)-CH2(2)-CH3(3:6)|H(4:1)-CH2(5)-CH3(6:3)');
});

test('deleting the final domain clears its sequence', () => {
  const { molecule } = parseAbml('VHH(1)\nASEQ(1)=ACDE;');
  expect(serializeAbml(deleteAbmlDomain(molecule, { chain: 0, index: 0 }))).toBe('');
});

test('mutually exclusive presets replace each other', () => {
  const check = (from: string, to: string, text: string, expected: RegExp) => {
    const result = setAbmlPreset(setAbmlPreset(first(text), preset(from), true), preset(to), true);
    const output = serializeAbml({ chains: [{ domains: [result], span: { start: 0, end: 0 } }], sequences: [] });
    expect(output).toMatch(expected);
    expect(validateAbml(parseAbml(output).molecule).filter(({ severity }) => severity === 'error')).toEqual([]);
    expect(hasAbmlPreset(result, preset(from))).toBe(false);
    expect(hasAbmlPreset(result, preset(to))).toBe(true);
  };
  check('KIH-knob', 'KIH-hole', 'CH3(1)', /^CH3@\(1\)\[NOTE:KIH-hole\]$/);
  check('charge-positive', 'charge-negative', 'CH3(1)', /^CH3_\(1\)/);
  check('LALA', 'LALAPG', 'CH2(1)', /^CH2\*\(1\)\[MOD:NOFCGR,NOTE:LALAPG\]$/);
  check('N297A', 'N297G', 'CH2(1)', /^CH2!\(1\)\[NOTE:N297G\]$/);
});

test.each(ABML_PRESETS)('$id exports its declared MOD term and keeps its portable note', entry => {
  const applied = setAbmlPreset(first(`${entry.domain}(1)`), entry, true);
  const molecule = parseAbml(render(applied), { strict: true }).molecule;
  expect(validateAbml(molecule)).toEqual([]);
  const mod = entry.term ? `MOD:${entry.term},` : '';
  expect(serializePortableAbml(molecule)).toBe(`${entry.domain}${entry.flag}(1)[${mod}NOTE:${entry.id}]`);
  expect(render(setAbmlPreset(applied, entry, false))).toBe(`${entry.domain}(1)`);
});

test('removing a preset never edits hand-written notes with the same words', () => {
  const rf = preset('RF');
  const domain = first('CH3*(1)[NOTE:my text; RF]');
  expect(hasAbmlPreset(domain, rf)).toBe(false);
  expect(setAbmlPreset(domain, rf, false)).toBe(domain);
  const added = setAbmlPreset(domain, rf, true);
  expect(hasAbmlPreset(added, rf)).toBe(true);
  expect(serializeAbml({ chains: [{ domains: [setAbmlPreset(added, rf, false)], span: { start: 0, end: 0 } }], sequences: [] })).toBe('CH3*(1)[NOTE:my text; RF]');
});

test('split fragments share type and specificity edits and a lone fragment can be cleared', () => {
  const { molecule } = parseAbml("VL'1.a(1)-X(2)-VL'2.a(1)");
  const retyped = updateAbmlDomainGroup(molecule, { chain: 0, index: 0 }, (domain) => ({ ...domain, type: 'VH', specificity: 'b' }));
  expect(serializeAbml(retyped)).toBe("VH'1.b(1)-X(2)-VH'2.b(1)");
  expect(validateAbml(retyped).filter(({ severity }) => severity === 'error')).toEqual([]);
  const single = updateAbmlDomainGroup(molecule, { chain: 0, index: 1 }, (domain) => ({ ...domain, type: 'L' }));
  expect(serializeAbml(single)).toBe("VL'1.a(1)-L(2)-VL'2.a(1)");
  expect(isIsolatedAbmlSplit(molecule, { chain: 0, index: 0 })).toBe(false);
  expect(clearAbmlSplit(molecule, { chain: 0, index: 0 })).toBe(molecule);
  const lone = deleteAbmlDomain(molecule, { chain: 0, index: 2 });
  expect(isIsolatedAbmlSplit(lone, { chain: 0, index: 0 })).toBe(true);
  expect(serializeAbml(clearAbmlSplit(lone, { chain: 0, index: 0 }))).toBe('VL.a(1)-X(2)');
});

test('normalizes manual sequence input and enforces the supported residue alphabet and length', () => {
  expect(normalizeDomainAseq(' acde\tfg hik\nlmnpqrstvwybxzjuo ')).toBe('ACDEFGHIKLMNPQRSTVWYBXZJUO');
  expect(normalizeDomainAseq('a'.repeat(2500))).toBe('A'.repeat(2500));
  for (const invalid of ['', '  ', 'A-C', 'A*C', 'AC3', 'ß', 'A'.repeat(2501)]) expect(() => normalizeDomainAseq(invalid)).toThrow();
});

test('batch ASEQ replaces sequences in place, allocates only target IDs, and preserves unrelated annotations', () => {
  const { molecule } = parseAbml('VH(2:6){1}[LENGTH:3,NOTE:Manual]-L-X|CH3(6:2){1}[NOTE:Keep this]\nASEQ(2)=ACD; ASEQ(6)=DEF;');
  const result = setDomainAseq(molecule, [{ chain: 0, index: 0 }, { chain: 0, index: 1 }, { chain: 1, index: 0 }, { chain: 0, index: 1 }], 'g s');
  expect(result.domainIds).toEqual([2, 7, 6]);
  expect(serializeAbml(result.molecule)).toBe('VH(2:6){1}[LENGTH:2,NOTE:Manual]-L(7)[LENGTH:2]-X|CH3(6:2){1}[NOTE:Keep this]');
  expect(result.molecule.sequences.map(r=>[r.kind,r.id,r.value])).toEqual([['ASEQ', 2, 'GS'], ['ASEQ', 6, 'GS'], ['ASEQ', 7, 'GS']]);
  expect(molecule.sequences.map(({ value }) => value)).toEqual(['ACD', 'DEF']);
});

test('a direct sequence edit removes stale managed flags', () => {
  const molecule = projectFixture('CH2!(1)[NOTE:N297A]|VH(2)\nASEQ(1)=AST; ASEQ(2)=AST;', { 1: { presets: { N297A: true } } });
  const edited = setDomainAseq(molecule, [{ chain: 0, index: 0 }, { chain: 1, index: 0 }], 'NST').molecule;
  expect(serializeAbml(edited)).toBe('CH2(1)|VH(2)');
  expect(edited.sequences.map(r=>[r.kind,r.id,r.value])).toEqual([['ASEQ', 1, 'NST'], ['ASEQ', 2, 'NST']]);
});

test('editing a CH3 tail clears K447del when the verified adjacent glycine changes', () => {
  const molecule = projectFixture('CH3*(1)[MOD:OTHER,NOTE:K447del]\nASEQ(1)=PG;', { 1: { presets: { K447del: true } } });
  const numbering = new Map([[1, {
    scheme: 'EU' as const, aseq_sha256: 'fixture', reference_sha256: 'fixture', reference: 'P01857',
    unnumbered: 1, residues: [{ eu: 446, domain_position: 2, observed: 'G', reference: 'G' }],
    substitutions: [], deletions: [{ eu: 447, reference: 'K', name: 'K447del' }],
  }]]);
  const target = [{ chain: 0, index: 0 }];
  const retained = setDomainAseq(molecule, target, 'SG', numbering).molecule;
  const removed = setDomainAseq(molecule, target, 'PA', numbering).molecule;
  expect(serializeAbml(retained)).toContain('NOTE:K447del');
  expect(serializeAbml(removed)).not.toContain('NOTE:K447del');
});

test('changing domain type removes incompatible records and reciprocal bonds', () => {
  const { molecule } = parseAbml('VH.a(1:2){1}[ANTI:A][LENGTH:3]|VL.a(2:1){1}\nASEQ(1)=ACD; ASEQ(2)=GCG;');
  const edited = setAbmlDomainType(molecule, { chain: 0, index: 0 }, 'CH3');
  expect(serializeAbml(edited)).toBe('CH3(1)|VL.a(2)');
  expect(edited.sequences.map(r=>[r.kind,r.id,r.value])).toEqual([['ASEQ', 2, 'GCG']]);
});

test('resaving an unchanged explicit sequence preserves its edit baseline', () => {
  const molecule = projectFixture('VH(1)\nASEQ(1)=ACD;', { 1: { frEdit: { mode: 'aseq', from: 'G', index: 1, signature: 'ACD', bond: false, annotation: false } } });
  const saved = setDomainAseq(molecule, [{ chain: 0, index: 0 }], 'ac\nd');
  expect(serializeAbml(saved.molecule)).toBe(serializeAbml(molecule));
  expect(saved.molecule.chains[0]?.domains[0]?.metadata).toEqual(molecule.chains[0]?.domains[0]?.metadata);
});

test('invalid batch targets, DSEQ conflicts, and shared split IDs cannot partially edit a molecule', () => {
  const { molecule } = parseAbml("X-L(1)-VH'1(2)-VH'2(2)-C\nDSEQ(1)=ATG; ASEQ(2)=ACD;");
  const original = serializeAbml(molecule);
  const editAlongsideFirst = (index: number) => setDomainAseq(molecule, [{ chain: 0, index: 0 }, { chain: 0, index }], 'GG');
  expect(() => editAlongsideFirst(1)).toThrow('DSEQ(1)');
  expect(() => editAlongsideFirst(2)).toThrow(/split domains/i);
  expect(() => editAlongsideFirst(4)).toThrow(/chemical crosslinker/i);
  expect(() => editAlongsideFirst(9)).toThrow(/no domain/i);
  expect(serializeAbml(molecule)).toBe(original);
});

test('new linkers are immediately exported and their canvas boxes stay compact after a length edit', () => {
  const { molecule } = parseAbml('X(10)-X(11)|X(12)-X(13)\nASEQ(10)=AC; ASEQ(11)=DE; ASEQ(12)=AC; ASEQ(13)=DE;');
  const targets = [{ chain: 0, index: 0 }, { chain: 1, index: 0 }];
  const { molecule: withLinker, inserted } = insertAbmlDomains(molecule, targets, 'L', 'after');
  expect(inserted).toEqual([{ chain: 0, index: 1, id: 14 }, { chain: 1, index: 1, id: 15 }]);
  expect(validateAbml(withLinker)).toEqual([]);
  expect(exportChainsFasta(assembleChains(withLinker))).toBe(`>chain_1\nAC${DEFAULT_LINKER_SEQUENCE}DE\n>chain_2\nAC${DEFAULT_LINKER_SEQUENCE}DE\n`);
  const edited = setDomainAseq(withLinker, [inserted[0]!], 'SS').molecule;
  expect(layoutAbml(edited).nodes.find(({ key }) => key === 'c0d1')).toMatchObject({ width: 18, height: 12 });
  expect(layoutAbml(withLinker).nodes.find(({ key }) => key === 'c0d1')).toMatchObject({ width: 18, height: 12 });
  expect(serializeAbml(edited)).toContain('L(14)[LENGTH:2]');
  expect(groupChainSequences(assembleChains(edited))).toHaveLength(2);
  expect(groupChainSequences(assembleChains(setDomainAseq(edited, inserted, 'SS').molecule))).toHaveLength(1);
  const standalone = insertAbmlDomains(molecule, [], 'L', 'chain');
  expect(standalone.inserted).toEqual([{ chain: 2, index: 0, id: 14 }]);
  expect(assembleChains(standalone.molecule)[2]?.sequence).toBe(DEFAULT_LINKER_SEQUENCE);
});

test('ordinary insertions inherit unambiguous per-chain metadata and use final addresses', () => {
  const molecule = projectFixture('VH-CH1(3)-H|VL(4)', { 3: { subclass: 'IgG4' }, 4: { lightType: 'lambda' } });
  const targets = [{ chain: 0, index: 2 }, { chain: 0, index: 0 }];
  const heavy = insertAbmlDomains(molecule, targets, 'CH2', 'before');
  expect(heavy.inserted).toEqual([{ chain: 0, index: 3, id: 5 }, { chain: 0, index: 0, id: 6 }]);
  expect(getDomainSubclass(heavy.molecule.chains[0]!.domains[3]!)).toBe('IgG4');
  const light = insertAbmlDomains(heavy.molecule, [{ chain: 1, index: 0 }], 'CL', 'after');
  expect(getDomainLightType(light.molecule.chains[1]!.domains[1]!)).toBe('lambda');
  expect(assembleChains(light.molecule)[1]?.segments[1]?.origin).toBe('reference');
  const unknown = insertAbmlDomains(molecule, [], 'X', 'chain');
  expect(assembleChains(unknown.molecule)[2]?.segments[0]?.sequence).toBeNull();
});

test('identical full sequences still group for export with incompatible edit addresses', () => {
  const { molecule } = parseAbml('X(1)-X(2)|X(3)-X(4)\nASEQ(1)=A; ASEQ(2)=CDE; ASEQ(3)=AC; ASEQ(4)=DE;');
  const groups = groupChainSequences(assembleChains(molecule));
  expect(groups).toHaveLength(1);
  expect(haveMatchingChainDomainStructure(groups[0]!.chains)).toBe(false);
});

test('batch removal uses original addresses and preserves shared records and unrelated disulfides', () => {
  const { molecule } = parseAbml("VH'1(1)-L(2)-VH'2(1)|X(3:2,4){1,2}|X(4:3){2}\nASEQ(1)=AC; ASEQ(2)=GS;");
  const firstRemoval = deleteAbmlDomains(molecule, [{ chain: 0, index: 0 }, { chain: 0, index: 1 }]);
  expect(serializeAbml(firstRemoval)).toBe("VH'2(1)|X(3:4){2}|X(4:3){2}");
  expect(firstRemoval.sequences.map(r=>[r.kind,r.id,r.value])).toEqual([['ASEQ', 1, 'AC']]);
  expect(serializeAbml(deleteAbmlDomains(firstRemoval, [{ chain: 0, index: 0 }, { chain: 1, index: 0 }]))).toBe('X(4)');
});

test.each(['CH4', 'CH5', 'CHS'] as const)('does not inherit an IgG subclass on inserted %s', type => {
  const typed = projectFixture('CH3(1)', { 1: { subclass: 'IgG1' } });
  const { molecule } = insertAbmlDomains(typed, [{ chain: 0, index: 0 }], type, 'after');
  expect(getDomainSubclass(molecule.chains[0]!.domains[1]!)).toBeNull();
});

test.each(['>', '@', '+', '_', '*[NOTE:S354C]', '*[NOTE:Y349C]'])('copies an asymmetric Fc (%s) without creating a homodimer', flag => {
  const source = flag.startsWith('*') ? `CH3*(3)${flag.slice(1)}` : `CH3${flag}(3)`;
  const copied = copyAbmlChain(parseAbml(`H(1)-CH2(2)-${source}`).molecule, 0);
  expect(copied.chains[1]?.domains.map(({ partners }) => partners)).toEqual([[], [], []]);
  expect(copied.chains[0]?.domains.map(({ partners }) => partners)).toEqual([[], [], []]);
});

test.each([['IgG1', 'H(3:4){1}'], ['IgG4', 'CH1(2:4){1}']] as const)('auto-pairs Fab cysteines on the %s endpoint', (subclass, expected) => {
  const molecule = projectFixture('VH(1)-CH1(2)-H(3)|CL(4)', { 2: { subclass } });
  const output = serializeAbml(autoPairAbml(molecule, true));
  expect(output).toContain(expected);
  expect(summarizeAbml(parseAbml(output).molecule).disulfideCount).toBe(1);
});

// docs/abml-grammar.md#特异性抗原标注
test('groups ANTI by code and resolves shared light-chain labels from all named codes', () => {
  const molecule = parseAbml('VH.a[ANTI:PD-1,NOTE:keep]-X.a|VHH.b[ANTI:VEGF]|VL.ab|VL.bc').molecule;
  expect(collectSpecificityAntigens(molecule)).toEqual([
    { specificity: 'a', antigen: 'PD-1', slot: 0 },
    { specificity: 'ab', inferred: 'PD-1/VEGF', slot: 2 },
    { specificity: 'b', antigen: 'VEGF', slot: 1 },
    { specificity: 'bc', slot: 3 },
  ]);
  const updated = setSpecificityAntigen(molecule, 'a', '  受体A  ');
  expect(serializeAbml(updated)).toBe('VH.a[ANTI:受体A,NOTE:keep]-X.a[ANTI:受体A]|VHH.b[ANTI:VEGF]|VL.ab|VL.bc');
  const shared = setSpecificityAntigen(updated, 'ab', 'Explicit');
  expect(collectSpecificityAntigens(shared)[1]).toEqual({ specificity: 'ab', antigen: 'Explicit', slot: 2 });
  expect(serializeAbml(setSpecificityAntigen(shared, 'a', ''))).toBe('VH.a[NOTE:keep]-X.a|VHH.b[ANTI:VEGF]|VL.ab[ANTI:Explicit]|VL.bc');
  for (const invalid of ['bad,name', 'bad]name']) expect(() => setSpecificityAntigen(molecule, 'a', invalid)).toThrow();
});

test.each(['ZW1-A', 'ZW1-B', 'EW-RVT-A', 'EW-RVT-B', 'RF'])('copying a chain with %s does not invent a symmetric Fc pair', (id) => {
  const molecule = parseAbml('H(1)-CH2(2)-CH3(3)').molecule;
  const domains = molecule.chains[0]!.domains.map(domain => domain.type === 'CH3' ? setAbmlPreset(domain, preset(id), true) : domain);
  const copy = copyAbmlChain({ ...molecule, chains: [{ ...molecule.chains[0]!, domains }] }, 0);
  expect(copy.chains[1]?.domains.map(({ partners }) => partners)).toEqual([[], [], []]);
  expect(copy.chains[0]?.domains.map(({ partners }) => partners)).toEqual([[], [], []]);
});

test.each(['IgG2', 'IgG3'] as const)('keeps %s declarations without assigning automatic pairs', subclass => {
  const model = projectFixture('H(1:4){4}-CH2(2)-CH3(3)|H(4:1){4}-CH2(5)-CH3(6)', { 2: { subclass }, 5: { subclass } });
  expect(serializeAbml(autoPairAbml(model, true))).toBe(serializeAbml(model));
});
