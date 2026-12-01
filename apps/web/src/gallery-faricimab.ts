import type { StructureAnnotations } from '@multiab/core';

// WO2025128706A1, SEQ ID NO 1–4, as recorded in the repository’s patent truth set.
const VEGF_HC = 'EVQLVESGGGLVQPGGSLRLSCAASGYDFTHYGMNWVRQAPGKGLEWVGWINTYTGEPTYAADFKRRFTFSLDTSKSTAYLQMNSLRAEDTAVYYCAKYP' +
  'YYYGTSHWYFDVWGQGTLVTVSSASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLG' +
  'TQTYICNVNHKPSNTKVDKKVEPKSCDKTHTCPPCPAPEAAGGPSVFLFPPKPKDTLMASRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREE' +
  'QYNSTYRVVSVLTVLAQDWLNGKEYKCKVSNKALGAPIEKTISKAKGQPREPQVYTLPPCRDELTKNQVSLWCLVKGFYPSDIAVEWESNGQPENNYKTT' +
  'PPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNAYTQKSLSLSPGK';
const VEGF_LC = 'DIQLTQSPSSLSASVGDRVTITCSASQDISNYLNWYQQKPGKAPKVLIYFTSSLHSGVPSRFSGSGSGTDFTLTISSLQPEDFATYYCQQYSTVPWTFGQ' +
  'GTKVEIKRTVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLSKADYEKHKVYACEVTHQG' +
  'LSSPVTKSFNRGEC';
const ANG2_HC = 'QVQLVQSGAEVKKPGASVKVSCKASGYTFTGYYMHWVRQAPGQGLEWMGWINPNSGGTNYAQKFQGRVTMTRDTSISTAYMELSRLRSDDTAVYYCARSP' +
  'NPYYYDSSGYYYPGAFDIWGQGTMVTVSSASVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSST' +
  'LTLSKADYEKHKVYACEVTHQGLSSPVTKSFNRGECDKTHTCPPCPAPEAAGGPSVFLFPPKPKDTLMASRTPEVTCVVVDVSHEDPEVKFNWYVDGVEV' +
  'HNAKTKPREEQYNSTYRVVSVLTVLAQDWLNGKEYKCKVSNKALGAPIEKTISKAKGQPREPQVCTLPPSRDELTKNQVSLSCAVKGFYPSDIAVEWESN' +
  'GQPENNYKTTPPVLDSDGSFFLVSKLTVDKSRWQQGNVFSCSVMHEALHNAYTQKSLSLSPGK';
const ANG2_LC = 'SYVLTQPPSVSVAPGQTARITCGGNNIGSKSVHWYQQKPGQAPVLVVYDDSDRPSGIPERFSGSNSGNTATLTISRVEAGDEADYYCQVWDSSSDHWVFG' +
  'GGTKLTVLSSASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTQTYICNVNHKPS' +
  'NTKVDKKVEPKSC';

const vegfCh1 = VEGF_HC.slice(123, 226);
const vegfHinge = VEGF_HC.slice(226, 237);
const vegfCl = VEGF_LC.slice(107);
const ang2Ch1 = ANG2_LC.slice(110);
const ang2Hinge = ANG2_HC.slice(236, 247);
const ang2Cl = ANG2_HC.slice(129, 236);
const patent = 'https://patents.google.com/patent/WO2025128706A1/en';
const armSource = 'Faricimab · WO2025128706A1, SEQ ID NO 1–4; Fab disulfide structure annotation';
const subclass = '[NOTE:@MultiAb:subclass=IgG1]';
const kappa = '[NOTE:@MultiAb:lightType=kappa]';
const lambda = '[NOTE:@MultiAb:lightType=lambda]';
const topology = [
  `VH.a(1:6)-CH1(2:7){1}${subclass}-H(3:10){2}${subclass}-CH2*(4:11)${subclass}-CH3>(5:12){1}${subclass}`,
  `VL.a(6:1)${kappa}-CL(7:2){1}${kappa}`,
  `VH.b(8:13)-CL(9:14){1}${kappa}-H(10:3){2}${subclass}-CH2*(11:4)${subclass}-CH3@(12:5){1}${subclass}`,
  `VL.b(13:8)${lambda}-CH1(14:9){1}${subclass}`,
].join('|');
export const FARICIMAB_CHAINS = [
  { name: 'VEGF-HC', sequence: VEGF_HC },
  { name: 'VEGF-LC', sequence: VEGF_LC },
  { name: 'ANG2-HC', sequence: ANG2_HC },
  { name: 'ANG2-LC', sequence: ANG2_LC },
] as const;

const sequences = [
  VEGF_HC.slice(0, 123), vegfCh1, vegfHinge, VEGF_HC.slice(237, 347), VEGF_HC.slice(347),
  VEGF_LC.slice(0, 107), vegfCl,
  ANG2_HC.slice(0, 129), ang2Cl, ang2Hinge, ANG2_HC.slice(247, 357), ANG2_HC.slice(357),
  ANG2_LC.slice(0, 110), ang2Ch1,
];
const annotations: StructureAnnotations = {
  version: 1,
  arms: [
    { ch1: 2, cl: 7, hinge: 3, longName: 'VEGF-HC', shortName: 'VEGF-LC', upper: 'EPKSC',
      ch1Sequence: vegfCh1, clSequence: vegfCl, hingeSequence: vegfHinge, eu: 220, source: armSource, bond: 'annotated' },
    { ch1: 14, cl: 9, hinge: 10, longName: 'ANG2-HC', shortName: 'ANG2-LC', upper: 'EPKSC',
      ch1Sequence: ang2Ch1, clSequence: ang2Cl, hingeSequence: ang2Hinge, eu: 220, source: armSource, bond: 'annotated' },
  ],
};

export const FARICIMAB = {
  name: 'Faricimab',
  target: 'VEGF-A and angiopoietin-2 (Ang-2), with one Fab for each target.',
  format: 'Asymmetric 1+1 IgG1 CrossMab. The VEGF-A Fab is conventional; the Ang-2 Fab has a CH1/CL crossover.',
  sequenceSummary: 'Four complete mature reference chains in VEGF-HC, VEGF-LC, ANG2-HC, ANG2-LC order (453, 214, 463, 213 aa). Both long chains retain the terminal lysine in this reference.',
  modifications: [
    'The Ang-2 short chain carries CH1 and the EPKSC upper hinge, ending at Cys213. That cysteine pairs with Cys236 at the end of the crossed CL.',
    'The VEGF-A Fc knob Cys360 (EU S354C) and Ang-2 Fc hole Cys365 (EU Y349C) form the additional CH3 disulfide reported by PMDA and EMA.',
    'Fc substitutions include L234A/L235A/P329G and I253A/H310A/H435A (EU). Asn297 is retained.',
  ],
  sources: [
    { label: 'WO2025128706A1, SEQ ID NO 1–4', url: patent },
    { label: 'NIH GSRS QC4F7FKK7I', url: 'https://gsrs.ncats.nih.gov/ginas/app/ui/substances/97cdf6d1-45d5-42d4-ab83-aba725a46790' },
    { label: 'WHO Recommended INN List 80, p. 455 (disulfide map)', url: 'https://www.who.int/docs/default-source/international-nonproprietary-names-%28inn%29/rl80.pdf#page=31' },
    { label: 'PMDA Vabysmo review report, p. 4 (interchain disulfides)', url: 'https://www.pmda.go.jp/drugs/2022/P20220406001/450045000_30400AMX00188_A100_1.pdf#page=4' },
    { label: 'EMA Vabysmo public assessment report, pp. 13, 17 (CH3 bridge and characterization)', url: 'https://www.ema.europa.eu/en/documents/assessment-report/vabysmo-epar-public-assessment-report_en.pdf#page=13' },
  ],
  abml: [topology, ...sequences.map((sequence, index) => `ASEQ(${index + 1})=${sequence};`)].join('\n'),
  annotations,
} as const;
