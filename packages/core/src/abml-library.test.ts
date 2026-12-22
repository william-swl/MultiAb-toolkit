import { ABML_LIBRARY } from './abml-library.js';
import { parseAbml } from './index.js';
import { expect, test } from 'vitest';
import { ABML_LIBRARY_SEQUENCES } from './abml-library-sequences.js';
import { LIGHT_REFERENCES } from './sequence-references.js';

test.each(ABML_LIBRARY_SEQUENCES)('$id uses orientation-specific scFv linkers and matched Fab constants', ({ id, chains }) => {
  if (id.includes('scfv') || id.startsWith('bite')) {
    const lengths = chains.flatMap(({ sequence }) => [...sequence.matchAll(/(?:GGGGS){3,}/g)].map(m => m[0].length));
    const scfv = id.includes('-lh') ? 20 : 15;
    // IgG–scFv fusions carry a 15 aa (G4S)3 linker ahead of the scFv's own linker.
    const perArm = /^igg\d-scfv/.test(id) ? [15, scfv] : [scfv];
    expect(lengths).toEqual(Array(id.startsWith('bite') || id.endsWith('2-2') ? 2 : 1).fill(perArm).flat());
  }
  if (id.endsWith('crossmab-fab')) expect(chains[2]!.sequence).toContain(LIGHT_REFERENCES.lambda.sequence);
});

test.each(ABML_LIBRARY)('$id numbers each constant domain', ({ abml, domainAnnotations, id, chains }) => {
  for (const domain of parseAbml(abml).molecule.chains.flatMap(chain => chain.domains)) {
    if (!['CH1', 'H', 'CH2', 'CH3', 'CL'].includes(domain.type)) continue;
    const record = domainAnnotations.find(item => item.domain_id === domain.id);
    expect(record?.eu?.unnumbered, id + ' ' + domain.id).toBe(0);
    if (id.startsWith('fab2-') && domain.type === 'H') expect(record?.eu?.residues.at(-1)?.eu).toBe(236);
  }
  if (/crossmab-(ch1-cl|vh-vl|2-1)$/.test(id)) expect(chains.some(c => c.sequence.includes('TVSSASVAAP'))).toBe(true);
});

// Flexible linkers: Fc C-terminal fusions and tandem VHH use (G4S)3; CrossMab 2+1 and DVD-Ig keep (G4S)2.
test.each([
  ['igg1-vhh-2-2', [15, 15]], ['tandem-vhh-1-1', [15]], ['tandem-vhh-1-1-1', [15, 15]],
  ['igg1-kih-crossmab-2-1', [10]], ['igg4-kih-crossmab-2-1', [10]], ['dvd-ig-igg1', [10, 10, 10, 10]], ['dvd-ig-igg4', [10, 10, 10, 10]],
] as const)('%s flexible linker lengths', (id, expected) => {
  const { chains } = ABML_LIBRARY_SEQUENCES.find(item => item.id === id)!;
  const runs = chains.flatMap(({ sequence }) => [...sequence.matchAll(/(?:GGGGS)+/g)].map(m => m[0].length));
  expect(runs).toEqual(expected);
});

test('the K447del note names the 15 aa linker and only Fc fusions carry it', () => {
  const noted = ABML_LIBRARY_SEQUENCES.filter(({ description }) => description.includes('K447del'));
  expect(noted.map(({ description }) => description.match(/K447del[^;]*/)![0])).toEqual(Array(noted.length).fill('K447del before the (G4S)3 linker'));
  expect(noted.map(({ id }) => id).sort()).toEqual(ABML_LIBRARY_SEQUENCES.filter(({ id }) => /^igg\d-(scfv|vhh)/.test(id)).map(({ id }) => id).sort());
});
