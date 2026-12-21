import { expect, it } from 'vitest';
import { ABML_LIBRARY } from '@multiab/core';
import { emptyLibraryFilter, hasLibraryFilter, libraryCards, libraryFormats, matchesLibraryFilter, shownVariant } from './library-panel';
import type { LibraryFilter } from './library-panel';

// .specs/feature-map.md
it('exposes every complete Library snapshot once in its format group', () => {
  expect(libraryFormats).toHaveLength(24);
  expect(libraryFormats.flatMap(f => f.entries).map(e => e.id).sort())
    .toEqual(ABML_LIBRARY.map(e => e.id).sort());
  for (const { entries } of libraryFormats) {
    expect(new Set(entries.map(e => e.group)).size).toBe(1);
    expect(new Set(entries.map(e => e.subclass)).size).toBe(entries.length);
  }
});

const ids = (filter: Partial<LibraryFilter>) => libraryFormats.flatMap(({ title, entries }) =>
  entries.filter(e => matchesLibraryFilter(e, title, { ...emptyLibraryFilter, ...filter })).map(e => e.id));

// .specs/feature-map.md — Library filters
it('matches every entry when all filters are Any', () => {
  expect(ids({})).toHaveLength(ABML_LIBRARY.length);
});
it('searches all words across title, id, subclass and composition with dash normalisation', () => {
  expect(ids({ query: 'VHH-Fc IgG4' })).toEqual(['vhh-fc-igg4']);
  expect(ids({ query: 'F(ab′)₂' })).toEqual(['fab2-igg1', 'fab2-igg4']);
  expect(ids({ query: 'no such format' })).toEqual([]);
});
it('filters by binding domain and specificity count, combined with AND', () => {
  expect(ids({ domain: 'vhh' })).toContain('tandem-vhh-1-1-1');
  expect(ids({ domain: 'vhh' })).not.toContain('igg1');
  expect(ids({ domain: 'fv' })).toContain('igg1');
  expect(ids({ domain: 'fv' })).not.toContain('vhh-fc-igg1');
  expect(ids({ specificities: '3' })).toEqual(['tandem-vhh-1-1-1']);
  expect(ids({ specificities: '2' })).toContain('common-light-igg1-kih');
  expect(ids({ domain: 'vhh', specificities: '1' })).toEqual(['vhh-fc-igg1', 'vhh-fc-igg4']);
});
it('reports whether any filter is active', () => {
  expect(hasLibraryFilter(emptyLibraryFilter)).toBe(false);
  expect(hasLibraryFilter({ ...emptyLibraryFilter, query: '  ' })).toBe(false);
  expect(hasLibraryFilter({ ...emptyLibraryFilter, specificities: '2' })).toBe(true);
});

const cards = (filter: Partial<LibraryFilter> = {}, blocks = true) =>
  libraryCards({ ...emptyLibraryFilter, ...filter }, { blocks }).flatMap(([, list]) => list);

it('shows one card per format with subclass variants merged, and keeps formats without Fc', () => {
  expect(cards()).toHaveLength(24);
  expect(cards().find(card => card.title === 'IgG')?.variants.map(e => e.id)).toEqual(['igg1', 'igg4']);
  expect(cards().find(card => card.title === 'BiTE (VH–VL / VH–VL)')?.variants.map(e => e.id)).toEqual(['bite']);
  expect(cards({ domain: 'fv', specificities: '2' }).map(card => card.title)).toContain('BiTE (VH–VL / VH–VL)');
});
it('omits building blocks for Assemble while keeping group order', () => {
  expect(cards({}, false)).toHaveLength(19);
  expect(libraryCards(emptyLibraryFilter, { blocks: false }).map(([group]) => group)).toEqual(['core', '1+1', '2+1', '1+1+1', '2+2']);
});
it('keeps only searched variants on a card and falls back to the first shown variant', () => {
  const [card] = cards({ query: 'VHH-Fc IgG4' });
  expect(card?.variants.map(e => e.id)).toEqual(['vhh-fc-igg4']);
  expect(shownVariant(card!, { 'VHH–Fc': 'vhh-fc-igg1' }).id).toBe('vhh-fc-igg4');
  const igg = cards().find(c => c.title === 'IgG')!;
  expect(shownVariant(igg, {}).id).toBe('igg1');
  expect(shownVariant(igg, { IgG: 'igg4' }).id).toBe('igg4');
});
