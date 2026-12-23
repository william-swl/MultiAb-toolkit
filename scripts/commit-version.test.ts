import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

const script = resolve(__dirname, 'commit-version.mjs');
let repo = '';

const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
const read = (file: string): string => readFileSync(join(repo, file), 'utf8');
const write = (file: string, text: string): void => {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), text);
};
const json = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';
const staged = (file: string): string => git('show', ':' + file);

function fixtures(version: string): Record<string, string> {
  return {
    'package.json': json({ name: 'multiab-toolkit', version, workspaces: ['packages/core', 'apps/web'] }),
    'apps/web/package.json': json({ name: '@multiab/web', version, dependencies: { '@multiab/core': version, react: '19.3.1' } }),
    'packages/core/package.json': json({ name: '@multiab/core', version }),
    'package-lock.json': json({
      name: 'multiab-toolkit', version, lockfileVersion: 3,
      packages: {
        '': { name: 'multiab-toolkit', version },
        'apps/web': { name: '@multiab/web', version, dependencies: { '@multiab/core': version, react: '19.3.1' } },
        'node_modules/@multiab/core': { resolved: 'packages/core', link: true },
        'packages/core': { name: '@multiab/core', version },
        'node_modules/react': { version: '19.3.1' },
      },
    }),
  };
}

function bumpRun(env: Record<string, string> = {}): { code: number; stderr: string } {
  try {
    execFileSync('node', [script], { cwd: repo, env: { ...process.env, MULTIAB_BUMP: '', ...env }, stdio: 'pipe' });
    return { code: 0, stderr: '' };
  } catch (error) {
    const failure = error as { status: number; stderr: Buffer };
    return { code: failure.status, stderr: failure.stderr.toString() };
  }
}

const versions = (read_: (file: string) => string): string[] => [
  JSON.parse(read_('package.json')).version, JSON.parse(read_('apps/web/package.json')).version,
  JSON.parse(read_('apps/web/package.json')).dependencies['@multiab/core'], JSON.parse(read_('packages/core/package.json')).version,
  JSON.parse(read_('package-lock.json')).version, JSON.parse(read_('package-lock.json')).packages[''].version,
  JSON.parse(read_('package-lock.json')).packages['apps/web'].version,
  JSON.parse(read_('package-lock.json')).packages['apps/web'].dependencies['@multiab/core'],
  JSON.parse(read_('package-lock.json')).packages['packages/core'].version,
];
const all = (version: string): string[] => Array(9).fill(version);

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'commit-version-'));
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  for (const [file, text] of Object.entries(fixtures('0.2.2'))) write(file, text);
  git('add', '.');
  git('commit', '-q', '-m', 'base');
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

test('bumps patch by default across manifests, internal dependency and lockfile', () => {
  write('notes.txt', 'change');
  git('add', '.');
  expect(bumpRun().code).toBe(0);
  expect(versions(read)).toEqual(all('0.2.3'));
  expect(versions(staged)).toEqual(all('0.2.3'));
  expect(JSON.parse(read('package-lock.json')).packages['node_modules/react'].version).toBe('19.3.1');
  expect(JSON.parse(read('apps/web/package.json')).dependencies.react).toBe('19.3.1');
});

test('MULTIAB_BUMP=minor bumps minor and zeroes patch, then the next commit returns to patch', () => {
  write('notes.txt', 'one');
  git('add', '.');
  expect(bumpRun({ MULTIAB_BUMP: 'minor' }).code).toBe(0);
  expect(versions(staged)).toEqual(all('0.3.0'));
  git('commit', '-q', '-m', 'minor', '--no-verify');
  write('notes.txt', 'two');
  git('add', '.');
  expect(bumpRun().code).toBe(0);
  expect(versions(staged)).toEqual(all('0.3.1'));
});

test('retrying the same commit never bumps twice, even after switching from minor to the default', () => {
  write('notes.txt', 'change');
  git('add', '.');
  bumpRun();
  bumpRun();
  expect(versions(staged)).toEqual(all('0.2.3'));
  bumpRun({ MULTIAB_BUMP: 'minor' });
  expect(versions(staged)).toEqual(all('0.3.0'));
  bumpRun();
  expect(versions(staged)).toEqual(all('0.2.3'));
  expect(versions(read)).toEqual(all('0.2.3'));
});

test('rejects an unknown MULTIAB_BUMP value without touching files', () => {
  const result = bumpRun({ MULTIAB_BUMP: 'major' });
  expect(result.code).not.toBe(0);
  expect(result.stderr).toContain('MULTIAB_BUMP');
  expect(versions(read)).toEqual(all('0.2.2'));
});

test('keeps unstaged edits out of the index while bumping the working tree', () => {
  write('package.json', json({ name: 'multiab-toolkit', version: '0.2.2', workspaces: ['packages/core', 'apps/web'], scripts: { staged: 'a' } }));
  git('add', 'package.json');
  write('package.json', json({ name: 'multiab-toolkit', version: '0.2.2', workspaces: ['packages/core', 'apps/web'], scripts: { staged: 'a', unstaged: 'b' } }));
  expect(bumpRun().code).toBe(0);
  expect(JSON.parse(staged('package.json'))).toMatchObject({ version: '0.2.3', scripts: { staged: 'a' } });
  expect(JSON.parse(staged('package.json')).scripts.unstaged).toBeUndefined();
  expect(JSON.parse(read('package.json'))).toMatchObject({ version: '0.2.3', scripts: { unstaged: 'b' } });
});

test('preserves manifest formatting outside the version fields', () => {
  write('packages/core/package.json', '{\n  "name": "@multiab/core",\n  "version": "0.2.2",\n  "files": ["dist"]\n}\n');
  git('add', '.');
  bumpRun();
  expect(read('packages/core/package.json')).toBe('{\n  "name": "@multiab/core",\n  "version": "0.2.3",\n  "files": ["dist"]\n}\n');
});

test('reports a version that is not derived from HEAD and leaves every file alone', () => {
  write('apps/web/package.json', fixtures('0.9.0')['apps/web/package.json']!);
  const result = bumpRun();
  expect(result.code).not.toBe(0);
  expect(result.stderr).toContain('apps/web/package.json');
  expect(JSON.parse(read('package.json')).version).toBe('0.2.2');
});

test('does nothing before the first commit', () => {
  const fresh = mkdtempSync(join(tmpdir(), 'commit-version-empty-'));
  execFileSync('git', ['init', '-q'], { cwd: fresh });
  const out = execFileSync('node', [script], { cwd: fresh, encoding: 'utf8' });
  expect(out).toBe('');
  rmSync(fresh, { recursive: true, force: true });
});

test('a real commit through the hook records the bumped version', () => {
  const hooks = join(repo, 'hooks');
  write('hooks/pre-commit', `#!/bin/sh\nnode ${JSON.stringify(script)} || exit 1\n`);
  execFileSync('chmod', ['+x', join(hooks, 'pre-commit')]);
  git('config', 'core.hooksPath', hooks);
  write('notes.txt', 'change');
  git('add', 'notes.txt');
  git('commit', '-q', '-m', 'feature');
  expect(versions((file) => git('show', 'HEAD:' + file))).toEqual(all('0.2.3'));
  expect(git('status', '--short', '--', 'package.json', 'package-lock.json')).toBe('');
});
