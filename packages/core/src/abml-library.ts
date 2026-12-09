import { FRAMEWORK_REFERENCES } from './sequence-references.js';
import { REFERENCE_FAB_NOTE } from './abml-model.js';
import { subclassKey } from './sequence-metadata.js';

export interface AbmlLibraryEntry {
  readonly id: string;
  readonly group: string;
  readonly title: string;
  readonly abml: string;
  readonly description?: string;
}

const fab = `[NOTE:${REFERENCE_FAB_NOTE}]`;
const igg = `VH.a(1:6)-CH1(2:7)${fab}-H(3:10)-CH2(4)-CH3(5:12)|VL.a(6:1)-CL(7:2)|VH.a(8:13)-CH1(9:14)${fab}-H(10:3)-CH2(11)-CH3(12:5)|VL.a(13:8)-CL(14:9)`;
const families = [
  ['nanobody', 'VHH', 'VHH.a'],
  ['scfv', 'scFv', 'VH.a(1:3)-L(2)[LENGTH:15]-VL.a(3:1)'],
  ['fab', 'Fab', `VH.a(1:3)-CH1(2:4)${fab}|VL.a(3:1)-CL(4:2)`],
  ['fc', 'Fc', `H(1:4)${fab}-CH2(2)-CH3(3:6)|H(4:1)${fab}-CH2(5)-CH3(6:3)`],
  ['igg', 'IgG', igg],
  ['tandem', 'Tandem', 'VHH.a-L[LENGTH:18]-VHH.b'],
] as const;

const { sequence: { length: vhhLength }, regions: vhhRegions } = FRAMEWORK_REFERENCES.VHH;
const framework = vhhRegions.find(({ name }) => name === 'FR1')!;
const firstSplitLength = Math.floor((framework.start + framework.end) / 2);
const linker = 'L[LENGTH:15]';
const variations = [
  ['base', 'Base', '', ''],
  ['head-fusion', 'N-terminal fusion', 'X[TYPE:FUSION]-L[LENGTH:12]-', ''],
  ['tail-fusion', 'C-terminal fusion', '', '-L[LENGTH:20]-X[TYPE:FUSION]'],
  ['single-appendage', 'C-terminal VHH', '', `-${linker}-VHH.$1`],
  ['split-appendage', 'Split VHH extension', '', `-${linker}-VHH'1.$1(90)[LENGTH:${firstSplitLength},NOTE:@MultiAb:splitVhhTemplate]-${linker}-X[TYPE:FUSION,LENGTH:20]-${linker}-VHH'2.$1(90)[LENGTH:${vhhLength - firstSplitLength}]`],
  ['dual-appendage', 'Two N-terminal VHH domains', `VHH.$1-${linker}-VHH.$2-${linker}-`, ''],
  ['asymmetric', 'Two-sided extension', `VHH.$1-${linker}-`, `-${linker}-X[TYPE:FUSION]`],
] as const;

const formats = [
  ['iga', 'IgA', 'H₂L₂ subunit', 'VH.a(1:6)-CH1(2:7)-H(3)-CH2(4)-CH3(5:12)-CHS|VL.a(6:1)-CL(7:2)|VH.a(8:13)-CH1(9:14)-H(10)-CH2(11)-CH3(12:5)-CHS|VL.a(13:8)-CL(14:9)'],
  ['igm', 'IgM', 'H₂L₂ subunit', 'VH.a(1:6)-CH1(2:7)-CH2(3:10){1}-CH3(4)-CH4(5:12)-CHS|VL.a(6:1)-CL(7:2)|VH.a(8:13)-CH1(9:14)-CH2(10:3){1}-CH3(11)-CH4(12:5)-CHS|VL.a(13:8)-CL(14:9)'],
  ['ige', 'IgE', 'H₂L₂', 'VH.a(1:6)-CH1(2:7)-CH2(3:10){2}-CH3(4)-CH4(5:12)|VL.a(6:1)-CL(7:2)|VH.a(8:13)-CH1(9:14)-CH2(10:3){2}-CH3(11)-CH4(12:5)|VL.a(13:8)-CL(14:9)'],
  ['fab2', "F(ab')₂", 'Two Fab arms with hinge', `VH.a(1:4)-CH1(2:5)${fab}-H(3:8)|VL.a(4:1)-CL(5:2)|VH.a(6:9)-CH1(7:10)${fab}-H(8:3)|VL.a(9:6)-CL(10:7)`],
  ['bite', 'BiTE', 'Tandem scFv', `VH.a(1:3)-${linker}-VL.a(3:1)-L[LENGTH:5]-VH.b(5:7)-${linker}-VL.b(7:5)`],
  ['dart', 'DART', 'Disulfide-linked Fv crossover', 'VL.a(1:6)-L[LENGTH:5]-VH.b(3:4)-X(9:10){1}[LENGTH:5]|VL.b(4:3)-L[LENGTH:5]-VH.a(6:1)-X(10:9){1}[LENGTH:5]'],
  ['dvd-ig', 'DVD-Ig', 'Dual-variable-domain IgG', 'VH.a(1:7)-L[LENGTH:6]-VH.b(2:8)-CH1(3:9)-H(4:13)-CH2(5)-CH3(6:15)|VL.a(7:1)-L[LENGTH:6]-VL.b(8:2)-CL(9:3)|VH.a(10:16)-L[LENGTH:6]-VH.b(11:17)-CH1(12:18)-H(13:4)-CH2(14)-CH3(15:6)|VL.a(16:10)-L[LENGTH:6]-VL.b(17:11)-CL(18:12)'],
  ['crossmab', 'CrossMab', 'CH1–CL crossover', 'VH.a(1:6)-CH1(2:7)-H(3:10)-CH2(4)-CH3>(5:12)|VL.a(6:1)-CL(7:2)|VH.b(8:13)-CL(9:14)-H(10:3)-CH2(11)-CH3@(12:5)|VL.b(13:8)-CH1(14:9)'],
  ['igg-scfv', 'IgG–scFv', 'One C-terminal scFv', igg.replace('CH3(5:12)', `CH3>(5:12)-${linker}-VH.b(15:16)-${linker}-VL.b(16:15)`).replace('CH3(12:5)', 'CH3@(12:5)')],
  ['vhh-fc', 'VHH–Fc', 'VHH on two Fc chains', `VHH.a(1)-H(2:6)${fab}-CH2(3)-CH3(4:8)|VHH.a(5)-H(6:2)${fab}-CH2(7)-CH3(8:4)`],
  ['common-light-igg', 'Common-light IgG', 'Two VH specificities and two copies of one light chain', igg
    .replace('VH.a(8:13)', 'VH.b(8:13)').replaceAll('VL.a(', 'VL.ab(').replace('CH3(5:12)', 'CH3>(5:12)').replace('CH3(12:5)', 'CH3@(12:5)')],
] as const;

export const ABML_LIBRARY: readonly AbmlLibraryEntry[] = [...families.flatMap(([family, group, base]) =>
  variations.map(([variant, name, head, tail]) => {
    const asymmetricFc = (family === 'fc' || family === 'igg') && variant !== 'base';
    const [first = '', ...remaining] = base.split('|');
    const abml = [`${head}${asymmetricFc ? first.replace('CH3(', 'CH3>(') : first}${tail}`,
      ...remaining.map(chain => asymmetricFc ? chain.replace('CH3(', 'CH3@(') : chain)].join('|');
    const alphabet = 'abcdefghijklmnopqrstuvwxyz';
    const next = [...base.matchAll(/\.([a-z])/g)].reduce((max, [, letter]) => Math.max(max, alphabet.indexOf(letter!) + 1), 0);
    const description = asymmetricFc
      ? 'Complementary CH3 knobs-into-holes symbols illustrate asymmetric Fc pairing; they do not supply sequence mutations.' : undefined;
    return { id: `${family}-${variant}`, group, title: `${group} · ${name}`,
      abml: abml.replaceAll('$1', alphabet[next]!).replaceAll('$2', alphabet[next + 1]!), ...(description ? { description } : {}) };
  })), ...formats.map(([id, group, name, abml]) => ({
    id, group, title: `${group} · ${name}`,
    abml: group === 'IgA' || group === 'IgM' || group === 'IgE'
      ? abml.replace(/\b(?:CH[1-4S]|H)(?:\([^)]*\))?(?:\{[^}]*\})?/g, domain => `${domain}[NOTE:${subclassKey}${group}]`)
      : abml,
  }))];
