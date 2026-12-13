import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';

// Regression tests for CLI fixes in d6a4bfe and 981263e. See docs/en/guide/batch-and-cli.md for CLI behavior.
// None of these cases reach Chromium: every error is raised before the browser is located.
const root = fileURLToPath(new URL('..', import.meta.url));
const cli = join(root, 'bin/multiab.mjs');
let folder = '';

interface CliResult { status: number | null; stderr: string; stdout: string }

function run(...args: string[]): CliResult {
  const { status, stderr, stdout } = spawnSync(process.execPath, [cli, ...args], {
    cwd: folder, encoding: 'utf8', timeout: 20_000, env: { ...process.env, CHROMIUM_BIN: join(folder, 'no-browser') },
  });
  return { status, stderr, stdout };
}

beforeAll(() => {
  // The column checks import packages/core/dist, so build it from the current sources (about 1.5 s).
  execFileSync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', join(root, 'packages/core/tsconfig.build.json')], { stdio: 'pipe' });
  folder = mkdtempSync(join(tmpdir(), 'multiab-cli-'));
  writeFileSync(join(folder, 'input.csv'), 'Sample,Format\nA,VHH\n');
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

test.each([
  ['--id-column', 'Missing', '--abml-column', 'Format'],
  ['--id-column', 'Sample', '--abml-column', 'AbML'],
])('reports an unknown column override with the available headers (%s %s %s %s)', (...overrides) => {
  const result = run('render', 'input.csv', '-o', 'out.pdf', ...overrides);
  const option = overrides[1] === 'Missing' ? '--id-column: Missing' : '--abml-column: AbML';
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`Column not found for ${option}. Available columns: Sample, Format`);
});

test.each([
  [[], 'A command is required.'],
  [['draw', 'input.csv'], 'Unknown command: draw'],
  [['render', 'input.csv', '-o', 'a.pdf', '--output', 'b.pdf'], 'Option --output may only be specified once.'],
  [['render', 'input.csv', '-o', 'out.pdf', '--id-column', ' '], 'Option --id-column requires a non-empty value.'],
  [['render', 'input.csv', 'other.csv', '-o', 'out.pdf'], 'Provide exactly one input file.'],
  [['render', 'input.csv'], 'Specify the output PDF path with -o or --output.'],
])('rejects invalid arguments with usage: %j', (args, message) => {
  const result = run(...args);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(message);
  expect(result.stderr).toContain('Usage: multiab render INPUT -o OUTPUT');
});

test('rejects unsupported input formats before touching the output', () => {
  writeFileSync(join(folder, 'input.json'), '[]');
  const result = run('render', 'input.json', '-o', 'out.pdf');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Unsupported input format: input.json. Use CSV, TSV, TAB, or XLSX.');
});

test('never overwrites an existing output file', () => {
  writeFileSync(join(folder, 'existing.pdf'), 'keep');
  const result = run('render', 'input.csv', '-o', 'existing.pdf');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Output already exists: existing.pdf');
  expect(readFileSync(join(folder, 'existing.pdf'), 'utf8')).toBe('keep');
});

test('reports a missing output folder', () => {
  const result = run('render', 'input.csv', '-o', join('missing', 'out.pdf'));
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Output folder is missing, not a directory, or not writable: missing');
});

test('rejects an input path that is not a regular file', () => {
  mkdirSync(join(folder, 'folder.csv'));
  const result = run('render', 'folder.csv', '-o', 'out.pdf');
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Input is not a regular file: folder.csv');
});
