import { expect, test } from 'vitest';
import { assembleChains, batchReportHtml, batchResultsCsv, exportChainsFasta, HEAVY_REFERENCES, parseAbml, readBatchTable, renderAbmlSvg, renderBatchRow, reviewAntibodyEngineering, serializeAbml, setVariableNumbering } from '@multiab/core';

const igg1 = '[NOTE:@MultiAb:subclass=IgG1]';
const igg4 = '[NOTE:@MultiAb:subclass=IgG4]';
const humanCh3 = HEAVY_REFERENCES.IgG1.CH3.sequence;
const rf = humanCh3.replace('HNHY', 'HNRF');
const reviews = (source: string, code: string) => reviewAntibodyEngineering(parseAbml(source).molecule).filter(item => item.code === code);

test.each([
  ['IGHV3', 'Declared VH3'], ['IGHV1', ''], ['', 'without a declared family'],
])('checks both Fc chains and VH evidence declared as %s', (family, expected) => {
  const vh = family ? `VH[NOTE:@MultiAb:variableFamily=${family}]` : 'VH';
  const source = `${vh}-CH3(1)${igg1}|CH3(2)${igg1}\nASEQ(1)=${rf};ASEQ(2)=${humanCh3};`;
  const [single] = reviews(source, 'RF-PROTEIN-A');
  expect(single?.message).toContain('H435/Y436 on chain 2 (AbML ASEQ(2) against P01857-1) may retain Fc binding');
  expect(single?.message).toContain('Whole-molecule Protein A binding depends on the construct and ligand');
  if (expected) expect(single?.message).toContain(expected);
  else expect(single?.message).not.toMatch(/Declared VH3|without a declared family/);
  const [both] = reviews(source.replace(`ASEQ(2)=${humanCh3}`, `ASEQ(2)=${rf}`), 'RF-PROTEIN-A');
  expect(both?.chains).toEqual([1, 2]);
  expect(both?.message).not.toContain('may retain Fc binding');
});

test('keeps RF labels and tandem CH3 domains distinct from evidence on another physical chain', () => {
  const annotation = 'CH3*[MOD:NOPROTEINA,NOTE:RF]';
  expect(reviews(annotation, 'RF-PROTEIN-A')).toEqual([]);
  const [tandem] = reviews(`CH3(1)${igg1}-CH3(2)${igg1}\nASEQ(1)=${rf};ASEQ(2)=${humanCh3};`, 'RF-PROTEIN-A');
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
])('requires variable-region evidence for Protein L on %s', (source, expected) => {
  expect(reviews(source, 'PROTEIN-L')).toEqual([expect.objectContaining({ message: expect.stringContaining(expected) })]);
});

test('reviews extra KiH cysteines only for a selected design and requires distinct chains', () => {
  const knob = humanCh3.replace('QVSLTCLV', 'QVSLWCLV');
  const hole = humanCh3.replace('QVSLTCLV', 'QVSLSCAV').replace('DGSFFLY', 'DGSFFLV');
  expect(reviews(`CH3(1)${igg1}|CH3(2)${igg1}\nASEQ(1)=${knob};ASEQ(2)=${hole};`, 'KIH-DISULFIDE')).toEqual([]);
  const marked = `CH3(1)${igg1}[NOTE:@MultiAb:kihDisulfide=S354C/Y349C]`;
  const knobCys = knob.replace('TLPPSR', 'TLPPCR');
  expect(reviews(`CH3(1)${igg1}\nASEQ(1)=${knobCys};`, 'EXTRA-CYS')[0]?.message).toContain('CH3 EU 354');
  const holeCys = hole.replace('PQVYT', 'PQVCT');
  const seqs = `\nASEQ(1)=${knobCys};ASEQ(2)=${holeCys};`;
  const [paired] = reviews(`${marked}|CH3(2)${igg1}${seqs}`, 'KIH-DISULFIDE');
  expect(paired?.chains).toEqual([1, 2]);
  expect(paired?.message).toContain('Connectivity is unconfirmed');
  for (const source of [`${marked}-CH3(2)${igg1}${seqs}`, `${marked}|CH3(2)${igg1}${seqs.replace(holeCys, hole)}`]) {
    expect(reviews(source, 'KIH-DISULFIDE')[0]?.message).toContain('lacks a uniquely resolved');
  }
});

test('reports IgG4 S/P228 and FcRn signatures with an explicit ADCC goal', () => {
  const { H, CH2, CH3 } = HEAVY_REFERENCES.IgG4;
  const p228 = H.sequence.replace('GPPCPS', 'GPPCPP');
  const yte = CH2.sequence.replace('MISRT', 'YITRE');
  const ls = CH3.sequence.replace('MHEALHNH', 'LHEALHSH');
  const source = `H(1)${igg4}-CH2(2)${igg4}[MOD:ENHANCEADCC]-CH3(3)${igg4}\nASEQ(1)=${H.sequence};ASEQ(2)=${yte};ASEQ(3)=${ls};`;
  expect(reviews(source, 'IGG4-HINGE')[0]?.message).toContain('EU S228');
  expect(reviews(source.replace(H.sequence, p228), 'IGG4-HINGE')[0]?.message).toContain('EU P228');
  const fcRn = reviews(source, 'FCRN-DESIGN').map(({ message }) => message);
  expect(fcRn).toEqual([expect.stringContaining('YTE, EU M252Y/S254T/T256E'), expect.stringContaining('LS, EU M428L/N434S')]);
  expect(fcRn.every(message => message.includes('enhanced ADCC goal is declared'))).toBe(true);
  expect(reviews(source.replace('[MOD:ENHANCEADCC]', '[MOD:NOADCC]'), 'FCRN-DESIGN').every(({ message }) => !message.includes('goal is declared'))).toBe(true);
});

test('reads terminal, missing and internal K447 using the supplied sequence', () => {
  const terminal = `CH3(1)${igg1}\nASEQ(1)=${humanCh3};`;
  expect(reviews(terminal, 'FC-K447')[0]?.message).toContain('at the C terminus and may be processed');
  expect(reviews(terminal.replace(humanCh3, humanCh3.slice(0, -1)), 'FC-K447')[0]?.message).toContain('absent from the supplied C terminus');
  expect(reviews(terminal.replace('\n', '-L(2)\n') + 'ASEQ(2)=GS;', 'FC-K447')[0]?.message).toContain('internal to the chain');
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

test('labels Fc N297 where EU coordinates are resolved and skips inferred sequence chemistry', () => {
  const source = `CH2(1)${igg1}\nASEQ(1)=${HEAVY_REFERENCES.IgG1.CH2.sequence};`;
  expect(reviews(source, 'N-SEQUON')[0]?.message).toContain('Fc EU N297');
  expect(reviews(`CH2(1)${igg1}`, 'N-SEQUON')).toEqual([]);
  expect(reviews('X-X(2)\nASEQ(2)=NGT;', 'N-SEQUON')).toEqual([]);
  expect(reviews('X[LENGTH:9007199254740991]-X(2)\nASEQ(2)=NGT;', 'N-SEQUON')).toEqual([]);
});

const dsFvNote = '[NOTE:@MultiAb:dsFv=Kabat-VH44/VL100]';
function dsFvDocument({ lightRows = '2 100 C Q', lightScheme = 'Kabat', lightSequence = 'AC', selected = true }:
  { lightRows?: string; lightScheme?: 'Kabat' | 'IMGT'; lightSequence?: string; selected?: boolean } = {}): string {
  const source = `VH(1:2)${selected ? dsFvNote : ''}|VL(2:1)\nASEQ(1)=CG;ASEQ(2)=${lightSequence};`;
  const vh = setVariableNumbering(parseAbml(source).molecule, { chain: 0, index: 0 }, { scheme: 'Kabat', source: 'VH map', rows: '1 44 C G\n2 44A G' });
  return serializeAbml(setVariableNumbering(vh, { chain: 1, index: 0 }, { scheme: lightScheme, source: 'VL map', rows: lightRows }));
}

test('reviews only the selected Kabat pair, with declared original residues and without modifying sequence or lines', () => {
  const source = dsFvDocument();
  const { molecule } = parseAbml(source);
  const [review] = reviews(source, 'DSFV-SITES');
  expect(review?.chains).toEqual([1, 2]);
  expect(review?.message).toContain('Chain 1 VH Kabat 44: C (domain residue 1, chain residue 1; original G declared; source: VH map)');
  expect(review?.message).toContain('Chain 2 VL Kabat 100: C (domain residue 2, chain residue 2; original Q declared; source: VL map)');
  expect(review?.message).toContain('Both specified cysteines are present. Connectivity is unconfirmed.');
  expect(reviews(dsFvDocument({ selected: false }), 'DSFV-SITES')).toEqual([]);
  expect(serializeAbml(molecule)).toBe(source);
  expect(exportChainsFasta(assembleChains(molecule))).toBe('>chain_1\nCG\n>chain_2\nAC\n');
  expect(renderAbmlSvg(molecule)).not.toMatch(/disulfide bond\(s\)|source: VH map/);
  expect(renderBatchRow({ id: 'dsfv', index: 0, original: source, source }).messages).toContainEqual(expect.stringContaining('[DSFV-SITES]'));
});

test.each([
  { lightRows: '2 100A C' }, { lightScheme: 'IMGT' as const }, { lightRows: '2 100 A', lightSequence: 'AA' },
])('does not verify the specified cysteine pair using %j', input => {
  const [review] = reviews(dsFvDocument(input), 'DSFV-SITES');
  expect(review?.message).toContain('The specified cysteine pair is not verified.');
  expect(review?.message).not.toContain('Both specified cysteines are present.');
});

test('does not assume an original residue, stale mapping or unambiguous light-chain assignment', () => {
  const native = dsFvDocument({ lightRows: '2 100 C C' });
  expect(reviews(native, 'DSFV-SITES')[0]?.message).toContain('original residue declared as C; no Cys substitution shown');
  const source = dsFvDocument();
  expect(reviews(source.replace('ASEQ(2)=AC', 'ASEQ(2)=GC'), 'DSFV-SITES')[0]?.message).toContain('no valid exact-site declaration');
  expect(reviews(source.replace('VL(2:1)', 'VL(2)'), 'DSFV-SITES')[0]?.message).toContain('reciprocally paired');
  expect(reviews(source.replace(/(\|VL[^\n]+)\n/, '$1|VH(3:2)\n'), 'DSFV-SITES')[0]?.message).toContain('uniquely');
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
