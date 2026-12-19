import { projectFixture as molecule, reopenProject } from './project-fixture.js';
import type { DomainMetadataMap, HumanSubclass } from './index.js';
import { ABML_LIBRARY } from './abml-library.js';
import { ABML_LIBRARY_SEQUENCES } from './abml-library-sequences.js';
import { withDomainSequences } from './abml-model.js';
import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { serializeAbml } from './abml-serializer.js';
import { bindDomainAnnotations, readDomainAnnotations } from './domain-annotations.js';
import { applyFrPreset, findFvUnits, removeFrPreset } from './fr-sequence.js';
import { applyJunctionEdit } from './junction-sequence.js';
import { clearNonIggSubclasses, findNonIggConstantDomains } from './sequence-metadata.js';
import { applyFcPreset } from './fc-sequence.js';
import { assembleChains, disulfideEditWarnings, shiftedCysteinePosition, exportChainsFasta, exportUniqueChainsFasta, groupChainSequences, getDomainLightType, getDomainSubclass, setDomainLightType, setDomainSubclass } from './chain-sequences.js';
const chains = (s: string, metadata?: DomainMetadataMap) => assembleChains(molecule(s, metadata));

// docs/feature-map.md#分子名称与单分子导出
test('appends a single-line molecule name after existing FASTA fields in both chain views', () => {
  const all = chains('VHH(1)|VHH(2)|CH3\nASEQ(1)=ACDE;\nASEQ(2)=ACDE;');
  const unique = groupChainSequences(all);
  const rawName = '  候选 / A&B\n>02  ';
  for (const [unnamed, named] of [
    [exportChainsFasta(all), exportChainsFasta(all, rawName)],
    [exportUniqueChainsFasta(unique), exportUniqueChainsFasta(unique, rawName)],
  ]) {
    expect(unnamed).toMatch(/ TEMPLATE\n/);
    expect(named).toBe(unnamed.replace(/^>.*$/gm, '$& molecule=候选 / A&B >02'));
  }
  expect(exportUniqueChainsFasta(unique, '  ')).toBe(exportUniqueChainsFasta(unique));
  expect(exportUniqueChainsFasta(unique, rawName)).toContain('>unique_1 copies=2 chains=1,2 molecule=候选 / A&B >02\nACDE\n');
});

test.each([
  ['IgG1', 'P01857-1', [98,16,110,106], 'd922a9eda9e8b64ce762148360f43ca04cf98131a81930d706fdefdf98ba7d15'],
  ['IgG1(REM)', 'Y14737', [98,16,110,106], '4886f3fd325830ff577a78267cbf7a7044a6ba3d4858c55a59ffdd6d84dc43a9'],
  ['IgG4', 'P01861-1', [98,13,109,107], '4248d24fb1aa7ea1636840c0c99676b4cdee7057cefc6bd72bc3bbb5eb5be06c'],
] as const)('tiles the exact secreted %s isoform FASTA (including hinge junctions and terminal GK)', (subclass, accession, lengths, digest) => {
  const [chain] = chains('CH1(1)-H(2)-CH2(3)-CH3(4)', Object.fromEntries([1, 2, 3, 4].map(id => [id, { subclass }])));
  expect(chain!.segments.map(s => s.length)).toEqual(lengths);
  expect(chain!.segments.every(s => s.accession === accession && s.origin === 'reference')).toBe(true);
  expect(createHash('sha256').update(chain!.sequence!).digest('hex')).toBe(digest);
});

test.each([['VH', '3WD5_3', [8,8,14]], ['kappa', '3WD5_2', [6,3,9]], ['lambda', 'WO2025128706A1_3', [6,3,11]]] as const)('masks exactly the three IMGT CDRs of %s', (input, accession, cdrLengths) => {
  const s = (input === 'VH' ? chains('VH') : chains('VL(1)', { 1: { lightType: input } }))[0]!.segments[0]!;
  expect(s.accession).toBe(accession);
  expect(s.regions.map(r => r.name)).toEqual(['FR1','CDR1','FR2','CDR2','FR3','CDR3','FR4']);
  let next = 0;
  for (const [i,r] of s.regions.entries()) {
    expect(r.start).toBe(next); next = r.end;
    const part = s.sequence!.slice(r.start, r.end);
    if (i % 2) expect(part).toBe('X'.repeat(cdrLengths[(i-1)/2]!)); else expect(part).toMatch(/^[ACDEFGHIKLMNPQRSTVWY]+$/);
  }
  expect(next).toBe(s.length);
});

test.each(['CH2|CH2', 'CH3|CH3', 'VH|VL'])('reserves the conserved cysteines for %s', source => {
  const model = molecule(source);
  const warnings = disulfideEditWarnings(model, assembleChains(model), { chain: 0, index: 0 }, { chain: 1, index: 0 }, 1);
  expect(warnings[0]).toMatch(/available cysteines/);
  if (source === 'CH2|CH2') expect(warnings[1]).toMatch(/unusual CH2–CH2/);
});

test('reserves two cysteines per unnumbered Ig domain and makes extra cysteines available', () => {
  const model = molecule('VH(1)|VL(2)\nASEQ(1)=ACACAC;ASEQ(2)=ACACAC;');
  expect(disulfideEditWarnings(model, assembleChains(model), { chain: 0, index: 0 }, { chain: 1, index: 0 }, 1)).toEqual([]);
});

test('allows S354C and Y349C after reserving the conserved CH3 cysteines', () => {
  const base = molecule('CH3(1)|CH3(2)', { 1: { subclass: 'IgG1' }, 2: { subclass: 'IgG1' } });
  const model = applyFcPreset(applyFcPreset(base, 0, 0, 'KIH-S354C', true), 1, 0, 'KIH-Y349C', true);
  expect(disulfideEditWarnings(model, assembleChains(model), { chain: 0, index: 0 }, { chain: 1, index: 0 }, 1)).toEqual([]);
});

test('allows numbered framework cysteines at VH44 and VL100 after reserving the conserved pair', () => {
  const base = molecule('VH(1:2)|VL(2:1)');
  const result = applyFrPreset(base, undefined, findFvUnits(base)[0]!);
  expect(result.ok).toBe(true);
  if (!result.ok) throw Error(result.reason);
  expect(disulfideEditWarnings(result.molecule, assembleChains(result.molecule),
    { chain: 0, index: 0 }, { chain: 1, index: 0 }, 1)).toEqual([]);
});

test('reserves cysteines for existing unannotated bonds exactly once per pair', () => {
  const model = molecule('H(1:3){1}|H(2)|CL(3:1){1}\nASEQ(1)=ACCC;ASEQ(2)=ACCC;');
  const check = (count: number): string[] => disulfideEditWarnings(model, assembleChains(model), { chain: 0, index: 0 }, { chain: 1, index: 0 }, count);
  expect(check(2)).toEqual([]);
  expect(check(3)[0]).toMatch(/available cysteines/);
});

test('does not count a residue-annotated bond a second time as an unannotated declaration', () => {
  const model = molecule('H(1:3){1}|H(2)|H(3:1){1}\nASEQ(1)=ACCC;ASEQ(2)=ACCC;ASEQ(3)=ACCC;');
  const annotated = { left: { domainId: 1, position: 2, sequence: 'ACCC', chain: 'A', chainPosition: 2 },
    right: { domainId: 3, position: 2, sequence: 'ACCC', chain: 'C', chainPosition: 2 }, source: 'fixture', evidence: 'annotated' } as const;
  const check = (count: number): string[] => disulfideEditWarnings(model, assembleChains(model), { chain: 0, index: 0 }, { chain: 1, index: 0 }, count, [annotated]);
  expect(check(2)).toEqual([]);
  expect(check(3)[0]).toMatch(/available cysteines/);
});

test.each(['L', 'C'])('warns when a %s domain is involved in a disulfide', type => {
  const model = molecule(`${type}(1)|H(2)\nASEQ(2)=AC;`);
  expect(disulfideEditWarnings(model, assembleChains(model), { chain: 0, index: 0 }, { chain: 1, index: 0 }, 1)).toContain(`Review the unusual ${type}–H disulfide.`);
});

test('template numbering projects across junction insertions without assigning the new residue a reference position', () => {
  const model = molecule('VH(1)-CH1(2)', { 2: { subclass: 'IgG1' } });
  const original = assembleChains(model)[0]!;
  const edited = assembleChains(applyJunctionEdit(model, 0, 1, { kind: 'insert', residue: 'S' }))[0]!;
  const [variable, constant] = edited.segments;
  expect(variable!.variableNumbering?.maps.map(map => map.scheme)).toEqual(expect.arrayContaining(['Kabat', 'IMGT']));
  expect(constant?.sequence).toBe('S' + original.segments[1]?.sequence);
  expect(constant?.eu?.evidence).toBeUndefined();
  expect(constant?.eu?.unnumbered).toBe(1);
  expect(constant?.eu?.residues[0]).toMatchObject({ position: '118', domainPosition: 2, chainPosition: variable!.length! + 2 });
  expect(constant?.constantImgt?.get(1)).toBeUndefined();
  expect(constant?.constantImgt?.get(2)).toBe('1.4');
});

test.each([
  ['P0CG04', undefined, [[1, '1.5'], [2, '1.4']]],
  ['P0CG04', 'P0DOY2_CL', [[1, '1.5'], [2, '1.4']]],
  ['P0DOY2', 'P0CG04_CL', [[1, '1.5'], [2, '1.4']]],
  ['P0DOY3', 'P0DOY2_CL', [[1, '1.5'], [2, '1.4']]],
  ['P0CG04', 'P0DOY2', [[1, '1.5'], [2, '1.4']]],
  ['P0CG04', 'P01834_CL', []],
  ['P0CG04', 'P0DOY2_CH1', []],
] as const)('displays %s Kabat 107A and checks IMGT against alternate %s', async (reference, alternate, imgt) => {
  const hash = createHash('sha256').update('GQ').digest('hex');
  const lambda = { domain_id: 1, domain_type: 'CL', eu: { scheme: 'EU', coordinate_system: 'Kabat', reference,
    reference_sha256: hash, aseq_sha256: hash, alternate_reference: alternate, unnumbered: 0, residues: [
      { domain_position: 1, eu: 107, insertion: 'A', reference: 'G', observed: 'G' },
      { domain_position: 2, eu: 108, reference: 'Q', observed: 'Q' },
    ], substitutions: [], deletions: [] } };
  const imported = molecule('CL(1)\nASEQ(1)=GQ;');
  const records = readDomainAnnotations([lambda]);
  expect(records).toBeDefined();
  const segment = assembleChains(imported, await bindDomainAnnotations(imported, records))[0]!.segments[0]!;
  expect(segment.eu?.coordinateSystem).toBe('Kabat');
  expect(segment.eu?.residues[0]).toEqual({ position: '107A', reference: 'G', observed: 'G', domainPosition: 1, chainPosition: 1 });
  expect([...segment.constantImgt ?? []]).toEqual(imgt);
  expect(readDomainAnnotations([{ ...lambda, domain_type: 'CH2' }])).toEqual([]);
});

test.each(['IgA', 'IgM', 'IgE'] as const)('keeps manual %s constants unknown through a project round trip', subclass => {
  const source = 'VH(1)-CH1(2)-CH2(3)';
  const metadata = { 2: { subclass }, 3: { subclass } };
  const reopened = reopenProject(molecule(source, metadata));
  for (const chain of assembleChains(reopened).filter(({ segments }) => segments[0]?.domain.type === 'VH')) {
    expect(chain.segments.slice(1).every(segment => segment.origin === 'unknown' && !segment.eu && !segment.accession)).toBe(true);
  }
  const supplied = chains(`${source}\nASEQ(2)=ACDE;`, metadata);
  expect(supplied[0]?.segments[1]).toMatchObject({ sequence: 'ACDE', origin: 'aseq', source: 'AbML ASEQ(2)' });
  expect(() => exportChainsFasta(supplied)).toThrow('Chain 1 contains unresolved segments');
  expect(exportChainsFasta(chains('CH1(2)\nASEQ(2)=ACDE;', { 2: { subclass: 'IgA' } }))).toContain('\nACDE\n');
});

test('metadata is immutable, domain-scoped, serializable, and separate from manual notes', () => {
  const m = molecule('CL(1)[NOTE:manual,keep]-VL');
  const original = m.chains[0]!.domains[0]!;
  const typed = setDomainLightType(original, 'lambda');
  const changed = { ...m, chains: [{ ...m.chains[0]!, domains: [typed, m.chains[0]!.domains[1]!] }] };
  const [a,b] = assembleChains(reopenProject(changed))[0]!.segments;
  expect(a!.accession).toBe('P0DOY2'); expect(a!.length).toBe(106); expect(b!.accession).toBe('3WD5_2'); expect(b!.source).toMatch(/^Default example/);
  expect(getDomainLightType(original)).toBeNull(); expect(setDomainLightType(typed, null)).toEqual(original);
  const d = molecule('CH2').chains[0]!.domains[0]!;
  expect(getDomainSubclass(d)).toBeNull(); expect(getDomainSubclass(setDomainSubclass(d, 'IgG4'))).toBe('IgG4');
  expect(chains('H(1)-CL[LENGTH:2]', { 1: { subclass: 'IgG2' } }).flatMap(c => c.segments).every(s => s.sequence === null)).toBe(true);
});

test('ASEQs override templates; crossed constants, scFv and fusions remain in physical chain order', () => {
  const result = chains('VL(1)-CH1(2)|VH(3)-CL(4)-H(5)-CH2(6)-CH3(7)-L(8)-VL(9)-L(10)-VH(11) '+
    ['AA','CC','DD','EE','FF','GG','HH','II','KK','LL','MM'].map((s,i) => `ASEQ(${i+1})=${s};`).reverse().join(''));
  expect(exportChainsFasta(result)).toBe('>chain_1\nAACC\n>chain_2\nDDEEFFGGHHIIKKLLMM\n');
  expect(result[1]!.segments.every(s => s.origin === 'aseq' && !s.regions.length)).toBe(true);
});

test('slice a shared ASEQ only with unique, contiguous part ordinals and complete boundaries', () => {
  const src = "VL'2(9)[LENGTH:2]-L(1)-VL'1(9)[LENGTH:3] ASEQ(9)=ACDEF;ASEQ(1)=GG;";
  expect(chains(src)[0]!.sequence).toBe('EFGGACD');
  for (const text of [src.replace('[LENGTH:3]', ''),src.replace('LENGTH:3','LENGTH:4'),src.replace("VL'2", "VL'3"),src.replace("VL'2", "VL'1"),src.replace('-L(1)', '|L(1)')]) {
    expect(chains(text).some(c => c.sequence === null)).toBe(true);
  }
});

test('unknown lengths block multi-record export atomically; no default linker or DSEQ translation', () => {
  const [a,b] = chains('L[LENGTH:5]|X(2) DSEQ(2)=ACGT;');
  expect(exportChainsFasta([a!])).toBe('>chain_1 TEMPLATE\nXXXXX\n');
  expect(b!.length).toBeNull(); expect(() => exportChainsFasta([a!, b!])).toThrow(/Chain 2/);
  expect(chains('C[LENGTH:5]')[0]!.sequence).toBeNull();
  expect(chains('L[LENGTH:9007199254740991]')[0]!.sequence).toBeNull();
  expect(chains('VH(1) ASEQ(1)=AAAA;ASEQ(1)=CCCC;')[0]!.sequence).toBeNull();
  expect(exportChainsFasta(chains('VH'))).toContain('TEMPLATE');
});

test('assembles each physical chain with named examples and preserves supplied sequences', () => {
  const result = chains('VH(1)-CH1-H-CH2-CH3|VL-CL|VH-CL|VL-CH1|VHH-L[LENGTH:3]-VHH ASEQ(1)=ACDE;');
  expect(result.every(chain => chain.sequence && chain.isTemplate)).toBe(true);
  expect(result[0]!.segments[0]!.sequence).toBe('ACDE');
  expect(result[1]!.segments.map(segment => segment.accession)).toEqual(['3WD5_2', 'P01834']);
  expect(result[2]!.segments[1]!.accession).toBe('P01834');
  expect(result[3]!.segments[1]!.accession).toBe('P01857-1');
  expect(result[4]!.segments.map(segment => segment.accession)).toEqual(['3K1K_2', undefined, '3K1K_2']);
});

// docs/antibody-engineering-qa.md#library-固定参考序列
test.each(ABML_LIBRARY)('$id exports the original full chains and binds every applicable numbering map', async entry => {
  expect(entry.abml).not.toContain('ASEQ(');
  const structure = withDomainSequences(molecule(entry.abml), entry.sequences);
  const bindings = await bindDomainAnnotations(structure, entry.domainAnnotations);
  const assembled = assembleChains(structure, bindings);
  expect(assembled.map(chain => chain.sequence)).toEqual(entry.chains.map(chain => chain.sequence));
  if (entry.id === 'igg1-kih-crossmab-2-1') {
    expect(assembled).toHaveLength(5);
    expect(assembled[1]?.sequence).toBe(assembled[3]?.sequence);
    expect(assembled[2]?.segments.map(({ domain }) => domain.type).slice(0, 7))
      .toEqual(['VH', 'CH1', 'H', 'L', 'VH', 'CL', 'H']);
  }
  const fasta = exportChainsFasta(assembled);
  expect(fasta.match(/ TEMPLATE/g)?.length ?? 0).toBe(entry.chains.filter(ch => ch.sequence.includes('X')).length);
  expect(fasta.split(/^>[^\n]*\n/m).slice(1).map(record => record.replaceAll(/\s/g, ''))).toEqual(entry.chains.map(chain => chain.sequence));
  for (const segment of assembled.flatMap(chain => chain.segments)) {
    const { type, id } = segment.domain;
    expect(segment.origin).toBe('aseq');
    expect(type).not.toBe('X');
    if (type === 'VH' || type === 'VL' || type === 'VHH') {
      expect(segment.sequence?.match(/X+/g)).toHaveLength(3);
      expect(bindings.get(id!)?.status).not.toBe('stale');
    } else if (['CH1', 'CH2', 'CH3', 'H', 'CL'].includes(type)) {
      expect(bindings.get(id!)?.eu).toBeDefined();
    }
  }
});

test('clears only unsupported subclasses and preserves manual notes and supplied residues', () => {
  const input = molecule('CH1(1)[NOTE:keep]-CH2(2)|CH1(3)\nASEQ(1)=ACDE;', { 1: { subclass: 'IgA' }, 2: { subclass: 'IgG4' }, 3: { subclass: 'IgE' } });
  expect(findNonIggConstantDomains(input)).toEqual([
    { chain: 0, index: 0, subclasses: ['IgA'] }, { chain: 1, index: 0, subclasses: ['IgE'] },
  ]);
  expect(assembleChains(input)[1]!.segments[0]!.origin).toBe('unknown');
  const cleaned = clearNonIggSubclasses(input);
  expect(findNonIggConstantDomains(cleaned)).toEqual([]);
  expect(cleaned.sequences).toEqual(input.sequences);
  expect(serializeAbml(cleaned)).toBe('CH1(1)[NOTE:keep]-CH2(2)|CH1(3)');
  expect(cleaned.sequences.map(r=>[r.kind,r.id,r.value])).toEqual([['ASEQ', 1, 'ACDE']]);
  expect(findNonIggConstantDomains(input)).toHaveLength(2);
});

test('groups complete sequences in occurrence order, keeping unresolved chains separate', () => {
  const grouped = groupChainSequences(chains('VHH(1)|VHH(2)|VH(3)|C|C|VHH(4) ASEQ(1)=ACDE; ASEQ(2)=ACDF; ASEQ(3)=ACDE; ASEQ(4)=ACDX;'));
  expect(grouped.map(group => group.chains.map(chain => chain.chainIndex + 1))).toEqual([[1, 3], [2], [4], [5], [6]]);
  expect(grouped.map(group => group.isTemplate)).toEqual([false, false, true, true, true]);
  expect(() => exportUniqueChainsFasta(grouped)).toThrow('Chain 4 contains unresolved segments');
  expect(exportUniqueChainsFasta(grouped.filter(group => group.representative.sequence))).toBe(
    '>unique_1 copies=2 chains=1,3 note=domain-boundaries-differ\nACDE\n>unique_2 copies=1 chains=2\nACDF\n>unique_3 copies=1 chains=6 TEMPLATE\nACDX\n');
});


test('the default lambda template has only its canonical cysteines and an exact Kabat 100', () => {
  const segment = chains('VL(1)', { 1: { lightType: 'lambda' } })[0]!.segments[0]!;
  const maps = segment.variableNumbering?.maps;
  expect(maps?.find(map => map.scheme === 'IMGT')?.residues.filter(site => site.observed === 'C').map(site => site.position)).toEqual([23, 104]);
  expect(maps?.find(map => map.scheme === 'Kabat')?.residues.find(site => site.position === 100 && !site.insertion)?.observed).toBe('G');
});

test.each([['IgG1', 'IgG4', 109, 1], ['IgG4', 'IgG1', 110, 0], ['IgG1(REM)', 'IgG4', 109, 1]])(
  'tiles EU G341 once in a %s CH2 and %s CH3 template', (ch2, ch3, leftLength, rightGlycines) => {
    const chain = chains('CH2(1)-CH3(2)', { 1: { subclass: ch2 as HumanSubclass }, 2: { subclass: ch3 as HumanSubclass } })[0]!;
    const [left, right] = chain.segments;
    expect(chain.sequence).toContain('ISKAKGQPRE');
    expect(left?.length).toBe(leftLength);
    expect(right?.sequence?.startsWith('G')).toBe(Boolean(rightGlycines));
    const g341 = chain.segments.flatMap(segment => segment.eu?.residues.filter(site => site.eu === 341) ?? []);
    expect(g341).toEqual([expect.objectContaining({ observed: 'G', chainPosition: 110 })]);
    expect(right?.eu?.residues.find(site => site.eu === 342)?.chainPosition).toBe(111);
  });


test('preserves the sequence and coordinates of a saved 1LIL lambda FR edit', () => {
  const model = molecule('VH(1:2)|VL(2:1)', { 2: { lightType: 'lambda', frEdit: { mode: 'ref', from: 'G', annotation: false, bond: false, index: 98, signature: '1LIL_1' } } });
  const original = assembleChains(model)[1]?.segments[0];
  expect(original).toMatchObject({ accession: '1LIL_1', length: 106, mutationWarnings: [] });
  expect(original?.sequence?.[98]).toBe('C');
  const edited = removeFrPreset(model, undefined, findFvUnits(model)[0]!, undefined, 2);
  expect(edited.ok).toBe(true);
  if (!edited.ok) return;
  const restored = assembleChains(edited.molecule)[1]?.segments[0];
  expect(restored).toMatchObject({ accession: '1LIL_1', length: 106, mutationWarnings: [] });
  expect(restored?.sequence).toBe(original?.sequence?.slice(0, 98) + 'G' + original?.sequence?.slice(99));
});

test('P5.14–15 Library defaults cover truncated hinges and only fused CH3 ends', () => {
  let fusions = 0;
  for (const entry of ABML_LIBRARY_SEQUENCES) {
    if (entry.subclass === 'IgG4') {
      const hinges = entry.chains.filter(c => c.sequence.includes('YGPPCP'));
      expect(hinges.length > 0).toBe(entry.id !== 'fab-igg4');
      for (const { sequence } of hinges) expect(sequence).toContain('YGPPCPPC');
      expect(entry.description.includes('S228P')).toBe(hinges.length > 0);
    }
    if (!/^igg[14]-(scfv|vhh)-/.test(entry.id)) {
      expect(entry.description, entry.id).not.toContain('K447del');
      continue;
    }
    fusions++;
    const fused = entry.chains.filter(c => /SLS[PL]GGGGGSGGGGS/.test(c.sequence));
    expect(fused).toHaveLength(entry.id.endsWith('2-1') ? 1 : 2);
    if (entry.id.endsWith('2-1')) expect(entry.chains[2]!.sequence.endsWith('GK')).toBe(true);
    expect(entry.description).toContain('K447del');
  }
  expect(fusions).toBe(10);
});

test('marks a domain with DSEQ but no ASEQ instead of presenting it as an ordinary reference', () => {
  const [chain] = assembleChains(molecule('CH2(1)\nDSEQ(1)=GCTGCT;', { 1: { subclass: 'IgG1' } }));
  const [segment] = chain!.segments;
  expect(segment?.mutationWarnings).toEqual([expect.stringContaining('DSEQ(1) has no ASEQ')]);
  expect(segment?.source).toContain('DSEQ(1) has no ASEQ');
  expect(chain!.isTemplate).toBe(true);
  const [withAseq] = assembleChains(molecule('CH2(1)\nASEQ(1)=AAA;\nDSEQ(1)=GCTGCT;'));
  expect(withAseq!.segments[0]?.mutationWarnings).toEqual([]);
});

test('notes unique FASTA groups whose copies disagree on domain boundaries', () => {
  const aligned = groupChainSequences(chains('X(1)|X(2)\nASEQ(1)=AAAA;ASEQ(2)=AAAA;'));
  expect(exportUniqueChainsFasta(aligned)).not.toContain('domain-boundaries-differ');
  const mixed = groupChainSequences(chains('X(1)|X(2)-X(3)\nASEQ(1)=AAAA;ASEQ(2)=AA;ASEQ(3)=AA;'));
  expect(mixed).toHaveLength(1);
  expect(exportUniqueChainsFasta(mixed)).toContain('note=domain-boundaries-differ');
});

test('tracks a cysteine across insertions and deletions but not across its own replacement', () => {
  expect(shiftedCysteinePosition('AACAA', 'GAACAA', 3)).toBe(4);
  expect(shiftedCysteinePosition('AACAA', 'ACAA', 3)).toBe(2);
  expect(shiftedCysteinePosition('AACAA', 'AACAAGG', 3)).toBe(3);
  expect(shiftedCysteinePosition('AACAA', 'AAAAA', 3)).toBeNull();
  expect(shiftedCysteinePosition('AACAA', 'AAAA', 3)).toBeNull();
  expect(shiftedCysteinePosition('AACAA', 'AACAA', 2)).toBeNull();
});

test('asks for review of cross-region disulfides but not ordinary Fab or hinge pairs', () => {
  const warnings = (source: string, first: number, second: number) => {
    const m = molecule(source);
    return disulfideEditWarnings(m, assembleChains(m), { chain: 0, index: first }, { chain: 0, index: second }, 1)
      .filter(message => message.startsWith('Review the unusual'));
  };
  const source = 'CH1(1)-CH3(2)-CL(3)\nASEQ(1)=ACAA;ASEQ(2)=ACAA;ASEQ(3)=ACAA;';
  expect(warnings(source, 0, 1)).toEqual(['Review the unusual CH1–CH3 disulfide.']);
  expect(warnings(source, 0, 2)).toEqual([]);
});

test('Unique uses ordered specificities only while an X remains', () => {
  const source = 'VH.a(1)-VL.b(2)|VH.b(3)-VL.a(4)|VH.a(5)-VL.b(6)\n'
    + Array.from({length: 6}, (_, i) => `ASEQ(${i + 1})=ACX;`).join('\n');
  const grouped = groupChainSequences(chains(source));
  expect(grouped.map(g => g.chains.map(c => c.chainIndex))).toEqual([[0, 2], [1]]);
  expect(exportUniqueChainsFasta(grouped)).toContain('copies=2 chains=1,3');
  expect(groupChainSequences(chains(source.replaceAll('ACX', 'ACD')))).toHaveLength(1);
});

test('Library retains distinct arm labels even where the masks are identical', () => {
  for (const entry of ABML_LIBRARY.filter(e => /^(common-light|tandem-vhh)/.test(e.id))) {
    const labels = molecule(entry.abml).chains.flatMap(chain => chain.domains.flatMap(d => d.specificity ?? []));
    expect(labels).toEqual(entry.id.startsWith('common-light') ? ['a','ab','b','ab'] : entry.group === '1+1' ? ['a','b'] : ['a','b','c']);
  }
});
