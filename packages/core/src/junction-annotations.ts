import { setDomainMetadata } from './project-domain-metadata.js';
import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { adjustAbmlLength } from './abml-edit.js';
import type { ChainSequenceSegment } from './chain-sequences.js';
import type { FcResidueChange } from './fc-sequence.js';

export type JunctionEdit = { readonly kind: 'insert' | 'substitute'; readonly residue: string }
  | { readonly kind: 'delete'; readonly count: 1 | 2 };

export function junctionSpan(edit: JunctionEdit | null): { removed: number; added: string } {
  if (!edit) return { removed: 0, added: '' };
  if (edit.kind === 'delete') return { removed: edit.count, added: '' };
  return { removed: edit.kind === 'substitute' ? edit.residue.length : 0, added: edit.residue };
}
export function observedLinkerChange(variable: AbmlDomain | undefined, linker: AbmlDomain | undefined,
  constant: AbmlDomain | undefined, linkerSequence: string | null | undefined): FcResidueChange | undefined {
  if (!constant || !validSeam(variable, constant) || linker?.type !== 'L' || linker.split !== undefined) return undefined;
  const observation = constant.metadata?.observedJunction;
  if (observation?.placement !== 'linker' || constant.metadata?.junctionEdit || linkerSequence !== observation.observed) return undefined;
  return { junction: true, index: 0, eu: null, from: observation.reference, to: observation.observed, presetId: null, category: 'other', origin: 'observed' };
}
export const junctionResidues = /^[ACDEFGHIKLMNPQRSTVWY]{1,2}$/;
export function getJunctionEdit(domain: AbmlDomain): JunctionEdit | null {
  return domain.metadata?.junctionEdit?.edit ?? null;
}
export function validSeam(v:AbmlDomain|undefined,c:AbmlDomain): boolean {
  return !!v && (v.type === 'VH' || v.type === 'VL') && (c.type === 'CH1' || c.type === 'CL') && v.split === undefined && c.split === undefined;
}
export function source(s:ChainSequenceSegment): string | undefined {return s.origin === 'aseq' ? 'ASEQ' : s.accession;}
export function replaceJunctionDomain(m:AbmlMolecule,chainIndex:number,index:number,d:AbmlDomain,aseq?:string):AbmlMolecule {
  return {...m,sequences:aseq===undefined?m.sequences:m.sequences.map(s=>s.kind==='ASEQ' && s.id===d.id?{...s,value:aseq}:s),chains:m.chains.map((c,i) => i===chainIndex ? {...c,domains:c.domains.map((old,j) => j===index ? d : old)} : c)};
}
export function resetJunctionEdit(m:AbmlMolecule,ci:number,i:number,d:AbmlDomain):AbmlMolecule {
  const e = d.metadata?.junctionEdit;
  if (!e) return m;
  if (d.metadata?.observedJunction || junctionSpan(e.edit).removed > e.prefix.length) throw Error('Cannot establish junction edit ownership');
  let result = setDomainMetadata(d, { junctionEdit: undefined });
  if(!e.source.startsWith('ASEQ')) return replaceJunctionDomain(m,ci,i,result);
  const records=m.sequences.filter(s=>s.kind==='ASEQ' && d.id===s.id);
  if(records.length!==1 || m.chains.flatMap(c=>c.domains).filter(x=>x.id===d.id).length!==1 || m.sequences.some(s=>s.kind==='DSEQ' && s.id===d.id)) throw Error('Cannot restore junction: ambiguous source or conflicting DSEQ');
  const seq = records[0]!.value;
  const { removed, added } = junctionSpan(e.edit);
  if (seq.length !== e.size + added.length - removed || !seq.startsWith(added + e.prefix.slice(removed))) {
    throw Error('Source residues no longer match the managed junction; manual review required');
  }
  const restored = e.prefix.slice(0, removed) + seq.slice(added.length);
  result=adjustAbmlLength(result,seq.length,restored.length);
  return replaceJunctionDomain(m,ci,i,result,restored);
}

/** The service already includes observed residues in the constant ASEQ. Only an edit note
 * may change a sequence here. A stale edit never migrates silently to a different source. */
export function projectJunction(v: AbmlDomain | undefined, s: ChainSequenceSegment,
  prior?: ChainSequenceSegment, priorVariable?: AbmlDomain): ChainSequenceSegment {
  const e = s.domain.metadata?.junctionEdit;
  const observation = s.domain.metadata?.observedJunction;
  if (!e && !observation) return s;
  const bad = (reason: string): ChainSequenceSegment => ({ ...s, sequence: e ? null : s.sequence,
    length: e ? null : s.length, mutationWarnings: [...s.mutationWarnings, reason] });
  const delta = (from: string, to: string, origin: 'observed' | 'engineered') =>
    ({ junction: true as const, index: 0, eu: null, from, to, presetId: null, category: 'other' as const, origin });
  if (e && observation) return bad('Unresolved junction: conflicting edit and observation');
  if (observation?.placement === 'linker') {
    return s.origin === 'aseq' && observedLinkerChange(priorVariable, v, s.domain, prior?.origin === 'aseq' ? prior.sequence : undefined)
      ? s : bad('Observed junction does not match the adjacent Linker ASEQ');
  }
  if (!validSeam(v, s.domain) || !s.sequence) return bad('Unresolved junction: missing baseline or domain adjacency');
  if (observation) {
    if (s.origin !== 'aseq' || !s.sequence.startsWith(observation.observed)) return bad('Observed junction does not match the supplied ASEQ');
    return { ...s, changes: [...s.changes, delta(observation.reference, observation.observed, 'observed')] };
  }
  if (!e || e.v !== v!.type || e.c !== s.domain.type || e.source !== source(s) || junctionSpan(e.edit).removed > e.prefix.length) {
    return bad('Junction edit no longer matches its source or adjacent domains');
  }
  const { removed, added } = junctionSpan(e.edit);
  const supplied = s.origin === 'aseq';
  const expectedPrefix = supplied ? added + e.prefix.slice(removed) : e.prefix;
  if (s.sequence.length !== e.size + (supplied ? added.length - removed : 0) || !s.sequence.startsWith(expectedPrefix)) {
    return bad('Junction edit no longer matches its baseline; review before exporting');
  }
  const sequence = supplied ? s.sequence : added + s.sequence.slice(removed);
  const shift = added.length - removed;
  return { ...s, sequence, length: sequence.length, changes: [delta(e.prefix.slice(0, removed), added, 'engineered'),
    ...s.changes.filter(change => change.index >= (supplied ? added.length : removed))
      .map(change => supplied ? change : { ...change, index: change.index + shift })] };
}
