import { readFileSync } from 'node:fs';
const source = readFileSync(process.env.ABML_CORPUS ?? new URL('./fixtures/abydraw-supplement-2.txt', import.meta.url), 'utf8');
export const entries = [...source.matchAll(/^([^\r\n]+)\r?\n-{3,}\r?\n([\s\S]*?)(?=\r?\n[\t ]*\r?\n|(?![\s\S]))/gm)]
  .map(([, label = '', input = '']) => [label, input.trim()] as const);
