const igg1 = '[NOTE:@MultiAb:subclass=IgG1]';
const kappa = '[NOTE:@MultiAb:lightType=kappa]';

// NIH GSRS QEA2EG9S3E mature sequences with WHO List 94 domain assignments.
// Fc slices follow the editor's EU reference. They include CHS Gly452 in CH3;
// the linker starts at Gly453.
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
const lala = '[MOD:NOFCGR,NOTE:LALA (EU L234A/L235A)][NOTE:N-glycosylation at Asn303 (EU Asn297)]';
const pdL1Vh = '[ANTI:PD-L1][NOTE:@MultiAb:standaloneVH][NOTE:IMGT W113K and M118Q relative to IGHJ3*01]';
const pumitamigTopology = [
  `VH.a(1:8)[ANTI:VEGF-A]-CH1(2)${igg1}-H(3:12,9){2,1}${igg1}-CH2*(4:13)${igg1}${lala}-CH3(5:14)${igg1}-L(6)[LENGTH:11]-VH.b(7)${pdL1Vh}`,
  `VL.a(8:1)${kappa}-CL(9:3){1}${kappa}`,
  `VH.a(10:17)[ANTI:VEGF-A]-CH1(11)${igg1}-H(12:3,18){2,1}${igg1}-CH2*(13:4)${igg1}${lala}-CH3(14:5)${igg1}-L(15)[LENGTH:11]-VH.b(16)${pdL1Vh}`,
  `VL.a(17:10)${kappa}-CL(18:12){1}${kappa}`,
].join('|');
const pumitamigArm = [...pumitamigHeavy, ...pumitamigLight];

export const PUMITAMIG = {
  name: 'Pumitamig',
  target: 'VEGF-A and PD-L1 (CD274). Also known as BNT327, PM8002 and BMS-986545.',
  format: 'Symmetric 2+2 humanized IgG1κ. Each VEGF-A Fab is paired with a PD-L1 single VH fused to the heavy-chain C terminus.',
  sequenceSummary: 'Complete mature GSRS chains in Gallery order: heavy fusion 578 aa, κ light 214 aa, heavy fusion 578 aa, κ light 214 aa. The two copies of each chain are identical.',
  modifications: [
    'PD-L1 VH appended after Gly452 by the 11-aa GGGGSGGGGSG linker. The canonical IgG1 tail lysine (EU Lys447) is absent before the linker.',
    'Fc LALA substitutions L234A/L235A (EU; heavy-chain residues 240 and 241). N-glycosylation is recorded at Asn303 (EU Asn297) on both heavy chains.',
    'PD-L1 VH differences relative to IGHJ3*01: IMGT W113K and M118Q (heavy-chain W568K and M573Q).',
    'Interchain disulfides: heavy Cys226 to light Cys214 on each arm; heavy–heavy bonds at Cys232 and Cys235.',
  ],
  sources: [
    { label: 'NIH GSRS QEA2EG9S3E (mature protein subunits and disulfides)', url: 'https://gsrs.ncats.nih.gov/ginas/app/ui/substances/8cac1758-892b-4d9d-ad98-4255f2e02a70' },
    { label: 'WHO Recommended INN List 94, pp. 968–969 (domain boundaries and structure)', url: 'https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/rl94.pdf#page=160' },
    { label: 'FDA UNII QEA2EG9S3E (identity and aliases)', url: 'https://precision.fda.gov/uniisearch/srs/unii/QEA2EG9S3E' },
  ],
  abml: [pumitamigTopology, ...[...pumitamigArm, ...pumitamigArm].map((sequence, i) => `ASEQ(${i + 1})=${sequence};`)].join('\n'),
} as const;

export const CVL006 = {
  name: 'CVL006',
  target: 'VEGF and PD-L1; two VEGF-binding Fabs and two PD-L1-binding VHHs.',
  format: 'Symmetric 2+2 humanized IgG1 based on bevacizumab. Each light chain carries an N-terminal anti-PD-L1 VHH joined by a flexible linker.',
  sequenceSummary: 'Published topology only: 0 of 4 physical chains have identity-verified mature sequences or exact lengths. Gallery order is heavy, VHH–linker–light fusion, heavy, VHH–linker–light fusion. Any editor sequence references are templates, not CVL006 residues.',
  modifications: [
    'N→C order of each light fusion: PD-L1 VHH → flexible linker → VEGF VL → CL. The linker sequence and length are unverified.',
    'The published design retains an intact IgG1 Fc and demonstrated ADCC activity. Bevacizumab is the reported scaffold, not an identity-verified sequence for CVL006.',
    'IgG1 chain pairing is depicted; residue-specific disulfides, precise domain boundaries and terminal processing are unverified.',
  ],
  sources: [
    { label: 'Wang et al., Antibody Therapeutics (2025), Fig. 1A and Results (format and intact Fc)', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12202206/' },
  ],
  // No ASEQs: do not substitute parental bevacizumab or infer the VHH/linker sequence.
  abml: [
    `VH.a(1:8)[ANTI:VEGF]-CH1(2:9)${igg1}-H(3:12)${igg1}-CH2(4:13)${igg1}-CH3(5:14)${igg1}`,
    `VHH.b(6)[ANTI:PD-L1]-L(7)[NOTE:Flexible linker; sequence and length unknown]-VL.a(8:1)-CL(9:2)`,
    `VH.a(10:17)[ANTI:VEGF]-CH1(11:18)${igg1}-H(12:3)${igg1}-CH2(13:4)${igg1}-CH3(14:5)${igg1}`,
    `VHH.b(15)[ANTI:PD-L1]-L(16)[NOTE:Flexible linker; sequence and length unknown]-VL.a(17:10)-CL(18:11)`,
  ].join('|'),
} as const;
