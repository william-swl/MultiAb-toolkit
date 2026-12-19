import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { ABML_PRESETS, hasAbmlPreset } from './abml-presets.js';
import { isCompleteAbmlSplit } from './abml-validation.js';
import { constantReferenceCoordinateSystem } from './constant-numbering.js';
import { chargeRole, fcRuleContains, fcRules } from './fc-preset-rules.js';
import { getJunctionEdit, junctionSpan } from './junction-annotations.js';
import { isNonIggConstant } from './sequence-metadata.js';
import { sha256Ascii } from './sha256-ascii.js';
import type { GermlineEvidence, VariableNumberingScheme } from './variable-numbering.js';

export interface DomainFingerprint {
  readonly domain_id: number;
  readonly aseq_sha256: string;
}

interface AseqEvidence {
  readonly aseq_sha256: string;
  readonly unnumbered: number;
}

interface EuResidue {
  readonly domain_position: number;
  readonly chain_position?: number;
  readonly eu: number;
  readonly insertion?: 'A';
  readonly observed: string;
  readonly reference: string;
}

export interface BackendEuNumbering extends AseqEvidence {
  readonly scheme: 'EU';
  /** Lambda uses the integer positions of its published Kabat chart, not Eu. */
  readonly coordinate_system?: 'Kabat';
  readonly source?: string;
  readonly source_version?: string;
  readonly reference: string;
  readonly reference_version?: string;
  readonly reference_sha256: string;
  readonly residues: readonly EuResidue[];
  readonly substitutions: readonly (EuResidue & { readonly name: string })[];
  readonly ambiguities?: readonly { readonly domain_position: number; readonly candidates: readonly number[]; readonly possible_insertion: boolean; readonly display_deletion?: number | null; readonly replacement?: string | null }[] | null;
  readonly deletions: readonly { readonly eu: number; readonly insertion?: 'A'; readonly reference: string; readonly name: string; readonly canonical_gap?: true }[];
  readonly presets?: readonly string[];
  readonly alternate_reference?: string | null;
  readonly dependencies?: readonly DomainFingerprint[];
}

export interface BackendVariableNumbering extends AseqEvidence {
  readonly scheme: VariableNumberingScheme;
  readonly source: string;
  readonly source_version: string;
  readonly residues: readonly { readonly domain_position: number; readonly position: number; readonly insertion: string; readonly observed: string }[];
}

export type HeavyVariableType = 'VH' | 'VHH';

export interface ClassificationReview {
  readonly current: HeavyVariableType;
  readonly alternate: HeavyVariableType;
  readonly rule: 'contextual' | 'topology' | 'constant_junction' | 'alpaca';
}

export interface ClassificationReviewGroup extends ClassificationReview {
  readonly domainIds: readonly number[];
}

export interface DomainAnnotation {
  readonly domain_id: number;
  readonly domain_type: string;
  readonly eu?: BackendEuNumbering;
  readonly variable_numbering?: readonly BackendVariableNumbering[];
  readonly germline?: GermlineEvidence;
  readonly unavailable?: readonly string[];
  readonly classification_review?: ClassificationReview;
  /** At least one context domain was deleted in this project's history. */
  readonly missing_dependency?: true;
}

export interface DomainAnnotationInput {
  readonly domain_id: number;
  readonly domain_type: string;
  readonly aseq: string;
}

export interface DomainAnnotationRequest extends DomainAnnotationInput {
  readonly context?: { readonly domains: readonly DomainAnnotationInput[] };
  readonly is_chain_terminal?: boolean;
}

export interface DomainAnnotationBinding {
  readonly status: 'valid' | 'stale' | 'unavailable';
  readonly eu?: BackendEuNumbering;
  readonly variable_numbering: readonly BackendVariableNumbering[];
  readonly germline?: GermlineEvidence;
  readonly stale: readonly string[];
  readonly unavailable: readonly string[];
  readonly evidence: DomainAnnotation;
}

type RecordValue = Record<string, unknown>;
const record = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null && !Array.isArray(value);
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
const count = (value: unknown): boolean => value === 0 || positive(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const sha = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const aa = (value: unknown): boolean => typeof value === 'string' && /^[ACDEFGHIKLMNPQRSTVWYBXZJUO]$/.test(value);
const strings = (value: unknown): boolean => Array.isArray(value) && value.every(text);
const euCoordinate = (value: RecordValue): boolean => positive(value.eu)
  && (value.insertion === undefined || (value.eu === 107 && value.insertion === 'A'));
const euSite = (value: unknown): boolean => record(value) && positive(value.domain_position)
  && (value.chain_position === undefined || positive(value.chain_position)) && euCoordinate(value) && aa(value.reference) && aa(value.observed);
const euDeletion = (value: unknown): boolean => record(value) && euCoordinate(value) && aa(value.reference) && text(value.name)
  && (value.canonical_gap === undefined || value.canonical_gap === true);
const fingerprint = (value: unknown): boolean => record(value) && positive(value.domain_id) && sha(value.aseq_sha256);
const unique = <T>(values: readonly T[]): boolean => new Set(values).size === values.length;

function isEu(value: unknown): value is BackendEuNumbering {
  return record(value) && value.scheme === 'EU' && sha(value.aseq_sha256) && count(value.unnumbered)
    && text(value.reference) && sha(value.reference_sha256)
    && (value.coordinate_system === undefined || (value.coordinate_system === 'Kabat' && constantReferenceCoordinateSystem(value.reference) === 'Kabat'))
    && [value.source, value.source_version, value.reference_version].every(field => field === undefined || text(field))
    && (value.alternate_reference == null || text(value.alternate_reference))
    && (value.presets === undefined || strings(value.presets))
    && Array.isArray(value.residues) && value.residues.every(euSite)
    && Array.isArray(value.substitutions) && value.substitutions.every(site => record(site) && euSite(site) && text(site.name))
    && (value.ambiguities == null || (Array.isArray(value.ambiguities) && value.ambiguities.every(item =>
      record(item) && positive(item.domain_position) && typeof item.possible_insertion === 'boolean'
      && Array.isArray(item.candidates) && item.candidates.every(positive) && unique(item.candidates)
      && (item.replacement == null || (typeof item.replacement === 'string' && /^[A-Z]→[A-Z]$/.test(item.replacement) && item.display_deletion == null))
      && (item.display_deletion == null || item.display_deletion === item.candidates.at(-1))
      && item.candidates.length >= (item.possible_insertion ? 1 : 2))))
    && Array.isArray(value.deletions) && value.deletions.every(euDeletion)
    && (value.coordinate_system === 'Kabat' || [...value.residues, ...value.substitutions, ...value.deletions].every(site => site.insertion === undefined))
    && (value.dependencies === undefined || (Array.isArray(value.dependencies) && value.dependencies.every(fingerprint)));
}

function isVariable(value: unknown): value is BackendVariableNumbering {
  return record(value) && (value.scheme === 'Kabat' || value.scheme === 'IMGT') && sha(value.aseq_sha256)
    && count(value.unnumbered) && text(value.source) && text(value.source_version)
    && Array.isArray(value.residues) && value.residues.every(site => record(site) && positive(site.domain_position)
      && positive(site.position) && typeof site.insertion === 'string' && /^[A-Z]*$/.test(site.insertion) && aa(site.observed));
}

function isClassificationReview(value: unknown, type: unknown): value is ClassificationReview {
  return record(value) && (type === 'VH' || type === 'VHH') && value.current === type
    && value.alternate === (type === 'VH' ? 'VHH' : 'VH')
    && (type === 'VH' ? value.rule === 'constant_junction' || value.rule === 'alpaca' || value.rule === 'topology' : value.rule === 'contextual' || value.rule === 'alpaca' || value.rule === 'topology');
}

function isGermline(value: unknown): value is GermlineEvidence {
  return record(value) && sha(value.aseq_sha256) && value.source === 'ANARCI' && text(value.source_version)
    && text(value.hmm_species) && text(value.v_species) && (value.j_species === undefined || text(value.j_species))
    && (['v', 'j'] as const).every(segment => {
      if (segment === 'j' && value.j_species === undefined) return value.j_gene === undefined && value.j_allele === undefined && value.j_identity === undefined;
      const gene = value[`${segment}_gene`], allele = value[`${segment}_allele`], identity = value[`${segment}_identity`];
      return text(gene) && text(allele) && typeof allele === 'string' && allele.split('*')[0] === gene
        && typeof identity === 'number' && identity > 0 && identity <= 1;
    });
}

function isAnnotation(value: unknown): value is DomainAnnotation {
  return record(value) && positive(value.domain_id) && numberableDomain(value.domain_type)
    && (value.eu === undefined || (isEu(value.eu) && (value.eu.coordinate_system !== 'Kabat' || value.domain_type === 'CL')))
    && (value.unavailable === undefined || strings(value.unavailable))
    && (value.classification_review === undefined || isClassificationReview(value.classification_review, value.domain_type))
    && (value.missing_dependency === undefined || value.missing_dependency === true)
    && (value.germline === undefined || ((value.domain_type === 'VH' || value.domain_type === 'VL' || value.domain_type === 'VHH') && isGermline(value.germline)))
    && (value.variable_numbering === undefined || (Array.isArray(value.variable_numbering)
      && value.variable_numbering.every(isVariable) && unique(value.variable_numbering.map(map => map.scheme))));
}

export type DomainNumberingIssue =
  | { readonly kind: 'damaged-domain' | 'conflicting-domain'; readonly id: number }
  | { readonly kind: 'damaged-entry'; readonly position: number };

export function inspectDomainAnnotations(value: unknown): {
  records: readonly DomainAnnotation[]; issues: readonly DomainNumberingIssue[];
} | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries: readonly unknown[] = value;
  const idOf = (entry: unknown) => record(entry) && positive(entry.domain_id) ? entry.domain_id : undefined;
  const counts = new Map<number, number>();
  for (const entry of entries) {
    const id = idOf(entry);
    if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const issues: DomainNumberingIssue[] = [];
  const isolated = new Set<number>();
  const records: DomainAnnotation[] = [];
  for (const [index, entry] of entries.entries()) {
    const id = idOf(entry);
    if (id === undefined) issues.push({ kind: 'damaged-entry', position: index + 1 });
    else if ((counts.get(id) ?? 0) > 1) {
      if (!isolated.has(id)) issues.push({ kind: 'conflicting-domain', id });
      isolated.add(id);
    } else if (!isAnnotation(entry)) {
      issues.push({ kind: 'damaged-domain', id });
      isolated.add(id);
    } else records.push(entry);
  }
  return { issues, records: records.map(entry => entry.eu?.dependencies?.some(({ domain_id }) => isolated.has(domain_id))
    ? { ...entry, missing_dependency: true } : entry) };
}

/** Validate known evidence fields, retaining the independent records in a partially readable list. */
export function readDomainAnnotations(value: unknown): readonly DomainAnnotation[] | undefined {
  return inspectDomainAnnotations(value)?.records;
}

export function numberableDomain(type: unknown): boolean {
  return typeof type === 'string' && ['VH', 'VL', 'VHH', 'CH1', 'H', 'CH2', 'CH3', 'CL'].includes(type);
}

export function normalizeAseq(value: string): string | undefined {
  // Explicit ASCII whitespace makes the Python/TypeScript contract independent of Unicode tables.
  const compact = value.replace(/[\t\n\v\f\r ]/g, '');
  return /^[ACDEFGHIKLMNPQRSTVWYBXZJUOacdefghiklmnpqrstvwybxzjuo]+$/.test(compact) ? compact.toUpperCase() : undefined;
}

export async function aseqSha256(sequence: string): Promise<string> {
  const aseq = normalizeAseq(sequence);
  if (!aseq) throw new Error('A fingerprint requires a valid ASEQ.');
  const platform = globalThis as typeof globalThis & { crypto?: { subtle: { digest(algorithm: 'SHA-256', input: Uint8Array): Promise<ArrayBuffer> } } };
  if (!platform.crypto?.subtle) throw new Error('Numbering checks need Web Crypto (HTTPS or localhost).');
  const bytes = new Uint8Array(await platform.crypto.subtle.digest('SHA-256', Uint8Array.from(aseq, letter => letter.charCodeAt(0))));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

type DomainSite = { chain: number; index: number; domain: AbmlDomain };
type AseqDomain = DomainAnnotationInput & { sites: readonly DomainSite[] };

export function aseqDomains(molecule: AbmlMolecule): ReadonlyMap<number, AseqDomain> {
  const records = new Map<number, string | undefined>();
  const sites = new Map<number, DomainSite[]>();
  for (const { id, kind, value } of molecule.sequences) if (kind === 'ASEQ') {
    records.set(id, records.has(id) ? undefined : normalizeAseq(value));
  }
  for (const [chain, row] of molecule.chains.entries()) for (const [index, domain] of row.domains.entries()) {
    if (domain.id === undefined || !records.has(domain.id)) continue;
    const parts = sites.get(domain.id) ?? [];
    parts.push({ chain, index, domain });
    sites.set(domain.id, parts);
  }
  const domains = new Map<number, AseqDomain>();
  for (const [id, parts] of sites) {
    const aseq = records.get(id);
    const first = parts[0]!;
    if (!aseq) continue;
    if (parts.length === 1 ? first.domain.split !== undefined : !validParts(parts, aseq.length)) continue;
    domains.set(id, { domain_id: id, domain_type: first.domain.type, aseq, sites: parts });
  }
  return domains;
}

/** Copies with matching sequences and review evidence can be resolved together. */
export function classificationReviewGroups(molecule: AbmlMolecule, records: readonly DomainAnnotation[] = []): ClassificationReviewGroup[] {
  const pending = records.filter(record => record.classification_review);
  if (!pending.length) return [];
  const domains = aseqDomains(molecule);
  const groups = new Map<string, ClassificationReview & { domainIds: number[] }>();
  for (const { domain_id, classification_review: review, variable_numbering: numbering } of pending) {
    const domain = domains.get(domain_id);
    if (!review || !domain || domain.sites.length !== 1 || domain.domain_type !== review.current) continue;
    if (numbering?.length && !numbering.some(map => map.aseq_sha256 === sha256Ascii(domain.aseq))) continue;
    const key = `${review.current}:${review.rule}:${domain.aseq}`;
    const group = groups.get(key);
    if (group) group.domainIds.push(domain_id);
    else groups.set(key, { ...review, domainIds: [domain_id] });
  }
  return [...groups.values()];
}

function validParts(parts: readonly DomainSite[], sequenceLength: number): boolean {
  const first = parts[0]!;
  if (!isCompleteAbmlSplit(parts.map(({ domain }) => domain))) return false;
  let length = 0;
  for (const { chain, domain } of parts) {
    const [annotation, ...extras] = domain.commentGroups.flat().filter(({ key }) => key === 'LENGTH');
    const value = annotation?.value.trim();
    if (chain !== first.chain || extras.length || !value || !/^\d+$/.test(value) || !positive(Number(value))) return false;
    length += Number(value);
  }
  return length === sequenceLength;
}

export function domainAnnotationRequest(molecule: AbmlMolecule, chainIndex: number, domainIndex: number): DomainAnnotationRequest | undefined {
  const chain = molecule.chains[chainIndex];
  const id = chain?.domains[domainIndex]?.id;
  if (id === undefined || !chain) return undefined;
  const entries = aseqDomains(molecule);
  const target = entries.get(id);
  if (!target || !numberableDomain(target.domain_type)) return undefined;
  const input = ({ domain_id, domain_type, aseq }: AseqDomain): DomainAnnotationInput => ({ domain_id, domain_type, aseq });
  if (target.sites.length > 1 || ['VH', 'VL', 'VHH'].includes(target.domain_type)) return input(target);
  // Keep the contiguous span of supplied, unsplit domains; do not guess at missing sequence.
  const get = (index: number): AseqDomain | undefined => {
    const id = chain.domains[index]?.id;
    const entry = id === undefined ? undefined : entries.get(id);
    return entry?.sites.length === 1 ? entry : undefined;
  };
  let first = domainIndex;
  let last = domainIndex;
  while (get(first - 1)) first--;
  while (get(last + 1)) last++;
  const domains = Array.from({ length: last - first + 1 }, (_, offset) => input(get(first + offset)!));
  return { ...input(target), ...(domains.length > 1 ? { context: { domains } } : {}),
    ...(target.domain_type === 'CH3' ? { is_chain_terminal: domainIndex === chain.domains.length - 1 } : {}) };
}

function annotationDomainIds(records: readonly DomainAnnotation[]): ReadonlySet<number> {
  return new Set(records.flatMap(item => [item.domain_id, ...item.eu?.dependencies?.map(dependency => dependency.domain_id) ?? []]));
}

export async function bindDomainAnnotations(molecule: AbmlMolecule, records: readonly DomainAnnotation[] = []): Promise<ReadonlyMap<number, DomainAnnotationBinding>> {
  if (!records.length) return new Map();
  const domains = aseqDomains(molecule);
  const digests = new Map<number, string>();
  await Promise.all([...annotationDomainIds(records)].map(async id => {
    const domain = domains.get(id);
    if (domain) digests.set(id, await aseqSha256(domain.aseq));
  }));
  return bindEvidence(domains, digests, records);
}

function synchronousDigests(domains: ReadonlyMap<number, AseqDomain>, records: readonly DomainAnnotation[],
  sequenceDigests = new Map<string, string>()): ReadonlyMap<number, string> {
  const digests = new Map<number, string>();
  for (const id of annotationDomainIds(records)) {
    const sequence = domains.get(id)?.aseq;
    if (!sequence) continue;
    const digest = sequenceDigests.get(sequence) ?? sha256Ascii(sequence);
    sequenceDigests.set(sequence, digest);
    digests.set(id, digest);
  }
  return digests;
}

export function bindDomainAnnotationsSync(molecule: AbmlMolecule, records: readonly DomainAnnotation[] = []): ReadonlyMap<number, DomainAnnotationBinding> {
  if (!records.length) return new Map();
  const domains = aseqDomains(molecule);
  return bindEvidence(domains, synchronousDigests(domains, records), records);
}

function bindEvidence(domains: ReadonlyMap<number, AseqDomain>, digests: ReadonlyMap<number, string>,
  records: readonly DomainAnnotation[]): ReadonlyMap<number, DomainAnnotationBinding> {
  const result = new Map<number, DomainAnnotationBinding>();
  for (const evidence of records) {
    const { domain_id, domain_type } = evidence;
    const current = domains.get(domain_id);
    const digest = current?.domain_type === domain_type ? digests.get(domain_id) : undefined;
    const stale: string[] = [];
    const maps: BackendVariableNumbering[] = [];
    const matches = (map: AseqEvidence & { readonly residues: readonly { readonly domain_position: number; readonly observed: string }[] }): boolean =>
      map.aseq_sha256 === digest && !!current && map.unnumbered === current.aseq.length - map.residues.length
      && unique(map.residues.map(site => site.domain_position)) && map.residues.every(site => current.aseq[site.domain_position - 1] === site.observed);
    for (const map of evidence.variable_numbering ?? []) {
      if (matches(map) && unique(map.residues.map(site => `${site.position}${site.insertion}`))) maps.push(map);
      else stale.push(map.scheme);
    }
    const source = evidence.eu;
    const eu = source && current && !isNonIggConstant(current.sites[0]!.domain)
      && !evidence.missing_dependency && matches(source) && unique(source.residues.map(site => `${site.eu}${site.insertion ?? ''}`))
      && (!source.ambiguities || unique(source.ambiguities.map(item => item.domain_position))
        && source.ambiguities.every(item => item.domain_position <= current.aseq.length
          && !source.residues.some(r => r.domain_position === item.domain_position)))
      && source.substitutions.every(site => source.residues.some(residue => residue.domain_position === site.domain_position
        && residue.eu === site.eu && residue.insertion === site.insertion && residue.reference === site.reference && residue.observed === site.observed))
      && source.dependencies?.every(dependency => digests.get(dependency.domain_id) === dependency.aseq_sha256
        && domains.get(dependency.domain_id)?.sites[0]?.chain === current?.sites[0]?.chain) !== false ? source : undefined;
    if (source && !eu) stale.push('EU');
    const germline = current?.sites.length === 1 && evidence.germline?.aseq_sha256 === digest ? evidence.germline : undefined;
    if (evidence.germline && !germline) stale.push('Germline');
    result.set(domain_id, { status: stale.length ? 'stale' : eu || maps.length || germline ? 'valid' : 'unavailable',
      ...(eu ? { eu } : {}), ...(germline ? { germline } : {}), stale, variable_numbering: maps, unavailable: evidence.unavailable ?? [], evidence });
  }
  return result;
}

function sameDomainSites(before: AseqDomain, after: AseqDomain): boolean {
  return before.domain_type === after.domain_type && before.sites.length === after.sites.length
    && before.sites.every(({ chain, index, domain }, i) => {
      const next = after.sites[i];
      return next?.chain === chain && next.index === index && next.domain.split === domain.split;
    });
}

function managedPreset(domain: AbmlDomain, id: string): boolean {
  const preset = ABML_PRESETS.find(preset => preset.id === id);
  return !!preset && hasAbmlPreset(domain, preset);
}

function carryCh3Tail(previous: string, sequence: string, residues: BackendEuNumbering['residues'],
  deletions: BackendEuNumbering['deletions']): Pick<BackendEuNumbering, 'residues' | 'deletions'> | undefined {
  const cutting = sequence.length < previous.length;
  const shorter = cutting ? sequence : previous;
  const longer = cutting ? previous : sequence;
  const tail = longer.slice(shorter.length);
  if (!longer.startsWith(shorter) || tail !== 'K' && tail !== 'GK') return undefined;
  const changes = Array.from(tail, (reference, i) => {
    const eu = 448 - tail.length + i;
    return { eu, reference, name: `${reference}${eu}del`, domain_position: shorter.length + i + 1 };
  });
  const anchor = residues.find(site => site.domain_position === shorter.length);
  if (anchor?.eu !== changes[0]!.eu - 1 || anchor.observed !== anchor.reference) return undefined;
  if (cutting) {
    if (!changes.every(({ eu, reference, domain_position }) => residues.some(site =>
      site.eu === eu && site.reference === reference && site.observed === reference && site.domain_position === domain_position))) return undefined;
    return { residues: residues.filter(site => site.domain_position <= shorter.length),
      deletions: [...deletions, ...changes.map(({ eu, reference, name }) => ({ eu, reference, name }))] };
  }
  if (!changes.every(({ eu, reference, name }) => deletions.some(site => site.eu === eu && site.reference === reference && site.name === name))) return undefined;
  return { residues: [...residues, ...changes.map(({ eu, reference, domain_position }) => ({ eu, reference, domain_position, observed: reference }))],
    deletions: deletions.filter(site => !changes.some(change => change.eu === site.eu)) };
}

function carryEu(source: BackendEuNumbering, before: AseqDomain, after: AseqDomain, digest: string,
  clearChainPositions: boolean): BackendEuNumbering | undefined {
  const { aseq: previous } = before;
  const { aseq: sequence, domain_type: type } = after;
  const oldDomain = before.sites[0]!.domain;
  const newDomain = after.sites[0]!.domain;
  if (source.ambiguities?.length && sequence !== previous) return undefined;
  let { residues, deletions } = source;
  let shift = 0;
  if (sequence !== previous && (type === 'CH1' || type === 'CL')) {
    const oldEdit = getJunctionEdit(oldDomain);
    const newEdit = getJunctionEdit(newDomain);
    if (!oldEdit && !newEdit || before.sites.length !== 1) return undefined;
    const oldSpan = junctionSpan(oldEdit);
    const newSpan = junctionSpan(newEdit);
    const cut = Math.max(oldSpan.removed, newSpan.removed);
    const beforePrefix = cut + oldSpan.added.length - oldSpan.removed;
    const afterPrefix = cut + newSpan.added.length - newSpan.removed;
    if (previous.slice(beforePrefix) !== sequence.slice(afterPrefix)) return undefined;
    shift = afterPrefix - beforePrefix;
    // Loss of a numbered residue needs a fresh alignment rather than an invented deletion record.
    if (residues.some(site => site.domain_position <= (oldEdit?.kind === 'insert' ? oldSpan.added.length : 0)
      || site.domain_position + shift <= 0)) return undefined;
  } else if (type === 'H' && previous.length !== sequence.length) {
    const cutting = previous.length > sequence.length;
    const edit = (cutting ? newDomain : oldDomain).metadata?.fcEdits?.find(item => item.preset === 'H-upper-del');
    if (before.sites.length !== 1 || source.coordinate_system || source.alternate_reference ||
      edit?.mode !== 'aseq' || edit.fromChars !== 'EPKSC' || (cutting ? previous : sequence) !== edit.fromChars + (cutting ? sequence : previous)) return undefined;
    const prefix = Array.from(edit.fromChars, (reference, i) => ({ eu: 216 + i, reference, name: `${reference}${216 + i}del` }));
    const anchor = residues.find(site => site.domain_position === (cutting ? prefix.length + 1 : 1));
    if (anchor?.eu !== 221 || anchor.insertion) return undefined;
    if (cutting) {
      if (!prefix.every(({ eu, reference }, i) => residues.some(site => site.domain_position === i + 1 &&
        site.eu === eu && site.reference === reference && site.observed === reference))) return undefined;
      residues = residues.filter(site => site.domain_position > prefix.length);
      shift = -prefix.length;
      deletions = [...deletions, ...prefix];
    } else {
      if (!prefix.every(({ name }) => deletions.some(site => site.name === name))) return undefined;
      residues = [...prefix.map(({ eu, reference }, i) => ({ eu, reference, observed: reference, domain_position: i + 1 })),
        ...residues.map(site => ({ ...site, domain_position: site.domain_position + prefix.length }))];
      deletions = deletions.filter(site => !prefix.some(change => change.eu === site.eu));
    }
  } else if (previous.length !== sequence.length) {
    if (before.sites.length !== 1 || type !== 'CH3' || source.coordinate_system) return undefined;
    const edit = carryCh3Tail(previous, sequence, residues, deletions);
    if (!edit) return undefined;
    ({ residues, deletions } = edit);
  } else if (sequence !== previous) {
    // Keep coordinates only for known Fc substitutions, not arbitrary equal-length ASEQ edits.
    const supported = new Set(residues.filter(site => fcRules.some(rule => rule.kind === type && rule.sites.some(ruleSite =>
      ruleSite.eu === site.eu && (ruleSite.to === previous[site.domain_position - 1] || ruleSite.to === sequence[site.domain_position - 1])))
    ).map(site => site.domain_position - 1));
    if (Array.from(previous).some((aa, i) => aa !== sequence[i] && !supported.has(i))) return undefined;
  }
  if (sequence === previous && !clearChainPositions) return source;
  residues = residues.map(site => {
    const { chain_position, ...siteWithoutChainPosition } = site;
    const domain_position = site.domain_position + shift;
    return { ...siteWithoutChainPosition, domain_position, observed: sequence[domain_position - 1]!,
      ...(!clearChainPositions && chain_position !== undefined ? { chain_position } : {}) };
  });
  const substitutions = residues.filter(site => site.observed !== site.reference).map(site => ({ ...site,
    name: `${site.reference}${site.eu}${site.insertion ?? ''}${site.observed}` }));
  const signature = new Set([...substitutions, ...deletions].map(site => site.name));
  const matched = fcRules.filter(rule => rule.kind === type
    && (managedPreset(newDomain, rule.id) || source.presets?.includes(rule.id))
    && rule.sites.every(({ from, eu, to }) => signature.has(`${from}${eu}${to || 'del'}`)));
  const presets = matched.filter(rule => {
    const { id } = rule;
    if (id !== 'QL-CH3' && matched.some(other => fcRuleContains(other, rule))) return false;
    // A complete DD–KK signature subsumes the overlapping ART-S3 role of the same sign,
    // whose background suffix need not match (an nG1m1 IgG1 pairs E356K with K409D).
    const role = chargeRole(id);
    if (role?.family === 'ARTS3') {
      return !matched.some(other => { const peer = chargeRole(other.id); return peer?.family === 'DDKK' && peer.sign === role.sign; });
    }
    if (id === 'cFAE-F405L' || id === 'cFAE-R409K') return !matched.some(other => other.id === 'cFAE-F405L-R409K');
    if (id === 'K447del') return !signature.has('G446del');
    if (id === 'L235E') return /^P01861(?:-1)?$/.test(source.reference);
    return true;
  }).map(rule => rule.id);
  return { ...source, aseq_sha256: digest, residues, unnumbered: sequence.length - residues.length, substitutions, deletions,
    ...(source.presets !== undefined || presets.length ? { presets } : {}) };
}

/** Reuse verified coordinates after a controlled editor operation on the same domains. */
export function carryForwardDomainAnnotations(prevMolecule: AbmlMolecule, nextMolecule: AbmlMolecule,
  records: readonly DomainAnnotation[]): readonly DomainAnnotation[] {
  if (!records.length) return records;
  const before = aseqDomains(prevMolecule);
  const after = aseqDomains(nextMolecule);
  const hashes = new Map<string, string>();
  const beforeDigests = synchronousDigests(before, records, hashes);
  const afterDigests = synchronousDigests(after, records, hashes);
  const verified = bindEvidence(before, beforeDigests, records);
  const lengthChangedChains = new Set<number>();
  for (const [id, prior] of before) {
    const next = after.get(id);
    if (next && prior.aseq.length !== next.aseq.length) lengthChangedChains.add(next.sites[0]!.chain);
  }
  const carriedEu = new Map<number, BackendEuNumbering>();
  const carriedVariable = new Map<number, readonly BackendVariableNumbering[]>();
  for (const [id, binding] of verified) {
    const prior = before.get(id);
    const next = after.get(id);
    const digest = afterDigests.get(id);
    if (!prior || !next || !digest || !sameDomainSites(prior, next)) continue;
    const changed = Array.from(prior.aseq).flatMap((residue, index) => residue !== next.aseq[index] ? [index] : []);
    const kabat = prior.domain_type === 'VH' ? 44 : prior.domain_type === 'VL' ? 100 : undefined;
    const site = binding.variable_numbering.find(map => map.scheme === 'Kabat')?.residues.find(residue =>
      residue.position === kabat && !residue.insertion && residue.domain_position === (changed[0] ?? -1) + 1);
    const owned = [prior, next].some(candidate => candidate.sites[0]!.domain.metadata?.frEdit);
    const controlledFr = prior.aseq.length === next.aseq.length && changed.length === 1 && !!site && owned
      && (site.observed === 'C' || next.aseq[changed[0]!] === 'C');
    if (binding.variable_numbering.length && (prior.aseq === next.aseq || controlledFr)) {
      carriedVariable.set(id, prior.aseq === next.aseq ? binding.variable_numbering : binding.variable_numbering.map(map => ({
        ...map, aseq_sha256: digest,
        residues: map.residues.map(site => ({ ...site, observed: next.aseq[site.domain_position - 1]! })),
      })));
    }
    if (binding.eu) {
      const eu = carryEu(binding.eu, prior, next, digest, lengthChangedChains.has(next.sites[0]!.chain));
      if (eu) carriedEu.set(id, eu);
    }
  }

  // Some reference selections depend on each other. Remove candidates with an unsupported
  // dependency before updating fingerprints, including when that failure is transitive.
  let removed: boolean;
  do {
    removed = false;
    for (const [id, eu] of carriedEu) {
      const chain = after.get(id)?.sites[0]?.chain;
      if (eu.dependencies?.some(dependency => {
        const dependencyId = dependency.domain_id;
        const digest = afterDigests.get(dependencyId);
        return !digest || after.get(dependencyId)?.sites[0]?.chain !== chain
          || (digest !== dependency.aseq_sha256 && !carriedEu.has(dependencyId) && !carriedVariable.has(dependencyId));
      })) {
        carriedEu.delete(id);
        removed = true;
      }
    }
  } while (removed);

  const updated = records.map(evidence => {
    const id = evidence.domain_id;
    const eu = carriedEu.get(id);
    const variable = carriedVariable.get(id);
    return { ...evidence, ...(eu ? { eu: eu.dependencies?.some(dep => dep.aseq_sha256 !== afterDigests.get(dep.domain_id))
      ? { ...eu, dependencies: eu.dependencies.map(dep => ({ ...dep, aseq_sha256: afterDigests.get(dep.domain_id)! })) } : eu } : {}),
      ...(variable ? { variable_numbering: evidence.variable_numbering?.map(map => variable.find(next => next.scheme === map.scheme) ?? map) ?? [] } : {}) };
  });

  const rebound = bindEvidence(after, afterDigests, updated);
  return retainDomainAnnotations(nextMolecule, updated.map(evidence => {
    const id = evidence.domain_id;
    const binding = rebound.get(id);
    const prior = verified.get(id);
    const { eu, variable_numbering, germline, ...rest } = evidence;
    // A controlled edit that happens to match an older fingerprint must not revive an invalid map.
    const keepEu = eu && (!binding?.eu || prior?.eu);
    const variable = variable_numbering?.filter(map => !binding?.variable_numbering.includes(map)
      || prior?.variable_numbering.some(old => old.scheme === map.scheme));
    return { ...rest, ...(keepEu ? { eu } : {}), ...(variable ? { variable_numbering: variable } : {}),
      ...(germline && binding?.germline && prior?.germline ? { germline } : {}) };
  }));
}

export function remapDomainAnnotations(records: readonly DomainAnnotation[], ids: ReadonlyMap<number, number>): readonly DomainAnnotation[] {
  return records.flatMap(item => {
    const id = ids.get(item.domain_id);
    if (id === undefined) return [];
    const deps = item.eu?.dependencies;
    if (!item.eu || !deps) return [{ ...item, domain_id: id }];
    const missing = deps.some(dependency => !ids.has(dependency.domain_id));
    const dependencies = deps.map(dependency => ({ ...dependency, domain_id: ids.get(dependency.domain_id) ?? dependency.domain_id }));
    return [{ ...item, domain_id: id, eu: { ...item.eu, dependencies }, ...(missing ? { missing_dependency: true as const } : {}) }];
  });
}

/** Detach deleted targets; never revive their context evidence on a later ID reuse. */
export function retainDomainAnnotations(molecule: AbmlMolecule, records: readonly DomainAnnotation[]): readonly DomainAnnotation[] {
  const ids = new Set(molecule.chains.flatMap(chain => chain.domains.map(domain => domain.id)));
  return records.filter(item => ids.has(item.domain_id)).map(item => !item.missing_dependency &&
    item.eu?.dependencies?.some(dependency => !ids.has(dependency.domain_id)) ? { ...item, missing_dependency: true } : item);
}
