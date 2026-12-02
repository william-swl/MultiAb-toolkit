import { afterEach, expect, test, vi } from 'vitest';
import { bindDomainAnnotations, checkDiagramGeometry, domainAnnotationRequest, layoutAbml, parseAbml } from '@multiab/core';
import type { DomainAnnotation, StructureAnnotations } from '@multiab/core';
import { assess, attachAutomaticNumbering, loadHistory, pinLayout, readSvgMetadata, record, recordNumberingResult, relaxPins, STORAGE_KEY, svgMetadata, travel } from './editor-state';
import type { History } from './editor-state';

const abml = 'VH(3)|CH2(8)-CH3(9)\nASEQ(3)=AC;\nASEQ(8)=GI;\nASEQ(9)=RS;';
const staleDomain: DomainAnnotation = { domain_id: 3, domain_type: 'VH', variable_numbering: [{
  scheme: 'Kabat', source: 'ANARCI', source_version: '1', aseq_sha256: '0'.repeat(64),
  residues: [{ domain_position: 1, position: 1, insertion: '', observed: 'A' }], unnumbered: 1,
}] };
const structure: StructureAnnotations = { version: 1, arms: [], designedDisulfides: [{ from: 3, to: 8, createdPair: false }] };

afterEach(() => vi.unstubAllGlobals());

test('history restores the last valid rendering and saved pins', () => {
  const before: History = { past: [], future: [], present: { text: 'VH', validText: 'VH', pins: { c0d0: { x: 4, y: 7 } } } };
  const edited = record(before, { ...before.present, text: 'VH-BROKEN' });
  expect(assess(edited.present.text).diagnostics).toHaveLength(1);
  expect(edited.present.validText).toBe('VH');
  expect(travel(edited, 'undo').present).toEqual(before.present);
  expect(travel(travel(edited, 'undo'), 'redo').present).toEqual(edited.present);
});

test('opens plain and v1 project metadata and writes v2 structure and numbering independently', async () => {
  expect(readSvgMetadata(svgMetadata(abml))).toEqual({ abml });
  expect(readSvgMetadata(JSON.stringify({ format: 'MultiAb project', version: 1, abml, annotations: structure })))
    .toEqual({ abml, annotations: structure });
  expect(readSvgMetadata(svgMetadata(abml, structure))).toEqual({ abml, annotations: structure });
  const evidence = [staleDomain];
  const metadata = svgMetadata(abml, undefined, evidence);
  expect(JSON.parse(metadata)).toEqual({ format: 'MultiAb project', version: 2, abml, annotations: { domains: evidence } });
  const reopened = readSvgMetadata(metadata);
  expect(reopened).toEqual({ abml, domainAnnotations: evidence });
  expect((await bindDomainAnnotations(assess(reopened.abml).molecule, reopened.domainAnnotations)).get(3)?.stale).toEqual(['Kabat']);
  expect(readSvgMetadata(svgMetadata(abml, structure, evidence))).toEqual({ abml, annotations: structure, domainAnnotations: evidence });
});

test('rejects an unreadable SVG annotation envelope rather than accepting a malformed numbering map', () => {
  expect(() => readSvgMetadata(JSON.stringify({ format: 'MultiAb project', version: 2, abml,
    annotations: { domains: [{ ...staleDomain, variable_numbering: ['Kabat'] }] },
  }))).toThrow('invalid domain annotations');
});

test('restores saved numbering records and pins beside an invalid draft', () => {
  const present = { text: 'VH-BROKEN', validText: abml, pins: { c0d0: { x: 4, y: 7 } }, annotations: structure, domainAnnotations: [staleDomain] };
  const getItem = vi.fn().mockReturnValue(JSON.stringify(present));
  vi.stubGlobal('localStorage', { getItem });
  expect(loadHistory()).toEqual({ past: [], present, future: [] });
  expect(getItem).toHaveBeenCalledWith(STORAGE_KEY);
});

test('numbering-only refresh edits are undoable without losing other evidence or layout', () => {
  const snapshot = { text: abml, validText: abml, pins: { c0d0: { x: 4, y: 7 } }, annotations: structure, domainAnnotations: [staleDomain] };
  const before: History = { past: [], future: [], present: snapshot };
  const input = domainAnnotationRequest(assess(abml).molecule, 1, 0)!;
  const annotation = { domain_id: 8, domain_type: 'CH2', unavailable: ['No match'] };
  const updated = recordNumberingResult(before, { chain: 1, index: 0, input }, annotation);
  expect(updated.present).toEqual({ ...snapshot, domainAnnotations: [staleDomain, annotation] });
  expect(travel(updated, 'undo')).toEqual({ ...before, future: [updated.present] });
  expect(travel(travel(updated, 'undo'), 'redo')).toEqual(updated);
  expect(recordNumberingResult(updated, { chain: 1, index: 0, input }, { ...annotation })).toBe(updated);
});

test('matches the current domain and submitted context before merging a refresh', () => {
  const input = domainAnnotationRequest(assess(abml).molecule, 1, 0)!;
  const annotation = { domain_id: 8, domain_type: 'CH2', unavailable: ['No match'] };
  const target = { chain: 1, index: 0, input };
  const history = (text: string, validText = text): History => ({ past: [], future: [], present: { text, validText, pins: {} } });
  for (const changed of [history(abml.replace('ASEQ(8)=GI;', 'ASEQ(8)=GL;')), history(abml.replace('ASEQ(9)=RS;', 'ASEQ(9)=TS;')),
    history('VH-BROKEN', abml), history('VH(3)\nASEQ(3)=AC;')]) {
    expect(recordNumberingResult(changed, target, annotation)).toBe(changed);
  }
  const unrelated = history(abml.replace('VH(3)', 'VH(3)[NOTE:Keep this]').replace('ASEQ(3)=AC;', 'ASEQ(3)=AD;'));
  expect(recordNumberingResult(unrelated, target, { ...annotation, domain_id: 9 })).toBe(unrelated);
  expect(recordNumberingResult(unrelated, target, annotation).present).toEqual({ ...unrelated.present, domainAnnotations: [annotation] });
});

test('automatic numbering follows its edit through unrelated history without creating an Undo step', () => {
  const original: History = { past: [], future: [], present: { text: abml, validText: abml, pins: {} } };
  const editedText = abml.replace('ASEQ(8)=GI;', 'ASEQ(8)=GL;');
  const edited = record(original, { ...original.present, text: editedText, validText: editedText });
  const unrelated = record(edited, { ...edited.present, pins: { c0d0: { x: 1, y: 2 } } });
  const input = domainAnnotationRequest(assess(editedText).molecule, 1, 0)!;
  const results = [{ target: { chain: 1, index: 0, input }, annotation: { domain_id: 8, domain_type: 'CH2' } }];
  expect(attachAutomaticNumbering(original, results)).toBe(original);
  const numbered = attachAutomaticNumbering(unrelated, results);
  expect(numbered.present.domainAnnotations).toEqual([results[0]!.annotation]);
  const previousEdit = travel(numbered, 'undo');
  expect(previousEdit.present.domainAnnotations).toEqual(numbered.present.domainAnnotations);
  expect(travel(previousEdit, 'undo').present).toBe(original.present);
  expect(travel(previousEdit, 'redo')).toEqual(numbered);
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
