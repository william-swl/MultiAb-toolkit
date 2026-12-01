import { MAX_BATCH_BYTES, batchInputs, batchResultsCsv, batchTableFromSheet, inferBatchMapping, layoutAbml, parseAbml, readBatchTable, renderBatchRow } from '@multiab/core';
import type { BatchInput, BatchMapping, BatchResult, BatchTable, StructureAnnotations } from '@multiab/core';
import { pinLayout, svgMetadata } from './editor-state';
import type { Pins } from './editor-state';
import { annotateBatchSequences } from './batch-sequences';

export interface BatchDisplayRow extends BatchResult {
  annotations?: StructureAnnotations;
  sequenceNotes?: string[];
}

export type BatchRequest =
  | { kind: 'read'; file: File; separator: ',' | '\t' }
  | { kind: 'render'; table: BatchTable; mapping: BatchMapping }
  | { kind: 'annotate'; table: BatchTable; columns: readonly number[]; endpoint: string }
  | { kind: 'edit'; row: BatchInput; pins: Pins; annotations?: StructureAnnotations }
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

function renderRows<T>(inputs: readonly T[], render: (input: T, index: number) => BatchDisplayRow): void {
  rendered = [];
  for (let index = 0; index < inputs.length; index += 32) {
    const rows = inputs.slice(index, index + 32).map((row, offset) => render(row, index + offset));
    rendered.push(...rows);
    reply({ kind: 'rows', rows });
  }
}

function withSequenceReview(row: BatchResult, annotations?: StructureAnnotations, sequenceNotes?: string[]): BatchDisplayRow {
  const messages = [...row.messages, ...(sequenceNotes ?? [])];
  return { ...row, messages, status: row.status === 'pass' && sequenceNotes?.length ? 'warning' : row.status,
    ...(annotations ? { annotations } : {}), ...(sequenceNotes?.length ? { sequenceNotes } : {}) };
}

self.addEventListener('message', async ({ data }: MessageEvent<BatchRequest>) => {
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
      renderRows(batchInputs(data.table, data.mapping), (row) => renderBatchRow(row));
    } else if (data.kind === 'annotate') {
      const molecules = await annotateBatchSequences(data.table, data.columns, data.endpoint,
        (done, total) => reply({ kind: 'annotating', done, total }));
      renderRows(molecules, ({ id, abml, pending, specificity_note, annotations }, index) => {
        const row = renderBatchRow({ id, index, source: abml, original: abml },
          annotations ? { annotations, metadata: svgMetadata(abml, annotations) } : undefined);
        const notes = [...pending, specificity_note].filter(Boolean).map((note) => `Sequence import: ${note}`);
        return withSequenceReview(row, annotations, notes);
      });
    } else if (data.kind === 'edit') {
      const layout = Object.keys(data.pins).length ? pinLayout(layoutAbml(parseAbml(data.row.source).molecule), data.pins) : undefined;
      const row = renderBatchRow(data.row, {
        ...(layout ? { layout } : {}),
        ...(data.annotations ? { annotations: data.annotations, metadata: svgMetadata(data.row.source, data.annotations) } : {}),
      });
      const updated = withSequenceReview(row, data.annotations, rendered[row.index]?.sequenceNotes);
      rendered[row.index] = updated;
      reply({ kind: 'edited', row: updated });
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
});
