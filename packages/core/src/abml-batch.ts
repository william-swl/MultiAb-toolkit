import { withDomainMetadata } from './project-domain-metadata.js';
import type { DomainMetadataMap } from './project-domain-metadata.js';
import { parseAbml } from './abml-parser.js';
import { withDomainSequences } from './abml-model.js';
import type { DomainSequence } from './abml-model.js';
import { validateAbml } from './abml-validation.js';
import { serializePortableAbml } from './abml-serializer.js';
import { assembleChains, groupChainSequences } from './chain-sequences.js';
import { bindDomainAnnotationsSync } from './domain-annotations.js';
import type { DomainAnnotationBinding } from './domain-annotations.js';
import { listMoleculeModifications } from './fc-engineering.js';
import { summarizeAbml } from './abml-summary.js';
import { renderAbmlSvg } from './abml-svg.js';
import { groupEngineeringReviews, formatEngineeringReview, reviewAntibodyEngineering } from './engineering-review.js';
import type { DiagramRenderOptions } from './abml-svg.js';

export const MAX_BATCH_BYTES = 10_000_000;
export const MAX_BATCH_ROWS = 5_000;

export interface BatchTable { headers: string[]; rows: string[][] }
export interface BatchMapping { id: number; abml: number }
export interface BatchInput { index: number; id: string; source: string; original: string }
export interface BatchResult extends BatchInput {
  status: 'pass' | 'warning' | 'error' | 'unfinished';
  messages: string[];
  diagnostics?: { code: string; message: string; review?: boolean; warning?: boolean }[];
  warnings: string[];
  normalized?: string;

  svg?: string;
  /** Distinct modification names (`, `-joined), without chain or domain. */
  modifications?: string;
  modificationRuns?: ReturnType<typeof listMoleculeModifications>;
  /** Deduplicated chain sequences (matching FASTA unique chains order); omitted when any chain has unresolved segments. */
  uniqueChains?: readonly string[];
  summary?: ReturnType<typeof summarizeAbml>;
}

export function checkBatchTable(table: BatchTable): BatchTable {
  let rowCount = table.rows.length;
  while (rowCount && table.rows[rowCount - 1]!.every(value => !value.trim())) rowCount--;
  if (rowCount < table.rows.length) table = { ...table, rows: table.rows.slice(0, rowCount) };
  if (!table.headers.length || !table.rows.length) throw new Error('Include a header and at least one data row.');
  if (table.rows.length > MAX_BATCH_ROWS) throw new Error(`A batch can contain at most ${MAX_BATCH_ROWS} data rows.`);
  return table;
}

export function batchTableFromSheet(sheet: readonly (readonly unknown[])[]): BatchTable {
  const [headers = [], ...rows] = sheet;
  const cellText = (value: unknown) => value == null ? '' : value instanceof Date ? value.toISOString() : String(value);
  return checkBatchTable({
    headers: headers.map((value) => cellText(value).trim()),
    rows: rows.filter((row) => row.some((value) => value != null)).map((row) => row.map(cellText)),
  });
}

export function readBatchTable(input: string, separator: ',' | '\t'): BatchTable {
  input = input.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closed = false;
  let lastNonemptyRow = 0;
  let rowCount = 0;
  const tsvQuotedField = /"(?:[^"]|"")*"(?=\t|\r|\n|$)/y;
  function nextField() {
    row.push(field);
    field = '';
    closed = false;
  }
  function nextRow() {
    nextField();
    if (row.length > 1 || row[0]?.trim()) {
      rowCount++;
      if (rowCount <= MAX_BATCH_ROWS + 1) rows.push(row);
      if (row.some(value => value.trim())) {
        if (rowCount > MAX_BATCH_ROWS + 1) throw new Error(`A batch can contain at most ${MAX_BATCH_ROWS} data rows.`);
        lastNonemptyRow = rows.length;
      }
    }
    row = [];
  }
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else field += char;
    } else if (char === separator) nextField();
    else if (char === '\n' || char === '\r') {
      nextRow();
      if (char === '\r' && input[i + 1] === '\n') i++;
    } else if (char === '"' && !field && !closed) {
      tsvQuotedField.lastIndex = i;
      if (separator === ',' || tsvQuotedField.test(input)) quoted = true;
      else field += char;
    }
    else if (separator === ',' && (closed || char === '"')) throw new Error(`Unexpected character in tabular record ${rows.length + 1}.`);
    else field += char;
  }
  if (quoted) throw new Error(`Unclosed quoted field in tabular record ${rows.length + 1}.`);
  nextRow();
  const [headers = [], ...data] = rows.slice(0, lastNonemptyRow);
  return checkBatchTable({ headers: headers.map((header) => header.trim()), rows: data });
}

export function inferBatchMapping({ headers }: BatchTable): BatchMapping {
  const names = headers.map((header) => header.toLowerCase().replace(/[\s_-]+/g, ''));
  return { id: names.findIndex((name) => ['id', 'name', 'moleculeid', 'sampleid', '编号', '名称'].includes(name)), abml: names.findIndex((name) => ['abml', 'abmlstring', 'structure', '构型'].includes(name)) };
}

export function batchInputs(table: BatchTable, mapping: BatchMapping): BatchInput[] {
  checkBatchTable(table);
  if ([mapping.id, mapping.abml].some((index) => !Number.isInteger(index) || index < 0 || index >= table.headers.length) || mapping.id === mapping.abml) {
    throw new Error('Choose distinct ID and AbML columns.');
  }
  return table.rows.map((row, index) => {
    const source = row[mapping.abml] ?? '';
    return { index, id: row[mapping.id]?.trim() || `Row ${index + 1}`, source, original: source };
  });
}

export interface BatchRenderOptions extends DiagramRenderOptions {
  readonly sequences?: readonly DomainSequence[];
  readonly domainMetadata?: DomainMetadataMap;
}

export function renderBatchRow(input: BatchInput, options?: BatchRenderOptions,
  boundNumbering?: ReadonlyMap<number, DomainAnnotationBinding>): BatchResult {
  try {
    if (!input.source.trim()) return { ...input, status: 'error', messages: ['AbML is empty.'], warnings: ['AbML is empty.'] };
    const { molecule: parsed, diagnostics } = parseAbml(input.source);
    const molecule = withDomainMetadata(withDomainSequences(parsed, options?.sequences), options?.domainMetadata);
    const issues = [...diagnostics, ...validateAbml(molecule)];
    const messages = issues.map(({ code, message }) => `${code}: ${message}`);
    const diagnosticsForExport = issues.map(({ code, message, severity }) => ({ code, message, ...(severity === 'warning' && { warning: true }) }));
    const errors = issues.filter(({ severity }) => severity === 'error').map(({ message }) => message);
    const warnings = issues.filter(({ severity }) => severity === 'warning').map(({ message }) => message);
    if (errors.length) return { ...input, status: 'error', messages, diagnostics: diagnosticsForExport, warnings: [...errors, ...warnings] };
    const bindings = boundNumbering ?? options?.bindings ?? bindDomainAnnotationsSync(molecule, options?.domainAnnotations);
    const chains = assembleChains(molecule, bindings);
    const uniqueChains = chains.length && chains.every((chain) => chain.sequence)
      ? groupChainSequences(chains).map((group) => group.representative.sequence!)
      : undefined;
    const reviews = reviewAntibodyEngineering(molecule, options?.annotations, chains);
    const grouped = groupEngineeringReviews(reviews);
    messages.push(...grouped.map(formatEngineeringReview));
    diagnosticsForExport.push(...grouped.map(({ code, message, sourceUrl }) =>
      ({ code, review: true, message: sourceUrl ? message + ' ' + sourceUrl : message })));
    warnings.push(...grouped.filter(({ severity }) => severity === 'warning').map(({ message }) => message));
    const modificationRuns = listMoleculeModifications(molecule, new Map([...bindings].flatMap(([id, { eu }]) => eu ? [[id, eu] as const] : [])));
    return { ...input, diagnostics: diagnosticsForExport, status: warnings.length ? 'warning' : 'pass', messages, warnings, normalized: serializePortableAbml(molecule), summary: summarizeAbml(molecule, options?.annotations),
      modifications: modificationRuns.map(([name]) => name).join(', '), modificationRuns,
      ...(uniqueChains ? { uniqueChains } : {}),
      svg: renderAbmlSvg(molecule, { title: input.id, chainLabels: true, comments: false, sketch: true, ...options, bindings }) };
  } catch (error) {
    const messages = [error instanceof Error ? error.message : 'Could not render row.'];
    return { ...input, status: 'error', messages, warnings: messages };
  }
}

export function portableSource(source:string) {
  const {molecule,diagnostics}=parseAbml(source);
  if(!source.trim()||diagnostics.some(d=>d.severity==='error'))return '';
  return serializePortableAbml(molecule);
}

// Legacy sequences follow topology and may share its line or span several lines.
// On malformed input keep only the unambiguous prefix, never a partial record.
function diagnosticSource(source: string): string {
  const portable = portableSource(source);
  if (portable) return portable;
  const boundary = source.search(/[AD]\s*S\s*E\s*Q|@\s*MultiAb\s*:/i);
  let prefix = boundary === -1 ? source : source.slice(0, boundary);
  if (boundary !== -1 && prefix.lastIndexOf('[') > prefix.lastIndexOf(']')) {
    prefix = prefix.slice(0, prefix.lastIndexOf('['));
  }
  return prefix.trim();
}

export function batchReportSource(row: Pick<BatchInput, 'original' | 'source'>): string {
  const original = diagnosticSource(row.original);
  const edited = row.source === row.original ? original : diagnosticSource(row.source);
  return [original && 'Original AbML\n' + original, edited && edited !== original && 'Edited AbML\n' + edited]
    .filter(Boolean).join('\n\n');
}

export function batchManifest(rows: readonly (BatchResult & { skipped?: boolean })[]): string {
  return '\ufeffID,Status,AbML\r\n' + rows.map(row => {
    const eligible = !row.skipped && (row.status === 'pass' || row.status === 'warning');
    return chainCsvRow([row.id, row.status, eligible ? row.normalized ?? portableSource(row.source) : '']);
  }).join('');
}
function chainCsvRow(fields: readonly unknown[]): string { return fields.map((field) => csv(field)).join(',') + '\r\n'; }
function csv(value: unknown): string {
  let text = String(value ?? '');
  if (/^[\t\r\n]/.test(text) || /^\s*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function batchSummaryFields(summary?: BatchResult['summary']): readonly (readonly [name: string, value: string | number | undefined])[] {
  return [
    ['Domain parts', summary?.domainPartCount],
    ['Resolved binding sites', summary?.bindingSites.length],
    ['Inferred binding sites', summary?.inferredBindingSiteCount],
    ['Common-light copy review', summary && summary.commonLightReviews.map(({ lightDomain, heavyDomains }) =>
      `VL ${lightDomain.id} referenced by VH ${heavyDomains.map(({ id }) => id).join(', ')}; confirm physical copies`).join(' | ')],
    ['Unresolved variable domains', summary?.unresolvedVariableDomains.length],
    ['Specificity valency', summary && Object.entries(summary.specificityValency).sort(([left], [right]) => left.localeCompare(right, 'en')).map(([label, count]) => `${label}=${count}`).join(', ')],
    ['Targets', summary && [...new Set(summary.bindingSites.flatMap(({ targets }) => targets))].sort().join(', ')],
    ['Conflicting disulfide pairs', summary?.conflictingDisulfidePairs],
    ['Modified domain parts', summary?.modifiedDomains.length],
  ] as const;
}


/** Summary Excel columns, in order; the web export inserts a Sketch image column after ID. */
export const BATCH_SUMMARY_HEADERS = ['ID', 'Status', 'Warning', 'AbML', 'Chains', 'Domains', 'Valency', 'Disulfides', 'Diagnostic Codes',
  'Specificity valency', 'Targets', 'Modifications'] as const;
export type BatchSummaryCell = string | number | undefined;
function summaryWarning(row: BatchResult): string {
  if (row.status === 'pass') return '';
  const warnings = new Set(row.status === 'error'
    ? row.diagnostics?.filter(item => item.warning).map(item => item.message)
    : row.warnings);
  const count = row.summary?.conflictingDisulfidePairs;
  if (count && !row.diagnostics?.some(item => item.code === 'conflicting-disulfides')) {
    warnings.add('Conflicting disulfide pairs (' + count + ')');
  }
  return [...warnings].join('\n');
}

/** One row per result: status code, portable AbML and diagnostic codes aligned with messages (uncoded messages leave a blank line). */
export function batchSummaryTable(rows: readonly BatchResult[]): BatchSummaryCell[][] {
  return rows.map((row) => {
    const summary = row.summary;
    const codes = row.messages.map((_, i) => row.diagnostics?.[i]?.code ?? '').join('\n');
    const fields = new Map(batchSummaryFields(summary));
    return [row.id, row.status, summaryWarning(row), row.normalized ?? undefined, summary?.chainCount, summary?.domainCount, summary?.valency ?? undefined,
      summary?.disulfideCount, codes, fields.get('Specificity valency'), fields.get('Targets'), row.modifications ?? ''];
  });
}

export function batchArchiveFilename({ id, index }: Pick<BatchInput, 'id' | 'index'>, format: 'fasta'): string {
  const safeId = id.replace(/[^\p{L}\p{N}_.-]+/gu, '-').slice(0, 80);
  return `${index + 1}-${safeId}.${format}`;
}

