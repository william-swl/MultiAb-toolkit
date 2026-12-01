export interface DiagramBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export type DiagramPoint = readonly [number, number];

export const GLYCAN_SCALE = 0.84;
export const GLYCAN_BRANCH_X = 7.5;
export const GLYCAN_BRANCH_Y = 5.5;
export const GLYCAN_RADIUS = 3.3;
export const GLYCAN_STROKE = 1.2;

export function attachedGlycan(box: DiagramBox): { readonly anchor: DiagramPoint; readonly bounds: DiagramBox } {
  const x = box.x + box.width - 16;
  const y = box.y + box.height + 7;
  const circleEdge = GLYCAN_RADIUS + GLYCAN_STROKE / 2;
  const halfWidth = (GLYCAN_BRANCH_Y + circleEdge) * GLYCAN_SCALE;
  const top = y - (9 + 0.8) * GLYCAN_SCALE;
  return {
    anchor: [x, y],
    bounds: { x: x - halfWidth, y: top, width: halfWidth * 2, height: y + (GLYCAN_BRANCH_X + circleEdge) * GLYCAN_SCALE - top },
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
