/** Bundled protein references; no network or patient/molecule data needed at runtime. */
export const HUMAN_SUBCLASSES = ['IgG1', 'IgG1(REM)', 'IgG4'] as const;
export type HumanSubclass = (typeof HUMAN_SUBCLASSES)[number];
export type HumanLightType = 'kappa' | 'lambda';
export type ConstantDomain = 'CH1' | 'H' | 'CH2' | 'CH3';
export type SequenceRegionName = 'FR1' | 'CDR1' | 'FR2' | 'CDR2' | 'FR3' | 'CDR3' | 'FR4';
export interface SequenceRegion { readonly name: SequenceRegionName; readonly start: number; readonly end: number }
export interface SequenceReference {
  readonly sequence: string;
  readonly accession: string;
  readonly version?: string;
  readonly sourceUrl: string;
  readonly source: string;
  readonly regions: readonly SequenceRegion[];
}

/** Saved lambda framework edits used the wrong patent sequence identifier before this correction. */
export function canonicalFrameworkAccession(accession: string | undefined): string | undefined {
  return accession === 'WO2025128706A1_4' ? 'WO2025128706A1_3' : accession;
}

// UniProtKB, 2026-11-04 entry revisions; sequence version refers to the parent entry.
// Coordinates in the source label are 1-based inclusive. These are contiguous *assembly*
// segments: H includes all residues between CH1 and CH2, and CH3 includes the secreted GK
// terminus. The shorter UniProt Ig-like core features do not tile the protein.
function constant(accession: string, version: string, first: number, sequence: string): SequenceReference {
  return { sequence, accession, version, regions: [], sourceUrl: `https://www.uniprot.org/uniprotkb/${accession.split('-')[0]}/entry`,
    source: `Human UniProtKB ${accession} (${version}), residues ${first}–${first + sequence.length - 1}` };
}
const gamma1 = (first: number, s: string) => constant('P01857-1', 'entry 245, SV 2, secreted', first, s);
const gamma4 = (first: number, s: string) => constant('P01861-1', 'entry 196, SV 2, secreted', first, s);
const igg1 = {
  CH1: gamma1(1, 'ASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTQTYICNVNHKPSNTKVDKKV'),
  H: gamma1(99, 'EPKSCDKTHTCPPCPA'),
  CH2: gamma1(115, 'PELLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREEQYNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKALPAPIEKTISKAKG'),
  CH3: gamma1(225, 'QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPGK'),
};

// Y14737 translation, nucleotides 507–1496. The CH1 boundary alanine precedes the annotated C_region.
function remReference(base: SequenceReference, sequence: string = base.sequence): SequenceReference {
  return { ...base, sequence, accession: 'Y14737', version: 'IGHG1*03', sourceUrl: 'https://www.ebi.ac.uk/ena/browser/view/Y14737',
    source: `Human IgG1(REM) (IGHG1*03, ENA Y14737), ${base.source.slice(base.source.lastIndexOf('residues'))}` };
}
export const HEAVY_REFERENCES: Readonly<Record<HumanSubclass, Readonly<Record<ConstantDomain, SequenceReference>>>> = {
  IgG1: igg1,
  'IgG1(REM)': {
    CH1: remReference(igg1.CH1, igg1.CH1.sequence.replace(/KKV$/, 'KRV')),
    H: remReference(igg1.H),
    CH2: remReference(igg1.CH2),
    CH3: remReference(igg1.CH3, igg1.CH3.sequence.replace('SRDELT', 'SREEMT')),
  },
  IgG4: {
    CH1: gamma4(1, 'ASTKGPSVFPLAPCSRSTSESTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTKTYTCNVDHKPSNTKVDKRV'),
    H: gamma4(99, 'ESKYGPPCPSCPA'),
    CH2: gamma4(112, 'PEFLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSQEDPEVQFNWYVDGVEVHNAKTKPREEQFNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKGLPSSIEKTISKAK'),
    CH3: gamma4(221, 'GQPREPQVYTLPPSQEEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSRLTVDKSRWQEGNVFSCSVMHEALHNHYTQKSLSLSLGK'),
  },
};
const igg4HingeEu = [216, 217, 218, 219, 220, 224, 225, 226, 227, 228, 229, 230, 231] as const;

/** EU position for an index into a bundled secreted heavy-chain reference module. */
export function referenceEuPosition(subclass: HumanSubclass, domain: ConstantDomain, index: number): number | undefined {
  if (!Number.isInteger(index) || index < 0 || index >= HEAVY_REFERENCES[subclass][domain].sequence.length) return undefined;
  if (domain === 'H' && subclass === 'IgG4') return igg4HingeEu[index];
  const first = { CH1: 118, H: 216, CH2: 232, CH3: subclass === 'IgG4' ? 341 : 342 };
  return first[domain] + index;
}

interface LightConstantReference extends SequenceReference {
  readonly gene: string;
}

export const LAMBDA_CONSTANT_REFERENCES = [
  { gene: 'IGLC1', ...constant('P0CG04', 'IGLC1 example; entry 108, SV 1', 1, 'GQPKANPTVTLFPPSSEELQANKATLVCLISDFYPGAVTVAWKADGSPVKAGVETTKPSKQSNNKYAASSYLSLTPEQWKSHRSYSCQVTHEGSTVEKTVAPTECS') },
  { gene: 'IGLC2', ...constant('P0DOY2', 'IGLC2; SV 1', 1, 'GQPKAAPSVTLFPPSSEELQANKATLVCLISDFYPGAVTVAWKADSSPVKAGVETTTPSKQSNNKYAASSYLSLTPEQWKSHRSYSCQVTHEGSTVEKTVAPTECS') },
  { gene: 'IGLC3', ...constant('P0DOY3', 'IGLC3; SV 1', 1, 'GQPKAAPSVTLFPPSSEELQANKATLVCLISDFYPGAVTVAWKADSSPVKAGVETTTPSKQSNNKYAASSYLSLTPEQWKSHKSYSCQVTHEGSTVEKTVAPTECS') },
  { gene: 'IGLC7', ...constant('A0M8Q6', 'IGLC7; SV 3', 1, 'GQPKAAPSVTLFPPSSEELQANKATLVCLVSDFNPGAVTVAWKADGSPVKVGVETTKPSKQSNNKYAASSYLSLTPEQWKSHRSYSCRVTHEGSTVEKTVAPAECS') },
] as const;
export const LIGHT_REFERENCES: Readonly<Record<HumanLightType, LightConstantReference>> = {
  kappa: { gene: 'IGKC', ...constant('P01834', 'entry 222, SV 2', 1, 'RTVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLSKADYEKHKVYACEVTHQGLSSPVTKSFNRGEC') },
  lambda: LAMBDA_CONSTANT_REFERENCES[1],
};

export type LightConstantGene = 'IGKC' | typeof LAMBDA_CONSTANT_REFERENCES[number]['gene'];
export function getLightConstantReference(type: HumanLightType, gene?: LightConstantGene): LightConstantReference {
  if (!gene) return LIGHT_REFERENCES[type];
  if ((type === 'kappa') !== (gene === 'IGKC')) throw Error('CL_TYPE_MISMATCH');
  if (gene === 'IGKC') return LIGHT_REFERENCES.kappa;
  const reference = LAMBDA_CONSTANT_REFERENCES.find(item => item.gene === gene);
  if (!reference) throw Error('UNKNOWN_CL');
  return reference;
}


// RCSB deposited polymer sequences, not consensus/germline predictions. Number the
// deposited variable domains with ANARCI and replace occupied IMGT 27–38, 56–65 and
// 105–117 (including insertions) with X, retaining FR4.
function maskedFramework(parts: [string, number, string, number, string, number, string],
  accession: string, sourceUrl: string, label: string): SequenceReference {
  const names: readonly SequenceRegionName[] = ['FR1', 'CDR1', 'FR2', 'CDR2', 'FR3', 'CDR3', 'FR4'];
  let sequence = '';
  const regions = parts.map((part, index) => {
    const start = sequence.length;
    sequence += typeof part === 'number' ? 'X'.repeat(part) : part;
    return { name: names[index]!, start, end: sequence.length };
  });
  return { sequence, regions, accession, sourceUrl, source: `${label}, example framework with IMGT CDRs masked` };
}
function framework(entry: string, entity: number, label: string, parts: Parameters<typeof maskedFramework>[0]): SequenceReference {
  return maskedFramework(parts, `${entry}_${entity}`, `https://www.rcsb.org/structure/${entry}`, `${label}, PDB ${entry} entity ${entity}`);
}
// Retain the old projection for saved projects that explicitly depend on it.
export const LEGACY_LAMBDA_FRAMEWORK = framework('1LIL', 1, 'Human CLE Vλ',
  ['YEVTQPPSLSVSPGQTARITCSGE', 6, 'VCWYQQRPGQSPVVVIY', 3, 'RRPSGIPERFSGSSSGNTATLTISGTQTLDEADYYC', 10, 'FGGGTKLTVL']);

export const FRAMEWORK_REFERENCES = {
  VHH: framework('3K1K', 2, 'Dromedary enhancer VHH', ['QVQLVESGGALVQPGGSLRLSCAAS', 8, 'MRWYRQAPGKEREWVAG', 8, 'SYEDSVKGRFTISRDDARNTVYLQMNSLKPEDTAVYYC', 8, 'WGQGTQVTVSS']),
  VH: framework('3WD5', 3, 'Human adalimumab VH', ['EVQLVESGGGLVQPGRSLRLSCAAS', 8, 'MHWVRQAPGKGLEWVSA', 8, 'DYADSVEGRFTISRDNAKNSLYLDMNSLRAEDTAVYYC', 14, 'WGQGTLVTVSS']),
  kappa: framework('3WD5', 2, 'Human adalimumab Vκ', ['DIQMTQSPSSLSASVGDRVTITCRAS', 6, 'LAWYQQKPGKAPKLLIY', 3, 'TLQSGVPSRFSGSGSGTDFTLTISSLQPEDVATYYC', 9, 'FGQGTKVEIK']),
  lambda: maskedFramework(['SYVLTQPPSVSVAPGQTARITCGGN', 6, 'VHWYQQKPGQAPVLVVY', 3, 'DRPSGIPERFSGSNSGNTATLTISRVEAGDEADYYC', 11, 'FGGGTKLTVL'],
    'WO2025128706A1_3', 'https://patents.google.com/patent/WO2025128706A1/en', 'Human faricimab Ang-2 Vλ (IGLV3-21, SEQ ID NO 3)'),
} as const;

const residueCodes = new Map(Object.entries({
  Ala: 'A', Arg: 'R', Asn: 'N', Asp: 'D', Cys: 'C', Gln: 'Q', Glu: 'E', Gly: 'G', His: 'H', Ile: 'I',
  Leu: 'L', Lys: 'K', Met: 'M', Phe: 'F', Pro: 'P', Ser: 'S', Thr: 'T', Trp: 'W', Tyr: 'Y', Val: 'V',
}));

// Display imported evidence without rewriting the sequence record or its source.
export function displayResidueSites(source: string): string {
  return source.replace(/\b[A-Z][a-z]{2}(?=\d)/g, name => residueCodes.get(name) ?? name);
}
