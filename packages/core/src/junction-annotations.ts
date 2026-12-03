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
const ns = '@MultiAb:junction=';
export const editPrefix = `${ns}edit:v1:`;
const observedPrefix = `${ns}observed:v1:`;
const observedLinkerPrefix = `${ns}observed:v2:`;

export function observedLinkerChange(variable: AbmlDomain | undefined, linker: AbmlDomain | undefined,
  constant: AbmlDomain | undefined, linkerSequence: string | null | undefined): FcResidueChange | undefined {
  if (!constant || !validSeam(variable, constant) || linker?.type !== 'L' || linker.split !== undefined) return undefined;
  const annotations = notes(constant);
  const note = annotations.length === 1 ? annotations[0] : undefined;
  if (!note?.startsWith(observedLinkerPrefix)) return undefined;
  const [op, from, to, ...rest] = note.slice(observedLinkerPrefix.length).split(':');
  if (!from || !to || !junctionResidues.test(to) || linkerSequence !== to || rest.length ||
      !(op === 'insert' && from === '-' || op === 'substitute' && junctionResidues.test(from) && from.length === to.length && from !== to)) return undefined;
  return { junction: true, index: 0, eu: null, from: from === '-' ? '' : from, to, presetId: null, category: 'other', origin: 'observed' };
}
export const junctionResidues = /^[ACDEFGHIKLMNPQRSTVWY]{1,2}$/;
export function notes(d: AbmlDomain): string[] {
  return d.commentGroups.flat().filter(c => c.key === 'NOTE' && c.value.trim().startsWith(ns)).map(c => c.value.trim());
}
function readEdit(note: string) {
  const [kind, residue, v, c, source, size, prefix, ...rest] = note.slice(editPrefix.length).split(':');
  if (!note.startsWith(editPrefix) || !residue || (v !== 'VH' && v !== 'VL') || (c !== 'CH1' && c !== 'CL')
    || !source || !size || !/^[1-9]\d*$/.test(size) || !prefix || !/^[A-Z]{1,8}$/.test(prefix) || rest.length) return null;
  const edit: JunctionEdit | undefined = kind === 'delete' && (residue === '1' || residue === '2')
    ? { kind, count: residue === '1' ? 1 : 2 }
    : (kind === 'insert' || kind === 'substitute') && junctionResidues.test(residue) ? { kind, residue } : undefined;
  if (!edit || junctionSpan(edit).removed > prefix.length) return null;
  return { edit, v, c, source, size: Number(size), prefix };
}
export function getJunctionEdit(domain: AbmlDomain): JunctionEdit | null {
  const values = notes(domain).filter(s => s.startsWith(editPrefix));
  return values.length === 1 ? readEdit(values[0]!)?.edit ?? null : null;
}
export function validSeam(v:AbmlDomain|undefined,c:AbmlDomain): boolean {
  return !!v && (v.type === 'VH' || v.type === 'VL') && (c.type === 'CH1' || c.type === 'CL') && v.split === undefined && c.split === undefined;
}
export function source(s:ChainSequenceSegment): string | undefined {return s.origin === 'aseq' ? 'ASEQ' : s.accession;}
export function replaceJunctionDomain(m:AbmlMolecule,chainIndex:number,index:number,d:AbmlDomain,aseq?:string):AbmlMolecule {
  return {...m,sequences:aseq===undefined?m.sequences:m.sequences.map(s=>s.kind==='ASEQ' && s.id===d.id?{...s,value:aseq}:s),chains:m.chains.map((c,i) => i===chainIndex ? {...c,domains:c.domains.map((old,j) => j===index ? d : old)} : c)};
}
function clean(d:AbmlDomain) {
  return {...d,commentGroups:d.commentGroups.map(group=>group.filter(c=>!(c.key==='NOTE' && c.value.trim().startsWith(editPrefix)))).filter(group=>group.length)};
}

export function resetJunctionEdit(m:AbmlMolecule,ci:number,i:number,d:AbmlDomain):AbmlMolecule {
  const managed=notes(d).filter(n=>n.startsWith(editPrefix));
  if(!managed.length) return m;
  const e=managed.length===1?readEdit(managed[0]!):null;
  if(!e) throw Error('Cannot establish junction edit ownership');
  let result:AbmlDomain=clean(d);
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
  const annotations=notes(s.domain); if(!annotations.length) return s;
  const [note]=annotations;
  const bad=(reason:string):ChainSequenceSegment=>({...s,sequence:annotations.some(n=>n.startsWith(editPrefix))?null:s.sequence,
    length:annotations.some(n=>n.startsWith(editPrefix))?null:s.length,mutationWarnings:[...s.mutationWarnings,reason]});
  if (annotations.length === 1 && note?.startsWith(observedLinkerPrefix)) {
    return s.origin === 'aseq' && observedLinkerChange(priorVariable, v, s.domain, prior?.origin === 'aseq' ? prior.sequence : undefined)
      ? s : bad('Observed junction does not match the adjacent Linker ASEQ');
  }
  if(annotations.length!==1 || !note || !validSeam(v,s.domain) || !s.sequence) return bad('Unresolved junction: ambiguous annotations, baseline or domain adjacency');
  const delta=(from:string,to:string,origin:'observed'|'engineered')=>({junction:true as const,index:0,eu:null,from,to,presetId:null,category:'other' as const,origin});
  if(note.startsWith(observedPrefix)) {
    const [op,from,to,...rest]=note.slice(observedPrefix.length).split(':');
    if(s.origin!=='aseq' || !from || !to || !junctionResidues.test(to) || !s.sequence.startsWith(to) || rest.length ||
      !(op==='insert' && from==='-' || op==='substitute' && junctionResidues.test(from) && from!==to)) return bad('Observed junction does not match the supplied ASEQ');
    return {...s,changes:[...s.changes,delta(from==='-'?'':from,to,'observed')]};
  }
  const e=readEdit(note);
  if(!e || e.v!==v!.type || e.c!==s.domain.type || e.source!==source(s)) return bad('Junction edit no longer matches its source or adjacent domains');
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
