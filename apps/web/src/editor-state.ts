import type { HistoryAction } from './sequence-import-language';
import { ABML_LIBRARY, ABML_PRESETS, appendAbmlMolecule, bindDomainAnnotationsSync, boxesOverlap, classificationReviewGroups, diagramNodeBoxes, domainAnnotationRequest, extractDomainMetadata, extractDomainSequences, hasAbmlPreset, inspectDomainAnnotations, normalizeMoleculeName, parseAbml, readDomainMetadata, readDomainSequences, readStructureAnnotations, remapDomainAnnotations, renumberAbml, serializePortableAbml, serializeStructureAbml, setDomainMetadata, updateAbmlDomains, validateAbml, validatedStructureAnnotations, withDomainMetadata, withDomainSequences } from '@multiab/core';
import type { AbmlLibraryEntry, AbmlMolecule, DiagramLayout, DomainAnnotation, DomainAnnotationRequest, DomainMetadataMap, DomainSequence, SpecificityDisplay, StructureAnnotations } from '@multiab/core';
import type { SequenceNumberingIssue } from './sequence-request';

export interface Offset { readonly x: number; readonly y: number }
export type Pins = Readonly<Record<string, Offset>>;
const EDITOR_SOURCES = ['abml-paste', 'abml-file', 'library', 'gallery', 'sequences', 'batch-abml', 'batch-sequences', 'unknown'] as const;
const BACKEND_ANNOTATIONS = ['whole-chain', 'fc-domain', 'legacy'] as const;
export interface EditorProvenance {
  readonly source: (typeof EDITOR_SOURCES)[number];
  readonly backendAnnotation?: (typeof BACKEND_ANNOTATIONS)[number];
}
export interface EditorProject {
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

export function canSetFcSubclass({ provenance }: EditorProject): boolean {
  return provenance?.backendAnnotation === undefined;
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
    || [...bindDomainAnnotationsSync(molecule, domainAnnotations).values()].some(binding => binding.eu || binding.variable_numbering.length);
  return { source, ...(hasEvidence ? { backendAnnotation: 'whole-chain' } : {}) };
}

export function libraryProject({ abml, sequences, annotations, domainAnnotations, domainMetadata }: AbmlLibraryEntry): EditorProject {
  return { ...(sequences?.length ? { sequences } : {}), annotations, domainAnnotations, domainMetadata,
    provenance: sequenceProvenance('library', abml, { sequences, annotations, domainAnnotations, domainMetadata }) };
}

export function appendLibraryProject(current: EditorSnapshot, entry: AbmlLibraryEntry) {
  const base = assess(current.text, current.sequences, current.domainMetadata);
  if (base.diagnostics.some(({ severity }) => severity === 'error')) return undefined;
  const addition = assess(entry.abml, entry.sequences, entry.domainMetadata).molecule;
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

export function tidyProject(snapshot: EditorSnapshot): EditorSnapshot {
  const { molecule, idMap } = renumberAbml(assess(snapshot.text, snapshot.sequences, snapshot.domainMetadata).molecule);
  const remap = (id: number) => idMap.get(id) ?? id;
  const annotations = snapshot.annotations && {
    ...snapshot.annotations,
    arms: snapshot.annotations.arms.map(arm => ({ ...arm, ch1: remap(arm.ch1), cl: remap(arm.cl), hinge: remap(arm.hinge) })),
    disulfides: snapshot.annotations.disulfides?.map(bond => ({
      ...bond, left: { ...bond.left, domainId: remap(bond.left.domainId) }, right: { ...bond.right, domainId: remap(bond.right.domainId) },
    })) ?? [],
  };
  const text = serializeStructureAbml(molecule);
  const sequences = extractDomainSequences(molecule);
  const domainAnnotations = snapshot.domainAnnotations && remapDomainAnnotations(snapshot.domainAnnotations, idMap);
  return { ...snapshot, text, validText: text, sequences, annotations, domainAnnotations, domainMetadata: extractDomainMetadata(molecule) };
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
    if (a.length === b.length) return [...a].filter((residue, index) => residue !== b[index]).length <= 2;
    let prefix = 0;
    while (prefix < Math.min(a.length, b.length) && a[prefix] === b[prefix]) prefix++;
    let suffix = 0;
    while (prefix + suffix < Math.min(a.length, b.length) && a.at(-suffix - 1) === b.at(-suffix - 1)) suffix++;
    return Math.max(a.length, b.length) - prefix - suffix <= 2;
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

function readProvenance(value: unknown, annotations?: StructureAnnotations, domains?: readonly DomainAnnotation[]): EditorProvenance | undefined {
  const hasEvidence = Boolean(annotations?.arms.length || annotations?.disulfides?.length
    || domains?.some(record => record.eu || record.variable_numbering?.length));
  if (value && typeof value === 'object' && 'source' in value) {
    const source = EDITOR_SOURCES.find(candidate => candidate === value.source);
    const backend = 'backendAnnotation' in value ? value.backendAnnotation : undefined;
    const backendAnnotation = BACKEND_ANNOTATIONS.find(candidate => candidate === backend);
    if (source && (backend === undefined || backendAnnotation)) {
      return { source, ...(backendAnnotation && (backendAnnotation !== 'whole-chain' || hasEvidence) ? { backendAnnotation } : {}) };
    }
  }
  if (hasEvidence) return { source: 'unknown', backendAnnotation: 'legacy' };
  return undefined;
}
export interface EditorSnapshot extends EditorProject { readonly text: string; readonly validText: string; readonly pins: Pins; readonly actionLabel?: HistoryAction }
export interface History { readonly past: readonly EditorSnapshot[]; readonly present: EditorSnapshot; readonly future: readonly EditorSnapshot[] }
export const STORAGE_KEY = 'multiab.editor.v1';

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
    const text = data.text === validText ? splitValid.abml : splitAbmlSequences(data.text, sequences).abml;
    const domainMetadata = extractDomainMetadata(valid.molecule);
    const positions = readPins('pins' in data ? data.pins : undefined, valid.molecule);
    const annotations = readStructureAnnotations('annotations' in data ? data.annotations : undefined);
    const numbering = inspectDomainAnnotations('domainAnnotations' in data ? data.domainAnnotations : undefined);
    const domainAnnotations = numbering?.records;
    const provenance = readProvenance('provenance' in data ? data.provenance : undefined, annotations, domainAnnotations);
    const moleculeName = normalizeMoleculeName('moleculeName' in data ? data.moleculeName : undefined);
    const specificityDisplay = readSpecificityDisplay(data);
    return { past: [], present: { text, validText: splitValid.abml, pins: positions,
      ...(sequences?.length ? { sequences } : {}), ...(domainMetadata ? { domainMetadata } : {}),
      ...(moleculeName ? { moleculeName } : {}),
      ...(specificityDisplay ? { specificityDisplay } : {}),
      ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}),
      ...(numbering?.issues.length ? { domainNumberingIssues: numbering.issues } : {}),
      ...(provenance ? { provenance } : {}) }, future: [] };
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

export function svgMetadata(text: string, { sequences: rawSequences, annotations, domainAnnotations, domainMetadata, provenance, pins, moleculeName: rawName, specificityDisplay }: EditorProject = {}): string {
  const split = splitAbmlSequences(text, rawSequences);
  const sequences = split.sequences?.length ? split.sequences : undefined;
  const structure = annotations?.arms.length || annotations?.disulfides?.length ? annotations : undefined;
  const domains = domainAnnotations?.length ? domainAnnotations : undefined;
  const positions = pins && Object.keys(pins).length ? readPins(pins, assess(split.abml, sequences).molecule) : {};
  const moleculeName = normalizeMoleculeName(rawName);
  return sequences || structure || domains || domainMetadata || provenance || Object.keys(positions).length || moleculeName || specificityDisplay
    ? JSON.stringify({ format: 'MultiAb project', version: 2, abml: split.abml,
      ...(sequences ? { sequences } : {}),
      annotations: { structure, domains }, domainMetadata, provenance,
      ...(moleculeName ? { moleculeName } : {}),
      ...(specificityDisplay ? { specificityDisplay } : {}),
      ...(Object.keys(positions).length ? { pins: positions } : {}) }) : split.abml;
}

export function readSvgMetadata(metadata: string): { abml: string } & EditorProject {
  if (!metadata.trimStart().startsWith('{')) return splitAbmlSequences(metadata);
  const data: unknown = JSON.parse(metadata);
  if (!data || typeof data !== 'object' || !('format' in data) || data.format !== 'MultiAb project' || !('version' in data)
    || (data.version !== 1 && data.version !== 2) || !('abml' in data) || typeof data.abml !== 'string'
    || !('annotations' in data) || !data.annotations || typeof data.annotations !== 'object' || Array.isArray(data.annotations)) {
    throw new Error('This SVG uses an unreadable MultiAb project format.');
  }
  const { abml: rawAbml, annotations: payload } = data;
  const rawSequences = 'sequences' in data ? data.sequences : undefined;
  const parsedSequences = readDomainSequences(rawSequences);
  if (rawSequences !== undefined && !parsedSequences) throw new Error('This SVG has invalid domain sequences.');
  const { abml, sequences } = splitAbmlSequences(rawAbml, parsedSequences);
  const rawMetadata = data.version === 2 && 'domainMetadata' in data ? data.domainMetadata : undefined;
  const metadataMap = readDomainMetadata(rawMetadata);
  if (rawMetadata !== undefined && !metadataMap) throw new Error('This SVG has invalid domain metadata.');
  const domainMetadata = extractDomainMetadata(assess(abml, sequences, metadataMap).molecule);
  const structure = data.version === 1 ? payload : 'structure' in payload ? payload.structure : undefined;
  const domains = data.version === 2 && 'domains' in payload ? payload.domains : undefined;
  const annotations = readStructureAnnotations(structure);
  if (structure !== undefined && !annotations) throw new Error('This SVG has invalid structure annotations.');
  const numbering = inspectDomainAnnotations(domains);
  if (domains !== undefined && !numbering) throw new Error('This SVG has invalid domain annotations.');
  const domainAnnotations = numbering?.records;
  const provenance = readProvenance('provenance' in data ? data.provenance : undefined, annotations, domainAnnotations);
  const pins = 'pins' in data ? readPins(data.pins, assess(abml, sequences).molecule) : {};
  const moleculeName = normalizeMoleculeName('moleculeName' in data ? data.moleculeName : undefined);
  const specificityDisplay = data.version === 2 ? readSpecificityDisplay(data) : undefined;
  return { abml, ...(sequences?.length ? { sequences } : {}), ...(domainMetadata ? { domainMetadata } : {}), ...(Object.keys(pins).length ? { pins } : {}),
    ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}),
    ...(moleculeName ? { moleculeName } : {}),
    ...(specificityDisplay ? { specificityDisplay } : {}),
    ...(numbering?.issues.length ? { domainNumberingIssues: numbering.issues } : {}),
    ...(provenance ? { provenance } : {}) };
}

export function sameSnapshot(left: EditorSnapshot, right: EditorSnapshot): boolean {
  if (left.text !== right.text || left.validText !== right.validText) return false;
  if ((left.specificityDisplay ?? 'code') !== (right.specificityDisplay ?? 'code')) return false;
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

function withNumbering(snapshot: EditorSnapshot, molecule: AbmlMolecule, domainAnnotations: readonly DomainAnnotation[],
  applied: readonly DomainAnnotation[]): EditorSnapshot {
  const locksSubclass = !snapshot.provenance?.backendAnnotation && applied.some(annotation =>
    ['H', 'CH2', 'CH3'].includes(annotation.domain_type)
    && bindDomainAnnotationsSync(molecule, [annotation]).get(annotation.domain_id)?.status === 'valid');
  return { ...snapshot, domainAnnotations,
    ...(locksSubclass ? { provenance: { source: snapshot.provenance?.source ?? 'unknown', backendAnnotation: 'fc-domain' } } : {}) };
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
      const improved = annotation.eu && !current?.eu || freshMaps.some(map => !previousMaps.some(item => item.scheme === map.scheme));
      if (current?.status === 'valid' && !improved) return [];
      const retainedMaps = previousMaps.filter(map => !freshMaps.some(item => item.scheme === map.scheme));
      return [{ ...retainClassificationReview(molecule, annotation, current?.evidence),
        ...(current?.eu && !annotation.eu ? { eu: current.eu } : {}),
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

export function relaxPins(layout: DiagramLayout, pins: Pins, glycans: boolean = true): Pins {
  const pinnedLayout = pinLayout(layout, pins);
  const modules = pinnedLayout.nodes.filter(node => node.domain.type !== 'L');
  const pinned = modules.filter(node => pins[node.key] !== undefined);
  const occupied = pinned.flatMap(node => diagramNodeBoxes(node, glycans));
  const result = Object.fromEntries(pinned.map(node => [node.key, pins[node.key]!]));
  for (const node of modules) {
    if (pins[node.key] !== undefined) continue;
    const original = node.y;
    let y = original;
    let boxes = diagramNodeBoxes(node, glycans);
    for (;;) {
      let next = y;
      for (const box of boxes) for (const blocker of occupied) {
        if (boxesOverlap(box, blocker, 5)) next = Math.max(next, y + blocker.y + blocker.height + 8 - box.y);
      }
      if (next === y) break;
      y = next;
      boxes = diagramNodeBoxes({ ...node, y }, glycans);
    }
    if (y !== original) result[node.key] = { x: 0, y: y - original };
    occupied.push(...boxes);
  }
  return result;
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
