import { expect,test } from 'vitest';
import { applyFcPreset, assembleChains, getDomainSubclass, hasFcPresetEdit, HEAVY_REFERENCES, parseAbml, reviewFcSubclass, serializeAbml } from './index.js';
const mol=(s:string)=>parseAbml(s).molecule;
const text=(type:string,sub='IgG1')=>`${type}(1)[NOTE:@MultiAb:subclass=${sub}]`;
const segment=(m:ReturnType<typeof mol>)=>assembleChains(m)[0]!.segments[0]!;
const ch2=HEAVY_REFERENCES.IgG1.CH2.sequence;
const supplied=(seq:string)=>mol(text('CH2')+`ASEQ(1)=${seq};`);
const set=(s:string,i:number,aa:string)=>s.slice(0,i)+aa+s.slice(i+1);

test.each([
  ['IgG1','CH2','YTE','M252Y S254T T256E','fcrn'],['IgG1','CH2','LALAPG','L234A L235A P329G','effector'],
  ['IgG1','CH2','LALA','L234A L235A','effector'],['IgG1','CH2','N297A','N297A','effector'],['IgG1','CH2','N297G','N297G','effector'],
  ['IgG1','CH3','RF','H435R Y436F','other'],['IgG1','CH3','LS','M428L N434S','fcrn'],['IgG4','CH3','LS','M428L N434S','fcrn'],
  ['IgG1','CH3','KIH-knob','T366W','other'],['IgG1','CH3','KIH-hole','T366S L368A Y407V','other'],['IgG4','H','S228P','S228P','disulfide'],
])('%s %s %s yields exactly %s', (sc,kind,id,sig,category)=>{
  const original=mol(text(kind!,sc)),next=applyFcPreset(original,0,0,id!,true), seg=segment(mol(serializeAbml(next)));
  expect(seg.changes.map(x=>x.from+x.eu+x.to).join(' ')).toBe(sig);
  expect(seg.changes.every(x=>x.origin==='engineered' && x.category===category && seg.sequence![x.index]===x.to)).toBe(true);
  expect(serializeAbml(applyFcPreset(next,0,0,id!,false))).toBe(serializeAbml(original));
});
test('legacy NOTE and modifier alone do not supply residues or ownership',()=>{
  const m=mol(text('CH2')+'[MOD:ENHANCEFCRN,NOTE:YTE; @MultiAb:preset]');
  expect(segment(m).sequence).toBe(ch2); expect(segment(m).changes).toEqual([]);
  expect(hasFcPresetEdit(segment(m).domain,'YTE')).toBe(false);
  const next=applyFcPreset(m,0,0,'YTE',true); expect(serializeAbml(applyFcPreset(next,0,0,'YTE',false))).toBe(serializeAbml(m));
});
test('partial imported signature: preserve observed residues and manual changes when removing managed edits',()=>{
  const initial=set(set(ch2,20,'Y'),50,'C'); const original=supplied(initial),next=applyFcPreset(original,0,0,'YTE',true);
  expect(segment(original).changes.map(c=>c.category)).toEqual(['other','other']);
  const diffs=segment(next).changes;
  expect(diffs.map(c=>[c.eu,c.origin,c.category])).toEqual([[252,'observed','fcrn'],[254,'engineered','fcrn'],[256,'engineered','fcrn'],[282,'observed','other']]);
  expect(next.sequences[0]!.value).toBe(segment(next).sequence);
  expect(applyFcPreset(mol(serializeAbml(next)),0,0,'YTE',false).sequences[0]!.value).toBe(initial);
});
test('refuse unmapped or conflicting EU coordinates, chemical flags and DSEQ divergence',()=>{
  const invalid=[mol('CH2(1)'),mol(text('CH2','IgG4')),supplied('A'.repeat(ch2.length)),supplied(set(ch2,2,'X')),supplied(ch2.slice(1)+'S'),supplied(set(ch2,2,'Y')),mol(text('CH2')+`ASEQ(1)=${ch2};DSEQ(1)=AAA;`)];
  for(const m of invalid) expect(()=>applyFcPreset(m,0,0,'LALA',true)).toThrow();
  expect(()=>applyFcPreset(mol(text('H')),0,0,'S228P',true)).toThrow();
  expect(()=>applyFcPreset(mol(text('CH3')),0,0,'charge-negative',true)).toThrow();
});
test('exclusive edits switch atomically; evidence from one arm cannot mutate another',()=>{
  const original=mol('CH3[NOTE:@MultiAb:subclass=IgG1]|CH3[NOTE:@MultiAb:subclass=IgG1]');
  let m=applyFcPreset(original,0,0,'KIH-knob',true); m=applyFcPreset(m,0,0,'KIH-hole',true);
  expect(segment(m).changes.map(x=>x.to)).toEqual(['S','A','V']); expect(assembleChains(m)[1]!.segments[0]!.changes).toEqual([]);
  expect(hasFcPresetEdit(segment(m).domain,'KIH-knob')).toBe(false);
});
test('review switches subclass unmodified source or rescopes compatible template edits; incompatible edits are identified',()=>{
  let m=mol('H[NOTE:@MultiAb:subclass=IgG4]-CH3[NOTE:@MultiAb:subclass=IgG4]');
  m=applyFcPreset(applyFcPreset(m,0,0,'S228P',true),0,1,'LS',true);
  const result=reviewFcSubclass(m,0,'IgG1');
  expect(result.conflicts).toEqual([expect.stringContaining('S228P')]);
  expect(getDomainSubclass(segment(result.molecule).domain)).toBe('IgG1');
  expect(assembleChains(result.molecule)[0]!.segments.map(s=>s.changes.length)).toEqual([0,2]);
  expect(segment(m).changes).toHaveLength(1);
});
test('stale edits cannot revert manually replaced ASEQ',()=>{
  const m=applyFcPreset(supplied(ch2),0,0,'LALA',true);
  const corrupted={...m,sequences:m.sequences.map(s=>({...s,value:set(s.value,3,'P')}))};
  expect(()=>applyFcPreset(corrupted,0,0,'LALA',false)).toThrow(/Stale/);
  expect(segment(corrupted).sequence).toBe(corrupted.sequences[0]!.value);
  expect(segment(corrupted).mutationWarnings.length).toBeGreaterThan(0);
});
