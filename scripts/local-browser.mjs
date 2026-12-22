import { readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { withChromium } from '../bin/chromium.mjs';

export async function withBrowser(run) {
  const chrome = process.env.CHROMIUM_BIN;
  if (!chrome) throw new Error('Set CHROMIUM_BIN to a local Chromium or Google Chrome executable.');
  const base = new URL(process.env.MULTIAB_TEST_URL ?? 'http://localhost:5173');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) throw new Error('Browser acceptance requires a local development origin.');
  await withChromium(chrome, async (browser) => {
    await browser.request('Network.enable');
    // Exercise the workbench with its local font fallbacks, without waiting on the font CDN.
    await browser.request('Network.setBlockedURLs', { urls: ['https://fonts.googleapis.com/*', 'https://fonts.gstatic.com/*'] });
    await run({ ...browser, base });
  });
}

export function pdfText(path) {
  if (process.platform === 'darwin') {
    const extract = 'import Foundation; import PDFKit; let doc = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1]))!; print(doc.string!)';
    return execFileSync('swift', ['-e', extract, path], { encoding: 'utf8' });
  }
  return execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' });
}

export function sessionDownload(directory, until) {
  return until(async () => (await readdir(directory)).find(name => name.endsWith('-session.json')), 'session download');
}

/** Waits for the newest `<base>-YYYY-MM-DD-HHmmss.<extension>` export in the download directory. */
export function exportedFile(directory, until, base, extension) {
  const pattern = new RegExp(`^${base}-\\d{4}-\\d{2}-\\d{2}-\\d{6}\\.${extension}$`);
  return until(async () => (await readdir(directory)).filter(name => pattern.test(name)).sort().at(-1), `${base} download`);
}
