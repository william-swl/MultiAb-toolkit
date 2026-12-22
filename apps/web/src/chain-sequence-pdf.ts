import { jsPDF } from 'jspdf';
import 'svg2pdf.js';
import { MUTATION_CATEGORIES } from '@multiab/core';
import type { MutationCategory } from '@multiab/core';
import { addPdfOutline } from './pdf-outline';
import type { PdfBookmark } from './pdf-outline';
import { pdfFamily, preparePdfFont, preparePdfSvg } from './pdf-fonts';

/** Runs remain selectable text, including residues drawn in different colors. */
const mutationColors = new Map(MUTATION_CATEGORIES.map(({ id, color }) => [id, color]));
const cdrBackground = '#fef2d6'; // Matches the CDR background in the workbench.
export interface SequenceTextRun {
  readonly text: string;
  readonly category?: MutationCategory;
  readonly cdr?: boolean;
  readonly placeholderLength?: number;
}
export interface PdfDomainMutation {
  readonly label: string;
  readonly category?: MutationCategory;
  readonly chain?: number;
}
export interface PdfSequenceDomain {
  readonly name: string;
  readonly range: string;
  readonly source?: string;
  readonly notes: readonly string[];
  readonly runs: readonly SequenceTextRun[];
  readonly mutations: readonly PdfDomainMutation[];
}
export interface PdfSequenceChain {
  readonly name: string;
  readonly source: string;
  readonly isTemplate?: boolean;
  readonly sequenceLength: number | null;
  readonly notes: readonly string[];
  readonly fullRuns: readonly SequenceTextRun[];
  readonly domains: readonly PdfSequenceDomain[];
}
export interface SequenceReport {
  readonly abml?:string;
  readonly moleculeName?: string | undefined;
  readonly formatSvg?: string | undefined;
  readonly formatCaption: string;
  readonly chains: readonly PdfSequenceChain[];
  readonly legend: readonly string[];
  readonly cdrScheme: 'IMGT' | 'Kabat';
}

function createDocument(title: string) {
  // Three decimals preserve 8-bit RGB channels in both text and vector fills.
  const doc = new jsPDF({ unit: 'pt', format: 'a4', precision: 3, compress: true, putOnlyUsedFonts: true });
  doc.setProperties({ title });
  doc.setDisplayMode('fullwidth', 'continuous', 'UseOutlines');
  return doc;
}

export async function chainSequencePdf(report: SequenceReport, signal?: AbortSignal): Promise<Blob> {
  const doc = createDocument(report.moleculeName || 'MultiAb chain sequences');
  addPdfOutline(doc, await drawReport(doc, report, signal));
  signal?.throwIfAborted();
  return doc.output('blob');
}

export async function combinedSequencePdf(
  rows: readonly { id: string; report: () => SequenceReport }[], progress: (done: number) => void, signal?: AbortSignal,
): Promise<Blob> {
  const doc = createDocument('MultiAb chain reports');
  const outline: PdfBookmark[] = [];
  for (const [index, row] of rows.entries()) {
    signal?.throwIfAborted();
    if (index) doc.addPage();
    const page = doc.getNumberOfPages();
    const children = await drawReport(doc, row.report(), signal);
    outline.push({ title: `${index + 1}. ${row.id}`, page, top: doc.internal.pageSize.getHeight(), children });
    progress(index + 1);
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  signal?.throwIfAborted();
  addPdfOutline(doc, outline);
  return doc.output('blob');
}

async function drawReport(doc: jsPDF, report: SequenceReport, signal?: AbortSignal): Promise<PdfBookmark[]> {
  signal?.throwIfAborted();
  await preparePdfFont(doc, [report.abml??'',report.moleculeName ?? '', report.formatCaption, ...report.legend, ...report.chains.flatMap(chain => [
    chain.name, chain.source, ...chain.notes, ...chain.domains.flatMap(domain => [
      domain.name, domain.range, domain.source ?? '', ...domain.notes, ...domain.mutations.map(({ label }) => label),
    ]),
  ])].join('\n'));

  const margin = 38, pageHeight = doc.internal.pageSize.getHeight();
  const right = doc.internal.pageSize.getWidth() - margin, width = right - margin;
  const bottom = pageHeight - 38;
  const ink = '#1e2933', muted = '#526477', rule = '#d4dde5';
  const bookmarks: PdfBookmark[] = [];
  let y = 0;

  function page(addPage = false): void {
    if (addPage) doc.addPage();
    doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor(ink);
    doc.text('MultiAb / Chain sequences', margin, 37);
    doc.setFont('helvetica', 'normal').setTextColor(muted);
    doc.text(`${doc.getNumberOfPages()}`, right, 37, { align: 'right' });
    doc.setDrawColor(rule).line(margin, 48, right, 48);
    y = 67;
  }
  function space(height: number): void {
    signal?.throwIfAborted();
    if (y + height > bottom) page(true);
  }
  function paragraph(text: string, size = 9, bold = false, color = ink, templateWarning = false): void {
    const family = pdfFamily(text);
    const weight = bold ? 'bold' : 'normal';
    const lineHeight = size + 4;
    doc.setFont(family, weight).setFontSize(size);
    const inset = templateWarning ? size + 4 : 0;
    const lines: string[] = doc.splitTextToSize(text, width - inset);
    for (const [index, line] of lines.entries()) {
      space(lineHeight);
      if (templateWarning && index === 0) drawTemplateWarning(y + size * .57);
      doc.setFont(family, weight).setFontSize(size).setTextColor(color);
      doc.text(line, margin + inset, y, { baseline: 'top' });
      y += lineHeight;
    }
  }
  function drawTemplateWarning(center: number): void {
    const x = margin + 6;
    doc.saveGraphicsState();
    doc.setFillColor(cdrBackground).setDrawColor('#9a5b00').setLineWidth(1);
    doc.triangle(x, center - 6, x + 6, center + 5, x - 6, center + 5, 'FD');
    doc.line(x, center - 2, x, center + 1);
    doc.setFillColor('#9a5b00').circle(x, center + 3, .65, 'F');
    doc.restoreGraphicsState();
  }
  function bookmark(title: string, parent?: PdfBookmark): PdfBookmark {
    const entry: PdfBookmark = { title, page: doc.getNumberOfPages(), top: pageHeight - y + 6, children: [] };
    (parent?.children ?? bookmarks).push(entry);
    return entry;
  }
  function residues(runs: readonly SequenceTextRun[]): void {
    const size = 10, cellWidth = size * 0.6, columns = Math.floor(width / cellWidth);
    const lineHeight = 14;
    let column = 0;
    for (const run of runs) {
      if (run.placeholderLength !== undefined) {
        if (column) { y += lineHeight; column = 0; }
        paragraph(`${run.placeholderLength.toLocaleString('en-US')} unknown residues (declared LENGTH)`, 9, false, muted);
        continue;
      }
      for (let i = 0; i < run.text.length;) {
        if (column === 0) space(lineHeight);
        const count = Math.min(columns - column, run.text.length - i);
        const x = margin + cellWidth * column;
        if (run.cdr) doc.setFillColor(cdrBackground).rect(x, y - 1, cellWidth * count, 12, 'F');
        const color = run.category && mutationColors.get(run.category);
        doc.setFont('courier', run.category ? 'bold' : 'normal').setFontSize(size).setTextColor(color ?? ink)
          .text(run.text.slice(i, i + count), x, y, { baseline: 'top' });
        i += count;
        column += count;
        if (column === columns) { column = 0; y += lineHeight; }
      }
    }
    if (column) y += lineHeight;
  }
  function mutations(items: readonly PdfDomainMutation[]): void {
    if (!items.length) return;
    const size = 9, lineHeight = 13;
    let x = margin;
    function write(text: string, color: string, bold = false): void {
      const family = pdfFamily(text);
      const weight = bold ? 'bold' : 'normal';
      doc.setFont(family, weight).setFontSize(size);
      if (x > margin && x + doc.getTextWidth(text.trimEnd()) > right) {
        y += lineHeight;
        x = margin;
      }
      const lines: string[] = doc.splitTextToSize(text.trimEnd(), width);
      for (const [index, line] of lines.entries()) {
        if (index) { y += lineHeight; x = margin; }
        space(lineHeight);
        doc.setFont(family, weight).setFontSize(size).setTextColor(color).text(line, x, y, { baseline: 'top' });
        x += doc.getTextWidth(index === lines.length - 1 && text.endsWith(' ') ? `${line} ` : line);
      }
    }
    write('Mutations: ', muted, true);
    for (const [index, { label, category, chain }] of items.entries()) {
      const text = chain === undefined ? label : `Chain ${chain}: ${label}`;
      write(index < items.length - 1 ? `${text}; ` : text, (category && mutationColors.get(category)) ?? ink);
    }
    y += lineHeight;
  }

  page();
  bookmark('Format');
  if (report.moleculeName) paragraph(report.moleculeName, 23, true);
  paragraph('Format', report.moleculeName ? 15 : 23, true);
  const caption = report.formatCaption;
  doc.setFont(pdfFamily(caption), 'normal').setFontSize(10);
  const firstLine = doc.splitTextToSize(caption, width - doc.getTextWidth('...'))[0] as string;
  paragraph(firstLine.length < caption.length ? firstLine + '...' : caption, 10, false, muted);
  if (report.formatSvg) {
    const element = new DOMParser().parseFromString(report.formatSvg, 'image/svg+xml').documentElement as unknown as SVGElement;
    const svgWidth = Number(element.getAttribute('width')), svgHeight = Number(element.getAttribute('height'));
    if (element.localName !== 'svg' || !svgWidth || !svgHeight) throw new Error('Could not render the Format diagram.');
    await preparePdfSvg(doc, element);
    const scale = Math.min(width / svgWidth, (bottom - margin) * 0.30 / svgHeight, 1);
    space(svgHeight * scale + 16);
    y += 16;
    const diagramWidth = svgWidth * scale;
    await doc.svg(element, { x: margin + (width - diagramWidth) / 2, y, width: diagramWidth, height: svgHeight * scale });
    y += svgHeight * scale + 20;
  }
  for (const [index, chain] of report.chains.entries()) {
    if (!index) space(111);
    if (index) {
      space(111);
      if (y > 67) {
        y += 12;
        doc.setDrawColor(rule).line(margin, y, right, y);
        y += 13;
      }
    }
    const chapter = bookmark(chain.name);
    paragraph(chain.name, 18, true, ink, chain.isTemplate);
    paragraph([chain.sequenceLength === null ? 'Length unresolved' : `${chain.sequenceLength} aa`, chain.source].filter(Boolean).join(' / '), 10, false, muted);
    for (const note of chain.notes) paragraph(note);
    y += 8;
    space(32);
    bookmark('Full-length sequence', chapter);
    paragraph('Full-length sequence', 11, true, ink, chain.isTemplate);
    if (chain.fullRuns.length) residues(chain.fullRuns);
    else paragraph('Full-length sequence unresolved. Available residues are shown by domain.');
    y += 14;

    const domainLeadHeight = (domain: PdfSequenceDomain): number => {
      const headingAndResidues = 14 + 14;
      if (!domain.source) return headingAndResidues;
      doc.setFont(pdfFamily(domain.source), 'normal').setFontSize(9);
      const sourceLines: string[] = doc.splitTextToSize(domain.source, width);
      return headingAndResidues + sourceLines.length * 13;
    };
    const first = chain.domains[0];
    space(16 + (first ? domainLeadHeight(first) : 0));
    const details = bookmark('Domain details', chapter);
    paragraph('Domain details', 12, true);
    for (const domain of chain.domains) {
      space(domainLeadHeight(domain));
      bookmark(domain.name, details);
      paragraph(`${domain.name} / ${domain.range}`, 10, true);
      if (domain.source) paragraph(domain.source, 9, false, muted);
      residues(domain.runs);
      mutations(domain.mutations);
      for (const note of domain.notes) paragraph(note);
      y += 10;
    }
  }

  space(72);
  y += 12;
  bookmark('Sequence guide');
  paragraph('Sequence guide', 15, true);
  for (const note of report.legend) paragraph(note);
  space(13);
  doc.setFillColor(cdrBackground).rect(margin, y + 1, 7, 7, 'F');
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(ink)
    .text(`CDR (amber background, ${report.cdrScheme}): complementarity-determining region.`, margin + 11, y, { baseline: 'top' });
  y += 13;
  y += 6;
  space(30);
  paragraph('Bold colored text marks mutated residues:', 9, true);
  let x = margin;
  for (const { label, color } of MUTATION_CATEGORIES) {
    doc.setFont('helvetica', 'normal').setFontSize(9);
    const slot = doc.getTextWidth(label) + 25;
    if (x + slot > right) { x = margin; if (y + 30 > bottom) page(true); else y += 15; }
    doc.setFillColor(color).rect(x, y + 1, 7, 7, 'F');
    doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(ink);
    doc.text(label, x + 11, y, { baseline: 'top' });
    x += slot;
  }
  if(report.abml){
    y+=25;
    space(42);
    bookmark('AbML');
    paragraph('AbML',12,true);
    const family=pdfFamily(report.abml);
    const font=family==='helvetica'?'courier':family;
    doc.setFont(font,'normal').setFontSize(8);
    const lines:string[]=doc.splitTextToSize(report.abml,width-14);
    for(const line of lines){
      space(13);
      doc.setFillColor('#f3f5f7').rect(margin,y,width,13,'F');
      doc.setFont(font,'normal').setFontSize(8).setTextColor(ink).text(line,margin+7,y+2,{baseline:'top'});
      y+=13;
    }
  }
  return bookmarks;
}
