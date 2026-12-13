import { batchReviewNote, sequenceImportText } from './sequence-import-language';
import { batchSummaryFields } from '@multiab/core';
import { jsPDF } from 'jspdf';
import 'svg2pdf.js';

import type { BatchDisplayRow } from './batch-worker';
import { batchRowPdfStructure } from './chain-sequence-report';
import { PDF_UNICODE_FONT, preparePdfFont, preparePdfSvg, usesPdfUnicode } from './pdf-fonts';

// The root title and label hold the row ID, which would otherwise make identical diagrams distinct.
export const diagramKey = (svg: string): string => svg.replace(/aria-label="[^"]*"/, '').replace(/<title>[^<]*<\/title>/, '');
export function reportNotes({ warnings, information, diagnostics }: Pick<BatchDisplayRow, 'warnings' | 'information' | 'diagnostics'>, t = sequenceImportText('en')): string {
  return [warnings.length && [t('reviewWarnings'), ...new Set(warnings.map(note => batchReviewNote(t, note, diagnostics)))].join('\n'),
    information?.length && [t('reviewInfo'), ...new Set(information.map(note => batchReviewNote(t, note, diagnostics)))].join('\n')].filter(Boolean).join('\n\n');
}

const margin = 34;
const width = 527;
const bottom = 808;

export async function batchPdf(rows: readonly BatchDisplayRow[], progress: (count: number) => void, t = sequenceImportText('en')): Promise<Blob> {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true, putOnlyUsedFonts: true });
  doc.setProperties({ title: 'MultiAb batch report' });
  const parser = new DOMParser();
  const links: { page: number; index: number; x: number; y: number; width: number; height: number }[] = [];
  const details: number[] = [];
  const diagrams = new Map<string, SVGElement>();
  function wrap(value: string, size: number, maxWidth = width, asciiFont = 'helvetica'): string[] {
    doc.setFont(usesPdfUnicode(value) ? PDF_UNICODE_FONT : asciiFont, 'normal').setFontSize(size);
    return doc.splitTextToSize(value, maxWidth) as string[];
  }
  function text(value: string, x: number, y: number, size: number, maxWidth = width) {
    const lines = wrap(value, size, maxWidth);
    doc.text(lines, x, y, { lineHeightFactor: 1.2 });
    return y + lines.length * size * 1.2;
  }
  function heading(title: string, caption: string) {
    const y = text(title, margin, 56, 19);
    return text(caption, margin, y + 2, 10) + 10;
  }
  async function diagram(svg: string, x: number, y: number, w: number, h: number) {
    const key = diagramKey(svg);
    let element = diagrams.get(key);
    if (!element) {
      element = parser.parseFromString(svg, 'image/svg+xml').documentElement as unknown as SVGElement;
      await preparePdfSvg(doc, element);
      if (diagrams.size < 128) diagrams.set(key, element);
    }
    const intrinsicWidth = Number(element.getAttribute('width'));
    const intrinsicHeight = Number(element.getAttribute('height'));
    const scale = Math.min(w / intrinsicWidth, h / intrinsicHeight);
    const fittedWidth = intrinsicWidth * scale;
    const fittedHeight = intrinsicHeight * scale;
    await doc.svg(element, { x: x + (w - fittedWidth) / 2, y: y + (h - fittedHeight) / 2, width: fittedWidth, height: fittedHeight });
  }
  function link(index: number, x: number, y: number, w: number, h: number) {
    links.push({ page: doc.getCurrentPageInfo().pageNumber, index, x, y, width: w, height: h });
  }
  function shorten(value: string, max: number) {
    const chars = Array.from(value);
    return chars.length <= max ? value : `${chars.slice(0, max - 3).join('')}...`;
  }
  const issues = rows.filter(({ status }) => status !== 'pass');
  for (let offset = 0; offset < rows.length; offset += 24) {
    if (offset) doc.addPage();
    const top = heading('Structure overview', `${rows.length} rows - Overview ${offset / 24 + 1}`);
    const pageRows = rows.slice(offset, offset + 24);
    for (const [slot, row] of pageRows.entries()) {
      const x = margin + (slot % 4) * 133;
      const y = top + Math.floor(slot / 4) * 108;
      const title = shorten(row.id, 28);
      await preparePdfFont(doc, title);
      doc.setDrawColor(216, 226, 220);
      doc.roundedRect(x, y, 127, 102, 4, 4);
      text(title, x + 5, y + 12, 8, 117);
      if (row.svg) await diagram(row.svg, x + 4, y + 26, 119, 61);
      else text('Render failed', x + 5, y + 52, 8, 117);
      text(row.status, x + 5, y + 95, 8, 117);
      link(row.index, x, y, 127, 102);
    }
    await new Promise(requestAnimationFrame);
  }
  for (const [index, row] of rows.entries()) {
    doc.addPage();
    details[row.index] = doc.getCurrentPageInfo().pageNumber;
    await preparePdfFont(doc, row.id);
    let y = 56;
    const title = wrap(row.id, 19);
    for (const line of title) {
      if (y + 23 > bottom) { doc.addPage(); y = 50; }
      doc.text(line, margin, y);
      y += 23;
    }
    if (y + 30 > bottom) { doc.addPage(); y = 50; }
    y = text(`Row ${row.index + 1} - ${row.status}`, margin, y + 2, 10) + 10;
    const { formatSvg } = batchRowPdfStructure(row);
    if (formatSvg) {
      const height = (bottom - 50) * 0.30;
      if (y + height + 40 > bottom) { doc.addPage(); y = 50; }
      await diagram(formatSvg, margin, y, width, height);
      y += height + 15;
    }
    if (row.summary) {
      if (y + 26 > bottom) { doc.addPage(); y = 50; }
      const { chainCount, domainCount, valency, disulfideCount } = row.summary;
      y = text(`Chains ${chainCount}   Domains ${domainCount}   Valency ${valency ?? 'Unresolved'}   Disulfides ${disulfideCount}`, margin, y, 9) + 12;
    }
    const source = ['Original AbML', row.original, ...(row.source === row.original ? [] : ['', 'Edited AbML', row.source])];
    const extra = row.summary ? batchSummaryFields(row.summary).map(([name, value]) => `${name} ${value === '' ? '-' : value}`).join('   ') : '';
    const content = [extra, reportNotes(row, t), source.join('\n')].filter(Boolean).join('\n\n');
    await preparePdfFont(doc, content);
    const lines = wrap(content, 8, width, 'courier');
    for (let line = 0; line < lines.length;) {
      if (y + 10 > bottom) { doc.addPage(); y = 50; }
      const count = Math.floor((bottom - y) / 10);
      doc.text(lines.slice(line, line + count), margin, y, { lineHeightFactor: 1.25 });
      line += count;
      if (line < lines.length) {
        doc.addPage();
        y = 50;
      }
    }
    if ((index + 1) % 16 === 0 || index + 1 === rows.length) {
      progress(index + 1);
      await new Promise(requestAnimationFrame);
    }
  }
  const unfinished = issues.filter(row => row.status === 'unfinished').length;
  const warnings = issues.filter(({ status }) => status === 'warning').length;
  function newIssuesPage(): number {
    doc.addPage();
    return heading('Errors and warnings', `${rows.length - issues.length} passed - ${warnings} warnings - ${issues.length - warnings - unfinished} errors` + (unfinished ? ` - ${unfinished} unfinished` : ''));
  }
  let issueY = newIssuesPage();
  for (const row of issues) {
    const caption = shorten(`${row.index + 1}. ${row.id} - ${row.status} - ${row.warnings[0] ?? ''}`, 150);
    await preparePdfFont(doc, caption);
    const height = wrap(caption, 9).length * 10.8 + 10;
    if (issueY + height > bottom) issueY = newIssuesPage();
    link(row.index, margin, issueY - 9, width, height);
    issueY = text(caption, margin, issueY, 9) + 10;
  }
  for (const { page, index, x, y, width: w, height } of links) {
    const pageNumber = details[index];
    if (pageNumber === undefined) continue;
    doc.setPage(page);
    doc.link(x, y, w, height, { pageNumber, magFactor: 'Fit' });
  }
  return doc.output('blob');
}
