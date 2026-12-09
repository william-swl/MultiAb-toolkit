import { MAX_BATCH_BYTES, batchInputs, batchResultsCsv, batchTableFromSheet, bindDomainAnnotations, inferBatchMapping, layoutAbml, parseAbml, readBatchTable, renderBatchRow } from '@multiab/core';
import type { BatchInput, BatchMapping, BatchResult, BatchTable } from '@multiab/core';
import { pinLayout, sequenceProvenance, svgMetadata } from './editor-state';
import type { EditorProject, EditorSnapshot } from './editor-state';
import { annotateBatchFasta, annotateBatchSequences, readBatchFasta } from './batch-sequences';
import type { BatchFastaMolecule, BatchUploadMode } from './batch-sequences';
import { domainNumberingMessages, sequenceImportText } from './sequence-import-language';
import type { SequenceImportLanguage } from './sequence-import-language';

export interface BatchDisplayRow extends BatchResult, EditorProject {
  importedId?: string;
  annotationEndpoint?: string;
  autoPaired?: true;
  sequenceNotes?: { pending: readonly string[]; information: string; numbering: readonly string[] };
}

export type BatchRequest =
  | { kind: 'read'; file: File; separator: ',' | '\t' }
  | { kind: 'render'; table: BatchTable; mapping: BatchMapping }
  | { kind: 'annotate'; table: BatchTable; columns: readonly number[]; endpoint: string; language: SequenceImportLanguage }
  | { kind: 'fasta'; files: File[]; mode: BatchUploadMode; autoPair: boolean; endpoint: string; language: SequenceImportLanguage }
  | { kind: 'rename'; index: number; name: string }
  | ({ kind: 'edit'; row: BatchInput; pins: EditorSnapshot['pins'] } & EditorProject)
  | { kind: 'export'; format: 'csv' };
export type BatchReply =
  | { kind: 'table'; table: BatchTable; mapping: BatchMapping }
  | { kind: 'annotating'; done: number; total: number }
  | { kind: 'rows'; rows: BatchDisplayRow[] }
  | { kind: 'fastaRows'; mode: BatchUploadMode; rows: BatchDisplayRow[] }
  | { kind: 'edited'; row: BatchDisplayRow }
  | { kind: 'exported'; format: 'csv'; content: string }
  | { kind: 'done' }
  | { kind: 'error'; message: string };

function reply(message: BatchReply): void { self.postMessage(message); }

let rendered: BatchDisplayRow[] = [];

async function renderRows<T>(inputs: readonly T[], render: (input: T, index: number) => BatchDisplayRow | Promise<BatchDisplayRow>): Promise<void> {
  const results: BatchDisplayRow[] = [];
  for (let index = 0; index < inputs.length; index += 32) {
    const rows = await Promise.all(inputs.slice(index, index + 32).map((row, offset) => render(row, index + offset)));
    results.push(...rows);
  }
  rendered = results;
  reply({ kind: 'rows', rows: results });
}

async function renderProjectRow(input: BatchInput, project: EditorProject,
  pins?: EditorSnapshot['pins'], sequenceNotes?: BatchDisplayRow['sequenceNotes']): Promise<BatchDisplayRow> {
  const { annotations, domainAnnotations, provenance, moleculeName } = project;
  const hasPins = !!pins && Object.keys(pins).length > 0;
  const molecule = hasPins || domainAnnotations?.length ? parseAbml(input.source).molecule : undefined;
  const bound = molecule && domainAnnotations?.length ? await bindDomainAnnotations(molecule, domainAnnotations).catch(() => {
    console.warn('Could not bind numbering evidence for this batch row.');
    return undefined;
  }) : undefined;
  const { id, index, source, original } = input;
  const row = renderBatchRow({ id, index, source, original }, {
    ...(molecule && hasPins ? { layout: pinLayout(layoutAbml(molecule, true, bound), pins) } : {}),
    ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}),
    metadata: svgMetadata(input.source, project),
  }, bound);
  const notes = sequenceNotes ? [...sequenceNotes.pending, sequenceNotes.information].filter(Boolean) : [];
  const messages = [...row.messages, ...notes.map(note => `Sequence import: ${note}`), ...(sequenceNotes?.numbering ?? [])];
  const hasWarnings = Boolean(sequenceNotes?.pending.length || sequenceNotes?.numbering.length);
  return { ...row, messages, status: row.status === 'pass' && hasWarnings ? 'warning' : row.status,
    ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}),
    ...(provenance ? { provenance } : {}), ...(sequenceNotes ? { sequenceNotes } : {}),
    ...(pins ? { pins } : {}), ...(moleculeName ? { moleculeName } : {}) };
}

function renderAnnotatedRow(molecule: BatchFastaMolecule, index: number, endpoint: string, language: SequenceImportLanguage) {
  const { id, abml, pending, specificity_note, annotations, domainAnnotations, domainNumberingIssues, autoPaired } = molecule;
  const notes = { pending, information: specificity_note, numbering: domainNumberingMessages(language, domainNumberingIssues) };
  return renderProjectRow({ id, index, source: abml, original: abml },
    { annotations, domainAnnotations, provenance: sequenceProvenance('batch-sequences', abml, { annotations, domainAnnotations }) }, undefined, notes)
    .then(row => ({ ...row, annotationEndpoint: endpoint, ...(autoPaired ? { autoPaired } : {}) }));
}

async function handleRequest(data: BatchRequest): Promise<void> {
  try {
    if (data.kind === 'read') {
      if (data.file.size > MAX_BATCH_BYTES) throw new Error('Choose a table file no larger than 10 MB.');
      let table: BatchTable;
      if (/\.xlsx$/i.test(data.file.name)) {
        const { readSheet } = await import('read-excel-file/web-worker');
        table = batchTableFromSheet(await readSheet(data.file, 1));
      } else {
        table = readBatchTable(await data.file.text(), data.separator);
      }
      rendered = [];
      reply({ kind: 'table', table, mapping: inferBatchMapping(table) });
    } else if (data.kind === 'render') {
      const provenance = { source: 'batch-abml' } as const;
      await renderRows(batchInputs(data.table, data.mapping), (row) => ({
        ...renderBatchRow(row, { metadata: svgMetadata(row.source, { provenance }) }), provenance,
      }));
    } else if (data.kind === 'annotate') {
      const molecules = await annotateBatchSequences(data.table, data.columns, data.endpoint,
        (done, total) => reply({ kind: 'annotating', done, total }));
      await renderRows(molecules, (molecule, index) => renderAnnotatedRow(molecule, index, data.endpoint, data.language));
    } else if (data.kind === 'fasta') {
      const inputs = await readBatchFasta(data.files, rendered.map(row => row.id), data.mode);
      const molecules = await annotateBatchFasta(inputs, data.endpoint, data.autoPair,
        (done, total) => reply({ kind: 'annotating', done, total }));
      const start = data.mode === 'append' ? rendered.length : 0;
      const rows: BatchDisplayRow[] = [];
      for (const [index, molecule] of molecules.entries()) {
        rows.push(await renderAnnotatedRow(molecule, start + index, data.endpoint, data.language));
      }
      rendered = data.mode === 'append' ? [...rendered, ...rows] : rows;
      reply({ kind: 'fastaRows', mode: data.mode, rows });
    } else if (data.kind === 'edit' || data.kind === 'rename') {
      const index = data.kind === 'edit' ? data.row.index : data.index;
      const previous = rendered[index];
      if (!previous) throw new Error('The batch row no longer exists.');
      const project = data.kind === 'edit' ? data : { ...previous, moleculeName: data.name };
      const input = data.kind === 'edit' ? data.row : { ...previous, id: data.name };
      const keepNotes = previous.source === input.source && JSON.stringify(previous.annotations) === JSON.stringify(project.annotations)
        && JSON.stringify(previous.domainAnnotations) === JSON.stringify(project.domainAnnotations);
      const row = {
        ...await renderProjectRow(input, project, project.pins, keepNotes ? previous.sequenceNotes : undefined),
        importedId: previous.importedId ?? previous.id,
        ...(previous.annotationEndpoint ? { annotationEndpoint: previous.annotationEndpoint } : {}),
        ...(previous.autoPaired ? { autoPaired: previous.autoPaired } : {}),
      };
      rendered[row.index] = row;
      reply({ kind: 'edited', row });
    } else {
      reply({ kind: 'exported', format: data.format, content: batchResultsCsv(rendered) });
    }
    reply({ kind: 'done' });
  } catch (error) {
    const sequenceRequest = data.kind === 'annotate' || data.kind === 'fasta';
    const t = sequenceImportText('language' in data ? data.language : 'en');
    const message = sequenceRequest && error instanceof DOMException && error.name === 'TimeoutError'
      ? t('timeout') : sequenceRequest && error instanceof TypeError ? t('unreachable')
        : error instanceof Error ? error.message : t('batchRunError');
    reply({ kind: 'error', message });
  }
}

// Keep exports and edits behind earlier renders even while numbering hashes are in flight.
let requests = Promise.resolve();
self.addEventListener('message', ({ data }: MessageEvent<BatchRequest>) => {
  requests = requests.then(() => handleRequest(data));
});
