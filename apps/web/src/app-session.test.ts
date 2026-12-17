import { expect, test } from 'vitest';
import { readSession, writeSession, emptyWorkspace } from './app-session';
import { serializeEditorSession } from './editor-state';
const snapshot = { text: 'VHH.a(1)', validText: 'VHH.a(1)', pins: {} };
test('global and editor-only session scope', () => {
  expect(readSession(serializeEditorSession(snapshot)).workspace).toBeUndefined();
  const state = emptyWorkspace();
  state.activeView = 'batch-design';
  const content = writeSession(snapshot, state);
  expect(readSession(content).workspace).toEqual(state);
  expect(() => readSession(content.replace('"version":2', '"version":3'))).toThrow();
  state.design.bindings.a = 'missing';
  expect(() => readSession(writeSession(snapshot, state))).toThrow();
});
test('optional sections default empty and repeated row indices remain independent', () => {
  const workspace = emptyWorkspace();
  const group = (id: string) => ({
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
  workspace.parseGroups = [group('one'), group('two')];
  const parsed = JSON.parse(writeSession(snapshot, workspace));
  delete parsed.design;
  expect(readSession(JSON.stringify(parsed)).workspace?.parseGroups.map(g => g.rows[0]?.id)).toEqual(['one', 'two']);
  expect(parsed.parseGroups[0].rows[0].svg).toBeUndefined();
  parsed.parseGroups[1].id = 'one';
  expect(() => readSession(JSON.stringify(parsed))).toThrow();
});
