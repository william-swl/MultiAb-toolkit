import { expect, test } from 'vitest';
import { assess } from './editor-state';
import { GALLERY } from './gallery';

test('includes four sourced reference formats in display order', () => {
  expect(GALLERY.map(({ name }) => name)).toEqual(['Dupilumab', 'Abdakibart', 'Bimekizumab', 'Sonelokimab']);
  for (const { name, abml, modifications, sources } of GALLERY) {
    const { molecule, diagnostics } = assess(abml);
    expect(molecule.chains.length, name).toBeGreaterThan(0);
    expect(diagnostics.filter(({ severity }) => severity === 'error'), name).toEqual([]);
    expect(modifications.length, name).toBeGreaterThan(0);
    expect(sources.every(({ url }) => new URL(url).protocol === 'https:'), name).toBe(true);
    expect(sources.length, name).toBeGreaterThan(0);
  }
});
