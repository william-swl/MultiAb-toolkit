import { expect, test } from 'vitest';
import { ABML_PRESETS, autoPairAbml, copyAbmlChain, deleteAbmlDomain, hasAbmlPreset, parseAbml, serializeAbml, setAbmlPair, setAbmlPreset, validateAbml } from '@multiab/core';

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
