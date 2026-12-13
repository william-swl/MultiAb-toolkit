import { expect, test } from 'vitest';
import { parseAbml, serializeAbml, serializeMinimalAbml, serializePortableAbml, validateAbml } from '@multiab/core';

const numbered = 'VL(1)-CL(2)|VH(3)-CH1(4)-H(5)-CH2(6)-CH3(7)|VL(8)-CL(9)|VH(10)-CH1(11)-H(12)-CH2(13)-CH3(14)';
const paired = 'VL(1:3)-CL(2:4)|VH(3:1)-CH1(4:2)-H(5:12)-CH2(6:13)-CH3(7:14)|VL(8:10)-CL(9:11)|VH(10:8)-CH1(11:9)-H(12:5)-CH2(13:6)-CH3(14:7)';
const bonded = 'VL(1:3)-CL(2:4){1}|VH(3:1)-CH1(4:2){1}-H(5:12){2}-CH2(6:13)-CH3(7:14)|VL(8:10)-CL(9:11){1}|VH(10:8)-CH1(11:9){1}-H(12:5){2}-CH2(13:6)-CH3(14:7)';
const kih = 'VL.a(1:3)-CL+(2:4){1}|VH.a(3:1)-CH1_(4:2){1}-H(5:12){2}-CH2(6:13)-CH3>(7:14)|VL.b(8:10)-CL_(9:11){1}|VH.b(10:8)-CH1+(11:9){1}-H(12:5){2}-CH2(13:6)-CH3@(14:7)';

const examples = [
  ['§5', 'VL-CL|VH-CH1-H-CH2-CH3'], ['§6', numbered], ['§6', paired], ['§6', 'J(81:8,80)'],
  ['§7', bonded], ['§7', 'J(81:8,80){1,1}'], ['§8', 'VL.a'], ['§8', 'VL.b'], ['§8', 'VL.ab'],
  ['§9', 'L(5)'], ['§9', 'L(5:10)'], ['§9', 'L(5:10){1}'], ['§9', 'L[LENGTH:20]'], ['§9', 'L(5:10){1}[LENGTH:15]'],
  ['§12', 'CH3>(7:14)'], ['§12', 'CH3@(14:7)'], ['§12', 'VL*.a'], ['§12', kih],
  ['§12', 'CH2*[MOD:ENHANCEFCRN]'],
  ['§13 corrected', "VL'1(1)-L(2)-X(3)-L(4)-VL'2(1)-CL(5)"],
  ['§14', 'VL.a(1:3)[ANTI:CD3]'], ['§14', 'VL*.a(1:3)[ANTI:CD3,MOD:PI]'], ['§14', 'VL*.a(1:3)[ANTI:CD3][MOD:PI]'],
  ['§15', 'VH(1)\nASEQ(1)=ACDEFGHIK;'],
] as const;

test.each(examples)('%s example parses and retains normalized text: %s', (_, input) => {
  const parsed = parseAbml(input, { strict: true });
  expect(parsed.diagnostics).toEqual([]);
  const serialized = serializeAbml(parsed.molecule);
  const reparsed = parseAbml(serialized, { strict: true });
  expect(reparsed.diagnostics).toEqual([]);
  expect(serializeAbml(reparsed.molecule)).toBe(serialized);
  expect(validateAbml(reparsed.molecule).map(({ code }) => code)).toEqual(validateAbml(parsed.molecule).map(({ code }) => code));
});

test.each([numbered, paired, bonded, kih, 'VH-L[LENGTH:15]-VL|CH4-CHS|J', 'VH.ab(1:2)|VL.bc(2:1)'])(
  'accepts conventional topology without diagnostics: %s', source => {
    expect(validateAbml(parseAbml(source).molecule)).toEqual([]);
  },
);

test('rejects ASEQ on a chemical crosslinker and accepts it on a peptide linker', () => {
  const { molecule } = parseAbml('C(1)[TYPE:SMCC]|L(2)\nASEQ(1)=AC;ASEQ(2)=GS;');
  expect(validateAbml(molecule)).toEqual([expect.objectContaining({ code: 'chemical-linker-aseq', severity: 'error' })]);
});

test.each([
  ['CH3-CH2', 'unusual-domain-order'], ['CL-VL', 'unusual-domain-order'], ['CH1-VH', 'unusual-domain-order'],
  ['CHS-X', 'unusual-domain-order'], ['CL-J-CH1', 'unusual-domain-order'],
  ['VH-VL', 'zero-length-fv-linker'], ['VL-VH', 'zero-length-fv-linker'],
  ['VHH(1:2)|VL(2:1)', 'unusual-domain-pair'], ['VHH(1:2)|VH(2:1)', 'unusual-domain-pair'],
  ['L(1:2)|VH(2:1)', 'unusual-domain-pair'], ['C(1:2)|X(2:1)', 'unusual-domain-pair'],
  ['CH3>(1:2)|CH3>(2:1)', 'incompatible-interface'], ['CH3@(1:2)|CH3@(2:1)', 'incompatible-interface'],
  ['CL+(1:2)|CH1+(2:1)', 'incompatible-interface'], ['CL_(1:2)|CH1_(2:1)', 'incompatible-interface'],
  ['VH.a(1:2)|VL.b(2:1)', 'fv-specificity-mismatch'],
  ['CH1(1:2,3)|CL(2:1)|CL(3:1)', 'multiple-domain-partners'],
  ['CH3(1:2,3)|CH3(2:1)|CH3(3:1)', 'multiple-domain-partners'],
])('keeps %s editable and emits a %s warning', (source, code) => {
  expect(validateAbml(parseAbml(source).molecule)).toEqual([expect.objectContaining({ code, severity: 'warning' })]);
});

test('§12 example with the retired pseudo-chain retains its recoverable structure', () => {
  const { molecule, diagnostics } = parseAbml(`${bonded}|[ADC]`, { strict: true });
  expect(diagnostics.map(({ code }) => code)).toEqual(['retired-adc']);
  expect(validateAbml(molecule)).toEqual([]);
  expect(serializeAbml(molecule)).toBe(bonded);
});

test.each(['DISULFIDE', 'NOGLYCOS', 'NOFCGR', 'OTHER'])(
  'round-trips the explicit %s term independently of an attached note', term => {
    const source = `CH2*[MOD:${term},NOTE:Example annotation]`;
    const { molecule, diagnostics } = parseAbml(source, { strict: true });
    expect(diagnostics).toEqual([]);
    expect(validateAbml(molecule)).toEqual([]);
    expect(serializePortableAbml(molecule)).toBe(source);
  },
);
test('validates class-specific CH3 glycan edits and CH2 bonds', () => {
  const extended = parseAbml('CH2(1:3){1}-CH3!-CH4|CH2(3:1){1}-CH3!-CH4').molecule;
  expect(validateAbml(extended)).toEqual([]);
  const igg = parseAbml('CH2(1:3){1}-CH3!|CH2(3:1){1}-CH3').molecule;
  expect(validateAbml(igg).map(issue => issue.code)).toEqual(expect.arrayContaining(['invalid-glycan-modifier', 'unusual-domain-pair']));
});

// docs/abml-grammar.md#二硫键校验和编辑
test('uses the value in each partner slot, including implicit zero and one-way declarations', () => {
  expect(validateAbml(parseAbml('CH1(2:7)|CL(7:2,3){0,1}|H(3)').molecule).map(({ code }) => code))
    .toEqual(['one-way-pair']);
  expect(validateAbml(parseAbml('H(1:2){2}|H(2:1)').molecule).map(({ code }) => code))
    .toEqual(['conflicting-disulfides']);
});

test('rejects missing bond references, invalid specificity and zero lengths', () => {
  expect(parseAbml('VH{1}').diagnostics.some(issue => issue.severity === 'error')).toBe(true);
  expect(validateAbml(parseAbml('H.a(1)[LENGTH:0]').molecule).map(issue => issue.code)).toEqual(expect.arrayContaining(['invalid-length', 'invalid-specificity']));
  expect(validateAbml(parseAbml('C(1)\nDSEQ(1)=AAA;').molecule).some(issue => issue.severity === 'error')).toBe(true);
  expect(validateAbml(parseAbml('VH(1)[LENGTH:4]\nASEQ(1)=AAA;').molecule)).toContainEqual(expect.objectContaining({ code: 'aseqlength-mismatch', severity: 'warning' }));
});
// docs/abml-grammar.md#tidy-与-mini
test('Mini preserves split IDs, partner counts, specificity and modifiers in sequential order', () => {
  const source = "VH.a(20:44)-CH1(30:55){1}[NOTE:keep]-CH2!|VL.a(44:20)-CL(55:30){1}|VHH'1.b(70)[LENGTH:2]-L(71)[LENGTH:3]-VHH'2.b(70)[LENGTH:2]\nASEQ(70)=ACDE;DSEQ(20)=GCT;";
  const { molecule } = parseAbml(source);
  const mini = serializeMinimalAbml(molecule);
  expect(mini).toBe("VH.a(1:4)-CH1(2:5){1}-CH2!(3)|VL.a(4:1)-CL(5:2){1}|VHH'1.b(6)-L(7)-VHH'2.b(6)");
  expect(serializeAbml(molecule)).toContain('[NOTE:keep]');
  expect(molecule.sequences).toHaveLength(2);
});

test('allows ! on IgM/IgE-style CH1–CH4 and warns, rather than rejects, on a possible non-IgG glycan domain', () => {
  const issues = (text: string) => validateAbml(parseAbml(text).molecule).filter(({ code }) => code === 'invalid-glycan-modifier');
  expect(issues('CH1!-CH2!-CH3!-CH4!')).toEqual([]);
  expect(issues('H!-CH2-CH3')).toEqual([expect.objectContaining({ severity: 'warning' })]);
  expect(issues('VH!')).toEqual([expect.objectContaining({ severity: 'error' })]);
});
