import { expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { assembleChains, batchReportHtml, batchResultsCsv, bindDomainAnnotations, exportChainsFasta, HEAVY_REFERENCES, parseAbml, readBatchTable, renderAbmlSvg, renderBatchRow, reviewAntibodyEngineering, serializeAbml } from '@multiab/core';
import type { BackendEuNumbering, DomainAnnotation } from '@multiab/core';

const igg1 = '[NOTE:@MultiAb:subclass=IgG1]';
const igg4 = '[NOTE:@MultiAb:subclass=IgG4]';
const humanCh3 = HEAVY_REFERENCES.IgG1.CH3.sequence;
const rf = humanCh3.replace('HNHY', 'HNRF');
const hash = (sequence: string): string => createHash('sha256').update(sequence, 'ascii').digest('hex');

// Simulate the explicitly selected rows of a service response; production never derives these coordinates.
function euFixture(source: string): DomainAnnotation[] {
  const { molecule } = parseAbml(source);
  return molecule.chains.flatMap(({ domains }) => domains.flatMap(domain => {
    const id = domain.id;
    const sequence = molecule.sequences.find(record => record.kind === 'ASEQ' && record.id === id)?.value;
    if (id === undefined || !sequence || (domain.type !== 'CH2' && domain.type !== 'CH3' && domain.type !== 'H')) return [];
    const subclass = domain.commentGroups.flat().some(({ value }) => value === '@MultiAb:subclass=IgG4') ? 'IgG4' : 'IgG1';
    const ref = HEAVY_REFERENCES[subclass][domain.type];
    const rows = domain.type === 'CH3' ? [349, 354, 366, 368, 407, 428, 434, 435, 436, 446, 447]
      .map(eu => [eu - (subclass === 'IgG4' ? 340 : 341), eu] as const) : domain.type === 'CH2' ? [[21, 252], [23, 254], [25, 256], [66, 297]] as const : [[10, 228]] as const;
    const residues = rows.flatMap(([domain_position, eu]) => sequence[domain_position - 1] ? [{ domain_position, eu,
      observed: sequence[domain_position - 1]!, reference: ref.sequence[domain_position - 1]! }] : []);
    const substitutions = residues.filter(site => site.observed !== site.reference).map(site => ({ ...site, name: `${site.reference}${site.eu}${site.observed}` }));
    const presets = [domain.type === 'CH2' && sequence.includes('YITRE') ? 'YTE' : '', domain.type === 'CH3' && sequence.includes('LHEALHSH') ? 'LS' : ''].filter(Boolean);
    const deletions = domain.type === 'CH3' && sequence === ref.sequence.slice(0, -1) ? [{ eu: 447, reference: 'K', name: 'K447del' }] : [];
    const eu: BackendEuNumbering = { scheme: 'EU', aseq_sha256: hash(sequence), reference: ref.accession, reference_sha256: hash(ref.sequence),
      unnumbered: sequence.length - residues.length, residues, substitutions, deletions, presets };
    return [{ domain_id: id, domain_type: domain.type, eu }];
  }));
}

async function reviews(source: string, code: string, annotations: readonly DomainAnnotation[] = euFixture(source)): Promise<ReturnType<typeof reviewAntibodyEngineering>> {
  const { molecule } = parseAbml(source);
  return reviewAntibodyEngineering(molecule, undefined, assembleChains(molecule, await bindDomainAnnotations(molecule, annotations))).filter(item => item.code === code);
}

test.each([
  ['IGHV3', 'Declared VH3'], ['IGHV1', ''], ['', 'without a declared family'],
])('checks both Fc chains and VH evidence declared as %s', async (family, expected) => {
  const vh = family ? `VH[NOTE:@MultiAb:variableFamily=${family}]` : 'VH';
  const source = `${vh}-CH3(1)${igg1}|CH3(2)${igg1}\nASEQ(1)=${rf};ASEQ(2)=${humanCh3};`;
  const [single] = await reviews(source, 'RF-PROTEIN-A');
  expect(single?.message).toContain('H435/Y436 on chain 2 (AbML ASEQ(2) against P01857-1) may retain Fc binding');
  expect(single?.message).toContain('Whole-molecule Protein A binding depends on the construct and ligand');
  if (expected) expect(single?.message).toContain(expected);
  else expect(single?.message).not.toMatch(/Declared VH3|without a declared family/);
  const [both] = await reviews(source.replace(`ASEQ(2)=${humanCh3}`, `ASEQ(2)=${rf}`), 'RF-PROTEIN-A');
  expect(both?.chains).toEqual([1, 2]);
  expect(both?.message).not.toContain('may retain Fc binding');
});

test('keeps RF labels and tandem CH3 domains distinct from evidence on another physical chain', async () => {
  const annotation = 'CH3*[MOD:NOPROTEINA,NOTE:RF]';
  expect((await reviews(annotation, 'RF-PROTEIN-A'))).toEqual([]);
  const [tandem] = await reviews(`CH3(1)${igg1}-CH3(2)${igg1}\nASEQ(1)=${rf};ASEQ(2)=${humanCh3};`, 'RF-PROTEIN-A');
  expect(tandem?.message).toContain('other Fc chains is unresolved');
  expect(tandem?.message).not.toContain('may retain Fc binding');
});

test.each([
  ['VL-CL[NOTE:@MultiAb:lightType=kappa]', 'unresolved'],
  ['VL[NOTE:IGKV1]', 'unresolved'],
  ['VL[NOTE:@MultiAb:variableFamily=IGKV1]', 'reported to bind'],
  ['VL[NOTE:@MultiAb:variableFamily=IGKV2]', 'outside the reported'],
  ['VL[NOTE:@MultiAb:lightType=lambda]', 'outside the reported'],
  ['VL[NOTE:@MultiAb:lightType=lambda][NOTE:@MultiAb:variableFamily=IGKV1]', 'unresolved'],
])('requires variable-region evidence for Protein L on %s', async (source, expected) => {
  expect((await reviews(source, 'PROTEIN-L'))).toEqual([expect.objectContaining({ message: expect.stringContaining(expected) })]);
});

test('reviews extra KiH cysteines only for a selected design and requires distinct chains', async () => {
  const knob = humanCh3.replace('QVSLTCLV', 'QVSLWCLV');
  const hole = humanCh3.replace('QVSLTCLV', 'QVSLSCAV').replace('DGSFFLY', 'DGSFFLV');
  expect((await reviews(`CH3(1)${igg1}|CH3(2)${igg1}\nASEQ(1)=${knob};ASEQ(2)=${hole};`, 'KIH-DISULFIDE'))).toEqual([]);
  const marked = `CH3(1)${igg1}[NOTE:@MultiAb:kihDisulfide=S354C/Y349C]`;
  const knobCys = knob.replace('TLPPSR', 'TLPPCR');
  expect((await reviews(`CH3(1)${igg1}\nASEQ(1)=${knobCys};`, 'EXTRA-CYS'))[0]?.message).toContain('CH3 EU 354');
  const holeCys = hole.replace('PQVYT', 'PQVCT');
  const seqs = `\nASEQ(1)=${knobCys};ASEQ(2)=${holeCys};`;
  const [paired] = await reviews(`${marked}|CH3(2)${igg1}${seqs}`, 'KIH-DISULFIDE');
  expect(paired?.chains).toEqual([1, 2]);
  expect(paired?.message).toContain('Connectivity is unconfirmed');
  for (const source of [`${marked}-CH3(2)${igg1}${seqs}`, `${marked}|CH3(2)${igg1}${seqs.replace(holeCys, hole)}`]) {
    expect((await reviews(source, 'KIH-DISULFIDE'))[0]?.message).toContain('lacks a uniquely resolved');
  }
});

test('reports IgG4 S/P228 and FcRn signatures with an explicit ADCC goal', async () => {
  const { H, CH2, CH3 } = HEAVY_REFERENCES.IgG4;
  const p228 = H.sequence.replace('GPPCPS', 'GPPCPP');
  const yte = CH2.sequence.replace('MISRT', 'YITRE');
  const ls = CH3.sequence.replace('MHEALHNH', 'LHEALHSH');
  const source = `H(1)${igg4}-CH2(2)${igg4}[MOD:ENHANCEADCC]-CH3(3)${igg4}\nASEQ(1)=${H.sequence};ASEQ(2)=${yte};ASEQ(3)=${ls};`;
  expect((await reviews(source, 'IGG4-HINGE'))[0]?.message).toContain('EU S228');
  expect((await reviews(source.replace(H.sequence, p228), 'IGG4-HINGE'))[0]?.message).toContain('EU P228');
  const fcRn = (await reviews(source, 'FCRN-DESIGN')).map(({ message }) => message);
  expect(fcRn).toEqual([expect.stringContaining('YTE, EU M252Y/S254T/T256E'), expect.stringContaining('LS, EU M428L/N434S')]);
  expect(fcRn.every(message => message.includes('enhanced ADCC goal is declared'))).toBe(true);
  expect((await reviews(source.replace('[MOD:ENHANCEADCC]', '[MOD:NOADCC]'), 'FCRN-DESIGN')).every(({ message }) => !message.includes('goal is declared'))).toBe(true);
});

test('reads terminal, missing and internal K447 using the supplied sequence', async () => {
  const terminal = `CH3(1)${igg1}\nASEQ(1)=${humanCh3};`;
  expect((await reviews(terminal, 'FC-K447'))[0]?.message).toContain('at the C terminus and may be processed');
  expect((await reviews(terminal.replace(humanCh3, humanCh3.slice(0, -1)), 'FC-K447'))[0]?.message).toContain('absent from the supplied C terminus');
  expect((await reviews(terminal.replace('\n', '-L(2)\n') + 'ASEQ(2)=GS;', 'FC-K447'))[0]?.message).toContain('internal to the chain');
});

test('scans resolved supplied sequence within one physical chain and leaves FASTA intact', () => {
  const source = 'VH(1)-L(2)-VL(3)|VL(4)-L(5)[LENGTH:15]-VH(6)|X(7)|X(8)|X(9)-X(10)\n' +
    'ASEQ(1)=QAN;ASEQ(2)=GT;ASEQ(3)=NPTNXSE;ASEQ(4)=ANGT;ASEQ(6)=EN;ASEQ(7)=N;ASEQ(8)=AT;ASEQ(9)=ADS;ASEQ(10)=DP;';
  const { molecule } = parseAbml(source);
  const before = exportChainsFasta(assembleChains(molecule));
  const notes = reviewAntibodyEngineering(molecule);
  expect(notes.filter(note => note.code === 'N-SEQUON').map(note => note.message)).toEqual([
    'Chain 1. Potential N-linked glycosylation sequons in supplied sequence. NGT 3-5 (junction).',
    'Chain 2. Potential N-linked glycosylation sequons in supplied sequence. NGT 2-4 (VL).',
  ]);
  expect(notes.filter(note => note.code === 'N-TERMINUS').map(note => note.chains)).toEqual([[1]]);
  expect(notes.filter(note => note.code === 'SCFV-LINKER').map(note => note.message)).toEqual([
    expect.stringContaining('VH-VL order with 2 aa linker (supplied)'),
    expect.stringContaining('VL-VH order with 15 aa linker (declared length)'),
  ]);
  expect(notes.find(note => note.code === 'ASP-MOTIF')?.message).toContain('DS 2-3 (X)');
  expect(notes.find(note => note.code === 'ASP-PRO')?.message).toContain('DP 4-5 (X)');
  expect(exportChainsFasta(assembleChains(molecule))).toBe(before);
});

test('labels Fc N297 where EU coordinates are resolved and skips inferred sequence chemistry', async () => {
  const source = `CH2(1)${igg1}\nASEQ(1)=${HEAVY_REFERENCES.IgG1.CH2.sequence};`;
  expect((await reviews(source, 'N-SEQUON'))[0]?.message).toContain('Fc EU N297');
  expect((await reviews(`CH2(1)${igg1}`, 'N-SEQUON'))).toEqual([]);
  expect((await reviews('X-X(2)\nASEQ(2)=NGT;', 'N-SEQUON'))).toEqual([]);
  expect((await reviews('X[LENGTH:9007199254740991]-X(2)\nASEQ(2)=NGT;', 'N-SEQUON'))).toEqual([]);
});

const dsFvNote = '[NOTE:@MultiAb:dsFv=Kabat-VH44/VL100]';
function dsFvDocument({ insertion = '', lightScheme = 'Kabat', lightSequence = 'AC', selected = true }:
  { insertion?: string; lightScheme?: 'Kabat' | 'IMGT'; lightSequence?: string; selected?: boolean } = {}):
  { source: string; annotations: readonly DomainAnnotation[] } {
  const source = `VH(1:2)${selected ? dsFvNote : ''}|VL(2:1)\nASEQ(1)=CG;\nASEQ(2)=${lightSequence};`;
  const annotations: readonly DomainAnnotation[] = [
    { domain_id: 1, domain_type: 'VH', variable_numbering: [{ scheme: 'Kabat', source: 'ANARCI', source_version: 'fixture', aseq_sha256: hash('CG'), unnumbered: 0,
      residues: [{ domain_position: 1, position: 44, insertion: '', observed: 'C' }, { domain_position: 2, position: 44, insertion: 'A', observed: 'G' }] }] },
    { domain_id: 2, domain_type: 'VL', variable_numbering: [{ scheme: lightScheme, source: 'ANARCI', source_version: 'fixture', aseq_sha256: hash(lightSequence), unnumbered: 1,
      residues: [{ domain_position: 2, position: 100, insertion, observed: lightSequence[1]! }] }] },
  ];
  return { source, annotations };
}

test('reviews only the selected verified Kabat pair without modifying sequence or lines', async () => {
  const { source, annotations } = dsFvDocument();
  const { molecule } = parseAbml(source);
  const [review] = await reviews(source, 'DSFV-SITES', annotations);
  expect(review?.chains).toEqual([1, 2]);
  expect(review?.message).toContain('Chain 1 VH Kabat 44: C (domain residue 1, chain residue 1; original residue not declared; source: ANARCI fixture)');
  expect(review?.message).toContain('Chain 2 VL Kabat 100: C (domain residue 2, chain residue 2; original residue not declared; source: ANARCI fixture)');
  expect(review?.message).toContain('Both specified cysteines are present. Connectivity is unconfirmed.');
  expect(await reviews(dsFvDocument({ selected: false }).source, 'DSFV-SITES', annotations)).toEqual([]);
  expect(serializeAbml(molecule)).toBe(source);
  expect(exportChainsFasta(assembleChains(molecule))).toBe('>chain_1\nCG\n>chain_2\nAC\n');
  expect(renderAbmlSvg(molecule)).not.toMatch(/disulfide bond\(s\)|source: ANARCI/);
  const bindings = await bindDomainAnnotations(molecule, annotations);
  expect(renderBatchRow({ id: 'dsfv', index: 0, original: source, source }, undefined, bindings).messages)
    .toContainEqual(expect.stringContaining('Both specified cysteines are present'));
});

test.each([
  { insertion: 'A' }, { lightScheme: 'IMGT' as const }, { lightSequence: 'AA' },
])('does not verify the specified cysteine pair using %j', async input => {
  const { source, annotations } = dsFvDocument(input);
  const [review] = await reviews(source, 'DSFV-SITES', annotations);
  expect(review?.message).toContain('The specified cysteine pair is not verified.');
  expect(review?.message).not.toContain('Both specified cysteines are present.');
});

test('does not assume a stale mapping or unambiguous light-chain assignment', async () => {
  const { source, annotations } = dsFvDocument();
  expect((await reviews(source, 'DSFV-SITES', []))[0]?.message).toContain('no valid exact-site declaration');
  expect((await reviews(source.replace('ASEQ(2)=AC', 'ASEQ(2)=GC'), 'DSFV-SITES', annotations))[0]?.message).toContain('no valid exact-site declaration');
  expect((await reviews(source.replace('VL(2:1)', 'VL(2)'), 'DSFV-SITES', annotations))[0]?.message).toContain('reciprocally paired');
  expect((await reviews(source.replace(/(\|VL[^\n]+)\n/, '$1|VH(3:2)\n'), 'DSFV-SITES', annotations))[0]?.message).toContain('uniquely');
});

test('keeps sequence review informational through Batch results, CSV and HTML', () => {
  const source = 'X(1)\nASEQ(1)=QNGT;';
  const result = renderBatchRow({ id: 'review', index: 0, source, original: source });
  expect(result.status).toBe('pass');
  expect(result.messages).toContainEqual(expect.stringContaining('[N-SEQUON]'));
  const report = readBatchTable(batchResultsCsv([result]), ',');
  expect(report.rows[0]?.[report.headers.indexOf('Diagnostics')]).toContain('NGT 2-4');
  expect(batchReportHtml([result])).toContain('NGT 2-4');
});
