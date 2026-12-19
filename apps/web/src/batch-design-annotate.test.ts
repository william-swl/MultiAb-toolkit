import { test, expect } from 'vitest';
import { trimUnit } from './batch-design-annotate';
import { scheduleAnnotations } from './batch-design-annotate';
import type { Unit } from './batch-design-state';

test('trim retains the original inputs', () => {
  const unit = trimUnit(
    { id: 'x', group: 'g', name: 'n', vh: 'DAAA', vl: '', rawH: 'DAAA', rawL: '', notes: '', state: 'pending' },
    { abml: 'VHH.a(1)', pending: [], id: 'x', specificity_note: '', sequences: [{ id: 1, kind: 'ASEQ', value: 'AAA' }] }
  );
  expect(unit.rawH).toBe('DAAA');
  expect(unit.vh).toBe('AAA');
});
test('review retains trimmed VL type and ambiguous heavy evidence', () => {
  const u = trimUnit(
    { id: '1', name: 'sample', group: 'g', rawH: 'DAAA', rawL: 'AGGG', vh: 'DAAA', vl: 'AGGG', notes: '', state: 'pending' },
    {
      id: '1',
      abml: 'VH.a(1:2)|VL.a(2:1)',
      pending: [],
      specificity_note: '',
      domainMetadata: { 2: { lightType: 'lambda' } },
      sequences: [
        { kind: 'ASEQ', id: 1, value: 'AAA' },
        { kind: 'ASEQ', id: 2, value: 'GGG' },
      ],
      domainAnnotations: [
        { domain_type: 'VH', domain_id: 1, classification_review: { current: 'VH', alternate: 'VHH', rule: 'contextual' } },
      ],
    }
  );
  expect(u).toMatchObject({ vl: 'GGG', lightType: 'lambda', state: 'review' });
});
test('two annotations at a time, stale results discarded and failures retryable', async () => {
  const units: Unit[] = ['1', '2', '3'].map(id => ({
    id,
    name: id,
    group: '',
    notes: '',
    rawH: 'AAA',
    rawL: '',
    vh: 'AAA',
    vl: '',
    state: 'pending',
  }));
  const running = new Map<Unit, AbortController>();
  const pending = new Map<string, ReturnType<typeof Promise.withResolvers<Unit>>>();
  const results: Unit[] = [];
  const run = () =>
    scheduleAnnotations(
      units,
      running,
      (_, u) => results.push(u),
      u => {
        const job = Promise.withResolvers<Unit>();
        pending.set(u.id, job);
        return job.promise;
      }
    );
  run();
  expect(running.size).toBe(2);
  const deleted = units.shift()!;
  run();
  expect([...running.keys()].map(u => u.id)).toEqual(['2', '3']);
  pending.get('1')!.resolve(deleted);
  pending.get('2')!.reject(Error('offline'));
  await Promise.resolve();
  expect(results.map(u => u.state)).toEqual(['failed']);
  units[0] = { ...results[0]!, state: 'pending' };
  run();
  pending.get('2')!.resolve({ ...units[0], state: 'ready' });
  await Promise.resolve();
  expect(results.at(-1)?.state).toBe('ready');
});

test('metadata-only edits reuse an in-flight request but a different sequence aborts it',async()=>{
  const initial:Unit={id:'a',name:'Old',rawH:'AA',rawL:'',vh:'AA',vl:'',group:'',notes:'',state:'pending'};
  const active=new Map<Unit,AbortController>();
  const reply=Promise.withResolvers<Unit>();
  const results:Unit[]=[];
  let requests=0;
  const run=(unit:Unit)=>scheduleAnnotations([unit],active,(_,u)=>results.push(u),()=>{requests++;return reply.promise});
  run(initial);
  run({...initial,name:'New'});
  expect(requests).toBe(1);
  reply.resolve({...initial,state:'ready',vh:'A'});
  await Promise.resolve();
  expect(results[0]).toMatchObject({name:'New',vh:'A',state:'ready'});
  run(initial);
  const controller=active.get(initial)!;
  run({...initial,rawH:'CC',vh:'CC'});
  expect(controller.signal.aborted).toBe(true);
});

test('a sequence mismatch is distinct from a connection failure', () => {
  expect(() => trimUnit(
    { id: 'x', group: 'g', name: 'n', vh: 'AAA', vl: '', rawH: 'AAA', rawL: '', notes: '', state: 'pending' },
    { abml: 'VHH.a(1)', pending: [], id: 'x', specificity_note: '', sequences: [{ id: 1, kind: 'ASEQ', value: 'DDD' }] }
  )).toThrow(/domains do not match/);
});
