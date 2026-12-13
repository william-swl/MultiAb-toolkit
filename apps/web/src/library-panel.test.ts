import { expect, it } from 'vitest';
import { ABML_LIBRARY } from '@multiab/core';
import { libraryFormats } from './library-panel';

// .specs/feature-map.md
it('exposes every complete Library snapshot once in its format group', () => {
  expect(libraryFormats).toHaveLength(19);
  expect(libraryFormats.flatMap(f => f.entries).map(e => e.id).sort())
    .toEqual(ABML_LIBRARY.map(e => e.id).sort());
  for (const { entries } of libraryFormats) {
    expect(new Set(entries.map(e => e.group)).size).toBe(1);
    expect(new Set(entries.map(e => e.subclass)).size).toBe(entries.length);
  }
});
