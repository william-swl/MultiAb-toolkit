import { test, expect } from 'vitest';
import { formatName, undoDesign, pairs, parseUnits, template, formatKey, swap } from './batch-design-state';
import { compatible, emptyDesign, generate, withFormats } from './batch-design-state';
import { validateDesign } from './app-session';

test('pair count is independent of labels and order', () => {
  expect(pairs(['a'])).toHaveLength(0);
  expect(pairs(['a', 'c', 'e', 'f'])).toHaveLength(6);
  const f = { id: '1', origin: 'editor' as const, abml: 'VH.a(1)|VH.c(2)|VH.f(3)' };
  const g = swap(f, 'a', 'f');
  expect(formatKey(swap(g, 'f', 'a'))).toBe(formatKey(f));
  expect(formatKey(g)).not.toBe(formatKey(f));
});
test('template preserves group and rejects unknown genes', () => {
  const rows = parseUnits(template + 'A,test,AAA,GGG,IGLC2,\nB,other,AAA,,IGLC9,\n');
  expect(rows[0]?.unit?.group).toBe('A');
  expect(rows[1]?.unit).toBeUndefined();
});
test('validates VHH presence, counts and distinct mappings on restore', () => {
  const f = { origin: 'library' as const, id: '1', abml: 'VH.a(1:2)|VL.a(2:1)|VH.c(3:4)|VL.c(4:3)' };
  expect(compatible([f, { ...f, abml: 'VHH.a(1)|VHH.c(2)' }])).toBe(false);
  expect(compatible([f, { ...f, abml: 'VH.a(1:2)|VL.a(2:1)' }])).toBe(false);
  const d = withFormats(emptyDesign(), [f, swap(f, 'c', 'a')]);
  d.units = ['a', 'c'].map(id => ({
    name: id,
    id,
    group: 'g',
    notes: '',
    rawH: 'AAA',
    vh: 'AAA',
    rawL: 'GGG',
    vl: 'GGG',
    state: 'ready',
  }));
  d.bindings = { a: 'a', c: 'c' };
  d.antigens = { a: 'Alpha', c: 'Gamma' };
  const rows = generate(validateDesign(JSON.parse(JSON.stringify(d))));
  expect(rows[1]?.id).toContain('_swap_a-c');
  expect(rows.map(x => x.source.split('|')[0])).toEqual(['VH.a(1:2)[ANTI:Alpha]', 'VH.c(1:2)[ANTI:Gamma]']);
  d.units[0]!.vh = 'CCC';
  expect(rows[0]?.sequences?.[0]?.value).toBe('AAA');
});

test('different swap paths reach the same format while engineering changes stay distinct', () => {
  const f = { id: 'x', origin: 'library' as const, abml: 'VHH.a(1)|VHH.c(2)|VHH.f(3)' };
  const one = swap(swap(f, 'a', 'c'), 'c', 'f');
  const two = swap(swap(f, 'a', 'f'), 'a', 'c');
  expect(formatName(one)).toBe('library_a-f_c-a_f-c');
  expect(formatName({ ...f, slotMap: { f: 'c', b: 'a', a: 'b', c: 'f' } })).toBe('library_swap_a-b_c-f');
  expect(formatName({ ...f, moleculeName: 'IgG1 KiH CrossMab (CH1–CL)', slotMap: { b: 'a', a: 'b' } }))
    .toBe('IgG1 KiH CrossMab (CH1–CL)_swap_a-b');
  expect(one.slotMap).toEqual({ a: 'f', c: 'a', f: 'c' });
  expect(two.slotMap).toEqual(one.slotMap);
  expect(formatKey(one)).toEqual(formatKey(two));
  expect(formatKey({ ...one, origin: 'editor', moleculeName: 'alias' })).toBe(formatKey(one));
  expect(formatKey({ ...one, sequences: [{ kind: 'ASEQ', id: 1, value: 'AAA' }] })).not.toBe(formatKey(one));
});

import { newUnit, editUnit } from './batch-design-state';
test('metadata edits preserve trimmed sequence and annotation identity', () => {
  const old = { ...newUnit(['', 'A', 'AAA', 'GGG']), vh: 'AA', fr: true, state: 'ready' as const };
  expect(editUnit(old, newUnit(['B', 'C', 'aa a', 'ggg', 'IGKC']))).toEqual({
    ...old,
    group: 'B',
    name: 'C',
    clOverride: 'IGKC',
  });
  expect(editUnit(old, newUnit(['', 'C', 'AT', 'GG']))).toEqual({ ...newUnit(['', 'C', 'AT', 'GG']), id: old.id });
  expect(parseUnits(template + 'A,B,AAA,GGG,INVALID,')[0]?.error).toBe('cl_override');
});

test('undo merges background annotations by ID and rejects later user edits', () => {
  const a = newUnit(['g','A','AAA']);
  const b = newUnit(['g','B','CCC']);
  const before = { ...emptyDesign(), units: [a,b], bindings: { a: a.id } };
  const after = { ...before, units: [b], bindings: {} };
  const done = { ...b, state: 'ready' as const, vh: 'CC' };
  expect(undoDesign(before, after, { ...after, units: [done] })).toEqual({ ...before, units: [a,done] });
  expect(undoDesign(before, after, { ...after, units: [{ ...done, name:'new' }] })).toBeUndefined();
});
test('shared slots reject reversed mixed formats and incomplete arms', () => {
  const f = { origin: 'library' as const, id: 'mixed', abml: 'VH.a(1:2)|VL.a(2:1)|VHH.b(3)' };
  expect(compatible([f])).toBe(true);
  expect(compatible([f, swap(f,'a','b')])).toBe(false);
  expect(compatible([f,{...f,abml:'VHH.a(1)|VHH.b(2)'}])).toBe(false);
  expect(compatible([{...f, abml:'VH.a(1)'}])).toBe(false);
});

test('manual and CSV units enforce the displayed residue limit', () => {
  expect(() => newUnit(['','test','A'.repeat(2501)])).toThrow('vh_or_vhh');
  expect(() => newUnit(['','test','AAA','G'.repeat(2501)])).toThrow('vl');
});
