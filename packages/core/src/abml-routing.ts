import { boxInside, boxesOverlap, segmentHitsBox } from './abml-geometry.js';
import type { DiagramBox, DiagramPoint } from './abml-geometry.js';

function segments(points: readonly DiagramPoint[]): readonly (readonly [DiagramPoint, DiagramPoint])[] {
  return points.slice(1).map((point, index) => [points[index]!, point]);
}

function length(points: readonly DiagramPoint[]): number {
  return segments(points).reduce((total, [[x0, y0], [x1, y1]]) => total + Math.hypot(x1 - x0, y1 - y0), 0);
}

export function offsetRoute(points: readonly DiagramPoint[], offset: number): DiagramPoint[] {
  const path = points.filter(([x, y], index) => index === 0 || x !== points[index - 1]![0] || y !== points[index - 1]![1]);
  const normals = segments(path).map(([[ax, ay], [bx, by]]): DiagramPoint => {
    const length = Math.hypot(bx - ax, by - ay);
    return [(ay - by) / length, (bx - ax) / length];
  });
  return path.map(([x, y], index) => {
    const a = normals[index - 1] ?? normals[index];
    const b = normals[index] ?? a;
    if (!a || !b) return [x, y];
    const denominator = 1 + a[0] * b[0] + a[1] * b[1];
    if (denominator < 0.25) return [x + b[0] * offset, y + b[1] * offset];
    return [x + (a[0] + b[0]) * offset / denominator, y + (a[1] + b[1]) * offset / denominator];
  });
}

export function routeInteraction(a: DiagramPoint, b: DiagramPoint, obstacles: readonly DiagramBox[], bounds: DiagramBox, detour: boolean): readonly DiagramPoint[] {
  const clear = (from: DiagramPoint, to: DiagramPoint): boolean => !obstacles.some(box => segmentHitsBox(from, to, box, 2.5));
  if (!detour && clear(a, b)) return [a, b];
  // Try the gaps beside domain columns and between rows, keeping both anchors unchanged.
  const [ax, ay] = a;
  const [bx, by] = b;
  const { x: left, y: top, width, height } = bounds;
  const columns = new Set([left + 5, left + width - 5, (ax + bx) / 2, ...obstacles.flatMap(({ x, width: w }) => [x - 5, x + w + 5])]);
  const rows = new Set([top + 5, top + height - 5, (ay + by) / 2, ...obstacles.flatMap(({ y, height: h }) => [y - 5, y + h + 5])]);
  const candidates: DiagramPoint[][] = [];
  for (const x of columns) if (x >= left + 3 && x <= left + width - 3 && (!detour || Math.abs(ax - x) > 16)) candidates.push([a, [x, ay], [x, by], b]);
  if (!detour) for (const y of rows) if (y >= top + 3 && y <= top + height - 3) candidates.push([a, [ax, y], [bx, y], b]);
  candidates.sort((left, right) => length(left) - length(right));
  return candidates.find(points => segments(points).every(([from, to]) => clear(from, to))) ?? [a, b];
}

export function bondLabelBox(text: string, x: number, baseline: number): DiagramBox {
  const width = text.length * 8 + 6;
  return { x: x - width / 2, y: baseline - 14.7, width, height: 19 };
}

export function placeBondLabel(text: string, points: readonly DiagramPoint[], obstacles: readonly DiagramBox[], bounds: DiagramBox): DiagramPoint | undefined {
  const legs = [...segments(points)].sort(([[ax, ay], [bx, by]], [[cx, cy], [dx, dy]]) => Math.hypot(dx - cx, dy - cy) - Math.hypot(bx - ax, by - ay));
  for (const offset of [-4, 6, 13, 20, -12, -20, 29, -29, 38, -38]) {
    for (const [[ax, ay], [bx, by]] of legs) {
      for (const fraction of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
        const x = ax + fraction * (bx - ax);
        const y = ay + fraction * (by - ay) + offset;
        const box = bondLabelBox(text, x, y);
        if (boxInside({ ...box, x: box.x - bounds.x, y: box.y - bounds.y }, bounds.width, bounds.height) && !obstacles.some(other => boxesOverlap(box, other, 0.5))) return [x, y];
      }
    }
  }
  return undefined;
}
