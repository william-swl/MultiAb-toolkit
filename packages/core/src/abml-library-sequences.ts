import { HEAVY_REFERENCES, LIGHT_REFERENCES, referenceEuPosition } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

export type LibraryGroup = 'core' | '1+1' | '1+2' | '2+2' | 'blocks';

// Faricimab variable domains only, WO2025128706A1 SEQ IDs 2, 1, 4 and 3, respectively.
// The Fc and constant domains below use the shared public reference modules.
const vhA = 'EVQLVESGGGLVQPGGSLRLSCAASGYDFTHYGMNWVRQAPGKGLEWVGWINTYTGEPTYAADFKRRFTFSLDTSKSTAYLQMNSLRAEDTAVYYCAKYPYYYGTSHWYFDVWGQGTLVTVSS';
const vlA = 'DIQLTQSPSSLSASVGDRVTITCSASQDISNYLNWYQQKPGKAPKVLIYFTSSLHSGVPSRFSGSGSGTDFTLTISSLQPEDFATYYCQQYSTVPWTFGQGTKVEIK';
const vhB = 'QVQLVQSGAEVKKPGASVKVSCKASGYTFTGYYMHWVRQAPGQGLEWMGWINPNSGGTNYAQKFQGRVTMTRDTSISTAYMELSRLRSDDTAVYYCARSPNPYYYDSSGYYYPGAFDIWGQGTMVTVSS';
const vlB = 'SYVLTQPPSVSVAPGQTARITCGGNNIGSKSVHWYQQKPGQAPVLVVYDDSDRPSGIPERFSGSNSGNTATLTISRVEAGDEADYYCQVWDSSSDHWVFGGGTKLTVL';

// Sonelokimab mature VHH domains (WHO Recommended INN List 83, pp. 94–95).
const vhhA = 'DVQLVESGGGLVQPGGSLRLSCAASGRTFSSYVVGWFRQAPGKEREFIGAISGSGESIYYAVSEKGRFTISRDNSKNTLYLQMNSLRPEDTAVYYCTADQEFGYLRFGRSEYWGQGTLVTVSS';
const vhhB = 'EVQLVESGGGLVQPGNSLRLSCAASGFTFSSFGMSWVRQAPGKGLEWVSSISGSGSDTLYADSVKGRFTISRDNAKTTLYLQMNSLRPEDTAVYYCTIGGSLSRSSQGTLVTVSS';
const vhhC = 'EVQLVESGGGLVQPGGSLRLSCAASGRTYDAMGWLRQAPGKEREFVAAISGSGDDTYYADSVKGRFTISRDNSKNTLYLQMNSLRPEDTAVYYCATRRGLYYVWDANDYENWGQGTLVTVSS';

function constant(subclass: HumanSubclass) {
  const { CH1, H, CH2, CH3 } = HEAVY_REFERENCES[subclass];
  return { ch1: CH1.sequence, hinge: H.sequence, fc: H.sequence + CH2.sequence + CH3.sequence };
}

function kihTail(changes: Readonly<Record<number, string>>) {
  const { CH2, CH3 } = HEAVY_REFERENCES.IgG1;
  return CH2.sequence + [...CH3.sequence].map((residue, index) =>
    changes[referenceEuPosition('IgG1', 'CH3', index)!] ?? residue).join('');
}

const igg1 = constant('IgG1');
const rem = constant('IgG1(REM)');
const igg4 = constant('IgG4');
const cl = LIGHT_REFERENCES.kappa.sequence;
const clLambda = LIGHT_REFERENCES.lambda.sequence;
const lcA = vlA + cl;
const lcB = vlB + clLambda;
const fdA = vhA + igg1.ch1;
const fdB = vhB + igg1.ch1;
const upper = igg1.hinge.slice(0, 5);  // EU 216–220, includes the Fab H–L cysteine.
const hingeCore = igg1.hinge.slice(5);
const knob = kihTail({ 354: 'C', 366: 'W' });
const hole = kihTail({ 349: 'C', 366: 'S', 368: 'A', 407: 'V' });
const knobHc = fdA + igg1.hinge + knob;
const holeHc = fdB + igg1.hinge + hole;
const sfLinker = 'GGGGS'.repeat(3);
const sfA = vhA + sfLinker + vlA;
const sfB = vhB + sfLinker + vlB;
const crossHc = vhB + cl + hingeCore + hole;
const crossLc = vlB + 'SS' + igg1.ch1 + upper;  // Published lambda elbow and transferred upper hinge.
const scFabA = fdA + upper + 'GGGGS'.repeat(7) + lcA;
const fusion = 'GGGGS'.repeat(2);

function entry(id: string, group: LibraryGroup, title: string, subclass: HumanSubclass | null,
  description: string, ...sequences: string[]) {
  return { id, group, title, subclass, description,
    chains: sequences.map((sequence, index) => ({ name: String.fromCharCode(65 + index), sequence })) };
}

// Examples assembled from the modules above. These combinations describe chain topology.
export const ABML_LIBRARY_SEQUENCES = [
  entry('igg1', 'core', 'IgG1', 'IgG1', 'Human IgG1', fdA + igg1.fc, lcA, fdA + igg1.fc, lcA),
  entry('igg1-rem', 'core', 'IgG1(REM)', 'IgG1(REM)', 'Human IGHG1*03', vhA + rem.ch1 + rem.fc, lcA, vhA + rem.ch1 + rem.fc, lcA),
  entry('igg4', 'core', 'IgG4 (WT)', 'IgG4', 'Human IgG4 with native S228', vhA + igg4.ch1 + igg4.fc, lcA, vhA + igg4.ch1 + igg4.fc, lcA),
  entry('vhh-fc-igg1', 'core', 'VHH–Fc', 'IgG1', 'VHH fused N-terminal to IgG1 Fc', vhhA + igg1.fc, vhhA + igg1.fc),
  entry('vhh-fc-igg4', 'core', 'VHH–Fc', 'IgG4', 'VHH fused N-terminal to IgG4 Fc', vhhA + igg4.fc, vhhA + igg4.fc),
  entry('igg1-kih-crossmab-ch1-cl', '1+1', 'IgG1 KiH CrossMab (CH1–CL)', 'IgG1', 'Constant-domain crossover', knobHc, lcA, crossHc, crossLc),
  entry('igg1-kih-crossmab-fab', '1+1', 'IgG1 KiH CrossMab (Fab)', 'IgG1', 'Whole-Fab crossover', knobHc, lcA, vlB + clLambda + hingeCore + hole, fdB + upper),
  entry('igg1-kih-crossmab-vh-vl', '1+1', 'IgG1 KiH CrossMab (VH–VL)', 'IgG1', 'Variable-domain crossover', knobHc, lcA, vlB + 'SS' + igg1.ch1 + igg1.hinge + hole, vhB + cl),
  entry('common-light-igg1-kih', '1+1', 'Common-light IgG1 KiH', 'IgG1', 'Two copies of one light chain', knobHc, lcA, holeHc, lcA),
  entry('fab-scfv-fc-igg1-kih', '1+1', 'Fab–scFv–Fc KiH', 'IgG1', 'Fab and scFv on opposite Fc halves', knobHc, lcA, sfB + igg1.hinge + hole),
  entry('bite', '1+1', 'BiTE (Tandem scFv)', null, 'Two scFv modules on one chain', sfA + 'GGGGS' + sfB),
  entry('tandem-vhh-1-1', '1+1', 'Tandem VHH (1+1)', null, 'Two VHH modules on one chain', vhhA + fusion + vhhC),
  entry('igg1-kih-crossmab-2-1', '1+2', 'IgG1 KiH CrossMab (2+1)', 'IgG1', 'Conventional Fab, crossed Fab and an added single-chain Fab', knobHc, lcA, scFabA + fusion + crossHc, crossLc),
  entry('igg1-scfv-kih-2-1', '1+2', 'IgG1–scFv KiH (2+1)', 'IgG1', 'Two Fab arms and one C-terminal scFv', knobHc + fusion + sfB, lcA, fdA + igg1.hinge + hole, lcA),
  entry('tandem-vhh-1-1-1', '1+2', 'Tandem VHH (1+1+1)', null, 'Three VHH modules on one chain', vhhA + fusion + vhhB + fusion + vhhC),
  entry('igg1-scfv-2-2', '2+2', 'IgG1–scFv (C-term)', 'IgG1', 'Two C-terminal scFv fusions', fdA + igg1.fc + fusion + sfB, lcA, fdA + igg1.fc + fusion + sfB, lcA),
  entry('igg1-vhh-2-2', '2+2', 'IgG1–VHH (C-term)', 'IgG1', 'Two C-terminal VHH fusions', fdA + igg1.fc + fusion + vhhC, lcA, fdA + igg1.fc + fusion + vhhC, lcA),
  entry('dvd-ig-igg1', '2+2', 'DVD-Ig', 'IgG1', 'Tandem variable domains on both heavy and both light chains', vhB + fusion + fdA + igg1.fc, vlB + fusion + lcA, vhB + fusion + fdA + igg1.fc, vlB + fusion + lcA),
  entry('fab-igg1', 'blocks', 'Fab', 'IgG1', 'IgG1 Fab with upper hinge', fdA + upper, lcA),
  entry('fab-igg4', 'blocks', 'Fab', 'IgG4', 'IgG4 Fab', vhA + igg4.ch1, lcA),
  entry('fab2-igg1', 'blocks', "F(ab')₂", 'IgG1', 'Two Fab arms retained through EU Cys229', fdA + igg1.hinge.slice(0, 14), lcA, fdA + igg1.hinge.slice(0, 14), lcA),
  entry('fc-igg1', 'blocks', 'Fc', 'IgG1', 'IgG1 hinge and Fc', igg1.fc, igg1.fc),
  entry('fc-igg4', 'blocks', 'Fc', 'IgG4', 'IgG4 hinge and Fc', igg4.fc, igg4.fc),
  entry('scfv', 'blocks', 'scFv', null, 'Single-chain variable fragment', sfA),
] as const;
