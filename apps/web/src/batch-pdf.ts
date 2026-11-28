import { batchSummaryFields } from '@multiab/core';
import type { BatchResult } from '@multiab/core';
import { jsPDF } from 'jspdf';
import 'svg2pdf.js';

const FONT = 'NotoSansSC';
const FONT_FILE = 'NotoSansSC.ttf';
let fontData: Promise<string> | undefined;

function loadFont() {
  fontData ??= (async () => {
    const response = await fetch(new URL('./NotoSansSC.ttf.gzip', import.meta.url));
    if (!response.ok || !response.body) throw new Error('Could not load the PDF font.');
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    const blob = await new Response(stream).blob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.onerror = () => reject(new Error('Could not decode the PDF font.'));
      reader.readAsDataURL(blob);
    });
  })().catch((error: unknown) => { fontData = undefined; throw error; });
  return fontData;
}

// Standard PDF fonts cover Latin-1 and common punctuation. Map the two diagram symbols they lack.
const clean = (text: string) => text.replaceAll('\u2032', "'").replaceAll('\u2212', '-');
const usesUnicode = (text: string) => /[^\u0000-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/u.test(clean(text));
// The root title and label hold the row ID, which would otherwise make identical diagrams distinct.
const diagramKey = (svg: string) => svg.replace(/aria-label="[^"]*"/, '').replace(/<title>[^<]*<\/title>/, '');
const margin = 34;
const width = 527;
const bottom = 808;

export async function batchPdf(rows: readonly BatchResult[], progress: (count: number) => void): Promise<Blob> {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true, putOnlyUsedFonts: true });
  doc.setProperties({ title: 'MultiAb batch report' });
  const parser = new DOMParser();
  const links: { page: number; index: number; x: number; y: number; width: number; height: number }[] = [];
  const details: number[] = [];
  const diagrams = new Map<string, SVGElement>();
  const prepare = async (value: string) => {
    if (usesUnicode(value) && !doc.getFontList()[FONT]) {
      doc.addFileToVFS(FONT_FILE, await loadFont());
      doc.addFont(FONT_FILE, FONT, 'normal');
    }
  };
  function text(raw: string, x: number, y: number, size: number, maxWidth = width) {
    const value = clean(raw);
    doc.setFont(usesUnicode(value) ? FONT : 'helvetica', 'normal');
    doc.setFontSize(size);
    const lineHeight = size * 1.2;
    const lines = doc.splitTextToSize(value, maxWidth) as string[];
    doc.text(lines, x, y, { lineHeightFactor: 1.2 });
    return y + lines.length * lineHeight;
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
      element.setAttribute('font-family', 'helvetica');
      for (const node of element.querySelectorAll('text')) {
        node.textContent = clean(node.textContent ?? '');
        if (usesUnicode(node.textContent)) {
          await prepare(node.textContent);
          node.setAttribute('font-family', FONT);
          node.setAttribute('font-weight', 'normal');
        }
      }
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
    return value.length <= max ? value : `${value.slice(0, max - 3)}...`;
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
      await prepare(title);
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
    await prepare(row.id);
    let y = heading(row.id, `Row ${row.index + 1} - ${row.status}`);
    if (row.svg) {
      await diagram(row.svg, margin, y, width, 315);
      y += 330;
    }
    if (row.summary) {
      const { chainCount, domainCount, valency, disulfideCount, payloadSites, nonspecificAdc } = row.summary;
      y = text(`Chains ${chainCount}   Domains ${domainCount}   Valency ${valency ?? 'Unresolved'}   Disulfides ${disulfideCount}   Payload sites ${payloadSites}   ADC ${nonspecificAdc ? 'Yes' : 'No'}`, margin, y, 9) + 12;
    }
    const source = ['Original AbML', row.original, ...(row.source === row.original ? [] : ['', 'Edited AbML', row.source])];
    const extra = row.summary ? batchSummaryFields(row.summary).map(([name, value]) => `${name} ${value === '' ? '-' : value}`).join('   ') : '';
    const content = clean([...(extra ? [extra, ''] : []), ...row.messages, ...(row.messages.length ? [''] : []), ...source].join('\n'));
    await prepare(content);
    doc.setFont(usesUnicode(content) ? FONT : 'courier', 'normal');
    doc.setFontSize(8);
    const lines = doc.splitTextToSize(content, width) as string[];
    for (let line = 0; line < lines.length;) {
      const count = Math.max(1, Math.floor((bottom - y) / 10));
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
  const warnings = issues.filter(({ status }) => status === 'warning').length;
  for (let offset = 0; offset < Math.max(issues.length, 1); offset += 20) {
    doc.addPage();
    const y = heading('Errors and warnings', `${rows.length - issues.length} passed - ${warnings} warnings - ${issues.length - warnings} errors`);
    for (const [index, row] of issues.slice(offset, offset + 20).entries()) {
      const caption = shorten(`${row.index + 1}. ${row.id} - ${row.status} - ${row.messages[0] ?? ''}`, 150);
      await prepare(caption);
      const top = y + index * 34;
      text(caption, margin, top, 9);
      link(row.index, margin, top - 9, width, 32);
    }
  }
  for (const { page, index, x, y, width: w, height } of links) {
    const pageNumber = details[index];
    if (pageNumber === undefined) continue;
    doc.setPage(page);
    doc.link(x, y, w, height, { pageNumber, magFactor: 'Fit' });
  }
  return doc.output('blob');
}
