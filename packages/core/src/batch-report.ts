import { batchSummaryFields,portableSource } from './abml-batch.js';
import type { BatchResult } from './abml-batch.js';

const escapeHtml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const status = (row: BatchResult) => row.status === 'pass' || row.status === 'warning' ? row.status : 'error';
const svgImage = (svg: string) => `<img alt="Structure diagram" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.toWellFormed())}">`;


function pages<T>(items: readonly T[], size: number): T[][] {
  const result = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

export function batchReportHtml(rows: readonly BatchResult[], detailDiagram = (row: BatchResult) => row.svg): string {
  const entries = rows.map((row, index) => ({ row, number: index + 1 }));
  const overview = pages(entries, 24).map((page, index) => `<section><h1>Structure overview</h1><p>${rows.length} rows · Overview ${index + 1}</p><div class="grid">${page.map(({ row, number }) => `<a href="#row-${number}"><span>${escapeHtml(row.id)}</span>${row.svg ? svgImage(row.svg) : '<p>Render failed</p>'}<small>${status(row)}</small></a>`).join('')}</div></section>`);
  const details = entries.map(({ row, number }) => {
    const summary = row.summary;
    const metrics = summary ? [['Chains', summary.chainCount], ['Domains', summary.domainCount], ['Valency', summary.valency ?? 'Unresolved'], ['Disulfides', summary.disulfideCount]] : [];
    const original=portableSource(row.original);
    const edited=portableSource(row.source);
    const source=[original&&'Original AbML\n'+original,edited&&edited!==original&&'Edited AbML\n'+edited].filter(Boolean).join('\n\n');
    const extra = summary ? batchSummaryFields(summary).map(([name, value]) => `${name} ${value === '' ? '—' : value}`).join(' · ') : '';
    const text = [extra, row.warnings.join('\n'), source].filter(Boolean).join('\n\n');
    const svg = detailDiagram(row);
    return `<section id="row-${number}" class="detail"><h1>${escapeHtml(row.id)}</h1><p>Row ${number} · ${status(row)}</p>${svg ? `<div class="diagram">${svgImage(svg)}</div>` : ''}${metrics.length ? `<table><thead><tr>${metrics.map(([name]) => `<th>${name}</th>`).join('')}</tr></thead><tbody><tr>${metrics.map(([, value]) => `<td>${escapeHtml(String(value))}</td>`).join('')}</tr></tbody></table>` : ''}<div class="copy"><pre>${escapeHtml(text)}</pre></div></section>`;
  });
  const issues = entries.filter(({ row }) => status(row) !== 'pass');
  const counts = `${rows.length - issues.length} passed · ${issues.filter(({ row }) => status(row) === 'warning').length} warnings · ${issues.filter(({ row }) => status(row) === 'error').length} errors`;
  const totals = (issues.length ? pages(issues, 20) : [[]]).map((page) => `<section><h1>Errors and warnings</h1><p>${counts}</p><div class="issues">${page.map(({ row, number }) => `<p><a href="#row-${number}">${number}. ${escapeHtml(row.id)}</a> · ${status(row)} · ${escapeHtml(row.warnings[0] ?? '')}${row.warnings.length > 1 ? ` (+${row.warnings.length - 1} more)` : ''}</p>`).join('')}</div></section>`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>MultiAb batch report</title><style>
@page{size:A4;margin:12mm}*{box-sizing:border-box}body{margin:0;color:#172822;font:11pt/1.3 system-ui,sans-serif;print-color-adjust:exact}section{width:185mm;height:272mm;break-after:page;overflow:hidden}section.detail{height:auto;min-height:272mm;overflow:visible}section:last-of-type{break-after:auto}h1,p{margin:0 0 3mm;overflow-wrap:anywhere}h1{font-size:20pt}a{color:#145a49}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:2mm}.grid a{height:38mm;min-width:0;border:1px solid #d8e2dc;border-radius:2mm;padding:1mm;display:flex;flex-direction:column;align-items:center;justify-content:space-between;font-size:9pt}.grid span{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.grid img{height:24mm;max-width:100%;object-fit:contain}.detail{display:block}.diagram{height:115mm;flex:none;display:grid;place-items:center;margin-bottom:3mm}.diagram img{max-width:100%;max-height:100%;width:auto;height:auto}table{border-collapse:collapse;margin-bottom:4mm;font-size:10pt}th,td{border:1px solid #ccd7d0;text-align:left;padding:2mm}.copy{display:block}pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:9pt/1.2 ui-monospace,monospace}.issues p{height:10mm;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;margin-bottom:2mm}
</style></head><body>${[...overview, ...details, ...totals].join('')}</body></html>`;
}
