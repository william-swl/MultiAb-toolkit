import { boxesOverlap } from './abml-geometry.js';
import type { DiagramBox, DiagramPoint, HorizontalDirection } from './abml-geometry.js';

// Antigen names are horizontal and at least 16 units tall (approved prototype: 18 preferred).
export const ANTIGEN_SIZE = 18;
export const ANTIGEN_MIN_SIZE = 16;
const EXTERNAL_WRAP = 150;
const LINE_HEIGHT = 22;
const GAP = 14;

// Bold condensed-sans advance widths in em. The renderer pins the fitted width with textLength,
// so a wider fallback font is squeezed instead of spilling over the domain outline.
function advance(glyph: string): number {
  const code = glyph.codePointAt(0) ?? 0;
  if (code >= 0x2e80) return 1;
  if (/[MW@%]/.test(glyph)) return 0.85;
  if (/[A-Z]/.test(glyph)) return 0.58;
  if (/[il.,:;'|!]/.test(glyph)) return 0.28;
  if (/[\s\-–_()[\]/]/.test(glyph)) return 0.3;
  return code < 0x80 ? 0.5 : 0.56;
}

const segmenter = new Intl.Segmenter();
const glyphsOf = (text: string): string[] => [...segmenter.segment(text)].map(({ segment }) => segment);

export function antigenWidth(text: string, size: number): number {
  return Math.round(glyphsOf(text).reduce((sum, glyph) => sum + advance(glyph), 0) * size * 10) / 10;
}

/** Largest size in 16–18 that keeps the whole name inside `width`, or undefined when it cannot fit. */
export function fitAntigenInside(text: string, width: number): { size: number; width: number } | undefined {
  for (let size = ANTIGEN_SIZE; size >= ANTIGEN_MIN_SIZE; size--) {
    const measured = antigenWidth(text, size);
    if (measured <= width) return { size, width: measured };
  }
  return undefined;
}

export function wrapAntigen(text: string, limit: number = EXTERNAL_WRAP): string[] {
  const lines: string[] = [];
  let line = '';
  const push = (piece: string, separator: string): void => {
    if (line && antigenWidth(line + separator + piece, ANTIGEN_SIZE) > limit) { lines.push(line); line = piece; }
    else line = line ? line + separator + piece : piece;
  };
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (antigenWidth(word, ANTIGEN_SIZE) <= limit) { push(word, ' '); continue; }
    let chunk = '';
    for (const glyph of glyphsOf(word)) {
      if (chunk && antigenWidth(chunk + glyph, ANTIGEN_SIZE) > limit) { push(chunk, ' '); lines.push(line); line = ''; chunk = ''; }
      chunk += glyph;
    }
    if (chunk) push(chunk, ' ');
  }
  if (line) lines.push(line);
  return lines;
}

export interface ExternalAntigenLabel {
  readonly lines: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly box: DiagramBox;
  readonly leader: readonly [DiagramPoint, DiagramPoint];
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function union(boxes: readonly DiagramBox[]): DiagramBox {
  const x = Math.min(...boxes.map(box => box.x)), y = Math.min(...boxes.map(box => box.y));
  return { x, y, width: Math.max(...boxes.map(box => box.x + box.width)) - x, height: Math.max(...boxes.map(box => box.y + box.height)) - y };
}

/**
 * Places a full-size antigen name beside its domain or pair. Try the specified Fab side first, then below, to
 * the sides and above, always clear of `obstacles`. A thin leader links the label to the nearest
 * owner domain. Returns the text anchor (centre, first baseline) and the occupied box.
 */
export function placeAntigenLabel(text: string, owners: readonly DiagramBox[], obstacles: readonly DiagramBox[], side?: HorizontalDirection): ExternalAntigenLabel {
  const lines = wrapAntigen(text);
  const width = Math.max(...lines.map(line => antigenWidth(line, ANTIGEN_SIZE))) + 4;
  const height = lines.length * LINE_HEIGHT;
  const group = union(owners);
  const centreX = group.x + group.width / 2;
  const middleY = group.y + group.height / 2;
  const free = (box: DiagramBox): boolean => !obstacles.some(other => boxesOverlap(box, other, 2));
  const spots: DiagramBox[] = [];
  if (side) spots.push({ x: side === 1 ? group.x + group.width + GAP : group.x - GAP - width,
    y: middleY - height / 2, width, height });
  for (const drop of [0, 1, 2, 3, 4, 6, 8]) {
    const y = group.y + group.height + GAP + drop * LINE_HEIGHT;
    for (const shift of [0, 1, -1, 2, -2, 3, -3]) spots.push({ x: centreX - width / 2 + shift * 40, y, width, height });
  }
  for (const reach of [0, 1, 2]) {
    spots.push({ x: group.x + group.width + GAP + reach * 24, y: middleY - height / 2, width, height });
    spots.push({ x: group.x - GAP - reach * 24 - width, y: middleY - height / 2, width, height });
    spots.push({ x: centreX - width / 2, y: group.y - GAP - reach * LINE_HEIGHT - height, width, height });
  }
  const box = spots.find(free) ?? {
    x: Math.max(group.x + group.width, ...obstacles.map(other => other.x + other.width)) + GAP,
    y: middleY - height / 2, width, height,
  };
  const owner = owners.reduce((best, candidate) => Math.hypot(candidate.x + candidate.width / 2 - (box.x + box.width / 2),
    candidate.y + candidate.height / 2 - (box.y + box.height / 2)) < Math.hypot(best.x + best.width / 2 - (box.x + box.width / 2),
    best.y + best.height / 2 - (box.y + box.height / 2)) ? candidate : best);
  const edge: DiagramPoint = [clamp(box.x + box.width / 2, owner.x, owner.x + owner.width), clamp(box.y + box.height / 2, owner.y, owner.y + owner.height)];
  const end: DiagramPoint = [clamp(edge[0], box.x, box.x + box.width), clamp(edge[1], box.y, box.y + box.height)];
  return { lines, x: box.x + box.width / 2, y: box.y + 16, box, leader: [edge, end] };
}
