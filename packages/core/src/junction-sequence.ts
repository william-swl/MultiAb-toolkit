import type { AbmlMolecule } from './abml-model.js';
import { newAbmlComment, adjustAbmlLength } from './abml-edit.js';
import { assembleChains } from './chain-sequences.js';
import { editPrefix, notes, replaceJunctionDomain, resetJunctionEdit, singleAA, source, validSeam } from './junction-annotations.js';
import type { JunctionEdit } from './junction-annotations.js';
export { getJunctionEdit } from './junction-annotations.js';
export type { JunctionEdit } from './junction-annotations.js';

function editable(m:AbmlMolecule,ci:number,i:number) {
  const chain=m.chains[ci], d=chain?.domains[i];
  if (!chain || !d || !validSeam(chain.domains[i-1],d) || m.sequences.some(r=>r.id===d.id && r.kind==='DSEQ')) return null;
  const segment=assembleChains(m)[ci]!.segments[i]!;
  if (!segment.sequence || (segment.origin !== 'aseq' && segment.origin !== 'reference') || segment.mutationWarnings.length) return null;
  // Observed junctions are evidence already in the sequence, not a blank site for another insertion.
  if (notes(d).some(n=>!n.startsWith(editPrefix))) return null;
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
  if ((edit.kind!=='insert' && edit.kind!=='substitute') || !singleAA.test(edit.residue)) throw Error('Enter exactly one standard amino acid');
  if (!editable(molecule,chainIndex,constantDomainIndex)) throw Error('Junction requires an adjacent unsplit VH/VL and a resolved CH1/CL baseline without conflicting evidence');
  const base=resetJunctionEdit(molecule,chainIndex,constantDomainIndex,d), cleaned=base.chains[chainIndex]!.domains[constantDomainIndex]!;
  const s=assembleChains(base)[chainIndex]!.segments[constantDomainIndex]!, seq=s.sequence!;
  if (edit.kind==='substitute' && seq[0]===edit.residue) return base;
  const value=`${editPrefix}${edit.kind}:${edit.residue}:${chain.domains[constantDomainIndex-1]!.type}:${d.type}:${source(s)}:${seq.length}:${seq.slice(0,8)}`;
  const seqEdit=edit.residue+seq.slice(edit.kind==='insert'?0:1);
  const target=s.origin==='aseq'?adjustAbmlLength(cleaned,seq.length,seqEdit.length):cleaned;
  return replaceJunctionDomain(base,chainIndex,constantDomainIndex,{...target,commentGroups:[...target.commentGroups,[newAbmlComment('NOTE',value)]]},s.origin==='aseq'?seqEdit:undefined);
}
