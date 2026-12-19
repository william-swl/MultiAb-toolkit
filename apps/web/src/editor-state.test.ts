import { afterEach, expect, test, vi } from 'vitest';
import { applyFcPreset, setAbmlPair, carryForwardDomainAnnotations, extractDomainMetadata, extractDomainSequences, planFcMutationAction, serializeStructureAbml, declaredDisulfidesForDomain, ABML_LIBRARY, aseqSha256, bindDomainAnnotations, bindDomainAnnotationsSync, checkDiagramGeometry, domainAnnotationRequest, layoutAbml, parseAbml, validatedStructureAnnotations } from '@multiab/core';
import type { DomainAnnotation, StructureAnnotations } from '@multiab/core';
import { reconcileFcEdit, appendLibraryProject, assess, attachAutomaticNumbering, keepsImportedSequence, libraryProject, loadHistory, pinLayout, readEditorSession, removeLostSequenceDisulfides, record, recordNumberingResult, retainSourceMetadata, sequenceProvenance, STORAGE_KEY, serializeEditorSession, travel } from './editor-state';
import type { EditorProject, EditorSnapshot, History } from './editor-state';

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

// docs/abml-grammar.md#二硫键校验和编辑
test('removes a declared bond after a sequence edit even if only the right endpoint declares it', () => {
  const molecule = parseAbml('VH(3:8)|CH2(8:3){1}\nASEQ(3)=AA;\nASEQ(8)=C;').molecule;
  const result = removeLostSequenceDisulfides(molecule, structure.disulfides!, [], new Set([3]), new Map([[3, 'AA']]));
  expect(result.removed).toBe(1);
  expect(result.molecule.chains.map(({ domains }) => domains[0]?.disulfides)).toEqual([[], []]);
});

test('preserves a retained residue bond when another cysteine on the same pair is lost', () => {
  const molecule = parseAbml('H(3:8){1}|H(8:3){2}\nASEQ(3)=AC;\nASEQ(8)=CC;').molecule;
  const reference = structure.disulfides![0]!;
  const lost = { ...reference, left: { ...reference.left, position: 1, sequence: 'CC' }, right: { ...reference.right, sequence: 'CC' } };
  const surviving = { ...reference, left: { ...reference.left, sequence: 'CC' },
    right: { ...reference.right, position: 2, sequence: 'CC' } };
  const result = removeLostSequenceDisulfides(molecule, [lost, surviving], [
    { ...surviving, left: { ...surviving.left, sequence: 'AC' } },
  ], new Set([3]), new Map([[3, 'AC']]));
  expect(result.removed).toBe(1);
  expect(result.molecule.chains.map(({ domains }) => domains[0]?.disulfides)).toEqual([[1], [1]]);
});

afterEach(() => vi.unstubAllGlobals());

const session = (abml: string, payload: Record<string, unknown> = {}) =>
  JSON.stringify({ format: 'MultiAb session', version: 1, abml, ...payload });
const roundTrip = (text: string, project: EditorProject = {}) =>
  readEditorSession(serializeEditorSession({ text, validText: text, pins: {}, ...project }));

// docs/abml-grammar.md#会话-json
test('round trips a complete session including an invalid draft, signed pins and separately bound evidence', () => {
  const original: EditorSnapshot = {
    text: `${abml}-BROKEN`, validText: abml, sequences, pins: { c0d0: { x: -8, y: 10 } },
    moleculeName: 'Fixture 会话', specificityDisplay: 'antigen', domainAnnotations: [staleDomain], annotations: structure,
    domainMetadata: { 8: { subclass: 'IgG1' } }, provenance: { source: 'sequences', backendAnnotation: 'whole-chain' },
  };
  const json = serializeEditorSession({ ...original, actionLabel: 'historySource' });
  expect(readEditorSession(json)).toEqual(original);
  expect(JSON.parse(json)).not.toHaveProperty('actionLabel');
  expect(JSON.parse(json)).not.toHaveProperty('past');
  expect(JSON.parse(json)).not.toHaveProperty('future');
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
  expect(initial.domainMetadata?.[7]?.libraryCL).toBe(true);
  const cross = ABML_LIBRARY.find(({ id }) => id === 'igg1-kih-crossmab-2-1')!;
  const project = libraryProject(cross);
  expect(project.moleculeName).toBe(cross.title);
  expect(libraryProject(ABML_LIBRARY.find(entry => entry.group === 'blocks')!).moleculeName).toBeUndefined();
  const loaded = { text: cross.abml, validText: cross.abml, pins: {}, ...project };
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(loaded) });
  expect(loadHistory().present).toEqual(loaded);
  expect(roundTrip(cross.abml, project)).toEqual({ text: cross.abml, validText: cross.abml, pins: {}, ...project });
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

// .specs/feature-map.md#分子名称与单分子导出
test('records the molecule name independently of AbML and restores it from storage and session JSON', () => {
  const before: History = { past: [], future: [], present: { text: abml, validText: abml, sequences, pins: {} } };
  const moleculeName = '候选分子 <A&B>';
  const named = record(before, { ...before.present, moleculeName });
  expect(travel(named, 'undo')).toEqual({ ...before, future: [named.present] });
  expect(travel(travel(named, 'undo'), 'redo')).toEqual(named);
  expect(record(named, { ...named.present })).toBe(named);
  expect(roundTrip(abml, { sequences, moleculeName: `  ${moleculeName}\n` })).toEqual({ ...before.present, moleculeName });
  expect(roundTrip(abml)).toEqual({ text: abml, validText: abml, pins: {} });
  for (const [value, expected] of [[undefined, undefined], [17, undefined], ['\t', undefined],
    [` ${moleculeName} `, moleculeName], ['候'.repeat(99), '候'.repeat(80)]]) {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ ...before.present, moleculeName: value }) });
    expect(loadHistory().present.moleculeName).toBe(expected);
  }
});

test('opens inline sequences and preserves stale numbering for the binding layer', async () => {
  expect(readEditorSession(session(legacyAbml))).toEqual({ text: abml, validText: abml, pins: {}, sequences });
  const reopened = roundTrip(abml, { sequences, annotations: structure, domainAnnotations: [staleDomain] });
  expect(reopened).toMatchObject({ sequences, annotations: structure, domainAnnotations: [staleDomain] });
  expect((await bindDomainAnnotations(assess(reopened.validText, reopened.sequences).molecule, reopened.domainAnnotations)).get(3)?.stale).toEqual(['Kabat']);
});

test('rejects unreadable sessions and isolates damaged records in a readable numbering list', () => {
  expect(() => readEditorSession('{')).toThrow('Unreadable MultiAb session');
  expect(() => readEditorSession(session(abml, { version: 2 }))).toThrow('Unsupported session version 2');
  expect(() => readEditorSession(session(abml, { format: 'MultiAb project' }))).toThrow('Unreadable MultiAb session');
  for (const [field, invalid] of Object.entries({
    abml: 'BROKEN', draft: abml, sequences: 'AC', annotations: {}, domainMetadata: [],
    domainAnnotations: {}, moleculeName: 42, pins: { c0d0: { x: 2 } }, specificityDisplay: 'invalid',
  })) expect(() => readEditorSession(session(abml, { [field]: invalid }))).toThrow(`Invalid session field: ${field}`);
  const recovered = readEditorSession(session(abml, { sequences,
    domainAnnotations: [staleDomain, { domain_id: 8, domain_type: 'CH2', eu: {} }],
  }));
  expect(recovered).toMatchObject({ validText: abml, sequences, domainAnnotations: [staleDomain],
    domainNumberingIssues: [{ kind: 'damaged-domain', id: 8 }] });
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
  expect(Boolean(pasted.present.provenance?.backendAnnotation)).toBe(false);
  expect(Boolean(travel(pasted, 'undo').present.provenance?.backendAnnotation)).toBe(false);
  expect(travel(travel(pasted, 'undo'), 'redo')).toEqual(pasted);
  for (const provenance of [pasted.present.provenance, { source: 'sequences', backendAnnotation: 'whole-chain' } as const]) {
    const present = { ...pasted.present, provenance,
      ...(provenance?.backendAnnotation ? { domainAnnotations: [staleDomain] } : {}) };
    const project = roundTrip(abml, present);
    expect(project.provenance).toEqual(provenance);
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(present) });
    expect(loadHistory().present).toEqual(present);
  }
  const provenance = { source: 'sequences', backendAnnotation: 'whole-chain' } as const;
  expect(roundTrip(abml, { sequences, provenance }).provenance).toEqual(provenance);
  expect(() => readEditorSession(session(abml, { provenance: { source: 'abml-paste', backendAnnotation: 'unrecognized' } })))
    .toThrow('Invalid session field: provenance');
});

async function validEvidence(domain_id: number, domain_type: string, sequence: string): Promise<DomainAnnotation> {
  const digest = await aseqSha256(sequence);
  return { domain_id, domain_type, eu: { scheme: 'EU', reference: 'test', reference_sha256: digest, aseq_sha256: digest,
    unnumbered: 1, residues: [{ domain_position: 1, eu: 100, observed: sequence[0]!, reference: sequence[0]! }], substitutions: [], deletions: [] } };
}

test.each(['H', 'CH2', 'CH3', 'CH1', 'VH', 'VL'])('only an applied, bound Fc result records Fc evidence (%s)', async (type) => {
  const text = `${type}(1)\nASEQ(1)=AC;`;
  const molecule = assess(text).molecule;
  const input = domainAnnotationRequest(molecule, 0, 0)!;
  const target = { chain: 0, index: 0, input };
  const history: History = { past: [], future: [], present: { text, validText: text, pins: {}, provenance: { source: 'abml-paste' } } };
  const annotation = await validEvidence(1, type, 'AC');
  const hasFcEvidence = ['H', 'CH2', 'CH3'].includes(type);
  const manual = recordNumberingResult(history, target, annotation);
  expect(Boolean(manual.present.provenance?.backendAnnotation)).toBe(hasFcEvidence);
  expect(Boolean(travel(manual, 'undo').present.provenance?.backendAnnotation)).toBe(false);
  expect(Boolean(travel(travel(manual, 'undo'), 'redo').present.provenance?.backendAnnotation)).toBe(hasFcEvidence);
  expect(Boolean(recordNumberingResult(history, target, await validEvidence(1, type, 'CA')).present.provenance?.backendAnnotation)).toBe(false);
  expect(Boolean(recordNumberingResult(history, target, { domain_id: 1, domain_type: type, unavailable: ['No match'] }).present.provenance?.backendAnnotation)).toBe(false);
  const automatic = attachAutomaticNumbering(history, [{ target, annotation }]);
  expect(Boolean(automatic.present.provenance?.backendAnnotation)).toBe(hasFcEvidence);
  expect(attachAutomaticNumbering({ ...history, present: { ...history.present, domainAnnotations: [annotation] } },
    [{ target, annotation }]).present.provenance).toBe(history.present.provenance);
});

test('automatic numbering does not mark an earlier document with the same submitted target', async () => {
  const present = { text: abml, validText: abml, sequences, pins: {}, provenance: { source: 'abml-paste' } } as const;
  const input = domainAnnotationRequest(assess(abml, sequences).molecule, 1, 0)!;
  const history = { past: [{ ...present, provenance: { source: 'abml-paste' } } as const, present],
    present: { ...present, pins: { c0d0: { x: 1, y: 2 } } }, future: [] };
  const numbered = attachAutomaticNumbering(history, [{ target: { chain: 1, index: 0, input }, annotation: await validEvidence(8, 'CH2', 'GI') }]);
  expect(Boolean(numbered.present.provenance?.backendAnnotation)).toBe(true);
  expect(Boolean(travel(numbered, 'undo').present.provenance?.backendAnnotation)).toBe(true);
  expect(Boolean(travel(travel(numbered, 'undo'), 'undo').present.provenance?.backendAnnotation)).toBe(false);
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
  const vh = 'QVQLVQSGAEVKKPGASVKVSCKASGYTFTSYYMHWVRQAPGQGLEWMGIINPSGGSTSYAQKFQGRVTMTRDTSTSTVYMELSSLRSEDTAVYYCAR';
  const humanized = vh.replace(/QVQLVQ/, 'EVQLVE').replace('KPGAS', 'KPGES').replace('YTFT', 'FTFS').replace('IINPSGG', 'YISSGGG').replace('TSYAQ', 'TDYAD');
  expect([...vh].filter((residue, index) => residue !== humanized[index]).length).toBeGreaterThan(2);
  expect(keepsImportedSequence(assess(`VH(1)\nASEQ(1)=${vh};`).molecule, assess(`VH(1)\nASEQ(1)=${humanized};`).molecule)).toBe(true);
  expect(sequenceProvenance('sequences', 'VH(1)', { domainAnnotations: [{ domain_id: 1, domain_type: 'VH', unavailable: ['No map'] }] }))
    .toEqual({ source: 'sequences' });
});

test('keeps a negatively pinned domain and its inward glycan inside layout bounds', () => {
  const layout = layoutAbml(parseAbml('CH2-CH3(1:2)|CH2-CH3(2:1)').molecule);
  const original = layout.nodes[0]!;
  expect(original.glycanDirection).toBe(1);
  const pinned = pinLayout(layout, { c0d0: { x: -1000, y: -150 } });
  expect(pinned.nodes[0]).toMatchObject({ x: original.x - 1000, y: original.y - 150 });
  expect(checkDiagramGeometry(pinned)).toEqual([]);
});

test('drops old linker pins when loading history and saving session JSON', () => {
  const abml = 'VH-L-VL';
  const pins = { c0d0: { x: -141, y: -38 }, c0d1: { x: 35, y: 20 } };
  const expected = { c0d0: pins.c0d0 };
  const old = { text: abml, validText: abml, pins };
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(old) });
  expect(loadHistory().present.pins).toEqual(expected);
  const layout = layoutAbml(parseAbml(abml).molecule);
  expect(pinLayout(layout, pins)).toEqual(pinLayout(layout, expected));
  expect(roundTrip(abml, { pins })).toEqual({ text: abml, validText: abml, pins: expected });
  expect(() => readEditorSession(session(abml, { pins }))).toThrow('Invalid session field: pins');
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

// .specs/feature-map.md#特异性抗原标注和导出
test('restores specificity display from session JSON and local storage and tracks undo', () => {
  const text = 'VHH.a[ANTI:抗原A]';
  expect(roundTrip(text, { specificityDisplay: 'antigen' }).specificityDisplay).toBe('antigen');
  expect(roundTrip(text, { specificityDisplay: 'code' }).specificityDisplay).toBe('code');
  expect(roundTrip(text).specificityDisplay).toBeUndefined();
  const present = { text, validText: text, pins: {} };
  const history = record({ past: [], present, future: [] }, { ...present, specificityDisplay: 'antigen' });
  expect(travel(history, 'undo').present).toEqual(present);
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(history.present) });
  expect(loadHistory().present).toEqual(history.present);
});

test('three bound alpaca assignments require explicit review', async () => {
  const text = 'VH(1)';
  const sequences = [{ kind: 'ASEQ' as const, id: 1, value: 'AC' }];
  const target = { chain: 0, index: 0, input: domainAnnotationRequest(assess(text, sequences).molecule, 0, 0)! };
  const history: History = { past: [], future: [], present: { text, validText: text, sequences, pins: {}, domainAnnotations: [
    { domain_id: 1, domain_type: 'VH', classification_review: { current: 'VH', alternate: 'VHH', rule: 'constant_junction' } }] } };
  const annotation: DomainAnnotation = { domain_id: 1, domain_type: 'VH', germline: {
    aseq_sha256: await aseqSha256('AC'), source: 'ANARCI', source_version: 'fixture', hmm_species: 'alpaca',
    v_gene: 'IGHV3-3', v_allele: 'IGHV3-3*01', v_identity: 0.84, v_species: 'alpaca',
    j_gene: 'IGHJ5', j_allele: 'IGHJ5*01', j_identity: 0.92, j_species: 'alpaca' } };
  const reopened = readEditorSession(serializeEditorSession({ ...history.present,
    domainAnnotations: [{ ...history.present.domainAnnotations![0]!, ...annotation }] }));
  for (const result of [{ present: reopened }, recordNumberingResult(history, target, annotation), attachAutomaticNumbering(history, [{ target, annotation }])]) {
    expect(result.present.text).toBe('VH(1)');
    expect(result.present.domainAnnotations?.[0]?.classification_review?.alternate).toBe('VHH');
  }
});

test.each(['C220S', 'H-upper-del'])('%s retains other bonds and restores only a verified Fab record after reopening', id => {
  const entry = ABML_LIBRARY.find(item => item.id === 'igg1')!;
  const original = libraryProject(entry);
  const before = assess(entry.abml, original.sequences, original.domainMetadata).molecule;
  const selection = { chain: 0, index: 2 };
  const maps = (model: typeof before, records: typeof original.domainAnnotations) => new Map(
    [...bindDomainAnnotationsSync(model, records ?? [])].flatMap(([key, binding]) => binding.eu ? [[key, binding.eu] as const] : []));
  const plan = planFcMutationAction(before, id, selection, maps(before, original.domainAnnotations), original.annotations);
  expect(plan.reason).toContain('UNPAIRED-CL-C214');
  const historical = applyFcPreset(before, 0, 2, id, true, maps(before, original.domainAnnotations).get(3));
  const originalBonds = original.annotations!.disulfides!;
  const fab = originalBonds.find(b => [b.left.domainId, b.right.domainId].includes(7))!;
  // Historical session with a removed Fab bond, created before the C214 guard.
  const saved = structuredClone(setAbmlPair(historical, 3, 7, null));
  const hinge = saved.chains[0]!.domains[2]!;
  const clSequence = saved.sequences.find(record => record.id === 7)!.value;
  Object.assign(hinge.metadata!.fcEdits!.find(edit => edit.preset === id)!, {
    removedFab: [{ hinge: 3, cl: 7, clSequence, bonds: [fab] }],
  });
  const applied = reconcileFcEdit(before, saved, original.annotations);
  const move = (site: typeof fab.left) => site.domainId !== 3 ? site : {
    ...site, position: site.sequence.lastIndexOf('C') + 1,
    chainPosition: site.chainPosition + site.sequence.lastIndexOf('C') + 1 - site.position,
  };
  const custom = { ...original.annotations!, disulfides: [{ ...fab, left: move(fab.left), right: move(fab.right) }] };
  const kept = planFcMutationAction(before, id, selection, maps(before, original.domainAnnotations), custom);
  expect(declaredDisulfidesForDomain(kept.molecule!, 3).get(7)).toBe(1);
  expect(reconcileFcEdit(before, kept.molecule!, custom).structure?.disulfides).toHaveLength(1);
  expect(applied.structure?.disulfides).toHaveLength(originalBonds.length - 1);
  expect(declaredDisulfidesForDomain(applied.molecule, 3).has(7)).toBe(false);
  const records = carryForwardDomainAnnotations(before, applied.molecule, original.domainAnnotations!);
  const opened = roundTrip(serializeStructureAbml(applied.molecule), { sequences: extractDomainSequences(applied.molecule),
    annotations: applied.structure, domainMetadata: extractDomainMetadata(applied.molecule), domainAnnotations: records });
  const current = assess(opened.text, opened.sequences, opened.domainMetadata).molecule;
  const revert = planFcMutationAction(current, id, selection, maps(current, opened.domainAnnotations), opened.annotations);
  expect(revert.reason).toBeUndefined();
  const occupied = setAbmlPair(current, 7, 10, 1);
  const blocked = planFcMutationAction(occupied, id, selection, maps(occupied, opened.domainAnnotations), opened.annotations);
  expect(declaredDisulfidesForDomain(blocked.molecule!, 7).has(3)).toBe(false);
  expect(reconcileFcEdit(occupied, blocked.molecule!, opened.annotations).review).toBe(true);
  const noHistory = assess(opened.text, opened.sequences).molecule;
  expect(reconcileFcEdit(noHistory, revert.molecule!, opened.annotations).review).toBe(true);
  const restored = reconcileFcEdit(current, revert.molecule!, opened.annotations);
  expect(restored.review).toBe(false);
  expect(restored.structure?.disulfides).toEqual(expect.arrayContaining([...originalBonds]));
  expect(declaredDisulfidesForDomain(restored.molecule, 3).get(7)).toBe(1);
});

test('tracks sequence edits relative to the initial project through Undo and session reopen', () => {
  const start = roundTrip('VH(1)', { sequences: [{ kind: 'ASEQ', id: 1, value: 'AAAA' }] });
  const changed = record({ past: [], present: start, future: [] },
    { ...start, sequences: [{ kind: 'ASEQ', id: 1, value: 'AAAC' }] });
  const opened = readEditorSession(serializeEditorSession(changed.present));
  expect(opened.baselineSequences?.['1']).toBe('AAAA');
  expect(travel(changed, 'undo').present.sequences).toEqual(start.sequences);
});

test('the first manual edit retains the baseline of an initially unnumbered domain', () => {
  const present = roundTrip('VH');
  const next = roundTrip('VH(1)', { sequences: [{ kind: 'ASEQ', id: 1, value: 'AAAA' }] });
  const edited = record({ past: [], future: [], present }, next, false, 'historySequence');
  expect(edited.present.baselineSequences?.['1']).toContain('XXXXXXXX');
});

test.each(['', '   \n', 'VH--CH1', 'VH(1:99)\nASEQ(1)=AC;'])('restores the exact rejected Mini draft %j beside the valid project', text => {
  const original = { text: abml, validText: abml, sequences, pins: { c0d0: { x: 3, y: 4 } }, moleculeName: 'Original' };
  const edited = record({ past: [], present: original, future: [] }, { ...original, text }, false, 'historySource');
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(edited.present) });
  expect(loadHistory().present.text).toBe(text);
  const restored = readEditorSession(serializeEditorSession(edited.present));
  expect(restored).toMatchObject({ ...original, text });
  expect(travel(edited, 'undo').present).toEqual(original);
  expect(travel(travel(edited, 'undo'), 'redo').present.text).toBe(text);
});

test('invalid saved canvas preserves only the draft', () => {
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ text: 'broken', validText: 'VH--' }) });
  const h = loadHistory();
  expect(h.recoveryWarning).toBe(true);
  expect(h.present).toEqual({ text: 'broken', validText: '', pins: {} });
});

test.each(['fab-scfv-fc-igg1-kih', 'fab-scfv-lh-fc-igg1-kih'])('%s protects only the Fab arm', key => {
  const entry = ABML_LIBRARY.find(entry => entry.id === key)!; const project = libraryProject(entry);
  const model = assess(entry.abml, project.sequences, project.domainMetadata).molecule;
  const maps = new Map([...bindDomainAnnotationsSync(model, project.domainAnnotations)]
    .flatMap(([id, binding]) => binding.eu ? [[id, binding.eu] as const] : []));
  const apply = (chain: number, id: string) => planFcMutationAction(model, id,
    { chain, index: model.chains[chain]!.domains.findIndex(d => d.type === 'H') }, maps, project.annotations);
  for (const id of ['C220S', 'H-upper-del']) expect(apply(0, id).reason).toContain('UNPAIRED-CL-C214');
  const auto = planFcMutationAction(model, 'C220S', undefined, maps, project.annotations);
  expect(auto.molecule?.chains.slice(0, 2), auto.reason).toEqual(model.chains.slice(0, 2));
  const restored = apply(2, 'C220S');
  expect(restored.molecule?.chains.slice(0, 2), restored.reason).toEqual(model.chains.slice(0, 2));
  expect(restored.molecule?.chains[2]).not.toEqual(model.chains[2]);
});

test('retains display-only repeat candidates on session reopen', () => {
  const entry = ABML_LIBRARY.find(entry => entry.id === 'igg1')!; const project = libraryProject(entry);
  const record = project.domainAnnotations!.find(r => r.domain_type === 'CH1')!;
  const eu = record.eu!;
  const ambiguities = [{ domain_position: 1, candidates: [118, 119], possible_insertion: false, display_deletion: 119 }];
  const domainAnnotations = [{ ...record, eu: { ...eu, ambiguities, unnumbered: 1, residues: eu.residues.slice(1) } }];
  const opened = roundTrip(entry.abml, { ...project, domainAnnotations });
  const model = assess(entry.abml, opened.sequences, opened.domainMetadata).molecule;
  expect(bindDomainAnnotationsSync(model, opened.domainAnnotations).get(record.domain_id)?.eu?.ambiguities).toEqual(ambiguities);
});
