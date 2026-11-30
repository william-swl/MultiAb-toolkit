import { expect, test } from 'vitest';
import { assembleChains, parseAbml, serializeAbml, setVariableNumbering } from '@multiab/core';

const input = { scheme: 'Kabat', source: 'A numbering record: [rev 2]', rows: '1 44 G\n2 44A C A\n4 45 T' } as const;
const number = (source: string, index = 0) => setVariableNumbering(parseAbml(source).molecule, { chain: 0, index }, input);

test('round trips a partial declaration and recomputes physical positions from the chain', () => {
  const molecule = number('X(1)-VH(2)\nASEQ(1)=GG;ASEQ(2)=GCXT;', 1);
  const abml = serializeAbml(molecule);
  const rebuilt = parseAbml(abml);
  expect(rebuilt.diagnostics).toEqual([]);
  const numbering = assembleChains(rebuilt.molecule)[0]?.segments[1]?.variableNumbering;
  expect(numbering).toEqual({ warnings: [], maps: [{
    scheme: 'Kabat', source: input.source, unnumbered: 1,
    residues: [
      { domainPosition: 1, position: 44, insertion: '', observed: 'G', chainPosition: 3 },
      { domainPosition: 2, position: 44, insertion: 'A', observed: 'C', original: 'A', chainPosition: 4 },
      { domainPosition: 4, position: 45, insertion: '', observed: 'T', chainPosition: 6 },
    ],
  }] });
  const unresolved = parseAbml(abml.replace('ASEQ(1)=GG;', '')).molecule;
  expect(assembleChains(unresolved)[0]?.segments[1]?.variableNumbering?.maps[0]?.residues.map(site => site.chainPosition))
    .toEqual([null, null, null]);
});

test('rejects stale and ambiguous declarations after loading raw AbML', () => {
  const abml = serializeAbml(number('VH(1)\nASEQ(1)=GCXT;'));
  const note = abml.match(/\[NOTE:[^\]]+\]/)![0];
  const cases = [
    [abml.replace('ASEQ(1)=GCXT', 'ASEQ(1)=GCAT'), 'different ASEQ'],
    [abml.replace(note, note + note), 'Multiple declarations'],
    [abml + '\nASEQ(1)=GCXT;', 'unique supplied ASEQ'],
    [abml.replace('VH(1)', "VH'1(1)"), 'unsplit VH'],
    [abml.replace('2 44A C', '2 44A G'), 'residue mismatch'],
  ] as const;
  for (const [source, issue] of cases) {
    const numbering = assembleChains(parseAbml(source).molecule)[0]?.segments[0]?.variableNumbering;
    expect(numbering?.maps).toEqual([]);
    expect(numbering?.warnings[0]).toContain(issue);
  }
});

test('validates rows before saving and keeps declarations independent by scheme', () => {
  const molecule = number('VL(1)\nASEQ(1)=GCXT;');
  const address = { chain: 0, index: 0 };
  for (const rows of ['1 44 G\n2 44 C', '1 44 G\n1 45 G', '1 44 C', '3 44 X', '7 44 C']) {
    expect(() => setVariableNumbering(molecule, address, { ...input, rows })).toThrow(/Numbering row/);
  }
  const changed = setVariableNumbering(molecule, address, { ...input, scheme: 'IMGT', rows: '2 112B C' });
  const segment = (document: typeof molecule) => assembleChains(document)[0]?.segments[0];
  expect(segment(changed)?.variableNumbering?.maps.map(map => map.scheme)).toEqual(['Kabat', 'IMGT']);
  expect(segment(setVariableNumbering(changed, address, 'Kabat'))?.variableNumbering?.maps.map(map => map.scheme)).toEqual(['IMGT']);
  expect(segment(changed)?.sequence).toBe('GCXT');
  expect(segment(parseAbml('VL[NOTE:Kabat 100 C]').molecule)?.variableNumbering).toBeUndefined();
});
