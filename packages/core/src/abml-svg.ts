import type { AbmlMolecule } from './abml-model.js';
import { domainAnchor, layoutAbml } from './abml-layout.js';
import type { DiagramNode, DiagramLayout } from './abml-layout.js';
import { ABML_PRESETS, hasAbmlPreset, visibleAbmlComments } from './abml-presets.js';
import { diagramTheme, glyphCharge, glyphGlycan, glyphInk, glyphPayload, glyphShape, specificitySlots } from './abml-glyph.js';
import { crossMabDetails, describeCrossMabBond, designedDisulfides, disulfideKey } from './crossmab.js';
import type { CrossMabDetails, StructureAnnotations } from './crossmab.js';

export interface DiagramRenderOptions {
  readonly theme?: 'light' | 'dark';
  readonly labels?: boolean;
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

function bondLabel(text: string, x: number, y: number, theme: ReturnType<typeof diagramTheme>): string {
  const width = text.length * 7 + 2;
  return `<rect x="${x - width / 2}" y="${y - 9}" width="${width}" height="11" rx="2" fill="${theme.surface}"/>`
    + `<text x="${x}" y="${y}" text-anchor="middle" font-size="10" font-weight="700" fill="${theme.text}">${text}</text>`;
}

function residueBond(details: CrossMabDetails, a: DiagramNode, b: DiagramNode, theme: ReturnType<typeof diagramTheme>, options: DiagramRenderOptions): string {
  const [ax, ay] = domainAnchor(a, 'upper-hinge');
  const [bx, by] = domainAnchor(b, 'cys');
  const title = xml(describeCrossMabBond(details));
  const interactive = options.interactive ? ` tabindex="0" role="button" aria-label="${title}"` : '';
  const path = `M${ax} ${ay}L${bx} ${by}`;
  const target = options.interactive ? `<path d="${path}" fill="none" stroke="transparent" stroke-width="14"/>` : '';
  const stroke = options.selected === a.key || options.selected === b.key ? 3.8 : 2.6;
  const proposed = details.arm.bond === 'designed';
  const dash = proposed ? ' stroke-dasharray="5 3"' : '';
  return `<g data-bond="${details.arm.ch1}"${interactive}><title>${title}</title>${target}<path d="${path}" fill="none" stroke="${theme.bond}" stroke-width="${stroke}"${dash}/>`
    + `<circle cx="${ax}" cy="${ay}" r="3.6" fill="${theme.surface}" stroke="${theme.bond}" stroke-width="2"/>`
    + `<circle cx="${bx}" cy="${by}" r="3.6" fill="${theme.surface}" stroke="${theme.bond}" stroke-width="2"/>`
    + (options.labels === false ? '' : bondLabel(proposed ? 'S–S?' : 'S–S', (ax + bx) / 2, (ay + by) / 2 - 6, theme)) + '</g>';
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
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="${options.interactive ? 'group' : 'img'}" aria-label="${title}" font-family="system-ui, sans-serif">`,
    `<title>${title}</title>`,
    `<desc>Solid lines trace chain backbones. Dots link stretched domain pairs. Gold S–S lines identify disulfides, with circles marking curated residue endpoints. Direct labels identify domains independently of color.</desc>`,
    `<rect width="${width}" height="${height}" fill="${theme.surface}"/>`,
  ];
  if (options.metadata !== undefined) svg.push(`<metadata>${xml(options.metadata)}</metadata>`);
  const bonds: string[] = [];
  const proposedPairs = new Set(designedDisulfides(molecule, options.annotations).map(({ from, to }) => disulfideKey(from, to)));
  for (const { from, to, kind, disulfides } of layout.edges) {
    const a = nodes.get(from);
    const b = nodes.get(to);
    if (!a || !b) continue;
    const arm = a.domain.id === undefined ? undefined : arms.get(a.domain.id);
    if (kind === 'interaction' && arm && arm.arm.bond !== 'removed' && b.domain.id !== undefined && arms.get(b.domain.id) === arm) {
      bonds.push(a.domain.type === 'CH1' ? residueBond(arm, a, b, theme, options) : residueBond(arm, b, a, theme, options));
      continue;
    }
    const [ax, ay] = kind === 'backbone' ? domainAnchor(a, arm ? a.domain.type === 'CH1' ? 'upper-hinge' : 'cys' : 'end') : center(a);
    const [bx, by] = kind === 'backbone' ? domainAnchor(b, 'start') : center(b);
    const proposed = kind === 'interaction' && a.domain.id !== undefined && b.domain.id !== undefined
      && proposedPairs.has(disulfideKey(a.domain.id, b.domain.id));
    const dash = proposed ? ' stroke-dasharray="5 3" data-disulfide="proposed"'
      : kind === 'interaction' && !disulfides ? ' stroke-dasharray="2 4"' : '';
    const edgeTitle = kind === 'backbone' ? 'Chain backbone' : proposed ? 'Proposed disulfide · domain-level design'
      : disulfides ? `${disulfides} disulfide bond(s) · domain-level annotation` : 'Domain interaction';
    svg.push(`<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${disulfides ? theme.bond : theme.muted}" stroke-width="${disulfides ? 2.7 : 1.8}"${dash}><title>${edgeTitle}</title></line>`);
    if (labels && disulfides && (proposed || Math.hypot(bx - ax, by - ay) >= 90)) {
      svg.push(bondLabel(proposed ? 'S–S?' : disulfides === 1 ? 'S–S' : `S–S×${disulfides}`, (ax + bx) / 2, (ay + by) / 2 - 4, theme));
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
    svg.push(glyphShape(type, node, theme, { slot, selected: options.selected === node.key, split: split !== undefined,
      ...(joint ? { joint, mirror: layout.scaffold === 'fc-dimer' && node.chain === fcChains[1] } : {}) }));
    if (arm && type === 'CH1') {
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
    } else if (arm && type === 'CL') {
      const [, end] = domainAnchor(node, 'cys');
      svg.push(`<path d="M${cx} ${y + h}V${end}" stroke="${theme.muted}" stroke-width="1.8"/>`);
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
    // Keep the pendant in the row gap, clear of the centered chain backbone.
    if (glycan && type === 'CH2' && !modifiers.includes('!')) svg.push(glyphGlycan(x + w - 16, y + h + 10, theme, true));
    svg.push('</g>');
  }
  svg.push(...bonds);
  if (callouts) for (const { x, y, width: w, height: h, lines } of layout.labels) {
    svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${theme.fill}" stroke="${theme.frame}"/>`);
    lines.forEach((line, index) => svg.push(`<text x="${x + 12}" y="${y + 17 + index * 16}" font-size="12" fill="${index ? theme.muted : theme.text}">${xml(line)}</text>`));
  }
  if (molecule.adc) svg.push(`<text x="24" y="${height - 16}" font-size="12" fill="${theme.text}">ADC · non-specific conjugation</text>`);
  svg.push('</svg>');
  return svg.join('\n');
}
