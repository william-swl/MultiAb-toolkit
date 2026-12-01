import { ABML_LIBRARY, boxesOverlap, diagramNodeBoxes, parseAbml, readStructureAnnotations, validateAbml } from '@multiab/core';
import type { DiagramLayout, StructureAnnotations } from '@multiab/core';

export interface Offset { readonly x: number; readonly y: number }
export type Pins = Readonly<Record<string, Offset>>;
export interface EditorSnapshot { readonly text: string; readonly validText: string; readonly pins: Pins; readonly annotations?: StructureAnnotations }
export interface History { readonly past: readonly EditorSnapshot[]; readonly present: EditorSnapshot; readonly future: readonly EditorSnapshot[] }
export const INITIAL = ABML_LIBRARY.find(({ id }) => id === 'igg-base')?.abml ?? 'VHH.a';
export const STORAGE_KEY = 'multiab.editor.v1';

export function assess(input: string) {
  if (!input.trim()) return { molecule: { chains: [], adc: false, sequences: [] }, diagnostics: [] };
  const result = parseAbml(input);
  return { ...result, diagnostics: [...result.diagnostics, ...validateAbml(result.molecule)] };
}

export function loadHistory(): History {
  const fallback = { text: INITIAL, validText: INITIAL, pins: {} };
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
    return { past: [], present: { text: data.text, validText: data.validText, pins: positions, ...(annotations ? { annotations } : {}) }, future: [] };
  } catch {
    return { past: [], present: fallback, future: [] };
  }
}

export function svgMetadata(text: string, annotations?: StructureAnnotations): string {
  return annotations && (annotations.arms.length || annotations.designedDisulfides?.length)
    ? JSON.stringify({ format: 'MultiAb project', version: 1, abml: text, annotations }) : text;
}

export function readSvgMetadata(metadata: string): { abml: string; annotations?: StructureAnnotations } {
  if (!metadata.startsWith('{')) return { abml: metadata };
  const data: unknown = JSON.parse(metadata);
  if (!data || typeof data !== 'object' || !('format' in data) || data.format !== 'MultiAb project' || !('version' in data)
    || data.version !== 1 || !('abml' in data) || typeof data.abml !== 'string') throw new Error('This SVG uses an unreadable MultiAb project format.');
  const annotations = readStructureAnnotations('annotations' in data ? data.annotations : undefined);
  if (!annotations) throw new Error('This SVG has invalid structure annotations.');
  return { abml: data.abml, annotations };
}

export function sameSnapshot(left: EditorSnapshot, right: EditorSnapshot): boolean {
  if (left.text !== right.text || left.validText !== right.validText) return false;
  if (left.annotations !== right.annotations && JSON.stringify(left.annotations) !== JSON.stringify(right.annotations)) return false;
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
    return pin ? { ...node, x: Math.max(6, node.x + pin.x), y: Math.max(6, node.y + pin.y) } : node;
  });
  const right = nodes.reduce((max, node) => Math.max(max, node.x + node.width + 24), 0);
  const height = nodes.reduce((max, node) => Math.max(max, node.y + node.height + 32), layout.height);
  const leftLabel = layout.labels[0]?.x ?? Infinity;
  const shift = Math.max(0, right - leftLabel);
  const labels = shift ? layout.labels.map((label) => ({ ...label, x: label.x + shift })) : layout.labels;
  return { ...layout, nodes, labels, width: Math.max(right, layout.width + shift), height };
}
