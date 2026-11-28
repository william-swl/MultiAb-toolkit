import { batchInputs, batchResultsCsv, inferBatchMapping, layoutAbml, parseAbml, readBatchTable, renderBatchRow } from '@multiab/core';
import type { BatchInput, BatchMapping, BatchResult, BatchTable } from '@multiab/core';
import { pinLayout } from './editor-state';
import type { Pins } from './editor-state';

export type BatchRequest =
  | { kind: 'read'; file: File; separator: ',' | '\t' }
  | { kind: 'render'; table: BatchTable; mapping: BatchMapping }
  | { kind: 'edit'; row: BatchInput; pins: Pins }
  | { kind: 'export'; format: 'csv' };
export type BatchReply =
  | { kind: 'table'; table: BatchTable; mapping: BatchMapping }
  | { kind: 'rows'; rows: BatchResult[] }
  | { kind: 'edited'; row: BatchResult }
  | { kind: 'exported'; format: 'csv'; content: string }
  | { kind: 'done' }
  | { kind: 'error'; message: string };

function reply(message: BatchReply) { self.postMessage(message); }

let rendered: BatchResult[] = [];

self.addEventListener('message', async ({ data }: MessageEvent<BatchRequest>) => {
  try {
    if (data.kind === 'read') {
      let table: BatchTable;
      if (/\.xlsx$/i.test(data.file.name)) {
        const { readSheet } = await import('read-excel-file/web-worker');
        const [headers, ...rows] = await readSheet(data.file, 1);
        if (!headers) throw new Error('The first workbook sheet has no rows.');
        const cellText = (value: unknown) => value == null ? '' : value instanceof Date ? value.toISOString() : String(value);
        table = {
          headers: headers.map((value) => cellText(value).trim()),
          rows: rows.filter((row) => row.some((value) => value != null)).map((row) => row.map(cellText)),
        };
      } else {
        table = readBatchTable(await data.file.text(), data.separator);
      }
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
      reply({ kind: 'exported', format: data.format, content: batchResultsCsv(rendered) });
    }
    reply({ kind: 'done' });
  } catch (error) {
    reply({ kind: 'error', message: error instanceof Error ? error.message : 'Batch processing failed.' });
  }
});
