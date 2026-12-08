export const ABML_DOMAIN_TYPES = [
  'VHH', 'VL', 'CL', 'VH', 'CH1', 'CH2', 'CH3', 'CH4', 'CHS', 'H', 'J', 'L', 'X', 'C',
] as const;
export const ABML_MODIFIERS = ['>', '@', '+', '_', '!', '*'] as const;
export const ABML_COMMENT_KEYS = ['ANTI', 'MOD', 'TYPE', 'LENGTH', 'NOTE'] as const;
export const REFERENCE_FAB_NOTE = '@MultiAb:referenceFab';

export type AbmlDomainType = (typeof ABML_DOMAIN_TYPES)[number] | 'CH5';
export type AbmlModifier = (typeof ABML_MODIFIERS)[number];

export function isDomainModifierAllowed(type: AbmlDomainType, modifier: AbmlModifier, hasCH4 = false): boolean {
  if (modifier === '*') return true;
  if (modifier === '!') return type === 'CH2' || hasCH4 && type === 'CH3';
  if (modifier === '>' || modifier === '@') return type === 'CH3';
  return type === 'CH3' || type === 'CH1' || type === 'CL';
}

export function supportsDomainSpecificity(type: AbmlDomainType): boolean {
  return type === 'VH' || type === 'VL' || type === 'VHH' || type === 'X';
}
export type AbmlCommentKey = (typeof ABML_COMMENT_KEYS)[number] | 'CLASS';
export type AbmlSequenceKind = 'ASEQ' | 'DSEQ';

/** Half-open UTF-16 offsets in the original input, like String.slice. */
export interface AbmlSpan {
  readonly start: number;
  readonly end: number;
}

export interface AbmlDiagnostic {
  readonly severity: 'error' | 'warning' | 'info';
  readonly code: string;
  readonly message: string;
  readonly span: AbmlSpan;
}

export interface AbmlComment {
  readonly key: AbmlCommentKey;
  readonly value: string;
  readonly span: AbmlSpan;
}

export const NEW_SPAN: AbmlSpan = { start: 0, end: 0 };

export function newAbmlComment(key: AbmlCommentKey, value: string): AbmlComment {
  return { key, value, span: NEW_SPAN };
}

export interface AbmlDomain {
  readonly type: AbmlDomainType;
  readonly modifiers: readonly AbmlModifier[];
  readonly split?: number;
  readonly specificity?: string;
  readonly id?: number;
  readonly partners: readonly number[];
  readonly disulfides: readonly number[];
  readonly commentGroups: readonly (readonly AbmlComment[])[];
  readonly span: AbmlSpan;
}

export interface AbmlChain {
  readonly domains: readonly AbmlDomain[];
  readonly span: AbmlSpan;
}

export interface AbmlSequence {
  readonly kind: AbmlSequenceKind;
  readonly id: number;
  readonly value: string;
  readonly span: AbmlSpan;
}

export interface AbmlMolecule {
  readonly chains: readonly AbmlChain[];
  readonly sequences: readonly AbmlSequence[];
}

export interface AbmlParseResult {
  readonly molecule: AbmlMolecule;
  readonly diagnostics: readonly AbmlDiagnostic[];
}
