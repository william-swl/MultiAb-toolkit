import { describe, expect, test } from 'vitest';
import { parseAbml, summarizeAbml } from '@multiab/core';

describe('AbML summary', () => {
  test('counts variable pairs, VHH sites, target labels and non-specific ADC separately', () => {
    const { molecule } = parseAbml('VH.a(1:2)[ANTI:target A]|VL.a(2:1)|VHH^.bc[ANTI:target B]|[ADC]');
    const summary = summarizeAbml(molecule);
    expect(summary).toMatchObject({ chainCount: 3, domainCount: 3, valency: 2, specificityValency: { a: 1, b: 1, c: 1 }, payloadSites: 1, nonspecificAdc: true });
    expect(summary.bindingSites.map(({ targets }) => targets)).toEqual([['target A'], ['target B']]);
  });

  test('counts duplicate declarations of a disulfide once and exposes conflicts', () => {
    const { molecule } = parseAbml('J(1:2,3){1,2}|H(2:1){1}|H(3:1){3}');
    expect(summarizeAbml(molecule)).toMatchObject({ disulfideCount: 1, conflictingDisulfidePairs: 1 });
  });

  test('does not guess the total valency of an ambiguous or implicit pairing', () => {
    const { molecule } = parseAbml('VH.a-VH.b|VL.a|VHH.c');
    expect(summarizeAbml(molecule)).toMatchObject({ valency: null, specificityValency: { c: 1 }, unresolvedVariableDomains: [{ type: 'VH' }, { type: 'VH' }, { type: 'VL' }] });
  });

  test('counts a split coalesced domain once but reports its parts', () => {
    const { molecule } = parseAbml("VHH^'1.a(1)-X-VHH^'2.a(1)");
    expect(summarizeAbml(molecule)).toMatchObject({ domainCount: 2, domainPartCount: 3, valency: 1, payloadSites: 1 });
  });
});
