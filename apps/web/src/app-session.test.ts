import { expect, test } from 'vitest';
import { removeGroup, readSession, writeSession, emptyWorkspace } from './app-session';
import { serializeEditorSession } from './editor-state';
const snapshot = { text: 'VHH.a(1)', validText: 'VHH.a(1)', pins: {} };
test('global and editor-only session scope', () => {
  expect(readSession(serializeEditorSession(snapshot)).workspace).toBeUndefined();
  const state = emptyWorkspace();
  state.activeView = 'assemble';
  const content = writeSession(snapshot, state);
  expect(readSession(content).workspace).toEqual(state);
  expect(() => readSession(content.replace('"version":3', '"version":4'))).toThrow();
  state.design.bindings.a = 'missing';
  expect(() => readSession(writeSession(snapshot, state))).toThrow();
});
test('optional sections default empty and repeated row indices remain independent', () => {
  const workspace = emptyWorkspace();
  const group = (id: string) => ({
    origin: 'parsed' as const,
    id,
    name: id,
    filename: 'same',
    created: new Date(0).toISOString(),
    rows: [
      {
        id,
        index: 0,
        original: 'VHH.a(1)',
        source: 'VHH.a(1)',
        status: 'pass' as const,
        messages: [],
        warnings: [],
        statusReasons: [],
        classificationReviews: [],
        svg: 'untrusted',
      },
    ],
  });
  workspace.groups = [group('one'), group('two')];
  const parsed = JSON.parse(writeSession(snapshot, workspace));
  delete parsed.design;
  expect(readSession(JSON.stringify(parsed)).workspace?.groups.map((g) => g.rows[0]?.id)).toEqual(['one', 'two']);
  expect(parsed.groups[0].rows[0].svg).toBeUndefined();
  parsed.groups[1].id = 'one';
  expect(() => readSession(JSON.stringify(parsed))).toThrow();
});

test('v2 merges design then parse and upgrades the active view', () => {
  const old = { ...JSON.parse(writeSession(snapshot, emptyWorkspace())), version: 2, activeView: 'batch-parse' };
  const g = { name: 'test', created: '', filename: '', rows: [] };
  old.designGroups = [{ ...g, id: 'd' }];
  old.parseGroups = [{ ...g, id: 'p' }];
  const w = readSession(JSON.stringify(old)).workspace!;
  expect(w.activeView).toBe('collection');
  expect(w.groups.map((g) => g.origin)).toEqual(['assembled', 'parsed']);
});

test('old inline batch data is split immediately before a v3 re-export', () => {
  const old = JSON.parse(writeSession(snapshot, emptyWorkspace()));
  const source = 'VHH.a(1)\nASEQ(1)=ACDE;';
  const row = {
    id: 'a',
    index: 0,
    source,
    original: source,
    status: 'pass',
    warnings: [],
    messages: [],
    classificationReviews: [],
    statusReasons: [],
  };
  old.version = 2;
  old.includeSequences=true;
  old.activeView='batch-design';
  old.parseGroups = [{ name: 'x', filename: '', id: 'p', created: '', rows: [row] }];
  const state = readSession(JSON.stringify(old)).workspace!;
  expect(state.groups[0]!.rows[0]).toMatchObject({
    source: 'VHH.a(1)',
    original: 'VHH.a(1)',
    sequences: [{ kind: 'ASEQ', id: 1, value: 'ACDE' }],
  });
  expect(state.activeView).toBe('assemble');
  expect(writeSession(snapshot, state)).not.toMatch(/ASEQ\(|includeSequences/);
});

test('deletion uses the latest active ID independently of the expanded card', () => {
  const groups = ['a', 'b'].map(id => ({ id, name: id, origin: 'parsed' as const, filename: '', created: '', rows: [] }));
  const state = { ...emptyWorkspace(), groups, activeGroup: 'b' };
  for (const [id, active, remaining] of [['a', 'b', ['b']], ['b', undefined, ['a']], [undefined, undefined, []]] as const) {
    const next = removeGroup(state, id);
    const restored = readSession(writeSession(snapshot, next)).workspace!;
    expect(restored.groups.map(g => g.id)).toEqual(remaining);
    expect(restored.activeGroup).toBe(active);
  }
  expect(() => readSession(writeSession(snapshot, { ...state, activeGroup: 'missing' }))).toThrow();
});

test('interrupted work has an explicit reason and no endpoint', () => {
  const state = emptyWorkspace();
  state.design.units.push({ id:'1', group:'', name:'A', rawH:'AAA', rawL:'', vh:'AAA', vl:'', notes:'', state:'pending' });
  const restored = readSession(writeSession(snapshot,state)).workspace!;
  expect(restored.design.units[0]).toMatchObject({state:'failed',failure:{code:'bdInterrupted'}});
});
