import { expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { aseqSha256, assembleChains, bindDomainAnnotations, domainAnnotationRequest, parseAbml, readDomainAnnotations, remapDomainAnnotations, retainDomainAnnotations, serializeAbml, serializePortableAbml } from '@multiab/core';
import type { BackendEuNumbering, BackendVariableNumbering, DomainAnnotation } from '@multiab/core';

const sha = (value: string): string => createHash('sha256').update(value, 'ascii').digest('hex');
const mol = (source: string): ReturnType<typeof parseAbml>['molecule'] => parseAbml(source).molecule;
const kabat: BackendVariableNumbering = { scheme: 'Kabat', source: 'ANARCI', source_version: 'fixture', aseq_sha256: sha('GCXT'), unnumbered: 1,
  residues: [{ domain_position: 1, position: 44, insertion: '', observed: 'G' }, { domain_position: 2, position: 44, insertion: 'A', observed: 'C' },
    { domain_position: 4, position: 45, insertion: '', observed: 'T' }] };
const imgt: BackendVariableNumbering = { ...kabat, scheme: 'IMGT', unnumbered: 3,
  residues: [{ domain_position: 2, position: 112, insertion: 'B', observed: 'C' }] };

const vh: DomainAnnotation = { domain_id: 2, domain_type: 'VH', variable_numbering: [kabat, imgt] };
async function chains(source: string, records: readonly DomainAnnotation[] = [vh]): Promise<ReturnType<typeof assembleChains>> {
  const molecule = mol(source);
  return assembleChains(molecule, await bindDomainAnnotations(molecule, records));
}

test('matches the reference SHA-256 for normalized ASCII ASEQ including ambiguous residues', async () => {
  expect(await aseqSha256(' g\tCxT\r\n')).toBe(sha('GCXT'));
  expect(await aseqSha256(' acD bxZjuo ')).toBe(sha('ACDBXZJUO'));
  await expect(aseqSha256('Sß')).rejects.toThrow('valid ASEQ');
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
  expect(readDomainAnnotations([vh, vh])).toBeUndefined();
  expect(readDomainAnnotations([{ ...vh, variable_numbering: [{ ...kabat, aseq_sha256: 'missing' }] }])).toBeUndefined();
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
  expect((await chains('CH2(11)-CH1(12)\nASEQ(11)=GG;ASEQ(12)=RS;', remapped))[0]?.segments[1]?.eu?.evidence.dependencies)
    .toEqual([{ domain_id: 11, aseq_sha256: sha('GG') }]);
  const orphan = remapDomainAnnotations(records, new Map([[2, 12]]));
  expect(readDomainAnnotations(orphan)).toEqual(orphan);
  expect((await chains('CH1(12)\nASEQ(12)=RS;', orphan))[0]?.segments[0]?.numbering?.status).toBe('stale');
});

test('retains manual NOTE in project AbML without using it and exports only portable AbML', () => {
  const source = 'VH(2:3)[NOTE:Keep this][NOTE:@MultiAb:variableNumbering=v1:Kabat:Old:GCXT:1 44 G]|VL(3:2)\nASEQ(2)=GCXT;\nDSEQ(3)=GCA;';
  const model = mol(source);
  expect(serializeAbml(model)).toBe(source);
  expect(assembleChains(model)[0]?.segments[0]?.variableNumbering).toBeUndefined();
  expect(assembleChains(model)[0]?.segments[0]?.numbering?.warnings[0]).toContain('legacy manual numbering');
  expect(serializePortableAbml(model)).toBe('VH(2:3)[NOTE:Keep this]|VL(3:2)\nASEQ(2)=GCXT;\nDSEQ(3)=GCA;');
});
