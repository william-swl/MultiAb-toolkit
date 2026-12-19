import { sequenceImportText, type SequenceImportLanguage } from './sequence-import-language';
import { MAX_BATCH_ROWS, normalizeMoleculeName } from '@multiab/core';
import type { BatchTable } from '@multiab/core';
import { SequenceRequestError, annotateSequenceCsv, duplicateSymmetricChains, FASTA_FILE_PATTERN, inspectSymmetricFcCandidate, MAX_SEQUENCE_CHAINS, readFasta } from './sequence-request';
import { assess } from './editor-state';
import type { SequenceChain, SequenceMolecule } from './sequence-request';

// Preserve the existing AbML workflow for tables that also have an AbML column.
export function sequenceBatchColumns(table: BatchTable, abmlColumn: number): number[] | undefined {
  if (abmlColumn >= 0) return undefined;
  const names = table.headers.map((header) => header.trim().toLowerCase());
  const required = ['id', 'chain', 'sequence'];
  if (!required.every((name) => names.includes(name) && names.indexOf(name) === names.lastIndexOf(name))) return undefined;
  return required.map((name) => names.indexOf(name));
}

export function needsRetry(row: { status: string; sequenceNotes?: { warnings: readonly { code: string }[] } }) {
  return row.status === 'unfinished' || !!row.sequenceNotes?.warnings.some(w => w.code === 'auto-pair-aborted');
}

export type BatchUploadMode = 'replace' | 'append';
export interface BatchSequenceInput { id: string; chains: SequenceChain[] }
export interface BatchFastaMolecule extends SequenceMolecule { autoPaired?: true; unfinished?: true }

const csvField = (value: string): string => `"${value.replaceAll('"', '""')}"`;
const CSV_HEADER = 'ID,Chain,Sequence';
const MAX_BATCH_CHARACTERS = 400_000;

function sequenceGroups(table: BatchTable, columns: readonly number[], language: SequenceImportLanguage): Map<string, SequenceChain[]> {
  const groups = new Map<string, SequenceChain[]>();
  for (const [index, row] of table.rows.entries()) {
    const [id, name, sequence] = columns.map((column) => row[column]?.trim() ?? '');
    if (!id || !name || !sequence) throw new Error(sequenceImportText(language)('iaMissingRow', { row: index + 1 }));
    const chains = groups.get(id) ?? [];
    chains.push({ name, sequence });
    groups.set(id, chains);
    if (chains.length > MAX_SEQUENCE_CHAINS) throw new Error(sequenceImportText(language)('iaTooManyChains', { id, limit: MAX_SEQUENCE_CHAINS }));
  }
  return groups;
}

export class DuplicateFastaName extends Error {
  constructor(readonly moleculeName: string) {
    super(`Duplicate FASTA molecule name: “${moleculeName}”.`);
  }
}

export function batchFastaNames(files: readonly File[], existingNames: readonly string[], mode: BatchUploadMode): string[] {
  const nameKey = (value: string) => normalizeMoleculeName(value).normalize('NFC').toLowerCase();
  const names = new Set(mode === 'append' ? existingNames.map(nameKey) : []);
  return files.map(file => {
    const id = normalizeMoleculeName(file.name.replace(FASTA_FILE_PATTERN, '')) || 'Molecule';
    const key = nameKey(id);
    if (names.has(key)) throw new DuplicateFastaName(id);
    names.add(key);
    return id;
  });
}

export async function readBatchFasta(files: readonly File[], existingNames: readonly string[], mode: BatchUploadMode, language: SequenceImportLanguage = 'en'): Promise<BatchSequenceInput[]> {
  if (!files.length || files.some(file => !FASTA_FILE_PATTERN.test(file.name))) throw new Error(sequenceImportText(language)('iaFastaOnly'));
  if (files.length + (mode === 'append' ? existingNames.length : 0) > MAX_BATCH_ROWS) {
    throw new Error(sequenceImportText(language)('iaMaxBatch', { limit: MAX_BATCH_ROWS }));
  }
  const inputs: BatchSequenceInput[] = [];
  const names = batchFastaNames(files, existingNames, mode);
  for (const [index, file] of files.entries()) {
    const id = names[index]!;
    try {
      inputs.push({ id, chains: await readFasta(file) });
    } catch (error) {
      throw new Error(`${file.name}: ${error instanceof SequenceRequestError ? sequenceImportText(language)(error.code, error.params) : sequenceImportText(language)('uploadError')}`);
    }
  }
  return inputs;
}

export async function annotateBatchFasta(inputs: readonly BatchSequenceInput[], endpoint: string, autoPair: boolean,
  progress: (done: number, total: number, pairing?: boolean) => void, signal?: AbortSignal, language: SequenceImportLanguage = 'en'): Promise<BatchFastaMolecule[]> {
  const groups = new Map(inputs.map(({ id, chains }) => [id, chains]));
  const initial = await annotateGroups(groups, endpoint, progress, signal, language);
  if (!autoPair) return initial;

  const candidates = new Map<string, SequenceChain[]>();
  for (const result of initial) {
    if (result.unfinished) continue;
    const { molecule, diagnostics } = assess(result.abml, result.sequences, result.domainMetadata);
    const chains = groups.get(result.id)!;
    if (diagnostics.some(({ severity }) => severity === 'error') || molecule.chains.length !== chains.length
      || chains.length * 2 > MAX_SEQUENCE_CHAINS || inspectSymmetricFcCandidate(molecule, result.domainAnnotations) !== 'symmetric') continue;
    candidates.set(result.id, duplicateSymmetricChains(chains));
  }
  if (!candidates.size) return initial;

  progress(initial.length, initial.length + candidates.size, true);
  const assembled = await annotateGroups(candidates, endpoint, done => progress(initial.length + done, initial.length + candidates.size, true), signal, language);
  const replacements = new Map(assembled.map(result => [result.id, result]));
  return initial.map(result => {
    const replacement = replacements.get(result.id);
    if (!replacement) return result;
    if (replacement.unfinished) return { ...result, warnings: [...result.warnings ?? [],
      { code: 'auto-pair-aborted', message: sequenceImportText(language)('pairAborted') }] };
    const { molecule, diagnostics } = assess(replacement.abml, replacement.sequences);
    const expected = candidates.get(result.id)!.length;
    if (molecule.chains.length !== expected || diagnostics.some(({ severity }) => severity === 'error')) {
      // Keep the original single-chain result so one failed pairing does not discard the whole batch.
      return { ...result, warnings: [...result.warnings ?? [], { code: 'auto-pair-failed', message: sequenceImportText(language)('iaPairFailed', { id: result.id, expected }) }] };
    }
    return { ...replacement, autoPaired: true };
  });
}

export async function annotateBatchSequences(table: BatchTable, columns: readonly number[], endpoint: string,
  progress: (done: number, total: number, pairing?: boolean) => void, autoPair = false, signal?: AbortSignal, language: SequenceImportLanguage = 'en'): Promise<BatchFastaMolecule[]> {
  return annotateBatchFasta(Array.from(sequenceGroups(table, columns, language), ([id, chains]) => ({ id, chains })), endpoint, autoPair, progress, signal, language);
}

async function annotateGroups(groups: ReadonlyMap<string, readonly SequenceChain[]>, endpoint: string,
  progress: (done: number, total: number, pairing?: boolean) => void, signal?: AbortSignal, language: SequenceImportLanguage = 'en'): Promise<BatchFastaMolecule[]> {
  const result: BatchFastaMolecule[] = [];
  let ids: string[] = [];
  let lines: string[] = [];
  let characters = CSV_HEADER.length;

  async function submit(): Promise<void> {
    if (signal?.aborted) return;
    let response: SequenceMolecule[];
    try {
      response = await annotateSequenceCsv([CSV_HEADER, ...lines].join('\r\n'), endpoint, signal);
    } catch (error) {
      if (signal?.aborted) return;
      throw error;
    }
    if (signal?.aborted) return;
    if (response.length !== ids.length || response.some((molecule, index) => molecule.id !== ids[index])) {
      throw new Error(sequenceImportText(language)('iaOrder'));
    }
    result.push(...response);
    progress(result.length, groups.size);
    ids = [];
    lines = [];
    characters = CSV_HEADER.length;
  }

  for (const [id, chains] of groups) {
    if (signal?.aborted) break;
    const chainLines = chains.map(({ name, sequence }) => [id, name, sequence].map(csvField).join(','));
    const size = chainLines.reduce((count, line) => count + Array.from(line).length + 2, 0);
    if (CSV_HEADER.length + size > MAX_BATCH_CHARACTERS) throw new Error(sequenceImportText(language)('iaCsvSize', { id, limit: MAX_BATCH_CHARACTERS.toLocaleString(language) }));
    if (lines.length + chainLines.length > MAX_SEQUENCE_CHAINS || characters + size > MAX_BATCH_CHARACTERS) await submit();
    ids.push(id);
    lines.push(...chainLines);
    characters += size;
  }
  if (lines.length) await submit();
  if (signal?.aborted) {
    for (const id of [...groups.keys()].slice(result.length)) {
      result.push({ id, unfinished: true, abml: '', pending: [], specificity_note: '' });
    }
  }
  return result;
}
