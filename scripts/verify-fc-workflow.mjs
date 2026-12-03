import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const webRoot = fileURLToPath(new URL('../apps/web/', import.meta.url));
const chromeNames = process.platform === 'darwin'
  ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium']
  : (process.env.PATH ?? '').split(':').filter(Boolean).flatMap(dir =>
    ['google-chrome', 'chromium', 'chromium-browser'].map(name => resolve(dir, name)));
const chrome = process.env.CHROMIUM_BIN || chromeNames.find(existsSync);
if (!chrome) throw Error('Install Chrome or set CHROMIUM_BIN to a local Chromium executable.');

const server = await createServer({ root: webRoot, server: { host: '127.0.0.1', port: 0, hmr: false } });
try {
  await server.listen();
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw Error('Could not bind the editor verification server.');
  const symmetricIgg = process.argv.includes('--symmetric-igg-only');
  const script = fileURLToPath(new URL(symmetricIgg ? './verify-editor-import-browser.mjs' : './verify-editor-browser.mjs', import.meta.url));
  const args = symmetricIgg ? [script, '--symmetric-igg-only'] : [script];
  await new Promise((fulfill, reject) => {
    const child = spawn(process.execPath, args, {
      env: { ...process.env, CHROMIUM_BIN: chrome, MULTIAB_TEST_URL: `http://127.0.0.1:${address.port}` }, stdio: 'inherit',
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 ? fulfill() : reject(Error(`Editor browser verification failed (${signal ?? code}).`)));
  });
} finally {
  await server.close();
}
