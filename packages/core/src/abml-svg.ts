import type { AbmlMolecule } from './abml-model.js';
import { diagramNodeBoxes, domainAnchor, hasDiagramGlycan, layoutAbml } from './abml-layout.js';
import type { DiagramNode, DiagramLayout } from './abml-layout.js';
import { attachedGlycan } from './abml-geometry.js';
import type { DiagramBox, DiagramPoint } from './abml-geometry.js';
import { bondLabelBox, placeBondLabel, routeInteraction } from './abml-routing.js';
import { ABML_PRESETS, hasAbmlPreset, visibleAbmlComments } from './abml-presets.js';
import { diagramTheme, glyphCharge, glyphGlycan, glyphInk, glyphPayload, glyphShape, linkerCurve, specificitySlots } from './abml-glyph.js';
import { crossMabDetails, designedDisulfides, disulfideKey, residueDisulfideDetails } from './crossmab.js';
import type { CrossMabDetails, StructureAnnotations } from './crossmab.js';

export interface DiagramRenderOptions {
  readonly theme?: 'light' | 'dark';
  readonly labels?: boolean;
  readonly chainLabels?: boolean;
  readonly comments?: boolean;
  readonly glycans?: boolean;
  readonly metadata?: string;
  readonly title?: string;
  readonly layout?: DiagramLayout;
  readonly selected?: string;
  readonly annotations?: StructureAnnotations;
  readonly interactive?: boolean;
}

function xml(value: string): string {
  return value.toWellFormed().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '�')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

const center = (node: DiagramNode) => [node.x + node.width / 2, node.y + node.height / 2] as const;

function pathData(points: readonly DiagramPoint[]): string {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
}

function bondLabel(text: string, [x, y]: DiagramPoint, theme: ReturnType<typeof diagramTheme>): string {
  const box = bondLabelBox(text, x, y);
  return `<g data-bond-label="${text}" pointer-events="none"><rect x="${box.x}" y="${box.y}" width="${box.width}" height="13" rx="4" fill="${theme.surface}" stroke="${theme.bond}" stroke-opacity="0.5" stroke-width="1"/>`
    + `<text x="${x}" y="${y}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${theme.text}">${text}</text></g>`;
}

function bondPaths(points: readonly DiagramPoint[], count: number, stroke: string): string {
  const start = points[0]!;
  const end = points[points.length - 1]!;
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = Math.hypot(dx, dy) || 1;
  // Keep pathological AbML counts renderable. The label still reports the full count.
  const tracks = Math.min(count, 64);
  const step = Math.min(5, 22 / Math.max(tracks - 1, 1));
  return Array.from({ length: tracks }, (_, i) => {
    const offset = (i - (tracks - 1) / 2) * step;
    const path = points.map(([x, y]): DiagramPoint => [x - dy * offset / length, y + dx * offset / length]);
    return path.length === 2
      ? `<line data-bond-line="true" x1="${path[0]![0]}" y1="${path[0]![1]}" x2="${path[1]![0]}" y2="${path[1]![1]}" ${stroke}/>`
      : `<path data-bond-line="true" d="${pathData(path)}" ${stroke}/>`;
  }).join('');
}

export function renderAbmlSvg(molecule: AbmlMolecule, options: DiagramRenderOptions = {}): string {
  const comments = options.comments ?? true;
  const callouts = comments && !options.interactive;
  const layout = options.layout ?? layoutAbml(molecule, !options.interactive);
  const theme = diagramTheme(options.theme);
  const labels = options.labels ?? true;
  const glycan = options.glycans ?? true;
  const title = xml(options.title ?? 'AbML domain schematic');
  const nodes = new Map(layout.nodes.map((node) => [node.key, node]));
  const arms = new Map<number, CrossMabDetails>();
  for (const details of crossMabDetails(molecule, options.annotations)) {
    arms.set(details.arm.ch1, details);
    arms.set(details.arm.cl, details);
  }
  const useLayoutSize = callouts || (options.interactive && !layout.labels.length);
  const width = useLayoutSize ? layout.width : layout.nodes.reduce((max, node) => Math.max(max, node.x + node.width + 24), molecule.adc ? 240 : 48);
  const height = useLayoutSize ? layout.height : layout.nodes.reduce((max, node) => Math.max(max, node.y + node.height + 24), 72) + (molecule.adc ? 28 : 0);
  const dark = options.theme === 'dark';
  const top = options.chainLabels && layout.nodes.some(node => node.index === 0 && node.y < 20) ? -16 : 0;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height - top}" viewBox="0 ${top} ${width} ${height - top}" role="${options.interactive ? 'group' : 'img'}" aria-label="${title}" font-family="'Inter', system-ui, sans-serif">`,
    ...(options.interactive ? [] : [`<title>${title}</title>`]),
    `<desc>Solid lines trace chain backbones. Solid curves indicate linkers. Dots link stretched domain pairs. Each gold S–S line represents a bond between domains. Direct labels identify domains independently of color.</desc>`,
    `<defs><linearGradient id="abml-sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffffff" stop-opacity="${dark ? '0.22' : '0.32'}"/><stop offset="48%" stop-color="#ffffff" stop-opacity="0"/><stop offset="100%" stop-color="#0f172a" stop-opacity="${dark ? '0.2' : '0.1'}"/></linearGradient></defs>`,
    `<rect${top ? ` y="${top}"` : ''} width="${width}" height="${height - top}" fill="${theme.surface}"/>`,
  ];
  if (options.metadata !== undefined) svg.push(`<metadata>${xml(options.metadata)}</metadata>`);
  const bondLabels: string[] = [];
  const footprints = layout.nodes.map(node => ({ key: node.key, boxes: diagramNodeBoxes(node, glycan) }));
  const labelObstacles: DiagramBox[] = [...footprints.flatMap(({ boxes }) => boxes), ...(callouts ? layout.labels : [])];
  const label = (text: string, points: readonly DiagramPoint[]): string => {
    if (!labels) return '';
    const position = placeBondLabel(text, points, labelObstacles, width, height);
    if (!position) return '';
    labelObstacles.push(bondLabelBox(text, ...position));
    return bondLabel(text, position, theme);
  };
  const proposedPairs = new Set(designedDisulfides(molecule, options.annotations).map(({ from, to }) => disulfideKey(from, to)));
  const evidenceByPair = new Map<string, { annotated: number; canonical: number; predicted: number }>();
  for (const { bond } of residueDisulfideDetails(molecule, options.annotations)) {
    const key = disulfideKey(bond.left.domainId, bond.right.domainId);
    const counts = evidenceByPair.get(key) ?? { annotated: 0, canonical: 0, predicted: 0 };
    counts[bond.evidence]++;
    evidenceByPair.set(key, counts);
  }
  const chainTag = (chain: number) => options.interactive ? ` data-chain="${chain}"` : '';
  const linkerEdges = layout.edges.filter(({ kind, from, to }) => kind === 'backbone'
    && (nodes.get(from)?.domain.type === 'L' || nodes.get(to)?.domain.type === 'L'));
  const nextLink = new Map(linkerEdges.map(({ from, to }) => [from, to]));
  const linkEnds = new Set(nextLink.values());
  const linkedNodes = new Set<string>();
  for (const [from] of nextLink) {
    const start = nodes.get(from);
    if (!start || (start.domain.type === 'L' && linkEnds.has(from))) continue;
    const arm = start.domain.id === undefined ? undefined : arms.get(start.domain.id);
    const extension = start.domain.type === 'CH1' && arm?.arm.upper ? 'upper-hinge' : 'end';
    const points: [DiagramPoint, ...DiagramPoint[]] = [domainAnchor(start, start.domain.type === 'L' ? 'start' : extension)];
    let end = start;
    let selectedLinker = false;
    // Use one path for the run, with each linker center as a waypoint.
    while ((end.domain.type === 'L' || end === start) && !linkedNodes.has(end.key)) {
      if (end.domain.type === 'L') {
        linkedNodes.add(end.key);
        selectedLinker ||= options.selected === end.key;
        points.push(center(end));
      }
      const nextKey = nextLink.get(end.key);
      const next = nextKey === undefined ? undefined : nodes.get(nextKey);
      if (!next) break;
      end = next;
    }
    points.push(domainAnchor(end, end.domain.type === 'L' ? 'end' : 'start'));
    const stroke = selectedLinker ? theme.selected : theme.text;
    svg.push(`<path data-linker="${xml(from)}:${xml(end.key)}"${chainTag(start.chain)} d="${linkerCurve(points)}" data-glyph="L" fill="none" stroke="${stroke}" stroke-width="${selectedLinker ? 5.7 : 3.2}" stroke-linecap="round" stroke-linejoin="round"><title>Linker</title></path>`);
  }
  for (const { from, to, kind, disulfides, reference } of layout.edges) {
    const a = nodes.get(from);
    const b = nodes.get(to);
    if (!a || !b || (kind === 'backbone' && (a.domain.type === 'L' || b.domain.type === 'L'))) continue;
    const arm = a.domain.id === undefined ? undefined : arms.get(a.domain.id);
    const route = (start: DiagramPoint, end: DiagramPoint): readonly DiagramPoint[] => {
      if (kind === 'backbone') return [start, end];
      const obstacles = footprints.flatMap(({ key, boxes }) => key === from || key === to ? boxes.slice(1) : boxes);
      // An intra-chain pair must remain distinct from the backbone even without an intervening glyph.
      const detour = a.chain === b.chain && Math.abs(start[0] - end[0]) < 16;
      return routeInteraction(start, end, obstacles, width, height, detour);
    };
    const fab = kind === 'interaction' && arm?.bondPositions && (arm.residueBond || arm.arm.bond === 'annotated' || arm.arm.bond === 'designed')
      && b.domain.id !== undefined && arms.get(b.domain.id) === arm ? arm : undefined;
    const bondOnUpper = fab?.arm.upper && fab.bondPositions && fab.bondPositions.ch1 > fab.upperEnd - fab.arm.upper.length;
    const extension = arm?.arm.upper && a.domain.type === 'CH1' ? 'upper-hinge' : 'end';
    const start = kind === 'backbone' ? domainAnchor(a, extension)
      : bondOnUpper && a.domain.id === fab?.arm.ch1 ? domainAnchor(a, 'upper-hinge') : center(a);
    const end = kind === 'backbone' ? domainAnchor(b, 'start')
      : bondOnUpper && b.domain.id === fab?.arm.ch1 ? domainAnchor(b, 'upper-hinge') : center(b);
    const points = route(start, end);
    const interaction = kind === 'interaction' ? ` data-interaction="${xml(from)}:${xml(to)}"` : '';
    const count = Math.max(disulfides, fab ? 1 : 0);
    if (!count) {
      const attributes = `stroke="${kind === 'backbone' ? theme.outline : theme.muted}" stroke-width="${kind === 'backbone' ? 3 : 2.2}" stroke-linecap="round"`
        + (kind === 'interaction' ? ' stroke-dasharray="1 5"' : '');
      const title = `<title>${kind === 'backbone' ? 'Chain backbone' : 'Domain interaction'}</title>`;
      const chain = kind === 'backbone' && a.chain === b.chain ? chainTag(a.chain) : '';
      svg.push(points.length === 2
        ? `<line x1="${start[0]}" y1="${start[1]}" x2="${end[0]}" y2="${end[1]}" ${attributes}${interaction}${chain}>${title}</line>`
        : `<path d="${pathData(points)}" fill="none" stroke-linejoin="round" ${attributes}${interaction}${chain}>${title}</path>`);
      continue;
    }
    const key = a.domain.id === undefined || b.domain.id === undefined ? '' : disulfideKey(a.domain.id, b.domain.id);
    const evidence = evidenceByPair.get(key);
    const status = fab?.arm.bond === 'designed' || proposedPairs.has(key) ? 'proposed' : reference ? 'reference'
      : fab?.arm.bond === 'annotated' || evidence?.annotated === count ? 'annotated' : evidence?.canonical === count ? 'canonical'
      : evidence?.predicted === count ? 'predicted' : 'declared';
    const dash = { proposed: '5 3', reference: '7 2', predicted: '6 3', canonical: '', annotated: '', declared: '' }[status];
    const description = `${a.domain.type} to ${b.domain.type} · ${count} disulfide bond${count === 1 ? '' : 's'} · ${status === 'reference' ? 'template reference' : status}`;
    const referenceFab = typeof reference === 'string' ? ` data-reference-fab="${xml(from)}:${xml(to)}"` : '';
    const armId = fab ? ` data-bond="${fab.arm.ch1}"` : '';
    const stroke = `fill="none" stroke="${theme.bond}" stroke-width="${count > 4 ? 1.5 : 2.5}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}`;
    svg.push(`<g${armId}${interaction}${referenceFab} data-disulfide="${status}" data-bond-count="${count}"><title>${description}</title>${bondPaths(points, count, stroke)}</g>`);
    if (fab || dash || count > 4 || Math.hypot(end[0] - start[0], end[1] - start[1]) >= 90) {
      const name = status === 'proposed' ? 'S–S?' : count === 1 ? 'S–S' : `S–S×${count}`;
      bondLabels.push(label(reference ? `${name} ref.` : name, points));
    }
  }
  const slots = specificitySlots(layout.nodes.flatMap(({ domain }) => domain.specificity ? [domain.specificity] : []));
  const fcChains = [...new Set(layout.nodes.filter(({ role }) => role === 'fc').map(({ chain }) => chain))];
  for (const node of layout.nodes) {
    const { x, y, width: w, height: h, domain } = node;
    const { type, split, specificity, modifiers } = domain;
    const [cx, cy] = center(node);
    const arm = domain.id === undefined ? undefined : arms.get(domain.id);
    const description = [`Chain ${node.chain + 1}, ${type}`, domain.id === undefined ? '' : `ID ${domain.id}`, specificity === undefined ? '' : `specificity ${specificity}`].filter(Boolean).join(' · ');
    const domainComments = comments ? visibleAbmlComments(domain) : [];
    const hoverComments = options.interactive ? domainComments.filter(({ key }) => key !== 'LENGTH') : [];
    const hover = hoverComments.length ? ` data-domain-comments="${hoverComments.map(({ key, value }) => xml(`${key}: ${value.trim()}`)).join('&#10;')}"` : '';
    const joint = modifiers.find((value): value is '>' | '@' => value === '>' || value === '@');
    const details = [description, ...(options.interactive ? [] : domainComments.map(({ key, value }) => `${key}: ${value}`))].join(' · ');
    svg.push(`<g data-node="${xml(node.key)}"${chainTag(node.chain)}${hover}>${hover ? '' : `<title>${xml(details)}</title>`}`);
    const slot = specificity === undefined ? undefined : slots.get(specificity);
    if (linkedNodes.has(node.key)) {
      if (options.interactive) svg.push(`<rect x="${cx - 9}" y="${y - 2}" width="18" height="${h + 4}" fill="transparent"/>`);
    } else {
      svg.push(glyphShape(type, node, theme, { slot, selected: options.selected === node.key, split: split !== undefined, sheen: true,
        ...(joint ? { joint, mirror: layout.scaffold === 'fc-dimer' && node.chain === fcChains[1] } : {}) }));
    }
    if (arm?.arm.upper && type === 'CH1') {
      const description = 'Upper hinge · moves with CH1';
      const interactive = options.interactive ? ` tabindex="0" role="button" aria-label="${description}"` : '';
      const [, end] = domainAnchor(node, 'upper-hinge');
      const thickness = options.selected === node.key ? 10 : 7;
      svg.push(`<g data-part="upper-hinge"${interactive}><title>${description}</title><path d="M${cx} ${y + h}V${end}" stroke="${theme.text}" stroke-width="${thickness}"/><path d="M${cx} ${y + h}V${end}" stroke="transparent" stroke-width="18"/>`);
      if (labels && arm.arm.upper.length <= 9) {
        const other = nodes.get(`c${arm.cl.chain}d${arm.cl.index}`);
        const labelToLeft = other !== undefined && other.x > x;
        svg.push(`<text x="${cx + (labelToLeft ? -7 : 7)}" y="${y + h + 11}" text-anchor="${labelToLeft ? 'end' : 'start'}" font-size="9" fill="${theme.text}">${xml(arm.arm.upper)}</text>`);
      }
      svg.push('</g>');
    }
    if (labels && type !== 'L') {
      const short = `${type}${split === undefined ? '' : `′${split < 100 ? split : '…'}`}`;
      const presets = ABML_PRESETS.filter((item) => item.domain === type && item.term && hasAbmlPreset(domain, item)).map(({ name }) => name);
      const detail = specificity === undefined ? presets.join(' / ') : `.${specificity.length > 4 ? `${specificity.slice(0, 4)}…` : specificity}`;
      const inline = type === 'H' ? '' : detail;
      const tx = cx + (type === 'H' ? 12 : 0);
      const ink = glyphInk(type, theme, slot);
      svg.push(`<text x="${tx}" y="${cy + (inline ? 1 : 4)}" text-anchor="middle" font-size="12" font-weight="700" fill="${ink}">${xml(short)}</text>`);
      if (inline) svg.push(`<text x="${cx}" y="${cy + 12}" text-anchor="middle" font-size="9"${detail.length > 13 ? ` textLength="${w - 10}" lengthAdjust="spacingAndGlyphs"` : ''} fill="${ink}">${xml(detail)}</text>`);
    }
    if (modifiers.includes('^')) svg.push(glyphPayload(x + w - 6, y + 5, theme.payload));
    if (modifiers.includes('+')) svg.push(glyphCharge(x + 6, y + h - 6, '+', theme));
    if (modifiers.includes('_')) svg.push(glyphCharge(x + w - 6, y + h - 6, '_', theme));
    if (glycan && hasDiagramGlycan(node)) svg.push(glyphGlycan(...attachedGlycan(node).anchor, theme, true));
    svg.push('</g>');
    if (options.chainLabels && node.index === 0) {
      svg.push(`<text x="${cx}" y="${y - 8}" text-anchor="middle" font-size="10" font-weight="700" fill="${theme.text}">Chain ${node.chain + 1}</text>`);
    }
  }
  svg.push(...bondLabels);
  if (callouts) for (const { x, y, width: w, height: h, lines } of layout.labels) {
    svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${theme.fill}" stroke="${theme.frame}"/>`);
    lines.forEach((line, index) => svg.push(`<text x="${x + 12}" y="${y + 17 + index * 16}" font-size="12" fill="${index ? theme.muted : theme.text}">${xml(line)}</text>`));
  }
  if (molecule.adc) svg.push(`<text x="24" y="${height - 16}" font-size="12" fill="${theme.text}">ADC · non-specific conjugation</text>`);
  svg.push('</svg>');
  return svg.join('\n');
}
