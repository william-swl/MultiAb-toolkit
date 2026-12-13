import { HEAVY_REFERENCES, LIGHT_REFERENCES, referenceEuPosition } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

export type LibraryGroup = 'core' | '1+1' | '2+1' | '1+1+1' | '2+2' | 'blocks';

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
  const hinge = subclass === 'IgG4' ? H.sequence.replace('CPSCP', 'CPPCP') : H.sequence;
  return { ch1: CH1.sequence, hinge, fc: hinge + CH2.sequence + CH3.sequence };
}

function kihTail(subclass: HumanSubclass, changes: Readonly<Record<number, string>>) {
  const { CH2, CH3 } = HEAVY_REFERENCES[subclass];
  return CH2.sequence + [...CH3.sequence].map((residue, index) =>
    changes[referenceEuPosition(subclass, 'CH3', index)!] ?? residue).join('');
}

function upperFor(subclass: HumanSubclass) {
  return subclass === 'IgG4' ? '' : HEAVY_REFERENCES[subclass].H.sequence.slice(0, 5); // EU 216–220
}

function fabArm(subclass: HumanSubclass, vh: string) {
  return vh + HEAVY_REFERENCES[subclass].CH1.sequence + upperFor(subclass);
}

function fab2Arm(subclass: HumanSubclass) {
  const { CH1, H } = HEAVY_REFERENCES[subclass];
  const end = [...H.sequence].findIndex((_, index) => referenceEuPosition(subclass, 'H', index) === 229);
  return vhA + CH1.sequence + constant(subclass).hinge.slice(0, end + 1);
}

function crossArm(subclass: HumanSubclass, hole: string, swap: 'CH1–CL' | 'Fab' | 'VH–VL') {
  const { ch1, hinge } = constant(subclass);
  // Published lambda elbow between VL and CH1.
  const elbow = vlB + 'SS';
  const tail = hinge.slice(upperFor(subclass).length) + hole;
  if (swap === 'CH1–CL') return [vhB + cl + tail, elbow + ch1 + upperFor(subclass)] as const;
  if (swap === 'Fab') return [vlB + cl + tail, fabArm(subclass, vhB)] as const;
  return [elbow + ch1 + hinge + hole, vhB + cl] as const;
}

function kihArms(subclass: HumanSubclass) {
  const { ch1, hinge } = constant(subclass);
  const knob = kihTail(subclass, { 354: 'C', 366: 'W' });
  const hole = kihTail(subclass, { 349: 'C', 366: 'S', 368: 'A', 407: 'V' });
  return {
    knob: vhA + ch1 + hinge + knob,
    holeA: vhA + ch1 + hinge + hole,
    holeB: vhB + ch1 + hinge + hole,
    scfv: sfB + (subclass === 'IgG4' ? hinge : hingeNoCys220) + hole,
    cross: crossArm(subclass, hole, 'CH1–CL'),
    crossFab: crossArm(subclass, hole, 'Fab'),
    crossVhVl: crossArm(subclass, hole, 'VH–VL'),
  };
}

const igg1 = constant('IgG1');
const rem = constant('IgG1(REM)');
const igg4 = constant('IgG4');
const cl = LIGHT_REFERENCES.kappa.sequence;
const lcA = vlA + cl;
const hc1 = vhA + igg1.ch1 + igg1.fc;
const hc4 = vhA + igg4.ch1 + igg4.fc;
// EU C220S. An IgG1 chain with no light chain at EU 220 would otherwise carry a free upper-hinge
// cysteine. IgG4 needs no equivalent: it has G220 and pairs its light chain at CH1 Cys131.
const hingeNoCys220 = igg1.hinge.replace(upperFor('IgG1'), 'EPKSS');
const fcNoCys220 = hingeNoCys220 + igg1.fc.slice(igg1.hinge.length);
const sfLinker = 'GGGGS'.repeat(3);
const sfA = vhA + sfLinker + vlA;
const sfB = vhB + sfLinker + vlB;
const kih1 = kihArms('IgG1');
const kih4 = kihArms('IgG4');
const fusion = 'GGGGS'.repeat(2);

function fusedFc(chain: string, module: string) {
  if (!chain.endsWith('GK')) throw Error('Expected a native Fc terminus at EU 446–447.');
  return chain.slice(0, -1) + fusion + module;
}

function entry(id: string, group: LibraryGroup, title: string, subclass: HumanSubclass | null,
  baseDescription: string, ...sequences: string[]) {
  const stabilized = subclass === 'IgG4' && sequences.some(sequence => sequence.includes('YGPPCPPC'));
  const notes = [
    ...stabilized ? ['S228P'] : [],
    ...subclass && sequences.some(sequence => sequence.includes('G' + fusion)) ? ['K447del before the (G4S)2 linker'] : [],
  ];
  const description = notes.length ? `${baseDescription}; ${notes.join('; ')}` : baseDescription;
  return { id, group, title, subclass, stabilized, description,
    chains: sequences.map((sequence, index) => ({ name: String.fromCharCode(65 + index), sequence })) };
}

// Examples assembled from the modules above. These combinations describe chain topology.
export const ABML_LIBRARY_SEQUENCES = [
  entry('igg1', 'core', 'IgG1', 'IgG1', 'Human IgG1', hc1, lcA, hc1, lcA),
  entry('igg1-rem', 'core', 'IgG1(REM)', 'IgG1(REM)', 'Human IGHG1*03', vhA + rem.ch1 + rem.fc, lcA, vhA + rem.ch1 + rem.fc, lcA),
  entry('igg4', 'core', 'IgG4 (S228P)', 'IgG4', 'Human IgG4', hc4, lcA, hc4, lcA),
  entry('vhh-fc-igg1', 'core', 'VHH–Fc', 'IgG1', 'VHH fused N-terminal to IgG1 Fc, C220S', vhhA + fcNoCys220, vhhA + fcNoCys220),
  entry('vhh-fc-igg4', 'core', 'VHH–Fc', 'IgG4', 'VHH fused N-terminal to IgG4 Fc', vhhA + igg4.fc, vhhA + igg4.fc),
  entry('igg1-kih-crossmab-ch1-cl', '1+1', 'IgG1 KiH CrossMab (CH1–CL)', 'IgG1', 'Constant-domain crossover', kih1.knob, lcA, ...kih1.cross),
  entry('igg4-kih-crossmab-ch1-cl', '1+1', 'IgG4 KiH CrossMab (CH1–CL)', 'IgG4', 'Constant-domain crossover', kih4.knob, lcA, ...kih4.cross),
  entry('igg1-kih-crossmab-fab', '1+1', 'IgG1 KiH CrossMab (Fab)', 'IgG1', 'Whole-Fab crossover', kih1.knob, lcA, ...kih1.crossFab),
  entry('igg4-kih-crossmab-fab', '1+1', 'IgG4 KiH CrossMab (Fab)', 'IgG4', 'Whole-Fab crossover', kih4.knob, lcA, ...kih4.crossFab),
  entry('igg1-kih-crossmab-vh-vl', '1+1', 'IgG1 KiH CrossMab (VH–VL)', 'IgG1', 'Variable-domain crossover', kih1.knob, lcA, ...kih1.crossVhVl),
  entry('igg4-kih-crossmab-vh-vl', '1+1', 'IgG4 KiH CrossMab (VH–VL)', 'IgG4', 'Variable-domain crossover', kih4.knob, lcA, ...kih4.crossVhVl),
  entry('common-light-igg1-kih', '1+1', 'Common-light IgG1 KiH', 'IgG1', 'Two copies of one light chain', kih1.knob, lcA, kih1.holeB, lcA),
  entry('common-light-igg4-kih', '1+1', 'Common-light IgG4 KiH', 'IgG4', 'Two copies of one light chain', kih4.knob, lcA, kih4.holeB, lcA),
  entry('fab-scfv-fc-igg1-kih', '1+1', 'Fab–scFv–Fc KiH', 'IgG1', 'Fab and scFv on opposite Fc halves; the scFv arm carries C220S',
    kih1.knob, lcA, kih1.scfv),
  entry('fab-scfv-fc-igg4-kih', '1+1', 'Fab–scFv–Fc KiH', 'IgG4', 'Fab and scFv on opposite Fc halves', kih4.knob, lcA, kih4.scfv),
  entry('bite', '1+1', 'BiTE (Tandem scFv)', null, 'Two scFv modules on one chain', sfA + 'GGGGS' + sfB),
  entry('tandem-vhh-1-1', '1+1', 'Tandem VHH (1+1)', null, 'Two VHH modules on one chain', vhhA + fusion + vhhC),
  entry('igg1-kih-crossmab-2-1', '2+1', 'IgG1 KiH CrossMab (2+1)', 'IgG1', 'Two conventional Fabs and one crossed Fab on a KiH Fc',
    kih1.knob, lcA, fabArm('IgG1', vhA) + fusion + kih1.cross[0], lcA, kih1.cross[1]),
  entry('igg4-kih-crossmab-2-1', '2+1', 'IgG4 KiH CrossMab (2+1)', 'IgG4', 'Two conventional Fabs and one crossed Fab on a KiH Fc',
    kih4.knob, lcA, fabArm('IgG4', vhA) + fusion + kih4.cross[0], lcA, kih4.cross[1]),
  entry('igg1-scfv-kih-2-1', '2+1', 'IgG1–scFv KiH (2+1)', 'IgG1', 'Two Fab arms and one C-terminal scFv', fusedFc(kih1.knob, sfB), lcA, kih1.holeA, lcA),
  entry('igg4-scfv-kih-2-1', '2+1', 'IgG4–scFv KiH (2+1)', 'IgG4', 'Two Fab arms and one C-terminal scFv', fusedFc(kih4.knob, sfB), lcA, kih4.holeA, lcA),
  entry('tandem-vhh-1-1-1', '1+1+1', 'Tandem VHH (1+1+1)', null, 'Three VHH modules on one chain', vhhA + fusion + vhhB + fusion + vhhC),
  entry('igg1-scfv-2-2', '2+2', 'IgG1–scFv (C-term)', 'IgG1', 'Two C-terminal scFv fusions', fusedFc(hc1, sfB), lcA, fusedFc(hc1, sfB), lcA),
  entry('igg4-scfv-2-2', '2+2', 'IgG4–scFv (C-term)', 'IgG4', 'Two C-terminal scFv fusions', fusedFc(hc4, sfB), lcA, fusedFc(hc4, sfB), lcA),
  entry('igg1-vhh-2-2', '2+2', 'IgG1–VHH (C-term)', 'IgG1', 'Two C-terminal VHH fusions', fusedFc(hc1, vhhC), lcA, fusedFc(hc1, vhhC), lcA),
  entry('igg4-vhh-2-2', '2+2', 'IgG4–VHH (C-term)', 'IgG4', 'Two C-terminal VHH fusions', fusedFc(hc4, vhhC), lcA, fusedFc(hc4, vhhC), lcA),
  entry('dvd-ig-igg1', '2+2', 'DVD-Ig', 'IgG1', 'Tandem variable domains on both heavy and both light chains', vhB + fusion + hc1, vlB + fusion + lcA, vhB + fusion + hc1, vlB + fusion + lcA),
  entry('dvd-ig-igg4', '2+2', 'DVD-Ig', 'IgG4', 'Tandem variable domains on both heavy and both light chains', vhB + fusion + hc4, vlB + fusion + lcA, vhB + fusion + hc4, vlB + fusion + lcA),
  entry('fab-igg1', 'blocks', 'Fab', 'IgG1', 'IgG1 Fab with upper hinge', fabArm('IgG1', vhA), lcA),
  entry('fab-igg4', 'blocks', 'Fab', 'IgG4', 'IgG4 Fab', fabArm('IgG4', vhA), lcA),
  entry('fab2-igg1', 'blocks', "F(ab')₂", 'IgG1', 'Two Fab arms retained through EU Cys229', fab2Arm('IgG1'), lcA, fab2Arm('IgG1'), lcA),
  entry('fab2-igg4', 'blocks', "F(ab')₂", 'IgG4', 'Two Fab arms retained through EU Cys229', fab2Arm('IgG4'), lcA, fab2Arm('IgG4'), lcA),
  entry('fc-igg1', 'blocks', 'Fc', 'IgG1', 'IgG1 hinge and Fc, C220S', fcNoCys220, fcNoCys220),
  entry('fc-igg4', 'blocks', 'Fc', 'IgG4', 'IgG4 hinge and Fc', igg4.fc, igg4.fc),
  entry('scfv', 'blocks', 'scFv', null, 'Single-chain variable fragment', sfA),
] as const;
