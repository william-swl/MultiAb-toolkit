import { setDomainMetadata } from './project-domain-metadata.js';
import type { AbmlMolecule } from './abml-model.js';
import { adjustAbmlLength } from './abml-edit.js';
import { assembleChains } from './chain-sequences.js';
import { getJunctionEdit, replaceJunctionDomain, resetJunctionEdit, junctionResidues, junctionSpan, source, validSeam } from './junction-annotations.js';
import { crossMabDetails, residueDisulfideDetails } from './crossmab.js';
import type { CrossMabArm, DisulfideEndpoint, StructureAnnotations } from './crossmab.js';
import type { JunctionEdit } from './junction-annotations.js';
export { getJunctionEdit } from './junction-annotations.js';
export type { JunctionEdit } from './junction-annotations.js';

function editable(m:AbmlMolecule,ci:number,i:number) {
  const chain=m.chains[ci], d=chain?.domains[i];
  if (!chain || !d || !validSeam(chain.domains[i-1],d) || m.sequences.some(r=>r.id===d.id && r.kind==='DSEQ')) return null;
  const segment=assembleChains(m)[ci]!.segments[i]!;
  if (!segment.sequence || (segment.origin !== 'aseq' && segment.origin !== 'reference') || segment.mutationWarnings.length) return null;
  // Observed junctions are evidence already in the sequence, not a blank site for another insertion.
  if (d.metadata?.observedJunction) return null;
  return segment;
}
export function canEditJunction(molecule:AbmlMolecule,chainIndex:number,constantDomainIndex:number):boolean {
  return !!editable(molecule,chainIndex,constantDomainIndex);
}
/** A reference is projected, while a supplied ASEQ is updated in-place in the new molecule
 * and its baseline is recorded for reversal. Imported observations never write residues. */
export function applyJunctionEdit(molecule:AbmlMolecule,chainIndex:number,constantDomainIndex:number,edit:JunctionEdit|null):AbmlMolecule {
  const chain=molecule.chains[chainIndex], d=chain?.domains[constantDomainIndex];
  if (!chain || !d) throw Error('Unknown junction target');
  if (!edit) return resetJunctionEdit(molecule,chainIndex,constantDomainIndex,d);
  if (edit.kind === 'delete' ? edit.count !== 1 && edit.count !== 2 : !junctionResidues.test(edit.residue)) {
    throw Error('Enter one or two standard amino acids.');
  }
  if (!editable(molecule,chainIndex,constantDomainIndex)) throw Error('Junction requires an adjacent unsplit VH/VL and a resolved CH1/CL baseline without conflicting evidence');
  const base=resetJunctionEdit(molecule,chainIndex,constantDomainIndex,d), cleaned=base.chains[chainIndex]!.domains[constantDomainIndex]!;
  const s=assembleChains(base)[chainIndex]!.segments[constantDomainIndex]!, seq=s.sequence!;
  const { removed, added } = junctionSpan(edit);
  const seqEdit = added + seq.slice(removed);
  if (removed > seq.length || !seqEdit) throw Error('The edit would remove the entire constant domain.');
  if (seqEdit === seq) return base;
  const target = s.origin === 'aseq' ? adjustAbmlLength(cleaned, seq.length, seqEdit.length) : cleaned;
  const v = chain.domains[constantDomainIndex - 1]?.type;
  const c = d.type;
  const baseline = source(s);
  if ((v !== 'VH' && v !== 'VL') || (c !== 'CH1' && c !== 'CL') || !baseline) throw Error('Junction baseline is unresolved');
  return replaceJunctionDomain(base, chainIndex, constantDomainIndex,
    setDomainMetadata(target, { junctionEdit: { edit, v, c, source: baseline, size: seq.length, prefix: seq.slice(0, 8) } }),
    s.origin === 'aseq' ? seqEdit : undefined);
}

export function junctionPosition(before: JunctionEdit | null, after: JunctionEdit | null, position: number): number | undefined {
  const oldSpan = junctionSpan(before);
  const newSpan = junctionSpan(after);
  if ((before?.kind === 'insert' && position <= oldSpan.added.length)) {
    return after?.kind === 'insert' && oldSpan.added[position - 1] === newSpan.added[position - 1] ? position : undefined;
  }
  const baseline = position + oldSpan.removed - oldSpan.added.length;
  if (after?.kind === 'delete' && baseline <= newSpan.removed) return undefined;
  return baseline + newSpan.added.length - newSpan.removed;
}

/** Carry residue-backed bonds through a managed change at the start of a constant domain. */
export function rebaseJunctionStructure(before: AbmlMolecule, after: AbmlMolecule, annotations: StructureAnnotations | undefined,
  chain: number, index: number): StructureAnnotations | undefined {
  const oldDomain = before.chains[chain]?.domains[index];
  const newDomain = after.chains[chain]?.domains[index];
  if (!annotations || !oldDomain || !newDomain || oldDomain.id === undefined) return annotations;
  const id = oldDomain.id;
  const oldSequence = before.sequences.find(record => record.kind === 'ASEQ' && record.id === id)?.value;
  const newSequence = after.sequences.find(record => record.kind === 'ASEQ' && record.id === id)?.value;
  const position = (site: number) => junctionPosition(getJunctionEdit(oldDomain), getJunctionEdit(newDomain), site);
  const arms = crossMabDetails(before, annotations).flatMap(({ arm }): CrossMabArm[] => {
    const key = arm.ch1 === id ? 'ch1' : arm.cl === id ? 'cl' : undefined;
    if (!key || !newSequence) return [arm];
    const oldSite = arm.endpoints?.[key] ?? (arm.bond !== 'unknown' ? oldSequence?.length : undefined);
    const site = oldSite === undefined ? undefined : position(oldSite);
    if (oldSite !== undefined && (site === undefined || newSequence[site - 1] !== 'C')) return [];
    const endpoints = arm.endpoints ?? { ch1: arm.ch1Sequence.length, cl: arm.clSequence.length };
    return [{ ...arm, ...(key === 'ch1' ? { ch1Sequence: newSequence } : { clSequence: newSequence }),
      ...(site === undefined ? {} : { endpoints: { ...endpoints, [key]: site } }) }];
  });
  const starts = new Map<number, number>();
  for (const { segments } of assembleChains(after)) {
    let offset: number | null = 0;
    for (const segment of segments) {
      if (offset !== null && segment.domain.id !== undefined) starts.set(segment.domain.id, offset);
      offset = offset === null || segment.length === null ? null : offset + segment.length;
    }
  }
  const rebase = (site: DisulfideEndpoint): DisulfideEndpoint | undefined => {
    const start = starts.get(site.domainId);
    const changed = site.domainId === id && oldSequence === site.sequence;
    const updatedPosition = changed ? position(site.position) : site.position;
    const sequence = changed ? newSequence : site.sequence;
    if (start === undefined || updatedPosition === undefined || !sequence || sequence[updatedPosition - 1] !== 'C') return undefined;
    return { ...site, position: updatedPosition, sequence, chainPosition: start + updatedPosition };
  };
  const disulfides = residueDisulfideDetails(before, annotations).flatMap(({ bond }) => {
    const left = rebase(bond.left);
    const right = rebase(bond.right);
    return left && right ? [{ ...bond, left, right }] : [];
  });
  return { version: 1, arms, ...(disulfides.length ? { disulfides } : {}) };
}
