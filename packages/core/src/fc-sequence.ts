import type { AbmlDomain, AbmlMolecule } from './abml-model.js';
import { applyJunctionEdit, getJunctionEdit } from './junction-sequence.js';
import { adjustAbmlLength, newAbmlComment } from './abml-edit.js';
import { ABML_PRESETS, hasAbmlPreset, setAbmlPreset } from './abml-presets.js';
import { getDomainSubclass, setDomainSubclass } from './chain-sequences.js';
import { HEAVY_REFERENCES, HUMAN_SUBCLASSES } from './sequence-references.js';
import type { HumanSubclass } from './sequence-references.js';

export type FcCategory = 'disulfide' | 'fcrn' | 'effector' | 'other';
export interface FcResidueChange {
  readonly junction?: true;
  readonly index: number; readonly eu: number | null; readonly from: string; readonly to: string;
  readonly presetId: string | null; readonly category: FcCategory; readonly origin: 'engineered' | 'observed';
}
type Kind = 'CH2' | 'CH3' | 'H';
const isFc = (kind: string): kind is Kind => kind === 'CH2' || kind === 'CH3' || kind === 'H';
function rule(id:string, kind:Kind, category:FcCategory, ...changes:string[]) {
  return { id, kind, category, sites: changes.map(s => {
    const deletion = s.endsWith('del');
    return { from: s[0]!, eu: Number(s.slice(1, deletion ? -3 : -1)), to: deletion ? '' : s.at(-1)! };
  }) };
}
// Reference-relative signatures and offsets mirror apps/sequence_service/eu_numbering.py.
// S228P stabilizes the IgG4 hinge, not a new Cys; KiH/Protein A are not FcRn/effector edits.
const rules = [rule('YTE','CH2','fcrn','M252Y','S254T','T256E'), rule('LS','CH3','fcrn','M428L','N434S'),
  rule('LALAPG','CH2','effector','L234A','L235A','P329G'), rule('LALA','CH2','effector','L234A','L235A'),
  rule('N297A','CH2','effector','N297A'), rule('N297G','CH2','effector','N297G'),
  rule('N297Q','CH2','effector','N297Q'), rule('P329G','CH2','effector','P329G'),
  rule('FALA','CH2','effector','F234A','L235A'), rule('K447del','CH3','other','K447del'), rule('RF','CH3','other','H435R','Y436F'),
  rule('KIH-knob','CH3','other','T366W'), rule('KIH-hole','CH3','other','T366S','L368A','Y407V'), rule('S228P','H','disulfide','S228P')];
type Rule = typeof rules[number];
const hinge4 = [216,217,218,219,220,224,225,226,227,228,229,230,231];
function euAt(kind:Kind, sc:HumanSubclass, i:number) {
  if (kind === 'H') return sc === 'IgG4' ? hinge4[i]! : 216+i;
  return (kind === 'CH2' ? 232 : sc === 'IgG4' ? 341 : 342)+i;
}
function coordinates(r:Rule, sc:HumanSubclass) {
  const ref = HEAVY_REFERENCES[sc][r.kind].sequence;
  const positions = Array.from(ref, (_,i) => euAt(r.kind,sc,i));
  const indexes = r.sites.map(s => positions.indexOf(s.eu));
  return indexes.every((i,j) => ref[i] === r.sites[j]!.from && (r.sites[j]!.to !== '' || i === ref.length - 1)) ? indexes : null;
}
// Conservatively accept only high identity and an unambiguously substitution-only global
// alignment. Equal lengths alone are not sufficient (compensating insertions/deletions).
export function hasUnambiguousReferenceCoordinates(ref:string, seq:string, kind:Kind|'CH1'|'CL'):boolean {
  if (seq === ref) return true;
  // Common clipped secreted CH3 terminus: optionally omit terminal K or GK, not internal gaps.
  if (kind === 'CH3' && ref.endsWith('GK') && (seq.length === ref.length-1 || seq.length === ref.length-2)) ref = ref.slice(0,seq.length);
  if (seq.length !== ref.length || !/^[ACDEFGHIKLMNPQRSTVWY]+$/.test(seq)) return false;
  const differences = Array.from(seq).filter((aa,i) => aa !== ref[i]).length;
  if (differences > Math.max(1,Math.floor(ref.length*0.1))) return false;
  if (differences <= 1) return true;
  // Min-cost Levenshtein path; track whether ANY optimum involves a gap.
  let prev = Array.from({length:seq.length+1},(_,i) => i), prevGap = prev.map(n => n !== 0);
  for (let i=1; i<=ref.length; i++) {
    const row = [i], gaps = [true];
    for (let j=1; j<=seq.length; j++) {
      const diag = prev[j-1]! + Number(ref[i-1] !== seq[j-1]);
      const gap = Math.min(prev[j]!,row[j-1]!)+1;
      row.push(Math.min(diag,gap)); gaps.push(gap <= diag || prevGap[j-1]!);
    }
    prev=row; prevGap=gaps;
  }
  return !prevGap[seq.length];
}
const prefix = '@MultiAb:fcEdit:v1:';
interface Mark { rule:Rule; sc:HumanSubclass; mode:'aseq'|'ref'; owned:number[]; annotation:boolean; raw:string }
function marks(d:AbmlDomain) {
  const list:Mark[] = []; let invalid=false;
  for (const c of d.commentGroups.flat()) {
    if (c.key !== 'NOTE' || !c.value.trim().startsWith('@MultiAb:fcEdit:')) continue;
    const raw=c.value.trim(); const [subclass,id,mode,bits,ann,...extra] = raw.slice(prefix.length).split(':');
    const sc=HUMAN_SUBCLASSES.find(value => value===subclass);
    const r=rules.find(r => r.id === id && r.kind === d.type);
    if (!raw.startsWith(prefix) || extra.length || !sc || !r || !coordinates(r,sc)
      || (mode!=='aseq' && mode!=='ref') || (ann!=='0' && ann!=='1') || !bits || !/^[01]+$/.test(bits) || bits.length!==r.sites.length
      || ((mode==='ref' || r.id==='K447del') && bits.includes('0')) || list.some(m => m.rule.id===id)) {invalid=true; continue;}
    list.push({rule:r,sc,mode,owned:Array.from(bits).flatMap((b,i)=>b==='1'?[i]:[]),annotation:ann==='1',raw});
  }
  return { list, invalid };
}
export function hasFcPresetEdit(d:AbmlDomain, presetId:string):boolean {
  const m=marks(d); return !m.invalid && m.list.some(x=>x.rule.id===presetId);
}
export function inspectFcSequence(d:AbmlDomain, sequence:string, supplied:boolean, terminal = true):{sequence:string;changes:FcResidueChange[];mutationWarnings:string[]} {
  const result = { sequence, changes:[] as FcResidueChange[], mutationWarnings:[] as string[] };
  const sc=getDomainSubclass(d), kind=d.type; const {list,invalid}=marks(d);
  if (invalid) result.mutationWarnings.push('Unrecognized or duplicate Fc edit metadata; no changes projected.');
  if (!isFc(kind) || !sc || d.split!==undefined || invalid) return result;
  const ref=HEAVY_REFERENCES[sc][kind].sequence;
  if (!hasUnambiguousReferenceCoordinates(ref,sequence,kind)) {result.mutationWarnings.push('ASEQ does not map unambiguously to the selected EU reference.'); return result;}
  const chars=Array.from(sequence), applied=new Map<number,Rule>(), reserved=new Set<number>();
  for (const m of list) {
    const coords=coordinates(m.rule,sc);
    if ((m.rule.id==='K447del' && !terminal) || m.sc!==sc || m.mode!==(supplied?'aseq':'ref') || !coords || coords.some((i,j)=>reserved.has(i) || (chars[i] ?? '') !== (supplied?m.rule.sites[j]!.to:m.rule.sites[j]!.from))) {
      result.mutationWarnings.push(`Stale or conflicting ${m.rule.id} ownership; no changes projected.`); return result;
    }
    coords.forEach((i,j)=>{reserved.add(i); if(!supplied) chars[i]=m.rule.sites[j]!.to; if(m.owned.includes(j)) applied.set(i,m.rule);});
  }
  result.sequence=chars.join('');
  const observed=new Map<number,Rule>();
  for (const r of rules.filter(r=>r.kind===kind)) {
    const coords=coordinates(r,sc);
    if (r.id !== 'K447del' && coords?.every((i,j)=>chars[i]===r.sites[j]!.to)) for (const i of coords) if(!observed.has(i)) observed.set(i,r);
  }
  chars.forEach((to,index)=>{const from=ref[index]!; if(from===to) return;
    const r=applied.get(index)??observed.get(index);
    result.changes.push({index,eu:euAt(kind,sc,index),from,to,category:r?.category??'other',presetId:r?.id??null,origin:applied.has(index)?'engineered':'observed'});
  });
  if (applied.get(ref.length - 1)?.id === 'K447del' && supplied) {
    result.changes.push({index:ref.length - 1,eu:447,from:'K',to:'',category:'other',presetId:'K447del',origin:'engineered'});
  }
  return result;
}
function replace(m:AbmlMolecule,chain:number,index:number,d:AbmlDomain,aseq?:string):AbmlMolecule {
  return {...m,chains:m.chains.map((c,i)=>i!==chain?c:{...c,domains:c.domains.map((old,j)=>j===index?d:old)}),
    sequences:aseq===undefined ? m.sequences : m.sequences.map(s=>s.id===d.id && s.kind==='ASEQ'?{...s,value:aseq}:s)};
}
function withoutMark(d:AbmlDomain,m:Mark) {
  const preset=ABML_PRESETS.find(p=>p.id===m.rule.id)!;
  const domain=m.annotation?setAbmlPreset(d,preset,false):d;
  return {...domain,commentGroups:domain.commentGroups.map(g=>g.filter(c=>c.key!=='NOTE'||c.value.trim()!==m.raw)).filter(g=>g.length)};
}
function residueSource(m:AbmlMolecule,d:AbmlDomain,sc:HumanSubclass,kind:Kind) {
  if(d.split!==undefined || (d.id!==undefined && m.chains.flatMap(c=>c.domains).filter(x=>x.id===d.id).length!==1)) throw Error('Ambiguous or split domain ID');
  const seq=m.sequences.filter(s=>s.id===d.id && s.kind==='ASEQ');
  if(seq.length>1) throw Error('Duplicate ASEQ records');
  const ref=HEAVY_REFERENCES[sc][kind].sequence, sequence=seq[0]?.value.toUpperCase()??ref;
  const lengths=d.commentGroups.flat().filter(c=>c.key==='LENGTH');
  if(lengths.length && (lengths.length!==1 || !/^\d+$/.test(lengths[0]!.value.trim()) || Number(lengths[0]!.value)!==sequence.length)) throw Error('Conflicting domain LENGTH');
  if(!hasUnambiguousReferenceCoordinates(ref,sequence,kind)) throw Error('Cannot establish unambiguous EU coordinates against the selected subclass');
  return { sequence,supplied:seq.length===1 };
}
/** Immutable one-domain transaction. No plain MOD/NOTE or modifier is an instruction to mutate. */
export function applyFcPreset(m:AbmlMolecule,chainIndex:number,domainIndex:number,presetId:string,enabled:boolean):AbmlMolecule {
  const d=m.chains[chainIndex]?.domains[domainIndex];
  const r=rules.find(r=>r.id===presetId && r.kind===d?.type);
  if(!r || !d) throw Error('No supported residue-level rule for this preset and domain');
  const sc=getDomainSubclass(d), mk=marks(d);
  if(!sc || mk.invalid) throw Error('Select a supported subclass and resolve Fc edit metadata first');
  const coords=coordinates(r,sc);
  if(!coords) throw Error(`Reference residues for ${r.id} are incompatible with ${sc}`);
  const {sequence,supplied}=residueSource(m,d,sc,r.kind);
  const terminal = domainIndex === m.chains[chainIndex]!.domains.length - 1;
  if (r.id === 'K447del' && enabled && !terminal) throw Error('K447del requires a C-terminal CH3 domain');
  const check=inspectFcSequence(d,sequence,supplied,terminal || (!enabled && r.id === 'K447del')); if(check.mutationWarnings.length) throw Error(check.mutationWarnings.join(' '));
  const mark=mk.list.find(e=>e.rule.id===presetId);
  if(Boolean(mark)===enabled) return m;
  if(m.sequences.some(s=>s.id===d.id && s.kind==='DSEQ')) throw Error('Updating residues would leave a potentially conflicting DSEQ');
  const chars=Array.from(sequence);
  if(mark) {
    if(supplied) for(const j of mark.owned) chars[coords[j]!]=r.sites[j]!.from;
    const restored = chars.join('');
    const cleaned = withoutMark(d,mark);
    const next = supplied && restored.length !== sequence.length ? adjustAbmlLength(cleaned,sequence.length,restored.length) : cleaned;
    return replace(m,chainIndex,domainIndex,next,supplied?restored:undefined);
  }
  // Rival managed presets can be replaced atomically; never erase a manually annotated rival.
  const overlaps=(a:Rule)=>a.id!==r.id && a.kind===r.kind && a.sites.some(s=>r.sites.some(t=>s.eu===t.eu));
  const rival=mk.list.find(e=>overlaps(e.rule));
  if(rival) return applyFcPreset(applyFcPreset(m,chainIndex,domainIndex,rival.rule.id,false),chainIndex,domainIndex,r.id,true);
  for(const a of rules.filter(overlaps)) if(hasAbmlPreset(d,ABML_PRESETS.find(p=>p.id===a.id)!)) throw Error(`Conflicting annotation: ${a.id}`);
  if (r.id === 'K447del' && chars[coords[0]!] !== 'K') throw Error('EU Lys447 is absent from the supplied CH3 sequence');
  const bits=coords.map((i,j)=>{
    const {from,to}=r.sites[j]!;
    if(chars[i]!==from && chars[i]!==to) throw Error(`Conflicting residue at EU ${r.sites[j]!.eu}`);
    const changed=chars[i]!==to; chars[i]=to; return changed?'1':'0';
  });
  const preset=ABML_PRESETS.find(p=>p.id===presetId)!, annotation=!hasAbmlPreset(d,preset);
  const next=annotation?setAbmlPreset(d,preset,true):d;
  const raw=`${prefix}${sc}:${r.id}:${supplied?'aseq':'ref'}:${bits.join('')}:${annotation?'1':'0'}`;
  const edited = chars.join('');
  const sized = supplied && edited.length !== sequence.length ? adjustAbmlLength(next,sequence.length,edited.length) : next;
  return replace(m,chainIndex,domainIndex,{...sized,commentGroups:[...sized.commentGroups,[newAbmlComment('NOTE',raw)]]},supplied?edited:undefined);
}

/** Stage a chain-wide subclass change. Only managed, incompatible edits are removed;
 * hand-edited/imported residues are never overwritten without verified old ownership. */
export function reviewFcSubclass(molecule:AbmlMolecule,chainIndex:number,subclass:HumanSubclass|null):{molecule:AbmlMolecule;conflicts:readonly string[]} {
  let m=molecule; const conflicts:string[]=[];
  const chain=m.chains[chainIndex]; if(!chain) throw Error('Unknown chain');
  for(const [i,original] of chain.domains.entries()) {
    if((!isFc(original.type) && original.type!=='CH1') || getDomainSubclass(original)===subclass) continue;
    if(original.type==='CH1' && getJunctionEdit(original) && !m.sequences.some(s=>s.kind==='ASEQ' && s.id===original.id)) {
      conflicts.push(`Junction on CH1 (${i+1}) uses the previous subclass reference`);
      m=applyJunctionEdit(m,chainIndex,i,null);
    }
    const {list,invalid}=marks(original); if(invalid) throw Error('Resolve malformed Fc edit metadata before changing subclass');
    const keep:Rule[]=[];
    for(const mark of list) {
      const compatible=!!subclass && coordinates(mark.rule,subclass)!==null && mark.mode==='ref';
      if(compatible) keep.push(mark.rule); else conflicts.push(`${mark.rule.id} on ${original.type} (${i+1})`);
      // A failed inverse (stale ASEQ, DSEQ etc.) must not silently remove unrelated residues.
      m=applyFcPreset(m,chainIndex,i,mark.rule.id,false);
    }
    m=replace(m,chainIndex,i,setDomainSubclass(m.chains[chainIndex]!.domains[i]!,subclass));
    for(const r of keep) m=applyFcPreset(m,chainIndex,i,r.id,true);
  }
  return {molecule:m,conflicts};
}
