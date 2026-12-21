import { afterEach, expect, test, vi } from 'vitest';
import { FRAMEWORK_REFERENCES, annotateCrossMabArm, crossMabDetails, exchangeCrossMabArm, applyFcPreset, assembleChains, parseAbml, serializeAbml, withDomainMetadata } from '@multiab/core';
import type { BackendEuNumbering, ChainSequenceSegment } from '@multiab/core';
import { batchRowPdfFilename, batchRowSequencePdf, batchSequencePdfZip, buildChainSequenceReport, hingeDifference, pdfDomainMutations, pdfGroupMutations, pdfRuns, projectResidues } from './chain-sequence-report';
import type { BatchDisplayRow } from './batch-worker';
import { chainSequencePdf } from './chain-sequence-pdf';
import { moleculeFilename } from './export';

// Chromium acceptance covers the Format diagram; these tests exercise jsPDF's text and vector operators directly.
vi.mock('svg2pdf.js', async () => {
  const { jsPDF } = await import('jspdf');
  jsPDF.API.svg = async function (this: InstanceType<typeof jsPDF>) { return this; };
  return {};
});
afterEach(() => vi.unstubAllGlobals());

const abml = (text: string) => parseAbml(text).molecule;
const warningTriangle = /^44\. [\d.]+ m\n50\. [\d.]+ l\n38\. [\d.]+ l\n44\. [\d.]+ l\nh\nB$/gm;
const change = (from: string, to: string, index: number, details: Partial<ChainSequenceSegment['changes'][number]> = {}) =>
  ({ from, to, index, eu: null, presetId: null, category: 'other' as const, origin: 'observed' as const, ...details });

test('partitions full and domain runs by CDR and mutation independently, preserving unknown placeholders', () => {
  const [chain] = assembleChains(abml('VH(1)-X(2)[LENGTH:251]-X(3)[LENGTH:2]\nASEQ(1)=ACDEF;'));
  const [vh, long, short] = chain!.segments;
  const segment = { ...vh!, changes: [change('S', 'C', 1, { category: 'disulfide' }), change('W', 'EF', 3, { junction: true }), change('G', '', 2)] };
  const input = { ...chain!, segments: [segment, long!, short!] };
  const projections = projectResidues(input, 'IMGT');
  const domains = input.segments.map((part, index) => pdfRuns(part, index ? projections[index]!
    : { ...projections[0]!, regions: ['FR1', 'CDR1', 'CDR2', 'FR2', 'FR2'] }));
  expect(domains[0]).toEqual([
    { text: 'A' }, { text: 'C', cdr: true, category: 'disulfide' }, { text: 'D', cdr: true }, { text: 'EF', category: 'other' },
  ]);
  expect(domains.flat()).toEqual([...domains[0]!, { text: '', placeholderLength: 251 }, { text: 'XX' }]);
});

test('formats single-site and multi-site presets and keeps an observed terminal deletion once', () => {
  let molecule = withDomainMetadata(abml('H(1)-CH2(2)-CH3(3)'), { 1: { subclass: 'IgG4' }, 2: { subclass: 'IgG4' }, 3: { subclass: 'IgG4' } });
  for (const [domain, preset] of [[0, 'S228P'], [1, 'YTE'], [1, 'N297A'], [2, 'KIH-knob'], [2, 'K447del']] as const) {
    molecule = applyFcPreset(molecule, 0, domain, preset, true);
  }
  const [chain] = assembleChains(molecule);
  const [hinge, ch2, ch3] = chain!.segments;
  const evidence: BackendEuNumbering = {
    scheme: 'EU', reference: 'P01861', reference_sha256: '', aseq_sha256: '', unnumbered: 0, residues: [], substitutions: [],
    deletions: [{ eu: 447, reference: 'K', name: 'K447del' }],
  };
  expect(chain!.segments.map(segment => pdfDomainMutations(molecule, chain!, segment))).toEqual([
    [{ label: 'S228P (EU)', category: 'other' }],
    [{ label: 'YTE (M252Y/S254T/T256E, EU)', category: 'fcrn' }, { label: 'N297A (EU)', category: 'effector' }],
    [{ label: 'K447del (EU)', category: 'other' }, { label: 'KIH knob (T366W, EU)', category: 'kih' }],
  ]);
  expect(hinge!.changes).toHaveLength(1);
  expect(ch2!.changes).toHaveLength(4);
  expect(pdfDomainMutations(molecule, chain!, { ...ch3!, eu: { ...ch3!.eu!, evidence } })
    .filter(({ label }) => label.includes('K447del'))).toEqual([{ label: 'K447del (EU)', category: 'other' }]);
});

test('uses numbered substitutions, merges recorded deletions, and lists junction edits after other changes', () => {
  const molecule = abml('CH3(1)\nASEQ(1)=RSAC;');
  const [chain] = assembleChains(molecule);
  const [domain] = chain!.segments;
  const changes = [change('H', 'R', 0), change('T', 'A', 2), change('G', '', 1, { eu: 236 }),
    change('', 'S', 1, { junction: true }), change('AS', '', 2, { junction: true }), change('A', 'S', 1, { junction: true })];
  const evidence: BackendEuNumbering = {
    scheme: 'EU', reference: 'P01857', reference_sha256: '', aseq_sha256: '', unnumbered: 0, residues: [], substitutions: [],
    deletions: [{ eu: 236, reference: 'G', name: 'G236del' }, { eu: 237, reference: 'G', name: 'G237del', canonical_gap: true },
      { eu: 238, reference: 'P', name: 'P238del' }],
  };
  const eu = { scheme: 'EU' as const, reference: { accession: 'P01857', sourceUrl: '' }, unnumbered: 3, evidence,
    residues: [{ position: '435', eu: 435, domainPosition: 1, chainPosition: 1, reference: 'H', observed: 'R' }] };
  expect(pdfDomainMutations(molecule, chain!, { ...domain!, changes, eu }).map(({ label }) => label)).toEqual([
    'H435R (EU)', 'T->A (domain pos 3)', 'G236del (EU)', 'P238del (EU)',
    'Junction insertion +S', 'Junction deletion -AS', 'Junction substitution A->S',
  ]);
  expect(pdfDomainMutations(molecule, chain!, { ...domain!, changes: [change('S', 'N', 0)], eu: {
    scheme: 'EU', coordinateSystem: 'Kabat', reference: { accession: 'P0DOY2', sourceUrl: '' }, unnumbered: 3,
    residues: [{ ...eu.residues[0]!, position: '154', reference: 'S', observed: 'N' }],
  } })).toEqual([{ label: 'S154N (Kabat)', category: 'other' }]);
});

test('avoids repeating component presets when backend evidence confirms the combined preset', () => {
  const molecule = abml('CH2(1)\nASEQ(1)=AAG;');
  const [chain] = assembleChains(molecule);
  const [domain] = chain!.segments;
  const evidence: BackendEuNumbering = {
    scheme: 'EU', reference: 'P01857', reference_sha256: '', aseq_sha256: '', unnumbered: 0, residues: [], substitutions: [],
    deletions: [], presets: ['LALA', 'P329G', 'LALAPG'],
  };
  const changes = [change('L', 'A', 0, { eu: 234, presetId: 'LALA', category: 'effector' }),
    change('L', 'A', 1, { eu: 235, presetId: 'LALA', category: 'effector' }),
    change('P', 'G', 2, { eu: 329, presetId: 'P329G', category: 'effector' })];
  const eu = { scheme: 'EU' as const, reference: { accession: 'P01857', sourceUrl: '' }, unnumbered: 0,
    residues: changes.map(({ index, eu, from, to }) => ({ eu: eu!, position: `${eu}`, domainPosition: index + 1,
      chainPosition: index + 1, reference: from, observed: to })) };
  expect(pdfDomainMutations(molecule, chain!, { ...domain!, changes, eu }, new Map([[1, evidence]])))
    .toEqual([{ label: 'LALAPG (L234A/L235A/P329G, EU)', category: 'effector' }]);
});

test('includes an observed dsFv preset and distinguishes annotation-only differences within aligned groups', () => {
  const vh = abml('VH(1)\nASEQ(1)=C;');
  const [chain] = assembleChains(vh);
  expect(pdfDomainMutations(vh, chain!, { ...chain!.segments[0]!, changes: [change('', 'C', 0, { presetId: 'DSFV-H44C', category: 'disulfide' })] }))
    .toEqual([{ label: 'VH H44C (Kabat)', category: 'disulfide' }]);
  const tagged = (id: number) => `CH3+(${id})[NOTE:charge-positive]`;
  const compare = (second: string) => {
    const molecule = abml(`${tagged(1)}|${second}\nASEQ(1)=AC;\nASEQ(2)=AC;`);
    return pdfGroupMutations(molecule, assembleChains(molecule), 0);
  };
  expect(compare('CH3(2)')).toEqual([{ label: 'Positive charge', category: 'kih', chain: 1 }]);
  expect(compare(tagged(2))).toEqual([{ label: 'Positive charge', category: 'kih' }]);
});

async function pdfStreams(pdf: Blob) {
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  const raw = Array.from(bytes, byte => String.fromCharCode(byte)).join('');
  const streams = await Promise.all([...raw.matchAll(/\/Length (\d+)\s*\/Filter \/FlateDecode\s*>>\s*stream\r?\n/g)]
    .map(async match => {
      const start = match.index + match[0].length;
      const stream = new Blob([bytes.slice(start, start + Number(match[1]))]).stream().pipeThrough(new DecompressionStream('deflate'));
      return new Response(stream).text();
    }));
  return { raw, streams };
}

// .specs/feature-map.md#分子名称与单分子导出
test('writes the molecule name in PDF metadata and the Format page before the diagram', async () => {
  const drawnAt: number[] = [];
  vi.stubGlobal('DOMParser', class {
    parseFromString() {
      return { documentElement: { localName: 'svg', getAttribute: () => '100', setAttribute: () => {}, querySelectorAll: () => [] } };
    }
  });
  const { jsPDF } = await import('jspdf');
  const original = jsPDF.API.svg;
  jsPDF.API.svg = async function (this: InstanceType<typeof jsPDF>, _element, { y } = {}) { drawnAt.push(y ?? 0); return this; };
  try {
    const base = { formatSvg: '<svg/>', formatCaption: '1 physical chain', cdrScheme: 'IMGT' as const, legend: [], chains: [] };
    const unnamed = await pdfStreams(await chainSequencePdf(base));
    expect(unnamed.raw).toContain('/Title (MultiAb chain sequences)');
    const longPart = 'W'.repeat(37);
    const moleculeName = `Candidate 07 ${longPart}`;
    const named = await pdfStreams(await chainSequencePdf({ ...base, moleculeName }));
    expect(named.raw).toContain(`/Title (${moleculeName})`);
    expect(named.streams[0]).toMatch(/\(Candidate 07 W+\) Tj[\s\S]+\(W+\) Tj[\s\S]+\(Format\) Tj/);
    expect(drawnAt[1]).toBeGreaterThan(drawnAt[0]!);
  } finally {
    jsPDF.API.svg = original;
  }
});

test.each([
  ['候选 / & <A>', '候选 - & -A-'],
  ['CON.txt', '_CON.txt'],
  ['  ..  ', 'multiab'],
  [undefined, 'multiab'],
])('uses a safe download name for %s', (name, stem) => {
  expect(moleculeFilename(name, 'multiab', '-chains.pdf')).toBe(`${stem}-chains.pdf`);
});

test('writes CDR fills before selectable text in both sequence sections and paginates colored mutation labels', async () => {
  vi.stubGlobal('DOMParser', class {
    parseFromString() {
      return { documentElement: { localName: 'svg', getAttribute: () => '100', setAttribute: () => {}, querySelectorAll: () => [] } };
    }
  });
  const runs = [{ text: 'AC', cdr: true }, { text: 'D', cdr: true, category: 'disulfide' as const }, { text: 'E' }];
  const mutations = [{ label: 'VH H44C (Kabat)', category: 'disulfide' as const }, { label: 'Unclassified edit' },
    ...Array.from({ length: 170 }, (_, index) => ({ label: `Junction insertion +${String(index).padStart(3, '0')}ABCDEFGHIJKLMNOPQRSTVWY`, category: 'other' as const }))];
  const blob = await chainSequencePdf({ formatSvg: '<svg/>', formatCaption: '1 physical chain', cdrScheme: 'Kabat', legend: [], chains: [{
    name: 'Chain 1', source: '', sequenceLength: 4, notes: ['Chain warning'], fullRuns: runs,
    domains: [{ name: 'VH(1)', range: '4 aa', notes: ['Domain warning'], runs, mutations },
      { name: 'X(2)', range: '1 aa', notes: [], runs: [{ text: 'Z' }], mutations: [] }],
  }] });
  const { raw, streams } = await pdfStreams(blob);
  const content = streams.join('\n');
  const [, sections] = content.split('(Full-length sequence) Tj');
  const [full, details] = sections!.split('(Domain details) Tj');
  // 6 pt per cell, 12 pt high, with normal Courier F5 and bold Courier F6 over their respective fills.
  for (const section of [full!, details!]) {
    expect(section).toMatch(/0\.996 0\.949 0\.839 rg\n38\. [\d.]+ 12\. -12\. re\nf\nBT\n\/F5 10 Tf\n[^\n]+\n0\.118 0\.161 0\.2 rg\n38\. [\d.]+ Td\n\(AC\) Tj/);
    expect(section).toMatch(/0\.996 0\.949 0\.839 rg\n50\. [\d.]+ 6\. -12\. re\nf\nBT\n\/F6 10 Tf\n[^\n]+\n0\.094 0\.31 0\.584 rg\n50\. [\d.]+ Td\n\(D\) Tj/);
  }
  expect(content).toMatch(/\(Chain warning\) Tj[\s\S]+\(Full-length sequence\) Tj/);
  expect(details).toMatch(/\(E\) Tj[\s\S]+\(Mutations:\) Tj[\s\S]+0\.094 0\.31 0\.584 rg\n[^\n]+\n\(VH H44C \\\(Kabat\\\);\) Tj/);
  expect(details).toMatch(/0\.118 0\.161 0\.2 rg\n[^\n]+\n\(Unclassified edit;\) Tj/);
  expect(streams.filter(page => page.includes('Junction insertion'))).toHaveLength(2);
  expect(details).toMatch(/\(Junction insertion \+169[A-Z]+\) Tj[\s\S]+\(Domain warning\) Tj/);
  expect(content.match(/\(Mutations:\) Tj/g)).toHaveLength(1);
  expect(content).toContain('CDR \\(amber background, Kabat\\)');
  expect(content).toContain('Bold colored text marks mutated residues:');
  expect(content).not.toContain('Engineering review');
  const titles = [...raw.matchAll(/\/Title <FEFF([\da-f]+)>/gi)].map(([, hex]) =>
    hex!.match(/.{4}/g)!.map(unit => String.fromCharCode(parseInt(unit, 16))).join(''));
  expect(titles).toEqual(['Format', 'Full-length sequence', 'VH(1)', 'X(2)', 'Domain details', 'Chain 1', 'Sequence guide']);
});

// .specs/feature-map.md#editor-逐链序列与下载
test('marks template headings in physical and unique reports while leaving residues selectable', async () => {
  vi.stubGlobal('DOMParser', class {
    parseFromString() {
      return { documentElement: { localName: 'svg', getAttribute: () => '100', setAttribute: () => {}, querySelectorAll: () => [] } };
    }
  });
  const template = assembleChains(abml('CH1(2)'))[0]!.sequence;
  expect(template).toMatch(/^[A-Z]+$/);
  const molecule = abml(`CH1(1)|CH1(2)|X(3)\nASEQ(1)=${template};\nASEQ(3)=ACDE;`);
  const makeReport = (unique: boolean) => buildChainSequenceReport({ molecule, formatSvg: '<svg/>', unique });
  const all = makeReport(false);
  const unique = makeReport(true);
  expect(all.chains.map(({ isTemplate }) => isTemplate)).toEqual([false, true, false]);
  expect(unique.chains.map(({ isTemplate }) => isTemplate)).toEqual([true, false]);
  for (const [report, templateName, suppliedName] of [[all, 'Chain 2', 'Chain 3'], [unique, 'Unique 1', 'Unique 2']] as const) {
    const { streams } = await pdfStreams(await chainSequencePdf(report));
    const content = streams.join('\n');
    expect(content.match(warningTriangle)).toHaveLength(2);
    const [beforeTitle, afterTitle] = content.split(`(${templateName}) Tj`);
    expect(beforeTitle!.match(warningTriangle)).toHaveLength(1);
    const [templateSection, suppliedSection] = afterTitle!.split(`(${suppliedName}) Tj`);
    const [beforeFullLength, residues] = templateSection!.split('(Full-length sequence) Tj');
    expect(beforeFullLength!.match(warningTriangle)).toHaveLength(1);
    expect(residues!.match(warningTriangle)).toBeNull();
    expect(suppliedSection).not.toMatch(/Supplied sequence|ASEQ:|aa \/ \)/);
    expect(suppliedSection!.match(warningTriangle)).toBeNull();
    expect(suppliedSection).toContain('(ACDE) Tj');
  }
});

// .specs/feature-map.md#批量预览及导出
test('builds chain reports from the current row and writes one PDF per row, including unresolved rows', async () => {
  vi.stubGlobal('DOMParser', class {
    parseFromString() {
      return { documentElement: { localName: 'svg', getAttribute: () => '100', setAttribute: () => {}, querySelectorAll: () => [] } };
    }
  });
  const source = 'VHH(1)|X(2)-X(3)\nASEQ(1)=FGHI;\nASEQ(3)=KMNP;';
  const formatSvg = '<svg width="100" height="100"/>';
  const report = buildChainSequenceReport({ molecule: abml(source), moleculeName: 'Renamed', formatSvg });
  expect(report.chains[0]).toMatchObject({ sequenceLength: 4, fullRuns: [{ text: 'FGHI' }] });
  expect(report.chains[1]).toMatchObject({ sequenceLength: null, fullRuns: [], domains: [
    { range: 'Length unresolved', runs: [] }, { range: '4 aa / chain position unresolved', runs: [{ text: 'KMNP' }] },
  ] });

  const progress = vi.fn();
  const rows: BatchDisplayRow[] = [
    { id: 'Renamed', index: 0, source, original: 'VHH(1)\nASEQ(1)=ACDE;', svg: formatSvg, status: 'pass', messages: ['Informational engineering review'], warnings: [], statusReasons: [], classificationReviews: [] },
    { id: 'Unrenderable', index: 1, source: 'BROKEN', original: 'BROKEN', status: 'error', messages: ['Informational message', 'Invalid AbML'], warnings: ['Invalid AbML'], statusReasons: ['Invalid AbML'], classificationReviews: [] },
    { id: 'UNRENDERABLE', index: 2, source: 'BAD', original: 'BAD', status: 'error', messages: ['Second report'], warnings: ['Second report'], statusReasons: ['Second report'], classificationReviews: [] },
  ];
  const archive = await batchSequencePdfZip(rows, progress);
  const bytes = await archive.arrayBuffer();
  const view = new DataView(bytes);
  const PDFs: { name: string; pdf: Blob }[] = [];
  for (let cursor = 0; view.getUint32(cursor, true) === 0x04034b50;) {
    const size = view.getUint32(cursor + 18, true);
    const nameStart = cursor + 30;
    const dataStart = nameStart + view.getUint16(cursor + 26, true);
    const name = new TextDecoder().decode(bytes.slice(nameStart, dataStart));
    PDFs.push({ name, pdf: new Blob([bytes.slice(dataStart, dataStart + size)]) });
    cursor = dataStart + size;
  }
  expect(PDFs.map(({ name }) => name)).toEqual(['Renamed.pdf', 'row-2/Unrenderable.pdf', 'row-3/UNRENDERABLE.pdf']);
  const current = await pdfStreams(PDFs[0]!.pdf);
  const invalid = await pdfStreams(PDFs[1]!.pdf);
  expect(current.raw).toContain('/Title (Renamed)');
  expect(current.streams.join('\n')).toContain('(AbML) Tj');
  expect(current.streams.join('\n')).not.toContain('ASEQ');
  expect(invalid.streams.join('\n')).not.toContain('(AbML) Tj');
  expect(current.streams.join('\n')).toContain('(FGHI) Tj');
  expect(current.streams.join('\n').match(warningTriangle)).toHaveLength(2);
  expect(current.streams.join('\n')).not.toContain('(ACDE) Tj');
  expect(current.streams.join('\n')).not.toContain('(Diagnostics) Tj');
  expect(current.streams.join('\n')).not.toContain('Informational engineering review');
  expect((await pdfStreams(await batchRowSequencePdf(rows[0]!))).streams).toEqual(current.streams);
  expect(invalid.streams.join('\n')).not.toContain('(Diagnostics) Tj');
  expect(invalid.streams.join('\n')).toContain('(Invalid AbML) Tj');
  expect(invalid.streams.join('\n')).not.toContain('Informational message');
  expect((await pdfStreams(PDFs[2]!.pdf)).streams.join('\n')).toContain('(Second report) Tj');
  expect(progress.mock.calls).toEqual([[1], [2], [3]]);
});

test('P7 keeps only the first error on one line without diagnostic sections', async () => {
  const message = 'Unsupported domain '.repeat(30);
  const row: BatchDisplayRow = { id: 'Failed', index: 0, source: 'BAD', original: 'BAD', status: 'error',
    messages: [message], warnings: [message, 'Second reason'], statusReasons: [message], classificationReviews: [] };
  const { streams } = await pdfStreams(await batchRowSequencePdf(row));
  const text = streams.join('\n');
  expect(text).not.toMatch(/Diagnostics|Second reason/);
  expect(text.match(/\(Unsupported domain[^)]*\.\.\.\) Tj/g)).toHaveLength(1);
});

test('only a verified CrossMab transfer explains the matching hinge gaps in both views', () => {
  const source = abml('VH(1)-CH1(2:7)-H(3)[LENGTH:8]-CH2(4)-CH3(5)|VL(6)-CL(7:2)\nASEQ(1)=AAAA;ASEQ(2)=DKKV;ASEQ(3)=EPKSCDKT;ASEQ(6)=LLLL;ASEQ(7)=GEC;');
  const prepared = annotateCrossMabArm(source, 2, 'EPKSC', 'Reviewed sample');
  const annotations = { version: 1 as const, arms: [prepared.arm] };
  const detail = crossMabDetails(prepared.molecule, annotations)[0]!;
  const molecule = {...abml(exchangeCrossMabArm(serializeAbml(prepared.molecule), detail)), sequences:prepared.molecule.sequences};
  const chain = assembleChains(molecule)[0]!;
  const evidence: BackendEuNumbering = {
    scheme: 'EU', reference: 'P01857', reference_sha256: '', aseq_sha256: '', unnumbered: 0, residues: [], substitutions: [],
    deletions: Array.from('EPKSCT', (reference, i) => ({ eu: 216 + i, reference, name: reference + (216 + i) + 'del' })),
  };
  const hinge = { ...chain.segments[2]!, eu: { scheme: 'EU' as const, reference: { accession: 'P01857', sourceUrl: '' },
    unnumbered: 0, evidence, residues: [] } };
  expect(hingeDifference(molecule, hinge, annotations)?.transfer).toBe('H(3) → CH1(2) · EPKSC (EU 216–220)');
  expect(pdfDomainMutations(molecule, chain, hinge, undefined, annotations).map(item => item.label))
    .toEqual(['Local reference difference: T221del (EU)']);
  for (const invalid of [undefined, { version: 1 as const, arms: [{ ...prepared.arm, ch1Sequence: 'INVALID' }] }]) {
    expect(hingeDifference(molecule, hinge, invalid)?.transfer).toBe('');
    expect(pdfDomainMutations(molecule, chain, hinge, undefined, invalid)).toHaveLength(6);
  }
});

test.each([250, 251, 300])('preserves real residues beside a %i aa internal LENGTH placeholder', length => {
  const seq = 'ACD'.repeat(100);
  const [chain] = assembleChains(abml(`X(1)-L[LENGTH:${length}]-X(2) ASEQ(1)=${seq};ASEQ(2)=EF;`));
  const projections = projectResidues(chain!, 'IMGT');
  const runs = chain!.segments.map((part, i) => pdfRuns(part, projections[i]!));
  expect(runs).toEqual([[{ text: seq }], [length > 250 ? { text: '', placeholderLength: length } : { text: 'X'.repeat(length) }], [{ text: 'EF' }]]);
  expect(chain!.sequence).toBe(seq + 'X'.repeat(length) + 'EF');
});

test.each(['VH', 'VHH', 'kappa', 'lambda'] as const)('projects static IMGT regions only for an exact %s mask', key => {
  const { sequence } = FRAMEWORK_REFERENCES[key];
  const domain = key === 'VH' || key === 'VHH' ? key : 'VL';
  const chain = (value: string) => assembleChains(parseAbml(`${domain}(1)\nASEQ(1)=${value};`).molecule)[0]!;
  const sample = chain(sequence);
  const regions = projectResidues(sample, 'IMGT')[0]!.regions;
  expect(regions.map((region, i) => region?.startsWith('CDR') ? sequence[i] : '').join('')).toBe(sequence.replace(/[^X]/g, ''));
  expect(projectResidues(sample, 'Kabat')[0]!.regions).toEqual([]);
  expect(projectResidues(chain(sequence.slice(1)), 'IMGT')[0]!.regions).toEqual([]);
});

test('long portable AbML survives pagination as selectable text',async()=>{
  const abml='VHH[NOTE:'+('ABCD'.repeat(4500))+']';
  const {streams,raw}=await pdfStreams(await chainSequencePdf({formatCaption:'Test',cdrScheme:'IMGT',chains:[],legend:[],abml}));
  expect(raw).toMatch(/\/Title <FEFF00410062004D004C>/i);
  expect(streams.length).toBeGreaterThan(2);
  const lines=[...streams.join('\n').matchAll(/\(([ABCD]+)\) Tj/g)];
  expect(lines.length).toBeGreaterThan(100);
  const reconstructed=[...streams.join('\n').matchAll(/\(((?:VHH\[NOTE:)?[ABCD]+\]?)\) Tj/g)].map(m=>m[1]).join('');
  expect(reconstructed).toBe(abml);
});

test('a cancelled sequence report stops before rendering', async () => {
  await expect(chainSequencePdf({ formatCaption:'Test', cdrScheme:'IMGT', chains:[], legend:[] }, AbortSignal.abort())).rejects.toMatchObject({name:'AbortError'});
});

test('names batch sequence PDFs after the current molecule, preserving Unicode and safe file names', () => {
  expect(batchRowPdfFilename({ id: 'Original', moleculeName: '候选 A/B' })).toBe('候选 A-B.pdf');
  expect(batchRowPdfFilename({ id: 'Latest' })).toBe('Latest.pdf');
  expect(batchRowPdfFilename({ id: 'CON' })).toBe('_CON.pdf');
});
