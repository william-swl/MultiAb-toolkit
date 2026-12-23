import type { AbmlDomainType, AbmlModifier } from './abml-model.js';
import { KNOB_REACH, GLYCAN_SCALE } from './abml-geometry.js';
import type { DiagramBox, DiagramPoint, HorizontalDirection } from './abml-geometry.js';

export const diagramColors = { surface: '#ffffff', text: '#0f172a', muted: '#52657a', frame: '#cbd5e1', fill: '#f1f5f9', outline: '#455e75', selected: '#2563eb', heavy: '#2b6cb0', light: '#b3d2f2', extra: '#cbd7e3', crosslink: '#475a6b', bond: '#be7a10', glycan: '#2f855a', constant: '#dfebf5', linker: '#7d52c6' };
const variable = new Set<AbmlDomainType>(['VH', 'VL', 'VHH']);
const pale = new Set<AbmlDomainType>(['VL', 'X', 'J']);
const constants = new Set<AbmlDomainType>(['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CHS', 'CL']);
const specificityColors = ['#286ac3', '#ff914b', '#0d9488', '#d97706', '#db2777', '#16a34a', '#7c3aed', '#dc2626'];

export function specificitySlots(names: readonly string[]): Map<string, number> {
  const slots = new Map<string, number>();
  const available = new Set(specificityColors.keys());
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

function variableFill(type: AbmlDomainType, slot?: number): string {
  const base = specificityColors[slot ?? -1];
  if (!base) return type === 'VL' ? diagramColors.light : diagramColors.heavy;
  if (type !== 'VL') return base;
  const paleChannels = [1, 3, 5].map(start => {
    const channel = parseInt(base.slice(start, start + 2), 16);
    return Math.round(channel + (255 - channel) * (slot === 0 ? 0.58 : 0.6)).toString(16).padStart(2, '0');
  });
  return `#${paleChannels.join('')}`;
}

export function glyphInk(type: AbmlDomainType, slot?: number): string {
  if (type === 'H') return '#103f40';
  if (variable.has(type) && slot === 1) return '#482619';
  if ((type === 'VL' && slot === 0) || (type === 'VHH' && slot === 2)) return '#122e49';
  if (constants.has(type)) return '#112131';
  if (variable.has(type) && type !== 'VL' && slot !== undefined) {
    const fill = variableFill(type, slot);
    const linear = [1, 3, 5].map(i => ((parseInt(fill.slice(i, i + 2), 16) / 255 + 0.055) / 1.055) ** 2.4);
    const luminance = linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722;
    return luminance > 0.179 ? '#000' : '#fff';
  }
  if (pale.has(type)) return '#192f3c';
  return type === 'L' ? diagramColors.text : '#fff';
}

interface LinkerCurve {
  readonly path: string;
  readonly sections: readonly string[];
  readonly bounds: DiagramBox;
}

export function loopCurve(start: DiagramPoint, end: DiagramPoint, angle = 0, scfab = false, outerLoop?: HorizontalDirection): LinkerCurve {
  const rad = angle * Math.PI / 180;
  const dx = Math.cos(rad), dy = Math.sin(rad);
  const half = ((end[0] - start[0]) * dx + (end[1] - start[1]) * dy) / 2;
  const point = ([x,y]: DiagramPoint, across: number, along: number) =>
    [x + dx * across - dy * along, y + dy * across + dx * along];
  const points = outerLoop
    ? [start, point(start, 0, 36), point(start, outerLoop * 56, 36), point(start, outerLoop * 56, 0),
      point(end, outerLoop * 56, 0), point(end, outerLoop * 56, -36), point(end, 0, -36), point(end, 0, 8)]
    : scfab
    ? [start, point(start, 0, 26), point(start, half, 26), point(start, half, 0),
      point(end, -half, 0), point(end, -half, -30), point(end, 0, -30), point(end, 0, 8)]
    : angle
    ? [start, point(start, 0, 50), point(start, half, 46), point(start, half, 2),
      point(end, -half, -2), point(end, -half, -51), point(end, 0, -43), point(end, 0, 8)]
    : [start, point(start, 0, 39), point(start, half, 37), point(start, half, 0),
      point(end, -half, 4), point(end, -half, -34), point(end, 0, -33), point(end, 0, 8)];
  const path = points.map((p,i) => (['M','C','','','L','C','',''][i] + p.join(' '))).join(' ');
  const xs = points.map(p => p[0]!), ys = points.map(p => p[1]!);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { path, sections: [path], bounds: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y } };
}

// The approved wave alternates quadratic controls normal to the C-to-N axis.
export function linkerCurve(start: DiagramPoint, end: DiagramPoint, lengths: readonly (number | undefined)[] = [undefined], entersScfab = false): LinkerCurve {
  if (entersScfab && lengths.length === 1) {
    const [x,y] = start, [u,v] = end;
    const path = 'M' + start.join(' ') + ' C' + [x, y + 20, u, y, u, v].join(' ');
    return { path, sections: [path], bounds: { x: Math.min(x,u), y: Math.min(y,v),
      width: Math.abs(u-x), height: Math.max(y+20,v)-Math.min(y,v) } };
  }
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const count = lengths.length;
  const distance = Math.hypot(dx, dy);
  const amplitude = Math.min(8, distance / count / 5) / (distance || 1);
  const point = (t: number, k = 0) => t === 1 ? end.join(' ') :
    `${start[0] + t * dx - k * dy} ${start[1] + t * dy + k * dx}`;
  let path = 'M' + point(0);
  const sections = lengths.map((length, index) => {
    const turns = length === 2 ? 2 : 4;
    let section = 'M' + point(index / count);
    for (let i = 0; i < turns; i++) {
      const control = point((index + (i + 0.5) / turns) / count, i % 2 ? amplitude : -amplitude);
      const curve = 'Q' + control + ' ' + point((index + (i + 1) / turns) / count);
      path += curve;
      section += curve;
    }
    return section;
  });
  const x = Math.min(start[0], end[0]), y = Math.min(start[1], end[1]);
  const ax = Math.abs(dy * amplitude), ay = Math.abs(dx * amplitude);
  return { path, sections, bounds: { x: x - ax, y: y - ay, width: Math.abs(dx) + 2 * ax, height: Math.abs(dy) + 2 * ay } };
}

export function glyphShape(type: AbmlDomainType, box: DiagramBox, options: {
  slot?: number | undefined; selected?: boolean; split?: boolean; interactive?: boolean; joint?: '>' | '@'; mirror?: boolean; sheen?: boolean;
} = {}): string {
  const { x, y, width: w, height: h } = box;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const fill = type === 'X' || type === 'J' ? diagramColors.extra : type === 'C' ? diagramColors.crosslink : constants.has(type) ? diagramColors.constant : variableFill(type, options.slot);
  const large = h >= 66;
  const palette = type === 'VL' ? [['sky', '#548cb6'], ['peach', '#c18b70']] : [['blue', '#1d5392'], ['orange', '#b75b2d']];
  const [paint, outline] = variable.has(type) ? palette[options.slot ?? -1] ?? [] : constants.has(type) ? ['ice'] : [];
  const color = type === 'VHH' && options.slot === 2 ? '#a3e1d0' : options.sheen && paint ? `url(#abml-${paint})` : fill;
  const strokeColor = options.selected ? diagramColors.selected : type === 'VHH' && options.slot === 2 ? '#347766' : outline ?? diagramColors.outline;
  const stroke = `fill="${color}" stroke="${strokeColor}" stroke-width="${large ? 4 : 1.7}" stroke-linejoin="round"${options.split ? ' stroke-dasharray="6 3"' : ''}`;
  if (type === 'H') return `<rect data-glyph="H" x="${x}" y="${y}" width="${w}" height="${h}" rx="${h === 24 ? 5 : 9}" fill="${options.sheen ? 'url(#abml-aqua)' : '#c8ece6'}" stroke="${options.selected ? diagramColors.selected : '#387971'}" stroke-width="${large || h === 24 ? 4 : 1.7}"/>`;
  if (type === 'L') return `<path data-glyph="L" d="${linkerCurve([cx, y], [cx, y + h]).path}" fill="none" stroke="${options.selected ? diagramColors.selected : diagramColors.linker}" stroke-width="4"/>`;
  if (options.joint) {
    const right = x + w;
    const joint = options.joint === '>' ? right + Math.min(KNOB_REACH, h / 5) : right - Math.min(14, h / 7);
    const mirror = options.mirror ? ` transform="translate(${2 * cx} 0) scale(-1 1)"` : '';
    const r = Math.min(13, h / 5);
    const profile = options.joint === '>'
      ? 'v39 q0 5 5 5 h6 a11 11 0 0 1 0 22 h-6 q-5 0 -5 5 v25'
      : 'v33 q0 3 -4 5 a18 18 0 0 0 0 34 q4 2 4 5 v19';
    const d = w === 78 && h === 124
      ? `M${x + 14} ${y} h50 q14 0 14 14 ${profile} q0 14 -14 14 h-50 q-14 0 -14 -14 v-96 q0 -14 14 -14Z`
      : `M${x + r} ${y} H${right-r} Q${right} ${y} ${right} ${y+r} V${cy-r} C${joint} ${cy-r} ${joint} ${cy+r} ${right} ${cy+r} V${y+h-r} Q${right} ${y+h} ${right-r} ${y+h} H${x+r} Q${x} ${y+h} ${x} ${y+h-r} V${y+r} Q${x} ${y} ${x+r} ${y}Z`;
    return `<path${mirror} data-glyph="constant" d="${d}" ${stroke}/>`;
  }
  if (variable.has(type)) {
    const d = h === 108 && w === 70 ? `M${x} ${cy-39} c0 -14 14 -22 23 -12 c6 7 18 7 24 0 c9 -10 23 -2 23 12 v79 q0 14 -14 14 h-42 q-14 0 -14 -14Z` : `M${x},${y + 13} Q${x},${y - 4} ${x + w / 6},${y + 3} Q${x + w / 4},${y + 7} ${x + w / 3},${y + 10} Q${cx},${y - 9} ${x + 2 * w / 3},${y + 10} Q${x + 5 * w / 6},${y - 8} ${x + w},${y + 13} V${y + h - 7} Q${x + w},${y + h} ${x + w - 7},${y + h} H${x + 7} Q${x},${y + h} ${x},${y + h - 7}Z`;
    return `<path data-glyph="variable" d="${d}" ${stroke}/>`;
  }
  if (type === 'X' || type === 'J' || type === 'C') {
    const points = `${cx},${y} ${x + w},${y + h / 4} ${x + w},${y + 3 * h / 4} ${cx},${y + h} ${x},${y + 3 * h / 4} ${x},${y + h / 4}`;
    return `<polygon data-glyph="${type}" points="${points}" ${stroke}/>`;
  }
  const rx = Math.min(13, h / 2);
  return `<rect data-glyph="constant" x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" ${stroke}/>`;
}

export function glyphGlycan(x: number, y: number, attached?: { direction: HorizontalDirection; n297?: true }, interactive = false): string {
  const transform = `translate(${x} ${y})${attached ? ` scale(${attached.direction * GLYCAN_SCALE} ${GLYCAN_SCALE})` : ''}`;
  const core = `<path d="M0 0 H12 V-23 M7 -34 L12 -23 L17 -34" fill="none" stroke="#387d70" stroke-width="2.4"/>
      <g fill="#438dcc" stroke="#25567f" stroke-width="1.4">
        <rect x="8.3" y="-3.7" width="7.4" height="7.4" rx="1"/>
        <rect x="8.3" y="-15.2" width="7.4" height="7.4" rx="1"/>
      </g>
      <g fill="#51bc8e" stroke="#22674f" stroke-width="1.4">
        <circle cx="12" cy="-23" r="3.7"/><circle cx="7" cy="-34" r="3.7"/><circle cx="17" cy="-34" r="3.7"/>
      </g>`;
  return `<g data-glyph="glycan" transform="${transform}"${interactive && attached?.n297 ? ' tabindex="0" data-hint="CH2 · EU N297 · N-X-S/T"' : ''}>${core}</g>`;
}

export function renderAbmlDomainIcon(type: AbmlDomainType): string {
  const shape = glyphShape(type, { x: 4, y: 4, width: 28, height: 19 });
  return `<svg viewBox="0 0 36 26" width="22" height="16" aria-hidden="true" focusable="false">${shape}</svg>`;
}

export function glyphCharge(x: number, y: number, modifier: Extract<AbmlModifier, '+' | '_'>): string {
  return `<g data-glyph="charge"><circle cx="${x}" cy="${y}" r="11" fill="#fff"/><path d="M${x - 5},${y}h10${modifier === '+' ? `m-5,-5v10` : ''}" fill="none" stroke="${diagramColors.text}" stroke-width="2.2"/></g>`;
}

export function renderAbmlLegend(text?: (label: string) => string): string {
  const escape = (label: string) => label.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const domain = (type: AbmlDomainType, slot?: number) => glyphShape(type, { x: 5, y: -9, width: 28, height: 18 }, { slot });
  const connection = (color: string, width: number): string => `<path d="M5 0h28" stroke="${color}" stroke-width="${width}"/>`;
  const entries = [
    ['VH / VHH · specificity .a', domain('VH', 0)], ['VL · specificity .a', domain('VL', 0)], ['VH / VHH · specificity .b', domain('VH', 1)], ['VH / VHH · specificity .c', domain('VH', 2)], ['Antibody constant domain', domain('CL')],
    ['Extra domain (X) / J chain', domain('X')], ['Chemical cross-linker (C)', domain('C')], ['Hinge (H)', glyphShape('H', { x: 14, y: -10, width: 10, height: 20 })],
    ['Linker (L)', `<path data-glyph="L" d="${linkerCurve([5, 0], [33, 0]).path}" fill="none" stroke="${diagramColors.linker}" stroke-width="3.2" stroke-linecap="round"/>`], ['Disulfide', connection(diagramColors.bond, 3)],
    ['Fc N-glycan (CH2 ! hides)', `<g transform="translate(14 8) scale(.48)">${glyphGlycan(0, 0)}</g>`], ['Charge pair (+ / _)', '<g transform="scale(.8)">' + glyphCharge(12, 0, '+') + glyphCharge(36, 0, '_') + '</g>'],
    ['Knob (>) / Hole (@)', glyphShape('CL', { x: 4, y: -8, width: 14, height: 16 }, { joint: '>' }) + glyphShape('CL', { x: 21, y: -8, width: 14, height: 16 }, { joint: '@', mirror: true })],
  ];
  const rows = entries.map(([label, mark], i) => `<g transform="translate(0 ${13 + 26 * i})">${mark}<text x="43" y="4" fill="${diagramColors.text}" font-size="12">${escape(text ? text(label!) : label!)}</text></g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="224" height="${entries.length * 26}" viewBox="0 0 224 ${entries.length * 26}" role="img" aria-label="${escape(text?.('Domain and connection legend') ?? 'Domain and connection legend')}" font-family="system-ui, sans-serif">${rows}</svg>`;
}
