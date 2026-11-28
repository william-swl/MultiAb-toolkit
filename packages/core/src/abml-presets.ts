import type { AbmlComment, AbmlDomain, AbmlDomainType, AbmlModifier } from './abml-model.js';
import { newAbmlComment } from './abml-edit.js';

export interface AbmlPreset {
  readonly id: string;
  readonly name: string;
  readonly domain: AbmlDomainType;
  readonly flag: AbmlModifier;
  readonly term?: string;
  readonly scope: 'fc' | 'selected';
}

export const ABML_PRESETS: readonly AbmlPreset[] = [
  { id: 'YTE', name: 'YTE', domain: 'CH2', flag: '*', term: 'ENHANCEFCRN', scope: 'fc' },
  { id: 'LS', name: 'LS', domain: 'CH3', flag: '*', term: 'ENHANCEFCRN', scope: 'fc' },
  { id: 'LALA', name: 'LALA', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'LALAPG', name: 'LALAPG', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'S228P', name: 'S228P', domain: 'H', flag: '*', term: 'STABILIZATION', scope: 'selected' },
  { id: 'RF', name: 'RF', domain: 'CH3', flag: '*', term: 'NOPROTEINA', scope: 'selected' },
  { id: 'KIH-knob', name: 'KIH knob', domain: 'CH3', flag: '>', scope: 'selected' },
  { id: 'KIH-hole', name: 'KIH hole', domain: 'CH3', flag: '@', scope: 'selected' },
  { id: 'charge-positive', name: 'Positive charge', domain: 'CH3', flag: '+', scope: 'selected' },
  { id: 'charge-negative', name: 'Negative charge', domain: 'CH3', flag: '_', scope: 'selected' },
  { id: 'N297A', name: 'N297A', domain: 'CH2', flag: '!', scope: 'fc' },
  { id: 'N297G', name: 'N297G', domain: 'CH2', flag: '!', scope: 'fc' },
];

const tag = '@MultiAb:';

export function visibleAbmlComments(domain: AbmlDomain): AbmlComment[] {
  return domain.commentGroups.flat().flatMap((comment) => {
    if (comment.key !== 'NOTE') return [comment];
    const value = comment.value.replace(/(?:^|;\s*)@MultiAb:(?:flag|preset)\s*$/u, '').trim();
    return value ? [{ ...comment, value }] : [];
  });
}

export function hasAbmlPreset(domain: AbmlDomain, preset: AbmlPreset): boolean {
  return domain.commentGroups.some((group) => group.some(({ key, value }) => key === 'NOTE' && value.split(';').map((part) => part.trim()).includes(preset.id)));
}

export function setAbmlPreset(domain: AbmlDomain, preset: AbmlPreset, enabled: boolean): AbmlDomain {
  if (domain.type !== preset.domain || hasAbmlPreset(domain, preset) === enabled) return domain;
  if (enabled) {
    const ownsFlag = !domain.modifiers.includes(preset.flag);
    const group = [
      ...(preset.term ? [newAbmlComment('MOD', preset.term)] : []),
      newAbmlComment('NOTE', `${preset.id}; ${tag}${ownsFlag ? 'flag' : 'preset'}`),
    ];
    return { ...domain, modifiers: ownsFlag ? [...domain.modifiers, preset.flag] : domain.modifiers, commentGroups: [...domain.commentGroups, group] };
  }
  let ownsFlag = false;
  const commentGroups = domain.commentGroups.flatMap((group) => {
    const mark = group.find(({ key, value }) => key === 'NOTE' && value.split(';').map((part) => part.trim()).includes(preset.id));
    if (!mark) return [group];
    const values = mark.value.split(';').map((part) => part.trim());
    const managed = values.includes(`${tag}flag`) || values.includes(`${tag}preset`);
    if (values.includes(`${tag}flag`)) ownsFlag = true;
    const residual = values.filter((value) => value !== preset.id && !value.startsWith(tag));
    const left = group.flatMap((item) => {
      if (item === mark) return residual.length ? [{ ...item, value: residual.join('; ') }] : [];
      if (managed && item.key === 'MOD' && item.value === preset.term) return [];
      return [item];
    });
    return left.length ? [left] : [];
  });
  if (!ownsFlag) return { ...domain, commentGroups };
  const remaining = ABML_PRESETS.filter(({ flag, id }) => flag === preset.flag && id !== preset.id);
  const nextCombined = { ...domain, commentGroups };
  const another = remaining.find((candidate) => hasAbmlPreset(nextCombined, candidate));
  if (another) {
    const transferred = commentGroups.map((group) => group.map((item) => item.key === 'NOTE' && item.value.startsWith(`${another.id}; ${tag}preset`) ? { ...item, value: item.value.replace(`${tag}preset`, `${tag}flag`) } : item));
    return { ...domain, commentGroups: transferred };
  }
  return { ...domain, modifiers: domain.modifiers.filter((flag) => flag !== preset.flag), commentGroups };
}
