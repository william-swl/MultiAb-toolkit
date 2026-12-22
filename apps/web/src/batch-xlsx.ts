import { BATCH_SUMMARY_HEADERS, batchSummaryTable } from '@multiab/core';
import type { BatchResult, BatchSummaryCell } from '@multiab/core';
import type { Cell, FileContent, Image, Row, SheetOptions } from 'write-excel-file/browser';
import { diagramPng } from './export';
import { sequenceImportText } from './sequence-import-language';

/** Sketch cell box in screen pixels; images keep their aspect ratio and sit centred inside it. */
export const SKETCH_BOX = { width: 120, height: 72, padding: 6 } as const;
/** PNGs are stored at twice the display box (longest side) to stay sharp on high-DPI screens. */
const SKETCH_PNG_MAX = 2 * SKETCH_BOX.width;
// Excel column width in characters ≈ (pixels − 5) / 7 for the default Calibri 11 font; 1 px = 0.75 pt.
const SKETCH_COLUMN_PX = SKETCH_BOX.width + 2 * SKETCH_BOX.padding;
const SKETCH_ROW_PT = (SKETCH_BOX.height + 2 * SKETCH_BOX.padding) * 0.75;
const HEADERS = [BATCH_SUMMARY_HEADERS[0], 'Sketch', ...BATCH_SUMMARY_HEADERS.slice(1)] as const;
const WIDTHS: Partial<Record<(typeof HEADERS)[number], number>> = {
  ID: 28, Sketch: (SKETCH_COLUMN_PX - 5) / 7, Status: 12, AbML: 60, 'Diagnostic Codes': 24, 'Binding targets': 20, Modifications: 28,
};
const WRAPPED = new Set<string>(['ID', 'AbML', 'Diagnostic Codes', 'Specificity valency', 'Binding targets', 'Modifications']);

export interface Sketch { content: Blob; width: number; height: number }
type SummaryRow = BatchResult & { skipped?: boolean };
type CellStyle = { alignVertical: 'center'; wrap?: boolean; height?: number };

/** Strings are always written as text, so values such as `=SUM(1)` never become formulas. */
function cell(value: BatchSummaryCell, style: CellStyle): Cell {
  if (typeof value === 'number') return { value, ...style };
  return value ? { value, type: String, ...style } : style;
}

/** Reads the pixel size from a PNG IHDR chunk. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 24 || view.getUint32(12) !== 0x49484452) throw Error('Sketch is not a PNG image.');
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/** Scales a sketch to fit the box without upscaling, centred horizontally and vertically. */
export function fitSketch(width: number, height: number): { width: number; height: number; offsetX: number; offsetY: number } {
  const scale = Math.min(1, SKETCH_BOX.width / width, SKETCH_BOX.height / height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  return { width: w, height: h, offsetX: Math.round((SKETCH_COLUMN_PX - w) / 2), offsetY: Math.round(SKETCH_BOX.padding + (SKETCH_BOX.height - h) / 2) };
}

const UNIQUE_CHAIN_WIDTH = 44;

/** Builds the Summary sheet: one header row, then one row per molecule with an optional centred sketch and dynamic unique-chain columns. */
export function summarySheet(rows: readonly SummaryRow[], sketches: readonly (Sketch | undefined)[]): {
  data: Row[]; options: SheetOptions<FileContent>;
} {
  const t = sequenceImportText('en');
  const status = { pass: t('batchPass'), warning: t('batchWarning'), error: t('batchError'), unfinished: t('unfinished') };
  const maxUniqueChains = rows.reduce((max, row) => Math.max(max, row.skipped ? 0 : row.uniqueChains?.length ?? 0), 0);
  const chainHeaders = Array.from({ length: maxUniqueChains }, (_, index) => `Unique chain ${index + 1}`);
  const allHeaders = [...HEADERS, ...chainHeaders];
  const header: Row = allHeaders.map((value) => ({ value, fontWeight: 'bold', alignVertical: 'center' }));
  const images: Image[] = [];
  const data = batchSummaryTable(rows).map((values, index): Row => {
    const row = rows[index]!;
    const sketch = sketches[index];
    if (sketch) images.push({ content: sketch.content, contentType: 'image/png', dpi: 96, anchor: { row: index + 2, column: 2 },
      ...fitSketch(sketch.width, sketch.height), title: row.id });
    const chains = Array.from({ length: maxUniqueChains }, (_, col) => (row.skipped ? undefined : row.uniqueChains?.[col]));
    const cells = [values[0], undefined, row.skipped ? t('bdSkipped') : status[row.status], ...values.slice(2), ...chains];
    return cells.map((value, column) => cell(value, {
      alignVertical: 'center',
      ...(column >= HEADERS.length || WRAPPED.has(HEADERS[column]!) ? { wrap: true } : {}),
      ...(column === 0 && sketch ? { height: SKETCH_ROW_PT } : {}),
    }));
  });
  return {
    data: [header, ...data],
    options: {
      sheet: 'Summary', stickyRowsCount: 1, images,
      columns: [
        ...HEADERS.map((name) => ({ width: WIDTHS[name] ?? Math.max(10, name.length + 2) })),
        ...chainHeaders.map(() => ({ width: UNIQUE_CHAIN_WIDTH })),
      ],
    },
  };
}

export async function batchSummaryXlsx(
  rows: readonly (SummaryRow & { svg?: string; normalized?: string })[],
  progress: (done: number) => void,
  signal?: AbortSignal,
  now: Date = new Date(),
): Promise<Blob> {
  const sketches: (Sketch | undefined)[] = [];
  for (const [index, row] of rows.entries()) {
    if (index % 12 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    if (row.svg && row.normalized && !row.skipped) {
      const content = await diagramPng(row.svg, SKETCH_PNG_MAX);
      sketches.push({ content, ...pngSize(new Uint8Array(await content.slice(0, 24).arrayBuffer())) });
    } else sketches.push(undefined);
    progress(index + 1);
  }
  signal?.throwIfAborted();
  const [{ default: writeExcelFile }, { meta }] = await Promise.all([import('write-excel-file/browser'), import('write-excel-file/features')]);
  const { data, options } = summarySheet(rows, sketches);
  return writeExcelFile(data, options, { features: [meta({ title: 'MultiAb summary', created: now })] }).toBlob();
}
