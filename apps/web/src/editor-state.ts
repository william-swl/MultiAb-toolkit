import type { HistoryAction } from './sequence-import-language';
import { assembleChains, shiftedCysteinePosition, ABML_LIBRARY, ABML_PRESETS, appendAbmlMolecule, bindDomainAnnotationsSync, classificationReviewGroups, declaredDisulfidesForDomain, diagramNodeBoxes, disulfideKey, domainAnnotationRequest, extractDomainMetadata, extractDomainSequences, hasAbmlPreset, inspectDomainAnnotations, normalizeMoleculeName, parseAbml, readDomainMetadata, readDomainSequences, readStructureAnnotations, remapDomainAnnotations, reclassifyHeavyVariableDomains, serializePortableAbml, serializeStructureAbml, setAbmlPair, setDomainMetadata, updateAbmlDomains, validateAbml, validatedStructureAnnotations, withDomainMetadata, withDomainSequences } from '@multiab/core';
import type { ChainSequenceSegment, AbmlLibraryEntry, AbmlMolecule, DiagramLayout, DomainAnnotation, DomainAnnotationRequest, DomainMetadataMap, DomainSequence, ResidueDisulfide, SpecificityDisplay, StructureAnnotations } from '@multiab/core';
import type { SequenceNumberingIssue } from './sequence-request';

export interface Offset { readonly x: number; readonly y: number }
export type Pins = Readonly<Record<string, Offset>>;
const EDITOR_SOURCES = ['abml-paste', 'abml-file', 'library', 'gallery', 'sequences', 'batch-abml', 'batch-sequences', 'unknown'] as const;
const BACKEND_ANNOTATIONS = ['whole-chain', 'fc-domain', 'legacy'] as const;
export interface EditorProvenance {
  readonly source: (typeof EDITOR_SOURCES)[number];
  readonly backendAnnotation?: (typeof BACKEND_ANNOTATIONS)[number];
}
export type BaselineSequences = Readonly<Record<string, string>>;

export function baselineKey({ domain, domainIndex }: ChainSequenceSegment, chain: number): string {
  const id = domain.id ?? `c${chain}d${domainIndex}`;
  return domain.split === undefined ? String(id) : `${id}.${domain.split}`;
}

export function domainState(segment: ChainSequenceSegment): string {
  const edits = segment.changes.filter(item => item.origin === 'engineered')
    .map(item => [item.presetId, item.index, item.from, item.to]);
  return (segment.sequence ?? '') + (edits.length ? '|' + JSON.stringify(edits) : '');
}

function readBaseline(data: object): BaselineSequences | undefined {
  const value = 'baselineSequences' in data && data.baselineSequences;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return Object.entries(value).every(([key, item]) => /^(?:[0-9]+|c[0-9]+d[0-9]+)(?:[.][0-9]+)?$/.test(key)
    && typeof item === 'string') ? value as BaselineSequences : undefined;
}

export interface EditorProject {
  readonly baselineSequences?: BaselineSequences | undefined;
  readonly moleculeName?: string;
  readonly specificityDisplay?: SpecificityDisplay | undefined;
  readonly pins?: Pins;
  readonly sequences?: readonly DomainSequence[] | undefined;
  readonly domainMetadata?: DomainMetadataMap | undefined;
  readonly annotations?: StructureAnnotations | undefined;
  readonly domainAnnotations?: readonly DomainAnnotation[] | undefined;
  readonly domainNumberingIssues?: readonly SequenceNumberingIssue[] | undefined;
  readonly provenance?: EditorProvenance | undefined;
}

function readSpecificityDisplay(data: object): SpecificityDisplay | undefined {
  if (!('specificityDisplay' in data)) return;
  const value = data.specificityDisplay;
  if (value === 'code' || value === 'antigen') return value;
}

export function reconcileSequenceBonds(molecule: AbmlMolecule, annotations: StructureAnnotations | undefined,
  before: ReadonlyMap<number, string>, after: ReadonlyMap<number, string>, changed: ReadonlySet<number>) {
  const previousBonds = annotations?.disulfides ?? [];
  function refreshEndpoint(endpoint: (typeof previousBonds)[number]['left']): (typeof previousBonds)[number]['left'] {
    const sequence = after.get(endpoint.domainId);
    if (!changed.has(endpoint.domainId) || before.get(endpoint.domainId) !== endpoint.sequence || sequence === undefined) return endpoint;
    const position = shiftedCysteinePosition(endpoint.sequence, sequence, endpoint.position);
    return position === null ? endpoint : { ...endpoint, sequence, position, chainPosition: endpoint.chainPosition + position - endpoint.position };
  }
  const refreshed = annotations?.disulfides?.length ? { ...annotations, disulfides: previousBonds.map(bond => ({
    ...bond, left: refreshEndpoint(bond.left), right: refreshEndpoint(bond.right),
  })) } : annotations;
  const nextStructure = validatedStructureAnnotations(molecule, refreshed);
  const { molecule: edited, removed } = removeLostSequenceDisulfides(
    molecule, previousBonds, nextStructure?.disulfides ?? [], changed, after,
  );
  return { molecule: edited, removed, structure: nextStructure };
}

export function reconcileFcEdit(previous: AbmlMolecule, next: AbmlMolecule, annotations?: StructureAnnotations) {
  const sequences = (model: AbmlMolecule) => new Map(model.sequences.filter(s => s.kind === 'ASEQ').map(s => [s.id, s.value]));
  const before = sequences(previous), after = sequences(next);
  const changed = new Set([...before.keys()].filter(id => before.get(id) !== after.get(id)));
  const result = reconcileSequenceBonds(next, annotations, before, after, changed);
  const restored: ResidueDisulfide[] = [];
  let review = false;
  for (const [chain, { domains }] of previous.chains.entries()) for (const [index, domain] of domains.entries()) {
    if (domain.type !== 'H' || domain.id === undefined) continue;
    const current = next.chains[chain]?.domains[index];
    if (current?.id !== domain.id) continue;
    const reverted = domain.metadata?.fcEdits?.filter(edit =>
      ['C220S', 'H-upper-del'].includes(edit.preset) && !current.metadata?.fcEdits?.some(e => e.preset === edit.preset)) ?? [];
    if (!reverted.length && domains[index - 1]?.type === 'CH1' && changed.has(domain.id)) {
      const oldHinge = before.get(domain.id) ?? '', newHinge = after.get(domain.id) ?? '';
      // Imported Fab reversions have no saved pairing. Never infer a partner from the restored Cys.
      if (newHinge === 'EPKSC' + oldHinge || [...oldHinge].some((aa, i) =>
        aa === 'S' && newHinge === oldHinge.slice(0, i) + 'C' + oldHinge.slice(i + 1))) review = true;
    }
    for (const edit of reverted) {
      if (!edit.removedFab) review = true;
      for (const record of edit.removedFab ?? []) {
        if (record.hinge !== domain.id || !declaredDisulfidesForDomain(next, domain.id).has(record.cl)
          || declaredDisulfidesForDomain(previous, domain.id).has(record.cl)) review = true;
        else restored.push(...record.bonds);
      }
    }
  }
  if (!restored.length) return { ...result, review };
  const disulfides = [...result.structure?.disulfides ?? [], ...restored];
  const structure = validatedStructureAnnotations(result.molecule, { version: 1, arms: result.structure?.arms ?? [], disulfides });
  return { ...result, structure, review: review || structure?.disulfides?.length !== disulfides.length };
}

export function removeLostSequenceDisulfides(molecule: AbmlMolecule, previous: readonly ResidueDisulfide[],
  retained: readonly ResidueDisulfide[], changed: ReadonlySet<number>, sequences: ReadonlyMap<number, string>) {
  if (retained.length >= previous.length) return { molecule, removed: 0 };
  const retainedCounts = new Map<string, number>();
  for (const { left, right } of retained) {
    const key = disulfideKey(left.domainId, right.domainId);
    retainedCounts.set(key, (retainedCounts.get(key) ?? 0) + 1);
  }
  const losses = new Map<string, { left: number; right: number; count: number }>();
  for (const { left, right } of previous) {
    if (![left, right].some(({ domainId, position }) => changed.has(domainId) && sequences.get(domainId)?.[position - 1] !== 'C')) continue;
    const key = disulfideKey(left.domainId, right.domainId);
    losses.set(key, { left: left.domainId, right: right.domainId, count: (losses.get(key)?.count ?? 0) + 1 });
  }
  let removed = 0;
  for (const [key, loss] of losses) {
    const count = declaredDisulfidesForDomain(molecule, loss.left).get(loss.right) ?? 0;
    const next = Math.max(retainedCounts.get(key) ?? 0, count - loss.count, 0);
    if (next >= count) continue;
    molecule = setAbmlPair(molecule, loss.left, loss.right, next);
    removed += count - next;
  }
  return { molecule, removed };
}

export function splitAbmlSequences(input: string, sequences?: readonly DomainSequence[]): {
  readonly abml: string;
  readonly sequences?: readonly DomainSequence[];
} {
  if (!input.trim()) return { abml: input, ...(sequences?.length ? { sequences } : {}) };
  const parsed = parseAbml(input);
  if ((parsed.molecule.sequences.length || /@MultiAb:/i.test(input)) && !parsed.diagnostics.some(({ severity }) => severity === 'error')) {
    const records = parsed.molecule.sequences.length ? extractDomainSequences(parsed.molecule) : sequences;
    return { abml: serializePortableAbml(parsed.molecule), ...(records?.length ? { sequences: records } : {}) };
  }
  return { abml: input, ...(sequences?.length ? { sequences } : {}) };
}

export function sequenceProvenance(source: 'sequences' | 'batch-sequences' | 'gallery' | 'library', abml: string,
  { sequences, annotations, domainAnnotations, domainMetadata }: EditorProject): EditorProvenance {
  const molecule = withDomainMetadata(withDomainSequences(parseAbml(abml).molecule, sequences), domainMetadata);
  const hasEvidence = validatedStructureAnnotations(molecule, annotations)
    || [...bindDomainAnnotationsSync(molecule, domainAnnotations).values()].some(binding => binding.eu || binding.variable_numbering.length || binding.germline);
  return { source, ...(hasEvidence ? { backendAnnotation: 'whole-chain' } : {}) };
}

export function libraryProject({ abml, title, group, sequences, annotations, domainAnnotations, domainMetadata }: AbmlLibraryEntry): EditorProject {
  const metadata = { ...domainMetadata };
  for (const { domains } of parseAbml(abml).molecule.chains) {
    for (const { id, type } of domains) if (type === 'CL' && id !== undefined) metadata[id] = { ...metadata[id], libraryCL: true };
  }
  return { ...(group === 'blocks' ? {} : { moleculeName: title }),
    ...(sequences?.length ? { sequences } : {}), annotations, domainAnnotations, domainMetadata: Object.keys(metadata).length ? metadata : undefined,
    provenance: sequenceProvenance('library', abml, { sequences, annotations, domainAnnotations, domainMetadata }) };
}

export function appendLibraryProject(current: EditorSnapshot, entry: AbmlLibraryEntry) {
  const base = assess(current.text, current.sequences, current.domainMetadata);
  if (base.diagnostics.some(({ severity }) => severity === 'error')) return undefined;
  const addition = assess(entry.abml, entry.sequences, libraryProject(entry).domainMetadata).molecule;
  const { molecule, idMap, firstAdded } = appendAbmlMolecule(base.molecule, addition);
  if (!firstAdded) return undefined;
  if (!base.molecule.chains.length) return {
    snapshot: { text: entry.abml, validText: entry.abml, pins: {}, specificityDisplay: current.specificityDisplay, ...libraryProject(entry) },
    firstAdded, wasEmpty: true,
  };
  const remap = (id: number) => idMap.get(id)!;
  const annotations = validatedStructureAnnotations(molecule, {
    version: 1,
    arms: [...current.annotations?.arms ?? [], ...entry.annotations?.arms.map(arm =>
      ({ ...arm, ch1: remap(arm.ch1), cl: remap(arm.cl), hinge: remap(arm.hinge) })) ?? []],
    disulfides: [...current.annotations?.disulfides ?? [], ...entry.annotations?.disulfides?.map(bond => ({
      ...bond, left: { ...bond.left, domainId: remap(bond.left.domainId) },
      right: { ...bond.right, domainId: remap(bond.right.domainId) },
    })) ?? []],
  });
  const addedNumbering = remapDomainAnnotations(entry.domainAnnotations, idMap);
  const text = serializeStructureAbml(molecule);
  const snapshot = withNumbering({ ...current, text, validText: text, annotations, sequences: extractDomainSequences(molecule), domainMetadata: extractDomainMetadata(molecule) },
    molecule, [...current.domainAnnotations ?? [], ...addedNumbering], addedNumbering);
  return { snapshot, firstAdded, wasEmpty: false };
}

export function retainSourceMetadata(molecule: AbmlMolecule, previous: AbmlMolecule, metadata?: DomainMetadataMap): AbmlMolecule {
  const hydrated = withDomainMetadata(molecule, metadata, previous);
  if (!metadata) return hydrated;
  const priorDomains = new Map(previous.chains.flatMap(({ domains }) => domains.map(domain => [domain.id, domain])));
  return updateAbmlDomains(hydrated, domain => {
    const record = domain.metadata;
    const prior = priorDomains.get(domain.id);
    if (!record || !prior) return domain;
    const removed = new Set(ABML_PRESETS.filter(preset => hasAbmlPreset(prior, preset) && !hasAbmlPreset(domain, preset)).map(preset => preset.id));
    if (!removed.size) return domain;
    const presets = Object.entries(record.presets ?? {}).filter(([id]) => !removed.has(id));
    const fcEdits = record.fcEdits?.filter(edit => !removed.has(edit.preset));
    const frPreset = domain.type === 'VH' ? 'DSFV-H44C' : 'DSFV-L100C';
    return setDomainMetadata(domain, { presets: presets.length ? Object.fromEntries(presets) : undefined,
      fcEdits: fcEdits?.length ? fcEdits : undefined, frEdit: removed.has(frPreset) ? undefined : record.frEdit,
      kihDisulfideOwned: removed.has('KIH-S354C') || removed.has('KIH-Y349C') ? undefined : record.kihDisulfideOwned });
  });
}

export function keepsImportedSequence(previous: AbmlMolecule, next: AbmlMolecule): boolean {
  const anchors = (molecule: AbmlMolecule) => {
    const types = new Map(molecule.chains.flatMap(({ domains }) => domains.map(({ id, type }) => [id, type] as const)));
    const sequences = molecule.sequences.filter(record => record.kind === 'ASEQ');
    const heavy = sequences.filter(({ id }) => ['VH', 'VHH'].includes(types.get(id) ?? ''));
    const records = (items: typeof sequences) => new Map(items.map(({ id, value }) => [`${types.get(id)}:${id}`, value.toUpperCase()]));
    return { heavy: records(heavy), all: records(sequences) };
  };
  function similar(a: string, b: string): boolean {
    if (a === b) return true;
    if (Math.min(a.length, b.length) < 3) return false;
    // Humanization and affinity maturation change many residues, so allow up to 30% of the longer sequence.
    const allowed = Math.max(2, Math.floor(Math.max(a.length, b.length) * 0.3));
    if (a.length === b.length) return [...a].filter((residue, index) => residue !== b[index]).length <= allowed;
    let prefix = 0;
    while (prefix < Math.min(a.length, b.length) && a[prefix] === b[prefix]) prefix++;
    let suffix = 0;
    while (prefix + suffix < Math.min(a.length, b.length) && a.at(-suffix - 1) === b.at(-suffix - 1)) suffix++;
    return Math.max(a.length, b.length) - prefix - suffix <= allowed;
  }
  function shared(before: Map<string, string>, after: Map<string, string>): number {
    const identical = new Set(before.values());
    return [...after].filter(([key, sequence]) => identical.has(sequence) || similar(before.get(key) ?? '', sequence)).length;
  }
  const before = anchors(previous);
  const after = anchors(next);
  if (before.heavy.size && after.heavy.size) return shared(before.heavy, after.heavy) > 0;
  const overlap = shared(before.all, after.all);
  return overlap > 0 && overlap * 2 >= Math.max(before.all.size, after.all.size);
}

function parseProvenance(value: unknown): EditorProvenance | undefined {
  if (!value || typeof value !== 'object' || !('source' in value)) return undefined;
  const source = EDITOR_SOURCES.find(candidate => candidate === value.source);
  const backend = 'backendAnnotation' in value ? value.backendAnnotation : undefined;
  const backendAnnotation = BACKEND_ANNOTATIONS.find(candidate => candidate === backend);
  if (source && (backend === undefined || backendAnnotation)) {
    return { source, ...(backendAnnotation ? { backendAnnotation } : {}) };
  }
}

function readProvenance(value: unknown, annotations?: StructureAnnotations, domains?: readonly DomainAnnotation[]): EditorProvenance | undefined {
  const hasEvidence = Boolean(annotations?.arms.length || annotations?.disulfides?.length
    || domains?.some(record => record.eu || record.variable_numbering?.length || record.germline));
  const provenance = parseProvenance(value);
  if (provenance?.backendAnnotation === 'whole-chain' && !hasEvidence) return { source: provenance.source };
  return provenance ?? (hasEvidence ? { source: 'unknown', backendAnnotation: 'legacy' } : undefined);
}
export interface EditorSnapshot extends EditorProject { readonly text: string; readonly validText: string; readonly pins: Pins; readonly actionLabel?: HistoryAction }
export interface History { readonly past: readonly EditorSnapshot[]; readonly present: EditorSnapshot; readonly future: readonly EditorSnapshot[] }
export const STORAGE_KEY = 'multiab.editor.v1';

function baselineFor(snapshot: EditorSnapshot, previous?: BaselineSequences, assigningIds = false): BaselineSequences {
  const model = assess(snapshot.validText, snapshot.sequences, snapshot.domainMetadata).molecule;
  const bindings = bindDomainAnnotationsSync(model, snapshot.domainAnnotations ?? []);
  const result: Record<string, string> = {};
  for (const chain of assembleChains(model, bindings)) for (const segment of chain.segments) {
    const key = baselineKey(segment, chain.chainIndex);
    const unnumbered = assigningIds ? previous?.[`c${chain.chainIndex}d${segment.domainIndex}`] : undefined;
    result[key] = previous?.[key] ?? unnumbered ?? domainState(segment);
  }
  return result;
}

function initialHistory(text?: string): History {
  const entry = ABML_LIBRARY[0]!;
  return { past: [], present: { text: text ?? entry.abml, validText: entry.abml, pins: {}, ...libraryProject(entry) }, future: [] };
}

export function assess(input: string, sequences?: readonly DomainSequence[], domainMetadata?: DomainMetadataMap) {
  if (!input.trim()) return { molecule: { chains: [], sequences: [] }, diagnostics: [] };
  const result = parseAbml(input);
  const molecule = withDomainMetadata(withDomainSequences(result.molecule, sequences), domainMetadata);
  return { molecule, diagnostics: [...result.diagnostics, ...validateAbml(molecule)] };
}

export function assessDraft(input: string) {
  const result = assess(input);
  if (!result.molecule.chains.length && !result.diagnostics.some(d => d.severity === 'error')) {
    return { ...result, diagnostics: [{ severity: 'error' as const, code: 'empty-chain', message: 'A chain must contain a domain',
      span: { start: 0, end: input.length } }] };
  }
  return result;
}

export function loadHistory(): History {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return initialHistory();
    const data: unknown = JSON.parse(stored);
    if (typeof data !== 'object' || !data || !('text' in data) || typeof data.text !== 'string') return initialHistory();
    const validText = 'validText' in data && typeof data.validText === 'string' ? data.validText : undefined;
    const rawSequences = 'sequences' in data ? readDomainSequences(data.sequences) : undefined;
    const splitValid = validText === undefined ? undefined : splitAbmlSequences(validText, rawSequences);
    const sequences = splitValid?.sequences;
    const metadata = 'domainMetadata' in data ? readDomainMetadata(data.domainMetadata) : undefined;
    const valid = splitValid === undefined ? undefined : assess(splitValid.abml, sequences, metadata);
    if (!valid || splitValid === undefined || valid.diagnostics.some(({ severity }) => severity === 'error')) {
      return initialHistory(data.text);
    }
    const text = data.text === validText ? splitValid.abml : data.text;
    const domainMetadata = extractDomainMetadata(valid.molecule);
    const positions = readPins('pins' in data ? data.pins : undefined, valid.molecule);
    const annotations = readStructureAnnotations('annotations' in data ? data.annotations : undefined);
    const numbering = inspectDomainAnnotations('domainAnnotations' in data ? data.domainAnnotations : undefined);
    const domainAnnotations = numbering?.records;
    const provenance = readProvenance('provenance' in data ? data.provenance : undefined, annotations, domainAnnotations);
    const moleculeName = normalizeMoleculeName('moleculeName' in data ? data.moleculeName : undefined);
    const specificityDisplay = readSpecificityDisplay(data);
    return { past: [], present: restoreClassification(valid.molecule, { text, validText: splitValid.abml, pins: positions, baselineSequences: readBaseline(data),
      ...(sequences?.length ? { sequences } : {}), ...(domainMetadata ? { domainMetadata } : {}),
      ...(moleculeName ? { moleculeName } : {}),
      ...(specificityDisplay ? { specificityDisplay } : {}),
      ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}),
      ...(numbering?.issues.length ? { domainNumberingIssues: numbering.issues } : {}),
      ...(provenance ? { provenance } : {}) }), future: [] };
  } catch {
    return initialHistory();
  }
}

function readPins(value: unknown, model: AbmlMolecule): Pins {
  if (!value || typeof value !== 'object') return {};
  const pins: Record<string, Offset> = {};
  model.chains.forEach(({ domains }, chain) => domains.forEach(({ type }, index) => {
    if (type === 'L') return;
    const key = `c${chain}d${index}`;
    const offset: unknown = Object.hasOwn(value, key) ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
    if (offset && typeof offset === 'object' && 'x' in offset && 'y' in offset
      && typeof offset.x === 'number' && typeof offset.y === 'number' && Number.isFinite(offset.x) && Number.isFinite(offset.y)) {
      pins[key] = { x: offset.x, y: offset.y };
    }
  }));
  return pins;
}

const SESSION_FORMAT = 'MultiAb session';
export const SESSION_VERSION = 1;
export const MAX_SESSION_BYTES = 32_000_000;

export class EditorSessionError extends Error {
  constructor(readonly kind: 'format' | 'version' | 'field', readonly detail?: string | number) {
    super(kind === 'version' ? `Unsupported session version ${detail}`
      : kind === 'field' ? `Invalid session field: ${detail}` : 'Unreadable MultiAb session');
  }
}

export function serializeEditorSession(
  { text, validText, sequences, baselineSequences, annotations, domainAnnotations, domainMetadata, moleculeName, pins, specificityDisplay, provenance }: EditorSnapshot,
): string {
  return JSON.stringify({
    format: SESSION_FORMAT, version: SESSION_VERSION, abml: validText,
    draft: text === validText ? undefined : text,
    sequences, baselineSequences, annotations, domainAnnotations, domainMetadata, moleculeName, pins: readPins(pins, assess(validText).molecule), specificityDisplay, provenance,
  }, null, 2);
}

export function readEditorSession(content: string): EditorSnapshot {
  let input: unknown;
  try { input = JSON.parse(content); } catch { throw new EditorSessionError('format'); }
  if (!input || typeof input !== 'object' || !('format' in input) || input.format !== SESSION_FORMAT) {
    throw new EditorSessionError('format');
  }
  const data = input as Record<string, unknown>;
  if (typeof data.version !== 'number') throw new EditorSessionError('field', 'version');
  if (data.version !== SESSION_VERSION) throw new EditorSessionError('version', data.version);
  const { abml: rawAbml, draft } = data;
  if (typeof rawAbml !== 'string') throw new EditorSessionError('field', 'abml');
  if (draft !== undefined && typeof draft !== 'string') throw new EditorSessionError('field', 'draft');
  const supplied = readDomainSequences(data.sequences);
  if (data.sequences !== undefined && (!Array.isArray(data.sequences) || !supplied)) throw new EditorSessionError('field', 'sequences');
  const domainMetadata = readDomainMetadata(data.domainMetadata);
  if (data.domainMetadata !== undefined && !domainMetadata) throw new EditorSessionError('field', 'domainMetadata');
  const { abml, sequences } = splitAbmlSequences(rawAbml, supplied);
  if (supplied && abml !== rawAbml && sequences !== supplied) throw new EditorSessionError('field', 'sequences');
  const parsed = assess(abml, sequences, domainMetadata);
  if (!parsed.molecule.chains.length || parsed.diagnostics.some(({ severity }) => severity === 'error')) throw new EditorSessionError('field', 'abml');
  if (draft !== undefined && !assessDraft(draft).diagnostics.some(({ severity }) => severity === 'error')
    && !assess(draft, sequences, domainMetadata).diagnostics.some(({ severity }) => severity === 'error')) {
    throw new EditorSessionError('field', 'draft');
  }
  const annotations = readStructureAnnotations(data.annotations);
  if (data.annotations !== undefined && !annotations) throw new EditorSessionError('field', 'annotations');
  const numbering = inspectDomainAnnotations(data.domainAnnotations);
  if (data.domainAnnotations !== undefined && !numbering) throw new EditorSessionError('field', 'domainAnnotations');
  const domainAnnotations = numbering?.records;
  const provenance = parseProvenance(data.provenance);
  if (data.provenance !== undefined && !provenance) throw new EditorSessionError('field', 'provenance');
  const pins = readPins(data.pins, parsed.molecule);
  if (data.pins !== undefined && (!data.pins || typeof data.pins !== 'object' || Array.isArray(data.pins)
    || Object.keys(data.pins).length !== Object.keys(pins).length)) throw new EditorSessionError('field', 'pins');
  const moleculeName = normalizeMoleculeName(data.moleculeName);
  if (data.moleculeName !== undefined && typeof data.moleculeName !== 'string') throw new EditorSessionError('field', 'moleculeName');
  const specificityDisplay = readSpecificityDisplay(data);
  if (data.specificityDisplay !== undefined && !specificityDisplay) throw new EditorSessionError('field', 'specificityDisplay');
  return restoreClassification(parsed.molecule, { text: draft ?? abml, validText: abml, pins, baselineSequences: readBaseline(data),
    ...(sequences?.length ? { sequences } : {}), ...(domainMetadata ? { domainMetadata } : {}),
    ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}),
    ...(moleculeName ? { moleculeName } : {}), ...(specificityDisplay ? { specificityDisplay } : {}),
    ...(numbering?.issues.length ? { domainNumberingIssues: numbering.issues } : {}), ...(provenance ? { provenance } : {}) });
}

export function sameSnapshot(left: EditorSnapshot, right: EditorSnapshot): boolean {
  if (left.text !== right.text || left.validText !== right.validText) return false;
  if ((left.specificityDisplay ?? 'code') !== (right.specificityDisplay ?? 'code')) return false;
  if (left.baselineSequences !== right.baselineSequences && JSON.stringify(left.baselineSequences) !== JSON.stringify(right.baselineSequences)) return false;
  if (left.moleculeName !== right.moleculeName) return false;
  if (left.provenance?.source !== right.provenance?.source || left.provenance?.backendAnnotation !== right.provenance?.backendAnnotation) return false;
  if (left.sequences !== right.sequences && JSON.stringify(left.sequences) !== JSON.stringify(right.sequences)) return false;
  if (left.annotations !== right.annotations && JSON.stringify(left.annotations) !== JSON.stringify(right.annotations)) return false;
  if (left.domainMetadata !== right.domainMetadata && JSON.stringify(left.domainMetadata) !== JSON.stringify(right.domainMetadata)) return false;
  if (left.domainAnnotations !== right.domainAnnotations && JSON.stringify(left.domainAnnotations) !== JSON.stringify(right.domainAnnotations)) return false;
  if (left.pins === right.pins) return true;
  const entries = Object.entries(left.pins);
  return entries.length === Object.keys(right.pins).length && entries.every(([key, offset]) => {
    const other = right.pins[key];
    return other?.x === offset.x && other.y === offset.y;
  });
}

export function record(history: History, present: EditorSnapshot, merge = false, actionLabel?: HistoryAction): History {
  if (Object.keys(present.pins).length && present.validText !== history.present.validText) {
    present = { ...present, pins: readPins(present.pins, assess(present.validText).molecule) };
  }
  const prior = history.present;
  const replace = actionLabel === 'historyLoad' || actionLabel === 'historyClear';
  if (replace || present.validText !== prior.validText || present.sequences !== prior.sequences || present.domainMetadata !== prior.domainMetadata) {
    const base = replace ? present.baselineSequences : prior.baselineSequences ?? baselineFor(prior);
    present = { ...present, baselineSequences: present.validText ? baselineFor(present, base, actionLabel === 'historySequence') : undefined };
  } else if (prior.baselineSequences && !present.baselineSequences) {
    present = { ...present, baselineSequences: prior.baselineSequences };
  }
  if (sameSnapshot(history.present, present)) return history;
  if (actionLabel) present = { ...present, actionLabel };
  if (merge && history.past.length && !history.future.length) return { ...history, present };
  return { past: [...history.past.slice(-79), history.present], present, future: [] };
}

export interface NumberingTarget {
  readonly chain: number;
  readonly index: number;
  readonly input: DomainAnnotationRequest;
}

export function matchesNumberingTarget(molecule: AbmlMolecule, { chain, index, input }: NumberingTarget): boolean {
  const latest = domainAnnotationRequest(molecule, chain, index);
  return latest !== undefined && JSON.stringify(latest) === JSON.stringify(input);
}

function restoreClassification(molecule: AbmlMolecule, snapshot: EditorSnapshot): EditorSnapshot {
  const records = snapshot.domainAnnotations;
  if (!records || snapshot.text !== snapshot.validText) return snapshot;
  const heavy = records.filter(r => r.germline && (r.domain_type === 'VH' || r.classification_review));
  return heavy.length ? withNumbering(snapshot, molecule, records, heavy) : snapshot;
}

function withNumbering(snapshot: EditorSnapshot, molecule: AbmlMolecule, domainAnnotations: readonly DomainAnnotation[],
  applied: readonly DomainAnnotation[]): EditorSnapshot {
  const bindings = bindDomainAnnotationsSync(molecule, applied);
  const alpaca = new Set(applied.flatMap(({ domain_id, domain_type }) => {
    const g = bindings.get(domain_id)?.germline;
    return (domain_type === 'VH' || domain_type === 'VHH') && g && g.hmm_species === 'alpaca'
      && g.v_species === 'alpaca' && g.j_species === 'alpaca' ? [domain_id] : [];
  }));
  if (alpaca.size) {
    const ids = applied.filter(r => alpaca.has(r.domain_id) && r.domain_type === 'VH').map(r => r.domain_id);
    if (ids.length) {
      molecule = reclassifyHeavyVariableDomains(molecule, ids, 'VHH');
      const text = serializeStructureAbml(molecule);
      snapshot = { ...snapshot, text, validText: text, annotations: validatedStructureAnnotations(molecule, snapshot.annotations) };
    }
    domainAnnotations = domainAnnotations.map(item => {
      if (!alpaca.has(item.domain_id)) return item;
      const { classification_review: _, ...record } = item;
      return { ...record, domain_type: 'VHH' };
    });
  }
  const hasFcEvidence = !snapshot.provenance?.backendAnnotation && applied.some(annotation =>
    ['H', 'CH2', 'CH3'].includes(annotation.domain_type)
    && bindDomainAnnotationsSync(molecule, [annotation]).get(annotation.domain_id)?.status === 'valid');
  return { ...snapshot, domainAnnotations,
    ...(hasFcEvidence ? { provenance: { source: snapshot.provenance?.source ?? 'unknown', backendAnnotation: 'fc-domain' } } : {}) };
}

function retainClassificationReview(molecule: AbmlMolecule, annotation: DomainAnnotation, previous?: DomainAnnotation): DomainAnnotation {
  if (!previous?.classification_review || !classificationReviewGroups(molecule, [previous]).length) return annotation;
  return { ...annotation, classification_review: previous.classification_review };
}

export function recordNumberingResult(history: History, target: NumberingTarget, annotation: DomainAnnotation): History {
  const snapshot = history.present;
  if (snapshot.text !== snapshot.validText || annotation.domain_id !== target.input.domain_id || annotation.domain_type !== target.input.domain_type) return history;
  const molecule = assess(snapshot.validText, snapshot.sequences, snapshot.domainMetadata).molecule;
  if (!matchesNumberingTarget(molecule, target)) return history;
  const previous = snapshot.domainAnnotations ?? [];
  const domainAnnotations = previous.some(item => item.domain_id === annotation.domain_id)
    ? previous.map(item => item.domain_id === annotation.domain_id ? retainClassificationReview(molecule, annotation, item) : item)
    : [...previous, annotation];
  return record(history, withNumbering(snapshot, molecule, domainAnnotations, [annotation]), false, 'historyNumbering');
}

interface NumberingResult {
  readonly target: NumberingTarget;
  readonly annotation: DomainAnnotation;
}

export function attachAutomaticNumbering(history: History, results: readonly NumberingResult[]): History {
  function attach(snapshot: EditorSnapshot, entries: readonly NumberingResult[]): { snapshot: EditorSnapshot; matched: NumberingResult[] } {
    if (snapshot.text !== snapshot.validText) return { snapshot, matched: [] };
    const molecule = assess(snapshot.validText, snapshot.sequences, snapshot.domainMetadata).molecule;
    const matched = entries.filter(({ target, annotation }) => annotation.domain_id === target.input.domain_id
      && annotation.domain_type === target.input.domain_type && matchesNumberingTarget(molecule, target));
    const previous = snapshot.domainAnnotations ?? [];
    const bindings = bindDomainAnnotationsSync(molecule, previous);
    const applied = matched.flatMap(({ annotation }) => {
      const current = bindings.get(annotation.domain_id);
      const previousMaps = current?.variable_numbering ?? [];
      const freshMaps = annotation.variable_numbering ?? [];
      const improved = annotation.eu && !current?.eu || annotation.germline && !current?.germline
        || freshMaps.some(map => !previousMaps.some(item => item.scheme === map.scheme));
      if (current?.status === 'valid' && !improved) return [];
      const retainedMaps = previousMaps.filter(map => !freshMaps.some(item => item.scheme === map.scheme));
      return [{ ...retainClassificationReview(molecule, annotation, current?.evidence),
        ...(current?.eu && !annotation.eu ? { eu: current.eu } : {}),
        ...(current?.germline && !annotation.germline ? { germline: current.germline } : {}),
        ...(retainedMaps.length ? { variable_numbering: [...freshMaps, ...retainedMaps] } : {}) }];
    });
    const replaced = new Set(applied.map(record => record.domain_id));
    return { snapshot: applied.length ? withNumbering(snapshot, molecule, [...previous.filter(record => !replaced.has(record.domain_id)), ...applied], applied) : snapshot, matched };
  }
  const present = attach(history.present, results);
  if (present.snapshot === history.present) return history;
  // Carry evidence across unrelated edits within this document, stopping at the first incompatible snapshot per target.
  const past = [...history.past];
  let entries = present.matched;
  for (let i = past.length - 1; i >= 0 && entries.length; i--) {
    const previous = past[i]!;
    if (previous.provenance !== history.present.provenance) break;
    const next = attach(previous, entries);
    past[i] = next.snapshot.provenance !== previous.provenance && present.snapshot.provenance?.backendAnnotation === 'fc-domain'
      ? { ...next.snapshot, provenance: present.snapshot.provenance } : next.snapshot;
    entries = next.matched;
  }
  return { ...history, past, present: present.snapshot };
}

export function travel(history: History, direction: 'undo' | 'redo'): History {
  if (direction === 'undo') {
    const previous = history.past.at(-1);
    return previous ? { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] } : history;
  }
  const [next, ...future] = history.future;
  return next ? { past: [...history.past, history.present], present: next, future } : history;
}

export function pinLayout(layout: DiagramLayout, pins: Pins): DiagramLayout {
  let moved = false;
  const nodes = layout.nodes.map((node) => {
    const pin = pins[node.key];
    if (node.domain.type === 'L' || !pin || (!pin.x && !pin.y)) return node;
    moved = true;
    return { ...node, x: node.x + pin.x, y: node.y + pin.y };
  });
  if (!moved) return layout;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const node of nodes) {
    if (node.domain.type === 'L') continue;
    for (const box of diagramNodeBoxes(node)) {
      left = Math.min(left, box.x - 24);
      top = Math.min(top, box.y - 24);
      right = Math.max(right, box.x + box.width + 24);
      bottom = Math.max(bottom, box.y + box.height + 24);
    }
  }
  const labels = layout.labels.map(label => ({ ...label, x: right }));
  for (const label of labels) {
    top = Math.min(top, label.y - 24);
    bottom = Math.max(bottom, label.y + label.height + 24);
  }
  return { ...layout, nodes, labels, x: left, y: top, width: right - left + (labels.length ? labels[0]!.width + 24 : 0), height: bottom - top };
}
