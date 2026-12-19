import { expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { aseqSha256, assembleChains, bindDomainAnnotations, bindDomainAnnotationsSync, carryForwardDomainAnnotations, domainAnnotationRequest, parseAbml, readDomainAnnotations, remapDomainAnnotations, retainDomainAnnotations, serializeAbml, serializePortableAbml } from '@multiab/core';
import type { BackendEuNumbering, BackendVariableNumbering, DomainAnnotation } from '@multiab/core';
import { FRAMEWORK_REFERENCES } from './sequence-references.js';
import { referenceVariableNumbering, variableRegionsForScheme } from './variable-numbering.js';
import type { VariableNumbering, VariableNumberingScheme } from './variable-numbering.js';

const sha = (value: string): string => createHash('sha256').update(value, 'ascii').digest('hex');
const mol = (source: string): ReturnType<typeof parseAbml>['molecule'] => parseAbml(source).molecule;
const kabat: BackendVariableNumbering = { scheme: 'Kabat', source: 'ANARCI', source_version: 'fixture', aseq_sha256: sha('GCXT'), unnumbered: 1,
  residues: [{ domain_position: 1, position: 44, insertion: '', observed: 'G' }, { domain_position: 2, position: 44, insertion: 'A', observed: 'C' },
    { domain_position: 4, position: 45, insertion: '', observed: 'T' }] };
const imgt: BackendVariableNumbering = { ...kabat, scheme: 'IMGT', unnumbered: 3,
  residues: [{ domain_position: 2, position: 112, insertion: 'B', observed: 'C' }] };

const vh: DomainAnnotation = { domain_id: 2, domain_type: 'VH', variable_numbering: [kabat, imgt] };

function regionMap(scheme: VariableNumberingScheme, coordinates: readonly (number | readonly [number, string])[]): VariableNumbering {
  return {
    scheme, source: 'test', unnumbered: 1,
    residues: coordinates.map((coordinate, i) => ({
      domainPosition: i + 1, chainPosition: i + 21, observed: 'X',
      position: typeof coordinate === 'number' ? coordinate : coordinate[0],
      insertion: typeof coordinate === 'number' ? '' : coordinate[1],
    })),
  };
}

test.each([
  ['VH', 'Kabat', [30, 31, [35, 'A'], [35, 'B'], 36, 49, 50, [52, 'A'], 65, 66, 94, 95, [100, 'A'], 102, 103, 113, 114],
    ['FR1', 'CDR1', 'CDR1', 'CDR1', 'FR2', 'FR2', 'CDR2', 'CDR2', 'CDR2', 'FR3', 'FR3', 'CDR3', 'CDR3', 'CDR3', 'FR4', 'FR4', null, null]],
  ['VHH', 'Kabat', [30, 31, 102, 103], ['FR1', 'CDR1', 'CDR3', 'FR4', null]],
  ['VL', 'Kabat', [23, 24, 34, 35, 49, 50, 56, 57, 88, 89, [95, 'A'], 97, 98, 107, 108, 109],
    ['FR1', 'CDR1', 'CDR1', 'FR2', 'FR2', 'CDR2', 'CDR2', 'FR3', 'FR3', 'CDR3', 'CDR3', 'CDR3', 'FR4', 'FR4', 'FR4', null, null]],
  ...(['VH', 'VL', 'VHH'] as const).map(domain => [domain, 'IMGT', [26, 27, 38, 39, 55, 56, 65, 66, 104, 105, [112, 'A'], 117, 118, 128, 129],
    ['FR1', 'CDR1', 'CDR1', 'FR2', 'FR2', 'CDR2', 'CDR2', 'FR3', 'FR3', 'CDR3', 'CDR3', 'CDR3', 'FR4', 'FR4', null, null]] as const),
] as const)('assigns exact FR and CDR bounds for %s %s', (domain, scheme, coordinates, expected) => {
  expect(variableRegionsForScheme(domain, expected.length, regionMap(scheme, coordinates))).toEqual(expected);
});

// SHA-256 of separately generated space-separated ANARCI labels in physical order, including insertions.
test.each([
  ['VH', 'VH', '74917eb8f14bcdb63bcb605b69527975f8c218829701b11d3a4017f6040488dc', 'bf34613aaf35f0b5d6053458b81e7b97071e012ba5556b8ed20b97c76f19fe40'],
  ['kappa', 'VL', '37055b0341cacf7ea807ad5432a554e067ebaed9367248fd0ef2d63a074d0a24', '896a11c92865e75baa6e5ed4d5fe6119f8a50dc99487896fad4c86d813fca92f'],
  ['lambda', 'VL', '061ce8599ef74342e6707b50c3a7a27e0a2e29069b8b1511a319959ea4d1e20a', 'cb3db08b6f33cb1607a5c3e9efb1f2398b050d5378a03758d192328cb4b9e1d9'],
  ['VHH', 'VHH', '6d99686e04bc2c9bcf92e7c50ece861b8e3dc2effe4a6d27e5a6f1abbe5a4902', 'c5450e62d97e9c0834549304542c67192eca912c2a18705595fdf69151709902'],
] as const)('covers every %s template residue with exact ANARCI Kabat and IMGT labels', (key, domain, kabatSha, imgtSha) => {
  const { accession, sequence, regions } = FRAMEWORK_REFERENCES[key];
  const maps = referenceVariableNumbering(accession, sequence, 17);
  expect(maps.map(map => map.scheme)).toEqual(['Kabat', 'IMGT']);
  expect(maps.map(map => sha(map.residues.map(site => `${site.position}${site.insertion}`).join(' ')))).toEqual([kabatSha, imgtSha]);
  for (const map of maps) {
    expect(map.unnumbered).toBe(0);
    expect(map.residues.map(site => site.observed).join('')).toBe(sequence);
    expect(map.residues.map(site => site.chainPosition)).toEqual(Array.from(sequence, (_, i) => i + 18));
  }
  expect(variableRegionsForScheme(domain, sequence.length, maps[1])).toEqual(
    regions.flatMap(({ name, start, end }) => Array.from({ length: end - start }, () => name)),
  );
  expect(maps[0]?.residues.find(site => site.position === (key === 'VH' ? 44 : 100) && !site.insertion)?.observed)
    .toBe({ VH: 'G', kappa: 'Q', lambda: 'G', VHH: undefined }[key]);
});

test('does not number unknown, truncated or unsupported domains by inference', () => {
  const { accession, sequence } = FRAMEWORK_REFERENCES.VH;
  expect(referenceVariableNumbering('unknown', sequence)).toEqual([]);
  expect(referenceVariableNumbering(accession, sequence.slice(1))).toEqual([]);
  expect(variableRegionsForScheme('CH1', 1, regionMap('Kabat', [31]))).toEqual([null]);
  expect(variableRegionsForScheme('VH', 2, undefined)).toEqual([null, null]);
  const edited = sequence.replace(/^E/, 'A');
  expect(referenceVariableNumbering(accession, edited)[0]?.residues[0]).toMatchObject({ observed: 'A', chainPosition: null });
});

test('uses the correct faricimab source while accepting the former lambda accession', () => {
  const reference = FRAMEWORK_REFERENCES.lambda;
  expect(reference.accession).toBe('WO2025128706A1_3');
  expect(reference.source).toContain('SEQ ID NO 3');
  const current = referenceVariableNumbering(reference.accession, reference.sequence);
  const legacy = referenceVariableNumbering('WO2025128706A1_4', reference.sequence);
  expect(legacy).toEqual(current);
  expect(legacy[0]?.source).toContain('WO2025128706A1_3');
});
async function chains(source: string, records: readonly DomainAnnotation[] = [vh]): Promise<ReturnType<typeof assembleChains>> {
  const molecule = mol(source);
  return assembleChains(molecule, await bindDomainAnnotations(molecule, records));
}

test('matches the reference SHA-256 for normalized ASCII ASEQ including ambiguous residues', async () => {
  expect(await aseqSha256(' g\tCxT\r\n')).toBe(sha('GCXT'));
  expect(await aseqSha256(' acD bxZjuo ')).toBe(sha('ACDBXZJUO'));
  await expect(aseqSha256('Sß')).rejects.toThrow('valid ASEQ');
});

test('matches Web Crypto across SHA-256 block and padding boundaries', async () => {
  for (const length of [1, 55, 56, 63, 64, 65, 119, 120, 127, 128, 129, 1024]) {
    const seq = 'ACDEFGHIKLMNPQRSTVWY'.repeat(Math.ceil(length / 19)).slice(0, length);
    const digest = await aseqSha256(seq);
    expect(digest).toBe(sha(seq));
    const map = { ...kabat, aseq_sha256: digest, residues: [], unnumbered: seq.length };
    const evidence = [{ ...vh, variable_numbering: [map] }];
    expect(bindDomainAnnotationsSync(mol(`VH(2)ASEQ(2)=${seq};`), evidence).get(2)?.status).toBe('valid');
  }
});

test('manual equal-length edits cannot reuse or revive a numbering map', async () => {
  const before = mol('VH(2)ASEQ(2)=GCAT;');
  const after = mol('VH(2)ASEQ(2)=GCXT;');
  const validImg = { ...imgt, aseq_sha256: sha('GCAT') };
  const source = [{ ...vh, variable_numbering: [kabat, validImg] }];
  expect((await bindDomainAnnotations(before, source)).get(2)?.stale).toEqual(['Kabat']);
  const carried = carryForwardDomainAnnotations(before, after, source);
  expect(bindDomainAnnotationsSync(after, carried).get(2)?.variable_numbering).toEqual([]);
});

test('reads insertions and independent schemes and projects only the current physical chain offset', async () => {
  const abml = 'X(1)-VH(2)\nASEQ(1)=GG;ASEQ(2)=GCXT;';
  const maps = (await chains(abml))[0]?.segments[1]?.variableNumbering?.maps;
  expect(maps?.[0]).toEqual({ scheme: 'Kabat', source: 'ANARCI fixture', unnumbered: 1, residues: [
    { domainPosition: 1, position: 44, insertion: '', observed: 'G', chainPosition: 3 },
    { domainPosition: 2, position: 44, insertion: 'A', observed: 'C', chainPosition: 4 },
    { domainPosition: 4, position: 45, insertion: '', observed: 'T', chainPosition: 6 },
  ] });
  expect(maps?.[1]?.residues[0]).toMatchObject({ position: 112, insertion: 'B' });
  for (const [upstreamRecord, positions] of [['ASEQ(1)=AAA;', [4, 5, 7]], ['', [null, null, null]]] as const) {
    const shifted = (await chains(abml.replace('ASEQ(1)=GG;', upstreamRecord)))[0]?.segments[1];
    expect(shifted?.numbering?.status).toBe('valid');
    expect(shifted?.variableNumbering?.maps[0]?.residues.map(site => site.chainPosition)).toEqual(positions);
  }
});

test('rejects stale, duplicate and wrong-type bindings, without reusing maps for another ID with identical ASEQ', async () => {
  for (const source of ['VH(2)\nASEQ(2)=GCAT;', 'VH(2)\nASEQ(2)=GCXT;ASEQ(2)=GCXT;', 'VH(2)|VH(2)\nASEQ(2)=GCXT;',
    'VH(2)', "VH'1(2)\nASEQ(2)=GCXT;", 'VL(2)\nASEQ(2)=GCXT;']) {
    const binding = (await bindDomainAnnotations(mol(source), [vh])).get(2);
    expect(binding).toMatchObject({ status: 'stale', variable_numbering: [], evidence: vh });
  }
  const [left, right] = await chains('VH(2)|VH(3)\nASEQ(2)=GCXT;ASEQ(3)=GCXT;');
  expect(left?.segments[0]?.numbering?.status).toBe('valid');
  expect(right?.segments[0]?.numbering?.status).toBe('not-annotated');
  const badKabat = { ...kabat, residues: kabat.residues.map(site => ({ ...site, observed: 'A' })) };
  const partial = (await bindDomainAnnotations(mol('VH(2)\nASEQ(2)=GCXT;'), [{ ...vh, variable_numbering: [badKabat, imgt] }])).get(2);
  expect(partial).toMatchObject({ status: 'stale', stale: ['Kabat'], variable_numbering: [imgt] });
  expect(readDomainAnnotations([vh, vh])).toEqual([]);
  expect(readDomainAnnotations([{ ...vh, variable_numbering: [{ ...kabat, aseq_sha256: 'missing' }] }])).toEqual([]);
});

test('quarantines all copies of a conflicting ID and invalidates dependent EU evidence only', () => {
  const molecule = mol('CH2(1)-CH3(3)|VH(2)\nASEQ(1)=S;ASEQ(3)=G;ASEQ(2)=GCXT;');
  const eu: BackendEuNumbering = { scheme: 'EU', aseq_sha256: sha('S'), reference: 'P01857', reference_sha256: sha('N'), unnumbered: 0,
    residues: [{ domain_position: 1, eu: 297, observed: 'S', reference: 'N' }], substitutions: [], deletions: [],
    dependencies: [{ domain_id: 3, aseq_sha256: sha('G') }] };
  const dependent = { domain_id: 1, domain_type: 'CH2', eu };
  const records = readDomainAnnotations([dependent, { domain_id: 3, domain_type: 'CH3' },
    { domain_id: 3, domain_type: 'invalid' }, vh]);
  expect(records?.map(({ domain_id }) => domain_id)).toEqual([1, 2]);
  const bound = bindDomainAnnotationsSync(molecule, records);
  expect(bound.get(1)).toMatchObject({ status: 'stale', stale: ['EU'] });
  expect(bound.get(2)?.variable_numbering).toEqual([kabat, imgt]);
  expect(bound.has(3)).toBe(false);
});

test('binds logical split ASEQ and projects labels onto physical fragments only', async () => {
  const source = "VH'1(2)[LENGTH:2]-L(3)[LENGTH:3]-VH'2(2)[LENGTH:2]\nASEQ(2)=GCXT;";
  const [chain] = await chains(source);
  expect(chain?.segments[0]?.variableNumbering?.maps[0]?.residues.map(site => site.chainPosition)).toEqual([1, 2]);
  expect(chain?.segments[2]?.variableNumbering?.maps[0]?.residues).toEqual([
    expect.objectContaining({ domainPosition: 4, chainPosition: 7, position: 45 }),
  ]);
  expect(domainAnnotationRequest(mol(source), 0, 2)).toEqual({ domain_id: 2, domain_type: 'VH', aseq: 'GCXT' });
});

test('tracks EU dependencies through edits, deletion and ID remap', async () => {
  const eu: BackendEuNumbering = { scheme: 'EU', aseq_sha256: sha('RS'), reference: 'Y14737', reference_sha256: sha('KS'), unnumbered: 1,
    residues: [{ domain_position: 1, chain_position: 3, eu: 214, observed: 'R', reference: 'R' }], substitutions: [], deletions: [],
    dependencies: [{ domain_id: 1, aseq_sha256: sha('GG') }] };
  const records = [{ domain_id: 2, domain_type: 'CH1', eu }];
  const source = 'CH2(1)-CH1(2)\nASEQ(1)=GG;ASEQ(2)=RS;';
  const request = domainAnnotationRequest(mol(source), 0, 1);
  expect(request?.context?.domains.map(domain => domain.domain_id)).toEqual([1, 2]);
  expect((await chains(source, records))[0]?.segments[1]?.eu?.residues[0]?.chainPosition).toBe(3);
  expect((await chains(source.replace('GG', 'AA'), records))[0]?.segments[1]).toMatchObject({ numbering: { status: 'stale' } });
  expect((await chains(source.replace('-', '|'), records))[1]?.segments[0]?.eu).toBeUndefined();
  const deleted = retainDomainAnnotations(mol('CH1(2)\nASEQ(2)=RS;'), records);
  expect((await chains(source, deleted))[0]?.segments[1]?.numbering?.status).toBe('stale');
  const remapped = remapDomainAnnotations(records, new Map([[1, 11], [2, 12]]));
  expect((await chains('CH2(11)-CH1(12)\nASEQ(11)=GG;ASEQ(12)=RS;', remapped))[0]?.segments[1]?.eu?.evidence?.dependencies)
    .toEqual([{ domain_id: 11, aseq_sha256: sha('GG') }]);
  const orphan = remapDomainAnnotations(records, new Map([[2, 12]]));
  expect(readDomainAnnotations(orphan)).toEqual(orphan);
  expect((await chains('CH1(12)\nASEQ(12)=RS;', orphan))[0]?.segments[0]?.numbering?.status).toBe('stale');
});

test('retains manual NOTE in project AbML without using it and exports only portable AbML', () => {
  const source = 'VH(2:3)[NOTE:Keep this][NOTE:@MultiAb:variableNumbering=v1:Kabat:Old:GCXT:1 44 G]|VL(3:2)\nASEQ(2)=GCXT;\nDSEQ(3)=GCA;';
  const model = mol(source);
  expect(serializeAbml(model)).toBe(source.split('\n')[0]);
  expect(assembleChains(model)[0]?.segments[0]?.variableNumbering).toBeUndefined();
  expect(assembleChains(model)[0]?.segments[0]?.numbering?.warnings).toEqual([]);
  expect(serializePortableAbml(model)).toBe('VH(2:3)[NOTE:Keep this]|VL(3:2)');
});

test('germline evidence binds only to its original whole-domain ASEQ and type', async () => {
  const germline = {
    aseq_sha256: sha('GCXT'), source: 'ANARCI', source_version: 'fixture', hmm_species: 'alpaca',
    v_gene: 'IGHV3-23', v_allele: 'IGHV3-23*04', v_identity: 0.755, v_species: 'human',
    j_gene: 'IGHJ5', j_allele: 'IGHJ5*01', j_identity: 0.929, j_species: 'human',
  } as const;
  const records = [{ ...vh, germline }];
  const original = mol('VH(2)\nASEQ(2)=GCXT;');
  const changed = mol('VH(2)\nASEQ(2)=ACXT;');
  expect(readDomainAnnotations(records)).toEqual(records);
  expect(readDomainAnnotations([{ ...records[0], germline: { ...germline, v_identity: 1.01 } }])).toEqual([]);
  expect(readDomainAnnotations([{ ...records[0], domain_type: 'CL' }])).toEqual([]);
  expect((await bindDomainAnnotations(original, records)).get(2)?.germline).toEqual(germline);
  expect(bindDomainAnnotationsSync(changed, records).get(2)?.germline).toBeUndefined();
  expect(bindDomainAnnotationsSync(mol("VH'1(2)[LENGTH:2]-L(3)[LENGTH:3]-VH'2(2)[LENGTH:2]\nASEQ(2)=GCXT;"), records).get(2)?.germline).toBeUndefined();
  expect(carryForwardDomainAnnotations(original, changed, records)[0]?.germline).toBeUndefined();
  expect(serializePortableAbml(original)).not.toContain(germline.v_gene);
});
