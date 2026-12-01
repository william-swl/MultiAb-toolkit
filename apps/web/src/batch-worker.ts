import { MAX_BATCH_BYTES, batchInputs, batchResultsCsv, batchTableFromSheet, bindDomainAnnotations, inferBatchMapping, layoutAbml, parseAbml, readBatchTable, renderBatchRow } from '@multiab/core';
import type { BatchInput, BatchMapping, BatchResult, BatchTable, DomainAnnotation, StructureAnnotations } from '@multiab/core';
import { pinLayout, svgMetadata } from './editor-state';
import type { EditorSnapshot } from './editor-state';
import { annotateBatchSequences } from './batch-sequences';

type BatchAnnotations = Pick<EditorSnapshot, 'annotations' | 'domainAnnotations'>;
export interface BatchDisplayRow extends BatchResult, BatchAnnotations {
  sequenceNotes?: string[];
}

export type BatchRequest =
  | { kind: 'read'; file: File; separator: ',' | '\t' }
  | { kind: 'render'; table: BatchTable; mapping: BatchMapping }
  | { kind: 'annotate'; table: BatchTable; columns: readonly number[]; endpoint: string }
  | ({ kind: 'edit'; row: BatchInput; pins: EditorSnapshot['pins'] } & BatchAnnotations)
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

async function renderProjectRow(input: BatchInput, annotations?: StructureAnnotations, domainAnnotations?: readonly DomainAnnotation[],
  pins?: EditorSnapshot['pins'], sequenceNotes?: string[]): Promise<BatchDisplayRow> {
  const hasPins = !!pins && Object.keys(pins).length > 0;
  const molecule = hasPins || domainAnnotations?.length ? parseAbml(input.source).molecule : undefined;
  const bound = molecule && domainAnnotations?.length ? await bindDomainAnnotations(molecule, domainAnnotations).catch(() => {
    console.warn('Could not bind numbering evidence for this batch row.');
    return undefined;
  }) : undefined;
  const row = renderBatchRow(input, {
    ...(molecule && hasPins ? { layout: pinLayout(layoutAbml(molecule), pins) } : {}),
    ...(annotations ? { annotations } : {}),
    metadata: svgMetadata(input.source, annotations, domainAnnotations),
  }, bound);
  const messages = [...row.messages, ...(sequenceNotes ?? [])];
  return { ...row, messages, status: row.status === 'pass' && sequenceNotes?.length ? 'warning' : row.status,
    ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}),
    ...(sequenceNotes?.length ? { sequenceNotes } : {}) };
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
      await renderRows(batchInputs(data.table, data.mapping), (row) => renderBatchRow(row, { metadata: svgMetadata(row.source) }));
    } else if (data.kind === 'annotate') {
      const molecules = await annotateBatchSequences(data.table, data.columns, data.endpoint,
        (done, total) => reply({ kind: 'annotating', done, total }));
      await renderRows(molecules, ({ id, abml, pending, specificity_note, annotations, domainAnnotations }, index) => {
        const notes = [...pending, specificity_note].filter(Boolean).map((note) => `Sequence import: ${note}`);
        return renderProjectRow({ id, index, source: abml, original: abml }, annotations, domainAnnotations, undefined, notes);
      });
    } else if (data.kind === 'edit') {
      const row = await renderProjectRow(data.row, data.annotations, data.domainAnnotations, data.pins, rendered[data.row.index]?.sequenceNotes);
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
