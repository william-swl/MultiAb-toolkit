import type { ProjectDomainMetadata } from './project-domain-metadata.js';

export const ABML_DOMAIN_TYPES = [
  'VHH', 'VL', 'CL', 'VH', 'CH1', 'CH2', 'CH3', 'CH4', 'CHS', 'H', 'J', 'L', 'X', 'C',
] as const;
export const ABML_MODIFIERS = ['>', '@', '+', '_', '!', '*'] as const;
export const ABML_COMMENT_KEYS = ['ANTI', 'MOD', 'TYPE', 'LENGTH', 'NOTE'] as const;

export type AbmlDomainType = (typeof ABML_DOMAIN_TYPES)[number] | 'CH5';
export type AbmlModifier = (typeof ABML_MODIFIERS)[number];

export function isDomainModifierAllowed(type: AbmlDomainType, modifier: AbmlModifier, hasCH4 = false): boolean {
  if (modifier === '*') return true;
  if (modifier === '!') return type === 'CH2' || hasCH4 && ['H', 'CH1', 'CH3', 'CH4'].includes(type);
  if (modifier === '>' || modifier === '@') return type === 'CH3';
  return type === 'CH3' || type === 'CH1' || type === 'CL';
}

/** Domains that may carry a glycan on a non-IgG heavy chain (IgA O-glycan hinge, IgM/IgE CH1–CH4). */
export function isPossibleGlycanDomain(type: AbmlDomainType): boolean {
  return ['H', 'CH1', 'CH2', 'CH3', 'CH4'].includes(type);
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
  readonly metadata?: ProjectDomainMetadata;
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

export interface DomainSequence {
  readonly kind: AbmlSequenceKind;
  readonly id: number;
  readonly value: string;
}

export interface AbmlMolecule {
  readonly chains: readonly AbmlChain[];
  readonly sequences: readonly AbmlSequence[];
}

export interface AbmlParseResult {
  readonly molecule: AbmlMolecule;
  readonly diagnostics: readonly AbmlDiagnostic[];
}

export function extractDomainSequences(molecule: AbmlMolecule): readonly DomainSequence[] {
  return molecule.sequences.map(({ kind, id, value }) => ({ kind, id, value }));
}

export function withDomainSequences(molecule: AbmlMolecule, sequences?: readonly DomainSequence[]): AbmlMolecule {
  if (!sequences?.length || molecule.sequences.length) return molecule;
  return { ...molecule, sequences: sequences.map(record => ({ ...record, span: NEW_SPAN })) };
}

export function retainDomainSequences(molecule: AbmlMolecule, sequences?: readonly DomainSequence[],
  previous?: AbmlMolecule): readonly DomainSequence[] | undefined {
  if (!sequences?.length) return undefined;
  const previousTypes = previous && new Map(previous.chains.flatMap(({ domains }) =>
    domains.flatMap(({ id, type }) => id !== undefined ? [[id, type] as const] : [])));
  const live = new Map<number, AbmlDomainType>();
  for (const { domains } of molecule.chains) {
    for (const { id, type } of domains) {
      if (id !== undefined && type !== 'C') live.set(id, type);
    }
  }
  const retained = sequences.filter(({ id }) => {
    const type = live.get(id);
    return type !== undefined && (!previousTypes || previousTypes.get(id) === type);
  });
  return retained.length ? retained : undefined;
}

const ASCII_SEQUENCE = /^[A-Za-z]+$/;
const POSITIVE_INT = /^[1-9]\d*$/;

export function readDomainSequences(value: unknown): readonly DomainSequence[] | undefined {
  if (value == null) return undefined;
  if (Array.isArray(value)) {
    const records: DomainSequence[] = [];
    for (const item of value) {
      if (!item || typeof item !== 'object') return undefined;
      const { kind, id, value: sequence } = item as Record<string, unknown>;
      if ((kind !== 'ASEQ' && kind !== 'DSEQ') || typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1
        || typeof sequence !== 'string' || !ASCII_SEQUENCE.test(sequence)) return undefined;
      records.push({ kind, id, value: sequence });
    }
    return records;
  }
  if (typeof value !== 'object') return undefined;
  const entries = Object.entries(value as Record<string, unknown>);
  const records: DomainSequence[] = [];
  for (const [key, sequence] of entries) {
    if (!POSITIVE_INT.test(key)) return undefined;
    const id = Number(key);
    if (!Number.isSafeInteger(id) || typeof sequence !== 'string' || !ASCII_SEQUENCE.test(sequence)) return undefined;
    records.push({ kind: 'ASEQ', id, value: sequence });
  }
  return records.sort((left, right) => left.id - right.id);
}
