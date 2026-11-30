// Contiguous mature primary sequences from NIH GSRS protein.subunits, in subunitIndex order.
const GLOFITAMAB_TANDEM_HC = 'QVQLVQSGAEVKKPGSSVKVSCKASGYAFSYSWINWVRQAPGQGLEWMGRIFPGDGDTDYNGKFKGRVTITADKSTSTAYMELSSLRSEDTAVYYCARNV' +
  'FDGYWLVYWGQGTLVTVSSASTKGPSVFPLAPSSKSTSGGTAALGCLVEDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTQTY' +
  'ICNVNHKPSNTKVDEKVEPKSCDGGGGSGGGGSQAVVTQEPSLTVSPGGTVTLTCGSSTGAVTTSNYANWVQEKPGQAFRGLIGGTNKRAPGTPARFSGS' +
  'LLGGKAALTLSGAQPEDEAEYYCALWYSNLWVFGGGTKLTVLSSASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAV' +
  'LQSSGLYSLSSVVTVPSSSLGTQTYICNVNHKPSNTKVDKKVEPKSCDKTHTCPPCPAPEAAGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVK' +
  'FNWYVDGVEVHNAKTKPREEQYNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKALGAPIEKTISKAKGQPREPQVYTLPPCRDELTKNQVSLWCLVKGFY' +
  'PSDIAVEWESNGQPENNYKTTPPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPGK';
const GLOFITAMAB_CD20_HC = 'QVQLVQSGAEVKKPGSSVKVSCKASGYAFSYSWINWVRQAPGQGLEWMGRIFPGDGDTDYNGKFKGRVTITADKSTSTAYMELSSLRSEDTAVYYCARNV' +
  'FDGYWLVYWGQGTLVTVSSASTKGPSVFPLAPSSKSTSGGTAALGCLVEDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLGTQTY' +
  'ICNVNHKPSNTKVDEKVEPKSCDKTHTCPPCPAPEAAGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREEQYN' +
  'STYRVVSVLTVLHQDWLNGKEYKCKVSNKALGAPIEKTISKAKGQPREPQVCTLPPSRDELTKNQVSLSCAVKGFYPSDIAVEWESNGQPENNYKTTPPV' +
  'LDSDGSFFLVSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPGK';
const GLOFITAMAB_CD20_LC = 'DIVMTQTPLSLPVTPGEPASISCRSSKSLLHSNGITYLYWYLQKPGQSPQLLIYQMSNLVSGVPDRFSGSGSGTDFTLKISRVEAEDVGVYYCAQNLELP' +
  'YTFGGGTKVEIKRTVAAPSVFIFPPSDRKLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLSKADYEKHKVYACE' +
  'VTHQGLSSPVTKSFNRGEC';
const GLOFITAMAB_CD3_SHORT = 'EVQLLESGGGLVQPGGSLRLSCAASGFTFSTYAMNWVRQAPGKGLEWVSRIRSKYNNYATYYADSVKGRFTISRDDSKNTLYLQMNSLRAEDTAVYYCVR' +
  'HGNFGNSYVSWFAYWGQGTLVTVSSASVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLS' +
  'KADYEKHKVYACEVTHQGLSSPVTKSFNRGEC';
const IVONESCIMAB_FUSION_HC = 'EVQLVESGGGLVQPGGSLRLSCAASGYTFTNYGMNWVRQAPGKGLEWVGWINTYTGEPTYAADFKRRFTFSLDTSKSTAYLQMNSLRAEDTAVYYCAKYP' +
  'HYYGSSHWYFDVWGQGTLVTVSSASTKGPSVFPLAPSSKSTSGGTAALGCLVKDYFPEPVTVSWNSGALTSGVHTFPAVLQSSGLYSLSSVVTVPSSSLG' +
  'TQTYICNVNHKPSNTKVDKKVEPKSCDKTHTCPPCPAPEAAGGPSVFLFPPKPKDTLMISRTPEVTCVVVDVSHEDPEVKFNWYVDGVEVHNAKTKPREE' +
  'QYNSTYRVVSVLTVLHQDWLNGKEYKCKVSNKALPAPIEKTISKAKGQPREPQVYTLPPSRDELTKNQVSLTCLVKGFYPSDIAVEWESNGQPENNYKTT' +
  'PPVLDSDGSFFLYSKLTVDKSRWQQGNVFSCSVMHEALHNHYTQKSLSLSPGKGGGGSGGGGSGGGGSGGGGSEVQLVESGGGLVQPGGSLRLSCAASGFA' +
  'FSSYDMSWVRQAPGKGLDWVATISGGGRYTYYPDSVKGRFTISRDNSKNNLYLQMNSLRAEDTALYYCANRYGEAWFAYWGQGTLVTVSSGGGGSGGGGS' +
  'GGGGSGGGGSDIQMTQSPSSMSASVGDRVTFTCRASQDINTYLSWFQQKPGKSPKTLIYRANRLVSGVPSRFSGSGSGQDYTLTISSLQPEDMATYYCLQ' +
  'YDEFPLTFGAGTKLELKR';
const IVONESCIMAB_VEGFA_LC = 'DIQMTQSPSSLSASVGDRVTITCSASQDISNYLNWYQQKPGKAPKVLIYFTSSLHSGVPSRFSGSGSGTDFTLTISSLQPEDFATYYCQQYSTVPWTFGQ' +
  'GTKVEIKRTVAAPSVFIFPPSDEQLKSGTASVVCLLNNFYPREAKVQWKVDNALQSGNSQESVTEQDSKDSTYSLSSTLTLSKADYEKHKVYACEVTHQG' +
  'LSSPVTKSFNRGEC';

// WHO domain ends are 1-based inclusive, which are also the exclusive slice offsets.
// The hinge/CH2 and CH2/CH3 splits use the editor's EU reference boundaries.
// The short CHS tail is included in the adjacent CH3 module on each heavy chain.
function splitAt(sequence: string, ends: readonly number[]): string[] {
  return [...ends, sequence.length].map((end, i) => sequence.slice(ends[i - 1] ?? 0, end));
}

function withSequences(topology: readonly string[], sequences: readonly string[]): string {
  return [topology.join('|'), ...sequences.map((sequence, i) => `ASEQ(${i + 1})=${sequence};`)].join('\n');
}

const IGG1 = '[NOTE:@MultiAb:subclass=IgG1]';
const KAPPA = '[NOTE:@MultiAb:lightType=kappa]';
const LAMBDA = '[NOTE:@MultiAb:lightType=lambda]';
const LALAPG = '[MOD:NOFCGR,NOTE:L234A/L235A/P329G (EU); N-glycosylated Asn297 (EU)]';
const LALA = '[MOD:NOFCGR,NOTE:L234A/L235A (EU); N-glycosylated Asn297 (EU)]';

const glofitamabCd20Light = splitAt(GLOFITAMAB_CD20_LC, [112]);
export const GLOFITAMAB = {
  name: 'Glofitamab',
  target: 'CD20 (MS4A1) and CD3ε (CD3E), with two binding sites for CD20 and one for CD3ε.',
  format: 'Asymmetric 2+1 IgG1. The long heavy chain carries an N-terminal CD20 Fab followed by a CD3ε Fab with exchanged VH/VL domains. The other heavy chain carries a CD20 Fab.',
  sequenceSummary: 'Five complete mature reference chains in GSRS order: tandem CD20/CD3ε heavy (674 aa), CD20 heavy (449 aa), two identical CD20 κ light chains (219 aa each), and crossed CD3ε VH–Cκ short chain (232 aa).',
  modifications: [
    'The tandem chain contains a 10-aa (G₄S)₂ linker and a 2-aa SS linker. The CD3ε Vλ is on the tandem heavy chain; the CD3ε VH is on the separate Cκ short chain.',
    'Both CD20 Fabs have CH1 K149E/K215E and Cκ E128R/Q129K (mature chain numbering).',
    'Fc heterodimerization: tandem-chain knob T366W and single-Fab-chain hole T366S/L368A/Y407V; the engineered S354C–Y349C (EU) CH3 disulfide is additional to the two hinge disulfides.',
    'Both Fc halves carry L234A/L235A/P329G (EU) and retain the N-glycosylation site at Asn297 (EU).',
    'GSRS encodes Gln1 and the terminal lysines on both heavy chains; it separately records N-terminal pyroglutamate and partial C-terminal lysine clipping.',
  ],
  sources: [
    { label: 'WHO Recommended INN List 83, pp. 39–42 (domains, sequences and disulfides)', url: 'https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/rl83.pdf#page=39' },
    { label: 'NIH GSRS 06P3KLK2J8 (protein subunits and terminal processing)', url: 'https://gsrs.ncats.nih.gov/ginas/app/ui/substances/2bd1ceb4-58d1-447e-8788-59e6ea3f2bb9' },
  ],
  abml: withSequences([
    `VH.a(1:16)[ANTI:CD20]-CH1(2)${IGG1}-H(3:17){1}${IGG1}-L(4)[LENGTH:10]-VL.b(5:20)${LAMBDA}-L(6)[LENGTH:2]-CH1(7)${IGG1}-H(8:13,21){2,1}${IGG1}-CH2*(9:14)${IGG1}${LALAPG}-CH3>(10:15){1}${IGG1}`,
    `VH.a(11:18)[ANTI:CD20]-CH1(12)${IGG1}-H(13:8,19){2,1}${IGG1}-CH2*(14:9)${IGG1}${LALAPG}-CH3@(15:10){1}${IGG1}`,
    `VL.a(16:1)${KAPPA}-CL(17:3){1}${KAPPA}`,
    `VL.a(18:11)${KAPPA}-CL(19:13){1}${KAPPA}`,
    `VH.b(20:5)[ANTI:CD3ε]-CL(21:8){1}${KAPPA}`,
  ], [
    ...splitAt(GLOFITAMAB_TANDEM_HC, [119, 217, 223, 233, 342, 344, 442, 458, 568]),
    ...splitAt(GLOFITAMAB_CD20_HC, [119, 217, 233, 343]),
    ...glofitamabCd20Light, ...glofitamabCd20Light,
    ...splitAt(GLOFITAMAB_CD3_SHORT, [125]),
  ]),
} as const;

const ivonescimabHeavy = splitAt(IVONESCIMAB_FUSION_HC, [123, 221, 237, 347, 453, 473, 591, 611]);
const ivonescimabLight = splitAt(IVONESCIMAB_VEGFA_LC, [107]);
export const IVONESCIMAB = {
  name: 'Ivonescimab',
  target: 'VEGF-A (VEGFA) and PD-1 (PDCD1), with two binding sites for each target.',
  format: 'Symmetric 2+2 IgG1κ with two VEGF-A Fabs. Each heavy chain is fused at its C terminus to a PD-1 scFv in VH–linker–Vκ order.',
  sequenceSummary: 'Four complete mature reference chains in GSRS order: two identical heavy-chain fusions (719 aa each) followed by two identical VEGF-A κ light chains (214 aa each). The reference includes the Fc segment’s Lys453 at the internal fusion junction.',
  modifications: [
    'Each heavy chain carries a 20-aa (G₄S)₄ linker from the IgG1 Fc to the PD-1 VH and a second 20-aa (G₄S)₄ linker between the PD-1 VH and Vκ.',
    'Both Fc halves carry L234A/L235A (EU) and retain the N-glycosylation site at Asn297 (EU; Asn303 in the mature fusion chain).',
  ],
  sources: [
    { label: 'WHO Recommended INN List 87, pp. 141–142 (domains and disulfides)', url: 'https://cdn.who.int/media/docs/default-source/international-nonproprietary-names-%28inn%29/rl87.pdf#page=87' },
    { label: 'NIH GSRS Y0O332CU66 (protein subunits and glycosylation)', url: 'https://gsrs.ncats.nih.gov/ginas/app/ui/substances/89670cec-5b93-4522-aec9-f72cae800dd5' },
  ],
  abml: withSequences([
    `VH.a(1:19)[ANTI:VEGF-A]-CH1(2)${IGG1}-H(3:12,20){2,1}${IGG1}-CH2*(4:13)${IGG1}${LALA}-CH3(5:14)${IGG1}-L(6)[LENGTH:20]-VH.b(7:9)[ANTI:PD-1]-L(8)[LENGTH:20]-VL.b(9:7)${KAPPA}`,
    `VH.a(10:21)[ANTI:VEGF-A]-CH1(11)${IGG1}-H(12:3,22){2,1}${IGG1}-CH2*(13:4)${IGG1}${LALA}-CH3(14:5)${IGG1}-L(15)[LENGTH:20]-VH.b(16:18)[ANTI:PD-1]-L(17)[LENGTH:20]-VL.b(18:16)${KAPPA}`,
    `VL.a(19:1)${KAPPA}-CL(20:3){1}${KAPPA}`,
    `VL.a(21:10)${KAPPA}-CL(22:12){1}${KAPPA}`,
  ], [...ivonescimabHeavy, ...ivonescimabHeavy, ...ivonescimabLight, ...ivonescimabLight]),
} as const;
