import { ABML_LIBRARY, bindDomainAnnotationsSync, boxesOverlap, diagramNodeBoxes, domainAnnotationRequest, parseAbml, readDomainAnnotations, readStructureAnnotations, validateAbml } from '@multiab/core';
import type { AbmlMolecule, DiagramLayout, DomainAnnotation, DomainAnnotationRequest, StructureAnnotations } from '@multiab/core';

export interface Offset { readonly x: number; readonly y: number }
export type Pins = Readonly<Record<string, Offset>>;
const EDITOR_SOURCES = ['abml-paste', 'abml-file', 'library', 'gallery', 'sequences', 'batch-abml', 'batch-sequences', 'unknown'] as const;
const BACKEND_ANNOTATIONS = ['whole-chain', 'fc-domain', 'legacy'] as const;
export interface EditorProvenance {
  readonly source: (typeof EDITOR_SOURCES)[number];
  readonly backendAnnotation?: (typeof BACKEND_ANNOTATIONS)[number];
}
export interface EditorProject {
  readonly annotations?: StructureAnnotations | undefined;
  readonly domainAnnotations?: readonly DomainAnnotation[] | undefined;
  readonly provenance?: EditorProvenance | undefined;
}

export function canSetFcSubclass({ provenance }: EditorProject): boolean {
  return provenance?.backendAnnotation === undefined;
}

function readProvenance(value: unknown, annotations?: StructureAnnotations, domains?: readonly DomainAnnotation[]): EditorProvenance | undefined {
  if (value && typeof value === 'object' && 'source' in value) {
    const source = EDITOR_SOURCES.find(candidate => candidate === value.source);
    const backend = 'backendAnnotation' in value ? value.backendAnnotation : undefined;
    const backendAnnotation = BACKEND_ANNOTATIONS.find(candidate => candidate === backend);
    if (source && (backend === undefined || backendAnnotation)) return { source, ...(backendAnnotation ? { backendAnnotation } : {}) };
  }
  if (domains?.length || annotations?.arms.length || annotations?.disulfides?.length) return { source: 'unknown', backendAnnotation: 'legacy' };
  return undefined;
}
export interface EditorSnapshot extends EditorProject { readonly text: string; readonly validText: string; readonly pins: Pins }
export interface History { readonly past: readonly EditorSnapshot[]; readonly present: EditorSnapshot; readonly future: readonly EditorSnapshot[] }
export const INITIAL = ABML_LIBRARY.find(({ id }) => id === 'igg-base')?.abml ?? 'VHH.a';
export const STORAGE_KEY = 'multiab.editor.v1';

export function assess(input: string) {
  if (!input.trim()) return { molecule: { chains: [], adc: false, sequences: [] }, diagnostics: [] };
  const result = parseAbml(input);
  return { ...result, diagnostics: [...result.diagnostics, ...validateAbml(result.molecule)] };
}

export function loadHistory(): History {
  const fallback: EditorSnapshot = { text: INITIAL, validText: INITIAL, pins: {}, provenance: { source: 'library' } };
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return { past: [], present: fallback, future: [] };
    const data: unknown = JSON.parse(stored);
    if (typeof data !== 'object' || !data || !('text' in data) || typeof data.text !== 'string') return { past: [], present: fallback, future: [] };
    if (!('validText' in data) || typeof data.validText !== 'string' || assess(data.validText).diagnostics.some(({ severity }) => severity === 'error')) {
      return { past: [], present: { ...fallback, text: data.text }, future: [] };
    }
    const positions: Record<string, Offset> = {};
    if ('pins' in data && typeof data.pins === 'object' && data.pins) for (const [key, offset] of Object.entries(data.pins)) {
      if (/^c\d+d\d+$/.test(key) && offset && Number.isFinite(offset.x) && Number.isFinite(offset.y)) positions[key] = { x: offset.x, y: offset.y };
    }
    const annotations = readStructureAnnotations('annotations' in data ? data.annotations : undefined);
    const domainAnnotations = readDomainAnnotations('domainAnnotations' in data ? data.domainAnnotations : undefined);
    const provenance = readProvenance('provenance' in data ? data.provenance : undefined, annotations, domainAnnotations);
    return { past: [], present: { text: data.text, validText: data.validText, pins: positions,
      ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}),
      ...(provenance ? { provenance } : {}) }, future: [] };
  } catch {
    return { past: [], present: fallback, future: [] };
  }
}

export function svgMetadata(text: string, { annotations, domainAnnotations, provenance }: EditorProject = {}): string {
  const structure = annotations?.arms.length || annotations?.disulfides?.length ? annotations : undefined;
  const domains = domainAnnotations?.length ? domainAnnotations : undefined;
  return structure || domains || provenance
    ? JSON.stringify({ format: 'MultiAb project', version: 2, abml: text, annotations: { structure, domains }, provenance }) : text;
}

export function readSvgMetadata(metadata: string): { abml: string } & EditorProject {
  if (!metadata.trimStart().startsWith('{')) return { abml: metadata };
  const data: unknown = JSON.parse(metadata);
  if (!data || typeof data !== 'object' || !('format' in data) || data.format !== 'MultiAb project' || !('version' in data)
    || (data.version !== 1 && data.version !== 2) || !('abml' in data) || typeof data.abml !== 'string'
    || !('annotations' in data) || !data.annotations || typeof data.annotations !== 'object' || Array.isArray(data.annotations)) {
    throw new Error('This SVG uses an unreadable MultiAb project format.');
  }
  const { abml, annotations: payload } = data;
  const structure = data.version === 1 ? payload : 'structure' in payload ? payload.structure : undefined;
  const domains = data.version === 2 && 'domains' in payload ? payload.domains : undefined;
  const annotations = readStructureAnnotations(structure);
  if (structure !== undefined && !annotations) throw new Error('This SVG has invalid structure annotations.');
  const domainAnnotations = readDomainAnnotations(domains);
  if (domains !== undefined && !domainAnnotations) throw new Error('This SVG has invalid domain annotations.');
  const provenance = readProvenance('provenance' in data ? data.provenance : undefined, annotations, domainAnnotations);
  return { abml, ...(annotations ? { annotations } : {}), ...(domainAnnotations?.length ? { domainAnnotations } : {}),
    ...(provenance ? { provenance } : {}) };
}

export function sameSnapshot(left: EditorSnapshot, right: EditorSnapshot): boolean {
  if (left.text !== right.text || left.validText !== right.validText) return false;
  if (left.provenance?.source !== right.provenance?.source || left.provenance?.backendAnnotation !== right.provenance?.backendAnnotation) return false;
  if (left.annotations !== right.annotations && JSON.stringify(left.annotations) !== JSON.stringify(right.annotations)) return false;
  if (left.domainAnnotations !== right.domainAnnotations && JSON.stringify(left.domainAnnotations) !== JSON.stringify(right.domainAnnotations)) return false;
  if (left.pins === right.pins) return true;
  const entries = Object.entries(left.pins);
  return entries.length === Object.keys(right.pins).length && entries.every(([key, offset]) => {
    const other = right.pins[key];
    return other?.x === offset.x && other.y === offset.y;
  });
}

export function record(history: History, present: EditorSnapshot, merge = false): History {
  if (sameSnapshot(history.present, present)) return history;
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

export function recordNumberingResult(history: History, target: NumberingTarget, annotation: DomainAnnotation): History {
  const snapshot = history.present;
  if (snapshot.text !== snapshot.validText || annotation.domain_id !== target.input.domain_id || annotation.domain_type !== target.input.domain_type) return history;
  const molecule = parseAbml(snapshot.validText).molecule;
  if (!matchesNumberingTarget(molecule, target)) return history;
  const previous = snapshot.domainAnnotations ?? [];
  const domainAnnotations = previous.some(item => item.domain_id === annotation.domain_id)
    ? previous.map(item => item.domain_id === annotation.domain_id ? annotation : item) : [...previous, annotation];
  return record(history, withNumbering(snapshot, molecule, domainAnnotations, [annotation]));
}

interface NumberingResult {
  readonly target: NumberingTarget;
  readonly annotation: DomainAnnotation;
}

export function attachAutomaticNumbering(history: History, results: readonly NumberingResult[]): History {
  function attach(snapshot: EditorSnapshot, entries: readonly NumberingResult[]): { snapshot: EditorSnapshot; matched: NumberingResult[] } {
    if (snapshot.text !== snapshot.validText) return { snapshot, matched: [] };
    const molecule = parseAbml(snapshot.validText).molecule;
    const matched = entries.filter(({ target, annotation }) => annotation.domain_id === target.input.domain_id
      && annotation.domain_type === target.input.domain_type && matchesNumberingTarget(molecule, target));
    const previous = snapshot.domainAnnotations ?? [];
    const additions = matched.filter(({ annotation }) => !previous.some(item => item.domain_id === annotation.domain_id));
    const applied = additions.map(({ annotation }) => annotation);
    return { snapshot: applied.length ? withNumbering(snapshot, molecule, [...previous, ...applied], applied) : snapshot, matched };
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
  const occupied = pinnedLayout.nodes.filter(node => pins[node.key] !== undefined).flatMap(node => diagramNodeBoxes(node, glycans));
  const result = { ...pins };
  for (const node of pinnedLayout.nodes) {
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
  const nodes = layout.nodes.map((node) => {
    const pin = pins[node.key];
    if (!pin) return node;
    const leftReach = Math.max(...diagramNodeBoxes(node).map(box => node.x - box.x));
    return { ...node, x: Math.max(6 + leftReach, node.x + pin.x), y: Math.max(6, node.y + pin.y) };
  });
  const right = nodes.reduce((max, node) => Math.max(max, node.x + node.width + 24), 0);
  const height = nodes.reduce((max, node) => Math.max(max, node.y + node.height + 32), layout.height);
  const leftLabel = layout.labels[0]?.x ?? Infinity;
  const shift = Math.max(0, right - leftLabel);
  const labels = shift ? layout.labels.map((label) => ({ ...label, x: label.x + shift })) : layout.labels;
  return { ...layout, nodes, labels, width: Math.max(right, layout.width + shift), height };
}
