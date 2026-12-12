export interface DiagramBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export type DiagramPoint = readonly [number, number];
export type HorizontalDirection = -1 | 1;

export const KNOB_REACH = 22;
export const GLYCAN_SCALE = 0.88;
export const GLYCAN_REACH = (17 + 3.7 + 0.7) * GLYCAN_SCALE;

export function attachedGlycan(box: DiagramBox, direction: HorizontalDirection): { readonly anchor: DiagramPoint; readonly bounds: DiagramBox } {
  const edge = direction === 1 ? box.x + box.width : box.x;
  const y = box.y + box.height / 2 + 18;
  return {
    anchor: [edge, y],
    bounds: { x: direction === 1 ? edge : edge - GLYCAN_REACH, y: y - 38.4 * GLYCAN_SCALE,
      width: GLYCAN_REACH, height: 42.8 * GLYCAN_SCALE },
  };
}

export function boxesOverlap(a: DiagramBox, b: DiagramBox, gap = 0): boolean {
  return a.x < b.x + b.width + gap && b.x < a.x + a.width + gap
    && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
}

export function boxInside(box: DiagramBox, width: number, height: number): boolean {
  return [box.x, box.y, box.width, box.height].every(Number.isFinite) && box.x >= 0 && box.y >= 0
    && box.x + box.width <= width && box.y + box.height <= height;
}

export function segmentHitsBox(a: DiagramPoint, b: DiagramPoint, box: DiagramBox, margin = 0): boolean {
  let start = 0;
  let end = 1;
  for (const [axis, min, size] of [[0, box.x, box.width], [1, box.y, box.height]] as const) {
    const delta = b[axis] - a[axis];
    const low = min - margin - a[axis];
    const high = min + size + margin - a[axis];
    if (delta === 0) {
      if (low > 0 || high < 0) return false;
      continue;
    }
    start = Math.max(start, Math.min(low / delta, high / delta));
    end = Math.min(end, Math.max(low / delta, high / delta));
    if (start > end) return false;
  }
  return true;
}
