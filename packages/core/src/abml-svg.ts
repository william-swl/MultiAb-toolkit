import type { AbmlMolecule } from './abml-model.js';
import { layoutAbml } from './abml-layout.js';
import type { DiagramLayout, DiagramNode } from './abml-layout.js';
import { ABML_PRESETS, hasAbmlPreset, visibleAbmlComments } from './abml-presets.js';

export interface DiagramRenderOptions {
  readonly theme?: 'light' | 'dark';
  readonly labels?: boolean;
  readonly comments?: boolean;
  readonly glycans?: boolean;
  readonly metadata?: string;
  readonly title?: string;
  readonly layout?: DiagramLayout;
  readonly selected?: string;
}

const light = { surface: '#fcfcfb', text: '#0b0b0b', muted: '#52514e', frame: '#d8d8d0', fill: '#f0efec', heavy: '#2a78d6', light: '#eb6834', tcr: '#1baf7a' };
const dark = { surface: '#1a1a19', text: '#f0efec', muted: '#c3c2b7', frame: '#4f504e', fill: '#313432', heavy: '#3987e5', light: '#d95926', tcr: '#199e70' };
const tcr = new Set(['VA', 'CA', 'VB', 'CB', 'VG', 'CG', 'VD', 'CD']);

function xml(value: string): string {
  return value.toWellFormed().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '�')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

const center = (node: DiagramNode) => [node.x + node.width / 2, node.y + node.height / 2] as const;

export function renderAbmlSvg(molecule: AbmlMolecule, options: DiagramRenderOptions = {}): string {
  const layout = options.layout ?? layoutAbml(molecule);
  const theme = options.theme === 'dark' ? dark : light;
  const comments = options.comments ?? true;
  const labels = options.labels ?? true;
  const glycan = options.glycans ?? true;
  const title = xml(options.title ?? 'AbML domain schematic');
  const nodes = new Map(layout.nodes.map((node) => [node.key, node]));
  const width = comments ? layout.width : layout.nodes.reduce((max, node) => Math.max(max, node.x + node.width + 24), molecule.adc ? 240 : 48);
  const height = comments ? layout.height : layout.nodes.reduce((max, node) => Math.max(max, node.y + node.height + 24), 72) + (molecule.adc ? 28 : 0);
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}" font-family="system-ui, sans-serif">`,
    `<title>${title}</title>`,
    `<desc>Solid lines are chain backbones; dashed lines are domain interactions. S–S denotes an annotated disulfide count. Labels identify domains independently of color.</desc>`,
    `<rect width="${width}" height="${height}" fill="${theme.surface}"/>`,
  ];
  if (options.metadata !== undefined) svg.push(`<metadata>${xml(options.metadata)}</metadata>`);
  for (const { from, to, kind, disulfides } of layout.edges) {
    const a = nodes.get(from);
    const b = nodes.get(to);
    if (!a || !b) continue;
    const [ax, ay] = center(a);
    const [bx, by] = center(b);
    const dash = kind === 'interaction' ? ' stroke-dasharray="4 5"' : '';
    const edgeTitle = kind === 'backbone' ? 'Chain backbone' : disulfides ? `${disulfides} disulfide bond(s)` : 'Domain interaction';
    svg.push(`<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${theme.muted}" stroke-width="2"${dash}><title>${edgeTitle}</title></line>`);
    if (disulfides && Math.hypot(bx - ax, by - ay) >= 90) {
      const text = `S–S×${disulfides}`;
      const cx = (ax + bx) / 2;
      const cy = (ay + by) / 2;
      svg.push(`<text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="10" fill="${theme.text}" stroke="${theme.surface}" stroke-width="3" paint-order="stroke">${text}</text>`);
    }
  }
  const fcChains = [...new Set(layout.nodes.filter(({ role }) => role === 'fc').map(({ chain }) => chain))];
  for (const node of layout.nodes) {
    const { x, y, width: w, height: h, domain } = node;
    const { type, split, specificity, modifiers } = domain;
    const [cx, cy] = center(node);
    const outline = tcr.has(type) ? theme.tcr : type === 'VL' || type === 'CL' ? theme.light : ['L', 'H', 'X', 'C', 'J'].includes(type) ? theme.muted : theme.heavy;
    const details = [`Chain ${node.chain + 1}, ${type}`, domain.id === undefined ? '' : `ID ${domain.id}`, specificity === undefined ? '' : `specificity ${specificity}`, ...visibleAbmlComments(domain).map(({ key, value }) => `${key}: ${value}`)].filter(Boolean).join(' · ');
    const dash = split === undefined ? '' : ' stroke-dasharray="6 3"';
    const stroke = `fill="${theme.fill}" stroke="${outline}" stroke-width="${options.selected === node.key ? 4 : 2}"${dash}`;
    svg.push(`<g data-node="${xml(node.key)}"><title>${xml(details)}</title>`);
    if (type === 'L') {
      svg.push(`<path d="M${cx},${y} q-14,${h / 4} 0,${h / 2} t0,${h / 2}" fill="none" stroke="${outline}" stroke-width="2"/>`);
    } else if (type === 'H') {
      svg.push(`<ellipse cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}" ${stroke}/>`);
    } else if (type === 'C') {
      svg.push(`<path d="M${cx},${y} L${x + w},${cy} ${cx},${y + h} ${x},${cy} Z" ${stroke}/>`);
    } else if (modifiers.includes('>') || modifiers.includes('@')) {
      const joint = modifiers.includes('>') ? x + w : x + w - 10;
      const mirror = layout.scaffold === 'fc-dimer' && node.chain === fcChains[1]
        ? ` transform="translate(${2 * cx} 0) scale(-1 1)"` : '';
      svg.push(`<path${mirror} d="M${x + 4},${y} H${x + w - 5} V${cy - 6} H${joint} V${cy + 6} H${x + w - 5} V${y + h} H${x + 4} Q${x},${y + h} ${x},${y + h - 4} V${y + 4} Q${x},${y} ${x + 4},${y} Z" ${stroke}/>`);
    } else {
      const radius = type === 'VH' || type === 'VL' || type === 'VHH' ? 12 : type === 'X' ? 3 : 6;
      svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" ${stroke}/>`);
    }
    if (labels && type !== 'L') {
      const short = `${type}${split === undefined ? '' : `′${split < 100 ? split : '…'}`}`;
      const presets = ABML_PRESETS.filter((item) => item.domain === type && item.term && hasAbmlPreset(domain, item)).map(({ name }) => name);
      const detail = `${specificity === undefined ? presets.join(' / ') : `.${specificity.length > 4 ? `${specificity.slice(0, 4)}…` : specificity}`}${modifiers.includes('+') ? ' +' : modifiers.includes('_') ? ' −' : ''}`;
      const inlineDetail = type === 'H' ? '' : detail;
      svg.push(`<text x="${cx}" y="${cy + (inlineDetail ? 0 : 4)}" text-anchor="middle" font-size="12" font-weight="700" fill="${theme.text}">${xml(short)}</text>`);
      if (inlineDetail) svg.push(`<text x="${cx}" y="${cy + 12}" text-anchor="middle" font-size="9"${detail.length > 13 ? ` textLength="${w - 10}" lengthAdjust="spacingAndGlyphs"` : ''} fill="${theme.muted}">${xml(detail)}</text>`);
    }
    if (modifiers.includes('^')) svg.push(`<circle cx="${x + w - 7}" cy="${y + 7}" r="4" fill="${outline}"><title>Specific conjugation site</title></circle>`);
    if (glycan && type === 'CH2' && !modifiers.includes('!')) {
      svg.push(`<path d="M${x + 10},${cy + 6}v-8m0,2l-4,-5m4,5l4,-5" fill="none" stroke="${outline}" stroke-width="1.4"><title>Glycan symbol</title></path>`);
    }
    svg.push('</g>');
  }
  if (comments) for (const { x, y, width: w, height: h, lines } of layout.labels) {
    svg.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${theme.fill}" stroke="${theme.frame}"/>`);
    lines.forEach((line, index) => svg.push(`<text x="${x + 12}" y="${y + 17 + index * 16}" font-size="12" fill="${index ? theme.muted : theme.text}">${xml(line)}</text>`));
  }
  if (molecule.adc) svg.push(`<text x="24" y="${height - 16}" font-size="12" fill="${theme.text}">ADC · non-specific conjugation</text>`);
  svg.push('</svg>');
  return svg.join('\n');
}
