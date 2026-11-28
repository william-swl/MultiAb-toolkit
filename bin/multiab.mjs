#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { parseArgs } from 'node:util';
import { withChromium } from './chromium.mjs';

const usage = 'Usage: multiab render input.csv -o out.pdf [--id-column HEADER] [--abml-column HEADER]';
const coreUrl = new URL('../packages/core/dist/index.js', import.meta.url);

function browserExecutable() {
  if (process.env.CHROMIUM_BIN) return process.env.CHROMIUM_BIN;
  const names = process.platform === 'win32' ? ['chrome.exe', 'msedge.exe'] : ['google-chrome', 'chromium', 'chromium-browser', 'google-chrome-stable'];
  const candidates = (process.env.PATH ?? '').split(delimiter).flatMap((folder) => folder ? names.map((name) => join(folder, name)) : []);
  candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium');
  const found = candidates.find(existsSync);
  if (!found) throw new Error('Set CHROMIUM_BIN to a Chromium or Google Chrome executable.');
  return found;
}

async function printPdf(html, output) {
  await withChromium(browserExecutable(), async ({ request, evaluate }) => {
    const { frameTree } = await request('Page.getFrameTree');
    await request('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
    await evaluate('document.fonts.ready.then(() => true)');
    const { data } = await request('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
    await writeFile(output, Buffer.from(data, 'base64'), { flag: 'wx' });
  });
}

try {
  const [command, ...args] = process.argv.slice(2);
  if (command === '--help' || args.includes('--help')) console.log(usage);
  else {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
      output: { type: 'string', short: 'o' }, 'id-column': { type: 'string' }, 'abml-column': { type: 'string' },
    } });
    const [input] = positionals;
    if (command !== 'render' || positionals.length !== 1 || !input || !values.output) throw new Error(usage);
    const existing = await lstat(values.output).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (existing) throw new Error(`Output already exists: ${values.output}`);
    if (!existsSync(coreUrl)) throw new Error('Build the workspace first with npm run build.');
    const { batchInputs, batchReportHtml, inferBatchMapping, readBatchTable, renderBatchRow } = await import(coreUrl.href);
    const table = readBatchTable(await readFile(input, 'utf8'), /\.(tsv|tab)$/i.test(input) ? '\t' : ',');
    const mapping = inferBatchMapping(table);
    for (const [option, field] of [['id-column', 'id'], ['abml-column', 'abml']]) {
      if (values[option] === undefined) continue;
      mapping[field] = table.headers.indexOf(values[option]);
      if (mapping[field] < 0) throw new Error(`Column not found for --${option}: ${values[option]}. Available columns: ${table.headers.join(', ')}`);
    }
    const results = batchInputs(table, mapping).map((row) => renderBatchRow(row));
    await printPdf(batchReportHtml(results), values.output);
    console.log(`Wrote ${values.output}: ${results.length} rows, ${results.filter(({ status }) => status === 'error').length} errors, ${results.filter(({ status }) => status === 'warning').length} warnings.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
