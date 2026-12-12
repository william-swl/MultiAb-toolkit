import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseAbml, serializeAbml, validateAbml } from '@multiab/core';

const source = readFileSync(process.env.ABML_CORPUS ?? new URL('./fixtures/abydraw-supplement-2.txt', import.meta.url), 'utf8');
const entries = [...source.matchAll(/^([^\r\n]+)\r?\n-{3,}\r?\n([\s\S]*?)(?=\r?\n[\t ]*\r?\n|(?![\s\S]))/gm)]
  .map(([, label = '', input = '']) => [label, input.trim()] as const);

const legacyDuplicates: Record<string, number> = { 'Dock and Lock': 3, 'IgG-IgG': 1 };
const legacyModifierErrors: Record<string, number> = { 'Orthagonal IgG': 11 };

test('reads the complete supplement rather than a partial sample', () => {
  expect(entries).toHaveLength(31);
  expect(entries.map(([label]) => label)).toEqual(expect.arrayContaining(['IgG', 'scDiabody', 'Dock and Lock', 'IgG-IgG']));
});

test.each(entries)('%s parses and round-trips', (label, input) => {
  const parsed = parseAbml(input, { strict: true });
  expect(parsed.diagnostics).toEqual([]);
  const errors = validateAbml(parsed.molecule).filter(({ severity }) => severity === 'error');
  expect(errors.map(({ code }) => code)).toEqual([
    ...Array<string>(legacyDuplicates[label] ?? 0).fill('duplicate-id'),
    ...Array<string>(legacyModifierErrors[label] ?? 0).fill('invalid-domain-modifier'),
  ]);
  const canonical = serializeAbml(parsed.molecule);
  const reparsed = parseAbml(canonical, { strict: true });
  expect(reparsed.diagnostics).toEqual([]);
  expect(serializeAbml(reparsed.molecule)).toBe(canonical);
  if (errors.length === 0) {
    const numbered = serializeAbml(parsed.molecule, { numbering: 'sequential' });
    expect(serializeAbml(parseAbml(numbered).molecule, { numbering: 'sequential' })).toBe(numbered);
  }
});
