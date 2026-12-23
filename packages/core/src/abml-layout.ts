import type { AbmlComment, AbmlDomain, AbmlMolecule } from './abml-model.js';
import { visibleAbmlComments } from './abml-presets.js';
import { attachedGlycan, KNOB_REACH, boxInside, boxesOverlap, GLYCAN_REACH } from './abml-geometry.js';
import type { DiagramBox, HorizontalDirection } from './abml-geometry.js';
import { assembleChains } from './chain-sequences.js';
import type { DomainAnnotationBinding } from './domain-annotations.js';
import { isNonIggConstant } from './sequence-metadata.js';
import { fcN297Site, n297Sequon } from './fc-sequence.js';

export type { DiagramBox } from './abml-geometry.js';
export type ChainRole = 'fc' | 'light' | 'fab' | 'scfv' | 'vhh' | 'fusion' | 'other';
export interface DiagramNode extends DiagramBox {
  readonly key: string;
  readonly chain: number;
  readonly index: number;
  readonly angle?: number;
  readonly loop?: true;
  readonly scfab?: true;
  readonly outerLoop?: HorizontalDirection;
  readonly role: ChainRole;
  readonly fcInward?: HorizontalDirection;
  readonly glycanDirection?: HorizontalDirection;
  readonly glycanAtN297?: true;
  readonly domain: Omit<AbmlDomain, 'span' | 'commentGroups'>;
}
export function domainAnchor(node: DiagramBox & { angle?: number }, edge: 'start' | 'end' | 'upper-hinge'): readonly [number, number] {
  const offset = edge === 'start' ? -node.height / 2 : node.height / 2 + (edge === 'upper-hinge' ? 24 : 0);
  const radians = (node.angle ?? 0) * Math.PI / 180;
  return [node.x + node.width / 2 - offset * Math.sin(radians), node.y + node.height / 2 + offset * Math.cos(radians)];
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

const LANE = 108;
const ROW = 124;
const FC_WIDTH = 78;
const ARM_ANGLE = 28;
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
const nodeAddress = (key: string) => key.slice(1).split('d').map(Number) as [chain: number, index: number];

interface LayoutChain {
  readonly i: number;
  readonly domains: readonly AbmlDomain[];
  readonly role: ChainRole;
  readonly glycanDomain: 'CH2' | 'CH3';
}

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
  if (domain.type === 'H') return [28, 66];
  if (domain.type === 'C') return [36, 28];
  if (domain.split === undefined) {
    if (domain.type === 'CH2' || domain.type === 'CH3') return [FC_WIDTH, domain.type === 'CH3' && domain.modifiers.some(m => m === '>' || m === '@') ? 124 : 108];
    if (['VH', 'VL', 'VHH', 'CH1', 'CL'].includes(domain.type)) return [70, 108];
  }
  return [domain.type === 'X' ? 86 : 78, domain.split === undefined ? 34 : 26];
}

export function diagramComments(domain: AbmlDomain): AbmlComment[] {
  return visibleAbmlComments(domain, { hideManagedPresets: true }).flatMap(({ key, value, span }) =>
    key === 'LENGTH' ? [] : [{ key, value, span }]);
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

function interactionPartners(interactions: Iterable<DiagramEdge>): Map<string, string[]> {
  const partners = new Map<string, string[]>();
  for (const { from, to } of interactions) {
    for (const [key, partner] of [[from, to], [to, from]] as const) {
      const current = partners.get(key);
      if (current) current.push(partner);
      else partners.set(key, [partner]);
    }
  }
  return partners;
}

function genericRows(chains: readonly LayoutChain[], partners: Map<string, string[]>): RowPlacement[][] {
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
      if (pairedDiabodyAt(domains, positions.length)) {
        positions.push(...diabodyRows(row));
        continue;
      }
      if (pairedScfabAt(domains, positions.length)) positions.push({ row }, { row: row + 1 }, { row });
      positions.push({ row });
    }
    active = active.filter(({ domains, positions }) => positions.length < domains.length);
  }
  return placements;
}

function pairedFcRows(chain: LayoutChain, shorts: ReadonlySet<number>, partners: ReadonlyMap<string, string[]>): RowPlacement[] {
  const rows: RowPlacement[] = [];
  for (let index = 0, row = 0; index < chain.domains.length; index++, row++) {
    const end = linkerEnd(chain.domains, index);
    const after = partners.get(keyOf(chain.i, end)) ?? [];
    if (end > index && partners.get(keyOf(chain.i, index - 1))?.some(key => {
      const [other, previous] = nodeAddress(key);
      return shorts.has(other) && after.includes(keyOf(other, previous + 1));
    })) {
      floatLinkers(rows, index, end, row - 1);
      index = end;
    }
    if (pairedDiabodyAt(chain.domains, index)) {
      rows.push(...diabodyRows(row));
      index += 5;
      continue;
    }
    if (pairedScfabAt(chain.domains, index)) {
      rows.push({ row }, { row: row + 1 }, { row });
      index += 3;
    }
    rows.push({ row });
  }
  return rows;
}

function groupConnectedChains(indices: readonly number[], links: readonly Map<number, number>[]): number[][] {
  const remaining = new Set(indices);
  const groups: number[][] = [];
  for (const first of indices) {
    if (!remaining.delete(first)) continue;
    const group = [first];
    for (const chain of group) for (const peer of links[chain]?.keys() ?? []) {
      if (remaining.delete(peer)) group.push(peer);
    }
    groups.push(group.sort((a, b) => a - b));
  }
  return groups;
}

function arrangeHingeDimers(slots: number[], chains: readonly LayoutChain[], links: readonly Map<number, number>[],
  interactions: Iterable<DiagramEdge>): Map<number, HorizontalDirection> {
  const inward = new Map<number, HorizontalDirection>();
  const seen = new Set<number>();
  for (const { from, to, disulfides } of interactions) {
    const [first, i] = nodeAddress(from);
    const [second, j] = nodeAddress(to);
    const a = chains[first], b = chains[second];
    if (!disulfides || first === second || seen.has(first) || seen.has(second)
        || !a || !b || a.domains[i]?.type !== 'H' || b.domains[j]?.type !== 'H') continue;
    const [left, right] = first < second ? [first, second] : [second, first];
    inward.set(left, 1);
    inward.set(right, -1);
    const lights = (heavy: number, partner: number): number[] => [...links[heavy]!.keys()]
      .filter(index => chains[index]?.role === 'light' && !links[index]?.has(partner)).sort((a, b) => a - b);
    const order = [...lights(left, right), left, right, ...lights(right, left)];
    const available = order.map(index => slots[index]!).sort((a, b) => a - b);
    order.forEach((index, place) => { slots[index] = available[place]!; seen.add(index); });
  }
  return inward;
}

// Approved prototype (.specs/prototype/editor-antibody.svg): a C-terminal variable domain steps
// outward from the CH3 axis by 0.8 CH3 widths; a scFv keeps its VH–VL pair 104 apart as one group.
const FUSION_OFFSET = 64;
const SCFV_SPAN = 104;

const SCFAB_SPAN = 92;

function pairedScfabAt(domains: readonly AbmlDomain[], i: number): boolean {
  if (domains[i + 2]?.type !== 'L') return false;
  function paired(j: number, types: string) {
    const a = domains[j], b = domains[j + 3];
    return a?.id !== undefined && b?.id !== undefined && a.id !== b.id
      && [a.type, b.type].sort().join(':') === types && a.partners.includes(b.id) && b.partners.includes(a.id);
  }
  return paired(i, 'VH:VL') && paired(i + 1, 'CH1:CL');
}

function pairedDiabodyAt(domains: readonly AbmlDomain[], i: number): boolean {
  const a = domains[i], b = domains[i + 6];
  return a?.id !== undefined && b?.id !== undefined && a.id !== b.id
    && domains[i + 1]?.type === 'L' && domains[i + 5]?.type === 'L'
    && [a.type, b.type].sort().join(':') === 'VH:VL'
    && a.partners.includes(b.id) && b.partners.includes(a.id) && pairedScfvAt(domains, i + 2);
}

// The seventh domain follows on the next row, beside the first.
function diabodyRows(row: number): RowPlacement[] {
  return [{ row: row + 1 }, { row }, { row }, { row }, { row }, { row }];
}

function pairedScfvAt(domains: readonly AbmlDomain[], i: number): boolean {
  const a = domains[i], b = domains[i + 2];
  return a?.id !== undefined && b?.id !== undefined && domains[i + 1]?.type === 'L'
    && ((a.type === 'VH' && b.type === 'VL') || (a.type === 'VL' && b.type === 'VH'))
    && a.partners.length === 1 && a.partners[0] === b.id && b.partners.length === 1 && b.partners[0] === a.id;
}

function fcTailArms(chain: LayoutChain, fcIndex: number, partners: ReadonlyMap<string, string[]>): readonly number[] {
  const { domains, i } = chain;
  const externalFab = (j: number) => (partners.get(keyOf(i, j)) ?? []).some(key => {
    const [other, k] = nodeAddress(key);
    return other !== i && partners.get(keyOf(i, j + 1))?.includes(keyOf(other, k + 1));
  });
  let fcEnd = fcIndex;
  while (fcEnd + 1 < domains.length && (domains[fcEnd + 1]!.type === 'CH3' || domains[fcEnd + 1]!.type === 'CH4')) fcEnd++;
  if (!domains.slice(fcEnd + 1).some(({ type }) => type === 'VH' || type === 'VL' || type === 'VHH')) return domains.map(() => 0);
  const arms = domains.map(() => 0);
  const tail = domains.map((domain, j) => j > fcEnd && domain.type !== 'L' ? j : -1).filter(j => j >= 0);
  let offset = 0;
  for (let n = 0; n < tail.length; n++) {
    const j = tail[n]!;
    if (pairedDiabodyAt(domains, j)) {
      arms[j] = arms[j + 2] = FUSION_OFFSET;
      offset = arms[j + 4] = arms[j + 6] = FUSION_OFFSET + SCFV_SPAN;
      n += 3;
    } else if (pairedScfabAt(domains, j)) {
      arms[j] = arms[j + 1] = FUSION_OFFSET;
      offset = arms[j + 3] = arms[j + 4] = FUSION_OFFSET + SCFAB_SPAN;
      n += 3;
    } else if (['VH', 'VL'].includes(domains[j]!.type) && ['CH1', 'CL'].includes(domains[j+1]?.type ?? '') && externalFab(j)) {
      offset = arms[j] = arms[j + 1] = FUSION_OFFSET;
      n++;
    } else if (pairedScfvAt(domains, j)) {
      arms[j] = FUSION_OFFSET;
      offset = arms[j + 2] = FUSION_OFFSET + SCFV_SPAN;
      n++;
    } else {
      if (offset < FUSION_OFFSET + SCFV_SPAN) offset = tail.length === 1 ? FUSION_OFFSET : Math.min(108, offset + 36);
      arms[j] = offset;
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
  const isDimer = (c: AbmlMolecule['chains'][number]) => c.domains.some(d => d.type === 'CH3' || d.type === 'CH4');
  // Paired light chains follow their heavy chain; a detached constant chain voids the two-chain KiH reading.
  const detached = molecule.chains.some(c => !isDimer(c) && c.domains.some(d => /^(CH[1-5S]|CL)$/.test(d.type))
    && c.domains.every(d => d.partners.length === 0));
  return layoutGroup(molecule, includeComments, molecule.chains.filter(isDimer).length === 2 && !detached, bindings);
}

function layoutGroup(molecule: AbmlMolecule, includeComments: boolean, allowKih: boolean,
  bindings?: ReadonlyMap<number, DomainAnnotationBinding>): DiagramLayout {
  const chains: LayoutChain[] = molecule.chains.map(({ domains }, i) => ({ domains, i, role: roleOf(domains),
    glycanDomain: domains.some(({ type }) => type === 'CH4') ? 'CH3' : 'CH2' } as const));
  const glycanEvidence = chains.some(({ glycanDomain, domains }) => glycanDomain === 'CH2' && domains.some(({ type }) => type === 'CH2'))
    ? assembleChains(molecule, bindings).map(({ segments }) => segments.map(segment => {
      const { domain } = segment;
      if (domain.split === undefined) return segment.origin === 'aseq' || segment.changes.length ? fcN297Site(segment) : undefined;
      if (domain.type !== 'CH2' || domain.id === undefined) return undefined;
      const parts = segments.filter(part => part.domain.id === domain.id);
      const site = bindings?.get(domain.id)?.eu?.residues.find(row => row.eu === 297 && row.reference === 'N');
      if (!site || !segment.sequence) return undefined;
      let start = 0;
      let sequence = '';
      for (const part of parts.sort((a, b) => a.domain.split! - b.domain.split!)) {
        if (!part.sequence || part.length !== part.sequence.length) return undefined;
        if (part.domain.split! < domain.split!) start += part.length;
        sequence += part.sequence;
      }
      if (site.domain_position <= start || site.domain_position > start + segment.sequence.length) return { present: false };
      return n297Sequon(sequence, site.domain_position) ?? { present: false };
    }))
    : [];
  const hasGlycan = (domain: DiagramNode['domain'], site: 'CH2' | 'CH3', chain: number, index: number): boolean =>
    domain.type === site && (site !== 'CH2' || !isNonIggConstant(domain)) && !domain.modifiers.includes('!')
    && (site === 'CH2' ? glycanEvidence[chain]?.[index]?.present : undefined) !== false
    && (domain.split === undefined || domain.split === 1 || !!glycanEvidence[chain]?.[index]?.present);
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

  const joint = (chain: LayoutChain, flag: '>' | '@') => chain.domains.some(d => d.type === 'CH3' && d.modifiers.includes(flag));
  const knob = chains.find(c => joint(c, '>'));
  const hole = chains.find(c => joint(c, '@'));
  const kih = allowKih && knob && hole && knob !== hole && !joint(knob, '@') && !joint(hole, '>');
  const fc = chains.filter(({ role }) => role === 'fc');
  if (kih && fc[0] === hole) fc.reverse();
  const first = fc[0];
  const second = fc[1];
  const useFc = first !== undefined && second !== undefined && fc.length === 2
    && (links[first.i]?.has(second.i) || [first, second].every(({ domains }) => domains.every(({ type, id }) =>
      id === undefined || !['H', 'CH2', 'CH3', 'CH4', 'CHS'].includes(type))));
  const shorts = chains.filter(({ i, role, domains }) =>
    role !== 'fc' && (fc.some(heavy => links[i]?.has(heavy.i))
      || (role === 'light' && !links[i]?.size && fc.some(heavy =>
        unpairedCrossMabEnd(domains, heavy.domains) !== undefined
        || (domains[0]?.type === 'VL' && domains[1]?.type === 'CL' && heavy.domains[0]?.type === 'VH'
          && heavy.domains[1]?.type === 'CH1' && !links[heavy.i]?.size)))));
  const indices = chains.map(({ i }) => i);
  if (useFc) {
    const primary = new Set([first.i, second.i, ...shorts.map(({ i }) => i)]);
    const detached = indices.filter(i => !primary.has(i));
    if (detached.length) return combineLayouts(molecule, [indices.filter(i => primary.has(i)),
      ...groupConnectedChains(detached, links)], edges, includeComments, allowKih, bindings);
  } else if (fc.length > 2) {
    const groups = groupConnectedChains(indices, links);
    if (groups.length > 1 && groups.some(group => group.filter(i => chains[i]?.role === 'fc').length === 2)) {
      return combineLayouts(molecule, groups, edges, includeComments, allowKih, bindings);
    }
  }

  const partners = interactionPartners(interactions.values());
  const shortIds = new Set(shorts.map(({ i }) => i));
  const heavyRows = fc.map(chain => pairedFcRows(chain, shortIds, partners));
  const fcIndices = fc.map(({ domains }) => domains.findIndex(({ type }) => type === 'CH2'));
  const fcStarts = fcIndices.map((index, side) => heavyRows[side]![index]!.row);
  const fcRow = Math.max(0, ...fcStarts);
  const alignedRow = (side: number, index: number) => fcRow - fcStarts[side]! + heavyRows[side]![index]!.row;
  const fcTails = fc.map((chain, side) => fcTailArms(chain, fcIndices[side]!, partners));
  const fcTailByRow = fc.map(({ domains }, side) => new Map(domains.flatMap((domain, j) => {
    const reach = fcTails[side]?.[j] ?? 0;
    return domain.type !== 'L' && reach > 0 ? [[alignedRow(side, j), reach] as const] : [];
  })));
  const inwardScfv = new Set<string>();
  const armWidths = fc.map(({ domains, i }, side) => new Set(domains.flatMap((_, j) => {
    if (j >= fcIndices[side]! || !pairedScfvAt(domains, j)) return [];
    const constant = domains[j + 3];
    const opposite = constant?.type === 'CH1' ? 'CL' : constant?.type === 'CL' ? 'CH1' : undefined;
    if (opposite && partners.get(keyOf(i, j + 3))?.some(key => {
      const [other, k] = nodeAddress(key);
      const short = chains[other]!.domains;
      return shortIds.has(other) && k >= 3 && short[k]?.type === opposite && pairedScfvAt(short, k - 3);
    })) {
      inwardScfv.add(keyOf(i, j));
      return [];
    }
    return [alignedRow(side, j + 2)];
  })));
  const slots = lanePositions(chains.length, links);
  const inward = useFc ? new Map<number, HorizontalDirection>() : arrangeHingeDimers(slots, chains, links, interactions.values());
  if (!useFc && kih && slots[knob.i]! > slots[hole.i]!) {
    [slots[knob.i], slots[hole.i]] = [slots[hole.i]!, slots[knob.i]!];
  }
  if (!useFc && kih) {
    inward.set(knob.i, 1);
    inward.set(hole.i, -1);
  }
  const glycanRows = fc.map(({ domains, glycanDomain, i }, side) => new Set(domains.flatMap((domain, j) =>
    hasGlycan(domain, glycanDomain, i, j) ? [alignedRow(side, j)] : [])));
  const laneRows = useFc ? [] : genericRows(chains, partners);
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
      const heavyOffset = alignedRow(side, 0);
      const paired = new Map<number, number>();
      for (const { from, to } of interactions.values()) {
        const shortKey = from.startsWith(`c${i}d`) ? from : to;
        const heavyKey = shortKey === from ? to : from;
        if (!shortKey.startsWith(`c${i}d`) || !heavyKey.startsWith(`c${heavy.i}d`)) continue;
        const j = Number(shortKey.split('d')[1]);
        const k = Number(heavyKey.split('d')[1]);
        const row = alignedRow(side, k) - (heavy.domains[k]?.type === 'H' ? 1 : 0);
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
      const glycanClearance = heavy.glycanDomain !== 'CH2' && rows.some(({ row, floating }) => !floating && glycanRows[side]?.has(row)) ? Math.ceil(GLYCAN_REACH) : 0;
      const tailClearance = Math.max(0, ...rows.map(({ row, floating }) => floating ? 0 : fcTailByRow[side]?.get(row) ?? 0));
      const armClearance = rows.some(r => !r.floating && armWidths[side]?.has(r.row)) ? SCFV_SPAN : 0;
      const clearance = Math.max(glycanClearance, tailClearance, armClearance);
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
  const laneCenters = slots.map(slot => slot * pitch);
  if (!useFc && chains.length > 1) {
    let extraWidth = 0;
    for (const { i, domains } of [...chains].sort((a, b) => slots[a.i]! - slots[b.i]!)) {
      const direction = inward.get(i);
      const extent = direction && domains.some((_, j) => pairedScfvAt(domains, j)) ? SCFV_SPAN : 0;
      if (direction === 1) extraWidth += extent;
      laneCenters[i] = laneCenters[i]! + extraWidth;
      if (direction === -1) extraWidth += extent;
      domains.forEach((_, j) => {
        if (!direction && pairedScfvAt(domains, j)) extraWidth += SCFV_SPAN;
        if (pairedScfabAt(domains, j)) extraWidth += SCFAB_SPAN;
      });
    }
  }
  const rows = chains.flatMap(({ domains, i, role, glycanDomain }) => domains.map(({ span: _span, commentGroups: _comments, ...domain }, j) => {
    let cx = laneCenters[i]!;
    let fcInward = inward.get(i);
    const short = shortPositions.get(i);
    const side = useFc && role === 'fc' ? (i === first.i ? 0 : 1) : undefined;
    const placement = side === undefined ? short?.rows[j] ?? laneRows[i]?.[j] : heavyRows[side]?.[j];
    const row = side === undefined ? placement?.row ?? j : alignedRow(side, j);
    if (side !== undefined) {
      const arm = Math.min(54, Math.max(0, fcRow - row - 1) * 18) + (fcTails[side]?.[j] ?? 0);
      fcInward = side === 0 ? 1 : -1;
      cx = -fcInward * (60 + (row < fcRow ? 0 : arm));
    } else if (short) {
      cx = (short.side === 0 ? -1 : 1) * (152 + short.offset);
    }
    const fragment = domain.type === 'H' && domains[j-1]?.type === 'CH1' && domains[j+1]?.type === 'L'
      && _comments.flat().some(c => c.key === 'LENGTH' && c.value === '5');
    const [width, height] = fragment ? [12, 24] as const : dimensions(domain);
    const glycanDirection: HorizontalDirection = glycanDomain === 'CH2' && fcInward ? fcInward : fcInward === 1 ? -1 : 1;
    return { key: keyOf(i, j), chain: i, index: j, role, domain, x: cx - width / 2, width, height, row, floating: placement?.floating,
      ...(fcInward ? { fcInward } : {}),
      ...(hasGlycan(domain, glycanDomain, i, j) ? { glycanDirection,
        ...(glycanEvidence[i]?.[j]?.present ? { glycanAtN297: true as const } : {}) } : {}) };
  }));
  const occupiedRows = new Set<number>();
  const heights = new Map<number, number>();
  const floatingGaps = new Map<number, number>();
  for (const { height, row, floating } of rows) {
    if (floating) {
      floatingGaps.set(row, Math.max(floatingGaps.get(row) ?? 0, floating.count * LINKER_HEIGHT + 10));
    } else {
      occupiedRows.add(row);
      heights.set(row, Math.max(heights.get(row) ?? 0, height));
    }
  }
  const elbows = new Set(rows.filter(n => useFc && n.floating?.count === 1 && n.row === fcRow - 3
    && chains[n.chain]!.domains[n.index - 1]?.type === 'VL' && chains[n.chain]!.domains[n.index + 1]?.type === 'CH1'
    && chains[n.chain]!.domains[n.index]!.commentGroups.flat().some(c => c.key === 'LENGTH' && c.value === '2')).map(n => n.chain));
  if (elbows.size && floatingGaps.get(fcRow - 3) === 22) floatingGaps.set(fcRow - 3, 15);
  const scfabStarts = new Set(rows.filter(node => node.index > 0 && chains[node.chain]!.domains[node.index - 1]?.type === 'L'
    && pairedScfabAt(chains[node.chain]!.domains, node.index)).map(node => node.row));
  const nestedRows = new Set(rows.filter(n => pairedDiabodyAt(chains[n.chain]!.domains, n.index)).map(n => n.row));
  const centers = new Map<number, number>();
  let previous: { row: number; height: number; center: number } | undefined;
  for (const row of [...occupiedRows].sort((a, b) => a - b)) {
    const height = heights.get(row)!;
    let center = 0;
    if (previous) {
      const gap = floatingGaps.get(previous.row) ?? (height === LINKER_HEIGHT || previous.height === LINKER_HEIGHT ? 8 : 14);
      let spacing = 0;
      if (useFc) {
        if (row === fcRow - 1) spacing = 14;
        else if (row === fcRow) spacing = 2;
        else if (row === fcRow + 1 && height >= 108) spacing = 7;
        else if (row === fcRow - 2 && !floatingGaps.has(previous.row)) spacing = 1;
        else if (row < fcRow - 2 && previous.height === LINKER_HEIGHT) spacing = 28;
      }
      if (scfabStarts.has(row) || nestedRows.has(row)) spacing += 40;
      center = spacing + previous.center + (previous.height + height) / 2 + gap + (row - previous.row - 1) * ROW;
    }
    centers.set(row, center);
    previous = { row, height, center };
  }
  const nodes: DiagramNode[] = rows.map(({ row, floating, ...node }) => {
    let center = centers.get(row)!;
    if (row === fcRow - 3 && elbows.has(node.chain)) center -= 15;
    if (floating) {
      const domains = chains[node.chain]!.domains;
      const before = dimensions(domains[node.index - floating.index - 1]!)[1];
      const after = dimensions(domains[node.index - floating.index + floating.count]!)[1];
      center = (center + before / 2 + centers.get(row + 1)! - after / 2) / 2
        + (floating.index - (floating.count - 1) / 2) * LINKER_HEIGHT;
    }
    if (node.height === 24 && node.domain.type === 'H') center -= 14;
    if (node.domain.type === 'VHH' && chains.length === 1 && chains[0]!.domains.every(d => d.type === 'VHH' || d.type === 'L')) {
      center = node.index / 2 * 153;
    }
    return { ...node, y: center - node.height / 2 };
  });
  // Rotate both Fab partners in one local frame, preserving their physical chain order.
  const pivot = centers.get(fcRow - 1);
  if (useFc && pivot !== undefined && fc.every(({ domains }, i) => domains[fcIndices[i]! - 1]?.type === 'H')) {
    const origin = pivot - 26;
    nodes.forEach((node, index) => {
      const cy = node.y + node.height / 2;
      const stem = nodes[index - 2];
      if (node.domain.type === 'VHH' && stem?.chain === node.chain && stem.domain.type === 'CH3'
        && nodes[index - 1]?.domain.type === 'L' && nodes[index + 1]?.chain !== node.chain) {
        nodes[index] = { ...node, y: stem.y + stem.height + 36 };
        return;
      }
      if (cy >= origin || node.glycanDirection) {
        const previous = nodes[index - 1];
        if (previous?.chain === node.chain && shortPositions.has(node.chain)) {
          const bottom = diagramNodeBoxes(previous)[0]!;
          nodes[index] = { ...node, y: Math.max(node.y, bottom.y + bottom.height + 14) };
        }
        return;
      }
      const cx = node.x + node.width / 2;
      const side = Math.sign(cx);
      const angle = side * ARM_ANGLE;
      const rad = angle * Math.PI / 180;
      const dx = cx - side * 60;
      const dy = cy - origin;
      nodes[index] = { ...node, angle,
        x: side * 60 + dx * Math.cos(rad) - dy * Math.sin(rad) - node.width / 2,
        y: origin + dx * Math.sin(rad) + dy * Math.cos(rad) - node.height / 2 };
    });
  }
  const terminalLinker = (node: DiagramNode | undefined) => node?.domain.type === 'L'
    && !node.domain.partners.length && node.index === chains[node.chain]!.domains.length - 1;
  const body = terminalLinker(nodes.at(-1)) ? nodes.slice(0, -1) : nodes;
  const tandem = chains.length === 1 && body.length % 4 === 3 && body.every((node, index) =>
    index % 2 ? node.domain.type === 'L' : ['VH', 'VL'].includes(node.domain.type)
      && partners.get(node.key)?.[0] === nodes[index % 4 ? index - 2 : index + 2]?.key);
  nodes.forEach((a, i) => {
    const linker = nodes[i + 1], b = nodes[i + 2];
    const domains = chains[a.chain]!.domains;
    if (pairedDiabodyAt(domains, a.index)) {
      const direction = a.fcInward === 1 ? -1 : a.fcInward === -1 || chains.length > 1 ? 1 : -1;
      const rad = (a.angle ?? 0) * Math.PI / 180;
      const tail = domains.slice(0, a.index).some(d => d.type === 'H' || d.type === 'CH3');
      const upper = nodes[i + 2]!, lower = tail ? a : nodes[i + 6]!;
      const dx = direction * SCFV_SPAN * Math.cos(rad), dy = direction * SCFV_SPAN * Math.sin(rad);
      // Reverse the path at a C-terminal attachment so its first domain stays on the stem.
      const columns = tail ? [upper, lower, lower, upper] : [lower, upper, upper, lower];
      columns.forEach((anchor, k) => {
        const j = i + 2 * k;
        const outer = tail ? k >= 2 : k < 2;
        nodes[j] = { ...nodes[j]!, x: anchor.x + (outer ? dx : 0), y: anchor.y + (outer ? dy : 0) };
      });
      for (const k of [1, 3, 5]) {
        const link = nodes[i + k]!, from = nodes[i + k - 1]!, to = nodes[i + k + 1]!;
        const outside = k === (tail ? 5 : 1);
        nodes[i + k] = { ...link, ...(outside ? { outerLoop: direction } : {}),
          ...(outside || k === 3 ? { loop: true } : {}),
          x: (from.x + to.x + from.width - link.width) / 2 + (outside ? direction * 56 : 0),
          y: (from.y + to.y + from.height - link.height) / 2 };
      }
      return;
    }
    if (linker?.loop) return;
    if (pairedScfabAt(domains, a.index)) {
      const fcArm = useFc && a.role === 'fc';
      const tail = fcArm && a.index > domains.findIndex(d => d.type === 'CH2');
      if (!tail) {
        const angle = (a.angle ?? 0) * Math.PI / 180;
        const shift = fcArm ? -a.fcInward! * SCFAB_SPAN : SCFAB_SPAN;
        const start = fcArm ? i - a.index : i + 3;
        const end = fcArm ? i + 2 : i - a.index + domains.length;
        for (let j = start; j < end; j++) {
          const node = nodes[j]!;
          nodes[j] = { ...node, x: node.x + shift * Math.cos(angle), y: node.y + shift * Math.sin(angle) };
        }
      }
      const outer = nodes[i + 1]!, inner = nodes[i + 3]!, link = nodes[i + 2]!;
      nodes[i + 2] = { ...link, scfab: true, x: (outer.x + inner.x + outer.width - link.width) / 2,
        y: (outer.y + inner.y + outer.height - link.height) / 2 };
      return;
    }
    if (!b || !linker || !pairedScfvAt(domains, a.index)
      || partners.get(a.key)?.length !== 1 || partners.get(b.key)?.length !== 1) return;
    const fcChain = useFc && a.role === 'fc';
    const dimer = inward.get(a.chain);
    const beforeHinge = domains.findIndex(d => d.type === 'H') > b.index;
    const arm = a.angle === b.angle && ((fcChain || dimer !== undefined) && beforeHinge
      || shortPositions.has(a.chain));
    const tail = fcChain && domains.slice(0, a.index).some(d => d.type === 'CH3' || d.type === 'CH4');
    if (tail && a.index >= 2 && nodes[i - 2]!.domain.type === 'CH3' && nodes[i - 1]!.domain.type === 'L') {
      const fcNode = nodes[i - 2]!;
      nodes[i] = { ...a, y: fcNode.y + fcNode.height + (fcNode.domain.modifiers.some(m => m === '>' || m === '@') ? 38 : 54) };
    }
    if (arm || tail || dimer) {
      const fixed = arm ? b : nodes[i]!;
      const rad = (fixed.angle ?? 0) * Math.PI / 180;
      const outward = dimer ? -dimer : Math.sign(fixed.x + fixed.width / 2);
      const offset = (inwardScfv.has(a.key) ? -outward : outward) * SCFV_SPAN;
      nodes[arm ? i : i + 2] = { ...(arm ? a : b), x: fixed.x + offset * Math.cos(rad), y: fixed.y + offset * Math.sin(rad) };
    } else if (tandem && a.index % 4 === 0) {
      const offset = a.index % 8 ? 52 : -52;
      const y = a.index / 4 * 221;
      nodes[i] = { ...a, x: offset - a.width / 2, y };
      nodes[i + 2] = { ...b, x: -offset - b.width / 2, y };
    } else if (!useFc) {
      nodes[i + 2] = { ...b, x: a.x + SCFV_SPAN, y: a.y };
    } else return;
    if (arm) {
      const moved = nodes[i]!;
      for (let j = i - 1; j >= i - a.index; j--) {
        const previous = nodes[j]!;
        nodes[j] = { ...previous, x: previous.x + moved.x - a.x, y: previous.y + moved.y - a.y };
      }
    }
    const last = nodes[i + 2]!;
    for (let j = i + 3; j < nodes.length && nodes[j]!.chain === a.chain; j++) {
      const next = nodes[j]!;
      if (j === i + 3 && terminalLinker(next)) {
        nodes[j] = { ...next, x: last.x + (last.width - next.width) / 2, y: last.y + last.height + 12 };
      } else if (!arm && !tandem) {
        nodes[j] = { ...next, x: next.x + last.x - b.x, y: next.y + last.y - b.y };
      }
    }
    nodes[i + 1] = { ...linker, loop: true, x: (nodes[i]!.x + nodes[i + 2]!.x + a.width - linker.width) / 2,
      y: (nodes[i]!.y + nodes[i + 2]!.y + a.height - linker.height) / 2 };
  });
  const left = nodes.flatMap(node => diagramNodeBoxes(node)).reduce((min, box) => Math.min(min, box.x), Infinity);
  const top = nodes.flatMap(node => diagramNodeBoxes(node)).reduce((min, node) => Math.min(min, node.y), Infinity);
  const placed = nodes.map((node) => ({ ...node, x: node.x - left + PAD, y: node.y - top + PAD }));
  return finishLayout(molecule, placed, edges, useFc ? 'fc-dimer' : 'lanes', includeComments);
}

function combineLayouts(molecule: AbmlMolecule, groups: readonly (readonly number[])[], edges: readonly DiagramEdge[], includeComments: boolean,
  allowKih: boolean, bindings?: ReadonlyMap<number, DomainAnnotationBinding>): DiagramLayout {
  const nodes: DiagramNode[] = [];
  let offset = 0;
  let scaffold: DiagramLayout['scaffold'] = 'lanes';
  for (const group of groups) {
    const part = layoutGroup({ ...molecule, chains: group.map(i => molecule.chains[i]!) }, false, allowKih, bindings);
    nodes.push(...part.nodes.map(node => ({
      ...node, key: keyOf(group[node.chain]!, node.index), chain: group[node.chain]!, x: node.x + offset,
    })));
    offset += part.width;
    if (part.scaffold === 'fc-dimer') scaffold = 'fc-dimer';
  }
  nodes.sort((a, b) => a.chain - b.chain || a.index - b.index);
  return finishLayout(molecule, nodes, edges, scaffold, includeComments);
}

function finishLayout(molecule: AbmlMolecule, placed: readonly DiagramNode[], edges: readonly DiagramEdge[],
  scaffold: DiagramLayout['scaffold'], includeComments: boolean): DiagramLayout {
  const right = placed.flatMap(node => diagramNodeBoxes(node)).reduce((max, box) => Math.max(max, box.x + box.width), PAD);
  const bottom = placed.flatMap(node => diagramNodeBoxes(node)).reduce((max, node) => Math.max(max, node.y + node.height), PAD);
  const labels: DiagramLabel[] = [];
  let labelY = PAD;
  for (const node of includeComments ? placed : []) {
    const source = molecule.chains[node.chain]?.domains[node.index];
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
    scaffold, nodes: placed, edges, labels,
    width: Math.ceil(right + PAD + (labels.length ? 284 + PAD : 0)),
    height: Math.ceil(Math.max(bottom + PAD, labels.length ? labelY + PAD : 0)),
  };
}

export function diagramNodeBoxes(node: DiagramNode, glycans: boolean = true): readonly DiagramBox[] {
  if (node.angle) {
    const rad = Math.abs(node.angle) * Math.PI / 180;
    const width = node.width * Math.cos(rad) + node.height * Math.sin(rad);
    const height = node.height * Math.cos(rad) + node.width * Math.sin(rad);
    return [{ x: node.x + (node.width - width) / 2, y: node.y + (node.height - height) / 2, width, height }];
  }
  if (node.domain.type === 'CH3' && node.height === 124 && node.domain.modifiers.includes('>')) {
    const reach = KNOB_REACH;
    return [{ x: node.x - (node.fcInward === -1 ? reach : 0), y: node.y, width: node.width + reach, height: node.height }];
  }
  return glycans && node.glycanDirection !== undefined ? [node, attachedGlycan(node, node.glycanDirection).bounds] : [node];
}

export function checkDiagramGeometry(diagram: DiagramLayout): string[] {
  const issues: string[] = [];
  const lookup = new Map(diagram.nodes.map(node => [node.key, node]));
  const boxes = [
    ...diagram.nodes.filter(node => node.domain.type !== 'L').flatMap((node) => diagramNodeBoxes(node).map((box, index) => ({ key: index ? `glycan:${node.key}` : node.key, owner: node.key, box }))),
    ...diagram.labels.map((box) => ({ key: `label:${box.node}`, owner: undefined, box })),
  ];
  for (const [i, { key, owner, box: a }] of boxes.entries()) {
    if (!boxInside({ ...a, x: a.x - (diagram.x ?? 0), y: a.y - (diagram.y ?? 0) }, diagram.width, diagram.height)) issues.push(`out-of-bounds:${key}`);
    for (const { key: other, owner: otherOwner, box: b } of boxes.slice(i + 1)) {
      if (owner !== undefined && owner === otherOwner) continue;
      const first = lookup.get(key), second = lookup.get(other);
      if (first?.angle && first.angle === second?.angle) {
        const rad = first.angle * Math.PI / 180;
        const dx = b.x + b.width / 2 - a.x - a.width / 2;
        const dy = b.y + b.height / 2 - a.y - a.height / 2;
        if (Math.abs(dx * Math.cos(rad) + dy * Math.sin(rad)) >= (first.width + second.width) / 2 ||
          Math.abs(dy * Math.cos(rad) - dx * Math.sin(rad)) >= (first.height + second.height) / 2) continue;
      }
      if (boxesOverlap(a, b)) issues.push(`overlap:${key}:${other}`);
    }
  }
  return issues;
}
