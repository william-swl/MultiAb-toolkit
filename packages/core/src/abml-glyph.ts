import type { AbmlDomainType, AbmlModifier } from './abml-model.js';
import { GLYCAN_BRANCH_X, GLYCAN_BRANCH_Y, GLYCAN_RADIUS, GLYCAN_SCALE, GLYCAN_STEM, GLYCAN_STEM_STROKE, GLYCAN_STROKE } from './abml-geometry.js';
import type { DiagramBox, DiagramPoint, HorizontalDirection } from './abml-geometry.js';

const light = { surface: '#fcfcfb', text: '#0f172a', muted: '#52657a', frame: '#cbd5e1', fill: '#f1f5f9', outline: '#1e3a52', selected: '#2563eb', heavy: '#2b6cb0', light: '#b3d2f2', extra: '#cbd7e3', crosslink: '#475a6b', bond: '#c68600', glycan: '#2f855a', constant: '#dce3ed' };
const dark = { surface: '#1a1a19', text: '#f1f5f9', muted: '#94a3b8', frame: '#475569', fill: '#1e293b', outline: '#cbd5e1', selected: '#38bdf8', heavy: '#3b82f6', light: '#a9ccf5', extra: '#a8b8c8', crosslink: '#536878', bond: '#f4b93e', glycan: '#6ee7b7', constant: '#b8c4d4' };
const variable = new Set<AbmlDomainType>(['VH', 'VL', 'VHH']);
const pale = new Set<AbmlDomainType>(['VL', 'X', 'J']);
const constants = new Set<AbmlDomainType>(['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CHS', 'CL']);
const specificityLight = ['#2563eb', '#ea580c', '#0d9488', '#d97706', '#db2777', '#16a34a', '#7c3aed', '#dc2626'];
const specificityDark = ['#3b82f6', '#f97316', '#14b8a6', '#eab308', '#ec4899', '#22c55e', '#8b5cf6', '#ef4444'];

export function specificitySlots(names: readonly string[]): Map<string, number> {
  const slots = new Map<string, number>();
  const available = new Set(specificityLight.keys());
  for (const name of names) {
    if (/^[a-h]$/.test(name)) {
      const index = name.charCodeAt(0) - 97;
      available.delete(index);
      slots.set(name, index);
    }
  }
  for (const name of [...new Set(names)].sort()) {
    if (slots.has(name)) continue;
    const index = available.values().next().value;
    if (index === undefined) break;
    slots.set(name, index);
    available.delete(index);
  }
  return slots;
}

function variableFill(type: AbmlDomainType, theme: typeof light, slot?: number): string {
  const base = (theme === dark ? specificityDark : specificityLight)[slot ?? -1];
  if (!base) return type === 'VL' ? theme.light : theme.heavy;
  if (type !== 'VL') return base;
  const paleChannels = [1, 3, 5].map(start => {
    const channel = parseInt(base.slice(start, start + 2), 16);
    return Math.round(channel + (255 - channel) * 0.68).toString(16).padStart(2, '0');
  });
  return `#${paleChannels.join('')}`;
}

export function diagramTheme(mode?: 'light' | 'dark'): typeof light {
  return mode === 'dark' ? dark : light;
}

export function glyphInk(type: AbmlDomainType, theme: typeof light, slot?: number): string {
  if (variable.has(type) && type !== 'VL' && slot !== undefined) {
    const fill = variableFill(type, theme, slot);
    const linear = [1, 3, 5].map(i => ((parseInt(fill.slice(i, i + 2), 16) / 255 + 0.055) / 1.055) ** 2.4);
    const luminance = linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722;
    return luminance > 0.179 ? '#000' : '#fff';
  }
  if (constants.has(type) || pale.has(type)) return '#192f3c';
  return type === 'H' || type === 'L' ? theme.text : '#fff';
}

interface LinkerCurve {
  readonly path: string;
  readonly sections: readonly string[];
  readonly bounds: DiagramBox;
}

export function linkerCurve(start: DiagramPoint, end: DiagramPoint, count: number, referenceLength: number): LinkerCurve {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = Math.hypot(dx, dy);
  const ux = dx / (length || 1);
  const uy = dy / (length || 1);
  const turnsPerLinker = Math.max(2, Math.min(6, Math.round(referenceLength / count / 14)));
  const stepsPerLinker = 4 * turnsPerLinker;
  const steps = count * stepsPerLinker;
  const step = Math.PI / 2;
  const advance = length / (steps * step);
  const amplitude = Math.min(5.5, length * 0.22);
  const loop = Math.min(2.6, advance * 1.4);
  let left = start[0], right = start[0], top = start[1], bottom = start[1];
  const point = (x: number, y: number, exact: boolean = false): string => {
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
    return exact ? `${x} ${y}` : `${Number(x.toFixed(3))} ${Number(y.toFixed(3))}`;
  };
  const sample = (index: number): { position: DiagramPoint; tangent: DiagramPoint } => {
    if (index === 0 || index === steps) return { position: index === 0 ? start : end, tangent: [ux * advance, uy * advance] };
    const phase = index * step;
    const edge = Math.min(index, steps - index, 2) / 2;
    const taper = edge * edge * (3 - 2 * edge);
    const slope = (index < steps / 2 ? 1 : -1) * 3 * edge * (1 - edge) / step;
    const wave = Math.sin(phase);
    const derivative = slope * wave + taper * Math.cos(phase);
    const axialWave = 1 - Math.cos(phase);
    const along = length * index / steps - loop * taper * axialWave;
    const across = amplitude * taper * wave;
    const vx = advance - loop * (slope * axialWave + taper * wave);
    const vy = amplitude * derivative;
    return { position: [start[0] + ux * along - uy * across, start[1] + uy * along + ux * across],
      tangent: [ux * vx - uy * vy, uy * vx + ux * vy] };
  };
  let prior = sample(0);
  const move = `M${point(...prior.position, true)}`;
  const curves: string[] = [];
  const sections: string[] = [];
  for (let index = 0; index < steps; index++) {
    if (index % stepsPerLinker === 0) sections.push(`M${point(...prior.position, index === 0)}`);
    const next = sample(index + 1);
    const [x, y] = prior.position;
    const [nx, ny] = next.position;
    const control = step / 3;
    const curve = `C${point(x + prior.tangent[0] * control, y + prior.tangent[1] * control)} ${point(nx - next.tangent[0] * control, ny - next.tangent[1] * control)} ${point(nx, ny, index + 1 === steps)}`;
    curves.push(curve);
    sections[sections.length - 1] += curve;
    prior = next;
  }
  return { path: move + curves.join(''), sections, bounds: { x: left, y: top, width: right - left, height: bottom - top } };
}

export function glyphShape(type: AbmlDomainType, box: DiagramBox, theme: typeof light, options: {
  slot?: number | undefined; selected?: boolean; split?: boolean; interactive?: boolean; joint?: '>' | '@'; mirror?: boolean; sheen?: boolean;
} = {}): string {
  const { x, y, width: w, height: h } = box;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const fill = type === 'X' || type === 'J' ? theme.extra : type === 'C' ? theme.crosslink : constants.has(type) ? theme.constant : variableFill(type, theme, options.slot);
  const strokeColor = options.selected ? theme.selected : theme.outline;
  const stroke = `fill="${fill}" stroke="${strokeColor}" stroke-width="${options.selected ? 3.2 : 1.7}" stroke-linejoin="round"${options.split ? ' stroke-dasharray="6 3"' : ''}`;
  const sheen = (shape: string) => options.sheen ? shape : '';
  if (type === 'H' || type === 'L') {
    const d = type === 'L' ? linkerCurve([cx, y], [cx, y + h], 1, h).path : `M${cx},${y}v${h}`;
    const thickness = type === 'L' ? 3.2 : 8;
    return `<path data-glyph="${type}" d="${d}"${type === 'L' ? ' fill="none"' : ''} stroke="${options.selected ? theme.selected : theme.text}" stroke-width="${thickness + (options.selected ? 2.5 : 0)}" stroke-linecap="round"/>${type === 'H' && options.interactive ? `<rect x="${cx - 9}" y="${y - 2}" width="18" height="${h + 4}" fill="transparent"/>` : ''}`;
  }
  if (options.joint) {
    const right = x + w - 5;
    const joint = options.joint === '>' ? x + w : x + w - 11;
    const mirror = options.mirror ? ` transform="translate(${2 * cx} 0) scale(-1 1)"` : '';
    const sheenMirror = options.mirror ? ` transform="matrix(-1 0 0 1 ${2 * cx} 0)"` : '';
    const d = `M${x + 5},${y} H${right} V${cy - 5} Q${joint},${cy - 5} ${joint},${cy} Q${joint},${cy + 5} ${right},${cy + 5} V${y + h} H${x + 5} Q${x},${y + h} ${x},${y + h - 5} V${y + 5} Q${x},${y} ${x + 5},${y} Z`;
    return `<path${mirror} data-glyph="constant" d="${d}" ${stroke}/>${sheen(`<path${sheenMirror} d="${d}" fill="url(#abml-sheen)" pointer-events="none"/>`)}`;
  }
  if (variable.has(type)) {
    const d = `M${x},${y + 13} Q${x},${y - 4} ${x + w / 6},${y + 3} Q${x + w / 4},${y + 7} ${x + w / 3},${y + 10} Q${cx},${y - 9} ${x + 2 * w / 3},${y + 10} Q${x + 5 * w / 6},${y - 8} ${x + w},${y + 13} V${y + h - 7} Q${x + w},${y + h} ${x + w - 7},${y + h} H${x + 7} Q${x},${y + h} ${x},${y + h - 7}Z`;
    return `<path data-glyph="variable" d="${d}" ${stroke}/>${sheen(`<path d="${d}" fill="url(#abml-sheen)" pointer-events="none"/>`)}`;
  }
  if (type === 'X' || type === 'J' || type === 'C') {
    const points = `${cx},${y} ${x + w},${y + h / 4} ${x + w},${y + 3 * h / 4} ${cx},${y + h} ${x},${y + 3 * h / 4} ${x},${y + h / 4}`;
    return `<polygon data-glyph="${type}" points="${points}" ${stroke}/>${sheen(`<polygon points="${points}" fill="url(#abml-sheen)" pointer-events="none"/>`)}`;
  }
  const rx = Math.min(11, h / 2);
  return `<rect data-glyph="constant" x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" ${stroke}/>${sheen(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="url(#abml-sheen)" pointer-events="none"/>`)}`;
}

export function glyphGlycan(x: number, y: number, theme: typeof light, attached?: { direction: HorizontalDirection; site: 'CH2' | 'CH3'; n297?: true }, nativeTitle = true): string {
  const transform = `translate(${x} ${y})${attached ? ` scale(${attached.direction * GLYCAN_SCALE} ${GLYCAN_SCALE})` : ''}`;
  const ends = [-GLYCAN_BRANCH_Y, GLYCAN_BRANCH_Y].map(cy => `<circle cx="${GLYCAN_BRANCH_X}" cy="${cy}" r="${GLYCAN_RADIUS}" fill="${theme.glycan}" stroke="${theme.outline}" stroke-width="${GLYCAN_STROKE}"/>`).join('');
  const title = attached?.n297 ? 'CH2 · EU N297 · N-X-S/T' : attached ? `${attached.site} N-glycan` : 'Fc N-glycan';
  return `<g data-glyph="glycan" transform="${transform}">${nativeTitle ? `<title>${title}</title>` : ''}<path d="M${attached ? -GLYCAN_STEM : -6},0H1l${GLYCAN_BRANCH_X - 1},${-GLYCAN_BRANCH_Y}M1,0l${GLYCAN_BRANCH_X - 1},${GLYCAN_BRANCH_Y}" fill="none" stroke="${theme.outline}" stroke-width="${GLYCAN_STEM_STROKE}" stroke-linecap="round"/><rect x="-3" y="-3" width="6" height="6" rx="1" fill="${theme.heavy}" stroke="${theme.outline}" stroke-width="${GLYCAN_STROKE}"/>${ends}</g>`;
}

export function renderAbmlDomainIcon(type: AbmlDomainType, mode?: 'light' | 'dark'): string {
  const shape = glyphShape(type, { x: 4, y: 4, width: 28, height: 19 }, diagramTheme(mode));
  return `<svg viewBox="0 0 36 26" width="22" height="16" aria-hidden="true" focusable="false">${shape}</svg>`;
}

export function glyphCharge(x: number, y: number, modifier: Extract<AbmlModifier, '+' | '_'>, theme: typeof light, nativeTitle = true): string {
  return `<g data-glyph="charge">${nativeTitle ? `<title>${modifier === '+' ? 'Positive' : 'Negative'} charge pair</title>` : ''}<circle cx="${x}" cy="${y}" r="5.5" fill="${theme.surface}" stroke="${theme.outline}"/><path d="M${x - 2.5},${y}h5${modifier === '+' ? `m-2.5,-2.5v5` : ''}" fill="none" stroke="${theme.text}" stroke-width="1.2"/></g>`;
}

export function renderAbmlLegend(mode?: 'light' | 'dark', text?: (label: string) => string): string {
  const escape = (label: string) => label.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const theme = diagramTheme(mode);
  const domain = (type: AbmlDomainType, slot?: number) => glyphShape(type, { x: 5, y: -9, width: 28, height: 18 }, theme, { slot });
  const connection = (color: string, width: number): string => `<path d="M5 0h28" stroke="${color}" stroke-width="${width}"/>`;
  const entries = [
    ['VH / VHH · specificity .a', domain('VH', 0)], ['VL · specificity .a', domain('VL', 0)], ['VH / VHH · specificity .b', domain('VH', 1)], ['VH / VHH · specificity .c', domain('VH', 2)], ['Antibody constant domain', domain('CL')],
    ['Extra domain (X) / J chain', domain('X')], ['Chemical cross-linker (C)', domain('C')], ['Hinge (H)', connection(theme.text, 7)],
    ['Linker (L)', `<path data-glyph="L" d="${linkerCurve([5, 0], [33, 0], 1, 28).path}" fill="none" stroke="${theme.text}" stroke-width="3.2" stroke-linecap="round"/>`], ['Disulfide', connection(theme.bond, 3)],
    ['Fc N-glycan (CH2 ! hides)', glyphGlycan(17, 0, theme)], ['Charge pair (+ / _)', glyphCharge(13, 0, '+', theme) + glyphCharge(26, 0, '_', theme)],
    ['Knob (>) / Hole (@)', glyphShape('CL', { x: 4, y: -8, width: 14, height: 16 }, theme, { joint: '>' }) + glyphShape('CL', { x: 21, y: -8, width: 14, height: 16 }, theme, { joint: '@', mirror: true })],
  ];
  const rows = entries.map(([label, mark], i) => `<g transform="translate(0 ${13 + 26 * i})">${mark}<text x="43" y="4" fill="${theme.text}" font-size="12">${escape(text ? text(label!) : label!)}</text></g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="224" height="${entries.length * 26}" viewBox="0 0 224 ${entries.length * 26}" role="img" aria-label="${escape(text?.('Domain and connection legend') ?? 'Domain and connection legend')}" font-family="system-ui, sans-serif">${rows}</svg>`;
}
