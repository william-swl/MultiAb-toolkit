// NIH GSRS QEA2EG9S3E mature sequences with WHO List 94 domain assignments.
// Fc slices follow the editor's EU reference. They include CHS G452 in CH3;
// the linker starts at G453.
const pumitamigHeavy = [
  'EVQLVESGGGLVQPGGSLRLSCAASGYTFTNYGMNWVRQAPGKGLEWVGWINTYTGEPTYAADFKRRFTFSLDTSKSTAYLQMNSLRAEDTAVYYCAKYPHYYGSSHWYFDVWGQGTLVTVSS',
  'ASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTQTYICNVNHKPSNTKVDKKV',
  'EPKSCDKTHTCPPCPA',
  'PEAAGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREEQYNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKALPAPIEKTISKAKG',
  'QPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPG',
  'GGGGSGGGGSG',
  'EVQLQESGGGLVQPGGSLRLSCAASGFTFSSYWMYWLRQAPGKGLEWVSSINSDSSSTYYRDSVKGRFTISRDNAKNTLYLQMNSLKSEDTAVYYCAKDPGGYAKGQGTQVTVSS',
];
const pumitamigLight = [
  'DIQMTQSPSSLSASVGDRVTITCSASQDISNYLNWYQQKPGKAPKVLIYFTSSLHSGVPSRFSGSGSGTDFTLTISSLQPEDFATYYCQQYSTVPWTFGQGTKVEIK',
  'RTVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLSKADYEKHKVYACEVTHQGLSSPVTKSFNRGEC',
];
export const PUMITAMIG = {
  name: 'Pumitamig',
  antigens: [['VEGF-A', 'PD-L1'], ['VEGF-A'], ['VEGF-A', 'PD-L1'], ['VEGF-A']],
  target: 'VEGF-A and PD-L1 (CD274). Also known as BNT327, PM8002 and BMS-986545.',
  format: 'Symmetric 2+2 humanized IgG1κ. Each VEGF-A Fab is paired with a PD-L1 single VH fused to the heavy-chain C terminus.',
  sequenceSummary: 'Complete mature GSRS chains in Gallery order: heavy fusion 578 aa, κ light 214 aa, heavy fusion 578 aa, κ light 214 aa. The two copies of each chain are identical.',
  modifications: [
    'PD-L1 VH appended after G452 by the 11-aa GGGGSGGGGSG linker. The canonical IgG1 tail lysine (EU K447) is absent before the linker.',
    'Fc LALA substitutions L234A/L235A (EU; heavy-chain residues 240 and 241). N-glycosylation is recorded at N303 (EU N297) on both heavy chains.',
    'PD-L1 VH differences relative to IGHJ3*01: IMGT W118K and M123Q (WHO List 94 printed W113K/M118Q. Heavy-chain W568K and M573Q).',
    'Interchain disulfides: heavy C226 to light C214 on each arm; heavy–heavy bonds at C232 and C235.',
  ],
  sources: [
    { label: 'NIH GSRS QEA2EG9S3E (mature protein subunits and disulfides)', url: 'https://gsrs.ncats.nih.gov/ginas/app/ui/substances/8cac1758-892b-4d9d-ad98-4255f2e02a70' },
    { label: 'WHO Recommended INN List 94, pp. 968–969 (domain boundaries and structure)', url: 'https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/rl94.pdf#page=160' },
    { label: 'FDA UNII QEA2EG9S3E (identity and aliases)', url: 'https://precision.fda.gov/uniisearch/srs/unii/QEA2EG9S3E' },
  ],
  chains: [pumitamigHeavy, pumitamigLight, pumitamigHeavy, pumitamigLight]
    .map((parts, index) => ({ name: `Chain-${index + 1}`, sequence: parts.join('') })),
} as const;

// US20230242645A1 formal listing, SEQ IDs 13 and 14. Table 4 misprints VV as W. Research sample in Wang et al., Fig. S3A.
const heavy = 'EVQLVESGGGLVQPGGSLRLSCAASGYTFTNYGMNWVRQAPGKGLEWVGWINTYTGEPTYAADFKRRFTFSLDTSKSTAYLQMNSLRAEDTAVYYCAKYPHYYGSSHWYFDVWGQGTLVTVSSASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTQTYICNVNHKPSNTKVDKRVEPKSCDKTHTCPPCPAPELLGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREEQYNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKALPAPIEKTISKAKGQPREPQVYTLPPSREEMTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPG';
const fusion = 'EVQLVESGGGLVQPGGSLRLSCAASGHFSNLAVNWFRQAPGKERELVAGILWSGGSTFYADSVKGRFTISRGNAENMLYLQMNSLRAEDTAVYYCNTGTNWGQGTLVTVSSGGGGSGGGGSDIQMTQSPSSLSASVGDRVTITCSASQDISNYLNWYQQKPGKAPKVLIYFTSSLHSGVPSRFSGSGSGTDFTLTISSLQPEDFATYYCQQYSTVPWTFGQGTKVEIKRTVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLSKADYEKHKVYACEVTHQGLSSPVTKSFNRGEC';

export const CVL006 = {
  name: 'CVL006',
  target: "VEGF and PD-L1; two VEGF-binding Fabs and two PD-L1-binding VHHs.",
  format: "Symmetric 2+2 humanized IgG1 based on bevacizumab. Each light chain carries an N-terminal anti-PD-L1 VHH joined by a flexible linker.",
  sequenceSummary: "Patent construct W3256-U15T2.G6-1.uIgG1 has two 452 aa heavy chains and two 335 aa fusion light chains. The paper identifies the research sample. Clinical lot sequences have not been independently verified.",
  modifications: [
  "Each fusion light chain contains a PD-L1 VHH, a 10 aa linker, VEGF VL and CL.",
  "The heavy chain maps to IgG1(REM). Disulfides are inferred from sequence."
],
  sources: [
  {
    "label": "Wang et al. · Supplementary Fig. S3A",
    "url": "https://pmc-oa-opendata.s3.amazonaws.com/PMC12202206.1/supplementary_figures_tbaf012.docx"
  },
  {
    "label": "US20230242645A1 · Table 4 · SEQ ID 13, 14",
    "url": "https://patents.google.com/patent/US20230242645A1/en"
  },
  {
    "label": "Wang et al., Antibody Therapeutics (2025), Fig. 1A and Results (format and intact Fc)",
    "url": "https://pmc.ncbi.nlm.nih.gov/articles/PMC12202206/"
  }
],
  antigens: [['VEGF'], ['PD-L1', 'VEGF'], ['VEGF'], ['PD-L1', 'VEGF']],
  chains: [heavy, fusion, heavy, fusion].map((sequence, i) => ({ name: 'Chain-' + (i + 1), sequence })),
} as const;
