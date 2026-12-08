import type { BatchTable } from '@multiab/core';
import { annotateSequenceCsv, MAX_SEQUENCE_CHAINS } from './sequence-request';
import type { SequenceMolecule } from './sequence-request';

// Preserve the existing AbML workflow for tables that also have an AbML column.
export function sequenceBatchColumns(table: BatchTable, abmlColumn: number): number[] | undefined {
  if (abmlColumn >= 0) return undefined;
  const names = table.headers.map((header) => header.trim().toLowerCase());
  const required = ['id', 'chain', 'sequence'];
  if (!required.every((name) => names.includes(name) && names.indexOf(name) === names.lastIndexOf(name))) return undefined;
  return required.map((name) => names.indexOf(name));
}

const csvField = (value: string): string => `"${value.replaceAll('"', '""')}"`;
const CSV_HEADER = 'ID,Chain,Sequence';
const MAX_BATCH_CHARACTERS = 400_000;

function sequenceGroups(table: BatchTable, columns: readonly number[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const [index, row] of table.rows.entries()) {
    const fields = columns.map((column) => row[column]?.trim() ?? '');
    const [id] = fields;
    if (!id || fields.some((value) => !value)) throw new Error(`Data row ${index + 1} needs an ID, Chain and Sequence.`);
    const lines = groups.get(id) ?? [];
    lines.push(fields.map(csvField).join(','));
    groups.set(id, lines);
    if (lines.length > MAX_SEQUENCE_CHAINS) throw new Error(`“${id}” has more than ${MAX_SEQUENCE_CHAINS} chains.`);
  }
  return groups;
}

export async function annotateBatchSequences(table: BatchTable, columns: readonly number[], endpoint: string,
  progress: (done: number, total: number) => void): Promise<SequenceMolecule[]> {
  const groups = sequenceGroups(table, columns);
  const result: SequenceMolecule[] = [];
  let ids: string[] = [];
  let lines: string[] = [];
  let characters = CSV_HEADER.length;

  async function submit(): Promise<void> {
    const response = await annotateSequenceCsv([CSV_HEADER, ...lines].join('\r\n'), endpoint);
    if (response.length !== ids.length || response.some((molecule, index) => molecule.id !== ids[index])) {
      throw new Error('The sequence service did not return the requested molecule IDs in order.');
    }
    result.push(...response);
    progress(result.length, groups.size);
    ids = [];
    lines = [];
    characters = CSV_HEADER.length;
  }

  for (const [id, chainLines] of groups) {
    const size = chainLines.reduce((count, line) => count + Array.from(line).length + 2, 0);
    if (CSV_HEADER.length + size > MAX_BATCH_CHARACTERS) throw new Error(`“${id}” exceeds ${MAX_BATCH_CHARACTERS.toLocaleString('en-US')} CSV characters.`);
    if (lines.length + chainLines.length > MAX_SEQUENCE_CHAINS || characters + size > MAX_BATCH_CHARACTERS) await submit();
    ids.push(id);
    lines.push(...chainLines);
    characters += size;
  }
  if (lines.length) await submit();
  return result;
}
