import { projectFixture as mol, reopenProject } from './project-fixture.js';
import { extractDomainMetadata } from './project-domain-metadata.js';
import type { JunctionObservation } from './project-domain-metadata.js';
import { expect,test } from 'vitest';
import { annotateCrossMabArm, aseqSha256, bindDomainAnnotations, carryForwardDomainAnnotations, crossMabDetails, exchangeCrossMabArm, applyJunctionEdit, assembleChains, canEditJunction, exportChainsFasta, getJunctionEdit, HEAVY_REFERENCES, reviewAntibodyEngineering, rebaseJunctionStructure, residueDisulfideDetails, serializeAbml, reviewFcSubclass } from './index.js';
function observed(placement: JunctionObservation['placement'], note: string): JunctionObservation {
  const [operation, reference, observed] = note.split(':');
  if ((operation !== 'substitute' && operation !== 'insert') || reference === undefined || !observed) throw Error('Invalid fixture');
  return { placement, operation, reference: reference === '-' ? '' : reference, observed };
}
const ins={kind:'insert',residue:'S'} as const,sub={kind:'substitute',residue:'S'} as const;
const seg=(m:ReturnType<typeof mol>)=>assembleChains(m)[0]!.segments[1]!;
const mutate=(s:string,i:number,to:string)=>s.slice(0,i)+to+s.slice(i+1);

test.each(['VH-CH1','VH-CL','VL-CH1','VL-CL'])('supplied %s seam edits preserve layout, physical records and reversibility', pair=>{
  const [v,c]=pair.split('-'); const original=mol(`${v}(3:8)-${c}(8:3){1}[LENGTH:4][NOTE:keep]ASEQ(3)=VVA;ASEQ(8)=AGTC;`);
  const inserted=applyJunctionEdit(original,0,1,ins), opened=reopenProject(inserted, true);
  expect(opened.chains[0]!.domains.map(d=>d.type)).toEqual([v,c]); expect(opened.chains[0]!.domains[1]!.disulfides).toEqual([1]);
  expect(opened.sequences.map(s=>s.value)).toEqual(['VVA','SAGTC']); expect(seg(opened).sequence).toBe('SAGTC'); expect(seg(opened).origin).toBe('aseq');
  expect(seg(opened).changes).toEqual([{index:0,eu:null,from:'',to:'S',category:'other',origin:'engineered',presetId:null,junction:true}]);
  expect(assembleChains(opened)[0]!.length).toBe(8); expect(getJunctionEdit(seg(opened).domain)).toEqual(ins);
  const replaced=applyJunctionEdit(opened,0,1,sub); expect(seg(replaced).sequence).toBe('SGTC'); expect(replaced.sequences[1]!.value).toBe('SGTC');
  const repeated=applyJunctionEdit(replaced,0,1,sub); expect(seg(repeated).length).toBe(4);
  const restored=applyJunctionEdit(repeated,0,1,null);
  expect(serializeAbml(restored)).toBe(serializeAbml(original,{numbering:'sequential'}));
});
test('unrelated boundaries preserve curated arm records, and an owned-arm edit preserves the upper hinge suffix',()=>{
  const src='VH(1)-CH1(2:7)-H(3)[LENGTH:8]-CH2(4)-CH3(5)|VL(6)-CL(7:2)|VH(8)-CH1(9)ASEQ(1)=AAAA;ASEQ(2)=DKKV;ASEQ(3)=EPKSCDKT;ASEQ(6)=LLLL;ASEQ(7)=GEC;ASEQ(8)=AA;ASEQ(9)=CC;';
  const {molecule:m,arm}=annotateCrossMabArm(mol(src),2,'EPKSC','Reviewed sample');
  const extra=applyJunctionEdit(m,2,1,ins), annotations={version:1,arms:[arm]} as const;
  expect(crossMabDetails(extra,annotations)[0]).toMatchObject({upperEnd:13,clEnd:7});
  const edited=applyJunctionEdit(extra,0,1,ins); const actual=edited.sequences.find(s=>s.id===2)!.value;
  expect(actual).toBe('S'+arm.ch1Sequence); expect(actual.endsWith(arm.upper)).toBe(true);
  expect(crossMabDetails(edited,annotations)).toHaveLength(0);
  expect(crossMabDetails(edited,rebaseJunctionStructure(extra,edited,annotations,0,1))[0]).toMatchObject({upperEnd:14,clEnd:7});
});

test('template edits have no ASEQ; stale subclass changes cannot silently retarget and reset recovers',()=>{
  const m=mol('VH-CH1(1)', { 1: { subclass: 'IgG1' } });
  const edited=applyJunctionEdit(m,0,1,ins); expect(edited.sequences).toHaveLength(0); expect(seg(edited).origin).toBe('reference');
  expect(seg(edited).sequence).toBe('S'+HEAVY_REFERENCES.IgG1.CH1.sequence);
  expect(exportChainsFasta(assembleChains(edited))).toContain('TEMPLATE');
  const review=reviewFcSubclass(edited,0,'IgG4'); expect(review.conflicts).toEqual([expect.stringContaining('Junction')]);
  expect(seg(review.molecule).sequence).toBe(HEAVY_REFERENCES.IgG4.CH1.sequence);
  const changed = mol(serializeAbml(edited), { 1: { ...edited.chains[0]?.domains[1]?.metadata, subclass: 'IgG4' } });
  expect(seg(changed).sequence).toBeNull(); expect(canEditJunction(changed,0,1)).toBe(false);
  expect(seg(applyJunctionEdit(changed,0,1,null)).sequence).toBe(HEAVY_REFERENCES.IgG4.CH1.sequence);
});
test('observation is not a second insertion or replacement; supplied CH1 evidence keeps its local offset', async () => {
  const ref=HEAVY_REFERENCES.IgG1.CH1.sequence; const drift=mutate(ref,50,'C');
  for (const [note,seq,i] of [['insert:-:S','S'+drift,51],['substitute:A:S','S'+drift.slice(1),50]] as const) {
    const m=mol(`VL(1)-CH1(2)ASEQ(1)=VL;ASEQ(2)=${seq};`, { 2: { subclass: 'IgG1', observedJunction: observed('constant', note) } });
    const site = { domain_position: i + 1, eu: 168, reference: ref[50]!, observed: 'C' };
    const bindings = await bindDomainAnnotations(m, [{ domain_id: 2, domain_type: 'CH1', eu: {
      scheme: 'EU', aseq_sha256: await aseqSha256(seq), reference: 'P01857', reference_sha256: await aseqSha256(ref), unnumbered: seq.length - 1,
      residues: [site], substitutions: [{ ...site, name: `${site.reference}168C` }], deletions: [],
    } }]);
    const segment = assembleChains(m, bindings)[0]!.segments[1]!;
    expect(seg(m).eu).toBeUndefined();
    expect(segment.sequence).toBe(seq); expect(segment.changes.map(x=>[x.index,x.eu,x.origin,x.junction])).toEqual([[0,null,'observed',true],[i,168,'observed',undefined]]);
    expect(segment.eu?.residues.find(site => site.eu === 168)).toMatchObject({ domainPosition: i + 1, chainPosition: i + 3 });
    expect(canEditJunction(m,0,1)).toBe(false); expect(getJunctionEdit(seg(m).domain)).toBeNull();
  }
});
test.each([
  ['insert', '-', 'S'], ['substitute', 'A', 'S'],
  ['insert', '-', 'SS'], ['substitute', 'A', 'SS'],
  ['insert', '-', 'GS'], ['substitute', 'A', 'GS'],
])('keeps standalone observed %s (%s → %s) on the Linker without changing CH1', (operation, ref, linker) => {
  const m = mol(`VL(4)-L(8)[LENGTH:${linker.length}]-CH1(10)ASEQ(4)=AV;ASEQ(8)=${linker};ASEQ(10)=TGTC;`, { 10: { observedJunction: observed('linker', `${operation}:${ref}:${linker}`) } });
  const opened = reopenProject(m, true);
  const chain = assembleChains(opened)[0]!;
  expect(chain.sequence).toBe(`AV${linker}TGTC`);
  expect(chain.segments[1]!.changes).toMatchObject([{ index: 0, from: ref === '-' ? '' : ref, to: linker, origin: 'observed', junction: true }]);
  expect(chain.segments[2]).toMatchObject({ changes: [], mutationWarnings: [], sequence: 'TGTC' });
  expect(canEditJunction(opened, 0, 2)).toBe(false);
  expect(applyJunctionEdit(opened, 0, 2, null)).toBe(opened);
  expect(() => applyJunctionEdit(opened, 0, 2, ins)).toThrow();
  const stale = reopenProject(opened, false, source => source.replace(`ASEQ(2)=${linker};`, `ASEQ(2)=${'A'.repeat(linker.length)};`));
  expect(assembleChains(stale)[0]!.segments[2]!.mutationWarnings).toEqual(['Observed junction does not match the adjacent Linker ASEQ']);
});

test.each([['insert:-:S', 'S'], ['insert:-:SS', 'SS'], ['substitute:A:SS', 'SS'], ['insert:-:GS', 'GS']])(
  'observed standalone Linker %s travels with CH1 during a supported CrossMab exchange', (note, linker) => {
  const source = `VH(1)-CL(2:6)-H(3)-CH2(4)-CH3(5)|VL(8)-L(7)[LENGTH:${linker.length}]-CH1(6:2)\nASEQ(1)=VV;ASEQ(2)=GEC;ASEQ(3)=DKT;ASEQ(4)=AA;ASEQ(5)=GG;ASEQ(8)=LL;ASEQ(7)=${linker};ASEQ(6)=DKKVEPKSC;`;
  const { molecule, arm } = annotateCrossMabArm(mol(source, { 6: { observedJunction: observed('linker', note) } }), 6, 'EPKSC', 'Local structure', { boundaryOnly: true });
  const annotations = { version: 1, arms: [arm] } as const;
  const base = crossMabDetails(molecule, annotations)[0]!;
  expect(base).toMatchObject({ canExchange: true, crossed: true, upperEnd: 11 + linker.length });
  const exchanged = exchangeCrossMabArm(source, base);
  expect(exchanged.split('\n')[0]).toMatch(/^VH\(1\)-L\(7\).*?-CH1.*?-H.*?\|VL\(8\)-CL\(2:6\)$/);
  const restored = mol(exchanged, extractDomainMetadata(molecule));
  expect(assembleChains(restored).map(chain => chain.sequence)).toEqual([`VV${linker}DKKVEPKSCDKTAAGG`, 'LLGEC']);
  expect(crossMabDetails(restored, annotations)[0]).toMatchObject({ canExchange: true, crossed: false, upperEnd: 11 + linker.length });
  expect(exchangeCrossMabArm(exchanged, crossMabDetails(restored, annotations)[0]!)).toBe(source);
});

test('fail closed for non-adjacent, split, unsupported, ambiguous or stale ASEQ sites',()=>{
  for(const [s,i] of [['VH-L-CH1',2],['VH-X',1],['VHH-CH1',1],["VH'1(1)-CH1(2)ASEQ(2)=AAA;",1],['VH-CH1(2)ASEQ(2)=AAAA;DSEQ(2)=AAA;',1]] as const) {
    expect(canEditJunction(mol(s),0,i)).toBe(false); expect(()=>applyJunctionEdit(mol(s),0,i,ins)).toThrow();
  }
  const m=mol('VH(1)-CH1(2)ASEQ(1)=VD;ASEQ(2)=ABC;'); expect(()=>applyJunctionEdit(m,0,1,{kind:'insert',residue:'GGG'})).toThrow();
  const edited=applyJunctionEdit(m,0,1,ins); const manual={...edited,sequences:edited.sequences.map(s=>s.id===2?{...s,value:'NABC'}:s)};
  expect(()=>applyJunctionEdit(manual,0,1,null)).toThrow(/review/); expect(seg(manual).sequence).toBeNull();
});


test('shifts verified CH1 coordinates through Junction insertion, replacement, and reset', async () => {
  const base = mol('VH(1)-CH1(2)ASEQ(1)=VD;ASEQ(2)=AGTC;');
  const hash = await aseqSha256('AGTC');
  const residues = [
    { domain_position: 1, chain_position: 3, eu: 118, reference: 'A', observed: 'A' },
    { domain_position: 2, chain_position: 4, eu: 119, reference: 'T', observed: 'G' },
  ];
  const records = [{ domain_id: 2, domain_type: 'CH1', eu: { scheme: 'EU' as const, aseq_sha256: hash,
    reference: 'P01857', reference_sha256: hash, unnumbered: 2, residues,
    substitutions: [{ ...residues[1]!, name: 'T119G' }], deletions: [] } }];
  const replaced = applyJunctionEdit(base, 0, 1, sub);
  const replacement = carryForwardDomainAnnotations(base, replaced, records);
  const inserted = applyJunctionEdit(replaced, 0, 1, ins);
  const insertion = carryForwardDomainAnnotations(replaced, inserted, replacement);
  const eu = (await bindDomainAnnotations(inserted, insertion)).get(2)?.eu;
  expect(eu?.unnumbered).toBe(3);
  expect(eu?.residues.map(site => [site.domain_position, site.chain_position, site.observed])).toEqual([[2, undefined, 'A'], [3, undefined, 'G']]);
  expect(eu?.substitutions).toMatchObject([{ domain_position: 3, name: 'T119G' }]);
  const restored = applyJunctionEdit(inserted, 0, 1, sub);
  const recovered = carryForwardDomainAnnotations(inserted, restored, insertion);
  expect((await bindDomainAnnotations(restored, recovered)).get(2)?.eu?.substitutions.map(site => site.name)).toEqual(['A118S', 'T119G']);
  const reset = applyJunctionEdit(restored, 0, 1, null);
  const resetEvidence = carryForwardDomainAnnotations(restored, reset, recovered);
  expect((await bindDomainAnnotations(reset, resetEvidence)).get(2)?.eu?.substitutions.map(site => site.name)).toEqual(['T119G']);
});


test.each([
  [{ kind: 'insert', residue: 'S' }, 1], [{ kind: 'insert', residue: 'SS' }, 2],
  [{ kind: 'delete', count: 1 }, -1], [{ kind: 'delete', count: 2 }, -2],
] as const)('keeps reference cysteines on their numbering rows after %o', (change, shift) => {
  const base = mol('VH-CH1(1)|VL-CL(2)', { 1: { subclass: 'IgG1' }, 2: { lightType: 'kappa' } });
  const edited = applyJunctionEdit(applyJunctionEdit(base, 0, 1, change), 1, 1, change);
  const before = assembleChains(base);
  const after = assembleChains(edited);
  for (const [chain, positions] of [[0, [144, 200]], [1, [134, 194, 214]]] as const) {
    for (const eu of positions) {
      const site = before[chain]!.segments[1]!.eu!.residues.find(site => site.eu === eu)!;
      expect(after[chain]!.segments[1]!.eu!.residues.find(site => site.eu === eu)).toMatchObject({
        observed: 'C', domainPosition: site.domainPosition + shift, chainPosition: site.chainPosition! + shift,
      });
    }
  }
  expect(reviewAntibodyEngineering(edited, undefined, after).some(note => note.code === 'EXTRA-CYS')).toBe(false);
});

test('two-residue CL edits preserve the Fab cysteine and reset its chain coordinate', () => {
  const base = mol('VL(1)-CL(2:4){1}[LENGTH:5]|VH(3)-CH1(4:2){1}ASEQ(1)=LL;ASEQ(2)=RTGEC;ASEQ(3)=VV;ASEQ(4)=CAA;');
  const annotations = { version: 1, arms: [], disulfides: [{
    left: { domainId: 2, sequence: 'RTGEC', position: 5, chain: 'L', chainPosition: 7 },
    right: { domainId: 4, sequence: 'CAA', position: 1, chain: 'H', chainPosition: 3 },
    source: 'fixture', evidence: 'annotated',
  }] } as const;
  for (const [operation, sequence] of [[{ kind: 'insert', residue: 'SS' }, 'SSRTGEC'],
    [{ kind: 'substitute', residue: 'AS' }, 'ASGEC'], [{ kind: 'delete', count: 2 }, 'GEC']] as const) {
    const edited = applyJunctionEdit(base, 0, 1, operation);
    const opened = reopenProject(edited);
    expect(seg(opened).sequence).toBe(sequence);
    const rebased = rebaseJunctionStructure(base, opened, annotations, 0, 1);
    expect(residueDisulfideDetails(opened, rebased)[0]).toMatchObject({ leftPosition: sequence.length + 2,
      bond: { left: { position: sequence.length, sequence, chainPosition: sequence.length + 2 } } });
    const restored = applyJunctionEdit(opened, 0, 1, null);
    expect(serializeAbml(restored)).toBe(serializeAbml(base));
    expect(rebaseJunctionStructure(opened, restored, rebased, 0, 1)).toEqual(annotations);
  }
});
