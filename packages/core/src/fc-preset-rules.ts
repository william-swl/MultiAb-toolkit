import { roles } from './fr-edit-evidence.js';
import type { DomainAddress } from './abml-edit.js';
import type { AbmlMolecule } from './abml-model.js';
import type { MutationCategory } from './mutation-categories.js';
import type { HumanSubclass } from './sequence-references.js';

export type FcDomainKind = 'CH2' | 'CH3' | 'H';
export const isFc = (kind: string): kind is FcDomainKind => kind === 'CH2' || kind === 'CH3' || kind === 'H';

export function adjacentFcSite(molecule: AbmlMolecule, address: DomainAddress,
  left: FcDomainKind, right: FcDomainKind): DomainAddress | undefined {
  const { chain, index } = address;
  const domains = molecule.chains[chain]?.domains;
  const local = domains?.[index];
  if (!local || local.split !== undefined || local.type !== left && local.type !== right) return undefined;
  const next = index + (local.type === left ? 1 : -1);
  const peer = domains?.[next];
  return peer?.type === (local.type === left ? right : left) && peer.split === undefined ? { chain, index: next } : undefined;
}
interface FcSite {
  readonly from: string;
  readonly eu: number;
  readonly to: string;
}

export interface FcRule {
  readonly id: string;
  readonly kind: FcDomainKind;
  readonly category: MutationCategory;
  readonly sites: readonly FcSite[];
  readonly supportedSubclasses?: readonly HumanSubclass[];
  readonly term?: string;
  /** Every site is a deletion forming a contiguous run at this end of the reference domain. */
  readonly deletion?: 'n-terminal' | 'c-terminal';
}

function rule(id: string, kind: FcDomainKind, category: MutationCategory, ...changes: string[]): FcRule {
  return { id, kind, category, sites: changes.map(s => {
    const [, from, eu, to] = /^([A-Z]+)(\d+)([A-Z]|del)$/.exec(s)!;
    return { from: from!, eu: Number(eu), to: to === 'del' ? '' : to! };
  }) };
}

const igg1 = ['IgG1', 'IgG1(REM)'] as const;
const igg4 = ['IgG4'] as const;
const silencing = (id: string, subclasses: readonly HumanSubclass[], ...sites: string[]): FcRule =>
  ({ ...rule(id, 'CH2', 'effector', ...sites), term: 'NOFCGR', supportedSubclasses: subclasses });
const enhancement = (id: string, kind: FcDomainKind, term: string, ...sites: string[]): FcRule =>
  ({ ...rule(id, kind, 'effector', ...sites), term, supportedSubclasses: igg1 });
const pairing = (id: string, ...sites: string[]): FcRule =>
  ({ ...rule(id, 'CH3', 'kih', ...sites), term: 'OTHER', supportedSubclasses: igg1 });

export const addedFcRules: readonly FcRule[] = [
  silencing('FES', igg1, 'L234F', 'L235E', 'P331S'),
  silencing('FEA', igg1, 'L234F', 'L235E', 'D265A'),
  silencing('DAPA', igg1, 'D265A', 'P329A'),
  silencing('LALAPA', igg1, 'L234A', 'L235A', 'P329A'),
  silencing('L235E-P329G', igg4, 'L235E', 'P329G'),
  silencing('FALA-P329G', igg4, 'F234A', 'L235A', 'P329G'),
  silencing('LALAGA', igg1, 'L234A', 'L235A', 'G237A'),
  silencing('AEASS', igg1, 'L234A', 'L235E', 'G237A', 'A330S', 'P331S'),
  { ...rule('D265A', 'CH2', 'effector', 'D265A'), term: 'NOFCGR' },
  enhancement('DE', 'CH2', 'ENHANCEFCGR', 'S239D', 'I332E'),
  enhancement('DLE', 'CH2', 'ENHANCEFCGR', 'S239D', 'A330L', 'I332E'),
  enhancement('GAALIE', 'CH2', 'ENHANCEFCGR', 'G236A', 'A330L', 'I332E'),
  enhancement('GASDALIE', 'CH2', 'ENHANCEFCGR', 'G236A', 'S239D', 'A330L', 'I332E'),
  enhancement('SELF', 'CH2', 'ENHANCEFCGR2B', 'S267E', 'L328F'),
  enhancement('HEXABODY-E430G', 'CH3', 'ENHANCECDC', 'E430G'),
  enhancement('HEXABODY-E345R', 'CH3', 'ENHANCECDC', 'E345R'),
  enhancement('LPLIL-CH2', 'CH2', 'ENHANCEFCGR', 'F243L', 'R292P', 'Y300L', 'V305I'),
  enhancement('LPLIL-CH3', 'CH3', 'ENHANCEFCGR', 'P396L'),
  { ...rule('IgG4-R409K', 'CH3', 'other', 'R409K'), term: 'STABILIZATION', supportedSubclasses: igg4 },
  { ...rule('GKdel', 'CH3', 'other', 'G446del', 'K447del'), term: 'OTHER', deletion: 'c-terminal' },
  { ...rule('QL-CH2', 'CH2', 'fcrn', 'T250Q'), term: 'ENHANCEFCRN' },
  { ...rule('QL-CH3', 'CH3', 'fcrn', 'M428L'), term: 'ENHANCEFCRN' },
  { ...rule('N434A', 'CH3', 'fcrn', 'N434A'), term: 'ENHANCEFCRN' },
  pairing('ZW1-A', 'T350V', 'L351Y', 'F405A', 'Y407V'),
  pairing('ZW1-B', 'T350V', 'T366L', 'K392L', 'T394W'),
  pairing('EW-RVT-A', 'K360E', 'K409W'),
  pairing('EW-RVT-B', 'Q347R', 'D399V', 'F405T'),
];

export function fcRuleContains(superset: FcRule, subset: FcRule): boolean {
  return superset.kind === subset.kind && superset.sites.length > subset.sites.length
    && subset.sites.every(({ from, eu, to }) => superset.sites.some(site => site.eu === eu && site.from === from && site.to === to));
}

export const newFcPairs = [['ZW1-A', 'ZW1-B'], ['EW-RVT-A', 'EW-RVT-B']] as const;
// Reference-relative signatures and offsets mirror apps/sequence_service/eu_numbering.py.
// S228P stabilizes the IgG4 hinge without adding a Cys, so it is not a disulfide edit;
// KiH and Protein A changes are not FcRn or effector edits either.
export const fcRules: readonly FcRule[] = [...addedFcRules, rule('YTE','CH2','fcrn','M252Y','S254T','T256E'), rule('LS','CH3','fcrn','M428L','N434S'),
  rule('LALAPG','CH2','effector','L234A','L235A','P329G'), rule('LALA','CH2','effector','L234A','L235A'),
  rule('N297A','CH2','effector','N297A'), rule('N297G','CH2','effector','N297G'),
  rule('N297Q','CH2','effector','N297Q'), rule('P329G','CH2','effector','P329G'),
  rule('FALA','CH2','effector','F234A','L235A'),
  { ...rule('L235E', 'CH2', 'effector', 'L235E'), supportedSubclasses: ['IgG4'] },
  { ...rule('K447del','CH3','other','K447del'), deletion: 'c-terminal' },
  rule('RF','CH3','other','H435R','Y436F'),
  // Two ways to remove the free upper-hinge cysteine of an IgG1 chain that has no light-chain
  // partner. Both are gated by the frozen reference: IgG4 carries G220 and is never offered.
  rule('C220S','H','disulfide','C220S'),
  { ...rule('H-upper-del','H','other','E216del','P217del','K218del','S219del','C220del'), deletion: 'n-terminal' },
  rule('cFAE-F405L', 'CH3', 'kih', 'F405L'), rule('cFAE-K409R', 'CH3', 'kih', 'K409R'), rule('cFAE-R409K', 'CH3', 'kih', 'R409K'),
  { ...rule('cFAE-F405L-R409K', 'CH3', 'kih', 'F405L', 'R409K'), supportedSubclasses: ['IgG4'] },
  rule('IHH-AAA-CH2','CH2','fcrn','I253A','H310A'), rule('IHH-AAA-CH3','CH3','fcrn','H435A'),
  rule('DDKK-pos-D','CH3','kih','D356K','D399K'), rule('DDKK-pos-E','CH3','kih','E356K','D399K'),
  rule('DDKK-neg-K','CH3','kih','K392D','K409D'), rule('DDKK-neg-R','CH3','kih','K392D','R409D'),
  rule('ARTS3-pos-D','CH3','kih','D356K'), rule('ARTS3-pos-E','CH3','kih','E356K'), rule('ARTS3-neg','CH3','kih','K439E'),
  rule('KIH-knob','CH3','kih','T366W'), rule('KIH-hole','CH3','kih','T366S','L368A','Y407V'),
  rule('KIH-S354C','CH3','disulfide','S354C'), rule('KIH-Y349C','CH3','disulfide','Y349C'), rule('S228P','H','other','S228P')];

/** CH3 charge-pair roles are one rule per same-position background residue: EU356 is D in the
 * IgG1 G1m1 allotype and E in nG1m1 and IgG4; EU409 is K in IgG1 and R in IgG4. Pairing decisions
 * use the family and sign, never the background suffix, because the two chains of one design can
 * carry different suffixes (an nG1m1 IgG1 pairs ARTS3-pos-E with ARTS3-neg). */
export type ChargeRoleFamily = 'DDKK' | 'ARTS3';
export interface ChargeRole { readonly family: ChargeRoleFamily; readonly sign: 'pos' | 'neg' }

export function chargeRole(presetId: string): ChargeRole | undefined {
  const match = /^(DDKK|ARTS3)-(pos|neg)(?:-[A-Z])?$/.exec(presetId);
  return match ? { family: match[1] as ChargeRoleFamily, sign: match[2] as ChargeRole['sign'] } : undefined;
}

/** The reference residue at an EU position of a frozen constant-domain module. */
export function ruleAnchorResidue(rule: FcRule, sequence: string, positions: readonly (number | undefined)[]): string | undefined {
  const eu = rule.deletion === 'n-terminal' ? rule.sites.at(-1)!.eu + 1 : rule.sites[0]!.eu - 1;
  const index = positions.indexOf(eu);
  return index < 0 ? undefined : sequence[index];
}

/** The reference background a background-specific charge-role variant applies to. */
export function fcPresetBackgroundLabel(presetId: string): string {
  switch (/-(?:pos|neg)-([DEKR])$/.exec(presetId)?.[1]) {
    case 'D': return 'IgG1 G1m1';
    case 'E': return 'IgG1 nG1m1 / IgG4';
    case 'K': return 'IgG1';
    case 'R': return 'IgG4';
    default: return '';
  }
}

/** Display coordinates are EU reference positions, except for the two Kabat dsFv sites. */
export function formatFcRuleSites(presetId: string): string {
  const rule = fcRules.find(({ id }) => id === presetId);
  if (rule?.deletion && rule.sites.length > 1) {
    return `Δ${rule.sites[0]!.eu}–${rule.sites.at(-1)!.eu} ${rule.sites.map(({ from }) => from).join('')} (EU)`;
  }
  if (rule) return `${rule.sites.map(({ from, eu, to }) => `${from}${eu}${to || 'del'}`).join(' / ')} (EU)`;
  for (const kind of ['VH', 'VL'] as const) {
    const { presetId: frId, position } = roles[kind];
    if (frId === presetId) return `${kind} ${kind[1]}${position}C (Kabat)`;
  }
  return '';
}

// Review-only evidence. SEED is a strand exchange, not a short substitution motif.
export function declaresSeed(domain: AbmlMolecule['chains'][number]['domains'][number]): boolean {
  return domain.type === 'CH3' && domain.commentGroups.some(group =>
    group.some(c => c.key === 'MOD') && group.some(c => c.key === 'NOTE' && c.value.trim().toUpperCase() === 'SEED'));
}

export const dhsSites = [[309, 'D'], [311, 'H'], [434, 'S']] as const;

export const fcMechanisms = {
  pairing: {
    KiH: ['KIH-knob', 'KIH-hole'],
    'DD-KK': ['DDKK-pos-D', 'DDKK-pos-E', 'DDKK-neg-K', 'DDKK-neg-R'],
    'ART-S3': ['ARTS3-pos-D', 'ARTS3-pos-E', 'ARTS3-neg'],
    ZW1: newFcPairs[0],
    'EW-RVT': newFcPairs[1],
    cFAE: ['cFAE-F405L', 'cFAE-K409R', 'cFAE-F405L-R409K'],
  },
  fcrn: { 'IHH-AAA': ['IHH-AAA-CH2', 'IHH-AAA-CH3'], YTE: ['YTE'], LS: ['LS'], N434A: ['N434A'], QL: ['QL-CH2','QL-CH3'], RF: ['RF'] },
  hexabody: ['HEXABODY-E345R', 'HEXABODY-E430G'],
} as const;

export function pairingPlatforms(has: (id: string) => boolean): string[] {
  const found = Object.entries(fcMechanisms.pairing).filter(([, roles]) => roles.some(has)).map(([name]) => name);
  // D356K is also a subset of the positive DD-KK signature.
  return found.filter(name => name !== 'ART-S3' || !found.includes('DD-KK') || has('ARTS3-neg'));
}
