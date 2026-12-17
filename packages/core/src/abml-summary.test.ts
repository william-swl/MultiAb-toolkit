import { describe, expect, test } from 'vitest';
import { formatValency, parseAbml, summarizeAbml } from '@multiab/core';

describe('AbML summary', () => {
  test('counts variable pairs, VHH sites and target labels separately', () => {
    const { molecule } = parseAbml('VH.a(1:2)[ANTI:target A]|VL.a(2:1)|VHH.bc[ANTI:target B]');
    const summary = summarizeAbml(molecule);
    expect(summary).toMatchObject({ chainCount: 3, domainCount: 3, valency: 2, specificityValency: { a: 1, b: 1, c: 1 } });
    expect(summary).not.toHaveProperty('payloadSites');
    expect(summary).not.toHaveProperty('nonspecificAdc');
    expect(summary.bindingSites.map(({ targets }) => targets)).toEqual([['target A'], ['target B']]);
  });

  test('leaves disjoint VH and VL specificities unresolved', () => {
    const { molecule } = parseAbml('VH.a(1:2)|VL.b(2:1)');
    expect(summarizeAbml(molecule)).toMatchObject({ bindingSites: [], valency: null, specificityValency: {},
      unresolvedVariableDomains: [{ id: 1 }, { id: 2 }] });
  });

  test('reports only the shared specificity of each common-light arm', () => {
    const { molecule } = parseAbml('VH.a(1:3)|VH.b(2:3)|VL.ab(3:1,2)');
    expect(summarizeAbml(molecule)).toMatchObject({ valency: 2, specificityValency: { a: 1, b: 1 } });
  });

  test('counts a multispecific Fv and labelled X domains, including ANTI-only domains', () => {
    const { molecule } = parseAbml('VH.ab(1:2)-X.b[TYPE:FUSION,ANTI:HER2]-X[ANTI:CD3]-X|VL.ab(2:1)');
    const summary = summarizeAbml(molecule);
    expect(summary).toMatchObject({ valency: 3, specificityValency: { a: 1, b: 2 }, unresolvedVariableDomains: [] });
    expect(summary.bindingSites.map(site => site.targets)).toEqual([[], ['HER2'], ['CD3']]);
  });

  test('counts duplicate declarations of a disulfide once and exposes conflicts', () => {
    const { molecule } = parseAbml('J(1:2,3){1,2}|H(2:1){1}|H(3:1){3}');
    expect(summarizeAbml(molecule)).toMatchObject({ disulfideCount: 1, conflictingDisulfidePairs: 1 });
  });

  // docs/abml-grammar.md#二硫键校验和编辑
  test.each([
    ['H(1:2){1}|H(2:1){0}', 0, 1],
    ['CH1(2:7)|H(3:7,10){1,2}|CL(7:2,3)|H(10:3){2}', 2, 1],
    ['CH1(2:7)|CL(7:2,3){0,1}|H(3)', 1, 0],
  ])('reports the declared bonds and conflicts for %s', (source, disulfideCount, conflictingDisulfidePairs) => {
    expect(summarizeAbml(parseAbml(source).molecule)).toMatchObject({ disulfideCount, conflictingDisulfidePairs });
  });

  test('does not guess the total valency of an ambiguous or implicit pairing', () => {
    const { molecule } = parseAbml('VH.a-VH.b|VL.a|VHH.c');
    expect(summarizeAbml(molecule)).toMatchObject({ valency: null, specificityValency: { c: 1 }, unresolvedVariableDomains: [{ type: 'VH' }, { type: 'VH' }, { type: 'VL' }] });
  });

  test('counts reciprocal common-light arms as inferred sites without adding physical copies', () => {
    const { molecule } = parseAbml('VL(3:2,1)-CL|VH.a(1:3)[ANTI:A]-CH1|VH.b(2:3)[ANTI:B]-CH1|VHH.c');
    const summary = summarizeAbml(molecule);
    expect(summary).toMatchObject({ chainCount: 4, domainCount: 7, valency: 3, inferredBindingSiteCount: 2, specificityValency: { a: 1, b: 1, c: 1 }, unresolvedVariableDomains: [] });
    expect(formatValency(summary)).toBe('1+1+1');
    expect(summary.commonLightReviews).toMatchObject([{ lightDomain: { id: 3 }, heavyDomains: [{ id: 1 }, { id: 2 }] }]);
    expect(summary.bindingSites.map(({ domains, inference, targets }) => [domains.map(({ id }) => id), inference, targets])).toEqual([
      [[1, 3], 'common-light', ['A']], [[2, 3], 'common-light', ['B']], [[undefined], null, []],
    ]);
  });

  test.each([
    'VH.a(1:3)|VH.b(2)|VL(3:1,2)',
    'VH.a(1:3)|VH.b(2:3,4)|VL(3:1,2)|VL(4:2)',
    'VH.a(1:3)-VL(3:1,2)|VH.b(2:3)',
  ])('leaves ambiguous or non-common-light fan-outs unresolved: %s', (source) => {
    const { molecule } = parseAbml(source);
    expect(summarizeAbml(molecule)).toMatchObject({ bindingSites: [], valency: null, inferredBindingSiteCount: 0, commonLightReviews: [] });
  });

  test('does not count a competing heavy arm alongside two qualifying common-light arms', () => {
    const { molecule } = parseAbml('VH.a(1:4)|VH.b(2:4)|VH.c(3:4,5)|VL(4:1,2,3)|VL(5:3)');
    expect(summarizeAbml(molecule)).toMatchObject({ valency: null, inferredBindingSiteCount: 2, specificityValency: { a: 1, b: 1 }, unresolvedVariableDomains: [{ id: 3 }, { id: 5 }] });
  });

  test('counts a split coalesced domain once but reports its parts', () => {
    const { molecule } = parseAbml("VHH'1.a(1)-X-VHH'2.a(1)");
    expect(summarizeAbml(molecule)).toMatchObject({ domainCount: 2, domainPartCount: 3, valency: 1 });
  });

  test.each([
    "VHH'1.a(1)",
    "VHH'1.a(1)-L-VHH'3.a(1)",
    "VHH'1.a(1)[LENGTH:2]-X-VHH'2.a(1)[LENGTH:2]\nASEQ(1)=ACD;",
  ])('leaves incomplete or unreconstructable binding domains unresolved: %s', (source) => {
    for (const [input, resolved] of [[source, 0], [source.replace(/\n|$/, '|VHH.b\n'), 1]] as const) {
      const summary = summarizeAbml(parseAbml(input).molecule);
      expect(summary.bindingSites).toHaveLength(resolved);
      expect(summary.valency).toBe(resolved);
      expect(summary.unresolvedVariableDomains.map(({ id }) => id)).toEqual([1]);
      expect(summary.specificityValency).toEqual(resolved ? { b: 1 } : {});
    }
  });
});


test.each([
  ['', '0'], ['VHH.a','1'], ['VHH.a|VHH.a','2'], ['VHH.b|VHH.a','1+1'],
  ['VHH.b|VHH.a|VHH.a','2+1'], ['VHH.b|VHH.a|VHH.b','1+2'],
  ['VHH.b|VHH.a|VHH.b|VHH.a','2+2'], ['VHH.c|VHH.a|VHH.b','1+1+1'],
  ['VHH.a|VHH.b|VHH','3'], ['VH.a(1:2)|VL.b(2:1)',null]
])('formats valency for %s', (input, expected) => {
  expect(formatValency(summarizeAbml(parseAbml(input!).molecule))).toBe(expected);
});
