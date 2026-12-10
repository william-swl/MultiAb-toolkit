import { expect, it } from 'vitest';
import { parseLayout } from './editor-layout';

it('recovers defaults from corrupt, missing, or non-object workspace preferences', () => {
  const defaults = { sourceWidth: 296, inspectorWidth: 348, sourceEditorHeight: 164, sequenceDrawerHeight: 340 };
  for (const raw of [null, '{', 'null', 'false', '[]', '"sourceWidth"']) expect(parseLayout(raw)).toEqual(defaults);
});

it('validates workspace dimensions individually', () => {
  expect(parseLayout('{"sourceWidth":999,"inspectorWidth":276,"sourceEditorHeight":133.8,"sequenceDrawerHeight":1e999}'))
    .toEqual({ sourceWidth: 460, inspectorWidth: 280, sourceEditorHeight: 134, sequenceDrawerHeight: 340 });
  expect(parseLayout('{"sourceEditorHeight":"96"}'))
    .toMatchObject({ sourceEditorHeight: 164 });
});
