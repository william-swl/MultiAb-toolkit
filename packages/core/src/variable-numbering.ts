export type VariableNumberingScheme = 'Kabat' | 'IMGT';

/** A read-only projection of a verified backend label onto the current physical chain. */
export interface VariableNumberingResidue {
  readonly domainPosition: number;
  readonly chainPosition: number | null;
  readonly position: number;
  readonly insertion: string;
  readonly observed: string;
}

export interface VariableNumbering {
  readonly scheme: VariableNumberingScheme;
  readonly source: string;
  readonly residues: readonly VariableNumberingResidue[];
  readonly unnumbered: number;
}
