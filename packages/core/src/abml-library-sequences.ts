import { FRAMEWORK_REFERENCES, HEAVY_REFERENCES, LIGHT_REFERENCES, referenceEuPosition } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

export type LibraryGroup = 'core' | '1+1' | '2+1' | '1+1+1' | '2+2' | 'blocks';

const vhA = FRAMEWORK_REFERENCES.VH.sequence;
const vhB = vhA;
const vlA = FRAMEWORK_REFERENCES.kappa.sequence;
const vlB = FRAMEWORK_REFERENCES.lambda.sequence;
const vhhA = FRAMEWORK_REFERENCES.VHH.sequence;
const vhhB = vhhA;
const vhhC = vhhA;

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
  const { CH1, CH2 } = HEAVY_REFERENCES[subclass];
  return vhA + CH1.sequence + constant(subclass).hinge + CH2.sequence.slice(0, 5);
}

function crossArm(subclass: HumanSubclass, hole: string, swap: 'CH1–CL' | 'Fab' | 'VH–VL') {
  const { ch1, hinge } = constant(subclass);
  // Published lambda elbow between VL and CH1.
  const elbow = vlB + 'SS';
  const crossedCl = cl.replace(/^RTVAAP/, 'ASVAAP');
  const tail = hinge.slice(upperFor(subclass).length) + hole;
  if (swap === 'CH1–CL') return [vhB + crossedCl + tail, elbow + ch1 + upperFor(subclass)] as const;
  if (swap === 'Fab') return [vlB + LIGHT_REFERENCES.lambda.sequence + tail, fabArm(subclass, vhB)] as const;
  return [elbow + ch1 + hinge + hole, vhB + crossedCl] as const;
}

function kihArms(subclass: HumanSubclass) {
  const { ch1, hinge } = constant(subclass);
  const knob = kihTail(subclass, { 354: 'C', 366: 'W' });
  const hole = kihTail(subclass, { 349: 'C', 366: 'S', 368: 'A', 407: 'V' });
  return {
    knob: vhA + ch1 + hinge + knob,
    holeA: vhA + ch1 + hinge + hole,
    holeB: vhB + ch1 + hinge + hole,
    scfvLh: sfRevB + (subclass === 'IgG4' ? hinge : hingeNoC220) + hole,
    scfv: sfB + (subclass === 'IgG4' ? hinge : hingeNoC220) + hole,
    cross: crossArm(subclass, hole, 'CH1–CL'),
    crossFab: crossArm(subclass, hole, 'Fab'),
    crossVhVl: crossArm(subclass, hole, 'VH–VL'),
  };
}

const igg1 = constant('IgG1');
const igg4 = constant('IgG4');
const cl = LIGHT_REFERENCES.kappa.sequence;
const lcA = vlA + cl;
const hc1 = vhA + igg1.ch1 + igg1.fc;
const hc4 = vhA + igg4.ch1 + igg4.fc;
// EU C220S. An IgG1 chain with no light chain at EU 220 would otherwise carry a free upper-hinge
// cysteine. IgG4 needs no equivalent: it has G220 and pairs its light chain at CH1 C131.
const hingeNoC220 = igg1.hinge.replace(upperFor('IgG1'), 'EPKSS');
const fcNoC220 = hingeNoC220 + igg1.fc.slice(igg1.hinge.length);
const lhLinker = 'GGGGS'.repeat(4);
const hlLinker = 'GGGGS'.repeat(3);
const sfRevA = vlA + lhLinker + vhA;
const sfRevB = vlB + lhLinker + vhB;
const sfA = vhA + hlLinker + vlA;
const sfB = vhB + hlLinker + vlB;
const kih1 = kihArms('IgG1');
const kih4 = kihArms('IgG4');
const linker10 = 'GGGGS'.repeat(2);
const linker15 = 'GGGGS'.repeat(3);

function fusedFc(chain: string, module: string) {
  if (!chain.endsWith('GK')) throw Error('Expected a native Fc terminus at EU 446–447.');
  return chain.slice(0, -1) + linker15 + module;
}

function entry(id: string, group: LibraryGroup, title: string, subclass: HumanSubclass | null,
  baseDescription: string, ...sequences: string[]) {
  const stabilized = subclass === 'IgG4' && sequences.some(sequence => sequence.includes('YGPPCPPC'));
  const notes = [
    ...stabilized ? ['S228P'] : [],
    ...subclass && sequences.some(sequence => sequence.includes('G' + linker15)) ? ['K447del before the (G4S)3 linker'] : [],
  ];
  const description = notes.length ? `${baseDescription}; ${notes.join('; ')}` : baseDescription;
  return { id, group, title, subclass, stabilized, description,
    chains: sequences.map((sequence, index) => ({ name: String.fromCharCode(65 + index), sequence })) };
}

// Examples assembled from the modules above. These combinations describe chain topology.
export const ABML_LIBRARY_SEQUENCES = [
  entry('igg1', 'core', 'IgG1', 'IgG1', 'Human IgG1', hc1, lcA, hc1, lcA),
  entry('igg4', 'core', 'IgG4 (S228P)', 'IgG4', 'Human IgG4', hc4, lcA, hc4, lcA),
  entry('vhh-fc-igg1', 'core', 'VHH–Fc', 'IgG1', 'VHH fused N-terminal to IgG1 Fc, C220S', vhhA + fcNoC220, vhhA + fcNoC220),
  entry('vhh-fc-igg4', 'core', 'VHH–Fc', 'IgG4', 'VHH fused N-terminal to IgG4 Fc', vhhA + igg4.fc, vhhA + igg4.fc),
  entry('igg1-kih-crossmab-ch1-cl', '1+1', 'IgG1 KiH CrossMab (CH1–CL)', 'IgG1', 'Constant-domain crossover', kih1.knob, lcA, ...kih1.cross),
  entry('igg4-kih-crossmab-ch1-cl', '1+1', 'IgG4 KiH CrossMab (CH1–CL)', 'IgG4', 'Constant-domain crossover', kih4.knob, lcA, ...kih4.cross),
  entry('igg1-kih-crossmab-fab', '1+1', 'IgG1 KiH CrossMab (Fab)', 'IgG1', 'Whole-Fab crossover', kih1.knob, lcA, ...kih1.crossFab),
  entry('igg4-kih-crossmab-fab', '1+1', 'IgG4 KiH CrossMab (Fab)', 'IgG4', 'Whole-Fab crossover', kih4.knob, lcA, ...kih4.crossFab),
  entry('igg1-kih-crossmab-vh-vl', '1+1', 'IgG1 KiH CrossMab (VH–VL)', 'IgG1', 'Variable-domain crossover', kih1.knob, lcA, ...kih1.crossVhVl),
  entry('igg4-kih-crossmab-vh-vl', '1+1', 'IgG4 KiH CrossMab (VH–VL)', 'IgG4', 'Variable-domain crossover', kih4.knob, lcA, ...kih4.crossVhVl),
  entry('common-light-igg1-kih', '1+1', 'Common-light IgG1 KiH', 'IgG1', 'Two copies of one light chain', kih1.knob, lcA, kih1.holeB, lcA),
  entry('common-light-igg4-kih', '1+1', 'Common-light IgG4 KiH', 'IgG4', 'Two copies of one light chain', kih4.knob, lcA, kih4.holeB, lcA),
  entry('fab-scfv-fc-igg1-kih', '1+1', 'Fab–scFv (VH–VL)–Fc KiH', 'IgG1', 'Fab and scFv on opposite Fc halves; the scFv arm carries C220S',
    kih1.knob, lcA, kih1.scfv),
  entry('fab-scfv-lh-fc-igg1-kih', '1+1', 'Fab–scFv (VL–VH)–Fc KiH', 'IgG1', 'Fab and scFv on opposite Fc halves; the scFv arm carries C220S',
    kih1.knob, lcA, kih1.scfvLh),
  entry('fab-scfv-fc-igg4-kih', '1+1', 'Fab–scFv (VH–VL)–Fc KiH', 'IgG4', 'Fab and scFv on opposite Fc halves', kih4.knob, lcA, kih4.scfv),
  entry('fab-scfv-lh-fc-igg4-kih', '1+1', 'Fab–scFv (VL–VH)–Fc KiH', 'IgG4', 'Fab and scFv on opposite Fc halves', kih4.knob, lcA, kih4.scfvLh),
  entry('bite', '1+1', 'BiTE (VH–VL / VH–VL)', null, 'Two scFv modules on one chain', sfA + 'GGGGS' + sfB),
  entry('bite-lh-lh', '1+1', 'BiTE (VL–VH / VL–VH)', null, 'Two scFv modules on one chain', sfRevA + 'GGGGS' + sfRevB),
  entry('tandem-vhh-1-1', '1+1', 'Tandem VHH (1+1)', null, 'Two VHH modules on one chain', vhhA + linker15 + vhhC),
  entry('igg1-kih-crossmab-2-1', '2+1', 'IgG1 KiH CrossMab (2+1)', 'IgG1', 'Two conventional Fabs and one crossed Fab on a KiH Fc',
    kih1.knob, lcA, fabArm('IgG1', vhA) + linker10 + kih1.cross[0], lcA, kih1.cross[1]),
  entry('igg4-kih-crossmab-2-1', '2+1', 'IgG4 KiH CrossMab (2+1)', 'IgG4', 'Two conventional Fabs and one crossed Fab on a KiH Fc',
    kih4.knob, lcA, fabArm('IgG4', vhA) + linker10 + kih4.cross[0], lcA, kih4.cross[1]),
  entry('igg1-scfv-kih-2-1', '2+1', 'IgG1–scFv (VH–VL) KiH (2+1)', 'IgG1', 'Two Fab arms and one C-terminal scFv', fusedFc(kih1.knob, sfB), lcA, kih1.holeA, lcA),
  entry('igg1-scfv-lh-kih-2-1', '2+1', 'IgG1–scFv (VL–VH) KiH (2+1)', 'IgG1', 'Two Fab arms and one C-terminal scFv', fusedFc(kih1.knob, sfRevB), lcA, kih1.holeA, lcA),
  entry('igg4-scfv-kih-2-1', '2+1', 'IgG4–scFv (VH–VL) KiH (2+1)', 'IgG4', 'Two Fab arms and one C-terminal scFv', fusedFc(kih4.knob, sfB), lcA, kih4.holeA, lcA),
  entry('igg4-scfv-lh-kih-2-1', '2+1', 'IgG4–scFv (VL–VH) KiH (2+1)', 'IgG4', 'Two Fab arms and one C-terminal scFv', fusedFc(kih4.knob, sfRevB), lcA, kih4.holeA, lcA),
  entry('tandem-vhh-1-1-1', '1+1+1', 'Tandem VHH (1+1+1)', null, 'Three VHH modules on one chain', vhhA + linker15 + vhhB + linker15 + vhhC),
  entry('igg1-scfv-2-2', '2+2', 'IgG1–scFv (VH–VL, C-term)', 'IgG1', 'Two C-terminal scFv fusions', fusedFc(hc1, sfB), lcA, fusedFc(hc1, sfB), lcA),
  entry('igg1-scfv-lh-2-2', '2+2', 'IgG1–scFv (VL–VH, C-term)', 'IgG1', 'Two C-terminal scFv fusions', fusedFc(hc1, sfRevB), lcA, fusedFc(hc1, sfRevB), lcA),
  entry('igg4-scfv-2-2', '2+2', 'IgG4–scFv (VH–VL, C-term)', 'IgG4', 'Two C-terminal scFv fusions', fusedFc(hc4, sfB), lcA, fusedFc(hc4, sfB), lcA),
  entry('igg4-scfv-lh-2-2', '2+2', 'IgG4–scFv (VL–VH, C-term)', 'IgG4', 'Two C-terminal scFv fusions', fusedFc(hc4, sfRevB), lcA, fusedFc(hc4, sfRevB), lcA),
  entry('igg1-vhh-2-2', '2+2', 'IgG1–VHH (C-term)', 'IgG1', 'Two C-terminal VHH fusions', fusedFc(hc1, vhhC), lcA, fusedFc(hc1, vhhC), lcA),
  entry('igg4-vhh-2-2', '2+2', 'IgG4–VHH (C-term)', 'IgG4', 'Two C-terminal VHH fusions', fusedFc(hc4, vhhC), lcA, fusedFc(hc4, vhhC), lcA),
  entry('dvd-ig-igg1', '2+2', 'DVD-Ig', 'IgG1', 'Tandem variable domains on both heavy and both light chains', vhB + linker10 + hc1, vlB + linker10 + lcA, vhB + linker10 + hc1, vlB + linker10 + lcA),
  entry('dvd-ig-igg4', '2+2', 'DVD-Ig', 'IgG4', 'Tandem variable domains on both heavy and both light chains', vhB + linker10 + hc4, vlB + linker10 + lcA, vhB + linker10 + hc4, vlB + linker10 + lcA),
  entry('fab-igg1', 'blocks', 'Fab', 'IgG1', 'IgG1 Fab with upper hinge', fabArm('IgG1', vhA), lcA),
  entry('fab-igg4', 'blocks', 'Fab', 'IgG4', 'IgG4 Fab', fabArm('IgG4', vhA), lcA),
  entry('fab2-igg1', 'blocks', "F(ab')₂", 'IgG1', 'Two Fab arms retained through EU G236', fab2Arm('IgG1'), lcA, fab2Arm('IgG1'), lcA),
  entry('fab2-igg4', 'blocks', "F(ab')₂", 'IgG4', 'Two Fab arms retained through EU G236', fab2Arm('IgG4'), lcA, fab2Arm('IgG4'), lcA),
  entry('fc-igg1', 'blocks', 'Fc', 'IgG1', 'IgG1 hinge and Fc, C220S', fcNoC220, fcNoC220),
  entry('fc-igg4', 'blocks', 'Fc', 'IgG4', 'IgG4 hinge and Fc', igg4.fc, igg4.fc),
  entry('scfv', 'blocks', 'scFv (VH–VL)', null, 'Single-chain variable fragment', sfA),
  entry('scfv-lh', 'blocks', 'scFv (VL–VH)', null, 'Single-chain variable fragment', sfRevA),
] as const;
