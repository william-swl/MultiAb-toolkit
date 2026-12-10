import type { AbmlComment, AbmlDomain, AbmlMolecule } from './abml-model.js';
import { visibleAbmlComments } from './abml-presets.js';
import { attachedGlycan, boxInside, boxesOverlap, GLYCAN_REACH } from './abml-geometry.js';
import type { DiagramBox, HorizontalDirection } from './abml-geometry.js';
import { assembleChains } from './chain-sequences.js';
import type { DomainAnnotationBinding } from './domain-annotations.js';
import { fcN297Site } from './sequence-liabilities.js';

export type { DiagramBox } from './abml-geometry.js';
export type ChainRole = 'fc' | 'light' | 'fab' | 'scfv' | 'vhh' | 'fusion' | 'other';
export interface DiagramNode extends DiagramBox {
  readonly key: string;
  readonly chain: number;
  readonly index: number;
  readonly role: ChainRole;
  readonly fcInward?: HorizontalDirection;
  readonly glycanDirection?: HorizontalDirection;
  readonly glycanAtN297?: true;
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
  readonly x?: number;
  readonly y?: number;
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
const LINKER_HEIGHT = 12;

interface RowPlacement {
  readonly row: number;
  readonly floating?: { readonly index: number; readonly count: number };
}

function linkerEnd(domains: readonly AbmlDomain[], start: number): number {
  const previous = domains[start - 1];
  if (!previous || previous.type === 'L' || domains[start]?.type !== 'L') return start;
  let end = start + 1;
  while (domains[end]?.type === 'L') end++;
  return end < domains.length ? end : start;
}

function floatLinkers(placements: RowPlacement[], start: number, end: number, row: number): void {
  const count = end - start;
  for (let index = 0; index < count; index++) placements.push({ row, floating: { index, count } });
}

const keyOf = (chain: number, domain: number): string => `c${chain}d${domain}`;

function unpairedCrossMabEnd(short: readonly AbmlDomain[], long: readonly AbmlDomain[]): number | undefined {
  if (short[0]?.type !== 'VL' || long[0]?.type !== 'VH' || long[1]?.type !== 'CL') return undefined;
  const end = linkerEnd(short, 1);
  return end > 1 && short[end]?.type === 'CH1' ? end : undefined;
}

function roleOf(domains: readonly AbmlDomain[]): ChainRole {
  const values = new Set(domains.map(({ type }) => type));
  if (values.has('CH2') && (values.has('CH3') || values.has('CH4'))) return 'fc';
  if (values.has('CL') && values.has('VL') && !values.has('CH1')) return 'light';
  if (values.has('VH') && values.has('VL')) return 'scfv';
  if (values.has('VH') && (values.has('CH1') || values.has('CL'))) return 'fab';
  if (values.has('VL') && (values.has('CL') || values.has('CH1'))) return 'light';
  if (values.has('VHH')) return 'vhh';
  if (values.has('X')) return 'fusion';
  return 'other';
}

function dimensions(domain: DiagramNode['domain']): readonly [number, number] {
  if (domain.type === 'L') return [18, LINKER_HEIGHT];
  if (domain.type === 'H') return [30, 16];
  if (domain.type === 'C') return [36, 28];
  return [domain.type === 'X' ? 86 : 78, domain.split === undefined ? 34 : 26];
}

export function diagramComments(domain: AbmlDomain): AbmlComment[] {
  return visibleAbmlComments(domain, { hideManagedPresets: true }).flatMap(({ key, value: text, span }) => {
    const comment = { key, value: text, span };
    if (comment.key === 'LENGTH') return [];
    if (comment.key !== 'NOTE') return [comment];
    const value = comment.value.split(';').filter(part => !/^\s*@MultiAb:/i.test(part)).join(';').trim();
    return value ? [{ ...comment, value }] : [];
  });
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

function fabFusionDelay(domains: readonly AbmlDomain[], key: string, partners: ReadonlyMap<string, string[]>,
  chains: readonly { readonly domains: readonly AbmlDomain[] }[]): number {
  const [variable, constant] = domains;
  if (!variable || !constant) return 0;
  const peers = partners.get(key);
  if (peers?.length !== 1) return 0;
  const partner = peers[0]!;
  const fusion = /^c(\d+)d2$/.exec(partner);
  if (!fusion || partners.get(partner)?.length !== 1) return 0;
  const [prefix, linker, other, otherConstant] = chains[Number(fusion[1])]?.domains ?? [];
  if (!prefix || !linker || !other || !otherConstant || linker.type !== 'L' || !['VH', 'VHH'].includes(prefix.type)) return 0;
  const variables = [variable.type, other.type].sort().join(':');
  const constants = [constant.type, otherConstant.type].sort().join(':');
  return variables === 'VH:VL' && constants === 'CH1:CL' ? 2 : 0;
}

function genericRows(chains: readonly { readonly domains: readonly AbmlDomain[]; readonly i: number }[],
  interactions: Iterable<DiagramEdge>): RowPlacement[][] {
  const partners = new Map<string, string[]>();
  for (const { from, to } of interactions) {
    for (const [key, partner] of [[from, to], [to, from]] as const) {
      const current = partners.get(key);
      if (current) current.push(partner);
      else partners.set(key, [partner]);
    }
  }
  if (chains.length === 2 && partners.size === 0) {
    for (const { i, domains } of chains) {
      const other = chains[1 - i]!;
      if (other.domains.length !== 2) continue;
      const end = unpairedCrossMabEnd(domains, other.domains);
      if (end !== undefined) partners.set(keyOf(i, end), [keyOf(other.i, 1)]);
    }
  }
  const placements = chains.map((): RowPlacement[] => []);
  let active = chains.filter(({ domains }) => domains.length).map(chain => ({
    ...chain,
    positions: placements[chain.i]!,
    delay: fabFusionDelay(chain.domains, keyOf(chain.i, 0), partners, chains),
  }));
  for (let row = 0; active.length; row++) {
    // An ordinary domain already due on this row can anchor a paired linker run.
    const ready = new Set(active.flatMap(({ i, domains, positions, delay }) =>
      row < delay || domains[positions.length]?.type === 'L' ? [] : [keyOf(i, positions.length)]));
    for (const { i, domains, positions, delay } of active) {
      if (row < delay) continue;
      const start = positions.length;
      const end = linkerEnd(domains, start);
      if (end > start && partners.get(keyOf(i, end))?.some(partner => ready.has(partner))) {
        floatLinkers(positions, start, end, row - 1);
      }
      positions.push({ row });
    }
    active = active.filter(({ domains, positions }) => positions.length < domains.length);
  }
  return placements;
}

function fcTailArms(domains: readonly AbmlDomain[], fcIndex: number): readonly number[] {
  let fcEnd = fcIndex;
  while (fcEnd + 1 < domains.length && (domains[fcEnd + 1]!.type === 'CH3' || domains[fcEnd + 1]!.type === 'CH4')) fcEnd++;
  if (!domains.slice(fcEnd + 1).some(({ type }) => type === 'VH' || type === 'VL' || type === 'VHH')) return domains.map(() => 0);
  const arms = domains.map(() => 0);
  let step = 0;
  for (let j = fcEnd + 1; j < domains.length; j++) {
    if (domains[j]!.type !== 'L') {
      step++;
      arms[j] = Math.min(108, step * 36);
    }
  }
  for (let j = fcEnd + 1; j < domains.length; j++) {
    if (domains[j]!.type !== 'L') continue;
    const prev = j > fcEnd + 1 ? arms[j - 1]! : 0;
    const next = arms.slice(j + 1).find((_value, offset) => domains[j + 1 + offset]!.type !== 'L') ?? prev;
    arms[j] = (prev + next) / 2;
  }
  return arms;
}

export function layoutAbml(molecule: AbmlMolecule, includeComments: boolean = true,
  bindings?: ReadonlyMap<number, DomainAnnotationBinding>): DiagramLayout {
  const chains = molecule.chains.map(({ domains }, i) => ({ domains, i, role: roleOf(domains),
    glycanDomain: domains.some(({ type }) => type === 'CH4') ? 'CH3' : 'CH2' } as const));
  const glycanEvidence = chains.some(({ glycanDomain, domains }) => glycanDomain === 'CH2' && domains.some(({ type }) => type === 'CH2'))
    ? assembleChains(molecule, bindings).map(({ segments }) => segments.map(segment =>
      segment.origin === 'aseq' || segment.changes.length ? fcN297Site(segment) : undefined))
    : [];
  const hasGlycan = ({ type, modifiers }: DiagramNode['domain'], site: 'CH2' | 'CH3', chain: number, index: number): boolean =>
    type === site && !modifiers.includes('!') && (site !== 'CH2' || glycanEvidence[chain]?.[index]?.present !== false);
  const nodeIds = new Map<number, { key: string; chain: number }>();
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
  const fcTails = fc.map(({ domains }, side) => fcTailArms(domains, fcIndices[side] ?? 0));
  const fcTailByRow = fc.map(({ domains }, side) => new Map(domains.flatMap((domain, j) => {
    const reach = fcTails[side]?.[j] ?? 0;
    return domain.type !== 'L' && reach > 0 ? [[fcRow + j - (fcIndices[side] ?? 0), reach] as const] : [];
  })));
  const slots = lanePositions(chains.length, links);
  const glycanRows = fc.map(({ domains, glycanDomain, i }, side) => new Set(domains.flatMap((domain, j) =>
    hasGlycan(domain, glycanDomain, i, j) ? [fcRow + j - (fcIndices[side] ?? 0)] : [])));
  const laneRows = useFc ? [] : genericRows(chains, interactions.values());
  const shortPositions = new Map<number, { side: number; offset: number; rows: RowPlacement[] }>();
  if (useFc) {
    const preference = (i: number): number => (links[i]?.get(first.i) ?? 0) - (links[i]?.get(second.i) ?? 0);
    const ordered = [...shorts].sort((a, b) => preference(b.i) - preference(a.i) || a.i - b.i);
    const lanes: DiagramBox[][] = [[], []];
    let unpaired = 0;
    for (const { i, domains } of ordered) {
      const score = preference(i);
      const side = score === 0 ? unpaired++ % 2 : score > 0 ? 0 : 1;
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
      // A bare CrossMab topology can use the same rows without adding a bond.
      if (!links[i]?.size) {
        const end = unpairedCrossMabEnd(domains, heavy.domains);
        if (end !== undefined) {
          paired.set(0, heavyOffset);
          paired.set(end, heavyOffset + 1);
        }
      }
      const anchor = [...paired].sort(([a], [b]) => a - b)[0];
      const start = anchor ? anchor[1] - anchor[0] : Math.max(0, fcRow - 3);
      const rows: RowPlacement[] = [];
      let row = start;
      for (let j = 0; j < domains.length; j++) {
        const end = linkerEnd(domains, j);
        if (end > j && paired.get(end) === row) {
          floatLinkers(rows, j, end, row - 1);
          j = end;
        }
        row = Math.max(row, paired.get(j) ?? row);
        rows.push({ row });
        row++;
      }
      const y = rows[0]?.row ?? start;
      const height = row - y;
      const occupied = lanes[side]!;
      const glycanClearance = rows.some(({ row, floating }) => !floating && glycanRows[side]?.has(row)) ? Math.ceil(GLYCAN_REACH) : 0;
      const tailClearance = Math.max(0, ...rows.map(({ row, floating }) => floating ? 0 : fcTailByRow[side]?.get(row) ?? 0));
      const clearance = Math.max(glycanClearance, tailClearance);
      const width = Math.max(...domains.map(domain => dimensions(domain)[0]));
      let offset = clearance;
      while (occupied.some(box => boxesOverlap(box, { x: offset - width / 2, y, width, height }))) offset += LANE;
      occupied.push({ x: offset - width / 2, y, width, height });
      shortPositions.set(i, { side, offset, rows });
    }
  }

  // A lane next to a glycan needs more space than the nominal domain-only spacing.
  const pitch = !useFc && chains.some(({ domains, glycanDomain, i }) => domains.some((domain, j) => hasGlycan(domain, glycanDomain, i, j)))
    ? LANE + Math.ceil(GLYCAN_REACH) : LANE;
  const rows = chains.flatMap(({ domains, i, role, glycanDomain }) => domains.map(({ span: _span, commentGroups: _comments, ...domain }, j) => {
    let cx = (slots[i] ?? i) * pitch;
    let fcInward: HorizontalDirection | undefined;
    const short = shortPositions.get(i);
    const placement = short?.rows[j] ?? laneRows[i]?.[j];
    let row = placement?.row ?? j;
    if (useFc && role === 'fc') {
      const side = i === first.i ? 0 : 1;
      const offset = fcIndices[side] ?? 0;
      row = fcRow + j - offset;
      const arm = Math.min(54, Math.max(0, offset - j - 1) * 18) + (fcTails[side]?.[j] ?? 0);
      fcInward = side === 0 ? 1 : -1;
      cx = -fcInward * (46 + arm);
    } else if (short) {
      const arm = Math.min(54, Math.max(0, fcRow - row - 1) * 18);
      cx = (short.side === 0 ? -1 : 1) * (138 + arm + short.offset);
    }
    const [width, height] = dimensions(domain);
    const glycanDirection: HorizontalDirection = fcInward === 1 ? -1 : 1;
    return { key: keyOf(i, j), chain: i, index: j, role, domain, x: cx - width / 2, width, height, row, floating: placement?.floating,
      ...(fcInward ? { fcInward } : {}),
      ...(hasGlycan(domain, glycanDomain, i, j) ? { glycanDirection,
        ...(glycanEvidence[i]?.[j]?.present ? { glycanAtN297: true as const } : {}) } : {}) };
  }));
  const occupiedRows = new Set<number>();
  const ordinaryRows = new Set<number>();
  const floatingGaps = new Map<number, number>();
  for (const { domain, row, floating } of rows) {
    if (floating) {
      floatingGaps.set(row, Math.max(floatingGaps.get(row) ?? 0, floating.count * LINKER_HEIGHT + 10));
    } else {
      occupiedRows.add(row);
      if (domain.type !== 'L') ordinaryRows.add(row);
    }
  }
  const centers = new Map<number, number>();
  let previous: { row: number; height: number; center: number } | undefined;
  for (const row of [...occupiedRows].sort((a, b) => a - b)) {
    const height = ordinaryRows.has(row) ? 34 : LINKER_HEIGHT;
    let center = 0;
    if (previous) {
      const gap = floatingGaps.get(previous.row) ?? (height === LINKER_HEIGHT || previous.height === LINKER_HEIGHT ? 8 : 14);
      center = previous.center + (previous.height + height) / 2 + gap + (row - previous.row - 1) * ROW;
    }
    centers.set(row, center);
    previous = { row, height, center };
  }
  const nodes: DiagramNode[] = rows.map(({ row, floating, ...node }) => {
    let center = centers.get(row)!;
    if (floating) {
      const domains = chains[node.chain]!.domains;
      const before = dimensions(domains[node.index - floating.index - 1]!)[1];
      const after = dimensions(domains[node.index - floating.index + floating.count]!)[1];
      center = (center + before / 2 + centers.get(row + 1)! - after / 2) / 2
        + (floating.index - (floating.count - 1) / 2) * LINKER_HEIGHT;
    }
    return { ...node, y: center - node.height / 2 };
  });
  const left = nodes.flatMap(node => diagramNodeBoxes(node)).reduce((min, box) => Math.min(min, box.x), Infinity);
  const top = nodes.reduce((min, node) => Math.min(min, node.y), Infinity);
  const placed = nodes.map((node) => ({ ...node, x: node.x - left + PAD, y: node.y - top + PAD }));
  const right = placed.flatMap(node => diagramNodeBoxes(node)).reduce((max, box) => Math.max(max, box.x + box.width), PAD);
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
    ...diagram.nodes.filter(node => node.domain.type !== 'L').flatMap((node) => diagramNodeBoxes(node).map((box, index) => ({ key: index ? `glycan:${node.key}` : node.key, owner: node.key, box }))),
    ...diagram.labels.map((box) => ({ key: `label:${box.node}`, owner: undefined, box })),
  ];
  for (const [i, { key, owner, box: a }] of boxes.entries()) {
    if (!boxInside({ ...a, x: a.x - (diagram.x ?? 0), y: a.y - (diagram.y ?? 0) }, diagram.width, diagram.height)) issues.push(`out-of-bounds:${key}`);
    for (const { key: other, owner: otherOwner, box: b } of boxes.slice(i + 1)) {
      if (owner !== undefined && owner === otherOwner) continue;
      if (boxesOverlap(a, b)) issues.push(`overlap:${key}:${other}`);
    }
  }
  return issues;
}
