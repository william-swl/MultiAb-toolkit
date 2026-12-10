#!/usr/bin/env node
import { constants, existsSync } from 'node:fs';
import { access, lstat, open, realpath, stat, writeFile } from 'node:fs/promises';
import { delimiter, dirname, extname, isAbsolute, join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { withChromium } from './chromium.mjs';

const usage = `Usage: multiab render INPUT -o OUTPUT [--id-column HEADER] [--abml-column HEADER]

Render a CSV, TSV (.tsv or .tab), or XLSX (first sheet) batch as a PDF.
  -o, --output PATH      Path for the PDF; existing files are not overwritten
      --id-column NAME   Override the inferred ID column
      --abml-column NAME Override the inferred AbML column
  -h, --help             Show this help

Set CHROMIUM_BIN to use a specific Chrome or Chromium executable.`;
const coreUrl = new URL('../packages/core/dist/index.js', import.meta.url);
const supportedInputs = new Set(['.csv', '.tsv', '.tab', '.xlsx']);

function parseCommand(args) {
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) return { help: true };
  const [command, ...renderArgs] = args;
  if (command !== 'render') throw new Error(command ? `Unknown command: ${command}` : 'A command is required.');
  const { values, positionals, tokens } = parseArgs({ args: renderArgs, allowPositionals: true, tokens: true, options: {
    help: { type: 'boolean', short: 'h' }, output: { type: 'string', short: 'o' },
    'id-column': { type: 'string' }, 'abml-column': { type: 'string' },
  } });
  const seen = new Set();
  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    if (seen.has(token.name)) throw new Error(`Option --${token.name} may only be specified once.`);
    if (typeof token.value === 'string' && !token.value.trim()) throw new Error(`Option --${token.name} requires a non-empty value.`);
    seen.add(token.name);
  }
  if (values.help) return { help: true };
  if (positionals.length !== 1 || !positionals[0].trim()) throw new Error('Provide exactly one input file.');
  if (!values.output) throw new Error('Specify the output PDF path with -o or --output.');
  return { input: positionals[0], output: values.output, columns: values };
}

async function executablePath(candidate) {
  try {
    const path = await realpath(resolve(candidate));
    if (!(await stat(path)).isFile()) return undefined;
    await access(path, constants.X_OK);
    return path;
  } catch {
    return undefined;
  }
}

async function browserExecutable() {
  const override = process.env.CHROMIUM_BIN;
  const windows = process.platform === 'win32';
  const folders = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  const names = windows ? ['chrome.exe', 'msedge.exe'] : ['google-chrome', 'chromium', 'chromium-browser', 'google-chrome-stable'];
  const candidates = [];
  if (override === undefined) {
    candidates.push(...folders.flatMap((folder) => names.map((name) => join(folder, name))));
    if (process.platform === 'darwin') {
      candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium');
    }
  } else if (override.trim()) {
    if (isAbsolute(override) || (windows ? /[\\/]/ : /\//).test(override)) candidates.push(override);
    else candidates.push(...folders.map((folder) => join(folder, override)));
  }
  for (const candidate of candidates) {
    const path = await executablePath(candidate);
    if (path) return path;
  }
  if (override !== undefined) throw new Error(`CHROMIUM_BIN is not an executable file: ${override || '(empty)'}`);
  throw new Error('Set CHROMIUM_BIN to a Chromium or Google Chrome executable.');
}

async function readInput(input, maxBytes) {
  // Nonblocking open also avoids hanging on a FIFO substituted after preflight.
  const sizeError = () => new Error(`Input exceeds the ${maxBytes}-byte batch limit: ${input}`);
  const check = (info) => {
    if (!info.isFile()) throw new Error(`Input is not a regular file: ${input}`);
    if (info.size > maxBytes) throw sizeError();
  };
  try {
    check(await stat(input));
    const handle = await open(input, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    try {
      const info = await handle.stat();
      check(info);
      const bytes = Buffer.allocUnsafe(info.size + 1);
      let length = 0;
      while (length < bytes.length) {
        const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      if (length > maxBytes) throw sizeError();
      if (length !== info.size) throw new Error(`Input changed while reading: ${input}`);
      return bytes.subarray(0, length);
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (!error.code) throw error;
    throw new Error(`Cannot read input file ${input}: ${error.code}`, { cause: error });
  }
}

async function preflightOutput(output) {
  const folder = dirname(output);
  if (output.endsWith(sep) || (process.platform === 'win32' && output.endsWith('/'))) {
    throw new Error(`Output must be a file path: ${output}`);
  }
  const existing = await lstat(output).catch((error) => {
    if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
  });
  if (existing) throw new Error(`Output already exists: ${output}`);
  try {
    if (!(await stat(folder)).isDirectory()) throw new Error('not a directory');
    await access(folder, constants.W_OK | constants.X_OK);
  } catch (error) {
    throw new Error(`Output folder is missing, not a directory, or not writable: ${folder}`, { cause: error });
  }
}

async function printPdf(chrome, html, signal) {
  return withChromium(chrome, async ({ request, evaluate }) => {
    const { frameTree } = await request('Page.getFrameTree');
    await request('Page.setDocumentContent', { frameId: frameTree.frame.id, html });
    await evaluate('Promise.all([document.fonts.ready, ...Array.from(document.images, (image) => image.decode())]).then(() => true)');
    const { data } = await request('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
    return Buffer.from(data, 'base64');
  }, { signal });
}

async function render({ input, output, columns }, signal) {
  const extension = extname(input).toLowerCase();
  if (!supportedInputs.has(extension)) throw new Error(`Unsupported input format: ${input}. Use CSV, TSV, TAB, or XLSX.`);
  await preflightOutput(output);
  if (!existsSync(coreUrl)) throw new Error('Build the workspace first with npm run build.');
  const { MAX_BATCH_BYTES, batchInputs, batchReportHtml, batchTableFromSheet, inferBatchMapping, readBatchTable, renderBatchRow } = await import(coreUrl.href);
  if (!Number.isSafeInteger(MAX_BATCH_BYTES) || typeof batchTableFromSheet !== 'function') {
    throw new Error('The core build is out of date. Run npm run build.');
  }
  const bytes = await readInput(input, MAX_BATCH_BYTES);
  signal.throwIfAborted();
  let table;
  if (extension === '.xlsx') {
    const { readSheet } = await import('read-excel-file/node');
    let sheet;
    try {
      sheet = await readSheet(bytes, 1);
    } catch (error) {
      throw new Error(`Cannot read the first sheet of ${input}: ${error.message}`, { cause: error });
    }
    table = batchTableFromSheet(sheet);
  } else {
    table = readBatchTable(bytes.toString('utf8'), extension === '.csv' ? ',' : '\t');
  }
  const mapping = inferBatchMapping(table);
  for (const [option, field] of [['id-column', 'id'], ['abml-column', 'abml']]) {
    if (columns[option] === undefined) continue;
    mapping[field] = table.headers.indexOf(columns[option]);
    if (mapping[field] < 0) throw new Error(`Column not found for --${option}: ${columns[option]}. Available columns: ${table.headers.join(', ')}`);
  }
  const inputs = batchInputs(table, mapping);
  const chrome = await browserExecutable();
  signal.throwIfAborted();
  const results = inputs.map((row) => renderBatchRow(row));
  const pdf = await printPdf(chrome, batchReportHtml(results,
    row => row.svg && renderBatchRow(row, { pdfMutationKey: true }).svg), signal);
  signal.throwIfAborted();
  try {
    await writeFile(output, pdf, { flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Output already exists: ${output}`);
    throw error;
  }
  signal.throwIfAborted();
  console.log(`Wrote ${output}: ${results.length} rows, ${results.filter(({ status }) => status === 'error').length} errors, ${results.filter(({ status }) => status === 'warning').length} warnings.`);
}

async function main() {
  let args;
  try {
    args = parseCommand(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\n\n${usage}`);
    process.exitCode = 1;
    return;
  }
  if (args.help) {
    console.log(usage);
    return;
  }
  const controller = new AbortController();
  const interrupt = (signal) => {
    if (controller.signal.aborted) return;
    process.exitCode = signal === 'SIGINT' ? 130 : 143;
    controller.abort(new Error(`Interrupted by ${signal}.`));
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  try {
    await render(args, controller.signal);
  } catch (error) {
    console.error(controller.signal.reason?.message ?? (error instanceof Error ? error.message : error));
    process.exitCode ??= 1;
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
}

await main();
