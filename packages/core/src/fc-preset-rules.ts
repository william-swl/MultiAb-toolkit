import type { MutationCategory } from './mutation-categories.js';

export type FcDomainKind = 'CH2' | 'CH3' | 'H';
export const isFc = (kind: string): kind is FcDomainKind => kind === 'CH2' || kind === 'CH3' || kind === 'H';
function rule(id:string, kind:FcDomainKind, category:MutationCategory, ...changes:string[]) {
  return { id, kind, category, sites: changes.map(s => {
    const deletion = s.endsWith('del');
    return { from: s[0]!, eu: Number(s.slice(1, deletion ? -3 : -1)), to: deletion ? '' : s.at(-1)! };
  }) };
}
// Reference-relative signatures and offsets mirror apps/sequence_service/eu_numbering.py.
// S228P stabilizes the IgG4 hinge, not a new Cys; KiH/Protein A are not FcRn/effector edits.
export const fcRules = [rule('YTE','CH2','fcrn','M252Y','S254T','T256E'), rule('LS','CH3','fcrn','M428L','N434S'),
  rule('LALAPG','CH2','effector','L234A','L235A','P329G'), rule('LALA','CH2','effector','L234A','L235A'),
  rule('N297A','CH2','effector','N297A'), rule('N297G','CH2','effector','N297G'),
  rule('N297Q','CH2','effector','N297Q'), rule('P329G','CH2','effector','P329G'),
  rule('FALA','CH2','effector','F234A','L235A'), rule('K447del','CH3','other','K447del'), rule('RF','CH3','other','H435R','Y436F'),
  rule('KIH-knob','CH3','kih','T366W'), rule('KIH-hole','CH3','kih','T366S','L368A','Y407V'),
  rule('KIH-S354C','CH3','disulfide','S354C'), rule('KIH-Y349C','CH3','disulfide','Y349C'), rule('S228P','H','disulfide','S228P')];
export type FcRule = typeof fcRules[number];
