import { afterEach, expect, test, vi } from 'vitest';
import { ABML_LIBRARY, aseqSha256, bindDomainAnnotations, bindDomainAnnotationsSync, checkDiagramGeometry, domainAnnotationRequest, layoutAbml, parseAbml, validatedStructureAnnotations } from '@multiab/core';
import type { DomainAnnotation, StructureAnnotations } from '@multiab/core';
import { appendLibraryProject, assess, attachAutomaticNumbering, canSetFcSubclass, keepsImportedSequence, libraryProject, loadHistory, pinLayout, readSvgMetadata, record, recordNumberingResult, relaxPins, retainSourceMetadata, sequenceProvenance, STORAGE_KEY, svgMetadata, tidyProject, travel } from './editor-state';
import type { EditorSnapshot, History } from './editor-state';

const abml = 'VH(3)|CH2(8)-CH3(9)';
const sequences = [
  { kind: 'ASEQ' as const, id: 3, value: 'AC' },
  { kind: 'ASEQ' as const, id: 8, value: 'GI' },
  { kind: 'ASEQ' as const, id: 9, value: 'RS' },
];
const legacyAbml = `${abml}\nASEQ(3)=AC;\nASEQ(8)=GI;\nASEQ(9)=RS;`;
const staleDomain: DomainAnnotation = { domain_id: 3, domain_type: 'VH', variable_numbering: [{
  scheme: 'Kabat', source: 'ANARCI', source_version: '1', aseq_sha256: '0'.repeat(64),
  residues: [{ domain_position: 1, position: 1, insertion: '', observed: 'A' }], unnumbered: 1,
}] };
const structure: StructureAnnotations = { version: 1, arms: [], disulfides: [{
  left: { domainId: 3, position: 2, sequence: 'AC', chain: '1', chainPosition: 2 },
  right: { domainId: 8, position: 1, sequence: 'C', chain: '2', chainPosition: 1 },
  evidence: 'canonical', source: 'Fixture',
}] };

afterEach(() => vi.unstubAllGlobals());

// docs/abml-grammar.md#tidy-与-mini
test('Tidy remaps sequences, residue endpoints and owned peers through a v2 SVG round trip', () => {
  const text = 'CH3(9:4){1}[NOTE:Retain this]|CH3(4:9){1}';
  const original: EditorSnapshot = {
    text, validText: text, pins: { c0d0: { x: 8, y: 10 } }, moleculeName: 'Fixture',
    sequences: [{ id: 9, kind: 'ASEQ', value: 'AC' }, { id: 4, kind: 'ASEQ', value: 'CG' }],
    domainMetadata: { 9: { subclass: 'IgG4', kihDisulfideOwned: 4 }, 4: { subclass: 'IgG4' } },
    annotations: { version: 1, arms: [], disulfides: [{
      left: { domainId: 9, position: 2, sequence: 'AC', chain: '1', chainPosition: 2 },
      right: { domainId: 4, position: 1, sequence: 'CG', chain: '2', chainPosition: 1 }, source: 'Fixture', evidence: 'canonical',
    }] },
  };
  const tidied = tidyProject(original);
  const reopened = readSvgMetadata(svgMetadata(tidied.text, tidied));
  expect(reopened.abml).toBe('CH3(1:2){1}[NOTE:Retain this]|CH3(2:1){1}');
  expect(reopened.domainMetadata).toEqual({ 1: { subclass: 'IgG4', kihDisulfideOwned: 2 }, 2: { subclass: 'IgG4' } });
  expect(reopened.sequences?.map(({ id }) => id)).toEqual([1, 2]);
  expect(reopened.annotations?.disulfides?.[0]).toMatchObject({ left: { domainId: 1 }, right: { domainId: 2 } });
  expect(reopened.pins).toEqual(original.pins);
  expect(reopened.moleculeName).toBe(original.moleculeName);
  expect(original.domainMetadata?.[9]?.kihDisulfideOwned).toBe(4);
});

test('removing a controlled preset from the source retires its baseline and preserves the reference', () => {
  const before = parseAbml('CH2*(7)[MOD:ENHANCEFCRN,NOTE:YTE]').molecule;
  const after = parseAbml('CH2(7)[NOTE:Retain this]').molecule;
  const model = retainSourceMetadata(after, before, { 7: {
    subclass: 'IgG1', presets: { YTE: true },
    fcEdits: [{ preset: 'YTE', subclass: 'IgG1', mode: 'ref', fromChars: 'MST', owned: [0, 1, 2], annotation: true }],
  } });
  expect(model.chains[0]?.domains[0]?.metadata).toEqual({ subclass: 'IgG1' });
});

test.each(['scfv', 'fab-igg1', 'fc-igg1', 'igg1-kih-crossmab-2-1'])('appends %s with current layout and verified evidence', id => {
  const base = ABML_LIBRARY[0]!;
  const entry = ABML_LIBRARY.find(candidate => candidate.id === id)!;
  const current = { text: base.abml, validText: base.abml, ...libraryProject(base), pins: { c0d0: { x: 59, y: 3 } }, moleculeName: 'Bench' };
  const { snapshot, firstAdded } = appendLibraryProject(current, entry)!;
  expect(firstAdded).toEqual({ chain: 4, index: 0 });
  expect(snapshot).toMatchObject({ moleculeName: current.moleculeName, pins: current.pins, provenance: current.provenance });
  const { molecule, diagnostics } = assess(snapshot.text, snapshot.sequences);
  expect(diagnostics).toEqual([]);
  const source = assess(entry.abml, entry.sequences).molecule;
  expect(molecule.chains.slice(4).map(chain => chain.domains.map(domain => domain.specificity)))
    .toEqual(source.chains.map(chain => chain.domains.map(domain => domain.specificity)));
  expect([...bindDomainAnnotationsSync(molecule, snapshot.domainAnnotations).values()].every(binding => binding.status === 'valid')).toBe(true);
  expect(validatedStructureAnnotations(molecule, snapshot.annotations)).toBe(snapshot.annotations);
  expect(snapshot.annotations?.arms.length).toBe(entry.annotations?.arms.length ?? 0);
  expect(snapshot.annotations?.disulfides?.length).toBe(4 + (entry.annotations?.disulfides?.length ?? 0));
});

test('loads into empty Library canvases, rejects an invalid draft, and locks validated appended Fc references', () => {
  const entry = ABML_LIBRARY.find(candidate => candidate.id === 'fc-igg1')!;
  const empty = { text: '', validText: '', pins: {} };
  expect(appendLibraryProject(empty, entry)).toMatchObject({ wasEmpty: true, snapshot: { text: entry.abml, provenance: { source: 'library' } } });
  expect(appendLibraryProject({ ...empty, text: 'BROKEN' }, entry)).toBeUndefined();
  expect(appendLibraryProject({ ...empty, text: 'VH.a(1)', validText: 'VH.a(1)', provenance: { source: 'abml-paste' } }, entry))
    .toMatchObject({ snapshot: { provenance: { source: 'abml-paste', backendAnnotation: 'fc-domain' } } });
});

test('opens the annotated Library IgG1 at startup and preserves Library provenance through storage and SVG', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const igg = ABML_LIBRARY[0]!;
  expect(igg.id).toBe('igg1');
  const initial = loadHistory().present;
  expect(initial).toEqual({ text: igg.abml, validText: igg.abml, pins: {}, ...libraryProject(igg) });
  expect(initial.provenance).toEqual({ source: 'library', backendAnnotation: 'whole-chain' });
  expect(canSetFcSubclass(initial)).toBe(false);
  const cross = ABML_LIBRARY.find(({ id }) => id === 'igg1-kih-crossmab-2-1')!;
  const project = libraryProject(cross);
  const loaded = { text: cross.abml, validText: cross.abml, pins: {}, ...project };
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(loaded) });
  expect(loadHistory().present).toEqual(loaded);
  expect(readSvgMetadata(svgMetadata(cross.abml, project))).toEqual({ abml: cross.abml, ...project });
});

test('history restores the last valid rendering and saved pins', () => {
  const before: History = { past: [], future: [], present: { text: 'VH', validText: 'VH', pins: { c0d0: { x: 4, y: 7 } } } };
  const edited = record(before, { ...before.present, text: 'VH-BROKEN' });
  expect(assess(edited.present.text).diagnostics).toHaveLength(1);
  expect(edited.present.validText).toBe('VH');
  expect(travel(edited, 'undo').present).toEqual(before.present);
  expect(travel(travel(edited, 'undo'), 'redo').present).toEqual(edited.present);
});

// Regression for 981263e: rebuilt pins with the same offsets used to add an empty Undo step.
test('equal pins in a new object do not add an Undo step, while a moved pin does', () => {
  const before: History = { past: [], future: [], present: { text: 'VH', validText: 'VH', pins: { c0d0: { x: 4, y: 7 } } } };
  expect(record(before, { ...before.present, pins: { c0d0: { x: 4, y: 7 } } })).toBe(before);
  const moved = record(before, { ...before.present, pins: { c0d0: { x: 5, y: 7 } } });
  expect(moved.past).toEqual([before.present]);
  expect(record(before, { ...before.present, pins: {} }).past).toHaveLength(1);
});

// docs/feature-map.md#分子名称与单分子导出
test('records the molecule name independently of AbML and restores it from storage and project SVG', () => {
  const before: History = { past: [], future: [], present: { text: abml, validText: abml, sequences, pins: {} } };
  const moleculeName = '候选分子 <A&B>';
  const named = record(before, { ...before.present, moleculeName });
  expect(travel(named, 'undo')).toEqual({ ...before, future: [named.present] });
  expect(travel(travel(named, 'undo'), 'redo')).toEqual(named);
  expect(record(named, { ...named.present })).toBe(named);
  expect(readSvgMetadata(svgMetadata(abml, { sequences, moleculeName: `  ${moleculeName}\n` }))).toEqual({ abml, sequences, moleculeName });
  expect(readSvgMetadata(svgMetadata(abml))).toEqual({ abml });
  for (const [value, expected] of [[undefined, undefined], [17, undefined], ['\t', undefined],
    [` ${moleculeName} `, moleculeName], ['候'.repeat(99), '候'.repeat(80)]]) {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ ...before.present, moleculeName: value }) });
    expect(loadHistory().present.moleculeName).toBe(expected);
  }
});

test('opens plain and v1 project metadata and writes v2 structure and numbering independently', async () => {
  expect(readSvgMetadata(svgMetadata(abml))).toEqual({ abml });
  expect(readSvgMetadata(svgMetadata(legacyAbml))).toEqual({ abml, sequences });
  const provenance = { source: 'unknown', backendAnnotation: 'legacy' };
  expect(readSvgMetadata(JSON.stringify({ format: 'MultiAb project', version: 1, abml: legacyAbml, annotations: structure })))
    .toEqual({ abml, sequences, annotations: structure, provenance });
  expect(readSvgMetadata(svgMetadata(abml, { sequences, annotations: structure }))).toEqual({ abml, sequences, annotations: structure, provenance });
  const evidence = [staleDomain];
  const metadata = svgMetadata(abml, { sequences, domainAnnotations: evidence });
  expect(JSON.parse(metadata)).toEqual({ format: 'MultiAb project', version: 2, abml, sequences, annotations: { domains: evidence } });
  const reopened = readSvgMetadata(metadata);
  expect(reopened).toEqual({ abml, sequences, domainAnnotations: evidence, provenance: { source: 'unknown', backendAnnotation: 'legacy' } });
  expect((await bindDomainAnnotations(assess(reopened.abml, reopened.sequences).molecule, reopened.domainAnnotations)).get(3)?.stale).toEqual(['Kabat']);
  expect(readSvgMetadata(svgMetadata(abml, { sequences, annotations: structure, domainAnnotations: evidence }))).toEqual({ abml, sequences, annotations: structure, domainAnnotations: evidence, provenance: reopened.provenance });
});

test('rejects an unreadable SVG numbering list and isolates damaged entries in a readable list', () => {
  expect(() => readSvgMetadata(JSON.stringify({ format: 'MultiAb project', version: 2, abml,
    annotations: { domains: { ...staleDomain, variable_numbering: ['Kabat'] } },
  }))).toThrow('invalid domain annotations');
  const recovered = readSvgMetadata(JSON.stringify({ format: 'MultiAb project', version: 2, abml, sequences,
    annotations: { domains: [staleDomain, { domain_id: 8, domain_type: 'CH2', eu: {} }] },
  }));
  expect(recovered).toMatchObject({ abml, sequences, domainAnnotations: [staleDomain], domainNumberingIssues: [{ kind: 'damaged-domain', id: 8 }] });
});

test('restores saved numbering records and pins beside an invalid draft', () => {
  const present = { text: 'VH-BROKEN', validText: abml, sequences, pins: { c0d0: { x: 4, y: 7 } }, annotations: structure, domainAnnotations: [staleDomain] };
  const getItem = vi.fn().mockReturnValue(JSON.stringify(present));
  vi.stubGlobal('localStorage', { getItem });
  expect(loadHistory()).toEqual({ past: [], present: { ...present, provenance: { source: 'unknown', backendAnnotation: 'legacy' } }, future: [] });
  expect(getItem).toHaveBeenCalledWith(STORAGE_KEY);
});

test('numbering-only refresh edits are undoable without losing other evidence or layout', () => {
  const snapshot = { text: abml, validText: abml, sequences, pins: { c0d0: { x: 4, y: 7 } }, annotations: structure, domainAnnotations: [staleDomain] };
  const before: History = { past: [], future: [], present: snapshot };
  const input = domainAnnotationRequest(assess(abml, sequences).molecule, 1, 0)!;
  const annotation = { domain_id: 8, domain_type: 'CH2', unavailable: ['No match'] };
  const updated = recordNumberingResult(before, { chain: 1, index: 0, input }, annotation);
  expect(updated.present).toEqual({ ...snapshot, actionLabel: 'historyNumbering', domainAnnotations: [staleDomain, annotation] });
  expect(travel(updated, 'undo')).toEqual({ ...before, future: [updated.present] });
  expect(travel(travel(updated, 'undo'), 'redo')).toEqual(updated);
  expect(recordNumberingResult(updated, { chain: 1, index: 0, input }, { ...annotation })).toBe(updated);
});

// docs/antibody-engineering-qa.md#vhvhh-分类与复核
test('numbering refresh retains an unresolved VH/VHH review for the same ASEQ', async () => {
  const text = 'VHH(1)';
  const seq = [{ kind: 'ASEQ' as const, id: 1, value: 'AC' }];
  const molecule = assess(text, seq).molecule;
  const input = domainAnnotationRequest(molecule, 0, 0)!;
  const target = { chain: 0, index: 0, input };
  const review: DomainAnnotation = { domain_id: 1, domain_type: 'VHH',
    classification_review: { current: 'VHH', alternate: 'VH', rule: 'topology' } };
  const history: History = { past: [], future: [], present: { text, validText: text, sequences: seq, pins: {}, domainAnnotations: [review] } };
  const annotation: DomainAnnotation = { domain_id: 1, domain_type: 'VHH',
    variable_numbering: [{ ...staleDomain.variable_numbering![0]!, aseq_sha256: await aseqSha256('AC') }] };
  const expected = { ...review, variable_numbering: annotation.variable_numbering };
  expect(recordNumberingResult(history, target, annotation).present.domainAnnotations).toEqual([expected]);
  expect(attachAutomaticNumbering(history, [{ target, annotation }]).present.domainAnnotations).toEqual([expected]);
});

test('matches the current domain and submitted context before merging a refresh', () => {
  const input = domainAnnotationRequest(assess(abml, sequences).molecule, 1, 0)!;
  const annotation = { domain_id: 8, domain_type: 'CH2', unavailable: ['No match'] };
  const target = { chain: 1, index: 0, input };
  const history = (text: string, seqs = sequences, validText = text): History => ({ past: [], future: [], present: { text, validText, sequences: seqs, pins: {} } });
  const replaceSeq = (id: number, value: string) => sequences.map(item => item.id === id ? { ...item, value } : item);
  for (const changed of [history(abml, replaceSeq(8, 'GL')), history(abml, replaceSeq(9, 'TS')),
    history('VH-BROKEN', sequences, abml), history('VH(3)', [sequences[0]!])]) {
    expect(recordNumberingResult(changed, target, annotation)).toBe(changed);
  }
  const unrelated = history(abml.replace('VH(3)', 'VH(3)[NOTE:Keep this]'), replaceSeq(3, 'AD'));
  expect(recordNumberingResult(unrelated, target, { ...annotation, domain_id: 9 })).toBe(unrelated);
  expect(recordNumberingResult(unrelated, target, annotation).present).toEqual({ ...unrelated.present, actionLabel: 'historyNumbering', domainAnnotations: [annotation] });
});

test('automatic numbering follows its edit through unrelated history without creating an Undo step', () => {
  const original: History = { past: [], future: [], present: { text: abml, validText: abml, sequences, pins: {} } };
  const editedSequences = sequences.map(item => item.id === 8 ? { ...item, value: 'GL' } : item);
  const edited = record(original, { ...original.present, sequences: editedSequences });
  const unrelated = record(edited, { ...edited.present, pins: { c0d0: { x: 1, y: 2 } } });
  const input = domainAnnotationRequest(assess(abml, editedSequences).molecule, 1, 0)!;
  const results = [{ target: { chain: 1, index: 0, input }, annotation: { domain_id: 8, domain_type: 'CH2' } }];
  expect(attachAutomaticNumbering(original, results)).toBe(original);
  const numbered = attachAutomaticNumbering(unrelated, results);
  expect(numbered.present.domainAnnotations).toEqual([results[0]!.annotation]);
  const previousEdit = travel(numbered, 'undo');
  expect(previousEdit.present.domainAnnotations).toEqual(numbered.present.domainAnnotations);
  expect(travel(previousEdit, 'undo').present).toBe(original.present);
  expect(travel(previousEdit, 'redo')).toEqual(numbered);
});

test('a provenance-only change is recorded and survives project export and local recovery', () => {
  const before: History = { past: [], future: [], present: { text: abml, validText: abml, sequences, pins: {} } };
  const pasted = record(before, { ...before.present, provenance: { source: 'abml-paste' } });
  expect(canSetFcSubclass(pasted.present)).toBe(true);
  expect(canSetFcSubclass(travel(pasted, 'undo').present)).toBe(true);
  expect(travel(travel(pasted, 'undo'), 'redo')).toEqual(pasted);
  for (const provenance of [pasted.present.provenance, { source: 'sequences', backendAnnotation: 'whole-chain' } as const]) {
    const present = { ...pasted.present, provenance,
      ...(provenance?.backendAnnotation ? { domainAnnotations: [staleDomain] } : {}) };
    const project = readSvgMetadata(svgMetadata(abml, present));
    expect(project.provenance).toEqual(provenance);
    expect(canSetFcSubclass(project)).toBe(canSetFcSubclass(present));
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(present) });
    expect(loadHistory().present).toEqual(present);
  }
  expect(readSvgMetadata(svgMetadata(abml, { sequences, provenance: { source: 'sequences', backendAnnotation: 'whole-chain' } })).provenance)
    .toEqual({ source: 'sequences' });
  const invalidProvenance = JSON.stringify({ format: 'MultiAb project', version: 2, abml, sequences, annotations: {},
    provenance: { source: 'abml-paste', backendAnnotation: 'unrecognized' } });
  expect(canSetFcSubclass(readSvgMetadata(invalidProvenance))).toBe(true);
});

async function validEvidence(domain_id: number, domain_type: string, sequence: string): Promise<DomainAnnotation> {
  const digest = await aseqSha256(sequence);
  return { domain_id, domain_type, eu: { scheme: 'EU', reference: 'test', reference_sha256: digest, aseq_sha256: digest,
    unnumbered: 1, residues: [{ domain_position: 1, eu: 100, observed: sequence[0]!, reference: sequence[0]! }], substitutions: [], deletions: [] } };
}

test.each(['H', 'CH2', 'CH3', 'CH1', 'VH', 'VL'])('only an applied, bound Fc result can lock subclass selection (%s)', async (type) => {
  const text = `${type}(1)\nASEQ(1)=AC;`;
  const molecule = assess(text).molecule;
  const input = domainAnnotationRequest(molecule, 0, 0)!;
  const target = { chain: 0, index: 0, input };
  const history: History = { past: [], future: [], present: { text, validText: text, pins: {}, provenance: { source: 'abml-paste' } } };
  const annotation = await validEvidence(1, type, 'AC');
  const locked = ['H', 'CH2', 'CH3'].includes(type);
  const manual = recordNumberingResult(history, target, annotation);
  expect(canSetFcSubclass(manual.present)).toBe(!locked);
  expect(canSetFcSubclass(travel(manual, 'undo').present)).toBe(true);
  expect(canSetFcSubclass(travel(travel(manual, 'undo'), 'redo').present)).toBe(!locked);
  expect(canSetFcSubclass(recordNumberingResult(history, target, await validEvidence(1, type, 'CA')).present)).toBe(true);
  expect(canSetFcSubclass(recordNumberingResult(history, target, { domain_id: 1, domain_type: type, unavailable: ['No match'] }).present)).toBe(true);
  const automatic = attachAutomaticNumbering(history, [{ target, annotation }]);
  expect(canSetFcSubclass(automatic.present)).toBe(!locked);
  expect(attachAutomaticNumbering({ ...history, present: { ...history.present, domainAnnotations: [annotation] } },
    [{ target, annotation }]).present.provenance).toBe(history.present.provenance);
});

test('automatic numbering does not lock an earlier document with the same submitted target', async () => {
  const present = { text: abml, validText: abml, sequences, pins: {}, provenance: { source: 'abml-paste' } } as const;
  const input = domainAnnotationRequest(assess(abml, sequences).molecule, 1, 0)!;
  const history = { past: [{ ...present, provenance: { source: 'abml-paste' } } as const, present],
    present: { ...present, pins: { c0d0: { x: 1, y: 2 } } }, future: [] };
  const numbered = attachAutomaticNumbering(history, [{ target: { chain: 1, index: 0, input }, annotation: await validEvidence(8, 'CH2', 'GI') }]);
  expect(canSetFcSubclass(numbered.present)).toBe(false);
  expect(canSetFcSubclass(travel(numbered, 'undo').present)).toBe(false);
  expect(canSetFcSubclass(travel(travel(numbered, 'undo'), 'undo').present)).toBe(true);
});

test('automatic numbering replaces an unavailable or stale record for the current ASEQ', async () => {
  const input = domainAnnotationRequest(assess(abml, sequences).molecule, 1, 0)!;
  const annotation = await validEvidence(8, 'CH2', 'GI');
  const present = { text: abml, validText: abml, sequences, pins: {}, domainAnnotations: [await validEvidence(8, 'CH2', 'IG')] };
  const updated = attachAutomaticNumbering({ past: [], present, future: [] }, [{ target: { chain: 1, index: 0, input }, annotation }]);
  expect(updated.present.domainAnnotations).toEqual([annotation]);
});

test('recognizes unrelated manually entered antibodies despite their shared constant sequence', () => {
  const before = assess('VH(1)-CH1(2)\nASEQ(1)=AAAA;ASEQ(2)=AAAAAC;').molecule;
  const after = assess('VH(1)-CH1(2)\nASEQ(1)=GGGG;ASEQ(2)=AAAAAC;').molecule;
  expect(keepsImportedSequence(before, after)).toBe(false);
  expect(keepsImportedSequence(before, before)).toBe(true);
  expect(keepsImportedSequence(before, assess('VH(1)-CH1(2)\nASEQ(1)=AAAC;ASEQ(2)=AAAACC;').molecule)).toBe(true);
  expect(sequenceProvenance('sequences', 'VH(1)', { domainAnnotations: [{ domain_id: 1, domain_type: 'VH', unavailable: ['No map'] }] }))
    .toEqual({ source: 'sequences' });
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
  const layout = layoutAbml(parseAbml('CH2|CH3').molecule);
  const [glycosylated, neighbor] = layout.nodes;
  const offset = neighbor!.x - (glycosylated!.x + glycosylated!.width) - 8;
  const pins = { c0d0: { x: offset, y: 0 } };
  expect(checkDiagramGeometry(pinLayout(layout, pins))).toEqual(['overlap:glycan:c0d0:c1d0']);
  expect(relaxPins(layout, pins, false)).toEqual(pins);
  const adjusted = relaxPins(layout, pins);
  expect(adjusted.c0d0).toEqual(pins.c0d0);
  expect(adjusted.c1d0?.y).toBeGreaterThan(0);
  expect(checkDiagramGeometry(pinLayout(layout, adjusted))).toEqual([]);
});

test('keeps a negatively pinned domain and its left-facing glycan inside layout bounds', () => {
  const layout = layoutAbml(parseAbml('CH2-CH3(1:2)|CH2-CH3(2:1)').molecule);
  const original = layout.nodes[0]!;
  expect(original.glycanDirection).toBe(-1);
  const pinned = pinLayout(layout, { c0d0: { x: -1000, y: -150 } });
  expect(pinned.nodes[0]).toMatchObject({ x: original.x - 1000, y: original.y - 150 });
  expect(checkDiagramGeometry(pinned)).toEqual([]);
});

test('drops old linker pins when loading history and opening or saving a project SVG', () => {
  const abml = 'VH-L-VL';
  const pins = { c0d0: { x: -141, y: -38 }, c0d1: { x: 35, y: 20 } };
  const expected = { c0d0: pins.c0d0 };
  const old = { text: abml, validText: abml, pins };
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(old) });
  expect(loadHistory().present.pins).toEqual(expected);
  const layout = layoutAbml(parseAbml(abml).molecule);
  expect(pinLayout(layout, pins)).toEqual(pinLayout(layout, expected));
  expect(relaxPins(layout, pins)).toEqual(expected);
  const metadata = { format: 'MultiAb project', version: 2, abml, annotations: {}, pins };
  expect(readSvgMetadata(JSON.stringify(metadata))).toEqual({ abml, pins: expected });
  expect(JSON.parse(svgMetadata(abml, { pins }))).toEqual({ ...metadata, pins: expected });
});

test('labels recorded changes and preserves snapshots through undo and redo', () => {
  const initial: History = { past: [], present: { text: 'VHH.a', validText: 'VHH.a', pins: {} }, future: [] };
  const renamed = record(initial, { ...initial.present, moleculeName: 'Construct A' }, false, 'historyRename');
  const pinned = record(renamed, { ...renamed.present, pins: { c0d0: { x: 20, y: 3 } } }, false, 'historyPin');

  expect(pinned.present.actionLabel).toBe('historyPin');
  expect(pinned.past[1]?.actionLabel).toBe('historyRename');
  expect(record(pinned, pinned.present, false, 'historySource')).toBe(pinned);
  const previous = travel(pinned, 'undo');
  expect(previous.present).toEqual(renamed.present);
  const oldest = travel(previous, 'undo');
  expect(oldest).toEqual({ ...initial, future: [renamed.present, pinned.present] });
  expect(travel(travel(oldest, 'redo'), 'redo')).toEqual(pinned);
});

// docs/feature-map.md#特异性抗原标注和导出
test('restores specificity display from project SVG and local storage and tracks undo', () => {
  const text = 'VHH.a[ANTI:抗原A]';
  expect(readSvgMetadata(svgMetadata(text, { specificityDisplay: 'antigen' }))).toEqual({ abml: text, specificityDisplay: 'antigen' });
  expect(readSvgMetadata(svgMetadata(text, { specificityDisplay: 'code' }))).toEqual({ abml: text, specificityDisplay: 'code' });
  expect(readSvgMetadata(text)).toEqual({ abml: text });
  const present = { text, validText: text, pins: {} };
  const history = record({ past: [], present, future: [] }, { ...present, specificityDisplay: 'antigen' });
  expect(travel(history, 'undo').present).toEqual(present);
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(history.present) });
  expect(loadHistory().present).toEqual(history.present);
});
