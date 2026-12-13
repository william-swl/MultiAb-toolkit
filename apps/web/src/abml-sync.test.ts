import { parseAbml, serializeMinimalAbml } from '@multiab/core';
import { expect, test } from 'vitest';
import { abmlDomainTokens, abmlSelectionKeys, abmlSourceParts } from './abml-sync';

// .specs/feature-map.md#abml-域级同步高亮
test('preserves UTF-16 offsets, spacing, chain order, independent split parts and linker tokens', () => {
  const source = "\tVH.a(7)[NOTE: 🧬 A-B|C] - L[LENGTH:5] - X’1(9)\n |  X'2(9)-VL(12)\nASEQ(12)=ACDE;\n";
  const tokens = abmlDomainTokens(source);
  expect(tokens.map(({ key, start, end }) => [key, source.slice(start, end)])).toEqual([
    ['c0d0', 'VH.a(7)[NOTE: 🧬 A-B|C]'], ['c0d1', 'L[LENGTH:5]'], ['c0d2', 'X’1(9)'], ['c1d0', "X'2(9)"], ['c1d1', 'VL(12)'],
  ]);
  expect(tokens[1]?.start).toBe(source.indexOf('L[LENGTH'));
  const parts = abmlSourceParts(source, tokens);
  expect(parts.map(({ text }) => text).join('')).toBe(source);
  expect(parts.at(-1)).toEqual({ text: '\nASEQ(12)=ACDE;\n' });
  expect(abmlDomainTokens('VH - INVALID - VL')).toEqual([]);
});

test('uses the same layout keys for Mini after sequential renumbering and comment removal', () => {
  const source = "VH(17)[NOTE: hello]-VHH'1(20)-L-VHH'2(20)|VL(6)";
  const mini = serializeMinimalAbml(parseAbml(source).molecule);
  expect(mini).toBe("VH(1)-VHH'1(2)-L(3)-VHH'2(2)|VL(4)");
  expect(abmlDomainTokens(mini).map(({ key }) => key)).toEqual(abmlDomainTokens(source).map(({ key }) => key));
});

test('hits the right-edge caret and uses half-open overlap for a native text selection', () => {
  const tokens = abmlDomainTokens(' VH - L | VL ');
  expect(abmlSelectionKeys(tokens, 0, 0)).toEqual([]);
  expect(abmlSelectionKeys(tokens, 1, 1)).toEqual(['c0d0']);
  expect(abmlSelectionKeys(tokens, 3, 3)).toEqual(['c0d0']);
  expect(abmlSelectionKeys(tokens, 4, 4)).toEqual([]);
  expect(abmlSelectionKeys(tokens, 3, 6)).toEqual([]);
  expect(abmlSelectionKeys(tokens, 3, 7)).toEqual(['c0d1']);
  expect(abmlSelectionKeys(tokens, 2, 12)).toEqual(['c0d0', 'c0d1', 'c1d0']);
  expect(abmlSelectionKeys(tokens, 12, 13)).toEqual([]);
});
