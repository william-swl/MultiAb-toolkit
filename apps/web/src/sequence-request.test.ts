import { afterEach, expect, test, vi } from 'vitest';
import { annotateSequences, DEFAULT_ANNOTATION_URL, readFasta } from './sequence-request';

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
