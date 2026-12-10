import { collectSpecificityAntigens } from './abml-edit.js';
import type { AbmlMolecule } from './abml-model.js';
import { diagramComments, diagramNodeBoxes, domainAnchor, layoutAbml } from './abml-layout.js';
import type { DiagramEdge, DiagramNode, DiagramLayout } from './abml-layout.js';
import { attachedGlycan } from './abml-geometry.js';
import type { DiagramBox, DiagramPoint } from './abml-geometry.js';
import { bondLabelBox, offsetRoute, placeBondLabel, routeInteraction } from './abml-routing.js';
import { ABML_PRESETS, MOD_TERM_LABELS, visibleAbmlComments } from './abml-presets.js';
import { describeDomainMutations } from './fc-engineering.js';
import type { DomainMutationDescription, EuByDomain } from './fc-engineering.js';
import { diagramColors, glyphCharge, glyphGlycan, glyphInk, glyphShape, linkerCurve, specificitySlots } from './abml-glyph.js';
import { diagramCrossMabArms, disulfideKey } from './crossmab.js';
import type { DiagramCrossMabArm, ResidueDisulfide, StructureAnnotations } from './crossmab.js';
import { bindDomainAnnotationsSync } from './domain-annotations.js';
import type { DomainAnnotation, DomainAnnotationBinding } from './domain-annotations.js';
import { normalizeMoleculeName } from './molecule-name.js';

export type SpecificityDisplay = 'code' | 'antigen';

export interface DiagramRenderOptions {
  readonly formatHoverText?: (text: string) => string;
  readonly specificityDisplay?: SpecificityDisplay;
  readonly labels?: boolean;
  readonly chainLabels?: boolean;
  readonly comments?: boolean;
  readonly pdfMutationKey?: boolean;
  readonly glycans?: boolean;
  readonly metadata?: string;
  readonly title?: string;
  readonly moleculeName?: string;
  readonly layout?: DiagramLayout;
  readonly automaticLayout?: DiagramLayout;
  readonly selected?: string;
  readonly annotations?: StructureAnnotations;
  readonly domainAnnotations?: readonly DomainAnnotation[];
  readonly bindings?: ReadonlyMap<number, DomainAnnotationBinding>;
  readonly interactive?: boolean;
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

const center = (node: DiagramNode) => [node.x + node.width / 2, node.y + node.height / 2] as const;

function pathData(points: readonly DiagramPoint[]): string {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
}

function bondLabel(text: string, [x, y]: DiagramPoint): string {
  const box = bondLabelBox(text, x, y);
  return `<g data-bond-label="${text}" pointer-events="none"><rect x="${box.x}" y="${box.y}" width="${box.width}" height="13" rx="4" fill="${diagramColors.surface}" stroke="${diagramColors.bond}" stroke-opacity="0.5" stroke-width="1"/>`
    + `<text x="${x}" y="${y}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${diagramColors.text}">${text}</text></g>`;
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

function fitAntigenLabel(label: string, width: number): { text: string; size: number } {
  const glyphs = [...new Intl.Segmenter().segment(label)].map(({ segment }) => segment);
  const advance = (glyph: string) => /^[MW@%mw]$/.test(glyph) ? 1.04
    : /^[\x20-\x7e]$/.test(glyph) ? 0.85 : 1.2;
  const fullWidth = glyphs.reduce((sum, glyph) => sum + advance(glyph), 0);
  const size = Math.min(9, Math.floor(width * 10 / fullWidth) / 10);
  if (size >= 7) return { text: label, size };
  let units = advance('…');
  let text = '';
  for (const glyph of glyphs) {
    units += advance(glyph);
    if (units * 7 > width) break;
    text += glyph;
  }
  return { text: text + '…', size: 7 };
}

export function renderAbmlSvg(molecule: AbmlMolecule, options: DiagramRenderOptions = {}): string {
  return renderAbmlDiagram(molecule, options).svg;
}

export function renderAbmlDiagram(molecule: AbmlMolecule, options: DiagramRenderOptions = {}): { svg: string; bounds: DiagramBox } {
  const bindings = options.bindings ?? bindDomainAnnotationsSync(molecule, options.domainAnnotations);
  const comments = options.comments ?? true;
  const callouts = comments && !options.interactive;
  const layout = options.layout ?? layoutAbml(molecule, callouts, bindings);
  const labels = options.labels ?? true;
  const glycan = options.glycans ?? true;
  const name = normalizeMoleculeName(options.moleculeName);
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
  const include = (box: DiagramBox, margin: number): void => {
    left = Math.min(left, box.x - margin);
    top = Math.min(top, box.y - margin);
    right = Math.max(right, box.x + box.width + margin);
    bottom = Math.max(bottom, box.y + box.height + margin);
  };
  const svg = [
    ...(options.interactive ? [] : [`<title>${title}</title>`]),
    `<desc>Solid lines trace chain backbones. Solid curves indicate linkers. Each gold S–S line represents a bond between domains. Direct labels identify domains independently of color.</desc>`,
    `<defs><linearGradient id="abml-sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffffff" stop-opacity="0.32"/><stop offset="48%" stop-color="#ffffff" stop-opacity="0"/><stop offset="100%" stop-color="#0f172a" stop-opacity="0.1"/></linearGradient></defs>`,
  ];
  if (options.metadata !== undefined) svg.push(`<metadata>${xml(options.metadata)}</metadata>`);
  const bondLabels: string[] = [];
  const footprints = layout.nodes.filter(node => node.domain.type !== 'L').map(node => ({ key: node.key, boxes: diagramNodeBoxes(node, glycan) }));
  const labelObstacles: DiagramBox[] = footprints.flatMap(({ boxes }) => boxes);
  for (const { boxes } of footprints) for (const box of boxes) include(box, 4);
  for (const node of layout.nodes) {
    if (options.chainLabels && node.index === 0) {
      const width = `Chain ${node.chain + 1}`.length * 6;
      include({ x: center(node)[0] - width / 2, y: node.y - 20, width, height: 13 }, 4);
    }
    if (node.domain.type === 'CH1' && node.domain.id !== undefined && arms.get(node.domain.id)?.arm.upper) {
      include({ x: node.x, y: node.y + node.height, width: node.width, height: 15 }, 4);
    }
  }
  if (layout.labels.length && !callouts) {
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
    evidence.push(bond);
    evidenceByPair.set(key, evidence);
  }
  const euByDomain: EuByDomain = new Map([...bindings].flatMap(([id, { eu }]) => eu ? [[id, eu] as const] : []));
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
      const curve = linkerCurve(start, end, index - first + 1, Math.hypot(dx, dy));
      curve.sections.forEach((section, offset) => linkerSections.set(keyAt(first + offset), section));
      const selected = curve.sections.some((_, offset) => keyAt(first + offset) === options.selected);
      include(curve.bounds, 4);
      svg.push(`<path data-linker="${xml(from)}:${xml(to)}"${chainTag(chain)} d="${curve.path}" data-glyph="L" fill="none" stroke="${selected ? diagramColors.selected : diagramColors.text}" stroke-width="${selected ? 5.7 : 3.2}" stroke-linecap="round"${options.interactive ? ' pointer-events="none"' : ''}><title>Linker</title></path>`);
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
      svg.push(`<line x1="${start[0]}" y1="${start[1]}" x2="${end[0]}" y2="${end[1]}" stroke="${diagramColors.outline}" stroke-width="3" stroke-linecap="round"${chainTag(a.chain)}><title>Chain backbone</title></line>`);
      continue;
    }
    const points = route(start, end);
    const trackEvidence: readonly BondStatus[] = evidence.length ? evidence.map(bond => bond.evidence) : fab ? ['annotated'] : [];
    const status = trackEvidence.length === count && trackEvidence.every(item => item === trackEvidence[0]) ? trackEvidence[0] : 'declared';
    const description = `${a.domain.type} to ${b.domain.type} · ${count} disulfide bond${count === 1 ? '' : 's'} · ${status}`;
    const armId = fab ? ` data-bond="${fab.arm.ch1}"` : '';
    const stroke = `fill="none" stroke="${diagramColors.bond}" stroke-width="${count > 4 ? 1.5 : 2.5}" stroke-linecap="round" stroke-linejoin="round"`;
    const paths = bondPaths(points, count, stroke, ([x, y]) => include({ x, y, width: 0, height: 0 }, 3));
    svg.push(`<g${armId} data-interaction="${xml(from)}:${xml(to)}" data-disulfide="${status}" data-bond-count="${count}"><title>${description}</title>${paths}</g>`);
    if (fab || trackEvidence.includes('predicted') || count > 4 || Math.hypot(end[0] - start[0], end[1] - start[1]) >= 90) {
      bondLabels.push(label(count === 1 ? 'S–S' : `S–S×${count}`, points));
    }
  }
  const slots = specificitySlots(layout.nodes.flatMap(({ domain }) => domain.specificity ? [domain.specificity] : []));
  const antigens = new Map(options.specificityDisplay === 'antigen' ? collectSpecificityAntigens(molecule)
    .map(({ specificity, antigen, inferred }) => [specificity, antigen ?? inferred]) : []);
  const formatHover = options.formatHoverText ?? ((text: string) => text);
  const mutationKey: { domain: string; names: string[] }[] = [];
  for (const node of layout.nodes) {
    const { x, y, width: w, height: h, domain, fcInward, glycanDirection } = node;
    const { type, split, specificity, modifiers } = domain;
    const [cx, cy] = center(node);
    const arm = domain.id === undefined ? undefined : arms.get(domain.id);
    const identity = `Chain ${node.chain + 1}, ${type}${domain.id === undefined ? '' : options.interactive ? ` (ID ${domain.id})` : ` · ID ${domain.id}`}`;
    const antigen = specificity === undefined ? undefined : antigens.get(specificity);
    const description = specificity === undefined ? identity : `${identity} · specificity ${specificity}${antigen ? ` · ${antigen}` : ''}`;
    const source = comments ? molecule.chains[node.chain]?.domains[node.index] : undefined;
    const eu = domain.id === undefined ? undefined : euByDomain.get(domain.id);
    const templatePdf = options.pdfMutationKey && !eu && /^CH\d$/.test(type)
      && !molecule.sequences.some(record => record.id === domain.id && record.kind === 'ASEQ');
    const described = options.interactive || eu || templatePdf
      ? describeDomainMutations(molecule, node.chain, node.index, euByDomain) : [];
    const mutations = options.interactive ? described : [];
    const activeIds = new Set(mutations.map(({ id }) => id));
    const activePresets = ABML_PRESETS.filter(({ id }) => activeIds.has(id));
    const hoverMutations = options.interactive ? mutationHover(mutations, modifiers, formatHover) : [];
    const hoverComments = options.interactive && source ? [...new Set(visibleAbmlComments(source).flatMap(({ key, value, managed }) => {
      const text = value.trim();
      const term = text.toUpperCase();
      if (!text || key === 'LENGTH' || (key === 'NOTE' && [...activeIds].some(id => id.toLowerCase() === text.toLowerCase()))) return [];
      if (key === 'MOD' && activePresets.some(preset => preset.term === term) && (managed || Object.hasOwn(MOD_TERM_LABELS, term))) return [];
      const label = key === 'MOD' && Object.hasOwn(MOD_TERM_LABELS, term) ? MOD_TERM_LABELS[term] : undefined;
      return [`${key}: ${label ? formatHover(label) : text}`];
    }))] : [];
    const hover = options.interactive ? ` data-domain-hint="${multilineAttribute(formatHover(description))}"`
      + (hoverMutations.length ? ` data-domain-mutations="${multilineAttribute(hoverMutations.join('\n'))}"` : '')
      + (hoverComments.length ? ` data-domain-comments="${multilineAttribute(hoverComments.join('\n'))}"` : '') : '';
    const joint = modifiers.find((value): value is '>' | '@' => value === '>' || value === '@');
    const details = options.interactive ? '' : `<title>${xml([description, ...(source ? diagramComments(source).map(({ key, value }) => `${key}: ${value}`) : [])].join(' · '))}</title>`;
    svg.push(`<g data-node="${xml(node.key)}"${chainTag(node.chain)}${hover}>${details}`);
    const slot = specificity === undefined ? undefined : slots.get(specificity);
    const section = linkerSections.get(node.key);
    if (section !== undefined) {
      if (options.interactive) svg.push(`<path data-linker-hit="true" d="${section}" fill="none" stroke="transparent" stroke-width="14" stroke-linecap="round" pointer-events="stroke"/>`);
    } else {
      svg.push(glyphShape(type, node, { slot, selected: options.selected === node.key, split: split !== undefined, sheen: true,
        ...(options.interactive ? { interactive: true } : {}),
        ...(joint ? { joint, mirror: fcInward === -1 } : {}) }));
    }
    if (arm?.arm.upper && type === 'CH1') {
      const description = 'Upper hinge · moves with CH1';
      const interactive = options.interactive ? ` tabindex="0" role="button" aria-label="${xml(formatHover(description))}"` : '';
      const [, end] = domainAnchor(node, 'upper-hinge');
      const thickness = options.selected === node.key ? 10 : 7;
      svg.push(`<g data-part="upper-hinge"${interactive}>${options.interactive ? '' : `<title>${description}</title>`}<path d="M${cx} ${y + h}V${end}" stroke="${diagramColors.text}" stroke-width="${thickness}"/>${options.interactive ? `<path d="M${cx} ${y + h}V${end}" stroke="transparent" stroke-width="18"/>` : ''}`);
      if (labels && arm.arm.upper.length <= 9) {
        const other = nodes.get(`c${arm.cl.chain}d${arm.cl.index}`);
        const labelToLeft = other !== undefined && other.x > x;
        svg.push(`<text x="${cx + (labelToLeft ? -7 : 7)}" y="${y + h + 11}" text-anchor="${labelToLeft ? 'end' : 'start'}" font-size="9" fill="${diagramColors.text}">${xml(arm.arm.upper)}</text>`);
      }
      svg.push('</g>');
    }
    if (labels && type !== 'L') {
      const short = `${type}${split === undefined ? '' : `′${split < 100 ? split : '…'}`}`;
      const confirmed = domain.id === undefined || firstNode(domain.id) !== node ? undefined : eu?.presets;
      const presetNames = described.filter(({ id }) => ABML_PRESETS.some(item => item.id === id && item.term)
        && (options.interactive || templatePdf || confirmed?.includes(id) || id.startsWith('IHH-AAA-'))).map(({ name }) => name);
      let detail = specificity === undefined ? presetNames.join(' / ') : `.${specificity.length > 4 ? `${specificity.slice(0, 4)}…` : specificity}`;
      const fittedAntigen = antigen ? fitAntigenLabel(antigen, w - 10) : undefined;
      if (fittedAntigen) detail = fittedAntigen.text;
      if (options.pdfMutationKey && specificity === undefined && /^CH\d$/.test(type) && detail.length > 13) {
        const address = domain.id === undefined ? `domain ${node.index + 1}` : `ID ${domain.id}`;
        mutationKey.push({ domain: `Chain ${node.chain + 1}, ${short} (${address})`, names: presetNames });
        detail = `[${mutationKey.length}]`;
      }
      const mutationLabel = options.interactive && specificity === undefined && presetNames.length ? ` data-mutation-label="${xml(detail)}"` : '';
      const hinge = type === 'H';
      const tx = hinge ? cx + (fcInward ?? 1) * 8 : cx;
      const anchor = hinge ? fcInward === -1 ? 'end' : 'start' : 'middle';
      const ink = glyphInk(type, slot);
      svg.push(`<text x="${tx}" y="${cy + (detail ? 1 : 4)}" text-anchor="${anchor}" font-size="12" font-weight="700" fill="${ink}">${xml(short)}</text>`);
      if (detail) svg.push(`<text x="${tx}" y="${cy + 12}" text-anchor="${anchor}" font-size="${fittedAntigen?.size ?? 9}"${antigen ? ` data-specificity-antigen="${xml(antigen)}"` : ''}${!fittedAntigen && detail.length > 13 ? ` textLength="${w - 10}" lengthAdjust="spacingAndGlyphs"` : ''} fill="${ink}"${mutationLabel}>${xml(detail)}</text>`);
    }
    const innerChargeX = fcInward === undefined ? undefined : fcInward === 1 ? x + w - 6 : x + 6;
    if (modifiers.includes('+')) svg.push(glyphCharge(innerChargeX ?? x + 6, y + h - 6, '+', !options.interactive));
    if (modifiers.includes('_')) svg.push(glyphCharge(innerChargeX ?? x + w - 6, y + h - 6, '_', !options.interactive));
    if (glycan && glycanDirection !== undefined) {
      svg.push(glyphGlycan(...attachedGlycan(node, glycanDirection).anchor,
        { direction: glycanDirection, site: type === 'CH3' ? 'CH3' : 'CH2', ...(node.glycanAtN297 ? { n297: true } : {}) }, !options.interactive));
    }
    svg.push('</g>');
    if (options.chainLabels && node.index === 0) {
      svg.push(`<text x="${cx}" y="${y - 8}" text-anchor="middle" font-size="10" font-weight="700" fill="${diagramColors.text}">Chain ${node.chain + 1}</text>`);
    }
  }
  svg.push(...bondLabels);
  if (callouts) for (const { x, y, width: w, height: h, lines } of layout.labels) {
    include({ x, y, width: w, height: h }, 2);
    svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${diagramColors.fill}" stroke="${diagramColors.frame}"/>`);
    lines.forEach((line, index) => svg.push(`<text x="${x + 12}" y="${y + 17 + index * 16}" font-size="12" fill="${index ? diagramColors.muted : diagramColors.text}">${xml(line)}</text>`));
  }
  if (mutationKey.length) {
    const width = Math.min(340, Math.max(180, right - left - 24));
    const x = (left + right - width) / 2, keyTop = bottom;
    let y = keyTop + 12;
    svg.push('<g data-pdf-mutation-key="true">');
    for (const [index, { domain, names }] of mutationKey.entries()) {
      svg.push(`<text x="${x}" y="${y}" font-size="11" font-weight="700" fill="${diagramColors.text}">${xml(`[${index + 1}] ${domain}`)}</text>`);
      const lines: string[] = [];
      let line = '';
      for (const name of names) {
        const joined = line ? `${line} / ${name}` : name;
        // Keep names intact and allow for wide characters in the PDF font.
        if (line && joined.length * 7 > width) { lines.push(line); line = name; }
        else line = joined;
      }
      lines.push(line);
      for (const labelLine of lines) {
        y += 15;
        svg.push(`<text x="${x}" y="${y}" font-size="11" fill="${diagramColors.text}">${xml(labelLine)}</text>`);
      }
      y += 20;
    }
    svg.push('</g>');
    include({ x, y: keyTop, width, height: y - keyTop - 12 }, 6);
  }
  if (name) {
    const lines = moleculeNameLines(name);
    const center = (left + right) / 2;
    const fontSize = 15, lineHeight = 20;
    const titleWidth = Math.max(...lines.map(line => [...line].length)) * (fontSize + 1);
    top -= lines.length * lineHeight + 16;
    left = Math.min(left, center - titleWidth / 2 - 12);
    right = Math.max(right, center + titleWidth / 2 + 12);
    svg.push(`<text data-molecule-name="true" x="${center}" y="${top + 20}" text-anchor="middle" font-size="${fontSize}" font-weight="650" fill="${diagramColors.text}">`
      + lines.map((line, index) => `<tspan x="${center}" dy="${index ? lineHeight : 0}">${xml(line)}</tspan>`).join('')
      + '</text>');
  }
  svg.push('</svg>');
  const x = Math.floor(left), y = Math.floor(top);
  const bounds = { x, y, width: Math.ceil(right) - x, height: Math.ceil(bottom) - y };
  const { width, height } = bounds;
  svg.splice(options.interactive ? 2 : 3, 0, `<rect${x ? ` x="${x}"` : ''}${y ? ` y="${y}"` : ''} width="${width}" height="${height}" fill="${diagramColors.surface}"/>`);
  svg.unshift(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}" role="${options.interactive ? 'group' : 'img'}" aria-label="${title}" font-family="'Inter', system-ui, sans-serif">`);
  return { svg: svg.join('\n'), bounds };
}
