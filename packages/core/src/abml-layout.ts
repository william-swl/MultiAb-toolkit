import type { AbmlComment, AbmlDomain, AbmlMolecule } from './abml-model.js';
import { attachedGlycan, boxInside, boxesOverlap, GLYCAN_REACH } from './abml-geometry.js';
import type { DiagramBox, HorizontalDirection } from './abml-geometry.js';

export type { DiagramBox } from './abml-geometry.js';
export type ChainRole = 'fc' | 'light' | 'fab' | 'scfv' | 'vhh' | 'fusion' | 'other';
export interface DiagramNode extends DiagramBox {
  readonly key: string;
  readonly chain: number;
  readonly index: number;
  readonly role: ChainRole;
  readonly fcInward?: HorizontalDirection;
  readonly glycanDirection?: HorizontalDirection;
  readonly domain: Omit<AbmlDomain, 'span' | 'commentGroups'>;
}
export function domainAnchor(node: DiagramBox, edge: 'start' | 'end' | 'upper-hinge'): readonly [number, number] {
  const offset = { start: 0, end: node.height, 'upper-hinge': node.height + 11 };
  return [node.x + node.width / 2, node.y + offset[edge]];
}

export interface DiagramEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: 'backbone' | 'interaction';
  readonly disulfides: number;
}
export interface DiagramLabel extends DiagramBox {
  readonly node: string;
  readonly lines: readonly string[];
}
export interface DiagramLayout {
  readonly width: number;
  readonly height: number;
  readonly scaffold: 'fc-dimer' | 'lanes';
  readonly nodes: readonly DiagramNode[];
  readonly edges: readonly DiagramEdge[];
  readonly labels: readonly DiagramLabel[];
}

const LANE = 94;
const ROW = 48;
const PAD = 24;

function roleOf(domains: readonly AbmlDomain[]): ChainRole {
  const values = new Set(domains.map(({ type }) => type));
  if (values.has('CH2') && (values.has('CH3') || values.has('CH4'))) return 'fc';
  if (values.has('VH') && values.has('VL')) return 'scfv';
  if (values.has('VH') && (values.has('CH1') || values.has('CL'))) return 'fab';
  if (values.has('VL') && (values.has('CL') || values.has('CH1'))) return 'light';
  if (values.has('VHH')) return 'vhh';
  if (values.has('X')) return 'fusion';
  return 'other';
}

function dimensions(domain: DiagramNode['domain']): readonly [number, number] {
  if (domain.type === 'L') return [18, 12];
  if (domain.type === 'H') return [30, 16];
  if (domain.type === 'C') return [36, 28];
  return [domain.type === 'X' ? 86 : 78, domain.split === undefined ? 34 : 26];
}

export function diagramComments(domain: AbmlDomain): AbmlComment[] {
  return domain.commentGroups.flatMap(group => group.flatMap(comment => {
    if (comment.key === 'LENGTH') return [];
    if (comment.key !== 'NOTE') return [comment];
    const value = comment.value.split(';').filter(part => !part.trimStart().startsWith('@MultiAb:')).join(';').trim();
    return value ? [{ ...comment, value }] : [];
  }));
}

function wrap(value: string): string[] {
  const lines: string[] = [];
  for (const raw of value.split(/\r?\n/)) {
    let line = '';
    let width = 0;
    for (const char of raw) {
      const advance = (char.codePointAt(0) ?? 0) > 255 ? 14 : 8;
      if (width + advance > 256) {
        lines.push(line);
        line = '';
        width = 0;
      }
      line += char;
      width += advance;
    }
    lines.push(line);
  }
  return lines;
}

function lanePositions(count: number, links: readonly Map<number, number>[]): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  const positions = [...order];
  for (let pass = 0; pass < 6; pass++) {
    const scores = positions.map((position, i) => {
      let sum = position * 2;
      let weight = 2;
      for (const [partner, bonds] of links[i] ?? []) {
        sum += (positions[partner] ?? position) * bonds;
        weight += bonds;
      }
      return sum / weight;
    });
    order.sort((a, b) => (scores[a] ?? a) - (scores[b] ?? b) || a - b);
    order.forEach((chain, slot) => { positions[chain] = slot; });
  }
  return positions;
}

export function layoutAbml(molecule: AbmlMolecule, includeComments: boolean = true): DiagramLayout {
  const chains = molecule.chains.map(({ domains }, i) => ({ domains, i, role: roleOf(domains),
    glycanDomain: domains.some(({ type }) => type === 'CH4') ? 'CH3' : 'CH2' } as const));
  const hasGlycan = ({ type, modifiers }: DiagramNode['domain'], site: 'CH2' | 'CH3'): boolean => type === site && !modifiers.includes('!');
  const nodeIds = new Map<number, { key: string; chain: number }>();
  const keyOf = (chain: number, domain: number) => `c${chain}d${domain}`;
  for (const { domains, i } of chains) {
    domains.forEach(({ id }, j) => {
      if (id !== undefined && !nodeIds.has(id)) nodeIds.set(id, { key: keyOf(i, j), chain: i });
    });
  }
  const pairEndpoints = new Map<number, Map<number, string>>();
  for (const { domains, i } of chains) {
    domains.forEach(({ id, partners }, j) => {
      if (id === undefined) return;
      let endpoints = pairEndpoints.get(id);
      if (!endpoints) pairEndpoints.set(id, endpoints = new Map());
      for (const partner of partners) if (!endpoints.has(partner)) endpoints.set(partner, keyOf(i, j));
    });
  }
  const links = chains.map(() => new Map<number, number>());
  const edges: DiagramEdge[] = [];
  const interactions = new Map<string, DiagramEdge>();
  for (const { domains, i } of chains) {
    domains.forEach(({ id: source, partners, disulfides }, j) => {
      const from = keyOf(i, j);
      if (j) edges.push({ from: keyOf(i, j - 1), to: from, kind: 'backbone', disulfides: 0 });
      for (const [index, id] of partners.entries()) {
        const target = nodeIds.get(id);
        if (!target || id === source) continue;
        const start = source === undefined ? from : pairEndpoints.get(source)?.get(id) ?? from;
        const end = source === undefined ? target.key : pairEndpoints.get(id)?.get(source) ?? target.key;
        const ends = [start, end].sort();
        const key = ends.join(':');
        const count = disulfides[index] ?? 0;
        const prior = interactions.get(key);
        if (!prior || count > prior.disulfides) interactions.set(key, { from: start, to: end, kind: 'interaction', disulfides: count });
        if (i !== target.chain) {
          const left = links[i];
          const right = links[target.chain];
          left?.set(target.chain, (left.get(target.chain) ?? 0) + 1);
          right?.set(i, (right.get(i) ?? 0) + 1);
        }
      }
    });
  }
  edges.push(...interactions.values());

  const fc = chains.filter(({ role }) => role === 'fc');
  const first = fc[0];
  const second = fc[1];
  const shorts = chains.filter(({ i, role }) => role === 'light' || (role === 'fab' && fc.some(heavy => links[i]?.has(heavy.i))));
  const useFc = first !== undefined && second !== undefined && fc.length === 2 && fc.length + shorts.length === chains.length;
  const fcIndices = fc.map(({ domains }) => domains.findIndex(({ type }) => type === 'CH2'));
  const fcRow = Math.max(0, ...fcIndices);
  const slots = lanePositions(chains.length, links);
  const shortPositions = new Map<number, { side: number; lane: number; rows: number[] }>();
  if (useFc) {
    const preference = (i: number): number => (links[i]?.get(first.i) ?? 0) - (links[i]?.get(second.i) ?? 0);
    const ordered = [...shorts].sort((a, b) => preference(b.i) - preference(a.i) || a.i - b.i);
    const lanes: DiagramBox[][] = [[], []];
    for (const [index, { i, domains }] of ordered.entries()) {
      const score = preference(i);
      const side = score === 0 ? (index === 0 ? 0 : 1) : score > 0 ? 0 : 1;
      const heavy = side === 0 ? first : second;
      const heavyOffset = fcRow - (fcIndices[side] ?? 0);
      const paired = new Map<number, number>();
      for (const { from, to } of interactions.values()) {
        const shortKey = from.startsWith(`c${i}d`) ? from : to;
        const heavyKey = shortKey === from ? to : from;
        if (!shortKey.startsWith(`c${i}d`) || !heavyKey.startsWith(`c${heavy.i}d`)) continue;
        const j = Number(shortKey.split('d')[1]);
        const k = Number(heavyKey.split('d')[1]);
        const row = heavyOffset + k - (heavy.domains[k]?.type === 'H' ? 1 : 0);
        if (!paired.has(j)) paired.set(j, row);
      }
      const anchor = [...paired].sort(([a], [b]) => a - b)[0];
      const start = anchor ? anchor[1] - anchor[0] : Math.max(0, fcRow - 3);
      const rows: number[] = [];
      domains.forEach((_, j) => { rows.push(Math.max((rows[j - 1] ?? start - 1) + 1, paired.get(j) ?? start + j)); });
      const y = rows[0] ?? start;
      const height = (rows.at(-1) ?? start) - y + 1;
      const occupied = lanes[side] ?? [];
      let lane = 0;
      while (occupied.some(box => boxesOverlap(box, { x: lane, y, width: 1, height }))) lane++;
      occupied.push({ x: lane, y, width: 1, height });
      shortPositions.set(i, { side, lane, rows });
    }
  }

  const fcGlycanRows = new Set(fc.flatMap(({ domains, glycanDomain }, side) => domains.flatMap((domain, j) =>
    hasGlycan(domain, glycanDomain) ? [fcRow + j - (fcIndices[side] ?? 0)] : [])));
  // A lane next to a glycan needs more space than the nominal domain-only spacing.
  const pitch = !useFc && chains.some(({ domains, glycanDomain }) => domains.some(domain => hasGlycan(domain, glycanDomain)))
    ? LANE + Math.ceil(GLYCAN_REACH) : LANE;
  const rows = chains.flatMap(({ domains, i, role, glycanDomain }) => domains.map(({ span: _span, commentGroups: _comments, ...domain }, j) => {
    let cx = (slots[i] ?? i) * pitch;
    let fcInward: HorizontalDirection | undefined;
    let row = j;
    const short = shortPositions.get(i);
    if (useFc && role === 'fc') {
      const side = i === first.i ? 0 : 1;
      const offset = fcIndices[side] ?? 0;
      row = fcRow + j - offset;
      const arm = Math.min(54, Math.max(0, offset - j - 1) * 18);
      fcInward = side === 0 ? 1 : -1;
      // Widen both chains at the glycosylated Fc row so the two inward branches fit.
      cx = -fcInward * (46 + arm + (fcGlycanRows.has(row) ? Math.ceil(GLYCAN_REACH) : 0));
    } else if (short) {
      row = short.rows[j] ?? j;
      const arm = Math.min(54, Math.max(0, fcRow - row - 1) * 18);
      cx = (short.side === 0 ? -1 : 1) * (138 + arm + short.lane * LANE);
    }
    const [width, height] = dimensions(domain);
    return { key: keyOf(i, j), chain: i, index: j, role, domain, x: cx - width / 2, width, height, row,
      ...(fcInward ? { fcInward } : {}), ...(hasGlycan(domain, glycanDomain) ? { glycanDirection: fcInward ?? 1 } : {}) };
  }));
  const ordinaryRows = new Set(rows.filter(({ domain }) => domain.type !== 'L').map(({ row }) => row));
  const centers = new Map<number, number>();
  let previous: { row: number; height: number; center: number } | undefined;
  for (const row of [...new Set(rows.map(node => node.row))].sort((a, b) => a - b)) {
    const height = ordinaryRows.has(row) ? 34 : 12;
    let center = 0;
    if (previous) {
      const gap = height === 12 || previous.height === 12 ? 8 : 14;
      center = previous.center + (previous.height + height) / 2 + gap + (row - previous.row - 1) * ROW;
    }
    centers.set(row, center);
    previous = { row, height, center };
  }
  const nodes: DiagramNode[] = rows.map(({ row, ...node }) => ({ ...node, y: centers.get(row)! - node.height / 2 }));
  const left = nodes.reduce((min, node) => Math.min(min, node.x), Infinity);
  const top = nodes.reduce((min, node) => Math.min(min, node.y), Infinity);
  const placed = nodes.map((node) => ({ ...node, x: node.x - left + PAD, y: node.y - top + PAD }));
  const right = placed.reduce((max, node) => Math.max(max, node.x + node.width), PAD);
  const bottom = placed.reduce((max, node) => Math.max(max, node.y + node.height), PAD);
  const labels: DiagramLabel[] = [];
  let labelY = PAD;
  for (const node of includeComments ? placed : []) {
    const source = chains[node.chain]?.domains[node.index];
    if (!source) continue;
    const comments = diagramComments(source);
    if (!comments.length) continue;
    const name = `${node.chain + 1}.${node.index + 1} ${node.domain.type}`;
    const lines = [name, ...comments.flatMap(({ key, value }) => wrap(`${key}: ${value.trim()}`))];
    const height = 16 * lines.length + 12;
    labels.push({ node: node.key, lines, x: right + PAD, y: labelY, width: 284, height });
    labelY += height + 8;
  }
  return {
    scaffold: useFc ? 'fc-dimer' : 'lanes', nodes: placed, edges, labels,
    width: Math.ceil(right + PAD + (labels.length ? 284 + PAD : 0)),
    height: Math.ceil(Math.max(bottom + PAD, labels.length ? labelY + PAD : 0)),
  };
}

export function diagramNodeBoxes(node: DiagramNode, glycans: boolean = true): readonly DiagramBox[] {
  return glycans && node.glycanDirection !== undefined ? [node, attachedGlycan(node, node.glycanDirection).bounds] : [node];
}

export function checkDiagramGeometry(diagram: DiagramLayout): string[] {
  const issues: string[] = [];
  const boxes = [
    ...diagram.nodes.flatMap((node) => diagramNodeBoxes(node).map((box, index) => ({ key: index ? `glycan:${node.key}` : node.key, owner: node.key, box }))),
    ...diagram.labels.map((box) => ({ key: `label:${box.node}`, owner: undefined, box })),
  ];
  for (const [i, { key, owner, box: a }] of boxes.entries()) {
    if (!boxInside(a, diagram.width, diagram.height)) issues.push(`out-of-bounds:${key}`);
    for (const { key: other, owner: otherOwner, box: b } of boxes.slice(i + 1)) {
      if (owner !== undefined && owner === otherOwner) continue;
      if (boxesOverlap(a, b)) issues.push(`overlap:${key}:${other}`);
    }
  }
  return issues;
}
