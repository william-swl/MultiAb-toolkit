import type { StructureAnnotations } from '@multiab/core';
import { FARICIMAB } from './gallery-faricimab';
import { GLOFITAMAB, IVONESCIMAB } from './gallery-glofitamab-ivonescimab';
import { CVL006, PUMITAMIG } from './gallery-pumitamig-cvl006';

interface GalleryEntry {
  readonly name: string;
  readonly target: string;
  readonly format: string;
  readonly sequenceSummary: string;
  readonly modifications: readonly string[];
  readonly sources: readonly { label: string; url: string }[];
  readonly abml: string;
  readonly annotations?: StructureAnnotations;
}

// The WHO module end positions are 1-based inclusive, which are also the exclusive slice offsets.
function splitAt(sequence: string, ends: readonly number[]): string[] {
  return [...ends, sequence.length].map((end, i) => sequence.slice(ends[i - 1] ?? 0, end));
}

function withSequences(topology: string, sequences: readonly string[]): string {
  return [topology, ...sequences.map((sequence, i) => `ASEQ(${i + 1})=${sequence};`)].join('\n');
}

function igg(
  heavy: string, light: string, heavyEnds: readonly [number, number, number, number], lightEnd: number,
  { hinge = '', ch2 = '', vh = '', vl = '', lightBondsToHinge = false }: {
    hinge?: string; ch2?: string; vh?: string; vl?: string; lightBondsToHinge?: boolean;
  },
): string {
  const arm = (h: number, other: number) => {
    const lightBond = h + 7;
    const ch1 = lightBondsToHinge ? `(${h + 2})` : `(${h + 2}:${lightBond}){1}`;
    const hingeBonds = lightBondsToHinge ? `(${h + 3}:${other + 3},${lightBond}){2,1}` : `(${h + 3}:${other + 3}){2}`;
    const cl = `(${lightBond}:${h + (lightBondsToHinge ? 3 : 2)}){1}`;
    return [
      `VH.a(${h + 1}:${h + 6})${vh}-CH1${ch1}-H${hinge ? '*' : ''}${hingeBonds}${hinge}-CH2(${h + 4}:${other + 4})${ch2}-CH3(${h + 5}:${other + 5})`,
      `VL.a(${h + 6}:${h + 1})[NOTE:@MultiAb:lightType=kappa]${vl}-CL${cl}[NOTE:@MultiAb:lightType=kappa]`,
    ];
  };
  // Fold the short WHO CHS tail into the CH3 module; it stays part of the same mature chain.
  const armSequences = [...splitAt(heavy, heavyEnds), ...splitAt(light, [lightEnd])];
  return withSequences([...arm(0, 7), ...arm(7, 0)].join('|'), [...armSequences, ...armSequences]);
}

const STABILIZED_HINGE = '[MOD:STABILIZATION,NOTE:S228P; EU numbering]';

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
    abml: igg(DUPILUMAB_HC, DUPILUMAB_LC, [125, 223, 235, 345], 112, {
      hinge: STABILIZED_HINGE, ch2: '[NOTE:N-glycosylation at Asn297 (EU)]',
    }),
  },
  {
    name: 'Abdakibart',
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
    abml: igg(ABDAKIBART_HC, ABDAKIBART_LC, [120, 218, 230, 340], 107, {
      vh: '[NOTE:IMGT R120Q relative to IGHJ2*01]', hinge: STABILIZED_HINGE, ch2: '[NOTE:N-glycosylation at Asn297]',
    }),
  },
  {
    name: 'Bimekizumab',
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
    abml: igg(BIMEKIZUMAB_HC, BIMEKIZUMAB_LC, [125, 223, 238, 348], 107, {
      vl: '[NOTE:Kabat VL affinity maturation sites 30 54 56 60 72]', ch2: '[NOTE:N-glycosylation at Asn297 (EU)]', lightBondsToHinge: true,
    }),
  },
  {
    name: 'Sonelokimab',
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
    abml: withSequences(
      'VHH.a(1)[NOTE:IL-17F]-L(2)[LENGTH:9]-VHH.b(3)[NOTE:Human serum albumin][NOTE:IMGT W118S relative to IGHJ4*01]-L(4)[LENGTH:9]-VHH.c(5)[NOTE:IL-17A and IL-17F]',
      splitAt(SONELOKIMAB_CHAIN, [123, 132, 247, 256]),
    ),
  },
  FARICIMAB,
  GLOFITAMAB,
  IVONESCIMAB,
  PUMITAMIG,
  CVL006,
];
