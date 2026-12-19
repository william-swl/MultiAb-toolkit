import { sequenceImportText } from './sequence-import-language';
import { ABML_PRESETS, aseqSha256, bindDomainAnnotationsSync, fcPresetCategory, findFcUnits, hasAbmlPreset,
  inspectDomainAnnotations, matchesFcPresetSubstitutions, readDomainAnnotations, readDomainMetadata, readDomainSequences, readStructureAnnotations } from '@multiab/core';
import type { AbmlMolecule, DomainAnnotation, DomainAnnotationRequest, DomainNumberingIssue, DomainMetadataMap, DomainSequence, StructureAnnotations } from '@multiab/core';

export type RequestCode = 'unreachable' | 'bdTrimMismatch' | 'requestEndpoint' | 'requestSize' | 'requestHeader' | 'requestMax' | 'requestHeaderStart' | 'requestEmpty' | 'requestCount' | 'requestName' | 'requestDuplicate' | 'requestMissing' | 'requestResidues' | 'requestCopies' | 'requestHttp' | 'requestList' | 'requestMolecule' | 'requestMetadata' | 'requestSingle' | 'requestDomain' | 'requestHash' | 'requestContext';
export class SequenceRequestError extends Error {
  constructor(readonly code: RequestCode, readonly params: Record<string, string | number> = {}) {
    super(sequenceImportText('en')(code, params));
  }
}

export const MAX_SEQUENCE_CHAINS = 128;
export const FASTA_FILE_PATTERN = /\.(fa|faa|fasta|fas)$/i;
export const FASTA_FILE_TYPES = '.fa,.faa,.fasta,.fas';
const MAX_INPUT = 500_000;
export const MAX_RESIDUES = 2_500;
const LINE_BREAK = /[\r\n\v\f\u001c-\u001e\u0085\p{Zl}\p{Zp}]/u;
export const DEFAULT_ANNOTATION_URL = 'http://localhost:8274/v1/annotate';
const ANNOTATION_ENDPOINT_KEY = 'multiab.annotation-endpoint.v1';

export interface SequenceChain { name: string; sequence: string }
export type SequenceNumberingIssue = DomainNumberingIssue | { readonly kind: 'unreadable-list' };
export interface RecognitionWarning {
  readonly code: string;
  readonly message: string;
  readonly domain_ids?: readonly number[];
}

export interface SequenceMolecule {
  id: string; abml: string; pending: string[]; specificity_note: string;
  sequences?: readonly DomainSequence[];
  warnings?: readonly RecognitionWarning[];
  annotations?: StructureAnnotations;
  domainAnnotations?: readonly DomainAnnotation[];
  domainMetadata?: DomainMetadataMap;
  domainNumberingIssues?: readonly SequenceNumberingIssue[];
}

function isLoopback(url: URL | Location): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

function annotationUrl(endpoint: string): URL {
  const url = URL.parse(endpoint);
  const local = url && isLoopback(url);
  if (!url || (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) || url.username || url.password) {
    throw new SequenceRequestError('requestEndpoint');
  }
  return url;
}

export function loadAnnotationEndpoint(): string {
  const fallback = typeof location !== 'undefined' && isLoopback(location) && ['http:', 'https:'].includes(location.protocol)
    ? new URL('/v1/annotate', location.origin).href : DEFAULT_ANNOTATION_URL;
  try {
    const saved = localStorage.getItem(ANNOTATION_ENDPOINT_KEY);
    return saved ? annotationUrl(saved).href : fallback;
  } catch { return fallback; }
}

export function rememberAnnotationEndpoint(endpoint: string): void {
  try { localStorage.setItem(ANNOTATION_ENDPOINT_KEY, annotationUrl(endpoint).href); }
  catch { console.warn('Could not save the sequence service preference.'); }
}

export async function readFasta(file: File): Promise<SequenceChain[]> {
  if (file.size > MAX_INPUT * 4 + 3) throw new SequenceRequestError('requestSize');
  return parseFasta(await file.text());
}

export function parseFasta(text: string): SequenceChain[] {
  if ([...text].length > MAX_INPUT) throw new SequenceRequestError('requestSize');
  const chains: SequenceChain[] = [];
  let chain: SequenceChain | undefined;
  for (const raw of text.split(LINE_BREAK)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('>')) {
      const name = line.slice(1).trim();
      if (!name) throw new SequenceRequestError('requestHeader');
      chain = { name, sequence: '' };
      chains.push(chain);
      if (chains.length > MAX_SEQUENCE_CHAINS) throw new SequenceRequestError('requestMax', { max: MAX_SEQUENCE_CHAINS });
    } else {
      if (!chain) throw new SequenceRequestError('requestHeaderStart');
      chain.sequence += line;
    }
  }
  if (!chains.length) throw new SequenceRequestError('requestEmpty');
  return normalizedChains(chains);
}

function normalizedChains(chains: readonly SequenceChain[]): SequenceChain[] {
  if (!chains.length || chains.length > MAX_SEQUENCE_CHAINS) throw new SequenceRequestError('requestCount', { max: MAX_SEQUENCE_CHAINS });
  const names = new Set<string>();
  return chains.map(({ name, sequence }, index) => {
    const label = name.trim();
    if (!label || [...label].length > 200 || LINE_BREAK.test(label)) {
      throw new SequenceRequestError('requestName', { number: index + 1 });
    }
    if (names.has(label)) throw new SequenceRequestError('requestDuplicate', { label });
    names.add(label);
    const residues = sequence.replace(/\s/g, '').replace(/\*$/, '');
    if (!residues) throw new SequenceRequestError('requestMissing', { label });
    if (residues.length > MAX_RESIDUES || !/^[ACDEFGHIKLMNPQRSTVWYBXZJUO]+$/i.test(residues)) {
      throw new SequenceRequestError('requestResidues', { label, limit: MAX_RESIDUES.toLocaleString('en-US') });
    }
    return { name: label, sequence: residues.toUpperCase() };
  });
}

const heterodimerPresets = ABML_PRESETS.filter(({ id }) =>
  id === 'RF' || fcPresetCategory(id) === 'kih' || id === 'KIH-S354C' || id === 'KIH-Y349C');

export function inspectSymmetricFcCandidate(molecule: AbmlMolecule, annotations?: readonly DomainAnnotation[]):
  'symmetric' | 'heterodimer' | 'none' {
  const units = findFcUnits(molecule);
  const unit = units[0];
  if (units.length !== 1 || unit?.chains.length !== 1) return 'none';
  const ch3Domains = molecule.chains[unit.chains[0]]!.domains.filter(domain => domain.type === 'CH3' && domain.split === undefined);
  const ch3 = ch3Domains[0];
  if (ch3Domains.length !== 1 || !ch3) return 'none';

  const notes = ch3.commentGroups.flat().filter(({ key }) => key === 'NOTE').map(({ value }) => value.trim());
  if (notes.some(note => /\b(?:S354C|Y349C)\b/.test(note))) return 'heterodimer';

  const eu = ch3.id === undefined ? undefined : bindDomainAnnotationsSync(molecule, annotations).get(ch3.id)?.eu;
  if (molecule.chains.some(c => c.domains.some(d => ['IgG2','IgG3'].includes(d.metadata?.subclass ?? '')))
    || annotations?.some(a => a.eu && ['P01859','P01860'].includes(a.eu.reference))) return 'none';
  if (heterodimerPresets.some(preset => (preset.flag !== '*' && ch3.modifiers.includes(preset.flag))
    || hasAbmlPreset(ch3, preset)
    || notes.includes(preset.id)
    || (eu && (eu.presets?.includes(preset.id) || matchesFcPresetSubstitutions(preset.id, eu))))) return 'heterodimer';

  return molecule.chains.length * 2 <= MAX_SEQUENCE_CHAINS ? 'symmetric' : 'none';
}

/** Build explicit chain-copy records for a service re-annotation. */
export function duplicateSymmetricChains(chains: readonly SequenceChain[]): SequenceChain[] {
  if (chains.length * 2 > MAX_SEQUENCE_CHAINS) throw new SequenceRequestError('requestCopies', { max: MAX_SEQUENCE_CHAINS / 2 });
  const used = new Set(chains.map(({ name }) => name.trim()));
  const copies = chains.map(chain => {
    const base = Array.from(chain.name.trim()).slice(0, 187).join('');
    let n = 2;
    while (used.has(`${base} (copy ${n})`)) n++;
    const name = `${base} (copy ${n})`;
    used.add(name);
    return { ...chain, name };
  });
  return [...chains, ...copies];
}

function errorDetail(body: unknown): string {
  if (!body || typeof body !== 'object' || !('detail' in body)) return '';
  if (typeof body.detail === 'string') return body.detail;
  if (!Array.isArray(body.detail)) return '';
  return body.detail.flatMap((issue: unknown) => {
    if (!issue || typeof issue !== 'object' || !('msg' in issue) || typeof issue.msg !== 'string') return [];
    const field = 'loc' in issue && Array.isArray(issue.loc) ? issue.loc.slice(1).join('.') : '';
    return [field ? `${field}: ${issue.msg}` : issue.msg];
  }).join(' ');
}

function isMolecule(value: unknown): value is SequenceMolecule {
  return typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string' &&
    'abml' in value && typeof value.abml === 'string' && 'pending' in value && Array.isArray(value.pending) &&
    value.pending.every((item) => typeof item === 'string') && 'specificity_note' in value && typeof value.specificity_note === 'string';
}

async function postAnnotation(input: { text: string; format: 'fasta' | 'csv' } | (DomainAnnotationRequest & { format: 'domain' }),
  endpoint: string, signal?: AbortSignal): Promise<unknown> {
  const url = annotationUrl(endpoint);
  signal?.throwIfAborted();
  // Full-chain imports can spend up to 60 seconds scanning and 30 more in ANARCI.
  const timeout = AbortSignal.timeout(input.format === 'domain' ? 75_000 : 105_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const send = async () => {
    try {
      return await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', redirect: 'error',
        signal: requestSignal, body: JSON.stringify(input),
      });
    } catch (error) {
      requestSignal.throwIfAborted();
      if (error instanceof TypeError) throw new SequenceRequestError('unreachable');
      throw error;
    }
  };
  let response = await send();
  for (let attempt = 0; input.format === 'domain' && response.status === 503 && attempt < 2; attempt++) {
    const header = response.headers.get('Retry-After');
    const seconds = header !== null && /^\d+$/.test(header) ? Number(header) : NaN;
    const date = header === null ? NaN : Date.parse(header);
    const delay = Number.isFinite(seconds) ? seconds * 1000 : Number.isFinite(date) ? date - Date.now() : 1000 * 2 ** attempt;
    await response.body?.cancel();
    await abortableDelay(Math.max(0, Math.min(10_000, delay)), requestSignal);
    response = await send();
  }
  if (!response.ok) {
    const detail = errorDetail(await response.json().catch(() => null));
    throw new SequenceRequestError('requestHttp', { status: response.status, detail: detail ? ': ' + detail : '' });
  }
  return response.json();
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    signal.addEventListener('abort', abort, { once: true });
  });
}

const domainQueue: (() => void)[] = [];
let activeDomainRequests = 0;

async function withDomainSlot<T>(signal: AbortSignal, job: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const start = () => {
      signal.removeEventListener('abort', abort);
      activeDomainRequests++;
      resolve();
    };
    const abort = () => {
      domainQueue.splice(domainQueue.indexOf(start), 1);
      reject(signal.reason);
    };
    if (activeDomainRequests < 2) start();
    else {
      domainQueue.push(start);
      signal.addEventListener('abort', abort, { once: true });
    }
  });
  try { return await job(); }
  finally {
    activeDomainRequests--;
    domainQueue.shift()?.();
  }
}

function isRecognitionWarning(value: unknown): value is RecognitionWarning {
  return !!value && typeof value === 'object' && 'code' in value && typeof value.code === 'string' && !!value.code
    && 'message' in value && typeof value.message === 'string' && !!value.message
    && (!('domain_ids' in value) || value.domain_ids == null || (Array.isArray(value.domain_ids)
      && value.domain_ids.every(id => Number.isSafeInteger(id) && id > 0)));
}

function recognitionWarnings(value: unknown, pending: readonly string[]): RecognitionWarning[] {
  const leaders = pending.filter(message => /: signal-peptide-like leader at residues /i.test(message));
  const missingLeaders = (warnings: RecognitionWarning[]) => leaders
    .filter(message => !warnings.some(warning => warning.message === message))
    .map(message => ({ code: 'signal_peptide', message }));
  if (value == null) {
    // Older services shared one text list for reviews and routine notes.
    const reviews = pending.filter(message => /\b(?:overlapping possible|unassigned residues|requires? review|check pairing|review pairing|reference ambiguous|tentative split)\b/i.test(message))
      .filter(message => !message.includes('interchangeable') && (!message.includes('unassigned residues')
        || !pending.includes(message.replace('unassigned residues', 'signal-peptide-like leader at residues')
          .replace(/\.$/, '; original input retained.'))))
      .map(message => ({ code: 'legacy_review', message }));
    return [...reviews, ...missingLeaders(reviews)];
  }
  const warnings = Array.isArray(value) ? value.filter(isRecognitionWarning) : [];
  if (!Array.isArray(value) || warnings.length !== value.length) {
    warnings.push({ code: 'unreadable_warnings', message: 'The sequence service returned unreadable warnings.' });
  }
  return [...warnings, ...missingLeaders(warnings)];
}

async function requestAnnotation(text: string, format: 'fasta' | 'csv', endpoint: string, signal?: AbortSignal): Promise<SequenceMolecule[]> {
  const body = await postAnnotation({ text, format }, endpoint, signal);
  if (!body || typeof body !== 'object' || !('molecules' in body) || !Array.isArray(body.molecules)) {
    throw new SequenceRequestError('requestList');
  }
  return body.molecules.map((molecule: unknown) => {
    if (!isMolecule(molecule)) throw new SequenceRequestError('requestMolecule');
    const rawSequences = 'domain_sequences' in molecule ? molecule.domain_sequences : undefined;
    const sequences = readDomainSequences(rawSequences);
    const sequenceIssue = rawSequences != null && !sequences;
    const annotations = readStructureAnnotations('structure_annotations' in molecule ? molecule.structure_annotations : undefined);
    const rawMetadata = 'domain_metadata' in molecule ? molecule.domain_metadata : undefined;
    const domainMetadata = readDomainMetadata(rawMetadata);
    if (rawMetadata !== undefined && !domainMetadata) throw new SequenceRequestError('requestMetadata');
    const rawNumbering = 'domain_annotations' in molecule ? molecule.domain_annotations : undefined;
    const numbering = inspectDomainAnnotations(rawNumbering);
    const numberingIssues: readonly SequenceNumberingIssue[] | undefined = rawNumbering != null && !numbering
      ? [{ kind: 'unreadable-list' }] : numbering?.issues;
    const { id, abml, pending, specificity_note } = molecule;
    const structureIssue = !annotations && 'structure_annotations' in molecule && molecule.structure_annotations != null;
    const warnings = recognitionWarnings('warnings' in molecule ? molecule.warnings : undefined, pending);
    const extraNotes: string[] = [];
    if (structureIssue) {
      const structureMessage = 'The sequence service returned unreadable structure annotations.';
      warnings.push({ code: 'unreadable_structure', message: structureMessage });
      extraNotes.push(structureMessage);
    }
    if (sequenceIssue) {
      const sequenceMessage = 'The sequence service returned unreadable domain sequences.';
      warnings.push({ code: 'unreadable_sequences', message: sequenceMessage });
      extraNotes.push(sequenceMessage);
    }
    return { id, abml, pending: extraNotes.length ? [...pending, ...extraNotes] : pending, specificity_note,
      ...(sequences?.length ? { sequences } : {}),
      ...(warnings.length ? { warnings } : {}),
      ...(annotations?.arms.length || annotations?.disulfides?.length ? { annotations } : {}),
      ...(numbering?.records.length ? { domainAnnotations: numbering.records } : {}),
      ...(domainMetadata && Object.keys(domainMetadata).length ? { domainMetadata } : {}),
      ...(numberingIssues?.length ? { domainNumberingIssues: numberingIssues } : {}) };
  });
}

export async function annotateSequences(chains: readonly SequenceChain[], endpoint: string, signal: AbortSignal): Promise<SequenceMolecule> {
  const fasta = normalizedChains(chains).map(({ name, sequence }) => `>${name}\n${sequence}`).join('\n');
  const [first, ...rest] = await requestAnnotation(fasta, 'fasta', endpoint, signal);
  if (!first || rest.length) throw new SequenceRequestError('requestSingle');
  return first;
}

export async function annotateSequenceCsv(text: string, endpoint: string, signal?: AbortSignal): Promise<SequenceMolecule[]> {
  return requestAnnotation(text, 'csv', endpoint, signal);
}

export async function annotateDomain(input: DomainAnnotationRequest, endpoint: string, signal: AbortSignal): Promise<DomainAnnotation> {
  const body = await withDomainSlot(signal, () => postAnnotation({ ...input, format: 'domain' }, endpoint, signal));
  const result = body && typeof body === 'object' && 'domain_annotation' in body
    ? readDomainAnnotations([body.domain_annotation])?.[0] : undefined;
  if (!result || result.domain_id !== input.domain_id || result.domain_type !== input.domain_type) {
    throw new SequenceRequestError('requestDomain');
  }
  const digest = await aseqSha256(input.aseq);
  if ((result.eu && result.eu.aseq_sha256 !== digest) || result.variable_numbering?.some(map => map.aseq_sha256 !== digest)) {
    throw new SequenceRequestError('requestHash');
  }
  for (const dependency of result.eu?.dependencies ?? []) {
    const domain = dependency.domain_id === input.domain_id ? input : input.context?.domains.find(item => item.domain_id === dependency.domain_id);
    if (!domain || dependency.aseq_sha256 !== await aseqSha256(domain.aseq)) {
      throw new SequenceRequestError('requestContext');
    }
  }
  signal.throwIfAborted();
  return result;
}

/** Distinct non-standard or ambiguous residue letters (B, J, O, U, X, Z) in a sequence. */
export function ambiguousResidues(sequence: string | null): string {
  return sequence ? [...new Set(sequence.toUpperCase().match(/[BXZJUO]/g))].sort().join('') : '';
}
