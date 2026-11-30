import { jsPDF } from 'jspdf';

/** Runs are rendered as selectable vector text, even when a residue changes colour. */
export interface SequenceTextRun { readonly text: string; readonly color?: string; readonly bold?: boolean }
export interface PdfSequenceDomain {
  readonly heading: string;
  readonly source: string;
  readonly regions?: string;
  readonly notes?: readonly string[];
  readonly runs: readonly SequenceTextRun[];
}
export interface PdfSequenceChain { readonly heading: string; readonly domains: readonly PdfSequenceDomain[] }

export function chainSequencePdf(chains: readonly PdfSequenceChain[], legend: readonly string[], swatches: readonly SequenceTextRun[] = []): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true, putOnlyUsedFonts: true });
  doc.setProperties({ title: 'MultiAb chain sequences' });
  const margin = 38, right = doc.internal.pageSize.getWidth() - margin;
  const bottom = doc.internal.pageSize.getHeight() - 46;
  const ink = '#1e2933';
  let y = 0, context = '';
  function page(continued = false) {
    if (continued) doc.addPage();
    doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor(ink);
    doc.text('Chain sequences', margin, 42);
    doc.setFont('helvetica', 'normal').setFontSize(9);
    doc.text(`MultiAb   /   ${doc.getNumberOfPages()}`, right, 42, { align: 'right' });
    doc.setDrawColor('#c5cbd1').line(margin, 52, right, 52);
    y = 70;
    if (continued && context) { doc.text(`${context} (continued)`, margin, y); y += 18; }
  }
  function space(height: number) { if (y + height > bottom) page(true); }
  function label(text: string, size = 9, bold = false) {
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size);
    // Keep reference labels legible in the standard PDF fonts (e.g. Vκ and Vλ).
    const printable = text.replaceAll('κ', 'kappa').replaceAll('λ', 'lambda');
    const lines: string[] = doc.splitTextToSize(printable, right - margin);
    for (const line of lines) {
      space(size + 4);
      doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(ink).text(line, margin, y);
      y += size + 4;
    }
  }
  function residues(runs: readonly SequenceTextRun[]) {
    const size = 10, cellWidth = size * 0.6, columns = Math.floor((right - margin) / cellWidth);
    let column = 0;
    for (const run of runs) {
      for (let i = 0; i < run.text.length;) {
        if (column === 0) space(14);
        const count = Math.min(columns - column, run.text.length - i);
        doc.setFont('courier', run.bold ? 'bold' : 'normal').setFontSize(size).setTextColor(run.color ?? ink)
          .text(run.text.slice(i, i + count), margin + cellWidth * column, y);
        i += count; column += count;
        if (column === columns) { column = 0; y += 14; }
      }
    }
    if (column) y += 14;
  }
  page();
  for (const line of legend) label(line);
  if (swatches.length) {
    space(20);
    let x = margin;
    for (const swatch of swatches) {
      doc.setFont('helvetica', 'normal').setFontSize(9);
      const w = doc.getTextWidth(swatch.text) + 25;
      if (x + w > right) { x = margin; y += 15; space(15); }
      doc.setFillColor(swatch.color ?? ink).rect(x, y - 7, 7, 7, 'F');
      doc.setTextColor(ink).text(swatch.text, x + 11, y); x += w;
    }
    y += 15;
  }
  for (const chain of chains) {
    space(76); context = chain.heading; y += 8; label(chain.heading, 13, true);
    for (const domain of chain.domains) {
      space(55); context = `${chain.heading} / ${domain.heading}`;
      label(domain.heading, 10, true); label(domain.source);
      if (domain.regions) label(domain.regions);
      residues(domain.runs);
      for (const note of domain.notes ?? []) label(note);
      y += 7;
    }
  }
  return doc.output('blob');
}
