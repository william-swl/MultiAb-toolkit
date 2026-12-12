import { afterEach, expect, it, vi } from 'vitest';

vi.mock('node:child_process', () => ({ execFileSync: () => 'abc\n' }));
vi.mock('node:fs', () => ({ readFileSync: () => JSON.stringify({
  action: 'published', release: { draft: process.env.DRAFT === 'yes', tag_name: 'v1.2.0' },
}) }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

// docs/development.md
it.each([
  ['push', 'no', 'abc', 'v1.2.0', ''],
  ['release', 'yes', 'abc', 'v1.2.0', ''],
  ['release', 'no', 'abc', 'v1.2.0', 'v1.2.0'],
  ['release', 'no', 'abc', 'v2', null],
  ['release', 'no', 'def', 'v1.2.0', null],
] as const)('checks release %s draft=%s commit=%s tag=%s', async (event, draft, sha, tag, expected) => {
  vi.stubEnv('GITHUB_EVENT_NAME', event).stubEnv('DRAFT', draft)
    .stubEnv('GITHUB_SHA', sha).stubEnv('GITHUB_REF', 'refs/tags/' + tag);
  const config = import('./vite.config');
  if (expected === null) await expect(config).rejects.toThrow(/mismatch/);
  else expect((await config).default.define?.__RELEASE_TAG__).toBe(JSON.stringify(expected));
});
