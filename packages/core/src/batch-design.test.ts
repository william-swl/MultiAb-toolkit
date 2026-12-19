import { expect, test } from 'vitest';
import { LIGHT_REFERENCES, formatSlotProfile, ABML_LIBRARY, inspectFormatSlots, parseAbml, swapFormatSpecificities, substituteFormatSpecificities } from './index.js';
import { createHash } from 'node:crypto';
import type { BackendVariableNumbering, DomainAnnotation } from './domain-annotations.js';

test('common light uses two slots with two shared copies', () => {
  for (const entry of ABML_LIBRARY.filter(x => x.id.startsWith('common-light'))) {
    expect(entry.abml.match(/VL\.ab/g)).toHaveLength(2);
    const info = inspectFormatSlots(parseAbml(entry.abml).molecule);
    expect(info.slots.map(s => s.kind)).toEqual(['fv', 'fv']);
    expect(info.commonLightDomainIds).toHaveLength(2);
  }
});
test('swaps arbitrary slots including composite references', () => {
  expect(swapFormatSpecificities('VH.a|VH.c|VH.f|VL.ac', 'c', 'f')).toBe('VH.a|VH.f|VH.c|VL.af');
});
test('replaces variable domains and resets custom CL', () => {
  const result = substituteFormatSpecificities(
    { abml: 'VH.a(1:2)|VL.a(2:1)-CL(3)', sequences: [{ id: 3, kind: 'ASEQ', value: 'AAAA' }] },
    { a: { vh: 'AAAA', vl: 'GGGG', lightType: 'lambda' } }
  );
  expect(result.warnings).toContain('CL_MUTATION_RESET');
  expect(result.changes[0]?.toGene).toBe('IGLC2');
});
test('common light needs an explicit source for sequence or gene conflicts', () => {
  const f = ABML_LIBRARY.find(e => e.id.startsWith('common-light'))!;
  const a = { vh: 'AAA', vl: 'GGG', lightType: 'lambda' as const };
  for (const b of [
    { ...a, vl: 'TTT' },
    { ...a, clOverride: 'IGLC7' as const },
  ]) {
    expect(() => substituteFormatSpecificities(f, { a, b })).toThrow('COMMON_LIGHT_CONFLICT');
    const r = substituteFormatSpecificities(f, { a, b }, { commonLightSource: 'a' });
    expect(r.sequences.filter(x => x.value === 'GGG')).toHaveLength(2);
  }
});
test('library slot ownership and swap invariants', () => {
  for (const f of ABML_LIBRARY) {
    const info = inspectFormatSlots(parseAbml(f.abml).molecule);
    if (!info.valid) continue;
    const [a, b] = info.slots;
    if (a && b) {
      const swap = (s: string) => swapFormatSpecificities(s, a.code, b.code);
      expect(swap(swap(f.abml))).toEqual(swapFormatSpecificities(f.abml, '', ''));
    }
    if (info.slots.every(s => s.kind === 'fv' || s.kind === 'vhh')) {
      const r = substituteFormatSpecificities(
        f,
        Object.fromEntries(info.slots.map(s => [s.code, { vh: 'AAA', vl: s.kind === 'fv' ? 'GGG' : '' }]))
      );
      for (const slot of info.slots)
        for (const id of slot.domainIds) expect(r.sequences.find(x => x.id === id)?.value).toMatch(/^(AAA|GGG)$/);
    }
  }
});
function domainEvidence(
  id: 1 | 2,
  sequence: string,
  scheme: BackendVariableNumbering['scheme'] = 'Kabat',
  insertion = ''
): DomainAnnotation {
  const variable_numbering: readonly BackendVariableNumbering[] = [
    {
      scheme,
      source: 'ANARCI',
      source_version: 'fixture',
      aseq_sha256: createHash('sha256').update(sequence).digest('hex'),
      unnumbered: sequence.length - 2,
      residues: [
        { domain_position: 1, position: id === 1 ? 43 : 99, insertion: '', observed: sequence[0]! },
        { domain_position: 2, position: id === 1 ? 44 : 100, insertion, observed: sequence[1]! },
      ],
    },
  ];
  return { domain_id: id, domain_type: id === 1 ? 'VH' : 'VL', variable_numbering };
}
test('numbered FR creates a residue bond on each target pair and preserves WT', () => {
  const a = { vh: 'GAA', vl: 'GTT', heavy: domainEvidence(1, 'GAA'), light: domainEvidence(2, 'GTT'), fr: true };
  const format = { abml: 'VH.a(3:4)|VL.a(4:3)|VH.a(5:6)|VL.a(6:5)' };
  const r = substituteFormatSpecificities(format, { a });
  expect(parseAbml(r.abml).molecule.chains.map(c => c.domains[0]?.disulfides[0])).toEqual([1, 1, 1, 1]);
  expect(r.sequences.map(s => s.value).sort()).toEqual(['GCA', 'GCA', 'GCT', 'GCT']);
  expect(a.vh).toBe('GAA');
  expect(() => substituteFormatSpecificities(format, { a: { vh: 'GAA', vl: 'GTT', fr: true } })).toThrow(/Kabat/);
});

test('the inner DVD light variable and paired CrossMab VL determine CL ownership', () => {
  const m = parseAbml('VH.a(1:5)-VH.b(2:6)|VL.a(5:1)-VL.b(6:2)-CL(7)|VH.c(8:9)-CL(10)|VL.c(9:8)-CH1(11)').molecule;
  expect(inspectFormatSlots(m).slots.map(s => s.lightDomainIds)).toEqual([[], [7], [10]]);
  const a = { vh: 'GAA', vl: 'GTT' };
  expect(() => substituteFormatSpecificities({ abml: 'VHH.a(1)' }, { a })).toThrow('SLOT_KIND_MISMATCH');
  expect(() =>
    substituteFormatSpecificities({ abml: 'VH.a(1:2)|VL.a(2:1)-CL(3)' }, { a: { ...a, lightType: 'lambda', clOverride: 'IGKC' } })
  ).toThrow('CL_TYPE_MISMATCH');
});

test.each(['scfv','scfv-lh','bite','bite-lh-lh'])('%s keeps FR sites and sequence order within each module', id => {
  const format = ABML_LIBRARY.find(entry => entry.id === id)!;
  const a = { vh: 'GAA', vl: 'GTT', heavy: domainEvidence(1, 'GAA'), light: domainEvidence(2, 'GTT'), fr: true };
  const b = { vh: 'DDD', vl: 'EEE' };
  const result = substituteFormatSpecificities(format, { a, b });
  const model = parseAbml(result.abml).molecule;
  const variable = model.chains[0]!.domains.filter(d => d.type !== 'L');
  const reverse = id.includes('lh');
  const values = variable.map(d => result.sequences.find(s => s.id === d.id)?.value);
  expect(values.slice(0, 2)).toEqual(reverse ? ['GCT', 'GCA'] : ['GCA', 'GCT']);
  if (id.startsWith('bite')) expect(values.slice(2)).toEqual(reverse ? ['EEE','DDD'] : ['DDD','EEE']);
  expect(variable.map(d => d.partners[0])).toEqual(variable.map((_, i) => variable[i ^ 1]!.id));
});

test.each(['igg1','igg1-kih-crossmab-ch1-cl','igg4-kih-crossmab-fab'])('%s rebinds CL endpoints after replacement', id => {
  const format = ABML_LIBRARY.find(e => e.id === id)!;
  const unit = { vh: 'AAAA', vl: 'GGG', lightType: 'lambda' as const };
  const result = substituteFormatSpecificities(format, { a: unit, b: unit });
  expect(result.annotations?.disulfides).toHaveLength(format.annotations!.disulfides!.length);
  expect(result.annotations?.arms).toHaveLength(format.annotations!.arms.length);
  const endpoints = result.annotations!.disulfides!.flatMap(b => [b.left, b.right]).filter(s => s.sequence.endsWith('TECS'));
  const kappa = { ...unit, lightType: 'kappa' as const };
  const restored = substituteFormatSpecificities(result, { a: kappa, b: kappa });
  const sites = restored.annotations!.disulfides!.flatMap(b => [b.left, b.right]).filter(s => s.sequence.endsWith('GEC'));
  expect(sites).toHaveLength(2);
  expect(sites.every(s => s.position === s.sequence.length)).toBe(true);
  expect(endpoints).toHaveLength(2);
  expect(endpoints.every(s => s.position === s.sequence.length - 1)).toBe(true);
});

test('distinguishes inserted and ambiguous prefixes and sees VH across a linker', () => {
  const unit = { vh: 'GAA', vl: 'GTT', lightType: 'lambda' as const };
  const abml = 'VH.a(1:4)-L(2)-CL(3:5)|VL.a(4:1)-CH1(5:3)';
  const format = (value: string) => ({ abml, sequences: [{ kind: 'ASEQ' as const, id: 3, value }] });
  const k = LIGHT_REFERENCES.kappa.sequence;
  const inserted = substituteFormatSpecificities(format('AS' + k), { a: unit });
  expect(inserted.sequences.find(s => s.id === 3)?.value).toMatch(/^ASGQ/);
  expect(() => substituteFormatSpecificities(format('QQ' + k.slice(2)), { a: unit })).toThrow('CHECK_ELBOW');
  const back = substituteFormatSpecificities(format(k), { a: { ...unit, lightType: 'kappa' } });
  expect(back.sequences.find(s => s.id === 3)?.value).toMatch(/^ASVAAP/);
});

test('slot profiles count labels independently of physical copies and reject incomplete slots',()=>{
  const profile=(source:string)=>formatSlotProfile(parseAbml(source).molecule);
  expect(profile('VHH.a(1)|VHH.a(2)|VHH.b(3)')).toMatchObject({valid:true,total:2,vhhCount:2,fvCount:0,composition:'VHH'});
  expect(profile('VH.a(1:2)|VL.a(2:1)|VHH.b(3)')).toMatchObject({valid:true,signature:'.a Fv · .b VHH'});
  expect(profile('VH.a(1)|VHH.a(2)').valid).toBe(false);
  expect(profile('CH3(1)').valid).toBe(false);
  for(const f of ABML_LIBRARY.filter(x=>x.id.startsWith('common-light')))
    expect(profile(f.abml)).toMatchObject({valid:true,fvCount:2,vhhCount:0});
});
