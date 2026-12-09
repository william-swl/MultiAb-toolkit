import { MAX_BATCH_BYTES, batchInputs, batchResultsCsv, batchTableFromSheet, bindDomainAnnotations, inferBatchMapping, layoutAbml, parseAbml, readBatchTable, renderBatchRow } from '@multiab/core';
import type { BatchInput, BatchMapping, BatchResult, BatchTable } from '@multiab/core';
import { pinLayout, sequenceProvenance, svgMetadata } from './editor-state';
import type { EditorProject, EditorSnapshot } from './editor-state';
import { annotateBatchSequences } from './batch-sequences';
import { domainNumberingMessages } from './sequence-import-language';
import type { SequenceImportLanguage } from './sequence-import-language';

export interface BatchDisplayRow extends BatchResult, EditorProject {
  sequenceNotes?: { pending: readonly string[]; information: string; numbering: readonly string[] };
}

export type BatchRequest =
  | { kind: 'read'; file: File; separator: ',' | '\t' }
  | { kind: 'render'; table: BatchTable; mapping: BatchMapping }
  | { kind: 'annotate'; table: BatchTable; columns: readonly number[]; endpoint: string; language: SequenceImportLanguage }
  | ({ kind: 'edit'; row: BatchInput; pins: EditorSnapshot['pins'] } & EditorProject)
  | { kind: 'export'; format: 'csv' };
export type BatchReply =
  | { kind: 'table'; table: BatchTable; mapping: BatchMapping }
  | { kind: 'annotating'; done: number; total: number }
  | { kind: 'rows'; rows: BatchDisplayRow[] }
  | { kind: 'edited'; row: BatchDisplayRow }
  | { kind: 'exported'; format: 'csv'; content: string }
  | { kind: 'done' }
  | { kind: 'error'; message: string };

function reply(message: BatchReply): void { self.postMessage(message); }

let rendered: BatchDisplayRow[] = [];

async function renderRows<T>(inputs: readonly T[], render: (input: T, index: number) => BatchDisplayRow | Promise<BatchDisplayRow>): Promise<void> {
  rendered = [];
  for (let index = 0; index < inputs.length; index += 32) {
    const rows = await Promise.all(inputs.slice(index, index + 32).map((row, offset) => render(row, index + offset)));
    rendered.push(...rows);
    reply({ kind: 'rows', rows });
  }
}

async function renderProjectRow(input: BatchInput, project: EditorProject,
  pins?: EditorSnapshot['pins'], sequenceNotes?: BatchDisplayRow['sequenceNotes']): Promise<BatchDisplayRow> {
  const { annotations, domainAnnotations, provenance } = project;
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
    ...(provenance ? { provenance } : {}), ...(sequenceNotes ? { sequenceNotes } : {}) };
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
      reply({ kind: 'table', table, mapping: inferBatchMapping(table) });
    } else if (data.kind === 'render') {
      const provenance = { source: 'batch-abml' } as const;
      await renderRows(batchInputs(data.table, data.mapping), (row) => ({
        ...renderBatchRow(row, { metadata: svgMetadata(row.source, { provenance }) }), provenance,
      }));
    } else if (data.kind === 'annotate') {
      const molecules = await annotateBatchSequences(data.table, data.columns, data.endpoint,
        (done, total) => reply({ kind: 'annotating', done, total }));
      await renderRows(molecules, ({ id, abml, pending, specificity_note, annotations, domainAnnotations, domainNumberingIssues }, index) => {
        const notes = { pending, information: specificity_note, numbering: domainNumberingMessages(data.language, domainNumberingIssues) };
        return renderProjectRow({ id, index, source: abml, original: abml },
          { annotations, domainAnnotations, provenance: sequenceProvenance('batch-sequences', abml, { annotations, domainAnnotations }) }, undefined, notes);
      });
    } else if (data.kind === 'edit') {
      const previous = rendered[data.row.index];
      const keepNotes = previous?.source === data.row.source && JSON.stringify(previous.annotations) === JSON.stringify(data.annotations)
        && JSON.stringify(previous.domainAnnotations) === JSON.stringify(data.domainAnnotations);
      const row = await renderProjectRow(data.row, data, data.pins, keepNotes ? previous.sequenceNotes : undefined);
      rendered[row.index] = row;
      reply({ kind: 'edited', row });
    } else {
      reply({ kind: 'exported', format: data.format, content: batchResultsCsv(rendered) });
    }
    reply({ kind: 'done' });
  } catch (error) {
    const message = data.kind === 'annotate' && error instanceof DOMException && error.name === 'TimeoutError'
      ? 'The sequence service timed out. Try again.'
      : data.kind === 'annotate' && error instanceof TypeError
        ? 'Could not reach the sequence service. Check that it is running and allows this site.'
        : error instanceof Error ? error.message : 'Batch processing failed.';
    reply({ kind: 'error', message });
  }
}

// Keep exports and edits behind earlier renders even while numbering hashes are in flight.
let requests = Promise.resolve();
self.addEventListener('message', ({ data }: MessageEvent<BatchRequest>) => {
  requests = requests.then(() => handleRequest(data));
});
