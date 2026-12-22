import { expect, it } from 'vitest';
import { ABML_LIBRARY, batchInputs, inferBatchMapping, readBatchTable, renderBatchRow } from '@multiab/core';
import { batchSummaryXlsx, SKETCH_BOX, fitSketch, pngSize, summarySheet } from './batch-xlsx';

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
  expect(data[0]!.map(value)).toEqual(['ID', 'Sketch', 'Status', 'Warning', 'AbML', 'Chains', 'Domains', 'Valency', 'Disulfides',
    'Diagnostic Codes', 'Specificity valency', 'Targets', 'Modifications',
    'Unique chain 1', 'Unique chain 2']);
  expect(data.slice(1).map(row => value(row[2]))).toEqual(['Passed', 'Error', 'Skipped']);
  expect(value(data[1]![4])).toBe('VH.a(1:2)|VL.a(2:1)');
  expect(data[2]![0]).toMatchObject({ value: '=SUM(1)', type: String });
  expect(data[1]![0]).toMatchObject({ height: 64 });
  expect(data[2]![0]).not.toHaveProperty('height');
  expect(options).toMatchObject({ sheet: 'Summary', stickyRowsCount: 1 });
  expect(options.images).toEqual([expect.objectContaining({ anchor: { row: 2, column: 2 }, width: 120, height: 36, offsetX: 6, offsetY: 25, dpi: 96 })]);
  expect(options.columns).toHaveLength(15);
});

it('writes a readable workbook with embedded images and current file times', async () => {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const { readSheet } = await import('read-excel-file/universal');
  const { data, options } = summarySheet(rows(), [{ content: new Blob([PNG]), width: 1, height: 1 }, undefined, undefined]);
  const blob = await writeExcelFile(data, options).toBlob();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const table = await readSheet(bytes, 'Summary');
  expect(table[0]?.slice(0, 5)).toEqual(['ID', 'Sketch', 'Status', 'Warning', 'AbML']);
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

it('appends dynamic Unique chain 1..N columns after Modifications for mixed-chain batches', async () => {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const { readSheet } = await import('read-excel-file/universal');
  const abml = 'VH.a(1:3)-CH1(2:4)|VL.a(3:1)-CL(4:2)|VH.a(5:7)-CH1(6:8)|VL.a(7:5)-CL(8:6)';
  const sym = renderBatchRow({ index: 0, id: 'Sym_IgG', source: abml, original: abml }, {
    sequences: [
      { kind: 'ASEQ', id: 1, value: 'EVQLV' }, { kind: 'ASEQ', id: 2, value: 'ASTKG' },
      { kind: 'ASEQ', id: 3, value: 'DIQMT' }, { kind: 'ASEQ', id: 4, value: 'RTVAA' },
      { kind: 'ASEQ', id: 5, value: 'EVQLV' }, { kind: 'ASEQ', id: 6, value: 'ASTKG' },
      { kind: 'ASEQ', id: 7, value: 'DIQMT' }, { kind: 'ASEQ', id: 8, value: 'RTVAA' },
    ],
  });
  const cross = renderBatchRow({ index: 1, id: 'CrossMab_4c', source: abml, original: abml }, {
    sequences: [
      { kind: 'ASEQ', id: 1, value: 'EVQLV' }, { kind: 'ASEQ', id: 2, value: 'ASTKG' },
      { kind: 'ASEQ', id: 3, value: 'DIQMT' }, { kind: 'ASEQ', id: 4, value: 'RTVAA' },
      { kind: 'ASEQ', id: 5, value: 'QVQLV' }, { kind: 'ASEQ', id: 6, value: 'GQPKA' },
      { kind: 'ASEQ', id: 7, value: 'SYVLT' }, { kind: 'ASEQ', id: 8, value: 'SSAST' },
    ],
  });
  const unresolvedAbml = 'VH.a(1:2)-X(3)|VL.a(2:1)';
  const unresolved = renderBatchRow({ index: 2, id: 'No_Seq', source: unresolvedAbml, original: unresolvedAbml });
  const skipped = { ...sym, index: 3, id: 'Skipped_IgG', skipped: true };
  // Batch with no resolved unique chains adds zero dynamic columns.
  expect(summarySheet([unresolved], [undefined]).data[0]!.map(value)).toHaveLength(13);
  const batch = [sym, cross, unresolved, skipped];
  const { data, options } = summarySheet(batch, batch.map(() => undefined));
  expect(data[0]!.map(value).slice(12)).toEqual([
    'Modifications', 'Unique chain 1', 'Unique chain 2', 'Unique chain 3', 'Unique chain 4',
  ]);
  expect(options.columns?.slice(13)).toEqual([{ width: 44 }, { width: 44 }, { width: 44 }, { width: 44 }]);
  expect(data[1]!.slice(13)).toEqual([
    { value: 'EVQLVASTKG', type: String, alignVertical: 'center', wrap: true },
    { value: 'DIQMTRTVAA', type: String, alignVertical: 'center', wrap: true },
    { alignVertical: 'center', wrap: true },
    { alignVertical: 'center', wrap: true },
  ]);
  expect(data[2]!.slice(13).map(value)).toEqual(['EVQLVASTKG', 'DIQMTRTVAA', 'QVQLVGQPKA', 'SYVLTSSAST']);
  expect(data[3]!.slice(13).map(value)).toEqual([undefined, undefined, undefined, undefined]);
  expect(data[4]!.slice(13).map(value)).toEqual([undefined, undefined, undefined, undefined]);

  const blob = await writeExcelFile(data, options).toBlob();
  const sheet = await readSheet(new Uint8Array(await blob.arrayBuffer()), 'Summary');
  expect(sheet[0]?.slice(12)).toEqual(['Modifications', 'Unique chain 1', 'Unique chain 2', 'Unique chain 3', 'Unique chain 4']);
  expect(sheet[1]?.slice(13)).toEqual(['EVQLVASTKG', 'DIQMTRTVAA', null, null]);
  expect(sheet[2]?.slice(13)).toEqual(['EVQLVASTKG', 'DIQMTRTVAA', 'QVQLVGQPKA', 'SYVLTSSAST']);
});

it('keeps shared plain text intact while styling KiH names and only changed residues', async () => {
  const { unzipSync, strFromU8 } = await import('fflate');
  const { readSheet } = await import('read-excel-file/universal');
  const entry = ABML_LIBRARY.find(item => item.id === 'igg4-kih-crossmab-fab')!;
  const source = entry.abml;
  const row = renderBatchRow({ index: 0, id: 'KiH, KiH disulfide, S228P', source, original: source }, entry);
  const { data, options } = summarySheet([row], [{ content: new Blob([PNG]), width: 120, height: 72 }]);
  expect(data[1]![0]).toMatchObject({ height: 224 });
  expect(options.images?.[0]?.offsetY).toBeGreaterThan(SKETCH_BOX.padding);
  const blob = await batchSummaryXlsx([{ ...entry, ...row, svg: '' }], () => {});
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const sheet = await readSheet(bytes, 'Summary');
  expect(sheet[1]![0]).toBe(row.id);
  expect(sheet[1]!.slice(12)).toEqual([row.modifications, ...row.uniqueChains!]);
  const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']!);
  expect(xml).toContain('<b/><color rgb="FFA6347A"/></rPr><t>KiH</t>');
  expect(xml).toContain('<b/><color rgb="FF184F95"/></rPr><t>KiH disulfide</t>');
  expect(xml).toContain('<b/><color rgb="FFA6347A"/></rPr><t>W</t>');
});

it('keeps mismatched chains plain without losing other cells or rows', async () => {
  const { unzipSync, strFromU8 } = await import('fflate');
  const { readSheet } = await import('read-excel-file/universal');
  const entry = ABML_LIBRARY.find(item => item.id === 'igg4-kih-crossmab-fab')!;
  const source = entry.abml;
  const row = { ...entry, ...renderBatchRow({ index: 0, id: 'intact', source, original: source }, entry), svg: '' };
  const chains = row.uniqueChains!;
  const mixed = ['SHORT', ...chains.slice(1)];
  const all = chains.map(chain => chain + 'X');
  const blob = await batchSummaryXlsx([row, { ...row, id: 'mixed', uniqueChains: mixed },
    { ...row, id: 'all', uniqueChains: all }], () => {});
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const sheet = await readSheet(bytes, 'Summary');
  expect(sheet.slice(1).map(cells => cells.slice(13))).toEqual([chains, mixed, all]);
  const xml = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']!);
  for (const address of ['N2', 'M3', 'P3', 'M4']) expect(xml).toMatch(new RegExp('<c r="' + address + '"[^>]*t="inlineStr"'));
  for (const address of ['N3', 'N4', 'P4']) expect(xml).toMatch(new RegExp('<c r="' + address + '"[^>]*t="s"'));
});
