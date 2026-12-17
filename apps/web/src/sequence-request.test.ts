import { afterEach, expect, test, vi } from 'vitest';
import { aseqSha256, parseAbml } from '@multiab/core';
import type { BackendEuNumbering, DomainAnnotation, DomainAnnotationRequest } from '@multiab/core';
import { annotateDomain, annotateSequenceCsv, annotateSequences, DEFAULT_ANNOTATION_URL, duplicateSymmetricChains,
  ambiguousResidues, inspectSymmetricFcCandidate, loadAnnotationEndpoint, MAX_SEQUENCE_CHAINS, parseFasta, readFasta, rememberAnnotationEndpoint } from './sequence-request';

const chains = [{ name: 'HC 1', sequence: 'acd\ne' }, { name: 'LC 1', sequence: 'FGHI' }];
const molecule = { id: 'Molecule 1', abml: 'X(1)|X(2)', pending: ['Tentative Fab pairing: HC / LC.'], specificity_note: 'Unconfirmed' };
const signal = () => new AbortController().signal;

afterEach(() => vi.unstubAllGlobals());

test('reads wrapped, BOM-prefixed FASTA into distinct editable chains without losing copies', async () => {
  const file = new File(['﻿>HC 1\r\nAC\r\nDE\r\n\r\n>HC 2\r\nACDE\r\n'], 'chains.faa');
  await expect(readFasta(file)).resolves.toEqual([{ name: 'HC 1', sequence: 'ACDE' }, { name: 'HC 2', sequence: 'ACDE' }]);
});

test.each([
  ['ACDE', 'Start each FASTA record'], ['>\nACDE', 'needs a chain name'], ['>HC\n', 'Enter an amino-acid sequence'],
  ['>HC\nAC1E', 'valid amino-acid sequence'], ['>HC\nACDE\n>HC\nACDE', 'more than once'],
])('rejects malformed FASTA %j', async (text, error) => {
  expect(() => parseFasta(text)).toThrow(error);
  await expect(readFasta(new File([text], 'invalid.fasta'))).rejects.toThrow(error);
});

test('uses one FASTA request with normalized chain inputs and no credentials or redirects', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ molecules: [molecule] }));
  vi.stubGlobal('fetch', fetch);
  await expect(annotateSequences(chains, DEFAULT_ANNOTATION_URL, signal())).resolves.toEqual(molecule);
  expect(fetch).toHaveBeenCalledWith(new URL(DEFAULT_ANNOTATION_URL), expect.objectContaining({
    method: 'POST', credentials: 'omit', redirect: 'error',
    body: JSON.stringify({ text: '>HC 1\nACDE\n>LC 1\nFGHI', format: 'fasta' }),
  }));
});

test.each(['file:///tmp/annotation', 'http://example.com/', 'https://user@example.com/'])(
  'does not send sequences to invalid endpoint %s', async (endpoint) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(annotateSequences(chains, endpoint, signal())).rejects.toThrow('Use a local HTTP address or an HTTPS service address');
    expect(fetch).not.toHaveBeenCalled();
  },
);

test.each([[[]], [[molecule, molecule]]])('rejects a response with zero or multiple molecules', async (molecules) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ molecules })));
  await expect(annotateSequences(chains, DEFAULT_ANNOTATION_URL, signal())).rejects.toThrow('exactly one molecule');
});

test('prefers structured warning severity and conservatively filters legacy notes', async () => {
  const pending = [...molecule.pending, 'Check pairing', 'Stoichiometry is not inferred'];
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ molecules: [
    { ...molecule, pending },
    { ...molecule, pending, warnings: [] },
    { ...molecule, pending, warnings: [{ code: 'pairing', message: 'Competing Fab arms', domain_ids: [1, 2] }, null] },
  ] })));
  const [legacy, clean, structured] = await annotateSequenceCsv('ID,Chain,Sequence', DEFAULT_ANNOTATION_URL);
  expect(legacy?.warnings).toEqual([{ code: 'legacy_review', message: 'Check pairing' }]);
  expect(clean?.warnings).toBeUndefined();
  expect(structured?.warnings).toEqual([
    { code: 'pairing', message: 'Competing Fab arms', domain_ids: [1, 2] },
    { code: 'unreadable_warnings', message: 'The sequence service returned unreadable warnings.' },
  ]);
  expect(structured?.pending).toEqual(pending);
});

test('shows only one signal leader warning even when the service also supplies a legacy note', async () => {
  const message = 'HC: signal-peptide-like leader at residues 1–19; original input retained.';
  const pending = [...molecule.pending, 'HC: unassigned residues 1–19.', message];
  const warning = { code: 'signal_peptide', message, domain_ids: [1] };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ molecules: [
    { ...molecule, pending }, { ...molecule, pending, warnings: [] }, { ...molecule, pending, warnings: [warning] },
  ] })));
  const results = await annotateSequenceCsv('ID,Chain,Sequence', DEFAULT_ANNOTATION_URL);
  expect(results.map(row => row.warnings)).toEqual([
    [{ code: 'signal_peptide', message }], [{ code: 'signal_peptide', message }], [warning],
  ]);
});

test('includes client validation details from the service', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail: 'Invalid input' }, { status: 422 })));
  await expect(annotateSequences(chains, DEFAULT_ANNOTATION_URL, signal())).rejects.toThrow('422: Invalid input');
});

const target = { domain_id: 1, domain_type: 'CH2', aseq: 'ACDE' };
const neighbor = { domain_id: 2, domain_type: 'CH3', aseq: 'FGHI' };
const domainInput: DomainAnnotationRequest = { ...target, context: { domains: [target, neighbor] } };

async function sampleDomain(): Promise<DomainAnnotation> {
  return { domain_id: 1, domain_type: 'CH2', eu: {
    scheme: 'EU', aseq_sha256: await aseqSha256(target.aseq), reference: 'fixture', reference_sha256: '0'.repeat(64),
    unnumbered: 3, residues: [{ domain_position: 1, eu: 231, observed: 'A', reference: 'A' }], substitutions: [], deletions: [],
    dependencies: [{ domain_id: 2, aseq_sha256: await aseqSha256(neighbor.aseq) }],
  } };
}

test('carries domain evidence separately from structure evidence in both molecule transports', async () => {
  const domain = await sampleDomain();
  const annotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 1, position: 1, sequence: 'C', chain: '1', chainPosition: 1 },
    right: { domainId: 2, position: 1, sequence: 'C', chain: '2', chainPosition: 1 },
    evidence: 'canonical', source: 'Fixture',
  }] };
  vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Response.json({ molecules: [
    { ...molecule, domain_sequences: { '1': 'ACDE', '2': 'FGHI' }, domain_annotations: [domain], structure_annotations: annotations },
  ] })));
  const expected = { ...molecule, sequences: [{ kind: 'ASEQ', id: 1, value: 'ACDE' }, { kind: 'ASEQ', id: 2, value: 'FGHI' }], annotations, domainAnnotations: [domain] };
  await expect(annotateSequences(chains, DEFAULT_ANNOTATION_URL, signal())).resolves.toEqual(expected);
  await expect(annotateSequenceCsv('ID,Chain,Sequence', DEFAULT_ANNOTATION_URL)).resolves.toEqual([expected]);
});

test('preserves the topology and reports invalid optional evidence', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ molecules: [{ ...molecule, domain_annotations: {}, domain_sequences: { bad: '123' } }] })));
  await expect(annotateSequences(chains, DEFAULT_ANNOTATION_URL, signal())).resolves.toEqual({
    ...molecule,
    pending: [...molecule.pending, 'The sequence service returned unreadable domain sequences.'],
    warnings: [{ code: 'unreadable_sequences', message: 'The sequence service returned unreadable domain sequences.' }],
    domainNumberingIssues: [{ kind: 'unreadable-list' }],
  });
});

test('reports damaged records without dropping independent numbering in either import transport', async () => {
  const domain = await sampleDomain();
  vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Response.json({ molecules: [{
    ...molecule, domain_annotations: [domain, { domain_id: 9, eu: {} }, { domain_id: '7' }],
  }] })));
  for (const result of [
    await annotateSequences(chains, DEFAULT_ANNOTATION_URL, signal()),
    ...(await annotateSequenceCsv('ID,Chain,Sequence', DEFAULT_ANNOTATION_URL)),
  ]) {
    expect(result).toMatchObject({ domainAnnotations: [domain], domainNumberingIssues: [
      { kind: 'damaged-domain', id: 9 }, { kind: 'damaged-entry', position: 3 },
    ] });
  }
});

test('retries a busy domain request after Retry-After', async () => {
  const domain = await sampleDomain();
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({}, { status: 503, headers: { 'Retry-After': '0' } }))
    .mockResolvedValueOnce(Response.json({ domain_annotation: domain }));
  vi.stubGlobal('fetch', fetch);
  await expect(annotateDomain(domainInput, DEFAULT_ANNOTATION_URL, signal())).resolves.toEqual(domain);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('caps simultaneous domain requests globally and removes an aborted queued request', async () => {
  const domain = await sampleDomain();
  const release: (() => void)[] = [];
  const fetch = vi.fn(() => new Promise<Response>(resolve => release.push(() => resolve(Response.json({ domain_annotation: domain })))));
  vi.stubGlobal('fetch', fetch);
  const controller = new AbortController();
  const first = annotateDomain(domainInput, DEFAULT_ANNOTATION_URL, signal());
  const second = annotateDomain(domainInput, DEFAULT_ANNOTATION_URL, signal());
  const aborted = expect(annotateDomain(domainInput, DEFAULT_ANNOTATION_URL, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  const next = annotateDomain(domainInput, DEFAULT_ANNOTATION_URL, signal());
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  controller.abort();
  await aborted;
  release[0]!();
  await first;
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  release[1]!();
  release[2]!();
  await Promise.all([second, next]);
});

test('refresh posts only the captured domain and context to the selected endpoint', async () => {
  const domain = await sampleDomain();
  const endpoint = 'https://example.com/v1/annotate';
  const fetch = vi.fn().mockResolvedValue(Response.json({ domain_annotation: domain }));
  vi.stubGlobal('fetch', fetch);
  await expect(annotateDomain(domainInput, endpoint, signal())).resolves.toEqual(domain);
  expect(fetch).toHaveBeenCalledWith(new URL(endpoint), expect.objectContaining({
    method: 'POST', credentials: 'omit', redirect: 'error', body: JSON.stringify({ ...domainInput, format: 'domain' }),
  }));
});

test('rejects a mismatched identifier, type, target hash, or dependency hash', async () => {
  const domain = await sampleDomain();
  const eu = domain.eu!;
  const cases = [
    [{ ...domain, domain_id: 2 }, 'requested domain annotation'],
    [{ ...domain, domain_type: 'CH3' }, 'requested domain annotation'],
    [{ ...domain, eu: { ...eu, aseq_sha256: '0'.repeat(64) } }, 'requested ASEQ fingerprint'],
    [{ ...domain, eu: { ...eu, dependencies: [{ domain_id: 2, aseq_sha256: '0'.repeat(64) }] } }, 'requested chain context'],
  ] as const;
  for (const [domain_annotation, detail] of cases) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ domain_annotation })));
    await expect(annotateDomain(domainInput, DEFAULT_ANNOTATION_URL, signal())).rejects.toThrow(detail);
  }
});

test('returns backend unavailable reasons without manufacturing a numbering map', async () => {
  const domain = { domain_id: target.domain_id, domain_type: target.domain_type, unavailable: ['Reference not found'] };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ domain_annotation: domain })));
  await expect(annotateDomain(domainInput, DEFAULT_ANNOTATION_URL, signal())).resolves.toEqual(domain);
});

test('ignores a domain response that resolves after cancellation', async () => {
  const domain = await sampleDomain();
  const controller = new AbortController();
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
    controller.abort();
    return Response.json({ domain_annotation: domain });
  }));
  await expect(annotateDomain(domainInput, DEFAULT_ANNOTATION_URL, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
});

test.each([
  ['http://localhost:5173', 'http://localhost:5173'],
  ['http://127.0.0.1:8274', 'http://127.0.0.1:8274'],
  ['http://[::1]:5173', 'http://[::1]:5173'],
  ['https://example.org', 'http://localhost:8274'],
  ['https://localhost.example.org', 'http://localhost:8274'],
])('chooses the default service for %s', (origin, target) => {
  vi.stubGlobal('location', new URL(origin));
  expect(loadAnnotationEndpoint()).toBe(target + '/v1/annotate');
});

test('uses a confirmed endpoint across reloads and falls back from an invalid stored preference', () => {
  let value: string | null = null;
  vi.stubGlobal('localStorage', { getItem: () => value, setItem: (_key: string, saved: string) => { value = saved; } });
  expect(loadAnnotationEndpoint()).toBe(DEFAULT_ANNOTATION_URL);
  const endpoint = 'https://example.com/v1/annotate';
  rememberAnnotationEndpoint(endpoint);
  expect(loadAnnotationEndpoint()).toBe(endpoint);
  value = 'https://user@example.com/v1/annotate';
  expect(loadAnnotationEndpoint()).toBe(DEFAULT_ANNOTATION_URL);
});

// .specs/feature-map.md#对称-fc-序列导入
test.each([
  ['IgG', 'VH(1:6)-CH1(2:7)-H(3)-CH2(4)-CH3(5)|VL(6:1)-CL(7:2)'],
  ['IgG-scFv', 'VH(1:6)-CH1(2:7)-H(3)-CH2(4)-CH3(5)-L(8)-VH(9:11)-L(10)-VL(11:9)|VL(6:1)-CL(7:2)'],
  ['IgG-VHH', 'VH(1:6)-CH1(2:7)-H(3)-CH2(4)-CH3(5)-L(8)-VHH(9)|VL(6:1)-CL(7:2)'],
  ['DVD-Ig', 'VH(1:9)-L(2)-VH(3:11)-CH1(4:12)-H(5)-CH2(6)-CH3(7)|VL(9:1)-L(10)-VL(11:3)-CL(12:4)'],
  ['three-chain IgG-Fab', 'VH(1:10)-CH1(2:11)-L(3)-VH(4:12)-CH1(5:13)-H(6)-CH2(7)-CH3(8)|VL(10:1)-CL(11:2)|VL(12:4)-CL(13:5)'],
  ['scFv-Fc', 'VH(1:3)-L(2)-VL(3:1)-H(4)-CH2(5)-CH3(6)'],
  ['VHH-Fc', 'VHH(1)-H(2)-CH2(3)-CH3(4)'],
  ['hingeless X-Fc', 'X(1)-CH2(2)-CH3(3)'],
  ['symmetric Fc edits', 'H*(1)[MOD:STABILIZATION, NOTE:S228P]-CH2(2)-CH3*(3)[MOD:ENHANCEFCRN, NOTE:LS]'],
])('offers duplication for %s', (_format, abml) => {
  expect(inspectSymmetricFcCandidate(parseAbml(abml).molecule)).toBe('symmetric');
});

test.each([
  ['paired Fc', 'H(1:4)-CH2(2)-CH3(3)|H(4:1)-CH2(5)-CH3(6)'],
  ['unpaired IgG2/IgG3 Fc chains', 'H(1)-CH2(2)-CH3(3)|H(4)-CH2(5)-CH3(6)'],
  ['two hingeless Fc chains', 'CH2(1)-CH3(2)|CH2(3)-CH3(4)'],
  ['scFc', 'CH2(1)-CH3(2)-L(3)-CH2(4)-CH3(5)'],
  ['CH2-only fragment', 'H(1)-CH2(2)'],
  ['Fab', 'VH(1:3)-CH1(2:4)|VL(3:1)-CL(4:2)'],
])('shows no assembly prompt for %s', (_format, abml) => {
  expect(inspectSymmetricFcCandidate(parseAbml(abml).molecule)).toBe('none');
});

test.each([
  ['KiH knob', 'CH3>(3)'],
  ['KiH hole', 'CH3@(3)'],
  ['DD–KK', 'CH3+(3)[NOTE:DDKK-pos-D]'],
  ['ART-S3', 'CH3_(3)[NOTE:ARTS3-neg]'],
  ['cFAE', 'CH3*(3)[MOD:OTHER, NOTE:cFAE-F405L]'],
  ['legacy cFAE', 'CH3*(3)[MOD:OTHER,NOTE:cFAE-R409K]'],
  ['KiH S354C', 'CH3*(3)[MOD:DISULFIDE, NOTE:KIH-S354C]'],
  ['KiH Y349C', 'CH3*(3)[NOTE:Engineered Y349C]'],
])('asks for the complementary chain for AbML %s evidence', (_signature, ch3) => {
  expect(inspectSymmetricFcCandidate(parseAbml(`H(1)-CH2(2)-${ch3}`).molecule)).toBe('heterodimer');
});

async function numberedFc(reference: string, changes: readonly string[], presets: readonly string[]) {
  const substitutions = changes.map((name, index) => ({
    name, domain_position: index + 1, eu: Number(name.slice(1, -1)), observed: name.slice(-1), reference: name[0]!,
  }));
  const aseq = substitutions.map(({ observed }) => observed).join('') || 'ACDE';
  const eu: BackendEuNumbering = {
    scheme: 'EU', reference, aseq_sha256: await aseqSha256(aseq), reference_sha256: '0'.repeat(64),
    unnumbered: aseq.length - substitutions.length, residues: substitutions, substitutions, deletions: [], presets,
  };
  return {
    parsed: parseAbml(`CH2(1)-CH3(2)\nASEQ(2)=${aseq};`).molecule,
    annotation: { domain_id: 2, domain_type: 'CH3', eu },
  };
}

test.each([
  ['KiH knob', 'P01857', ['T366W'], 'heterodimer'],
  ['KiH hole', 'P01857', ['T366S', 'L368A', 'Y407V'], 'heterodimer'],
  ['partial KiH hole', 'P01857', ['T366S'], 'symmetric'],
  ['IgG1 cFAE', 'P01857', ['K409R'], 'heterodimer'],
  ['IgG1(REM) cFAE', 'Y14737', ['F405L'], 'heterodimer'],
  ['IgG4 cFAE', 'P01861', ['F405L', 'R409K'], 'heterodimer'],
  ['isolated IgG4 R409K', 'P01861', ['R409K'], 'symmetric'],
  ['IgG4 F405L alone', 'P01861', ['F405L'], 'symmetric'],
  ['DD–KK', 'P01857', ['K392D', 'K409D'], 'heterodimer'],
  ['ART-Ig', 'P01857', ['K439E'], 'heterodimer'],
  ['KiH S354C', 'P01857', ['S354C'], 'heterodimer'],
  ['KiH Y349C', 'P01857', ['Y349C'], 'heterodimer'],
  ['ZW1-A', 'P01857', ['T350V', 'L351Y', 'F405A', 'Y407V'], 'heterodimer'],
  ['partial ZW1-A', 'P01857', ['T350V', 'L351Y', 'F405A'], 'symmetric'],
  ['EW-RVT-B', 'Y14737', ['Q347R', 'D399V', 'F405T'], 'heterodimer'],
  ['LS', 'P01857', ['M428L', 'N434S'], 'symmetric'],
] as const)('classifies %s from numbered substitutions before pairing', async (_signature, reference, changes, expected) => {
  const { parsed, annotation } = await numberedFc(reference, changes, []);
  expect(inspectSymmetricFcCandidate(parsed, [annotation])).toBe(expected);
});

test.each(['KIH-knob', 'cFAE-F405L', 'DDKK-neg-K', 'ARTS3-neg', 'KIH-S354C', 'KIH-Y349C'])(
  'uses bound EU preset %s and ignores stale or unrelated records', async (preset) => {
    const { parsed, annotation } = await numberedFc('P01857', [], [preset]);
    expect(inspectSymmetricFcCandidate(parsed, [annotation])).toBe('heterodimer');
    expect(inspectSymmetricFcCandidate(parsed, [{ ...annotation, domain_id: 1, domain_type: 'CH2' }])).toBe('symmetric');
    const stale = { ...annotation, eu: { ...annotation.eu, aseq_sha256: '0'.repeat(64) } };
    expect(inspectSymmetricFcCandidate(parsed, [stale])).toBe('symmetric');
  },
);

test('offers duplication only when the doubled preview fits the chain limit', () => {
  const halfLimit = MAX_SEQUENCE_CHAINS / 2;
  const preview = (count: number) => parseAbml(['CH2(1)-CH3(2)',
    ...Array.from({ length: count - 1 }, (_, index) => `X(${index + 3})`)].join('|')).molecule;
  expect(inspectSymmetricFcCandidate(preview(halfLimit))).toBe('symmetric');
  expect(inspectSymmetricFcCandidate(preview(halfLimit + 1))).toBe('none');

  const input = Array.from({ length: halfLimit }, (_, index) => ({ name: `Chain ${index + 1}`, sequence: 'ACDE' }));
  expect(duplicateSymmetricChains(input)).toHaveLength(MAX_SEQUENCE_CHAINS);
  expect(() => duplicateSymmetricChains([...input, { name: 'Extra', sequence: 'FGHI' }])).toThrow('64 chains');
});

test('symmetric Fc assembly creates unique explicit chain copies and strips final translation stops only', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ molecules: [molecule] }));
  vi.stubGlobal('fetch', fetch);
  const pair = [{ name: 'HC', sequence: 'ACDE *' }, { name: 'HC (copy 2)', sequence: 'FGHI*' }];
  await annotateSequences(duplicateSymmetricChains(pair), DEFAULT_ANNOTATION_URL, signal());
  expect(JSON.parse(fetch.mock.calls[0]![1].body).text).toBe('>HC\nACDE\n>HC (copy 2)\nFGHI\n>HC (copy 3)\nACDE\n>HC (copy 2) (copy 2)\nFGHI');
  await expect(annotateSequences([{ name: 'HC', sequence: 'AC*DE' }], DEFAULT_ANNOTATION_URL, signal())).rejects.toThrow('valid amino-acid sequence');
});

test('lists distinct ambiguous residues for import warnings and copy confirmation', () => {
  expect(ambiguousResidues('ACDXXBZ')).toBe('BXZ');
  expect(ambiguousResidues('acdefg')).toBe('');
  expect(ambiguousResidues(null)).toBe('');
});

test('RF prevents automatic symmetric duplication', () => {
  expect(inspectSymmetricFcCandidate(parseAbml('CH2-CH3[NOTE:RF]').molecule)).toBe('heterodimer');
});

test('request validation keeps parameters for localized feedback', async () => {
  const { sequenceImportText } = await import('./sequence-import-language');
  const { SequenceRequestError } = await import('./sequence-request');
  const error = await annotateSequences([chains[0]!, chains[0]!], DEFAULT_ANNOTATION_URL, signal()).catch(e => e);
  expect(error).toBeInstanceOf(SequenceRequestError);
  expect(sequenceImportText('zh')(error.code, error.params)).toBe('链名“HC 1”重复。');
});
