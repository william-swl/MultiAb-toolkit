import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { getCellAddress } from 'write-excel-file/utility';
import type { EditorProject } from './editor-state';
import type { SequenceTextRun } from './chain-sequence-pdf';
import { projectResidues, pdfRuns } from './chain-sequence-report';
import { BATCH_SUMMARY_HEADERS, batchSummaryTable, MUTATION_CATEGORIES, assembleChains, bindDomainAnnotationsSync,
  groupChainSequences, parseAbml, withDomainSequences, withDomainMetadata } from '@multiab/core';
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
  ID: 28, Sketch: (SKETCH_COLUMN_PX - 5) / 7, Status: 12, Warning: 48, AbML: 60, 'Diagnostic Codes': 24, 'Targets': 20, Modifications: 28,
};
const WRAPPED = new Set<string>(['ID', 'Warning', 'AbML', 'Diagnostic Codes', 'Specificity valency', 'Targets', 'Modifications']);

export interface Sketch { content: Blob; width: number; height: number }
type SummaryRow = BatchResult & EditorProject & { skipped?: boolean };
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
export function fitSketch(width: number, height: number, rowHeight = SKETCH_ROW_PT): { width: number; height: number; offsetX: number; offsetY: number } {
  const scale = Math.min(1, SKETCH_BOX.width / width, SKETCH_BOX.height / height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  return { width: w, height: h, offsetX: Math.round((SKETCH_COLUMN_PX - w) / 2), offsetY: Math.round((rowHeight / 0.75 - h) / 2) };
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
    // Excel clips wrapped text in fixed-height sketch rows. Allow 32 uppercase residues per line at width 44.
    const longest = row.skipped ? 0 : Math.max(0, ...(row.uniqueChains ?? []).map(sequence => sequence.length));
    const warning = String(values[BATCH_SUMMARY_HEADERS.indexOf('Warning')] ?? '');
    const lines = warning.split('\n').reduce((sum, line) => sum + Math.ceil(line.length / 42), 0);
    const height = Math.min(405, Math.max(SKETCH_ROW_PT, 16 * Math.max(lines, Math.ceil(longest / 32))));
    if (sketch) images.push({ content: sketch.content, contentType: 'image/png', dpi: 96, anchor: { row: index + 2, column: 2 },
      ...fitSketch(sketch.width, sketch.height, height), title: row.id });
    const chains = Array.from({ length: maxUniqueChains }, (_, col) => (row.skipped ? undefined : row.uniqueChains?.[col]));
    const cells = [values[0], undefined, row.skipped ? t('bdSkipped') : status[row.status], ...values.slice(2), ...chains];
    return cells.map((value, column) => cell(value, {
      alignVertical: 'center',
      ...(column >= HEADERS.length || WRAPPED.has(HEADERS[column]!) ? { wrap: true } : {}),
      ...(column === 0 && sketch ? { height } : {}),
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
  rows: readonly SummaryRow[],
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
  const blob = await writeExcelFile(data, options, { features: [meta({ title: 'MultiAb summary', created: now })] }).toBlob();
  signal?.throwIfAborted();
  return styleSummary(blob, rows, now);
}

function richText(runs: readonly SequenceTextRun[]) {
  return runs.map(({ text, category }) => {
    const color = MUTATION_CATEGORIES.find(item => item.id === category)?.color;
    const properties = color ? '<rPr><b/><color rgb="FF' + color.slice(1) + '"/></rPr>' : '';
    const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    const space = text.trim() === text ? '' : ' xml:space="preserve"';
    return '<r>' + properties + '<t' + space + '>' + escaped + '</t></r>';
  }).join('');
}

// Only replace addressed cells in the writer's sheet. A shared string can also be an unstyled ID.
async function styleSummary(blob: Blob, rows: readonly SummaryRow[], now: Date) {
  const styles = new Map<string, string>();
  rows.forEach((row, index) => {
    if (row.skipped) return;
    if (row.modificationRuns?.length) {
      const runs = row.modificationRuns.flatMap(([text, category], i) => [...(i ? [{ text: ', ' }] : []), { text, category }]);
      styles.set(getCellAddress(index + 1, HEADERS.indexOf('Modifications')), richText(runs));
    }
    if (!row.uniqueChains?.length) return;
    const molecule = withDomainMetadata(withDomainSequences(parseAbml(row.source).molecule, row.sequences), row.domainMetadata);
    const chains = assembleChains(molecule, bindDomainAnnotationsSync(molecule, row.domainAnnotations));
    groupChainSequences(chains).forEach(({ representative: chain }, column) => {
      const projections = projectResidues(chain);
      const runs = chain.segments.flatMap((segment, i) => segment.origin === 'unknown'
        ? [{ text: segment.sequence ?? '' }] : pdfRuns(segment, projections[i]!));
      if (!runs.some(run => run.category)) return;
      if (runs.map(run => run.text).join('') !== row.uniqueChains?.[column]) throw Error('Summary chain mismatch');
      styles.set(getCellAddress(index + 1, HEADERS.length + column), richText(runs));
    });
  });
  if (!styles.size) return blob;
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const path = 'xl/worksheets/sheet1.xml';
  const xml = strFromU8(files[path]!).replace(/<c r="([A-Z]+\d+)"([^>]*)><v>\d+<\/v><\/c>/g,
    (cell, address: string, attrs: string) => {
      const runs = styles.get(address);
      if (!runs || !attrs.includes('t="s"')) return cell;
      styles.delete(address);
      return '<c r="' + address + '"' + attrs.replace('t="s"', 't="inlineStr"') + '><is>' + runs + '</is></c>';
    });
  if (styles.size) throw Error('Missing Summary rich text cells');
  files[path] = strToU8(xml);
  return new Blob([new Uint8Array(zipSync(files, { mtime: now }))], { type: blob.type });
}
