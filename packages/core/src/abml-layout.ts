import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { visibleAbmlComments } from './abml-presets.js';
import { referenceDisulfides } from './reference-disulfides.js';

export interface DiagramBox { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export type ChainRole = 'fc' | 'light' | 'fab' | 'scfv' | 'vhh' | 'tcr' | 'fusion' | 'other';
export interface DiagramNode extends DiagramBox {
  readonly key: string;
  readonly chain: number;
  readonly index: number;
  readonly role: ChainRole;
  readonly domain: AbmlDomain;
}
export function domainAnchor(node: DiagramBox, edge: 'start' | 'end' | 'upper-hinge' | 'cys'): readonly [number, number] {
  const offset = { start: 0, end: node.height, 'upper-hinge': node.height + 11, cys: node.height + 11 };
  return [node.x + node.width / 2, node.y + offset[edge]];
}

export interface DiagramEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: 'backbone' | 'interaction';
  readonly disulfides: number;
  readonly reference?: true | 'Cys220' | 'Cys131';
  readonly lightSite?: { readonly position: number; readonly length: number };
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
const tcr = new Set(['VA', 'CA', 'VB', 'CB', 'VG', 'CG', 'VD', 'CD']);

function roleOf(domains: readonly AbmlDomain[]): ChainRole {
  const values = new Set(domains.map(({ type }) => type));
  if (values.has('CH2') && (values.has('CH3') || values.has('CH4'))) return 'fc';
  if (values.has('VH') && values.has('VL')) return 'scfv';
  if (values.has('VH') && (values.has('CH1') || values.has('CL'))) return 'fab';
  if (values.has('VL') && (values.has('CL') || values.has('CH1'))) return 'light';
  if (values.has('VHH')) return 'vhh';
  if ([...values].some((type) => tcr.has(type))) return 'tcr';
  if (values.has('X')) return 'fusion';
  return 'other';
}

function dimensions(domain: AbmlDomain): readonly [number, number] {
  const length = Number(domain.commentGroups.flat().find(({ key }) => key === 'LENGTH')?.value.trim());
  if (domain.type === 'L') return [22, Number.isFinite(length) ? Math.min(34, 14 + Math.max(0, length)) : 16];
  if (domain.type === 'H') return [30, 16];
  if (domain.type === 'C') return [36, 28];
  return [domain.type === 'X' ? 86 : 78, domain.split === undefined ? 34 : 26];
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
  const chains = molecule.chains.map(({ domains }, i) => ({ domains, i, role: roleOf(domains) }));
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
  for (const { heavy, other, count, fabSite, lightSite } of referenceDisulfides(molecule)) {
    const from = nodeIds.get(heavy)?.key;
    const to = nodeIds.get(other)?.key;
    if (from && to) interactions.set([from, to].sort().join(':'), {
      from, to, kind: 'interaction', disulfides: count, reference: fabSite ?? true, ...(lightSite ? { lightSite } : {}),
    });
  }
  edges.push(...interactions.values());

  const fc = chains.filter(({ role }) => role === 'fc');
  const lights = chains.filter(({ role }) => role === 'light');
  const first = fc[0];
  const second = fc[1];
  const useFc = first !== undefined && second !== undefined && fc.length === 2 && lights.length <= 2 && fc.length + lights.length === chains.length;
  const fcIndices = fc.map(({ domains }) => domains.findIndex(({ type }) => type === 'CH2'));
  const fcRow = Math.max(0, ...fcIndices);
  const slots = lanePositions(chains.length, links);
  const lightSides = new Map<number, number>();
  if (useFc) {
    const preference = (i: number) => (links[i]?.get(first.i) ?? 0) - (links[i]?.get(second.i) ?? 0);
    const ordered = [...lights].sort((a, b) => preference(b.i) - preference(a.i) || a.i - b.i);
    ordered.forEach(({ i }, index) => { lightSides.set(i, ordered.length === 1 && preference(i) < 0 ? 1 : index); });
  }

  const nodes: DiagramNode[] = [];
  for (const { domains, i, role } of chains) {
    domains.forEach((domain, j) => {
      let cx = (slots[i] ?? i) * LANE;
      let row = j;
      if (useFc && role === 'fc') {
        const side = i === first.i ? 0 : 1;
        const offset = fcIndices[side] ?? 0;
        row = fcRow + j - offset;
        const arm = Math.min(54, Math.max(0, offset - j - 1) * 18);
        cx = side === 0 ? -46 - arm : 46 + arm;
      } else if (useFc && role === 'light') {
        const side = lightSides.get(i) ?? 0;
        const level = Math.max(0, fcRow - 3);
        row = level + j;
        const arm = Math.min(54, Math.max(0, fcRow - row - 1) * 18);
        cx = (side === 0 ? -1 : 1) * (138 + arm);
      }
      const [width, height] = dimensions(domain);
      nodes.push({ key: keyOf(i, j), chain: i, index: j, role, domain, x: cx - width / 2, y: row * ROW - height / 2, width, height });
    });
  }
  const left = nodes.reduce((min, node) => Math.min(min, node.x), Infinity);
  const top = nodes.reduce((min, node) => Math.min(min, node.y), Infinity);
  const placed = nodes.map((node) => ({ ...node, x: node.x - left + PAD, y: node.y - top + PAD }));
  const right = placed.reduce((max, node) => Math.max(max, node.x + node.width), PAD);
  const bottom = placed.reduce((max, node) => Math.max(max, node.y + node.height), PAD);
  const labels: DiagramLabel[] = [];
  let labelY = PAD;
  for (const node of includeComments ? placed : []) {
    const comments = visibleAbmlComments(node.domain).filter(({ key }) => key !== 'LENGTH');
    if (!comments.length) continue;
    const name = `${node.chain + 1}.${node.index + 1} ${node.domain.type}`;
    const lines = [name, ...comments.flatMap(({ key, value }) => wrap(`${key}: ${value.trim()}`))];
    const height = 16 * lines.length + 12;
    labels.push({ node: node.key, lines, x: right + PAD, y: labelY, width: 284, height });
    labelY += height + 8;
  }
  return {
    scaffold: useFc ? 'fc-dimer' : 'lanes', nodes: placed, edges, labels,
    width: Math.ceil(Math.max(molecule.adc ? 240 : 0, right + PAD + (labels.length ? 284 + PAD : 0))),
    height: Math.ceil(Math.max(bottom + PAD, labels.length ? labelY + PAD : 0, molecule.adc ? 80 : 0) + (molecule.adc ? 28 : 0)),
  };
}

export function checkDiagramGeometry(diagram: DiagramLayout): string[] {
  const issues: string[] = [];
  const boxes = [...diagram.nodes.map((node) => [node.key, node] as const), ...diagram.labels.map((label) => [`label:${label.node}`, label] as const)];
  for (const [i, [key, a]] of boxes.entries()) {
    if (![a.x, a.y, a.width, a.height].every(Number.isFinite) || a.x < 0 || a.y < 0 || a.x + a.width > diagram.width || a.y + a.height > diagram.height) issues.push(`out-of-bounds:${key}`);
    for (let j = i + 1; j < boxes.length; j++) {
      const item = boxes[j];
      if (!item) continue;
      const [other, b] = item;
      if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) issues.push(`overlap:${key}:${other}`);
    }
  }
  return issues;
}
