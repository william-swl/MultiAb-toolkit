/** Bundled protein references; no network or patient/molecule data needed at runtime. */
export type HumanSubclass = 'IgG1' | 'IgG4';
export type HumanLightType = 'kappa' | 'lambda';
export type ConstantDomain = 'CH1' | 'H' | 'CH2' | 'CH3';
export type SequenceRegionName = 'FR1' | 'CDR1' | 'FR2' | 'CDR2' | 'FR3' | 'CDR3' | 'FR4';
export interface SequenceRegion { readonly name: SequenceRegionName; readonly start: number; readonly end: number }
export interface SequenceReference {
  readonly sequence: string;
  readonly accession: string;
  readonly sourceUrl: string;
  readonly source: string;
  readonly regions: readonly SequenceRegion[];
}

// UniProtKB, 2026-11-04 entry revisions; sequence version refers to the parent entry.
// Coordinates in the source label are 1-based inclusive. These are contiguous *assembly*
// segments: H includes all residues between CH1 and CH2, and CH3 includes the secreted GK
// terminus. The shorter UniProt Ig-like core features do not tile the protein.
function constant(accession: string, version: string, first: number, sequence: string): SequenceReference {
  return { sequence, accession, regions: [], sourceUrl: `https://www.uniprot.org/uniprotkb/${accession.split('-')[0]}/entry`,
    source: `Human UniProtKB ${accession} (${version}), residues ${first}–${first + sequence.length - 1}` };
}
const gamma1 = (first: number, s: string) => constant('P01857-1', 'entry 245, SV 2, secreted', first, s);
const gamma4 = (first: number, s: string) => constant('P01861-1', 'entry 196, SV 2, secreted', first, s);
export const HEAVY_REFERENCES: Readonly<Record<HumanSubclass, Readonly<Record<ConstantDomain, SequenceReference>>>> = {
  IgG1: {
    CH1: gamma1(1, 'ASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTQTYICNVNHKPSNTKVDKKV'),
    H: gamma1(99, 'EPKSCDKTHTCPPCPA'),
    CH2: gamma1(115, 'PELLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREEQYNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKALPAPIEKTISKAKG'),
    CH3: gamma1(225, 'QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPGK'),
  },
  IgG4: {
    CH1: gamma4(1, 'ASTKGPSVFPLAPCSRSTSESTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTKTYTCNVDHKPSNTKVDKRV'),
    H: gamma4(99, 'ESKYGPPCPSCPA'),
    CH2: gamma4(112, 'PEFLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSQEDPEVQFNWYVDGVEVHNAKTKPREEQFNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKGLPSSIEKTISKAK'),
    CH3: gamma4(221, 'GQPREPQVYTLPPSQEEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSRLTVDKSRWQEGNVFSCSVMHEALHNHYTQKSLSLSLGK'),
  },
};
export const LIGHT_REFERENCES: Readonly<Record<HumanLightType, SequenceReference>> = {
  kappa: constant('P01834', 'entry 222, SV 2', 1, 'RTVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLSKADYEKHKVYACEVTHQGLSSPVTKSFNRGEC'),
  lambda: constant('P0CG04', 'IGLC1 example; entry 108, SV 1', 1, 'GQPKANPTVTLFPPSSEELQANKATLVCLISDFYPGAVTVAWKADGSPVKAGVETTKPSKQSNNKYAASSYLSLTPEQWKSHRSYSCQVTHEGSTVEKTVAPTECS'),
};

// RCSB deposited polymer sequences, not consensus/germline predictions. The deposited
// variable region was aligned to the human H/K/L ANARCI IMGT profile; replace occupied
// IMGT 27–38, 56–65 and 105–117 (including insertions) with X, retaining FR4.
function framework(entry: string, entity: number, label: string, parts: [string, number, string, number, string, number, string]): SequenceReference {
  const names: readonly SequenceRegionName[] = ['FR1', 'CDR1', 'FR2', 'CDR2', 'FR3', 'CDR3', 'FR4'];
  let sequence = '';
  const regions = parts.map((part, index) => {
    const start = sequence.length;
    sequence += typeof part === 'number' ? 'X'.repeat(part) : part;
    return { name: names[index]!, start, end: sequence.length };
  });
  return { sequence, regions, accession: `${entry}_${entity}`, sourceUrl: `https://www.rcsb.org/structure/${entry}`,
    source: `Human ${label}, PDB ${entry} entity ${entity}, example framework with IMGT CDRs masked` };
}
export const FRAMEWORK_REFERENCES = {
  VH: framework('3WD5', 3, 'adalimumab VH', ['EVQLVESGGGLVQPGRSLRLSCAAS', 8, 'MHWVRQAPGKGLEWVSA', 8, 'DYADSVEGRFTISRDNAKNSLYLDMNSLRAEDTAVYYC', 14, 'WGQGTLVTVSS']),
  kappa: framework('3WD5', 2, 'adalimumab Vκ', ['DIQMTQSPSSLSASVGDRVTITCRAS', 6, 'LAWYQQKPGKAPKLLIY', 3, 'TLQSGVPSRFSGSGSGTDFTLTISSLQPEDVATYYC', 9, 'FGQGTKVEIK']),
  lambda: framework('1LIL', 1, 'CLE Vλ', ['YEVTQPPSLSVSPGQTARITCSGE', 6, 'VCWYQQRPGQSPVVVIY', 3, 'RRPSGIPERFSGSSSGNTATLTISGTQTLDEADYYC', 10, 'FGGGTKLTVL']),
} as const;
