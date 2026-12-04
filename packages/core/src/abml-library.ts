import { FRAMEWORK_REFERENCES } from './sequence-references.js';

export interface AbmlLibraryEntry {
  readonly id: string;
  readonly group: string;
  readonly title: string;
  readonly abml: string;
  readonly description?: string;
}

const families = [
  ['nanobody', 'VHH', 'VHH.a'],
  ['scfv', 'scFv', 'VH.a(1:3)-L(2)[LENGTH:15]-VL.a(3:1)'],
  ['fab', 'Fab', 'VH.a(1:3)-CH1(2:4)[NOTE:@MultiAb:referenceFab]|VL.a(3:1)-CL(4:2)'],
  ['fc', 'Fc', 'H(1:4){2}-CH2(2)-CH3(3:6)|H(4:1){2}-CH2(5)-CH3(6:3)'],
  ['igg', 'IgG', 'VH.a(1:6)-CH1(2:7)-H(3:10)-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2)|VH.a(8:13)-CH1(9:14)-H(10:3)-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9)'],
  ['tandem', 'Tandem', 'VHH.a-L[LENGTH:18]-VHH.b'],
] as const;

const { sequence: { length: vhhLength }, regions: vhhRegions } = FRAMEWORK_REFERENCES.VHH;
const cdr3 = vhhRegions.find(({ name }) => name === 'CDR3')!;
const firstSplitLength = Math.floor((cdr3.start + cdr3.end) / 2);
const variations = [
  ['base', 'Base', '', ''],
  ['head-fusion', 'N-terminal fusion', 'X[TYPE:FUSION]-L[LENGTH:12]-', ''],
  ['tail-fusion', 'C-terminal fusion', '', '-L[LENGTH:20]-X[TYPE:FUSION]'],
  ['single-appendage', 'C-terminal VHH', '', '-L[LENGTH:15]-VHH.c'],
  ['split-appendage', 'Split VHH extension', '', `-L[LENGTH:15]-VHH'1.c(90)[LENGTH:${firstSplitLength},NOTE:@MultiAb:splitVhhTemplate]-L[LENGTH:15]-X[TYPE:FUSION,LENGTH:20]-L[LENGTH:15]-VHH'2.c(90)[LENGTH:${vhhLength - firstSplitLength}]`],
  ['dual-appendage', 'Two N-terminal VHH domains', 'VHH.c-L[LENGTH:15]-VHH.d-L[LENGTH:15]-', ''],
  ['asymmetric', 'Two-sided extension', 'VHH.c-L[LENGTH:15]-', '-L[LENGTH:15]-X[TYPE:FUSION]'],
] as const;

export const ABML_LIBRARY: readonly AbmlLibraryEntry[] = families.flatMap(([family, group, base]) =>
  variations.map(([variant, name, head, tail]) => {
    const asymmetricFc = (family === 'fc' || family === 'igg') && variant !== 'base';
    const [first = '', ...remaining] = base.split('|');
    const abml = [`${head}${asymmetricFc ? first.replace('CH3(', 'CH3>(') : first}${tail}`,
      ...remaining.map(chain => asymmetricFc ? chain.replace('CH3(', 'CH3@(') : chain)].join('|');
    const description = asymmetricFc
      ? 'Complementary CH3 knobs-into-holes symbols illustrate asymmetric Fc pairing; they do not supply sequence mutations.' : undefined;
    return { id: `${family}-${variant}`, group, title: `${group} · ${name}`, abml, ...(description ? { description } : {}) };
  }));
