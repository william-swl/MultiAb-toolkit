import { newAbmlComment, updateAbmlDomains } from './abml-edit.js';
import type { DomainAddress } from './abml-edit.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';

export const VARIABLE_NUMBERING_SCHEMES = ['Kabat', 'IMGT'] as const;
export type VariableNumberingScheme = (typeof VARIABLE_NUMBERING_SCHEMES)[number];
export interface VariableNumberingResidue {
  readonly domainPosition: number;
  readonly position: number;
  readonly insertion: string;
  readonly observed: string;
  /** Original residue declared by the numbering source, when supplied. */
  readonly original?: string;
}
export interface VariableNumberingInput {
  readonly scheme: VariableNumberingScheme;
  readonly source: string;
  readonly rows: string;
}
export interface VariableNumbering {
  readonly scheme: VariableNumberingScheme;
  readonly source: string;
  readonly residues: readonly (VariableNumberingResidue & { readonly chainPosition: number | null })[];
  readonly unnumbered: number;
}

const prefix = '@MultiAb:variableNumbering=v1:';
const key = '@MultiAb:variableNumbering=';
const sequenceLetters = /^[ACDEFGHIKLMNPQRSTVWYX]+$/;
const rowPattern = /^(\d+)\s+([1-9]\d*)([A-Z]*)\s+([ACDEFGHIKLMNPQRSTVWY])(?:\s+([ACDEFGHIKLMNPQRSTVWY]))?$/;
export function isNumberableVariable(domain: AbmlDomain): boolean {
  return domain.split === undefined && (domain.type === 'VH' || domain.type === 'VL' || domain.type === 'VHH');
}

function parseRows(rows: string, sequence: string): VariableNumberingResidue[] {
  const positions = new Set<number>();
  const labels = new Set<string>();
  const residues = rows.trim().split(/\n/).map((row, index) => {
    const match = rowPattern.exec(row.trim());
    if (!match) throw new Error(`Numbering row ${index + 1}: use domain position, scheme label, observed residue and optional original residue.`);
    const [, domainNumber, schemeNumber, insertion = '', observed = '', original] = match;
    const domainPosition = Number(domainNumber);
    const position = Number(schemeNumber);
    if (!Number.isSafeInteger(position) || sequence[domainPosition - 1] !== observed) {
      throw new Error(`Numbering row ${index + 1}: invalid label or residue mismatch with the supplied ASEQ.`);
    }
    const label = `${position}${insertion}`;
    if (positions.has(domainPosition) || labels.has(label)) throw new Error(`Numbering row ${index + 1}: duplicate domain position or scheme label.`);
    positions.add(domainPosition);
    labels.add(label);
    return { domainPosition, position, insertion, observed, ...(original ? { original } : {}) };
  });
  return residues.sort((a, b) => a.domainPosition - b.domainPosition);
}

export function formatVariableNumberingRows(residues: readonly VariableNumberingResidue[]): string {
  return residues.map(({ domainPosition, position, insertion, observed, original }) =>
    `${domainPosition} ${position}${insertion} ${observed}${original ? ` ${original}` : ''}`).join('\n');
}

function validateSource(source: string): string {
  if (!source.trim() || /[\x00-\x1f\x7f]/.test(source)) throw new Error('Provide a numbering source on one line.');
  return source.trim();
}

/** Read only explicit, exact-sequence declarations. Omitted positions have no scheme label. */
export function inspectVariableNumbering(domain: AbmlDomain, sequence: string | null, offset: number | null): {
  maps: VariableNumbering[]; warnings: string[];
} {
  const notes = domain.commentGroups.flatMap(group => group.filter(c => c.key === 'NOTE' && c.value.trim().startsWith(key)).map(c => c.value.trim()));
  const maps: VariableNumbering[] = [];
  const warnings: string[] = [];
  if (!notes.length) return { maps, warnings };
  if (!isNumberableVariable(domain) || !sequence || !sequenceLetters.test(sequence)) {
    warnings.push('Variable numbering requires an unsplit VH, VL or VHH with a unique supplied ASEQ.');
    return { maps, warnings };
  }
  if (notes.some(note => !VARIABLE_NUMBERING_SCHEMES.some(scheme => note.startsWith(`${prefix}${scheme}:`)))) {
    warnings.push('Unrecognized variable numbering declaration.');
  }
  for (const scheme of VARIABLE_NUMBERING_SCHEMES) {
    const qualifier = `${prefix}${scheme}:`;
    const declarations = notes.filter(note => note.startsWith(qualifier));
    if (!declarations.length) continue;
    try {
      if (declarations.length !== 1) throw new Error('Multiple declarations for this scheme.');
      const [encodedSource, aseq, rows, extra] = declarations[0]!.slice(qualifier.length).split(':');
      if (!encodedSource || !rows || extra !== undefined) throw new Error('Malformed numbering declaration.');
      if (aseq !== sequence) throw new Error('The declaration belongs to a different ASEQ.');
      const source = validateSource(decodeURIComponent(encodedSource));
      const residues = parseRows(rows.replaceAll(',', '\n'), sequence).map(residue => {
        const physical = offset === null ? null : offset + residue.domainPosition;
        return { ...residue, chainPosition: Number.isSafeInteger(physical) ? physical : null };
      });
      maps.push({ scheme, source, residues, unnumbered: sequence.length - residues.length });
    } catch (error) {
      warnings.push(`${scheme} numbering unavailable. ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { maps, warnings };
}

/** Store a declaration with its full supplied ASEQ so any sequence change invalidates the map. */
export function setVariableNumbering(molecule: AbmlMolecule, address: DomainAddress,
  input: VariableNumberingInput | VariableNumberingScheme): AbmlMolecule {
  const target = molecule.chains[address.chain]?.domains[address.index];
  if (!target || !isNumberableVariable(target)) throw new Error('Select an unsplit VH, VL or VHH.');
  const scheme = typeof input === 'string' ? input : input.scheme;
  if (!VARIABLE_NUMBERING_SCHEMES.includes(scheme)) throw new Error('Unsupported numbering scheme.');
  const qualifier = `${prefix}${scheme}:`;
  let declaration: string | undefined;
  if (typeof input !== 'string') {
    const records = molecule.sequences.filter(record => record.kind === 'ASEQ' && record.id === target.id);
    const sequence = records[0]?.value.toUpperCase();
    const sites = molecule.chains.flatMap(chain => chain.domains).filter(domain => domain.id === target.id);
    if (records.length !== 1 || sites.length !== 1 || !sequence || !sequenceLetters.test(sequence)) {
      throw new Error('Variable numbering requires a unique supplied ASEQ.');
    }
    const source = encodeURIComponent(validateSource(input.source));
    const rows = formatVariableNumberingRows(parseRows(input.rows, sequence)).replaceAll('\n', ',');
    declaration = `${qualifier}${source}:${sequence}:${rows}`;
  }
  return updateAbmlDomains(molecule, (domain, at) => {
    if (at.chain !== address.chain || at.index !== address.index) return domain;
    const commentGroups = domain.commentGroups.map(group => group.filter(c => c.key !== 'NOTE' || !c.value.trim().startsWith(qualifier)))
      .filter(group => group.length);
    if (declaration) commentGroups.push([newAbmlComment('NOTE', declaration)]);
    return { ...domain, commentGroups };
  });
}
