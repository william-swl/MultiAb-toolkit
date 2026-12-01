import { expect, test } from 'vitest';
import { checkDiagramGeometry, layoutAbml, parseAbml } from '@multiab/core';
import { assess, pinLayout, record, relaxPins, travel } from './editor-state';
import type { History } from './editor-state';

test('history restores the last valid rendering and saved pins', () => {
  const before: History = { past: [], future: [], present: { text: 'VH', validText: 'VH', pins: { c0d0: { x: 4, y: 7 } } } };
  const edited = record(before, { ...before.present, text: 'VH-BROKEN' });
  expect(assess(edited.present.text).diagnostics).toHaveLength(1);
  expect(edited.present.validText).toBe('VH');
  expect(travel(edited, 'undo').present).toEqual(before.present);
  expect(travel(travel(edited, 'undo'), 'redo').present).toEqual(edited.present);
});

test('relax repositions an unpinned neighbor without moving the pin', () => {
  const layout = layoutAbml(parseAbml('VH-CH1').molecule);
  const pins = { c0d0: { x: 0, y: 58 } };
  const result = relaxPins(layout, pins);
  expect(result.c0d0).toEqual(pins.c0d0);
  expect(result.c0d1?.y).toBeGreaterThan(30);
  expect(pinLayout(layout, result).nodes[1]?.y).toBeGreaterThan(pinLayout(layout, pins).nodes[1]?.y ?? Infinity);
});

test('resolves a pinned CH2 glycan overlap without moving the pinned domain', () => {
  const layout = layoutAbml(parseAbml('CH2-CH3').molecule);
  const pins = { c0d0: { x: 0, y: 6 } };
  expect(checkDiagramGeometry(pinLayout(layout, pins))).toEqual(['overlap:glycan:c0d0:c0d1']);
  expect(relaxPins(layout, pins, false)).toEqual(pins);
  const adjusted = relaxPins(layout, pins);
  expect(adjusted.c0d0).toEqual(pins.c0d0);
  expect(adjusted.c0d1?.y).toBeGreaterThan(0);
  expect(checkDiagramGeometry(pinLayout(layout, adjusted))).toEqual([]);
});
