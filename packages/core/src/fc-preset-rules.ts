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
}

function rule(id: string, kind: FcDomainKind, category: MutationCategory, ...changes: string[]): FcRule {
  return { id, kind, category, sites: changes.map(s => {
    const [, from, eu, to] = /^([A-Z/]+)(\d+)([A-Z]|del)$/.exec(s)!;
    return { from: from!, eu: Number(eu), to: to === 'del' ? '' : to! };
  }) };
}
// Reference-relative signatures and offsets mirror apps/sequence_service/eu_numbering.py.
// S228P stabilizes the IgG4 hinge, not a new Cys; KiH/Protein A are not FcRn/effector edits.
export const fcRules: readonly FcRule[] = [rule('YTE','CH2','fcrn','M252Y','S254T','T256E'), rule('LS','CH3','fcrn','M428L','N434S'),
  rule('LALAPG','CH2','effector','L234A','L235A','P329G'), rule('LALA','CH2','effector','L234A','L235A'),
  rule('N297A','CH2','effector','N297A'), rule('N297G','CH2','effector','N297G'),
  rule('N297Q','CH2','effector','N297Q'), rule('P329G','CH2','effector','P329G'),
  rule('FALA','CH2','effector','F234A','L235A'),
  { ...rule('L235E', 'CH2', 'effector', 'L235E'), supportedSubclasses: ['IgG4'] },
  rule('K447del','CH3','other','K447del'), rule('RF','CH3','other','H435R','Y436F'),
  rule('cFAE-F405L', 'CH3', 'kih', 'F405L'), rule('cFAE-K409R', 'CH3', 'kih', 'K409R'), rule('cFAE-R409K', 'CH3', 'kih', 'R409K'),
  { ...rule('cFAE-F405L-R409K', 'CH3', 'kih', 'F405L', 'R409K'), supportedSubclasses: ['IgG4'] },
  rule('IHH-AAA-CH2','CH2','fcrn','I253A','H310A'), rule('IHH-AAA-CH3','CH3','fcrn','H435A'),
  rule('DDKK-pos','CH3','kih','D/E356K','D399K'), rule('DDKK-neg','CH3','kih','K392D','K/R409D'),
  rule('ARTIG-pos','CH3','kih','D/E356K'), rule('ARTIG-neg','CH3','kih','K439E'),
  rule('KIH-knob','CH3','kih','T366W'), rule('KIH-hole','CH3','kih','T366S','L368A','Y407V'),
  rule('KIH-S354C','CH3','disulfide','S354C'), rule('KIH-Y349C','CH3','disulfide','Y349C'), rule('S228P','H','disulfide','S228P')];

/** Display coordinates are EU reference positions, except for the two Kabat dsFv sites. */
export function formatFcRuleSites(presetId: string): string {
  const rule = fcRules.find(({ id }) => id === presetId);
  if (rule) return `${rule.sites.map(({ from, eu, to }) => `${from}${eu}${to || 'del'}`).join(' / ')} (EU)`;
  for (const kind of ['VH', 'VL'] as const) {
    const { presetId: frId, position } = roles[kind];
    if (frId === presetId) return `${kind} ${kind[1]}${position}C (Kabat)`;
  }
  return '';
}
