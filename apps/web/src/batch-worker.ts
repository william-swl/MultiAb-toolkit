import { batchInputs, batchReportHtml, batchResultsCsv, inferBatchMapping, layoutAbml, parseAbml, readBatchTable, renderBatchRow } from '@multiab/core';
import type { BatchInput, BatchMapping, BatchResult, BatchTable } from '@multiab/core';
import { pinLayout } from './editor-state';
import type { Pins } from './editor-state';

export type BatchRequest =
  | { kind: 'read'; file: File; separator: ',' | '\t' }
  | { kind: 'render'; table: BatchTable; mapping: BatchMapping }
  | { kind: 'edit'; row: BatchInput; pins: Pins }
  | { kind: 'export'; format: 'pdf' | 'csv' };
export type BatchReply =
  | { kind: 'table'; table: BatchTable; mapping: BatchMapping }
  | { kind: 'rows'; rows: BatchResult[] }
  | { kind: 'edited'; row: BatchResult }
  | { kind: 'exported'; format: 'pdf' | 'csv'; content: string }
  | { kind: 'done' }
  | { kind: 'error'; message: string };

function reply(message: BatchReply) { self.postMessage(message); }

let rendered: BatchResult[] = [];

self.addEventListener('message', async ({ data }: MessageEvent<BatchRequest>) => {
  try {
    if (data.kind === 'read') {
      const table = readBatchTable(await data.file.text(), data.separator);
      reply({ kind: 'table', table, mapping: inferBatchMapping(table) });
    } else if (data.kind === 'render') {
      const inputs = batchInputs(data.table, data.mapping);
      rendered = [];
      for (let index = 0; index < inputs.length; index += 32) {
        const rows = inputs.slice(index, index + 32).map((row) => renderBatchRow(row));
        rendered.push(...rows);
        reply({ kind: 'rows', rows });
      }
    } else if (data.kind === 'edit') {
      const layout = Object.keys(data.pins).length ? pinLayout(layoutAbml(parseAbml(data.row.source).molecule), data.pins) : undefined;
      const row = renderBatchRow(data.row, layout ? { layout } : undefined);
      rendered[row.index] = row;
      reply({ kind: 'edited', row });
    } else {
      reply({ kind: 'exported', format: data.format, content: data.format === 'pdf' ? batchReportHtml(rendered) : batchResultsCsv(rendered) });
    }
    reply({ kind: 'done' });
  } catch (error) {
    reply({ kind: 'error', message: error instanceof Error ? error.message : 'Batch processing failed.' });
  }
});
