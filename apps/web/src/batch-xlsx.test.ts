import { expect, it } from 'vitest';
import { batchInputs, inferBatchMapping, readBatchTable, renderBatchRow } from '@multiab/core';
import { SKETCH_BOX, fitSketch, pngSize, summarySheet } from './batch-xlsx';

// 1×1 transparent PNG; its IHDR says width 1, height 1.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
const rows = () => {
  const table = readBatchTable('ID,AbML\nmol,"VH.a(1:2)|VL.a(2:1)"\n=SUM(1),BROKEN\nskip,VHH.a(1)\n', ',');
  const [pass, error, skipped] = batchInputs(table, inferBatchMapping(table)).map(row => renderBatchRow(row));
  return [{ ...pass!, normalized: 'VH.a(1:2)|VL.a(2:1)' }, error!, { ...skipped!, skipped: true }];
};
const value = (cell: unknown) => (cell && typeof cell === 'object' && 'value' in cell ? cell.value : undefined);

// .specs/feature-map.md — Summary Excel
it('reads PNG sizes and fits sketches into the cell box without upscaling', () => {
  expect(pngSize(PNG)).toEqual({ width: 1, height: 1 });
  expect(() => pngSize(new Uint8Array(24))).toThrow(/PNG/);
  expect(fitSketch(320, 96)).toEqual({ width: 120, height: 36, offsetX: 6, offsetY: 24 });
  expect(fitSketch(80, 40)).toEqual({ width: 80, height: 40, offsetX: 26, offsetY: 22 });
  const tall = fitSketch(100, 400);
  expect(tall.height).toBe(SKETCH_BOX.height);
  expect(tall.offsetY).toBe(SKETCH_BOX.padding);
});

it('lays out the summary columns, statuses, text cells and one centred sketch per drawable row', () => {
  const sketch = { content: new Blob([PNG]), width: 320, height: 96 };
  const { data, options } = summarySheet(rows(), [sketch, undefined, undefined]);
  expect(data[0]!.map(value)).toEqual(['ID', 'Sketch', 'Status', 'AbML', 'Chains', 'Domains', 'Valency', 'Disulfides',
    'Diagnostic Codes', 'Domain parts', 'Resolved binding sites', 'Specificity valency', 'Binding targets', 'Conflicting disulfide pairs', 'Modifications']);
  expect(data.slice(1).map(row => value(row[2]))).toEqual(['Passed', 'Error', 'Skipped']);
  expect(value(data[1]![3])).toBe('VH.a(1:2)|VL.a(2:1)');
  expect(data[2]![0]).toMatchObject({ value: '=SUM(1)', type: String });
  expect(data[1]![0]).toMatchObject({ height: (SKETCH_BOX.height + 2 * SKETCH_BOX.padding) * 0.75 });
  expect(data[2]![0]).not.toHaveProperty('height');
  expect(options).toMatchObject({ sheet: 'Summary', stickyRowsCount: 1 });
  expect(options.images).toEqual([expect.objectContaining({ anchor: { row: 2, column: 2 }, width: 120, height: 36, offsetX: 6, offsetY: 24, dpi: 96 })]);
  expect(options.columns).toHaveLength(15);
});

it('writes a readable workbook with embedded images and current file times', async () => {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const { readSheet } = await import('read-excel-file/universal');
  const { data, options } = summarySheet(rows(), [{ content: new Blob([PNG]), width: 1, height: 1 }, undefined, undefined]);
  const blob = await writeExcelFile(data, options).toBlob();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const table = await readSheet(bytes, 'Summary');
  expect(table[0]?.slice(0, 4)).toEqual(['ID', 'Sketch', 'Status', 'AbML']);
  expect(table[2]?.[0]).toBe('=SUM(1)');
  const text = new TextDecoder('latin1').decode(bytes);
  expect(text.match(/xl\/media\/[^/\0]+\.png/g)?.length).toBeGreaterThan(0);
  // Every local file header carries a DOS date after 1980-01-01.
  const view = new DataView(bytes.buffer);
  for (let offset = 0; offset < bytes.length - 30; offset++) {
    if (view.getUint32(offset, true) !== 0x04034b50) continue;
    expect(view.getUint16(offset + 12, true) >> 9).toBeGreaterThan(0);
  }
});
