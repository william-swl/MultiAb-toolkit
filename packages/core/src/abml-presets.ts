import { newAbmlComment } from './abml-model.js';
import type { AbmlComment, AbmlDomain, AbmlDomainType, AbmlModifier } from './abml-model.js';

export interface AbmlPreset {
  readonly id: string;
  readonly name: string;
  readonly domain: AbmlDomainType;
  readonly flag: AbmlModifier;
  readonly term?: string;
  readonly scope: 'fc' | 'selected';
}

export const ABML_PRESETS: readonly AbmlPreset[] = [
  { id: 'DSFV-H44C', name: 'VH H44C (Kabat)', domain: 'VH', flag: '*', term: 'DISULFIDE', scope: 'selected' },
  { id: 'DSFV-L100C', name: 'VL L100C (Kabat)', domain: 'VL', flag: '*', term: 'DISULFIDE', scope: 'selected' },
  { id: 'YTE', name: 'YTE', domain: 'CH2', flag: '*', term: 'ENHANCEFCRN', scope: 'fc' },
  { id: 'LS', name: 'LS', domain: 'CH3', flag: '*', term: 'ENHANCEFCRN', scope: 'fc' },
  { id: 'LALA', name: 'LALA', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'LALAPG', name: 'LALAPG', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'P329G', name: 'P329G', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'FALA', name: 'FALA', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'L235E', name: 'L235E', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'cFAE-F405L', name: 'cFAE F405L', domain: 'CH3', flag: '*', term: 'OTHER', scope: 'selected' },
  { id: 'cFAE-K409R', name: 'cFAE K409R', domain: 'CH3', flag: '*', term: 'OTHER', scope: 'selected' },
  { id: 'cFAE-R409K', name: 'cFAE R409K', domain: 'CH3', flag: '*', term: 'OTHER', scope: 'selected' },
  { id: 'cFAE-F405L-R409K', name: 'cFAE F405L/R409K', domain: 'CH3', flag: '*', term: 'OTHER', scope: 'selected' },
  { id: 'K447del', name: 'K447del', domain: 'CH3', flag: '*', term: 'OTHER', scope: 'fc' },
  { id: 'S228P', name: 'S228P', domain: 'H', flag: '*', term: 'STABILIZATION', scope: 'fc' },
  { id: 'RF', name: 'RF', domain: 'CH3', flag: '*', term: 'NOPROTEINA', scope: 'selected' },
  { id: 'KIH-knob', name: 'KIH knob', domain: 'CH3', flag: '>', scope: 'selected' },
  { id: 'KIH-hole', name: 'KIH hole', domain: 'CH3', flag: '@', scope: 'selected' },
  { id: 'KIH-S354C', name: 'S354C', domain: 'CH3', flag: '*', term: 'DISULFIDE', scope: 'selected' },
  { id: 'KIH-Y349C', name: 'Y349C', domain: 'CH3', flag: '*', term: 'DISULFIDE', scope: 'selected' },
  { id: 'IHH-AAA-CH2', name: 'IHH-AAA (CH2)', domain: 'CH2', flag: '*', term: 'OTHER', scope: 'fc' },
  { id: 'IHH-AAA-CH3', name: 'IHH-AAA (CH3)', domain: 'CH3', flag: '*', term: 'OTHER', scope: 'fc' },
  { id: 'DDKK-pos', name: 'DD–KK (+)', domain: 'CH3', flag: '+', scope: 'selected' },
  { id: 'DDKK-neg', name: 'DD–KK (−)', domain: 'CH3', flag: '_', scope: 'selected' },
  { id: 'ARTIG-pos', name: 'ART-Ig (+)', domain: 'CH3', flag: '+', scope: 'selected' },
  { id: 'ARTIG-neg', name: 'ART-Ig (−)', domain: 'CH3', flag: '_', scope: 'selected' },
  { id: 'charge-positive', name: 'Positive charge', domain: 'CH3', flag: '+', scope: 'selected' },
  { id: 'charge-negative', name: 'Negative charge', domain: 'CH3', flag: '_', scope: 'selected' },
  { id: 'N297A', name: 'N297A', domain: 'CH2', flag: '!', term: 'NOGLYCOS', scope: 'fc' },
  { id: 'N297Q', name: 'N297Q', domain: 'CH2', flag: '!', term: 'NOGLYCOS', scope: 'fc' },
  { id: 'N297G', name: 'N297G', domain: 'CH2', flag: '!', term: 'NOGLYCOS', scope: 'fc' },
];

const flagMarker = '@MultiAb:flag';
const presetMarker = '@MultiAb:preset';
const exclusive = [['KIH-knob', 'KIH-hole'], ['KIH-S354C', 'KIH-Y349C'],
  ['charge-positive', 'charge-negative', 'DDKK-pos', 'DDKK-neg', 'ARTIG-pos', 'ARTIG-neg'],
  ['IHH-AAA-CH3', 'RF'], ['LALA', 'LALAPG', 'FALA', 'L235E'], ['LALAPG', 'P329G'],
  ['cFAE-F405L', 'cFAE-K409R', 'cFAE-R409K', 'cFAE-F405L-R409K'], ['N297A', 'N297G', 'N297Q'],
  ['DDKK-neg', 'cFAE-K409R', 'cFAE-R409K', 'cFAE-F405L-R409K'], ['YTE', 'IHH-AAA-CH2'], ['LS', 'IHH-AAA-CH3']];

export const areExclusiveAbmlPresets = (a: string, b: string): boolean =>
  a !== b && exclusive.some(ids => ids.includes(a) && ids.includes(b));

function parsePresetNote(comment: AbmlComment, domain: AbmlDomainType) {
  if (comment.key !== 'NOTE') return undefined;
  const parts = comment.value.split(';');
  const tokens = parts.map((part) => part.trim().toLowerCase());
  const ownedFlag = flagMarker.toLowerCase();
  const ownedPreset = presetMarker.toLowerCase();
  const markerIndex = tokens.findIndex((token) => token === ownedFlag || token === ownedPreset);
  if (markerIndex < 0 || tokens.slice(markerIndex + 1).some((token) => token === ownedFlag || token === ownedPreset)) return undefined;
  // A managed note identifies exactly one preset; ambiguous or unknown notes are manual text.
  const matches = ABML_PRESETS.filter(({ id }) => tokens.includes(id.toLowerCase()));
  const preset = matches[0];
  if (matches.length !== 1 || !preset || preset.domain !== domain) return undefined;
  return { parts, markerIndex, presetIndex: tokens.indexOf(preset.id.toLowerCase()), preset, ownsFlag: tokens[markerIndex] === ownedFlag };
}

export const MOD_TERM_LABELS: Readonly<Partial<Record<string, string>>> = Object.freeze({
  NOFCGR: 'Effector silencing (NOFCGR)',
  ENHANCEFCRN: 'FcRn half-life extension (ENHANCEFCRN)',
  NOPROTEINA: 'No Protein A binding (NOPROTEINA)',
  NOGLYCOS: 'Aglycosylated (NOGLYCOS)',
  STABILIZATION: 'Hinge stabilization (STABILIZATION)',
  DISULFIDE: 'Engineered disulfide (DISULFIDE)',
});

export interface VisibleAbmlComment extends AbmlComment {
  readonly groupIndex: number;
  readonly commentIndex: number;
  readonly managed: boolean;
}

/** Display entries are not serialization input; their indexes address the original commentGroups. */
export function visibleAbmlComments(domain: AbmlDomain, { hideManagedPresets = false } = {}): VisibleAbmlComment[] {
  return domain.commentGroups.flatMap((group, groupIndex) => {
    const managedNotes = group.map(comment => parsePresetNote(comment, domain.type));
    const managedMods = new Set(managedNotes.flatMap(note => note?.preset.term
      ? [group.findIndex(comment => comment.key === 'MOD' && comment.value.trim().toUpperCase() === note.preset.term)] : []));
    return group.flatMap((comment, commentIndex) => {
      const note = managedNotes[commentIndex];
      const managedMod = managedMods.has(commentIndex);
      if (hideManagedPresets ? managedMod : comment.key === 'NOTE' && /^\s*@MultiAb:/i.test(comment.value)) return [];
      const value = note ? note.parts.filter((_, index) => index !== note.markerIndex
        && (!hideManagedPresets || index !== note.presetIndex)).join(';').trim() : comment.value;
      return [{ ...comment, value, groupIndex, commentIndex, managed: !!note || managedMod }];
    });
  });
}

// Some older documents recorded only the exact preset name. It identifies the
// historical annotation, but does not establish ownership of a flag or MOD term.
function isBareLegacyCfaeNote(comment: AbmlComment, domain: AbmlDomain, preset: AbmlPreset): boolean {
  return domain.type === 'CH3' && preset.id === 'cFAE-R409K'
    && comment.key === 'NOTE' && comment.value.trim().toLowerCase() === preset.id.toLowerCase();
}

export function hasAbmlPreset(domain: AbmlDomain, preset: AbmlPreset): boolean {
  return domain.commentGroups.some(group => group.some(comment =>
    isBareLegacyCfaeNote(comment, domain, preset) || parsePresetNote(comment, domain.type)?.preset.id === preset.id));
}

export function setAbmlPreset(domain: AbmlDomain, preset: AbmlPreset, enabled: boolean,
  retainedImports: ReadonlySet<string> = new Set()): AbmlDomain {
  if (domain.type !== preset.domain || hasAbmlPreset(domain, preset) === enabled) return domain;
  if (enabled) {
    for (const rival of ABML_PRESETS.filter(({ id }) => areExclusiveAbmlPresets(id, preset.id) && !retainedImports.has(id))) {
      domain = setAbmlPreset(domain, rival, false);
    }
    const ownsFlag = !domain.modifiers.includes(preset.flag);
    const group = [
      ...(preset.term ? [newAbmlComment('MOD', preset.term)] : []),
      newAbmlComment('NOTE', `${preset.id}; ${ownsFlag ? flagMarker : presetMarker}`),
    ];
    return { ...domain, modifiers: ownsFlag ? [...domain.modifiers, preset.flag] : domain.modifiers, commentGroups: [...domain.commentGroups, group] };
  }
  let ownsFlag = false;
  const commentGroups = domain.commentGroups.flatMap((original) => {
    const group = original.filter(comment => !isBareLegacyCfaeNote(comment, domain, preset));
    for (const mark of group) {
      const managed = parsePresetNote(mark, domain.type);
      if (managed?.preset.id !== preset.id) continue;
      ownsFlag ||= managed.ownsFlag;
      const residual = managed.parts.filter((_, index) => index !== managed.presetIndex && index !== managed.markerIndex).join(';').trim();
      const mod = group.find((item) => item.key === 'MOD' && item.value === preset.term);
      const left = group.flatMap((item) => {
        if (item === mark) return residual ? [{ ...item, value: residual }] : [];
        return item === mod ? [] : [item];
      });
      return left.length ? [left] : [];
    }
    return group.length ? [group] : [];
  });
  if (!ownsFlag) return { ...domain, commentGroups };
  let retained = false;
  const transferred = commentGroups.map((group) => group.map((item) => {
    if (retained) return item;
    const managed = parsePresetNote(item, domain.type);
    if (!managed || managed.preset.flag !== preset.flag) return item;
    retained = true;
    if (managed.ownsFlag) return item;
    const parts = managed.parts.map((part, index) => index === managed.markerIndex ? part.replace(presetMarker, flagMarker) : part);
    return { ...item, value: parts.join(';') };
  }));
  return { ...domain, modifiers: retained ? domain.modifiers : domain.modifiers.filter((flag) => flag !== preset.flag), commentGroups: transferred };
}
