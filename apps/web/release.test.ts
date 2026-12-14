import { afterEach, expect, it, vi } from 'vitest';
import { version } from './package.json';

const current = 'v' + version;

vi.mock('node:child_process', () => ({ execFileSync: () => 'abc\n' }));
vi.mock('node:fs', () => ({ readFileSync: () => JSON.stringify({
  action: 'published', release: { draft: process.env.DRAFT === 'yes', tag_name: process.env.EVENT_TAG },
}) }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each([
  ['', 'no', '', '', '', current],
  ['push', 'no', 'abc', 'v1.2.0', '', current],
  ['release', 'yes', 'abc', 'v1.2.0', 'v1.2.0', current],
  ['release', 'no', 'abc', current, current, current],
  ['release', 'no', 'abc', 'v2', current, null],
  ['release', 'no', 'def', current, current, null],
  ['release', 'no', 'abc', 'v9.9.9', 'v9.9.9', null],
] as const)('checks version for event=%s draft=%s commit=%s ref=%s tag=%s', async (event, draft, sha, ref, tag, expected) => {
  vi.stubEnv('GITHUB_EVENT_NAME', event).stubEnv('DRAFT', draft).stubEnv('EVENT_TAG', tag)
    .stubEnv('GITHUB_SHA', sha).stubEnv('GITHUB_REF', 'refs/tags/' + ref);
  const config = import('./vite.config');
  if (expected === null) await expect(config).rejects.toThrow(/mismatch/);
  else expect((await config).default.define?.__RELEASE_TAG__).toBe(JSON.stringify(expected));
});
