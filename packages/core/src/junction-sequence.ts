import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { newAbmlComment } from './abml-edit.js';
import { assembleChains, type ChainSequenceSegment } from './chain-sequences.js';

export interface JunctionEdit { readonly kind: 'insert' | 'substitute'; readonly residue: string }
const ns = '@MultiAb:junction=';
const editPrefix = `${ns}edit:v1:`;
const observedPrefix = `${ns}observed:v1:`;
const singleAA = /^[ACDEFGHIKLMNPQRSTVWY]$/;
function notes(d: AbmlDomain) {
  return d.commentGroups.flat().filter(c => c.key === 'NOTE' && c.value.trim().startsWith(ns)).map(c => c.value.trim());
}
function readEdit(note: string) {
  const [kind, residue, v, c, source, size, prefix, ...rest] = note.slice(editPrefix.length).split(':');
  if (!note.startsWith(editPrefix) || (kind !== 'insert' && kind !== 'substitute') || !residue || !singleAA.test(residue)
    || (v !== 'VH' && v !== 'VL') || (c !== 'CH1' && c !== 'CL') || !source || !size || !/^[1-9]\d*$/.test(size) || !prefix || !/^[A-Z]{1,8}$/.test(prefix) || rest.length) return null;
  return { kind, residue, v, c, source, size:Number(size), prefix } as const;
}
export function getJunctionEdit(domain: AbmlDomain): JunctionEdit | null {
  const values = notes(domain).filter(s => s.startsWith(editPrefix));
  const edit = values.length === 1 ? readEdit(values[0]!) : null;
  return edit && { kind:edit.kind, residue:edit.residue };
}
function validSeam(v:AbmlDomain|undefined,c:AbmlDomain) {
  return !!v && (v.type === 'VH' || v.type === 'VL') && (c.type === 'CH1' || c.type === 'CL') && v.split === undefined && c.split === undefined;
}
function source(s:ChainSequenceSegment) {return s.origin === 'aseq' ? 'ASEQ' : s.accession;}
function replace(m:AbmlMolecule,chainIndex:number,index:number,d:AbmlDomain,aseq?:string):AbmlMolecule {
  return {...m,sequences:aseq===undefined?m.sequences:m.sequences.map(s=>s.kind==='ASEQ' && s.id===d.id?{...s,value:aseq}:s),chains:m.chains.map((c,i) => i===chainIndex ? {...c,domains:c.domains.map((old,j) => j===index ? d : old)} : c)};
}
function clean(d:AbmlDomain) {
  return {...d,commentGroups:d.commentGroups.map(group=>group.filter(c=>!(c.key==='NOTE' && c.value.trim().startsWith(editPrefix)))).filter(group=>group.length)};
}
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
function adjustLength(d:AbmlDomain,oldSize:number,newSize:number):AbmlDomain {
  const lengths=d.commentGroups.flat().filter(c=>c.key==='LENGTH');
  if(lengths.length===0) return d;
  if(lengths.length!==1 || !/^\d+$/.test(lengths[0]!.value.trim()) || Number(lengths[0]!.value)!==oldSize) throw Error('Resolve conflicting LENGTH before editing this junction');
  return {...d,commentGroups:d.commentGroups.map(g=>g.map(c=>c.key==='LENGTH'?{...c,value:String(newSize)}:c))};
}
function reset(m:AbmlMolecule,ci:number,i:number,d:AbmlDomain):AbmlMolecule {
  const managed=notes(d).filter(n=>n.startsWith(editPrefix));
  if(!managed.length) return m;
  const e=managed.length===1?readEdit(managed[0]!):null;
  if(!e) throw Error('Cannot establish junction edit ownership');
  let result:AbmlDomain=clean(d);
  if(!e.source.startsWith('ASEQ')) return replace(m,ci,i,result);
  const records=m.sequences.filter(s=>s.kind==='ASEQ' && d.id===s.id);
  if(records.length!==1 || m.chains.flatMap(c=>c.domains).filter(x=>x.id===d.id).length!==1 || m.sequences.some(s=>s.kind==='DSEQ' && s.id===d.id)) throw Error('Cannot restore junction: ambiguous source or conflicting DSEQ');
  const seq=records[0]!.value, insert=e.kind==='insert';
  if(seq.length!==e.size+Number(insert) || !seq.startsWith(e.residue+e.prefix.slice(insert?0:1))) throw Error('Source residues no longer match the managed junction; manual review required');
  const restored=(insert?'':e.prefix[0]!)+seq.slice(1);
  result=adjustLength(result,seq.length,restored.length);
  return replace(m,ci,i,result,restored);
}
/** A reference is projected, while a supplied ASEQ is updated in-place in the new molecule
 * and its baseline is recorded for reversal. Imported observations never write residues. */
export function applyJunctionEdit(molecule:AbmlMolecule,chainIndex:number,constantDomainIndex:number,edit:JunctionEdit|null):AbmlMolecule {
  const chain=molecule.chains[chainIndex], d=chain?.domains[constantDomainIndex];
  if (!chain || !d) throw Error('Unknown junction target');
  if (!edit) return reset(molecule,chainIndex,constantDomainIndex,d);
  if ((edit.kind!=='insert' && edit.kind!=='substitute') || !singleAA.test(edit.residue)) throw Error('Enter exactly one standard amino acid');
  if (!editable(molecule,chainIndex,constantDomainIndex)) throw Error('Junction requires an adjacent unsplit VH/VL and a resolved CH1/CL baseline without conflicting evidence');
  const base=reset(molecule,chainIndex,constantDomainIndex,d), cleaned=base.chains[chainIndex]!.domains[constantDomainIndex]!;
  const s=assembleChains(base)[chainIndex]!.segments[constantDomainIndex]!, seq=s.sequence!;
  if (edit.kind==='substitute' && seq[0]===edit.residue) return base;
  const value=`${editPrefix}${edit.kind}:${edit.residue}:${chain.domains[constantDomainIndex-1]!.type}:${d.type}:${source(s)}:${seq.length}:${seq.slice(0,8)}`;
  const seqEdit=edit.residue+seq.slice(edit.kind==='insert'?0:1);
  const target=s.origin==='aseq'?adjustLength(cleaned,seq.length,seqEdit.length):cleaned;
  return replace(base,chainIndex,constantDomainIndex,{...target,commentGroups:[...target.commentGroups,[newAbmlComment('NOTE',value)]]},s.origin==='aseq'?seqEdit:undefined);
}

/** The service already includes observed residues in the constant ASEQ. Only an edit note
 * may change a sequence here. A stale edit never migrates silently to a different source. */
export function projectJunction(v:AbmlDomain|undefined,s:ChainSequenceSegment):ChainSequenceSegment {
  const annotations=notes(s.domain); if(!annotations.length) return s;
  const [note]=annotations;
  const bad=(reason:string):ChainSequenceSegment=>({...s,sequence:annotations.some(n=>n.startsWith(editPrefix))?null:s.sequence,
    length:annotations.some(n=>n.startsWith(editPrefix))?null:s.length,mutationWarnings:[...s.mutationWarnings,reason]});
  if(annotations.length!==1 || !note || !validSeam(v,s.domain) || !s.sequence) return bad('Unresolved junction: ambiguous annotations, baseline or domain adjacency');
  const delta=(from:string,to:string,origin:'observed'|'engineered')=>({junction:true as const,index:0,eu:null,from,to,presetId:null,category:'other' as const,origin});
  if(note.startsWith(observedPrefix)) {
    const [op,from,to,...rest]=note.slice(observedPrefix.length).split(':');
    if(s.origin!=='aseq' || !from || !to || !singleAA.test(to) || s.sequence[0]!==to || rest.length ||
      !(op==='insert' && from==='-' || op==='substitute' && singleAA.test(from) && from!==to)) return bad('Observed junction does not match the supplied ASEQ');
    return {...s,changes:[...s.changes,delta(from==='-'?'':from,to,'observed')]};
  }
  const e=readEdit(note);
  if(!e || e.v!==v!.type || e.c!==s.domain.type || e.source!==source(s)) return bad('Junction edit no longer matches its source or adjacent domains');
  const insert=e.kind==='insert', supplied=s.origin==='aseq';
  const expectedPrefix=supplied?e.residue+e.prefix.slice(insert?0:1):e.prefix;
  if(s.sequence.length!==e.size+Number(supplied&&insert) || !s.sequence.startsWith(expectedPrefix)) return bad('Junction edit no longer matches its baseline; review before exporting');
  const sequence=supplied?s.sequence:e.residue+s.sequence.slice(insert?0:1);
  return {...s, sequence, length:sequence.length, changes:[delta(insert?'':e.prefix[0]!,e.residue,'engineered'),...s.changes.filter(c=>c.index!==0)]};
}
