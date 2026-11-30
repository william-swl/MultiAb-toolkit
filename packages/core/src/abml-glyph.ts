import type { AbmlDomainType, AbmlModifier } from './abml-model.js';
import type { DiagramBox } from './abml-layout.js';

const light = { surface: '#fcfcfb', text: '#192f3c', muted: '#536772', frame: '#d0dadd', fill: '#eef2f2', outline: '#213b49', heavy: '#3879ae', light: '#b6d0e3', tcr: '#c4dbd4', extra: '#c7d4da', crosslink: '#495e6b', bond: '#a77509', payload: '#a52572', glycan: '#458049' };
const dark = { surface: '#1a1a19', text: '#f0efec', muted: '#bec8cc', frame: '#535b5d', fill: '#303738', outline: '#a3b8c3', heavy: '#3478b0', light: '#a3c0d9', tcr: '#95bdb1', extra: '#a7b9c3', crosslink: '#465661', bond: '#b78924', payload: '#f192c9', glycan: '#8dc586' };
const tcr = new Set<AbmlDomainType>(['VA', 'CA', 'VB', 'CB', 'VG', 'CG', 'VD', 'CD']);
const variable = new Set<AbmlDomainType>(['VH', 'VL', 'VHH']);
const pale = new Set<AbmlDomainType>(['VL', 'CL', 'CH1', 'CH2', 'CH3', 'X', 'J']);
const constants = new Set<AbmlDomainType>(['CH1', 'CH2', 'CH3', 'CL']);
const specificityLight = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];
const specificityDark = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9', '#e66767'];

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
  if (tcr.has(type) || pale.has(type)) return '#192f3c';
  return type === 'H' || type === 'L' ? theme.text : '#fff';
}

export function glyphShape(type: AbmlDomainType, box: DiagramBox, theme: typeof light, options: {
  slot?: number | undefined; selected?: boolean; split?: boolean; joint?: '>' | '@'; mirror?: boolean;
} = {}): string {
  const { x, y, width: w, height: h } = box;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const fill = tcr.has(type) ? theme.tcr : type === 'X' || type === 'J' ? theme.extra : type === 'C' ? theme.crosslink : constants.has(type) ? (theme === dark ? '#b9b1a7' : '#d9d3cb') : variableFill(type, theme, options.slot);
  const stroke = `fill="${fill}" stroke="${theme.outline}" stroke-width="${options.selected ? 3.5 : 1.8}"${options.split ? ' stroke-dasharray="6 3"' : ''}`;
  if (type === 'H' || type === 'L') {
    const dash = type === 'L' ? ' stroke-dasharray="5 3"' : '';
    const thickness = type === 'L' ? 3 : 7;
    return `<path data-glyph="${type}" d="M${cx},${y}v${h}" stroke="${theme.text}" stroke-width="${thickness + (options.selected ? 3 : 0)}"${dash}/><rect x="${cx - 9}" y="${y - 2}" width="18" height="${h + 4}" fill="transparent"/>`;
  }
  if (options.joint) {
    const right = x + w - 5;
    const joint = options.joint === '>' ? x + w : x + w - 11;
    const mirror = options.mirror ? ` transform="translate(${2 * cx} 0) scale(-1 1)"` : '';
    return `<path${mirror} data-glyph="constant" d="M${x + 4},${y} H${right} V${cy - 5} Q${joint},${cy - 5} ${joint},${cy} Q${joint},${cy + 5} ${right},${cy + 5} V${y + h} H${x + 4} Q${x},${y + h} ${x},${y + h - 4} V${y + 4} Q${x},${y} ${x + 4},${y} Z" ${stroke}/>`;
  }
  if (variable.has(type)) {
    return `<path data-glyph="variable" d="M${x},${y + 14} Q${x},${y - 4} ${x + w / 6},${y + 3} Q${x + w / 4},${y + 7} ${x + w / 3},${y + 11} Q${cx},${y - 10} ${x + 2 * w / 3},${y + 11} Q${x + 5 * w / 6},${y - 9} ${x + w},${y + 14} V${y + h - 6} Q${x + w},${y + h} ${x + w - 6},${y + h} H${x + 6} Q${x},${y + h} ${x},${y + h - 6}Z" ${stroke}/>`;
  }
  if (tcr.has(type)) {
    const inset = 6;
    const points = `${x + inset},${y} ${x + w - inset},${y} ${x + w},${y + inset} ${x + w},${y + h - inset} ${x + w - inset},${y + h} ${x + inset},${y + h} ${x},${y + h - inset} ${x},${y + inset}`;
    const hatch = Array.from({ length: Math.floor((w - 12) / 6) }, (_, i) => {
      const start = 6 + i * 6;
      const dy = Math.min(h - 8, w - 5 - start);
      return `M${x + start},${y + h - 4}l${dy},${-dy}`;
    }).join(' ');
    return `<polygon data-glyph="tcr" points="${points}" ${stroke}/><path d="${hatch}" fill="none" stroke="#345b59" stroke-opacity=".38"/>`;
  }
  if (type === 'X' || type === 'J' || type === 'C') {
    const points = `${cx},${y} ${x + w},${y + h / 4} ${x + w},${y + 3 * h / 4} ${cx},${y + h} ${x},${y + 3 * h / 4} ${x},${y + h / 4}`;
    return `<polygon data-glyph="${type}" points="${points}" ${stroke}/>`;
  }
  return `<rect data-glyph="constant" x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(11, h / 2)}" ${stroke}/>`;
}

export function glyphPayload(x: number, y: number, color: string): string {
  const points = Array.from({ length: 10 }, (_, i) => {
    const radius = i % 2 === 0 ? 7 : 3;
    const angle = (i / 5 - .5) * Math.PI;
    return `${(x + radius * Math.cos(angle)).toFixed(2)},${(y + radius * Math.sin(angle)).toFixed(2)}`;
  }).join(' ');
  return `<polygon data-glyph="payload" points="${points}" fill="${color}"><title>Specific conjugation site</title></polygon>`;
}

export function glyphGlycan(x: number, y: number, theme: typeof light, attached = false): string {
  const transform = `translate(${x} ${y})${attached ? ' rotate(90)' : ''}`;
  return `<g data-glyph="glycan" transform="${transform}"><title>CH2 N-glycan</title><path d="M${attached ? -10 : -6},0H1l7,-6M1,0l7,6" fill="none" stroke="${theme.outline}" stroke-width="1.5"/><rect x="-3" y="-3" width="6" height="6" fill="${theme.heavy}" stroke="${theme.outline}"/><circle cx="8" cy="-6" r="3.5" fill="${theme.glycan}" stroke="${theme.outline}"/><circle cx="8" cy="6" r="3.5" fill="${theme.glycan}" stroke="${theme.outline}"/></g>`;
}

export function renderAbmlDomainIcon(type: AbmlDomainType, mode?: 'light' | 'dark'): string {
  const shape = glyphShape(type, { x: 4, y: 4, width: 28, height: 19 }, diagramTheme(mode));
  return `<svg viewBox="0 0 36 26" width="22" height="16" aria-hidden="true" focusable="false">${shape}</svg>`;
}

export function glyphCharge(x: number, y: number, modifier: Extract<AbmlModifier, '+' | '_'>, theme: typeof light): string {
  return `<g data-glyph="charge"><title>${modifier === '+' ? 'Positive' : 'Negative'} charge pair</title><circle cx="${x}" cy="${y}" r="5.5" fill="${theme.surface}" stroke="${theme.outline}"/><path d="M${x - 2.5},${y}h5${modifier === '+' ? `m-2.5,-2.5v5` : ''}" fill="none" stroke="${theme.text}" stroke-width="1.2"/></g>`;
}

export function renderAbmlLegend(mode?: 'light' | 'dark'): string {
  const theme = diagramTheme(mode);
  const domain = (type: AbmlDomainType, slot?: number) => glyphShape(type, { x: 5, y: -9, width: 28, height: 18 }, theme, { slot });
  const connection = (color: string, width: number, dash = '') => `<path d="M5 0h28" stroke="${color}" stroke-width="${width}" ${dash}/>`;
  const entries = [
    ['VH / VHH · specificity .a', domain('VH', 0)], ['VL · specificity .a', domain('VL', 0)], ['VH / VHH · specificity .b', domain('VH', 1)], ['VH / VHH · specificity .c', domain('VH', 2)], ['Antibody constant domain', domain('CL')], ['T-cell receptor', domain('VA')],
    ['Extra domain (X) / J chain', domain('X')], ['Chemical cross-linker (C)', domain('C')], ['Hinge (H)', connection(theme.text, 7)],
    ['Linker (L)', connection(theme.text, 3, 'stroke-dasharray="5 3"')], ['Disulfide', connection(theme.bond, 3)],
    ['Proposed disulfide (S–S?)', connection(theme.bond, 3, 'stroke-dasharray="5 3"')],
    ['Stretched domain pairing', connection(theme.muted, 2, 'stroke-dasharray="2 4"')], ['Conjugation site (^)', glyphPayload(19, 0, theme.payload)],
    ['CH2 N-glycan (hidden with !)', glyphGlycan(17, 0, theme)], ['Charge pair (+ / _)', glyphCharge(13, 0, '+', theme) + glyphCharge(26, 0, '_', theme)],
    ['Knob (>) / Hole (@)', glyphShape('CL', { x: 4, y: -8, width: 14, height: 16 }, theme, { joint: '>' }) + glyphShape('CL', { x: 21, y: -8, width: 14, height: 16 }, theme, { joint: '@', mirror: true })],
  ];
  const rows = entries.map(([label, mark], i) => `<g transform="translate(0 ${13 + 26 * i})">${mark}<text x="43" y="4" fill="${theme.text}" font-size="12">${label?.replace('>', '&gt;')}</text></g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="224" height="${entries.length * 26}" viewBox="0 0 224 ${entries.length * 26}" role="img" aria-label="Domain and connection legend" font-family="system-ui, sans-serif">${rows}</svg>`;
}
