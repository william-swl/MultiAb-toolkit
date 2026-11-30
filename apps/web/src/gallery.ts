interface GalleryEntry {
  readonly name: string;
  readonly target: string;
  readonly format: string;
  readonly modifications: readonly string[];
  readonly sources: readonly { label: string; url: string }[];
  readonly abml: string;
}

function igg({ hinge = '', ch2 = '', vh = '', vl = '' }: { hinge?: string; ch2?: string; vh?: string; vl?: string }): string {
  return [
    `VH.a(1:6)${vh}-CH1(2:7){1}-H${hinge ? '*' : ''}(3:10){2}${hinge}-CH2(4:11)${ch2}-CH3(5:12)`,
    `VL.a(6:1)${vl}-CL(7:2){1}`,
    `VH.a(8:13)${vh}-CH1(9:14){1}-H${hinge ? '*' : ''}(10:3){2}${hinge}-CH2(11:4)${ch2}-CH3(12:5)`,
    `VL.a(13:8)${vl}-CL(14:9){1}`,
  ].join('|');
}

const STABILIZED_HINGE = '[MOD:STABILIZATION,NOTE:S228P; EU numbering]';

export const GALLERY = [
  {
    name: 'Dupilumab',
    target: 'IL-4 receptor α (IL-4Rα); blocks signaling by IL-4 and IL-13 through the shared receptor.',
    format: 'Human IgG4κ. Two identical heavy chains and two identical κ light chains.',
    modifications: [
      'IgG4 hinge stabilization: S228P (EU); S233P in the mature heavy-chain reference.',
      'Fc N-glycosylation: Asn297 (EU); Asn302 in the mature heavy chain.',
      'C-terminal heavy-chain lysine clipping: Lys452 in the unclipped reference.',
    ],
    sources: [
      { label: 'Dupixent US label, §§11 and 12.1', url: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=595f437d-2729-40bb-9c62-c8ece1f82780' },
      { label: 'WHO Recommended INN List 70, pp. 284–285', url: 'https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/rl70.pdf#page=10' },
      { label: 'FDA BLA 761055 chemistry review', url: 'https://www.accessdata.fda.gov/drugsatfda_docs/nda/2017/761055Orig1s000ChemR.pdf' },
    ],
    abml: igg({ hinge: STABILIZED_HINGE, ch2: '[NOTE:N-glycosylation at Asn297 (EU)]' }),
  },
  {
    name: 'Abdakibart',
    target: 'IL-1β. Also known as AVTX-009 or LY2189102.',
    format: 'Humanized IgG4κ. Two identical heavy chains and two identical κ light chains.',
    modifications: [
      'IgG4 hinge stabilization: S228P (EU and mature heavy-chain reference).',
      'VH reference difference: R112Q (IMGT R120Q) relative to IGHJ2*01; not a confirmed separate engineering step.',
      'Fc N-glycosylation: Asn297. Partial N-terminal Gln1 cyclization to pyroglutamate and C-terminal Lys447 clipping.',
    ],
    sources: [
      { label: 'WHO Recommended INN List 95, p. 16', url: 'https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/rl95.pdf#page=2' },
      { label: 'NIH GSRS glycosylation, FJZ68XPT4U', url: 'https://gsrs.ncats.nih.gov/api/v1/substances%281042067d-ba74-4068-9d3b-9b8a57de7ede%29/protein/glycosylation' },
      { label: 'NIH GSRS terminal processing, FJZ68XPT4U', url: 'https://gsrs.ncats.nih.gov/api/v1/substances%281042067d-ba74-4068-9d3b-9b8a57de7ede%29/modifications' },
    ],
    abml: igg({ vh: '[NOTE:IMGT R120Q relative to IGHJ2*01]', hinge: STABILIZED_HINGE, ch2: '[NOTE:N-glycosylation at Asn297]' }),
  },
  {
    name: 'Bimekizumab',
    target: 'IL-17A and IL-17F. Each Fab recognizes both cytokines; the antibody also neutralizes the IL-17A/F heterodimer.',
    format: 'Humanized IgG1κ. Two identical heavy chains and two identical κ light chains; the Fab arms are equivalent.',
    modifications: [
      'Five VL affinity-maturation sites. The reported resulting residues are Arg30, Ser54, Ile56, Asp60 and Arg72 (Kabat).',
      'Fc N-glycosylation: Asn297 (EU); Asn305 in the mature heavy chain.',
      'C-terminal heavy-chain lysine clipping: Lys455 in the GSRS reference.',
    ],
    sources: [
      { label: 'Bimzelx US label, §§11 and 12.1', url: 'https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=26b88358-871f-4c80-9d80-b2fb16477f81' },
      { label: 'WHO Recommended INN List 72, pp. 385–386', url: 'https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/rl72.pdf#page=7' },
      { label: 'Adams et al., 2020, cross-reactivity and affinity maturation', url: 'https://doi.org/10.3389/fimmu.2020.01894' },
      { label: 'AU2012206431A1, p. 8 and example 1 (Kabat sites)', url: 'https://patents.google.com/patent/AU2012206431A1/en' },
      { label: 'NIH GSRS heavy-chain reference', url: 'https://gsrs.ncats.nih.gov/ginas/app/ui/substances/36c330b7-cf8b-4832-84ac-e21a63dfe18b' },
      { label: 'Bimzelx Canadian product monograph, p. 16', url: 'https://pdf.hres.ca/dpd_pm/00064702.PDF#page=16' },
    ],
    abml: igg({ vl: '[NOTE:Kabat VL affinity maturation sites 30 54 56 60 72]', ch2: '[NOTE:N-glycosylation at Asn297 (EU)]' }),
  },
  {
    name: 'Sonelokimab',
    target: 'IL-17A and IL-17F. It also binds human serum albumin to extend half-life.',
    format: 'Single 378-aa chain, no Fc or light chain. N→C: IL-17F VHH → 9-aa linker → albumin VHH → 9-aa linker → IL-17A/IL-17F VHH.',
    modifications: [
      'Albumin VHH reference difference: W237S in the full chain (IMGT W118S) relative to IGHJ4*01.',
      'Reported as non-glycosylated; one internal disulfide per VHH.',
    ],
    sources: [
      { label: 'WHO Recommended INN List 83, pp. 94–95', url: 'https://www.who.int/docs/default-source/international-nonproprietary-names-%28inn%29/rl83.pdf#page=94' },
      { label: 'FDA UNII LEN0OCZ4SH', url: 'https://precision.fda.gov/uniisearch/srs/unii/LEN0OCZ4SH' },
    ],
    abml: 'VHH.a(1)[NOTE:IL-17F]-L(2)[LENGTH:9]-VHH.b(3)[NOTE:Human serum albumin][NOTE:IMGT W118S relative to IGHJ4*01]-L(4)[LENGTH:9]-VHH.c(5)[NOTE:IL-17A and IL-17F]',
  },
] as const satisfies readonly GalleryEntry[];
