import { ABML_LIBRARY } from './abml-library.js';
import { parseAbml } from './index.js';
import { expect, test } from 'vitest';
import { ABML_LIBRARY_SEQUENCES } from './abml-library-sequences.js';
import { LIGHT_REFERENCES } from './sequence-references.js';

test.each(ABML_LIBRARY_SEQUENCES)('$id uses orientation-specific scFv linkers and matched Fab constants', ({ id, chains }) => {
  if (id.includes('scfv') || id.startsWith('bite')) {
    const lengths = chains.flatMap(({ sequence }) => [...sequence.matchAll(/(?:GGGGS){3,}/g)].map(m => m[0].length));
    expect(lengths).toEqual(Array(id.startsWith('bite') || id.endsWith('2-2') ? 2 : 1).fill(id.includes('-lh') ? 20 : 15));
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
