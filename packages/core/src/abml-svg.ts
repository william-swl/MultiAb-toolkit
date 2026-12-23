import { findFvUnits } from './fr-sequence.js';
import { collectSpecificityAntigens } from './abml-edit.js';
import type { AbmlMolecule } from './abml-model.js';
import { diagramNodeBoxes, domainAnchor, layoutAbml } from './abml-layout.js';
import type { DiagramEdge, DiagramNode, DiagramLayout } from './abml-layout.js';
import { attachedGlycan, boxesOverlap } from './abml-geometry.js';
import type { DiagramBox, DiagramPoint } from './abml-geometry.js';
import { bondLabelBox, offsetRoute, placeBondLabel, routeInteraction } from './abml-routing.js';
import { ABML_PRESETS, MOD_TERM_LABELS, visibleAbmlComments } from './abml-presets.js';
import { describeDomainMutations } from './fc-engineering.js';
import type { DomainMutationDescription, EuByDomain } from './fc-engineering.js';
import { diagramColors, glyphCharge, glyphGlycan, glyphInk, glyphShape, linkerCurve, loopCurve, specificitySlots } from './abml-glyph.js';
import { diagramCrossMabArms, disulfideKey } from './crossmab.js';
import type { DiagramCrossMabArm, ResidueDisulfide, StructureAnnotations } from './crossmab.js';
import { bindDomainAnnotationsSync } from './domain-annotations.js';
import type { DomainAnnotation, DomainAnnotationBinding } from './domain-annotations.js';
import { normalizeMoleculeName } from './molecule-name.js';
import { fcPresetCategory } from './fc-sequence.js';
import { MUTATION_CATEGORIES } from './mutation-categories.js';
import { antigenWidth, ANTIGEN_SIZE, fitAntigenInside, placeAntigenLabel } from './abml-antigen-label.js';

export type SpecificityDisplay = 'code' | 'antigen';

export interface DiagramRenderOptions {
  readonly formatHoverText?: (text: string) => string;
  readonly specificityDisplay?: SpecificityDisplay;
  readonly transparent?: boolean;
  readonly labels?: boolean;
  readonly chainLabels?: boolean;
  /** Opt in to static callouts. Interactive notes are always available on hover. */
  readonly comments?: boolean;
  readonly glycans?: boolean;
  readonly title?: string;
  readonly moleculeName?: string;
  readonly layout?: DiagramLayout;
  readonly automaticLayout?: DiagramLayout;
  readonly selected?: string;
  readonly annotations?: StructureAnnotations;
  readonly domainAnnotations?: readonly DomainAnnotation[];
  readonly bindings?: ReadonlyMap<number, DomainAnnotationBinding>;
  readonly interactive?: boolean;
  /** Geometry only: no domain text, chain headings, mutation labels or callouts. Used for compact thumbnails. */
  readonly sketch?: boolean;
}

function xml(value: string): string {
  return value.toWellFormed().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '�')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

const multilineAttribute = (value: string) => xml(value).replace(/\r\n?|\n/g, '&#10;');

function moleculeNameLines(name: string): string[] {
  const graphemes = [...new Intl.Segmenter().segment(name)].map(({ segment }) => segment);
  const lines: string[] = [];
  const limit = 24;
  while (graphemes.length > limit) {
    const space = graphemes.lastIndexOf(' ', limit);
    const count = space > 0 ? space : limit;
    lines.push(graphemes.splice(0, count).join(''));
    if (graphemes[0] === ' ') graphemes.shift();
  }
  lines.push(graphemes.join(''));
  return lines;
}

const symbolLabels = { '>': 'Knob symbol (>)', '@': 'Hole symbol (@)', '+': 'Positive charge symbol (+)', '_': 'Negative charge symbol (_)' } as const;

function mutationHover(mutations: readonly DomainMutationDescription[], modifiers: DiagramNode['domain']['modifiers'], format: (text: string) => string): string[] {
  const covered = new Set(ABML_PRESETS.filter(({ id }) => mutations.some(mutation => mutation.id === id)).map(({ flag }) => flag));
  return [
    ...mutations.flatMap(({ name, sites, summary }) => [sites && sites !== name ? `${format(name)} — ${format(sites)}` : format(name), format(summary)].filter(Boolean)),
    ...[...new Set(modifiers)].flatMap(flag => Object.hasOwn(symbolLabels, flag) && !covered.has(flag)
      ? [format(`${symbolLabels[flag as keyof typeof symbolLabels]} · no sequence edit`)] : []),
  ];
}

const upperWidth = 12;
const upperHeight = 24;

function facingEdge(node: DiagramNode, target: DiagramNode): DiagramPoint {
  const [x, y] = center(node);
  const [tx, ty] = center(target);
  const angle = (node.angle ?? 0) * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const dx = (tx - x) * cos + (ty - y) * sin;
  const dy = (ty - y) * cos - (tx - x) * sin;
  const u = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) * node.width / 2 : 0;
  const v = u ? 0 : Math.sign(dy) * node.height / 2;
  return [x + u * cos - v * sin, y + u * sin + v * cos];
}

const center = (node: DiagramNode) => [node.x + node.width / 2, node.y + node.height / 2] as const;

function pathData(points: readonly DiagramPoint[]): string {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
}

function fabBond([x,y]: DiagramPoint, [u,v]: DiagramPoint, transferred: boolean, angle: number) {
  const dx = u - x, dy = v - y;
  if (!transferred) {
    const radians = angle * Math.PI / 180;
    const nx = -Math.sin(radians), ny = Math.cos(radians);
    const projection = dx * nx + dy * ny;
    // Only lift the control point when the direct tangent would enter CL.
    const lift = projection > 0 ? 0 : 5 - projection / 2;
    const mx = (x + u) / 2, my = (y + v) / 2;
    const curve = lift ? `Q${mx + nx * lift} ${my + ny * lift} ` : 'L';
    const label: DiagramPoint = [mx + nx * lift / 2, my + ny * lift / 2 + 5.2];
    const tilt = Math.atan2(dx < 0 ? -dy : dy, Math.abs(dx)) * 180 / Math.PI;
    return { path: `M${x} ${y} ${curve}${u} ${v}`, label, tilt };
  }
  if (Math.abs(dx) < 32 || Math.abs(dy) < 6) return undefined;
  const dir = Math.sign(dx);
  const bend = u - dir * 27;
  const fraction = Math.min(0.45, 8 / Math.hypot(bend - x, dy));
  const path = `M${x} ${y} L${bend - fraction * (bend - x)} ${v - fraction * dy} Q${bend} ${v} ${bend + dir * 8} ${v} L${u} ${v}`;
  const label: DiagramPoint = [x + (bend - x) * 0.62, y + dy * 0.62 + 5.2];
  return { path, label };
}

function bondLabel(text: string, [x, y]: DiagramPoint, tilt = 0): string {
  const box = bondLabelBox(text, x, y);
  const rotation = tilt ? ` transform="rotate(${tilt} ${x} ${y - 5.2})"` : '';
  return `<g data-bond-label="${text}" pointer-events="none"${rotation}><rect x="${box.x}" y="${box.y}" width="${box.width}" height="19" rx="5" fill="url(#abml-gold)" stroke="#b5750c" stroke-width="1.6"/>`
    + `<text x="${x}" y="${y}" text-anchor="middle" font-size="15" font-weight="700" fill="#583601">${text}</text></g>`;
}

type BondStatus = ResidueDisulfide['evidence'] | 'declared';

function bondPaths(points: readonly DiagramPoint[], count: number, stroke: string, include: (point: DiagramPoint) => void): string {
  // Keep pathological AbML counts renderable. The label still reports the full count.
  const tracks = Math.min(count, 64);
  const step = Math.min(5, 22 / Math.max(tracks - 1, 1));
  return Array.from({ length: tracks }, (_, i) => {
    const offset = (i - (tracks - 1) / 2) * step;
    const path = offsetRoute(points, offset);
    path.forEach(include);
    return path.length === 2
      ? `<line data-bond-line="true" x1="${path[0]![0]}" y1="${path[0]![1]}" x2="${path[1]![0]}" y2="${path[1]![1]}" ${stroke}/>`
      : `<path data-bond-line="true" d="${pathData(path)}" ${stroke}/>`;
  }).join('');
}

export function renderAbmlSvg(molecule: AbmlMolecule, options: DiagramRenderOptions = {}): string {
  return renderAbmlDiagram(molecule, options).svg;
}

export function renderAbmlDiagram(molecule: AbmlMolecule, options: DiagramRenderOptions = {}): { svg: string; bounds: DiagramBox } {
  const bindings = options.bindings ?? bindDomainAnnotationsSync(molecule, options.domainAnnotations);
  const sketch = options.sketch === true;
  const callouts = options.comments === true && !options.interactive && !sketch;
  const layout = options.layout ?? layoutAbml(molecule, callouts, bindings);
  const labels = !sketch && (options.labels ?? true);
  const glycan = options.glycans ?? true;
  const name = sketch ? '' : normalizeMoleculeName(options.moleculeName);
  const title = xml(options.title ?? (name || 'AbML domain schematic'));
  const nodes = new Map(layout.nodes.map((node) => [node.key, node]));
  const arms = new Map<number, DiagramCrossMabArm>();
  for (const details of diagramCrossMabArms(molecule, options.annotations)) {
    arms.set(details.arm.ch1, details);
    arms.set(details.arm.cl, details);
  }
  const initialX = layout.x ?? 0;
  const initialY = layout.y ?? 0;
  let left = initialX, top = initialY;
  let right = layout.labels.length && !callouts ? initialX + 48 : initialX + layout.width;
  let bottom = layout.labels.length && !callouts ? initialY + 48 : initialY + layout.height;
  if (options.transparent && layout.nodes.some(n => n.domain.type !== 'L')) {
    left = top = Infinity;
    right = bottom = -Infinity;
  }
  const include = (box: DiagramBox, margin: number): void => {
    left = Math.min(left, box.x - margin);
    top = Math.min(top, box.y - margin);
    right = Math.max(right, box.x + box.width + margin);
    bottom = Math.max(bottom, box.y + box.height + margin);
  };
  const svg = [
    `<desc>Solid lines trace chain backbones. Solid curves indicate linkers. Each gold S–S line represents a bond between domains. Direct labels identify domains independently of color.</desc>`,
    `<defs><linearGradient id="abml-aqua" x2=".7" y2="1"><stop stop-color="#e2f6f2"/><stop offset="1" stop-color="#bce1da"/></linearGradient>`
      + `<linearGradient id="abml-ice" x2=".85" y2="1"><stop stop-color="#edf5fc"/><stop offset=".54" stop-color="#e0ebf4"/><stop offset="1" stop-color="#ccdcea"/></linearGradient>`
      + `<linearGradient id="abml-blue" x2=".85" y2="1"><stop stop-color="#3072cb"/><stop offset=".52" stop-color="#2b6ec9"/><stop offset="1" stop-color="#205bb3"/></linearGradient>`
      + `<linearGradient id="abml-sky" x2=".85" y2="1"><stop stop-color="#c2e5ff"/><stop offset="1" stop-color="#92c7ec"/></linearGradient>`
      + `<linearGradient id="abml-orange" x2=".85" y2="1"><stop stop-color="#ffa55c"/><stop offset=".52" stop-color="#ff8a45"/><stop offset="1" stop-color="#f77835"/></linearGradient>`
      + `<linearGradient id="abml-peach" x2=".85" y2="1"><stop stop-color="#ffe4d2"/><stop offset="1" stop-color="#ffc7a4"/></linearGradient>`
      + `<linearGradient id="abml-gold" x2=".3" y2="1"><stop stop-color="#ffe69b"/><stop offset="1" stop-color="#f6c856"/></linearGradient></defs>`,
  ];
  const backgroundIndex = svg.length;
  const bondLines: string[] = [];
  const bondLabels: string[] = [];
  // Linker curves and disulfide routes that antigen names placed beside a domain must not cover.
  const routeObstacles: DiagramBox[] = [];
  const avoidRoute = (points: readonly DiagramPoint[]): void => {
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1]!, [x1, y1] = points[i]!;
      routeObstacles.push({ x: Math.min(x0, x1) - 3, y: Math.min(y0, y1) - 3, width: Math.abs(x1 - x0) + 6, height: Math.abs(y1 - y0) + 6 });
    }
  };
  const footprints = layout.nodes.filter(node => node.domain.type !== 'L').map(node => ({ key: node.key, boxes: diagramNodeBoxes(node, glycan) }));
  const labelObstacles: DiagramBox[] = footprints.flatMap(({ boxes }) => boxes);
  for (const { boxes } of footprints) for (const box of boxes) include(box, 4);
  for (const node of layout.nodes) {
    if (node.domain.type === 'CH1' && node.domain.id !== undefined && arms.get(node.domain.id)?.arm.upper) {
      const [x, y] = domainAnchor(node, 'end');
      const angle = (node.angle ?? 0) * Math.PI / 180;
      for (const dx of [-upperWidth / 2, upperWidth / 2]) for (const dy of [0, upperHeight]) {
        include({ x: x + dx * Math.cos(angle) - dy * Math.sin(angle),
          y: y + dx * Math.sin(angle) + dy * Math.cos(angle), width: 0, height: 0 }, 4);
      }
    }
  }
  if (!options.transparent && layout.labels.length && !callouts) {
    right += 20;
    bottom += 20;
  }
  const drawingBounds = { x: left, y: top, width: right - left, height: bottom - top };
  const label = (text: string, points: readonly DiagramPoint[]): string => {
    if (!labels) return '';
    const position = placeBondLabel(text, points, labelObstacles, drawingBounds);
    if (!position) return '';
    const box = bondLabelBox(text, ...position);
    labelObstacles.push(box);
    include(box, 2);
    return bondLabel(text, position);
  };
  const nodesById = new Map<number, DiagramNode[]>();
  for (const node of layout.nodes) {
    const id = node.domain.id;
    if (id === undefined) continue;
    const group = nodesById.get(id) ?? [];
    group.push(node);
    nodesById.set(id, group);
  }
  for (const [id, group] of nodesById) {
    if (group.length === 1) continue;
    const first = group[0]!;
    if (group.some(node => node.chain !== first.chain || node.domain.type !== first.domain.type || node.domain.split === undefined)
      || new Set(group.map(node => node.domain.split)).size !== group.length) nodesById.delete(id);
    else group.sort((a, b) => a.domain.split! - b.domain.split!);
  }
  const firstNode = (id: number) => nodesById.get(id)?.[0];
  const endpointNode = ({ domainId, position }: ResidueDisulfide['left']): DiagramNode | undefined => {
    const group = nodesById.get(domainId) ?? [];
    let remaining = position;
    for (const node of group) {
      const domain = molecule.chains[node.chain]?.domains[node.index];
      const length = Number(domain?.commentGroups.flat().find(({ key }) => key === 'LENGTH')?.value);
      if (remaining <= length) return node;
      remaining -= length;
    }
    return group[0];
  };
  const evidenceByPair = new Map<string, ResidueDisulfide[]>();
  const edges: DiagramEdge[] = [...layout.edges];
  const pairEdges = new Map(layout.edges.flatMap(({ from, to, kind }, index) => {
    const a = nodes.get(from)?.domain.id;
    const b = nodes.get(to)?.domain.id;
    return kind === 'interaction' && a !== undefined && b !== undefined ? [[disulfideKey(a, b), index] as const] : [];
  }));
  for (const bond of options.annotations?.disulfides ?? []) {
    const left = endpointNode(bond.left);
    const right = endpointNode(bond.right);
    if (!left || !right || bond.left.domainId === bond.right.domainId) continue;
    const key = disulfideKey(bond.left.domainId, bond.right.domainId);
    const evidence = evidenceByPair.get(key) ?? [];
    const priorIndex = pairEdges.get(key);
    if (priorIndex === undefined) {
      pairEdges.set(key, edges.length);
      edges.push({ from: left.key, to: right.key, kind: 'interaction', disulfides: 0 });
    } else if (!evidence.length) {
      const prior = edges[priorIndex]!;
      const forward = nodes.get(prior.from)?.domain.id === bond.left.domainId;
      edges[priorIndex] = { ...prior, from: forward ? left.key : right.key, to: forward ? right.key : left.key };
    }
    if (evidence.some(existing => existing.left.domainId === bond.left.domainId
      ? existing.left.position === bond.left.position && existing.right.position === bond.right.position
      : existing.left.position === bond.right.position && existing.right.position === bond.left.position)) continue;
    evidence.push(bond);
    evidenceByPair.set(key, evidence);
  }
  const euByDomain: EuByDomain = new Map([...bindings].flatMap(([id, { eu }]) => eu ? [[id, eu] as const] : []));
  const formatHover = options.formatHoverText ?? ((text: string) => text);
  const siteText = (site: ResidueDisulfide['left']) => {
    const numbering = euByDomain.get(site.domainId);
    const residue = numbering?.residues.find(r => r.domain_position === site.position);
    const type = firstNode(site.domainId)?.domain.type ?? '';
    return residue ? `${type} C${residue.eu}${residue.insertion ?? ''} (${numbering?.coordinate_system ?? 'EU'})` : `${type} C${site.position} (${formatHover('Domain position')})`;
  };
  const chainTag = (chain: number) => options.interactive ? ` data-chain="${chain}"` : '';
  const hasLinkers = layout.nodes.some(node => node.domain.type === 'L');
  const reference = options.automaticLayout ?? (options.layout && hasLinkers ? layoutAbml(molecule, false, bindings) : layout);
  const referenceNodes = new Map(reference.nodes.map(node => [node.key, node]));
  const linkerSections = new Map<string, string>();
  for (const chain of molecule.chains.keys()) {
    const domains = molecule.chains[chain]!.domains;
    const keyAt = (index: number): string => `c${chain}d${index}`;
    for (let index = 0; index < domains.length; index++) {
      if (domains[index]!.type !== 'L') continue;
      const first = index;
      while (domains[index + 1]?.type === 'L') index++;
      const from = keyAt(first === 0 ? first : first - 1);
      const to = keyAt(index === domains.length - 1 ? index : index + 1);
      const startNode = nodes.get(from);
      const endNode = nodes.get(to);
      if (!startNode || !endNode) continue;
      const arm = startNode.domain.id === undefined ? undefined : arms.get(startNode.domain.id);
      const freeStart = startNode.domain.type === 'L';
      const freeEnd = endNode.domain.type === 'L';
      const startEdge = freeStart ? 'start' : startNode.domain.type === 'CH1' && arm?.arm.upper ? 'upper-hinge' : 'end';
      const endEdge = freeEnd ? 'end' : 'start';
      const referenceStart = domainAnchor(referenceNodes.get(from) ?? startNode, startEdge);
      const referenceEnd = domainAnchor(referenceNodes.get(to) ?? endNode, endEdge);
      const dx = referenceEnd[0] - referenceStart[0];
      const dy = referenceEnd[1] - referenceStart[1];
      let start = freeStart ? referenceStart : domainAnchor(startNode, startEdge);
      let end = freeEnd ? referenceEnd : domainAnchor(endNode, endEdge);
      if (freeStart && !freeEnd) start = [end[0] - dx, end[1] - dy];
      if (freeEnd && !freeStart) end = [start[0] + dx, start[1] + dy];
      const link = nodes.get(keyAt(first));
      const scfab = link?.scfab === true;
      const loop = first === index && (link?.loop || scfab);
      if (!loop && !freeEnd && endNode.height === 108 && ['VH', 'VHH', 'VL'].includes(endNode.domain.type)) {
        const angle = (endNode.angle ?? 0) * Math.PI / 180;
        end = [end[0] - 8 * Math.sin(angle), end[1] + 8 * Math.cos(angle)];
      }
      const lengths = domains.slice(first, index + 1).map(domain => {
        const sequence = molecule.sequences.find(record => record.id === domain.id && record.kind === 'ASEQ');
        return sequence?.value.length ?? Number(domain.commentGroups.flat().find(c => c.key === 'LENGTH')?.value);
      });
      const entersScfab = !startNode.angle && !endNode.angle && Math.abs(end[0] - start[0]) > 4
        && nodes.get(keyAt(index + 3))?.scfab;
      const curve = loop ? loopCurve(start, end, startNode.angle, scfab, link?.outerLoop) : linkerCurve(start, end, lengths, entersScfab);
      curve.sections.forEach((section, offset) => linkerSections.set(keyAt(first + offset), section));
      const selected = curve.sections.some((_, offset) => keyAt(first + offset) === options.selected);
      include(curve.bounds, 4);
      routeObstacles.push(curve.bounds);
      svg.push(`<path data-linker="${xml(from)}:${xml(to)}"${chainTag(chain)} d="${curve.path}" data-glyph="L"${loop ? ' data-linker-loop="true"' : ''} fill="none" stroke="${selected ? diagramColors.selected : diagramColors.linker}" stroke-width="${selected ? 7 : 6}" stroke-linecap="round"${options.interactive ? ' pointer-events="none"' : ''}></path>`);
    }
  }
  for (const { from, to, kind, disulfides } of edges) {
    const a = nodes.get(from);
    const b = nodes.get(to);
    if (!a || !b || (kind === 'backbone' && (a.domain.type === 'L' || b.domain.type === 'L'))) continue;
    const arm = a.domain.id === undefined ? undefined : arms.get(a.domain.id);
    const route = (start: DiagramPoint, end: DiagramPoint): readonly DiagramPoint[] => {
      if (kind === 'backbone') return [start, end];
      const obstacles = footprints.flatMap(({ key, boxes }) => key === from || key === to ? boxes.slice(1) : boxes);
      // An intra-chain pair must remain distinct from the backbone even without an intervening glyph.
      const detour = a.chain === b.chain && Math.abs(start[0] - end[0]) < 16;
      return routeInteraction(start, end, obstacles, drawingBounds, detour);
    };
    const key = a.domain.id === undefined || b.domain.id === undefined ? '' : disulfideKey(a.domain.id, b.domain.id);
    const evidence = kind === 'interaction' ? evidenceByPair.get(key) ?? [] : [];
    const fab = kind === 'interaction' && arm && (arm.arm.bond === 'annotated' || evidence.length > 0)
      && b.domain.id !== undefined && arms.get(b.domain.id) === arm ? arm : undefined;
    const count = Math.max(disulfides, evidence.length, fab ? 1 : 0);
    if (kind === 'interaction' && !count) continue;
    const upper = fab?.arm.upper;
    const [firstBond] = evidence;
    const ch1Site = fab && firstBond
      ? (firstBond.left.domainId === fab.arm.ch1 ? firstBond.left : firstBond.right).position
      : fab?.arm.endpoints?.ch1 ?? fab?.arm.ch1Sequence.length;
    const bondOnUpper = upper && ch1Site !== undefined && ch1Site > fab.arm.ch1Sequence.length - upper.length;
    const extension = arm?.arm.upper && a.domain.type === 'CH1' ? 'upper-hinge' : 'end';
    const start = kind === 'backbone' ? domainAnchor(a, extension)
      : bondOnUpper && a.domain.id === fab?.arm.ch1 ? domainAnchor(a, 'upper-hinge') : center(a);
    const end = kind === 'backbone' ? domainAnchor(b, 'start')
      : bondOnUpper && b.domain.id === fab?.arm.ch1 ? domainAnchor(b, 'upper-hinge') : center(b);
    if (kind === 'backbone') {
      svg.push(`<line x1="${start[0]}" y1="${start[1]}" x2="${end[0]}" y2="${end[1]}" stroke="#526c83" stroke-width="8" stroke-linecap="round"${chainTag(a.chain)}></line>`);
      continue;
    }
    const points = route(start, end);
    avoidRoute(points);
    const trackEvidence: readonly BondStatus[] = evidence.length ? evidence.map(bond => bond.evidence) : fab ? ['annotated'] : [];
    const uniform = trackEvidence.length === count && trackEvidence.every(item => item === trackEvidence[0]);
    const status = !trackEvidence.length ? 'declared' : uniform ? trackEvidence[0]! : 'mixed';
    const armId = fab ? ` data-bond="${fab.arm.ch1}"` : '';
    const stroke = `fill="none" stroke="${diagramColors.bond}" stroke-width="${count > 4 ? 1.5 : 4.5}" stroke-linecap="round" stroke-linejoin="round"`;
    const mixed = status === 'mixed';
    const bondAttributes = (site?: ResidueDisulfide) => {
      const detail = site ? [siteText(site.left), siteText(site.right)].join(' – ') : `${a.domain.type} – ${b.domain.type} · S–S × ${count}`;
      const kinds = { declared: 'Declared in AbML', annotated: 'annotated bond', canonical: 'canonical bond', predicted: 'predicted bond' };
      const kindsPresent = site ? [site.evidence] : new Set([...trackEvidence, ...trackEvidence.length < count ? ['declared' as const] : []]);
      const hint = multilineAttribute(detail + ' · ' + [...kindsPresent].map(kind => formatHover(kinds[kind])).join(' / '));
      return options.interactive ? ` tabindex="0" data-hint="${hint}" data-hint-on-tap="true" aria-label="${hint}"` : '';
    };
    const hingePair = a.domain.type === 'H' && b.domain.type === 'H';
    const fcPair = a.domain.type === 'CH3' && b.domain.type === 'CH3';
    const cl = a.domain.type === 'CL' ? a : b.domain.type === 'CL' ? b : undefined;
    const partner = cl === a ? b : a;
    const constantPair = cl && partner.domain.type === 'CH1' && !bondOnUpper && count === 1;
    const angle = (a.angle ?? 0) * Math.PI / 180;
    const aligned = constantPair && (a.angle ?? 0) === (b.angle ?? 0)
      && Math.abs((b.y - a.y) * Math.cos(angle) - (b.x - a.x) * Math.sin(angle)) < 1e-6;
    const mappedFab = constantPair || cl && count === 1 && (partner.domain.type === 'H' || bondOnUpper && layout.scaffold === 'fc-dimer');
    const fvPair = count === 1 && ((a.domain.type === 'VH' && b.domain.type === 'VL') || (a.domain.type === 'VL' && b.domain.type === 'VH'));
    const firstIndex = Math.min(a.index, b.index);
    const scfabBond = a.chain === b.chain && (
      mappedFab && partner.domain.type === 'H' && nodes.get('c' + cl.chain + 'd' + (cl.index + 1))?.scfab
      || (constantPair || fvPair) && Math.abs(a.index - b.index) === 3
        && nodes.get('c' + a.chain + 'd' + (firstIndex + (fvPair ? 2 : 1)))?.scfab
    );
    if (!(mixed && count > 2) && (hingePair && (count <= 3 || labels) || fcPair && count === 1 || mappedFab || fvPair) && (a.chain !== b.chain || scfabBond)) {
      const tracks: string[] = [];
      const lanes = count > 3 ? 1 : count;
      for (let i = 0; i < lanes; i++) {
        const side = center(a)[0] < center(b)[0] ? 1 : -1;
        const anchor = (node: DiagramNode, direction: number): DiagramPoint => {
          if (fvPair) return facingEdge(node, node === a ? b : a);
          if (aligned) {
            const [x, y] = domainAnchor(node, 'end');
            return [x + 14 * Math.sin(angle), y - 14 * Math.cos(angle)];
          }
          if (node === cl || constantPair && node === partner || node.domain.type === 'H' && node.height === 24 && count <= 2) return domainAnchor(node, 'end');
          if (bondOnUpper && node === partner) return domainAnchor(node, 'upper-hinge');
          const y = mappedFab && node === partner && node.domain.type === 'H' ? center(node)[1] - 22 : fcPair ? node.y + 23 : center(node)[1] + (i - (lanes - 1) / 2) * (lanes === 3 ? 5 : 26);
          return [center(node)[0] + direction * node.width / 2, y];
        };
        const u = anchor(a, side), v = anchor(b, -side);
        const track = scfabBond || aligned ? [u, v] : route(u, v);
        avoidRoute(track);
        const site = evidence[i];
        const attrs = bondAttributes(count > 3 ? undefined : site);
        const armBond = mappedFab && !scfabBond && track.length === 2
          ? aligned ? { path: pathData(track), label: undefined, tilt: a.angle }
            : fabBond(cl === a ? u : v, cl === a ? v : u, Boolean(bondOnUpper), cl.angle ?? 0)
          : undefined;
        tracks.push(armBond ? `<path data-bond-line="true" d="${armBond.path}" ${stroke}/>`
          : bondPaths(track, 1, stroke, ([x,y]) => include({ x, y, width: 0, height: 0 }, 5)));
        const dots = [u,v].map(([x,y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="#ffdf83" stroke="#976a21" stroke-width="1.6"/>`).join('');
        let middle: DiagramPoint | undefined = armBond?.label ?? (track.length === 2 ? [(u[0]+v[0])/2,(u[1]+v[1])/2+5.2] as const : placeBondLabel(count > 2 ? `S–S×${count}` : 'S–S', track, labelObstacles, drawingBounds));
        let leader = '';
        if (fvPair && labels) {
          const box = middle && bondLabelBox('S–S', ...middle);
          if (!scfabBond && (!box || labelObstacles.some(other => boxesOverlap(box, other, 2)))) {
            const leg = Math.floor((track.length - 1) / 2);
            const [x, y] = track[leg]!, [tx, ty] = track[leg + 1]!;
            const outside = placeAntigenLabel('S–S', [a, b].flatMap(node => diagramNodeBoxes(node, false)), labelObstacles);
            middle = [outside.x, outside.y];
            const pointer = routeInteraction([(x + tx) / 2, (y + ty) / 2], [outside.x, outside.y - 5.2],
              labelObstacles, drawingBounds, false);
            leader = `<path d="${pathData(pointer)}" fill="none" stroke="${diagramColors.bond}" stroke-width="1.5"/>`;
          }
          if (middle) {
            const badgeBox = bondLabelBox('S–S', ...middle);
            include(badgeBox, 2);
            labelObstacles.push(badgeBox);
          }
        }
        const hit = options.interactive ? `<path d="${armBond?.path ?? pathData(track)}" fill="none" stroke="transparent" stroke-width="24" pointer-events="stroke"/>` : '';
        let badge = '';
        if (labels && middle && (count !== 3 || i === 1)) {
          badge = scfabBond && fvPair
            ? `<g transform="translate(${middle[0]} ${middle[1] - 5.2}) rotate(${a.angle ?? 0}) scale(.65)">${bondLabel('S–S', [0, 5.2])}</g>`
            : bondLabel(count > 2 ? `S–S×${count}` : 'S–S', middle, aligned ? a.angle : armBond?.tilt);
        }
        bondLabels.push(`<g data-bond-ends="${from} ${to}"${attrs}>${hit}${leader}${dots}${badge}</g>`);
      }
      bondLines.push(`<g${armId} data-interaction="${xml(from)}:${xml(to)}" data-disulfide="${status}" data-bond-count="${count}">${tracks.join('')}</g>`);
      continue;
    }
    const paths = bondPaths(points, count, stroke, ([x, y]) => include({ x, y, width: 0, height: 0 }, 3));
    bondLines.push(`<g${armId} data-interaction="${xml(from)}:${xml(to)}" data-disulfide="${status}" data-bond-count="${count}"${options.interactive ? ` data-bond-ends="${from} ${to}"${bondAttributes(count === 1 ? evidence[0] : undefined)}` : ''}>${paths}</g>`);
    if (a.chain !== b.chain || fab || trackEvidence.includes('predicted') || count > 4 || Math.hypot(end[0] - start[0], end[1] - start[1]) >= 90) {
      bondLabels.push(label(count === 1 ? 'S–S' : `S–S×${count}`, points));
    }
  }
  const slots = specificitySlots(layout.nodes.flatMap(({ domain }) => domain.specificity ? [domain.specificity] : []));
  const antigens = new Map(options.specificityDisplay === 'antigen' ? collectSpecificityAntigens(molecule)
    .map(({ specificity, antigen, inferred }) => [specificity, antigen ?? inferred]) : []);
  if (callouts) labelObstacles.push(...layout.labels);
  if (options.chainLabels && !sketch) for (const node of layout.nodes) {
    if (node.index !== 0) continue;
    const label = `Chain ${node.chain + 1}`;
    const width = Math.ceil(antigenWidth(label, 18) * 1.12) + 4;
    const topEdge = diagramNodeBoxes(node, false)[0]!.y;
    const box = { x: center(node)[0] - width / 2, y: topEdge - 28, width, height: 22 };
    const obstacles = [...labelObstacles, ...routeObstacles];
    // A small horizontal shift keeps light-chain headings near their rotated domains.
    const shift = [0, -12, 12, -20, 20].find(dx =>
      !obstacles.some(item => boxesOverlap({ ...box, x: box.x + dx }, item, 3)));
    if (shift !== undefined) box.x += shift;
    else for (const obstacle of obstacles.sort((a, b) => b.y - a.y)) {
      if (boxesOverlap(box, obstacle, 3)) box.y = obstacle.y - box.height - 4;
    }
    labelObstacles.push(box);
    include(box, 4);
    svg.push(`<text data-chain-label="${node.chain + 1}" x="${box.x + width / 2}" y="${box.y + 17}" text-anchor="middle" font-size="18" font-weight="700" fill="${diagramColors.text}" pointer-events="none">${label}</text>`);
  }
  const mutationKey: { domain: string; rows: MutationRow[] }[] = [];
  type MutationRow = { name: string; color: string; declared: boolean };
  function drawMutation(row: MutationRow, x: number, y: number, anchor: 'start' | 'end'): void {
    svg.push(`<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="18" font-weight="700" fill="${row.color}" pointer-events="none"${row.declared ? ' data-declared="true" font-style="italic"' : ''} data-mutation-label="${xml(row.name)}">${xml(row.name)}</text>`);
  }
  function mutationLabels(node: DiagramNode, rows: MutationRow[]): void {
    if (!rows.length) return;
    const [cx, cy] = center(node);
    const width = Math.ceil(Math.max(...rows.map(row => antigenWidth(row.name, 18))) * 1.12) + 5;
    const height = rows.length * 22;
    const leftSide = node.fcInward ? node.fcInward === 1 : cx < initialX + layout.width / 2;
    const obstacles = [...labelObstacles, ...routeObstacles];
    for (const onLeft of [leftSide, !leftSide]) {
      for (const gap of [8, 28, 42]) for (const dy of node.domain.type === 'H' ? [0, 8, 16, 24, -12, 32, -20] : [0, -12, 12]) {
        const x = onLeft ? node.x - gap - width : node.x + node.width + gap;
        const box = { x, y: cy - height / 2 + dy, width, height };
        if (obstacles.some(obstacle => boxesOverlap(box, obstacle, 2))) continue;
        labelObstacles.push(box);
        include(box, 5);
        rows.forEach((row, i) => drawMutation(row, onLeft ? x + width : x, box.y + 17 + i * 22, onLeft ? 'end' : 'start'));
        return;
      }
    }
    const id = node.domain.id === undefined ? node.index + 1 : node.domain.id;
    mutationKey.push({ domain: `Chain ${node.chain + 1}, ${node.domain.type} (ID ${id})`, rows });
  }
  function externalLabel(text: string, owners: DiagramNode[], groupAttr: string, textAttr: string): void {
    const [first, second] = owners;
    const side = first && second && first.chain !== second.chain
      ? (center(first)[0] + center(second)[0]) / 2 < initialX + layout.width / 2 ? -1 : 1
      : undefined;
    const label = placeAntigenLabel(text, owners.flatMap(owner => diagramNodeBoxes(owner, false)), [...labelObstacles, ...routeObstacles], side);
    labelObstacles.push(label.box);
    include(label.box, 4);
    svg.push(`<g${groupAttr} pointer-events="none"><line x1="${label.leader[0][0]}" y1="${label.leader[0][1]}" x2="${label.leader[1][0]}" y2="${label.leader[1][1]}" stroke="#526c83" stroke-width="1.5"/>`
      + `<text text-anchor="middle" font-size="${ANTIGEN_SIZE}" font-weight="700" fill="${diagramColors.text}"${textAttr}>`
      + label.lines.map((line, row) => `<tspan x="${label.x}" y="${label.y + row * 22}">${xml(line)}</tspan>`).join('') + '</text></g>');
  }
  const paired = new Map<number, number>();
  if (antigens.size) for (const { vh, vl } of findFvUnits(molecule)) {
    if (vh.chain === vl.chain) continue;
    paired.set(vh.id, vl.id);
    paired.set(vl.id, vh.id);
  }
  const externalDone = new Set<string>();
  for (const node of layout.nodes) {
    const { x, y, width: w, height: h, domain, fcInward, glycanDirection } = node;
    const { type, split, specificity, modifiers } = domain;
    const [cx, cy] = center(node);
    const arm = domain.id === undefined ? undefined : arms.get(domain.id);
    const identity = `Chain ${node.chain + 1}, ${type}${domain.id === undefined ? '' : ` (ID ${domain.id})`}`;
    const antigen = specificity === undefined ? undefined : antigens.get(specificity);
    const description = specificity === undefined ? identity : `${identity} · specificity ${specificity}${antigen ? ` · ${antigen}` : ''}`;
    const source = molecule.chains[node.chain]?.domains[node.index];
    const described = describeDomainMutations(molecule, node.chain, node.index, euByDomain);
    const rows: MutationRow[] = [];
    if (labels && (domain.id === undefined || firstNode(domain.id) === node)) {
      for (const { id, name, declaredOnly } of described) {
        const color = MUTATION_CATEGORIES.find(category => category.id === fcPresetCategory(id))?.color;
        if (!color) continue;
        rows.push({ name: id === 'KIH-knob' ? 'Knob' : id === 'KIH-hole' ? 'Hole' : name, color, declared: !!declaredOnly });
      }
    }
    const mutations = options.interactive ? described : [];
    const activeIds = new Set(mutations.map(({ id }) => id));
    const activePresets = ABML_PRESETS.filter(({ id }) => activeIds.has(id));
    const hoverMutations = options.interactive ? mutationHover(mutations, modifiers, formatHover) : [];
    const hoverComments = options.interactive && source ? [...new Set(visibleAbmlComments(source).flatMap(({ key, value, managed }) => {
      const text = value.trim();
      const term = text.toUpperCase();
      if (!text || (key === 'ANTI' && text === antigen) || key === 'LENGTH' || (key === 'NOTE' && [...activeIds].some(id => id.toLowerCase() === text.toLowerCase()))) return [];
      if (key === 'MOD' && activePresets.some(preset => preset.term === term) && (managed || Object.hasOwn(MOD_TERM_LABELS, term))) return [];
      const label = key === 'MOD' && Object.hasOwn(MOD_TERM_LABELS, term) ? MOD_TERM_LABELS[term] : undefined;
      return [`${key}: ${label ? formatHover(label) : text}`];
    }))] : [];
    if (type === 'L') {
      const chain = molecule.chains[node.chain]!.domains;
      const length = molecule.sequences.find(record => record.id === domain.id && record.kind === 'ASEQ')?.value.length;
      const declared = chain[node.index]?.commentGroups.flat().find(c => c.key === 'LENGTH')?.value;
      const size = length ? `${length} aa` : declared ? `${declared} aa` : '? aa';
      hoverComments.push(`${chain[node.index-1]?.type ?? 'N'} → ${chain[node.index+1]?.type ?? 'C'} · ${size}`);
    }
    const inspectable = type === 'H' || type === 'L' ? ' data-hint-on-tap="true"' : '';
    const hover = options.interactive ? ` tabindex="0"${inspectable} data-domain-hint="${multilineAttribute(formatHover(description))}"`
      + (hoverMutations.length ? ` data-domain-mutations="${multilineAttribute(hoverMutations.join('\n'))}"` : '')
      + (hoverComments.length ? ` data-domain-comments="${multilineAttribute(hoverComments.join('\n'))}"` : '') : '';
    const facing = domain.partners.map(firstNode).find(other => other && (
      other.domain.type === type || [type, other.domain.type].sort().join(':') === 'CH1:CL'
      || [type, other.domain.type].sort().join(':') === 'VH:VL'));
    const mirror = facing ? center(facing)[0] < cx : fcInward === -1;
    const joint = modifiers.find((value): value is '>' | '@' => value === '>' || value === '@');
    svg.push(`<g data-node="${xml(node.key)}"${chainTag(node.chain)}${hover}>`);
    const slot = specificity === undefined ? undefined : slots.get(specificity);
    const section = linkerSections.get(node.key);
    if (section !== undefined) {
      if (options.interactive) svg.push(`<path data-linker-hit="true" d="${section}" fill="none" stroke="transparent" stroke-width="14" stroke-linecap="round" pointer-events="stroke"/>`);
    } else {
      if (node.angle) svg.push(`<g transform="rotate(${node.angle} ${cx} ${cy})">`);
      svg.push(glyphShape(type, node, { slot, selected: options.selected === node.key, split: split !== undefined, sheen: true,
        ...(options.interactive ? { interactive: true } : {}),
        ...(joint ? { joint, mirror } : {}) }));
    }
    if (arm?.arm.upper && type === 'CH1') {
      const description = 'Upper hinge · moves with CH1';
      const interactive = options.interactive ? ` tabindex="0" role="button" aria-label="${xml(formatHover(description))}"` : '';
      const hint = xml(arm.arm.upper + ' · ' + formatHover(description));
      svg.push(`<g data-part="upper-hinge"${interactive}${options.interactive ? ` data-hint="${hint}" data-hint-on-tap="true"` : ''}>`
        + `<rect x="${cx - upperWidth / 2}" y="${y + h}" width="${upperWidth}" height="${upperHeight}" rx="5" fill="url(#abml-aqua)" stroke="#387971" stroke-width="4"/>`);
      svg.push('</g>');
    }
    if (node.angle && section === undefined) svg.push('</g>');
    const beforeLabels = mutationKey.length;
    mutationLabels(node, rows);
    const indexed = beforeLabels !== mutationKey.length;
    if (labels && type !== 'L' && !(type === 'H' && h === 24)) {
      // Labels turn with a tilted domain so the name keeps reading along its axis.
      if (node.angle) svg.push(`<g transform="rotate(${node.angle} ${cx} ${cy})">`);
      const short = `${type}${split === undefined ? '' : `′${split < 100 ? split : '…'}`}`;
      let detail = specificity === undefined ? '' : `.${specificity.length > 4 ? `${specificity.slice(0, 4)}…` : specificity}`;
      // Short split domains have no room below the code.
      const fittedAntigen = antigen && h >= 60 ? fitAntigenInside(antigen, w - 10) : undefined;
      if (fittedAntigen) detail = antigen!;
      const hinge = type === 'H';
      const tx = cx + (joint === '@' ? (mirror ? 7 : -7) : 0);
      const kih = joint && type === 'CH3' && w >= 70 && h >= 100;
      if (kih && !rows.some(row => row.name === 'Knob' || row.name === 'Hole')) svg.push(`<text x="${cx}" y="${y+h-20}" text-anchor="middle" font-size="19" font-weight="700" fill="#30485e">${joint === '>' ? 'Knob' : 'Hole'}</text>`);
      const anchor = 'middle';
      const variable = specificity !== undefined;
      const baseline = kih ? y + 77 : cy + (hinge ? 7 : h < 60 ? 4 : detail ? (variable ? 3 : -1) : type === 'CL' ? 6 : 10);
      const size = hinge ? 21 : type === 'VHH' ? 24 : h < 60 ? 12 : short.length > 3 ? 19 : 28;
      const ink = glyphInk(type, slot);
      svg.push(`<text x="${tx}" y="${baseline}" text-anchor="${anchor}" font-size="${size}" font-weight="700" fill="${ink}">${xml(short)}</text>`);
      if (detail) svg.push(`<text x="${cx}" y="${kih ? y+29 : cy + (h < 60 ? 12 : variable ? 31 : 23)}" text-anchor="${anchor}" font-size="${fittedAntigen?.size ?? (h < 60 || detail.length > 5 ? 9 : variable && detail.length <= 3 ? 25 : 19)}" font-weight="${variable ? 700 : 400}"${fittedAntigen ? ` data-specificity-antigen="${xml(antigen!)}" textLength="${fittedAntigen.width}" lengthAdjust="spacingAndGlyphs"` : ''}${!fittedAntigen && detail.length > 13 ? ` textLength="${w - 10}" lengthAdjust="spacingAndGlyphs"` : ''} fill="${ink}">${xml(detail)}</text>`);
      const chargeX = facing || fcInward ? (mirror ? x + 12 : x + w - 12) : undefined;
      if (modifiers.includes('+')) svg.push(glyphCharge(chargeX ?? x + 12, y + h - 12, '+'));
      if (modifiers.includes('_')) svg.push(glyphCharge(chargeX ?? x + w - 12, y + h - 12, '_'));
      if (node.angle) svg.push('</g>');

      if (antigen && !fittedAntigen && !externalDone.has(node.key)) {
        const id = domain.id === undefined ? undefined : paired.get(domain.id);
        const candidate = id !== undefined ? firstNode(id) : layout.nodes.find(other =>
          other.chain === node.chain && other.index === node.index + 2 && other.domain.type !== type
          && ['VH', 'VL'].includes(other.domain.type) && ['VH', 'VL'].includes(type));
        const partner = candidate && candidate.domain.specificity === specificity && !externalDone.has(candidate.key)
          && (candidate.height < 60 || !fitAntigenInside(antigen, candidate.width - 10)) ? candidate : undefined;
        externalDone.add(node.key);
        if (partner) externalDone.add(partner.key);
        const owners = [node, ...(partner ? [partner] : [])];
        externalLabel(antigen, owners, ` data-antigen-label="${xml(antigen)}"`, ` data-specificity-antigen="${xml(antigen)}"`);
      }
    }
    if (indexed) svg.push(`<text x="${x + w - 3}" y="${y + 13}" text-anchor="end" font-size="13" font-weight="700" fill="${diagramColors.text}">[${mutationKey.length}]</text>`);
    if (glycan && glycanDirection !== undefined) {
      svg.push(glyphGlycan(...attachedGlycan(node, glycanDirection).anchor,
        { direction: glycanDirection, ...(node.glycanAtN297 ? { n297: true } : {}) }, options.interactive));
    }
    svg.push('</g>');
  }
  svg.push(...bondLines, ...bondLabels);
  if (callouts) for (const { x, y, width: w, height: h, lines } of layout.labels) {
    include({ x, y, width: w, height: h }, 2);
    svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${diagramColors.fill}" stroke="${diagramColors.frame}"/>`);
    lines.forEach((line, index) => svg.push(`<text x="${x + 12}" y="${y + 17 + index * 16}" font-size="12" fill="${index ? diagramColors.muted : diagramColors.text}">${xml(line)}</text>`));
  }
  if (mutationKey.length) {
    const width = Math.max(240, ...mutationKey.flatMap(item => item.rows.map(row => antigenWidth(row.name, 20) + 12)));
    const x = (left + right - width) / 2, keyTop = bottom;
    let y = keyTop + 20;
    svg.push('<g data-mutation-key="true">');
    for (const [index, { domain, rows }] of mutationKey.entries()) {
      svg.push(`<text x="${x}" y="${y}" font-size="15" font-weight="700" fill="${diagramColors.text}">${xml(`[${index + 1}] ${domain}`)}</text>`);
      for (const row of rows) drawMutation(row, x, y += 22, 'start');
      y += 26;
    }
    svg.push('</g>');
    include({ x, y: keyTop, width, height: y - keyTop }, 6);
  }
  if (name) {
    const lines = moleculeNameLines(name);
    const center = (left + right) / 2;
    const fontSize = 15, lineHeight = 20;
    const titleWidth = Math.max(...lines.map(line => [...line].length)) * (fontSize + 1);
    top -= lines.length * lineHeight + 16;
    left = Math.min(left, center - titleWidth / 2 - 12);
    right = Math.max(right, center + titleWidth / 2 + 12);
    svg.push(`<text data-molecule-name="true" x="${center}" y="${top + 20}" text-anchor="middle" font-size="${fontSize}" font-weight="700" fill="${diagramColors.text}">`
      + lines.map((line, index) => `<tspan x="${center}" dy="${index ? lineHeight : 0}">${xml(line)}</tspan>`).join('')
      + '</text>');
  }
  svg.push('</svg>');
  const x = Math.floor(left), y = Math.floor(top);
  const bounds = { x, y, width: Math.ceil(right) - x, height: Math.ceil(bottom) - y };
  const { width, height } = bounds;
  if (!options.transparent) svg.splice(backgroundIndex, 0, `<rect${x ? ` x="${x}"` : ''}${y ? ` y="${y}"` : ''} width="${width}" height="${height}" fill="${diagramColors.surface}"/>`);
  svg.unshift(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}" role="${options.interactive ? 'group' : 'img'}" aria-label="${title}" font-family="DiagramSans,NotoSansSC,'Arial Narrow','Helvetica Neue',Arial,sans-serif">`);
  return { svg: svg.join('\n'), bounds };
}
