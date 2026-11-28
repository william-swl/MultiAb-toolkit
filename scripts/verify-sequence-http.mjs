import assert from 'node:assert/strict';

export function loopbackEndpoint(value) {
  const url = new URL(value);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Sequence HTTP acceptance only sends synthetic data to an explicit loopback endpoint.');
  }
  return url.href;
}

export async function verifySequenceHttp(endpoint, origin, { text, response: expected }) {
  function fetchLocal(options) {
    return fetch(endpoint, { ...options, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  }
  function preflight(requestOrigin) {
    return fetchLocal({ method: 'OPTIONS', headers: { origin: requestOrigin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
  }
  function annotate(body) {
    return fetchLocal({ method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }

  const readiness = await fetch(new URL('/healthz', endpoint), { signal: AbortSignal.timeout(15_000) });
  assert.equal(readiness.status, 200);
  assert.deepEqual(await readiness.json(), { status: 'ready' });

  const allowed = await preflight(origin);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('access-control-allow-origin'), origin);
  const denied = await preflight('https://invalid.example');
  assert.equal(denied.status, 400);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);

  const csv = await annotate({ format: 'csv', text });
  assert.equal(csv.status, 200);
  assert.equal(csv.headers.get('access-control-allow-origin'), origin);
  assert.deepEqual(await csv.json(), expected);

  const fasta = await annotate({ format: 'fasta', text: '>a\nACDE\n', id: '模拟未识别' });
  assert.equal(fasta.status, 200);
  assert.deepEqual(await fasta.json(), { molecules: expected.molecules.filter(({ id }) => id === '模拟未识别') });

  const invalid = await annotate({ format: 'fasta', text: '>a\nAC1\n' });
  assert.equal(invalid.status, 422);
  assert.match((await invalid.json()).detail, /Invalid amino-acid sequence/);
  const invalidSchema = await annotate({ format: 'not-a-format', text: '>a\nACDE\n' });
  assert.equal(invalidSchema.status, 422);
}
