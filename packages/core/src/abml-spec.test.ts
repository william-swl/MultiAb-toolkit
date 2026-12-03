import { expect, test } from 'vitest';
import { parseAbml, serializeAbml, serializePortableAbml, validateAbml } from '@multiab/core';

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
