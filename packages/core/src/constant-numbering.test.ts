import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { constantImgtPosition, constantReferenceCoordinateSystem, constantReferencePosition, referenceConstantNumbering } from './constant-numbering.js';
import { HEAVY_REFERENCES, LIGHT_REFERENCES, LAMBDA_CONSTANT_REFERENCES, referenceEuPosition } from './sequence-references.js';

const domains = ['CH1', 'H', 'CH2', 'CH3'] as const;

test.each(['IgG1', 'IgG1(REM)', 'IgG4'] as const)('matches every residue and EU coordinate in the existing %s assembly templates', subclass => {
  for (const domain of domains) {
    const { accession, sequence } = HEAVY_REFERENCES[subclass][domain];
    const rows = referenceConstantNumbering(accession, domain);
    expect(rows.map(row => row.reference).join('')).toBe(sequence);
    expect(rows.map(row => row.eu)).toEqual(Array.from(sequence, (_, i) => referenceEuPosition(subclass, domain, i)));
    expect(constantReferenceCoordinateSystem(accession)).toBe('EU');
  }
});

test.each([
  ['P01857', [98, 16, 110, 106]], ['Y14737', [98, 16, 110, 106]], ['P01859', [98, 12, 110, 106]],
  ['P01860', [98, 63, 110, 106]], ['P01861', [98, 13, 109, 107]],
] as const)('covers every physical %s constant residue, with unambiguous IMGT/exon labels', (accession, lengths) => {
  expect(domains.map(domain => referenceConstantNumbering(accession, domain).length)).toEqual(lengths);
  for (const domain of domains) {
    const rows = referenceConstantNumbering(accession, domain);
    expect(new Set(rows.map(({ imgt, imgtDomain }) => `${imgtDomain ?? domain}:${imgt}`)).size).toBe(rows.length);
    const positioned = rows.filter(row => row.position !== undefined);
    expect(new Set(positioned.map(row => row.position)).size).toBe(positioned.length);
    expect(positioned).toHaveLength(rows.length - (accession === 'P01860' && domain === 'H' ? 47 : 0));
    for (const row of rows) {
      if (row.position !== undefined) expect(constantImgtPosition(accession, domain, row.position)).toBe(row.imgt);
      expect(constantReferencePosition(accession, domain, row.imgt, row.imgtDomain ?? domain)).toBe(row.position);
    }
  }
});

test('uses official heavy-domain labels and does not shift engineered EU anchors', () => {
  expect(constantImgtPosition('P01857-1', 'CH1', 118)).toBe('1.4');
  expect(constantImgtPosition('P01857', 'CH1', 163)).toBe('45.1');
  expect(constantImgtPosition('Y14737', 'CH1', 214)).toBe('120');
  expect(referenceConstantNumbering('Y14737', 'CH1').find(row => row.eu === 214)?.reference).toBe('R');
  expect(referenceConstantNumbering('Y14737', 'CH3').find(row => row.eu === 356)?.reference).toBe('E');
  expect(constantImgtPosition('P01857', 'CH2', 252)).toBe('15.1');
  expect(constantImgtPosition('P01857', 'CH2', 297)).toBe('84.4');
  expect(constantImgtPosition('P01857', 'CH2', 298)).toBe('85.4');
  expect(constantImgtPosition('P01861', 'CH3', 366)).toBe('22');
  expect(constantImgtPosition('P01860', 'CH3', 447)).toBe('130');
  expect(constantImgtPosition('P01859', 'CH2', 231)).toBe('1.6');
  expect(constantImgtPosition('P01859', 'CH2', 236)).toBeUndefined();
  expect(constantImgtPosition('P01859', 'CH2', 233)).toBe('1.3');
  expect(referenceConstantNumbering('P01859', 'CH2').find(row => row.eu === 234)?.reference).toBe('V');
  expect(constantReferencePosition('P01857', 'CH2', '1.4')).toBe('233');
  expect(constantReferencePosition('P01857', 'CH2', '1.4', 'CH3')).toBe('341');
  expect(referenceConstantNumbering('P01861', 'H').at(-1)).toEqual({ eu: 231, imgt: '1.6', imgtDomain: 'CH2', position: '231', reference: 'A' });
});

test('uses the subclass-specific hinge correspondence and leaves IgG3 extra residues unnumbered in EU', () => {
  expect(constantImgtPosition('P01857', 'H', 228)).toBe('H13');
  expect(constantImgtPosition('P01859', 'H', 228)).toBe('H10');
  expect(constantImgtPosition('P01861', 'H', 228)).toBe('H10');
  expect(constantImgtPosition('P01861', 'H', 221)).toBeUndefined();
  expect(constantImgtPosition('P01860', 'H', 228)).toBe('H1.15');
  expect(constantImgtPosition('P01860', 'H', 229)).toBe('H4.14');
  expect(constantReferencePosition('P01860', 'H', 'H2.1')).toBeUndefined();
  expect(referenceConstantNumbering('P01860', 'H')[17]).toEqual({ imgt: 'H2.1', reference: 'E' });
});

test('uses Eu for kappa and official Kabat coordinates for lambda without fabricating integer labels', () => {
  const kappa = referenceConstantNumbering('P01834', 'CL');
  expect(kappa.map(row => row.reference).join('')).toBe(LIGHT_REFERENCES.kappa.sequence);
  expect(kappa.map(row => row.eu)).toEqual(Array.from({ length: 107 }, (_, i) => 108 + i));
  expect(constantReferenceCoordinateSystem('P01834')).toBe('EU');
  expect(constantImgtPosition('P01834', 'CL', 214)).toBe('126');
  const lambda = referenceConstantNumbering('P0CG04', 'CL');
  expect(lambda.map(row => row.reference).join('')).toBe(LAMBDA_CONSTANT_REFERENCES[0].sequence);
  expect(lambda[0]).toEqual({ position: '107A', imgt: '1.5', reference: 'G' });
  expect(constantImgtPosition('P0CG04', 'CL', '107A')).toBe('1.5');
  expect(constantReferenceCoordinateSystem('P0CG04')).toBe('Kabat');
  expect(constantImgtPosition('P0CG04', 'CL', 108)).toBe('1.4');
  expect(constantImgtPosition('P0CG04', 'CL', 215)).toBe('127');
  for (const gap of [107, 169, 201, 202, 216]) expect(constantImgtPosition('P0CG04', 'CL', gap)).toBeUndefined();
});

test.each([
  ['P0DOY2', 'c8527780068ed3a3d76646e2b203350b3d44f755e1cc7838b676533db72bcc88'],
  ['P0DOY3', '0d50632346799b4c292bd08dd280e716cc170ffa9134dfe45804c2bd56fdd822'],
  ['A0M8Q6', '6e113c8a829ab540f7135d17c9fdafbd360eee0124daf9fceb3a6e174009452d'],
])('uses the lambda-1 Kabat and IMGT mapping for %s', (accession, digest) => {
  const mapped = referenceConstantNumbering(accession, 'CL');
  const lambda1 = referenceConstantNumbering('P0CG04', 'CL');
  expect(constantReferenceCoordinateSystem(accession)).toBe('Kabat');
  expect(mapped).toHaveLength(106);
  expect(mapped.map(({ position, eu, imgt }) => ({ position, eu, imgt })))
    .toEqual(lambda1.map(({ position, eu, imgt }) => ({ position, eu, imgt })));
  const sequence = mapped.map(row => row.reference).join('');
  expect(createHash('sha256').update(sequence).digest('hex')).toBe(digest);
  expect(constantReferencePosition(accession, 'CL', '1.5')).toBe('107A');
  expect(constantImgtPosition(accession, 'CL', 215)).toBe('127');
});

test('does not supply a constant label for unknown or wrong references or domains', () => {
  expect(constantReferenceCoordinateSystem('P01857-2')).toBeUndefined();
  expect(referenceConstantNumbering('P01857', 'CL')).toEqual([]);
  expect(referenceConstantNumbering('P01857', 'VH')).toEqual([]);
  expect(constantImgtPosition('P01834', 'CH1', 118)).toBeUndefined();
});

test('defaults lambda to IGLC2 without losing any reference', async () => {
  const { LAMBDA_CONSTANT_REFERENCES } = await import('./sequence-references.js');
  expect(LIGHT_REFERENCES.lambda.accession).toBe('P0DOY2');
  expect(LAMBDA_CONSTANT_REFERENCES.map(r => r.gene)).toEqual(['IGLC1','IGLC2','IGLC3','IGLC7']);
});
