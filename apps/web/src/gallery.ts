import { parseAbml, serializeAbml, setSpecificityAntigen } from '@multiab/core';
import type { DomainMetadataMap } from '@multiab/core';
import type { SequenceChain } from './sequence-request';
import { FARICIMAB } from './gallery-faricimab';
import { GLOFITAMAB, IVONESCIMAB } from './gallery-glofitamab-ivonescimab';
import { CVL006, PUMITAMIG } from './gallery-pumitamig-cvl006';

interface GalleryMetadata {
  readonly name: string;
  readonly target: string;
  readonly format: string;
  readonly sequenceSummary: string;
  readonly modifications: readonly string[];
  readonly sources: readonly { label: string; url: string }[];
}

export type GalleryEntry = GalleryMetadata & (
  { readonly chains: readonly SequenceChain[]; readonly antigens: readonly (readonly string[])[]; readonly topology?: never; readonly domainMetadata?: never }
  | { readonly topology: string; readonly antigens?: never; readonly domainMetadata?: DomainMetadataMap; readonly chains?: never }
);

function iggAntigens(antigen: string): string[][] {
  return [[antigen], [antigen], [antigen], [antigen]];
}

function iggChains(heavy: string, light: string): SequenceChain[] {
  return [heavy, light, heavy, light].map((sequence, index) => ({ name: `Chain-${index + 1}`, sequence }));
}

// Mature primary sequences as published in the linked records, not germline templates.
const DUPILUMAB_HC = 'EVQLVESGGGLEQPGGSLRLSCAGSGFTFRDYAMTWVRQAPGKGLEWVSSISGSGGNTYYADSVKGRFTISRDNSKNTLYLQMNSLRAEDTAVYYCAKDR' +
  'LSITIRPRYYGLDVWGQGTTVTVSSASTKGPSVFPLAPCSRSTSESTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSS' +
  'LGTKTYTCNVDHKPSNTKVDKRVESKYGPPCPPCPAPEFLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSQEDPEVQFNWYVDGVEVHNAKTKPREEQ' +
  'FNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKGLPSSIEKTISKAKGQPREPQVYTLPPSQEEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTP' +
  'PVLDSDGSFFLYSRLTVDKSRWQEGNVFSCSVMHEALHNHYTQKSLSLSLG';
const DUPILUMAB_LC = 'DIVMTQSPLSLPVTPGEPASISCRSSQSLLYSIGYNYLDWYLQKSGQSPQLLIYLGSNRASGVPDRFSGSGSGTDFTLKISRVEAEDVGFYYCMQALQTP' +
  'YTFGQGTKLEIKRTVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLSKADYEKHKVYACE' +
  'VTHQGLSSPVTKSFNRGEC';
const ABDAKIBART_HC = 'QVQLVQSGAEVKKPGSSVKVSCKASGYTFDRYWIEWVRQAPGQGLEWMGEILPGSGDINYNEKFKGRVTITADKSTSTAYMELSSLRSEDTAVYYCARMY' +
  'YDYDQGFDLWGQGTLVTVSSASTKGPSVFPLAPCSRSTSESTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTKT' +
  'YTCNVDHKPSNTKVDKRVESKYGPPCPPCPAPEFLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSQEDPEVQFNWYVDGVEVHNAKTKPREEQFNSTY' +
  'RVVSVLTVLHQDWLNGKEYKCKVSNKGLPSSIEKTISKAKGQPREPQVYTLPPSQEEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDS' +
  'DGSFFLYSRLTVDKSRWQEGNVFSCSVMHEALHNHYTQKSLSLSLGK';
const ABDAKIBART_LC = 'DIQMTQSPSSLSASVGDRVTITCKFSQDIDRFLSWFQQKPGKAPKSLIYRVKRLVDGVPSRFSGSGSGTDFTLTISSLQPEDFATYYCVQYDEFPYGFGG' +
  'GTKVEIKRTVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLSKADYEKHKVYACEVTHQG' +
  'LSSPVTKSFNRGEC';
const BIMEKIZUMAB_HC = 'EVQLVESGGGLVQPGGSLRLSCAASGFTFSDYNMAWVRQAPGKGLEWVATITYEGRNTYYRDSVKGRFTISRDNAKNSLYLQMNSLRAEDTAVYYCASPP' +
  'QYYEGSIYRLWFAHWGQGTLVTVSSASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSS' +
  'LGTQTYICNVNHKPSNTKVDKKVEPKSCDKTHTCPPCPAPELLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPR' +
  'EEQYNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKALPAPIEKTISKAKGQPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYK' +
  'TTPPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPGK';
const BIMEKIZUMAB_LC = 'AIQLTQSPSSLSASVGDRVTITCRADESVRTLMHWYQQKPGKAPKLLIYLVSNSEIGVPDRFSGSGSGTDFRLTISSLQPEDFATYYCQQTWSDPWTFGQ' +
  'GTKVEIKRTVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLSKADYEKHKVYACEVTHQG' +
  'LSSPVTKSFNRGEC';
const SONELOKIMAB_CHAIN = 'DVQLVESGGGLVQPGGSLRLSCAASGRTFSSYVVGWFRQAPGKEREFIGAISGSGESIYYAVSEKGRFTISRDNSKNTLYLQMNSLRPEDTAVYYCTADQ' +
  'EFGYLRFGRSEYWGQGTLVTVSSGGGGSGGGSEVQLVESGGGLVQPGNSLRLSCAASGFTFSSFGMSWVRQAPGKGLEWVSSISGSGSDTLYADSVKGRF' +
  'TISRDNAKTTLYLQMNSLRPEDTAVYYCTIGGSLSRSSQGTLVTVSSGGGGSGGGSEVQLVESGGGLVQPGGSLRLSCAASGRTYDAMGWLRQAPGKERE' +
  'FVAAISGSGDDTYYADSVKGRFTISRDNSKNTLYLQMNSLRPEDTAVYYCATRRGLYYVWDANDYENWGQGTLVTVSS';

export const GALLERY: readonly GalleryEntry[] = [
  {
    name: 'Dupilumab',
    antigens: iggAntigens('IL-4Rα'),
    target: 'IL-4 receptor α (IL-4Rα); blocks signaling by IL-4 and IL-13 through the shared receptor.',
    format: 'Human IgG4κ. Two identical heavy chains and two identical κ light chains.',
    sequenceSummary: 'Complete published mature chains: 2 × 451 aa heavy and 2 × 219 aa light. The heavy chain is the C-terminal lysine-clipped reference.',
    modifications: [
      'IgG4 hinge stabilization: S228P (EU); S233P in the mature heavy-chain reference.',
      'Fc N-glycosylation: Asn297 (EU); Asn302 in the mature heavy chain.',
      'C-terminal heavy-chain lysine clipping: Lys452 in the unclipped reference.',
    ],
    sources: [
      { label: 'Dupixent US label, §§11 and 12.1', url: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=595f437d-2729-40bb-9c62-c8ece1f82780' },
      { label: 'WHO Recommended INN List 70, pp. 284–285 (sequence and domains)', url: 'https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/rl70.pdf#page=10' },
      { label: 'NIH GSRS 420K487FSG (protein subunits)', url: 'https://gsrs.ncats.nih.gov/ginas/app/ui/substances/4b7918f4-d7dd-4e8c-b9a9-ee7dbfef91a6' },
      { label: 'FDA BLA 761055 chemistry review', url: 'https://www.accessdata.fda.gov/drugsatfda_docs/nda/2017/761055Orig1s000ChemR.pdf' },
    ],
    chains: iggChains(DUPILUMAB_HC, DUPILUMAB_LC),
  },
  {
    name: 'Abdakibart',
    antigens: iggAntigens('IL-1β'),
    target: 'IL-1β. Also known as AVTX-009 or LY2189102.',
    format: 'Humanized IgG4κ. Two identical heavy chains and two identical κ light chains.',
    sequenceSummary: 'Complete NIH GSRS mature-chain reference: 2 × 447 aa heavy and 2 × 214 aa light. The heavy-chain reference retains Gln1 and Lys447; partial terminal processing is reported separately.',
    modifications: [
      'IgG4 hinge stabilization: S228P (EU and mature heavy-chain reference).',
      'VH reference difference: R112Q (IMGT R120Q) relative to IGHJ2*01; not a confirmed separate engineering step.',
      'Fc N-glycosylation: Asn297. Partial N-terminal Gln1 cyclization to pyroglutamate and C-terminal Lys447 clipping.',
    ],
    sources: [
      { label: 'WHO Recommended INN List 95, p. 16 (domain ranges and disulfides)', url: 'https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/rl95.pdf#page=2' },
      { label: 'NIH GSRS FJZ68XPT4U (protein subunits, glycosylation and terminal processing)', url: 'https://gsrs.ncats.nih.gov/ginas/app/ui/substances/1042067d-ba74-4068-9d3b-9b8a57de7ede' },
    ],
    chains: iggChains(ABDAKIBART_HC, ABDAKIBART_LC),
  },
  {
    name: 'Bimekizumab',
    antigens: iggAntigens('IL-17A/F'),
    target: 'IL-17A and IL-17F. Each Fab recognizes both cytokines; the antibody also neutralizes the IL-17A/F heterodimer.',
    format: 'Humanized IgG1κ. Two identical heavy chains and two identical κ light chains; the Fab arms are equivalent.',
    sequenceSummary: 'Complete published mature chains: 2 × 455 aa heavy and 2 × 214 aa light. The reference retains the heavy-chain C-terminal Lys455.',
    modifications: [
      'Five VL affinity-maturation sites. The reported resulting residues are Arg30, Ser54, Ile56, Asp60 and Arg72 (Kabat).',
      'Fc N-glycosylation: Asn297 (EU); Asn305 in the mature heavy chain.',
      'C-terminal heavy-chain lysine clipping: Lys455 in the GSRS reference.',
    ],
    sources: [
      { label: 'Bimzelx US label, §§11 and 12.1', url: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=26b88358-871f-4c80-9d80-b2fb16477f81' },
      { label: 'WHO Recommended INN List 72, pp. 385–386 (sequence and domains)', url: 'https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/rl72.pdf#page=7' },
      { label: 'Adams et al., 2020, cross-reactivity and affinity maturation', url: 'https://doi.org/10.3389/fimmu.2020.01894' },
      { label: 'AU2012206431A1, p. 8 and example 1 (Kabat sites)', url: 'https://patents.google.com/patent/AU2012206431A1/en' },
      { label: 'NIH GSRS 09495UIM6V (protein subunits)', url: 'https://gsrs.ncats.nih.gov/ginas/app/ui/substances/36c330b7-cf8b-4832-84ac-e21a63dfe18b' },
      { label: 'Bimzelx Canadian product monograph, p. 16', url: 'https://pdf.hres.ca/dpd_pm/00064702.PDF#page=16' },
    ],
    chains: iggChains(BIMEKIZUMAB_HC, BIMEKIZUMAB_LC),
  },
  {
    name: 'Sonelokimab',
    antigens: [['IL-17F', 'Albumin', 'IL-17A/F']],
    target: 'IL-17A and IL-17F. It also binds human serum albumin to extend half-life.',
    format: 'Single 378-aa chain, no Fc or light chain. N→C: IL-17F VHH → 9-aa linker → albumin VHH → 9-aa linker → IL-17A/IL-17F VHH.',
    sequenceSummary: 'Complete published 378-aa mature chain, including both 9-aa linkers.',
    modifications: [
      'Albumin VHH reference difference: W237S in the full chain (IMGT W118S) relative to IGHJ4*01.',
      'Reported as non-glycosylated; one internal disulfide per VHH.',
    ],
    sources: [
      { label: 'WHO Recommended INN List 83, pp. 94–95 (sequence and domains)', url: 'https://www.who.int/docs/default-source/international-nonproprietary-names-%28inn%29/rl83.pdf#page=94' },
      { label: 'NIH GSRS LEN0OCZ4SH (protein subunit)', url: 'https://gsrs.ncats.nih.gov/ginas/app/ui/substances/7d9c6fb7-bef8-436b-a041-d63fdd279f1a' },
      { label: 'FDA UNII LEN0OCZ4SH', url: 'https://precision.fda.gov/uniisearch/srs/unii/LEN0OCZ4SH' },
    ],
    chains: [{ name: 'Chain-1', sequence: SONELOKIMAB_CHAIN }],
  },
  FARICIMAB,
  GLOFITAMAB,
  IVONESCIMAB,
  PUMITAMIG,
  CVL006,
];

/** The reference chain order and variable-domain order identify targets independently of the service's letter assignment. */
export function annotateGalleryAntigens(abml: string, entry: GalleryEntry): string {
  const { antigens } = entry;
  if (!antigens) return abml;
  const parsed = parseAbml(abml);
  if (parsed.diagnostics.some(({ severity }) => severity === 'error')) return abml;
  const domains = parsed.molecule.chains.map(chain => chain.domains.filter(({ type }) => type === 'VH' || type === 'VL' || type === 'VHH'));
  if (domains.length !== antigens.length || domains.some((chain, index) => chain.length !== antigens[index]?.length)) return abml;

  const assignments = new Map<string, Set<string>>();
  domains.forEach((chain, chainIndex) => chain.forEach(({ specificity }, domainIndex) => {
    if (!specificity) return;
    const antigen = antigens[chainIndex]![domainIndex]!;
    const candidates = assignments.get(specificity) ?? new Set<string>();
    candidates.add(antigen);
    assignments.set(specificity, candidates);
  }));

  let molecule = parsed.molecule;
  for (const [specificity, candidates] of assignments) {
    if (candidates.size === 1) molecule = setSpecificityAntigen(molecule, specificity, [...candidates][0]!);
  }
  return molecule === parsed.molecule ? abml : serializeAbml(molecule);
}
