import { pairingPlatforms } from './fc-preset-rules.js';
import { setDomainMetadata } from './project-domain-metadata.js';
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
  { id: 'C220S', name: 'C220S', domain: 'H', flag: '*', term: 'OTHER', scope: 'selected' },
  { id: 'H-upper-del', name: 'Upper hinge Δ216–220', domain: 'H', flag: '*', term: 'OTHER', scope: 'selected' },
  { id: 'RF', name: 'RF', domain: 'CH3', flag: '*', term: 'NOPROTEINA', scope: 'selected' },
  { id: 'KIH-knob', name: 'KIH knob', domain: 'CH3', flag: '>', scope: 'selected' },
  { id: 'KIH-hole', name: 'KIH hole', domain: 'CH3', flag: '@', scope: 'selected' },
  { id: 'KIH-S354C', name: 'S354C', domain: 'CH3', flag: '*', term: 'DISULFIDE', scope: 'selected' },
  { id: 'KIH-Y349C', name: 'Y349C', domain: 'CH3', flag: '*', term: 'DISULFIDE', scope: 'selected' },
  { id: 'IHH-AAA-CH2', name: 'IHH-AAA (CH2)', domain: 'CH2', flag: '*', term: 'REDUCEFCRN', scope: 'fc' },
  { id: 'IHH-AAA-CH3', name: 'IHH-AAA (CH3)', domain: 'CH3', flag: '*', term: 'REDUCEFCRN', scope: 'fc' },
  { id: 'DDKK-pos-D', name: 'DD–KK (+) D356K', domain: 'CH3', flag: '+', scope: 'selected' },
  { id: 'DDKK-pos-E', name: 'DD–KK (+) E356K', domain: 'CH3', flag: '+', scope: 'selected' },
  { id: 'DDKK-neg-K', name: 'DD–KK (−) K409D', domain: 'CH3', flag: '_', scope: 'selected' },
  { id: 'DDKK-neg-R', name: 'DD–KK (−) R409D', domain: 'CH3', flag: '_', scope: 'selected' },
  { id: 'ARTS3-pos-D', name: 'ART-S3 (+) D356K', domain: 'CH3', flag: '+', scope: 'selected' },
  { id: 'ARTS3-pos-E', name: 'ART-S3 (+) E356K', domain: 'CH3', flag: '+', scope: 'selected' },
  { id: 'ARTS3-neg', name: 'ART-S3 (−)', domain: 'CH3', flag: '_', scope: 'selected' },
  { id: 'charge-positive', name: 'Positive charge', domain: 'CH3', flag: '+', scope: 'selected' },
  { id: 'charge-negative', name: 'Negative charge', domain: 'CH3', flag: '_', scope: 'selected' },
  { id: 'N297A', name: 'N297A', domain: 'CH2', flag: '!', scope: 'fc' },
  { id: 'N297Q', name: 'N297Q', domain: 'CH2', flag: '!', scope: 'fc' },
  { id: 'N297G', name: 'N297G', domain: 'CH2', flag: '!', scope: 'fc' },
  { id: 'FES', name: 'FES', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'FEA', name: 'FEA', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'DAPA', name: 'DAPA', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'LALAPA', name: 'LALAPA', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'L235E-P329G', name: 'L235E-P329G', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'FALA-P329G', name: 'FALA-P329G', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'LALAGA', name: 'LALAGA', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'AEASS', name: 'AEASS', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'D265A', name: 'D265A', domain: 'CH2', flag: '*', term: 'NOFCGR', scope: 'fc' },
  { id: 'DE', name: 'DE', domain: 'CH2', flag: '*', term: 'ENHANCEFCGR', scope: 'fc' },
  { id: 'DLE', name: 'DLE', domain: 'CH2', flag: '*', term: 'ENHANCEFCGR', scope: 'fc' },
  { id: 'GAALIE', name: 'GAALIE', domain: 'CH2', flag: '*', term: 'ENHANCEFCGR', scope: 'fc' },
  { id: 'GASDALIE', name: 'GASDALIE', domain: 'CH2', flag: '*', term: 'ENHANCEFCGR', scope: 'fc' },
  { id: 'SELF', name: 'SELF', domain: 'CH2', flag: '*', term: 'ENHANCEFCGR2B', scope: 'fc' },
  { id: 'LPLIL-CH2', name: 'LPLIL-CH2', domain: 'CH2', flag: '*', term: 'ENHANCEFCGR', scope: 'fc' },
  { id: 'QL-CH2', name: 'QL-CH2', domain: 'CH2', flag: '*', term: 'ENHANCEFCRN', scope: 'fc' },
  { id: 'HEXABODY-E430G', name: 'HEXABODY-E430G', domain: 'CH3', flag: '*', term: 'ENHANCECDC', scope: 'fc' },
  { id: 'HEXABODY-E345R', name: 'HEXABODY-E345R', domain: 'CH3', flag: '*', term: 'ENHANCECDC', scope: 'fc' },
  { id: 'LPLIL-CH3', name: 'LPLIL-CH3', domain: 'CH3', flag: '*', term: 'ENHANCEFCGR', scope: 'fc' },
  { id: 'IgG4-R409K', name: 'IgG4-R409K', domain: 'CH3', flag: '*', term: 'STABILIZATION', scope: 'fc' },
  { id: 'GKdel', name: 'GKdel', domain: 'CH3', flag: '*', term: 'OTHER', scope: 'fc' },
  { id: 'QL-CH3', name: 'QL-CH3', domain: 'CH3', flag: '*', term: 'ENHANCEFCRN', scope: 'fc' },
  { id: 'N434A', name: 'N434A', domain: 'CH3', flag: '*', term: 'ENHANCEFCRN', scope: 'fc' },
  { id: 'ZW1-A', name: 'ZW1-A', domain: 'CH3', flag: '*', term: 'OTHER', scope: 'selected' },
  { id: 'ZW1-B', name: 'ZW1-B', domain: 'CH3', flag: '*', term: 'OTHER', scope: 'selected' },
  { id: 'EW-RVT-A', name: 'EW-RVT-A', domain: 'CH3', flag: '*', term: 'OTHER', scope: 'selected' },
  { id: 'EW-RVT-B', name: 'EW-RVT-B', domain: 'CH3', flag: '*', term: 'OTHER', scope: 'selected' },
];

/** One CH3 charge role per domain, whichever background variant it uses. The (−) DD–KK
 * variants also occupy EU409, so they conflict with every cFAE role. */
const chargeRolePresets = ['DDKK-pos-D', 'DDKK-pos-E', 'DDKK-neg-K', 'DDKK-neg-R',
  'ARTS3-pos-D', 'ARTS3-pos-E', 'ARTS3-neg'];
const cfaeRolePresets = ['cFAE-F405L', 'cFAE-K409R', 'cFAE-R409K', 'cFAE-F405L-R409K'];

const exclusive = [
  ...['N297A', 'N297G', 'N297Q', 'SELF'].flatMap(id =>
    ['DE', 'DLE', 'GAALIE', 'GASDALIE', 'SELF', 'LPLIL-CH2']
      .filter(other => other !== id).map(other => [id, other])),
  ['LS', 'N434A'], ['IgG4-R409K', 'DDKK-neg-R', 'DDKK-neg-K'],
  ['ZW1-A','ZW1-B'], ['EW-RVT-A','EW-RVT-B'], ['K447del','GKdel'],
  ['FES','FEA','LALA','LALAPG','FALA','L235E','LALAPA','LALAGA','AEASS','FALA-P329G','L235E-P329G'],
  ['LALAPG','LALAPA','DAPA','P329G','L235E-P329G','FALA-P329G'],
  ['DAPA','FEA','D265A'], ['DE','DLE','GAALIE','GASDALIE'], ['AEASS','DLE','GAALIE','GASDALIE'],
  ['KIH-knob', 'KIH-hole'], ['KIH-S354C', 'KIH-Y349C'], ['C220S', 'H-upper-del'],
  ['charge-positive', 'charge-negative', ...chargeRolePresets],
  ['IHH-AAA-CH3', 'RF'],
  cfaeRolePresets, ['N297A', 'N297G', 'N297Q'],
  ['DDKK-neg-K', 'DDKK-neg-R', ...cfaeRolePresets], ['YTE', 'IHH-AAA-CH2'], ['LS', 'IHH-AAA-CH3']];

export const areExclusiveAbmlPresets = (a: string, b: string): boolean =>
  a !== b && (exclusive.some(ids => ids.includes(a) && ids.includes(b)) || pairingPlatforms(id => id === a || id === b).length > 1);

function presetGroup(group: readonly AbmlComment[], domain: AbmlDomain, preset: AbmlPreset): boolean {
  return domain.type === preset.domain && domain.modifiers.includes(preset.flag)
    && group.some(comment => comment.key === 'NOTE' && comment.value.trim() === preset.id)
    && (!preset.term || group.some(comment => comment.key === 'MOD' && comment.value.trim().toUpperCase() === preset.term));
}

export const MOD_TERM_LABELS: Readonly<Partial<Record<string, string>>> = Object.freeze({
  NOFCGR: 'Effector silencing (NOFCGR)',
  ENHANCEFCGR: 'Enhanced Fcγ receptor engagement (ENHANCEFCGR)',
  ENHANCEFCGR2B: 'Enhanced FcγRIIb engagement (ENHANCEFCGR2B)',
  ENHANCECDC: 'Enhanced complement activity (ENHANCECDC)',
  REDUCEFCRN: 'Reduced FcRn binding (REDUCEFCRN)',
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
    const preset = ABML_PRESETS.find(candidate => presetGroup(group, domain, candidate));
    const modIndex = preset?.term ? group.findIndex(comment => comment.key === 'MOD' && comment.value.trim().toUpperCase() === preset.term) : -1;
    return group.flatMap((comment, commentIndex) => {
      const managed = !!preset && (comment.key === 'NOTE' && comment.value.trim() === preset.id
        || commentIndex === modIndex);
      return hideManagedPresets && managed ? [] : [{ ...comment, groupIndex, commentIndex, managed }];
    });
  });
}

export function hasAbmlPreset(domain: AbmlDomain, preset: AbmlPreset): boolean {
  return domain.commentGroups.some(group => presetGroup(group, domain, preset));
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
      newAbmlComment('NOTE', preset.id),
    ];
    return setDomainMetadata({ ...domain, modifiers: ownsFlag ? [...domain.modifiers, preset.flag] : domain.modifiers,
      commentGroups: [...domain.commentGroups, group] },
    { presets: { ...domain.metadata?.presets, [preset.id]: ownsFlag } });
  }

  const presets = { ...domain.metadata?.presets };
  const ownsFlag = presets[preset.id];
  delete presets[preset.id];
  const index = domain.commentGroups.findIndex(group => presetGroup(group, domain, preset));
  const group = domain.commentGroups[index]!;
  const mod = ownsFlag === undefined ? -1 : group.findIndex(comment => comment.key === 'MOD' && comment.value.trim().toUpperCase() === preset.term);
  const commentGroups = domain.commentGroups.map((notes, at) => at !== index ? notes : notes.filter((comment, i) =>
    i !== mod && !(comment.key === 'NOTE' && comment.value.trim() === preset.id))).filter(notes => notes.length);
  const next = { ...domain, commentGroups };
  const remaining = ABML_PRESETS.find(candidate => candidate.id !== preset.id && candidate.flag === preset.flag && hasAbmlPreset(next, candidate));
  if (ownsFlag && remaining && Object.hasOwn(presets, remaining.id)) presets[remaining.id] = true;
  return setDomainMetadata({ ...next, modifiers: ownsFlag && !remaining ? next.modifiers.filter(flag => flag !== preset.flag) : next.modifiers },
    { presets: Object.keys(presets).length ? presets : undefined });
}
