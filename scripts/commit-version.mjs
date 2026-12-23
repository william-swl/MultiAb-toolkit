#!/usr/bin/env node
// Bumps the project version for the commit being made. Base is HEAD, so retries never double-bump.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MANIFESTS = ['package.json', 'apps/web/package.json', 'packages/core/package.json'];
const LOCKFILE = 'package-lock.json';
const LOCK_PROJECTS = ['', 'apps/web', 'packages/core'];
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

const git = (args, options = {}) => execFileSync('git', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...options });
const fail = message => {
  console.error(`commit-version: ${message}`);
  process.exit(1);
};

function bump(version, kind) {
  const [, major, minor, patch] = version.match(SEMVER) ?? fail(`unsupported version "${version}"`);
  return kind === 'minor' ? `${major}.${Number(minor) + 1}.0` : `${major}.${minor}.${Number(patch) + 1}`;
}

function replaceVersion(text, from, to) {
  const next = text
    .replace(/^( {2}"version": ")[^"]+(")/m, `$1${to}$2`)
    .replace(new RegExp(`("@multiab/[^"]+": ")${from.replaceAll('.', '\\.')}(")`, 'g'), `$1${to}$2`);
  return next;
}

function replaceLockVersion(text, from, to) {
  const lock = JSON.parse(text);
  lock.version = to;
  for (const key of LOCK_PROJECTS) {
    const project = lock.packages?.[key];
    if (!project) continue;
    project.version = to;
    for (const group of ['dependencies', 'devDependencies']) {
      for (const [name, value] of Object.entries(project[group] ?? {})) {
        if (name.startsWith('@multiab/') && value === from) project[group][name] = to;
      }
    }
  }
  return JSON.stringify(lock, null, 2) + '\n';
}

const versionOf = (name, text) => JSON.parse(text).version ?? fail(`${name} has no version`);

const kindInput = process.env.MULTIAB_BUMP ?? '';
if (!['', 'patch', 'minor'].includes(kindInput)) fail(`MULTIAB_BUMP must be "patch" or "minor", got "${kindInput}"`);
const kind = kindInput || 'patch';

const root = git(['rev-parse', '--show-toplevel']).trim();
try {
  git(['rev-parse', '--verify', 'HEAD'], { cwd: root });
} catch {
  process.exit(0);
}

const base = versionOf('HEAD:package.json', git(['show', 'HEAD:package.json'], { cwd: root }));
const target = bump(base, kind);
// A retry may follow a failed attempt that bumped the other way; these are the only versions this script writes.
const known = new Set([base, bump(base, 'patch'), bump(base, 'minor')]);

const files = [...MANIFESTS, LOCKFILE];
const edit = (file, text, from) => (file === LOCKFILE ? replaceLockVersion(text, from, target) : replaceVersion(text, from, target));
const plans = files.map(file => {
  const staged = git(['show', `:${file}`], { cwd: root });
  const worktree = readFileSync(join(root, file), 'utf8');
  for (const [where, text] of [['index', staged], ['working tree', worktree]]) {
    const version = versionOf(file, text);
    if (!known.has(version)) fail(`${file} (${where}) is at ${version}, which is not derived from HEAD ${base}. Restore it or bump manually without the hook.`);
  }
  return { file, staged, worktree };
});

for (const { file, staged, worktree } of plans) {
  const stagedNext = edit(file, staged, versionOf(file, staged));
  const worktreeNext = edit(file, worktree, versionOf(file, worktree));
  if (worktreeNext !== worktree) writeFileSync(join(root, file), worktreeNext);
  if (stagedNext !== staged) {
    const blob = git(['hash-object', '-w', '--stdin'], { cwd: root, input: stagedNext }).trim();
    const mode = git(['ls-files', '-s', '--', file], { cwd: root }).split(' ')[0];
    git(['update-index', '--cacheinfo', `${mode},${blob},${file}`], { cwd: root });
  }
}
console.log(`commit-version: ${base} -> ${target}`);
