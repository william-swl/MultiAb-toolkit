import { REFERENCE_FAB_NOTE } from './abml-model.js';

export interface AbmlLibraryEntry {
  readonly id: string;
  readonly group: string;
  readonly title: string;
  readonly abml: string;
}

const families = [
  ['nanobody', 'VHH', 'VHH.a'],
  ['scfv', 'scFv', 'VH.a(1:3)-L(2)[LENGTH:15]-VL.a(3:1)'],
  ['fab', 'Fab', 'VH.a(1:3)-CH1(2:4){1}|VL.a(3:1)-CL(4:2){1}'],
  ['fc', 'Fc', 'H(1:4){2}-CH2(2:5)-CH3(3:6)|H(4:1){2}-CH2(5:2)-CH3(6:3)'],
  ['igg', 'IgG', `VH.a(1:6)-CH1(2:7)[NOTE:${REFERENCE_FAB_NOTE}]-H(3:10)-CH2(4:11)-CH3(5:12)|VL.a(6:1)-CL(7:2)|VH.a(8:13)-CH1(9:14)[NOTE:${REFERENCE_FAB_NOTE}]-H(10:3)-CH2(11:4)-CH3(12:5)|VL.a(13:8)-CL(14:9)`],
  ['tcr', 'TCR', 'VA.a(1:3)-CA(2:4){1}|VB.a(3:1)-CB(4:2){1}'],
  ['tandem', 'Tandem', 'VHH.a-L[LENGTH:18]-VHH.b'],
] as const;

const variations = [
  ['base', 'Base', '', ''],
  ['head-fusion', 'N-terminal fusion', 'X[TYPE:FUSION]-L[LENGTH:12]-', ''],
  ['tail-fusion', 'C-terminal fusion', '', '-L[LENGTH:20]-X[TYPE:FUSION]'],
  ['single-appendage', 'C-terminal VHH', '', '-L[LENGTH:15]-VHH.c'],
  ['split-appendage', 'Split VHH extension', '', "-L-VHH'1.c(90)-L-X[TYPE:FUSION]-L-VHH'2.c(90)"],
  ['conjugation', 'Specific conjugation site', '', '-X^[TYPE:OTHER]'],
  ['dual-appendage', 'Two N-terminal VHH domains', 'VHH.c-L-VHH.d-L-', ''],
  ['asymmetric', 'Two-sided extension', 'VHH.c-L-', '-L-C[TYPE:SMCC]'],
] as const;

export const ABML_LIBRARY: readonly AbmlLibraryEntry[] = families.flatMap(([family, group, base]) =>
  variations.map(([variant, name, head, tail]) => {
    const [first = '', ...remaining] = base.split('|');
    return { id: `${family}-${variant}`, group, title: `${group} · ${name}`, abml: [`${head}${first}${tail}`, ...remaining].join('|') };
  }));
