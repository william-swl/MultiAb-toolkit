import { afterEach, expect, test, vi } from 'vitest';
import { aseqSha256 } from '@multiab/core';
import type { DomainAnnotation, DomainAnnotationRequest } from '@multiab/core';
import { annotateDomain, annotateSequenceCsv, annotateSequences, DEFAULT_ANNOTATION_URL, loadAnnotationEndpoint, readFasta, rememberAnnotationEndpoint, symmetricIggChains } from './sequence-request';

const chains = [{ name: 'HC 1', sequence: 'acd\ne' }, { name: 'LC 1', sequence: 'FGHI' }];
const molecule = { id: 'Molecule 1', abml: 'X(1)|X(2)', pending: ['Review pairing'], specificity_note: 'Unconfirmed' };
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
    { ...molecule, domain_annotations: [domain], structure_annotations: annotations },
  ] })));
  const expected = { ...molecule, annotations, domainAnnotations: [domain] };
  await expect(annotateSequences(chains, DEFAULT_ANNOTATION_URL, signal())).resolves.toEqual(expected);
  await expect(annotateSequenceCsv('ID,Chain,Sequence', DEFAULT_ANNOTATION_URL)).resolves.toEqual([expected]);
});

test('preserves the topology and reports invalid optional evidence', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ molecules: [{ ...molecule, domain_annotations: [{ domain_id: '1' }] }] })));
  await expect(annotateSequences(chains, DEFAULT_ANNOTATION_URL, signal())).resolves.toEqual({
    ...molecule, pending: [...molecule.pending, 'The sequence service returned unreadable domain annotations.'],
  });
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

test('symmetric IgG creates unique explicit chain copies and strips final translation stops only', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ molecules: [molecule] }));
  vi.stubGlobal('fetch', fetch);
  const pair = [{ name: 'HC', sequence: 'ACDE *' }, { name: 'HC (copy 2)', sequence: 'FGHI*' }];
  await annotateSequences(symmetricIggChains(pair), DEFAULT_ANNOTATION_URL, signal());
  expect(JSON.parse(fetch.mock.calls[0]![1].body).text).toBe('>HC\nACDE\n>HC (copy 2)\nFGHI\n>HC (copy 3)\nACDE\n>HC (copy 2) (copy 2)\nFGHI');
  await expect(annotateSequences([{ name: 'HC', sequence: 'AC*DE' }], DEFAULT_ANNOTATION_URL, signal())).rejects.toThrow('valid amino-acid sequence');
});
