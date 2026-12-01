import type { AbmlMolecule } from './abml-model.js';
import { diagramNodeBoxes, domainAnchor, hasDiagramGlycan, layoutAbml } from './abml-layout.js';
import type { DiagramNode, DiagramLayout } from './abml-layout.js';
import { attachedGlycan } from './abml-geometry.js';
import type { DiagramBox, DiagramPoint } from './abml-geometry.js';
import { bondLabelBox, placeBondLabel, routeInteraction } from './abml-routing.js';
import { ABML_PRESETS, hasAbmlPreset, visibleAbmlComments } from './abml-presets.js';
import { diagramTheme, glyphCharge, glyphGlycan, glyphInk, glyphPayload, glyphShape, specificitySlots } from './abml-glyph.js';
import { crossMabDetails, describeCrossMabBond, designedDisulfides, disulfideKey } from './crossmab.js';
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

function residueAnchor(node: DiagramNode, position: number, size: number): readonly [number, number] {
  return [center(node)[0], node.y + 4 + (node.height - 8) * (position - 1) / Math.max(size - 1, 1)];
}

function pathData(points: readonly DiagramPoint[]): string {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
}

function bondLabel(text: string, [x, y]: DiagramPoint, theme: ReturnType<typeof diagramTheme>): string {
  const box = bondLabelBox(text, x, y);
  return `<g data-bond-label="${text}" pointer-events="none"><rect x="${box.x}" y="${box.y}" width="${box.width}" height="13" rx="4" fill="${theme.surface}" stroke="${theme.bond}" stroke-opacity="0.5" stroke-width="1"/>`
    + `<text x="${x}" y="${y}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${theme.text}">${text}</text></g>`;
}

function residueBond(details: CrossMabDetails, a: DiagramNode, b: DiagramNode, theme: ReturnType<typeof diagramTheme>, options: DiagramRenderOptions,
  route: (a: DiagramPoint, b: DiagramPoint) => readonly DiagramPoint[], label: (text: string, points: readonly DiagramPoint[]) => string): string {
  const { endpoints, upper, ch1Sequence, clSequence } = details.arm;
  const fragmentLength = upper?.length ?? 0;
  const domainLength = ch1Sequence.length - fragmentLength;
  const [ax, ay] = endpoints
    ? endpoints.ch1 > domainLength
      ? [center(a)[0], a.y + a.height + 11 * (endpoints.ch1 - domainLength) / fragmentLength]
      : residueAnchor(a, endpoints.ch1, domainLength)
    : domainAnchor(a, 'upper-hinge');
  const [bx, by] = endpoints && endpoints.cl !== clSequence.length ? residueAnchor(b, endpoints.cl, clSequence.length) : domainAnchor(b, 'end');
  const title = xml(describeCrossMabBond(details));
  const interactive = options.interactive ? ` tabindex="0" role="button" aria-label="${title}"` : '';
  const points = route([ax, ay], [bx, by]);
  const path = pathData(points);
  const target = options.interactive ? `<path d="${path}" fill="none" stroke="transparent" stroke-width="14"/>` : '';
  const stroke = options.selected === a.key || options.selected === b.key ? 4 : 3;
  const proposed = details.arm.bond === 'designed';
  const dash = proposed ? ' stroke-dasharray="5 3"' : '';
  return `<g data-bond="${details.arm.ch1}"${interactive}><title>${title}</title>${target}<path d="${path}" fill="none" stroke="${theme.bond}" stroke-width="${stroke}" stroke-linecap="round"${dash}/>`
    + `<circle cx="${ax}" cy="${ay}" r="3.6" fill="${theme.surface}" stroke="${theme.bond}" stroke-width="2"/>`
    + `<circle cx="${bx}" cy="${by}" r="3.6" fill="${theme.surface}" stroke="${theme.bond}" stroke-width="2"/>`
    + label(proposed ? 'S–S?' : 'S–S', points) + '</g>';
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
    `<title>${title}</title>`,
    `<desc>Solid lines trace chain backbones. Dashes indicate linkers. Dots link stretched domain pairs. Gold S–S lines identify disulfides, with circles marking curated residue endpoints. Direct labels identify domains independently of color.</desc>`,
    `<defs><linearGradient id="abml-sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffffff" stop-opacity="${dark ? '0.22' : '0.32'}"/><stop offset="48%" stop-color="#ffffff" stop-opacity="0"/><stop offset="100%" stop-color="#0f172a" stop-opacity="${dark ? '0.2' : '0.1'}"/></linearGradient></defs>`,
    `<rect${top ? ` y="${top}"` : ''} width="${width}" height="${height - top}" fill="${theme.surface}"/>`,
  ];
  if (options.metadata !== undefined) svg.push(`<metadata>${xml(options.metadata)}</metadata>`);
  const bonds: string[] = [];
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
    const points: DiagramPoint[] = [domainAnchor(start, start.domain.type === 'L' ? 'start' : extension)];
    let end = start;
    let selectedLinker = false;
    // Keep the dash pattern continuous through adjacent linker domains and manual positions.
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
    svg.push(`<path data-linker="${xml(from)}:${xml(end.key)}" d="${pathData(points)}" data-glyph="L" fill="none" stroke="${stroke}" stroke-width="${selectedLinker ? 5.7 : 3.2}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="5 3"><title>Linker</title></path>`);
  }
  for (const { from, to, kind, disulfides, reference, lightSite } of layout.edges) {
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
    if (kind === 'interaction' && arm?.bondPositions && (arm.arm.bond === 'annotated' || arm.arm.bond === 'designed') &&
      b.domain.id !== undefined && arms.get(b.domain.id) === arm) {
      bonds.push(a.domain.type === 'CH1' ? residueBond(arm, a, b, theme, options, route, label) : residueBond(arm, b, a, theme, options, route, label));
      continue;
    }
    const referenceFab = typeof reference === 'string';
    const extension = arm?.arm.upper && a.domain.type === 'CH1' ? 'upper-hinge' : undefined;
    const [ax, ay] = kind === 'backbone' ? domainAnchor(a, extension || 'end')
      : reference === 'Cys220' ? [center(a)[0], a.y + 4] : center(a);
    const [bx, by] = kind === 'backbone' ? domainAnchor(b, 'start') : lightSite ? residueAnchor(b, lightSite.position, lightSite.length)
      : referenceFab ? [center(b)[0], b.y + b.height - 4] : center(b);
    const proposed = kind === 'interaction' && a.domain.id !== undefined && b.domain.id !== undefined
      && proposedPairs.has(disulfideKey(a.domain.id, b.domain.id));
    const dash = proposed ? ' stroke-dasharray="5 3" data-disulfide="proposed"'
      : reference ? ' stroke-dasharray="7 2" data-disulfide="reference"'
      : kind === 'interaction' && !disulfides ? ' stroke-dasharray="1 5"' : '';
    const fabAttribute = referenceFab ? ` data-reference-fab="${xml(from)}:${xml(to)}"` : '';
    const edgeTitle = kind === 'backbone' ? 'Chain backbone' : proposed ? 'Proposed disulfide · domain-level design'
      : referenceFab ? `Template reference · EU ${reference} (${a.domain.type}) to ${lightSite ? `CL Cys at domain position ${lightSite.position}` : 'CL pairing site'} · not measured`
      : reference ? `${disulfides} hinge disulfides · template reference, not measured`
      : disulfides ? `${disulfides} disulfide bond(s) · domain-level annotation` : 'Domain interaction';
    const edgeColor = disulfides ? theme.bond : kind === 'backbone' ? theme.outline : theme.muted;
    const edgeWidth = disulfides ? 3 : kind === 'backbone' ? 3 : 2.2;
    const points = route([ax, ay], [bx, by]);
    const attributes = `stroke="${edgeColor}" stroke-width="${edgeWidth}" stroke-linecap="round"${dash}${fabAttribute}`
      + (kind === 'interaction' ? ` data-interaction="${xml(from)}:${xml(to)}"` : '');
    svg.push(points.length === 2
      ? `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" ${attributes}><title>${edgeTitle}</title></line>`
      : `<path d="${pathData(points)}" fill="none" stroke-linejoin="round" ${attributes}><title>${edgeTitle}</title></path>`);
    if (disulfides && (proposed || reference || Math.hypot(bx - ax, by - ay) >= 90)) {
      const name = proposed ? 'S–S?' : disulfides === 1 ? 'S–S' : `S–S×${disulfides}`;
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
    svg.push(`<g data-node="${xml(node.key)}"${hover}>${hover ? '' : `<title>${xml(details)}</title>`}`);
    const slot = specificity === undefined ? undefined : slots.get(specificity);
    if (linkedNodes.has(node.key)) {
      if (options.interactive) svg.push(`<rect x="${cx - 9}" y="${y - 2}" width="18" height="${h + 4}" fill="transparent"/>`);
    } else {
      svg.push(glyphShape(type, node, theme, { slot, selected: options.selected === node.key, split: split !== undefined, sheen: true,
        ...(joint ? { joint, mirror: layout.scaffold === 'fc-dimer' && node.chain === fcChains[1] } : {}) }));
    }
    if (arm?.arm.upper && type === 'CH1') {
      const description = xml(`Upper hinge ${arm.arm.upper} · residues ${arm.upperEnd - arm.arm.upper.length + 1}–${arm.upperEnd} · moves with CH1`);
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
  svg.push(...bonds, ...bondLabels);
  if (callouts) for (const { x, y, width: w, height: h, lines } of layout.labels) {
    svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${theme.fill}" stroke="${theme.frame}"/>`);
    lines.forEach((line, index) => svg.push(`<text x="${x + 12}" y="${y + 17 + index * 16}" font-size="12" fill="${index ? theme.muted : theme.text}">${xml(line)}</text>`));
  }
  if (molecule.adc) svg.push(`<text x="24" y="${height - 16}" font-size="12" fill="${theme.text}">ADC · non-specific conjugation</text>`);
  svg.push('</svg>');
  return svg.join('\n');
}
