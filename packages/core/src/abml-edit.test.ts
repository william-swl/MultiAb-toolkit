import { expect, test } from 'vitest';
import { ABML_PRESETS, autoPairAbml, clearAbmlSplit, copyAbmlChain, deleteAbmlDomain, hasAbmlPreset, isIsolatedAbmlSplit, parseAbml, serializeAbml, setAbmlPair, setAbmlPreset, updateAbmlDomainGroup, validateAbml, visibleAbmlComments } from '@multiab/core';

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
  return serializeAbml({ adc: false, chains: [{ domains: [domain], span: domain.span }], sequences: [] });
}

test('Fc presets survive text round trips and removing one preserves the other and unrelated annotations', () => {
  const yte = preset('YTE');
  const lala = preset('LALAPG');
  const original = first('CH2[NOTE:Unrelated annotation]');
  const withBoth = setAbmlPreset(setAbmlPreset(original, yte, true), lala, true);
  const decoded = first(render(withBoth));
  expect(hasAbmlPreset(decoded, yte)).toBe(true);
  expect(hasAbmlPreset(decoded, lala)).toBe(true);
  const withoutYte = setAbmlPreset(decoded, yte, false);
  expect(render(withoutYte)).not.toContain('ENHANCEFCRN');
  expect(render(withoutYte)).toContain('NOFCGR');
  expect(render(withoutYte)).toContain('Unrelated annotation');
  expect(render(setAbmlPreset(first(render(withoutYte)), lala, false))).toBe(render(original));
});

test('removing a preset preserves a preexisting manual flag and earlier MOD', () => {
  const original = first('CH2*[MOD:ENHANCEFCRN][NOTE:Manual flag]');
  const yte = preset('YTE');
  const modified = setAbmlPreset(original, yte, true);
  expect(render(setAbmlPreset(first(render(modified)), yte, false))).toBe(render(original));
});

test('preset ownership transfers between edited notes by exact marker token', () => {
  const yte = preset('YTE');
  const lala = preset('LALAPG');
  const input = first('CH2*[MOD:ENHANCEFCRN,NOTE:before; YTE; @MultiAb:flag; @MultiAb:custom; after][MOD:NOFCGR,NOTE:LALAPG; @MultiAb:preset label;  @MultiAb:preset ; more]');
  const notes = (domain: ReturnType<typeof first>) => visibleAbmlComments(domain).filter(({ key }) => key === 'NOTE').map(({ value }) => value);
  expect(notes(input)).toEqual(['before; YTE; @MultiAb:custom; after', 'LALAPG; @MultiAb:preset label; more']);
  const withoutYte = setAbmlPreset(input, yte, false);
  expect(render(withoutYte)).toBe('CH2*[NOTE:before; @MultiAb:custom; after][MOD:NOFCGR,NOTE:LALAPG; @MultiAb:preset label;  @MultiAb:flag ; more]');
  expect(render(setAbmlPreset(first(render(withoutYte)), lala, false))).toBe('CH2[NOTE:before; @MultiAb:custom; after][NOTE:@MultiAb:preset label; more]');
});

test.each(['manual; @MultiAb:flag', 'N297A; @MultiAb:flag; N297G', 'N297A; @MultiAb:flag; @MultiAb:preset', 'N297A; @MultiAb:flag suffix'])('preserves unrecognized or ambiguous marker-like notes: %s', (note) => {
  const domain = first(`CH2![NOTE:${note}]`);
  expect(visibleAbmlComments(domain)).toEqual(domain.commentGroups.flat());
  expect(hasAbmlPreset(domain, preset('N297A'))).toBe(false);
  expect(setAbmlPreset(domain, preset('N297A'), false)).toBe(domain);
});

test('preset removal keeps an extra matching MOD annotation in the managed group', () => {
  const yte = preset('YTE');
  const input = first('CH2*[MOD:ENHANCEFCRN,MOD:ENHANCEFCRN,NOTE:YTE; @MultiAb:flag]');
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
  expect(copied.chains[1]?.domains[3]).toMatchObject({ disulfides: [2], partners: [3] });
});

test('deleting the last occurrence of a domain removes its references and sequence', () => {
  const { molecule } = parseAbml('VH(1:2)|VL(2:1)\nASEQ(1)=ACDE;');
  expect(serializeAbml(deleteAbmlDomain(molecule, { chain: 0, index: 0 }))).toBe('VL(2)');
});

test('autopair does not guess among multiple candidates', () => {
  const input = 'VH.a(1)|VL.a(2)|VL.a(3)|VHH.b(4)';
  expect(serializeAbml(autoPairAbml(parseAbml(input).molecule))).toBe(input);
  expect(serializeAbml(autoPairAbml(parseAbml('VH.a(1)|VL.a(2)').molecule))).toBe('VH.a(1:2)|VL.a(2:1)');
});

test('deleting the final domain clears ADC and its sequence', () => {
  const { molecule } = parseAbml('VHH(1)|[ADC]\nASEQ(1)=ACDE;');
  expect(serializeAbml(deleteAbmlDomain(molecule, { chain: 0, index: 0 }))).toBe('');
});

test('mutually exclusive presets replace each other', () => {
  const check = (from: string, to: string, text: string, expected: RegExp) => {
    const result = setAbmlPreset(setAbmlPreset(first(text), preset(from), true), preset(to), true);
    const output = serializeAbml({ chains: [{ domains: [result], span: { start: 0, end: 0 } }], adc: false, sequences: [] });
    expect(output).toMatch(expected);
    expect(validateAbml(parseAbml(output).molecule).filter(({ severity }) => severity === 'error')).toEqual([]);
    expect(hasAbmlPreset(result, preset(from))).toBe(false);
    expect(hasAbmlPreset(result, preset(to))).toBe(true);
  };
  check('KIH-knob', 'KIH-hole', 'CH3(1)', /^CH3@\(1\)\[NOTE:KIH-hole; @MultiAb:flag\]$/);
  check('charge-positive', 'charge-negative', 'CH3(1)', /^CH3_\(1\)/);
  check('LALA', 'LALAPG', 'CH2(1)', /^CH2\*\(1\)\[MOD:NOFCGR,NOTE:LALAPG; @MultiAb:flag\]$/);
  check('N297A', 'N297G', 'CH2(1)', /^CH2!\(1\)\[NOTE:N297G; @MultiAb:flag\]$/);
});

test('removing a preset never edits hand-written notes with the same words', () => {
  const rf = preset('RF');
  const domain = first('CH3*(1)[NOTE:my text; RF]');
  expect(hasAbmlPreset(domain, rf)).toBe(false);
  expect(setAbmlPreset(domain, rf, false)).toBe(domain);
  const added = setAbmlPreset(domain, rf, true);
  expect(hasAbmlPreset(added, rf)).toBe(true);
  expect(serializeAbml({ chains: [{ domains: [setAbmlPreset(added, rf, false)], span: { start: 0, end: 0 } }], adc: false, sequences: [] })).toBe('CH3*(1)[NOTE:my text; RF]');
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
