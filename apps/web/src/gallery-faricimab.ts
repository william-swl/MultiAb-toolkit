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

const patent = 'https://patents.google.com/patent/WO2025128706A1/en';
export const FARICIMAB_CHAINS = [
  { name: 'VEGF-HC', sequence: VEGF_HC },
  { name: 'VEGF-LC', sequence: VEGF_LC },
  { name: 'ANG2-HC', sequence: ANG2_HC },
  { name: 'ANG2-LC', sequence: ANG2_LC },
] as const;

export const FARICIMAB = {
  name: 'Faricimab',
  antigens: [['VEGF-A'], ['VEGF-A'], ['Ang-2'], ['Ang-2']],
  target: 'VEGF-A and angiopoietin-2 (Ang-2), with one Fab for each target.',
  format: 'Asymmetric 1+1 IgG1 CrossMab. The VEGF-A Fab is conventional; the Ang-2 Fab has a CH1/CL crossover.',
  sequenceSummary: 'Four complete mature reference chains in VEGF-HC, VEGF-LC, ANG2-HC, ANG2-LC order (453, 214, 463, 213 aa). Both long chains retain the terminal lysine in this reference.',
  modifications: [
    'The Ang-2 short chain carries CH1 and the EPKSC upper hinge, ending at Cys213. That cysteine pairs with Cys236 at the end of the crossed CL.',
    'The Ang-2 arm combines a human Vλ with a crossed Cκ. The Vλ elbow ends in GGTKLTVLSS before CH1.',
    'The VEGF-A Fc has knob T366W. The Ang-2 Fc has hole T366S/L368A/Y407V (EU).',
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
  chains: FARICIMAB_CHAINS,
} as const;
