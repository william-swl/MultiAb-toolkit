import { projectFixture } from './project-fixture.js';
import { expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { groupEngineeringReviews, assembleChains, batchReportHtml, LIGHT_REFERENCES, batchResultsCsv, bindDomainAnnotations, exportChainsFasta, HEAVY_REFERENCES, parseAbml, readBatchTable, renderAbmlSvg, renderBatchRow, reviewAntibodyEngineering, validateAbml, serializeAbml } from '@multiab/core';
import type { BackendEuNumbering, DomainAnnotation, DomainMetadataMap, HumanSubclass, StructureAnnotations } from '@multiab/core';

const refs = (ids: readonly number[], subclass: HumanSubclass): DomainMetadataMap =>
  Object.fromEntries(ids.map(id => [id, { subclass }]));
const humanCh3 = HEAVY_REFERENCES.IgG1.CH3.sequence;
const rf = humanCh3.replace('HNHY', 'HNRF');
const hash = (sequence: string): string => createHash('sha256').update(sequence, 'ascii').digest('hex');

// Simulate the explicitly selected rows of a service response; production never derives these coordinates.
function euFixture(source: string, metadata?: DomainMetadataMap): DomainAnnotation[] {
  const molecule = projectFixture(source, metadata);
  return molecule.chains.flatMap(({ domains }) => domains.flatMap(domain => {
    const id = domain.id;
    const sequence = molecule.sequences.find(record => record.kind === 'ASEQ' && record.id === id)?.value;
    if (id === undefined || !sequence || (domain.type !== 'CH1' && domain.type !== 'CH2' && domain.type !== 'CH3' && domain.type !== 'H' && domain.type !== 'CL')) return [];
    const subclass = domain.metadata?.subclass === 'IgG4' ? 'IgG4' : 'IgG1';
    const lambda = domain.type === 'CL';
    const ref = lambda ? LIGHT_REFERENCES.lambda : HEAVY_REFERENCES[subclass][domain.type];
    const rows = domain.type === 'CH3' ? [345, 349, 350, 351, 354, 356, 366, 367, 368, 384, 385, 392, 394, 396, 399, 405, 407, 409, 425, 428, 430, 434, 435, 436, 439, 446, 447]
      .map(eu => [eu - (subclass === 'IgG4' ? 340 : 341), eu] as const)
      : domain.type === 'CH2' ? [233, 234, 235, 236, 237, 239, 243, 250, 252, 253, 254, 256, 261, 265, 267, 292, 297, 298, 299, 300, 305, 310, 315, 316, 321, 322, 328, 329, 330, 331, 332].map(eu => [eu - 231, eu] as const)
        : domain.type === 'CH1' ? [[14, 131]] as const
          : lambda ? [[28, 134], [29, 135], [87, 194], [ref.sequence.length - 1, 214]] as const
            : [220, 226, 228, 229].map(eu => [eu - (subclass === 'IgG4' ? 218 : 215), eu] as const);
    const residues = rows.flatMap(([domain_position, eu]) => sequence[domain_position - 1] && ref.sequence[domain_position - 1] ? [{ domain_position, eu,
      observed: sequence[domain_position - 1]!, reference: ref.sequence[domain_position - 1]! }] : []);
    const substitutions = residues.filter(site => site.observed !== site.reference).map(site => ({ ...site, name: `${site.reference}${site.eu}${site.observed}` }));
    const presets = [domain.type === 'CH2' && sequence.includes('YITRE') ? 'YTE' : '', domain.type === 'CH3' && sequence.includes('LHEALHSH') ? 'LS' : ''].filter(Boolean);
    const deletions = domain.type === 'CH3' && sequence === ref.sequence.slice(0, -1) ? [{ eu: 447, reference: 'K', name: 'K447del' }] : [];
    const eu: BackendEuNumbering = { scheme: 'EU', aseq_sha256: hash(sequence), reference: ref.accession, reference_sha256: hash(ref.sequence),
      unnumbered: sequence.length - residues.length, residues, substitutions, deletions, presets, ...(lambda ? { coordinate_system: 'Kabat' } as const : {}) };
    return [{ domain_id: id, domain_type: domain.type, eu }];
  }));
}

async function reviews(source: string, code: string, annotations?: readonly DomainAnnotation[], metadata?: DomainMetadataMap): Promise<ReturnType<typeof reviewAntibodyEngineering>> {
  const molecule = projectFixture(source, metadata);
  return reviewAntibodyEngineering(molecule, undefined, assembleChains(molecule, await bindDomainAnnotations(molecule, annotations ?? euFixture(source, metadata)))).filter(item => item.code === code);
}

test('distinguishes the native IgG4 Ser331 from IgG1 CDC engineering', async () => {
  for (const subclass of ['IgG4', 'IgG1'] as const) {
    const template = 'CH2(1)';
    expect(await reviews(template, 'CDC-DESIGN', undefined, refs([1], subclass))).toEqual([]);
    expect(await reviews(`${template}\nASEQ(1)=${HEAVY_REFERENCES[subclass].CH2.sequence};`, 'CDC-DESIGN', undefined, refs([1], subclass))).toEqual([]);
  }
  const ch2 = editEu(HEAVY_REFERENCES.IgG1.CH2.sequence, 232, { 322: 'A', 329: 'G', 331: 'S' });
  const engineered = `CH2(1)\nASEQ(1)=${ch2};`;
  expect((await reviews(engineered, 'CDC-DESIGN'))[0]?.message).toContain('K322A/P329G/P331S');
  const [record] = euFixture(engineered);
  expect(await reviews(engineered, 'CDC-DESIGN', [{ ...record!, eu: { ...record!.eu!, alternate_reference: 'P01861' } }])).toEqual([]);
});

test.each(['IgA', 'IgM', 'IgE'] as const)('keeps %s supplied sequence separate from IgG EU evidence', async isotype => {
  const ch2 = editEu(HEAVY_REFERENCES.IgG1.CH2.sequence, 232, { 331: 'S', 252: 'Y', 254: 'T', 256: 'E' });
  const source = `CH2(1)\nASEQ(1)=${ch2};`;
  for (const code of ['CDC-DESIGN', 'FC-N297-GLYCAN', 'FCRN-DESIGN']) expect(await reviews(source, code, undefined, { 1: { subclass: isotype } })).toEqual([]);
  expect((await reviews(source, 'N-SEQUON', undefined, { 1: { subclass: isotype } })).length).toBe(1);
});

test('distinguishes single-site H435R from native IgG3 during Protein A review', async () => {
  const single = `CH3(1)\nASEQ(1)=${humanCh3.replace('HNHY', 'HNRY')};`;
  expect((await reviews(single, 'PROTEIN-A'))[0]?.message).toContain('Fc EU H435R');
  expect(await reviews(single, 'RF-PROTEIN-A')).toEqual([]);

  const native = `CH3(1)\nASEQ(1)=${rf};`;
  const [record] = euFixture(native);
  const eu = record!.eu!;
  const nativeMapping: DomainAnnotation = { ...record!, eu: { ...eu, reference: 'P01860',
    residues: eu.residues.map(site => ({ ...site, reference: site.observed })), substitutions: [] } };
  expect(await reviews(native, 'PROTEIN-A', [nativeMapping])).toEqual([]);
  expect(await reviews(native, 'OUT-OF-SCOPE', [nativeMapping])).toHaveLength(1);
  expect(await reviews(native, 'RF-PROTEIN-A', [nativeMapping])).toEqual([]);
});

test('checks both Fc chains while leaving VH family contribution unresolved', async () => {
  const source = `VH-CH3(1:2)|CH3(2:1)\nASEQ(1)=${rf};ASEQ(2)=${humanCh3};`;
  const [single] = await reviews(source, 'RF-PROTEIN-A');
  expect(single?.message).toContain('H435/Y436 on chain 2 (AbML ASEQ(2) against P01857-1) may retain Fc binding');
  expect(single?.message).toContain('Whole-molecule Protein A binding depends on the construct and ligand');
  expect(single?.message).toContain('Variable-domain contribution from VH regions is unresolved.');
  const [both] = await reviews(source.replace(`ASEQ(2)=${humanCh3}`, `ASEQ(2)=${rf}`), 'RF-PROTEIN-A');
  expect(both?.chains).toEqual([1, 2]);
  expect(both?.message).not.toContain('may retain Fc binding');
  expect(both?.message).toContain('Neither Fc chain retains the native Protein A binding sites');
  const independent = `CH3(1)|CH3(2)\nASEQ(1)=${rf};ASEQ(2)=${rf};`;
  expect((await reviews(independent, 'RF-PROTEIN-A'))[0]?.message)
    .not.toContain('Neither Fc chain retains the native Protein A binding sites');
});

test('reviews isolated H435 substitutions and a disrupted glycosylation sequon', async () => {
  const single = `CH3(1)\nASEQ(1)=${humanCh3.replace('HNHY', 'HNQY')};`;
  expect((await reviews(single, 'PROTEIN-A'))[0]?.message).toContain('H435Q');
  expect((await reviews(single, 'FCRN-DESIGN'))[0]?.message).toContain('H435Q');
  const ch2 = HEAVY_REFERENCES.IgG1.CH2.sequence.replace('NST', 'NPT');
  const glycan = `CH2(1)[MOD:ENHANCEADCC]\nASEQ(1)=${ch2};`;
  expect((await reviews(glycan, 'EFFECTOR-CONFLICT'))[0]?.message).toContain('S298P');
});

test('keeps RF labels and tandem CH3 domains distinct from evidence on another physical chain', async () => {
  const annotation = 'CH3*[MOD:NOPROTEINA,NOTE:RF]';
  expect((await reviews(annotation, 'RF-PROTEIN-A'))).toEqual([]);
  const [tandem] = await reviews(`CH3(1)-CH3(2)\nASEQ(1)=${rf};ASEQ(2)=${humanCh3};`, 'RF-PROTEIN-A');
  expect(tandem?.message).toContain('other Fc chains is unresolved');
  expect(tandem?.message).not.toContain('may retain Fc binding');
});

test.each([
  ['VL(1)-CL(2)', { 2: { lightType: 'kappa' } }, 'unresolved'],
  ['VL(1)[NOTE:IGKV1]', {}, 'unresolved'],
  ['VL(1)', { 1: { lightType: 'lambda' } }, 'outside the reported'],
] as const)('requires variable-region evidence for Protein L on %s', async (source, metadata, expected) => {
  expect((await reviews(source, 'PROTEIN-L', undefined, metadata))).toEqual([expect.objectContaining({ message: expect.stringContaining(expected) })]);
});

test('reviews extra KiH cysteines only for a selected design and requires distinct chains', async () => {
  const knob = humanCh3.replace('QVSLTCLV', 'QVSLWCLV');
  const hole = humanCh3.replace('QVSLTCLV', 'QVSLSCAV').replace('DGSFFLY', 'DGSFFLV');
  expect((await reviews(`CH3(1)|CH3(2)\nASEQ(1)=${knob};ASEQ(2)=${hole};`, 'KIH-DISULFIDE'))).toEqual([]);
  const marked = 'CH3*(1:2)[MOD:DISULFIDE,NOTE:KIH-S354C]';
  const knobCys = knob.replace('TLPPSR', 'TLPPCR');
  expect((await reviews(`CH3(1)\nASEQ(1)=${knobCys};`, 'EXTRA-CYS'))[0]?.message).toContain('CH3 EU 354');
  const holeCys = hole.replace('PQVYT', 'PQVCT');
  const seqs = `\nASEQ(1)=${knobCys};ASEQ(2)=${holeCys};`;
  const [paired] = await reviews(`${marked}|CH3(2:1)${seqs}`, 'KIH-DISULFIDE');
  expect(paired?.chains).toEqual([1, 2]);
  expect(paired?.message).toContain('Connectivity is unconfirmed');
  for (const source of [`${marked}-CH3(2:1)${seqs}`, `${marked}|CH3(2:1)${seqs.replace(holeCys, hole)}`]) {
    expect((await reviews(source, 'KIH-DISULFIDE'))[0]?.message).toContain('lacks a uniquely resolved');
  }
});

test('reports IgG4 S/P228 and FcRn signatures with an explicit ADCC goal', async () => {
  const { H, CH2, CH3 } = HEAVY_REFERENCES.IgG4;
  const p228 = H.sequence.replace('GPPCPS', 'GPPCPP');
  const yte = CH2.sequence.replace('MISRT', 'YITRE');
  const ls = CH3.sequence.replace('MHEALHNH', 'LHEALHSH');
  const source = `H(1)-CH2(2)[MOD:ENHANCEADCC]-CH3(3)\nASEQ(1)=${H.sequence};ASEQ(2)=${yte};ASEQ(3)=${ls};`;
  const fixtureMetadata = refs([1, 2, 3], 'IgG4');
  expect((await reviews(source, 'IGG4-HINGE', undefined, fixtureMetadata))[0]?.message).toContain('EU S228');
  expect((await reviews(source.replace(H.sequence, p228), 'IGG4-HINGE', undefined, fixtureMetadata))[0]?.message).toContain('EU P228');
  const fcRn = (await reviews(source, 'FCRN-DESIGN', undefined, fixtureMetadata)).map(({ message }) => message);
  expect(fcRn).toEqual([expect.stringContaining('YTE, EU M252Y/S254T/T256E'), expect.stringContaining('LS, EU M428L/N434S')]);
  expect(fcRn.every(message => message.includes('enhanced ADCC goal is declared'))).toBe(true);
  expect((await reviews(source.replace('[MOD:ENHANCEADCC]', '[MOD:NOADCC]'), 'FCRN-DESIGN', undefined, fixtureMetadata)).every(({ message }) => !message.includes('goal is declared'))).toBe(true);
});

test('reads terminal, missing and internal K447 using the supplied sequence', async () => {
  const terminal = `CH3(1)\nASEQ(1)=${humanCh3};`;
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
    'Chain 1. Potential N-linked glycosylation sequons in supplied sequence or at its junctions. NGT 3-5 (junction).',
    'Chain 2. Potential N-linked glycosylation sequons in supplied sequence or at its junctions. NGT 2-4 (VL).',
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

test('reports unresolved interchain and unnumbered cysteines from supplied residues', async () => {
  const source = `H(1)[LENGTH:5]-X(2)\nASEQ(1)=EPKSC;ASEQ(2)=AC;`;
  const [finding] = await reviews(source, 'EXTRA-CYS');
  expect(finding?.message).toContain('H EU 220) [Constant] (unresolved interchain Cys)');
  expect(finding?.message).toContain('7 (X)');
});

test('checks IgG4 hinge, CH1 and Kabat CL interchain cysteines and honors reference bond endpoints', async () => {
  const { H, CH1 } = HEAVY_REFERENCES.IgG4;
  const cl = LIGHT_REFERENCES.lambda.sequence;
  const source = `CH1(1:3){1}-H(2)|CL(3:1){1}\nASEQ(1)=${CH1.sequence};ASEQ(2)=${H.sequence};ASEQ(3)=${cl};`;
  const fixtureMetadata = refs([1, 2], 'IgG4');
  const model = projectFixture(source, fixtureMetadata);
  const chains = assembleChains(model, await bindDomainAnnotations(model, euFixture(source, fixtureMetadata)));
  const cys = (annotations?: StructureAnnotations) => reviewAntibodyEngineering(model, annotations, chains)
    .filter(note => note.code === 'EXTRA-CYS').map(note => note.message).join('\n');
  const left = { domainId: 1, chain: 'chain1', position: 14, chainPosition: 14, sequence: CH1.sequence };
  const right = { domainId: 3, chain: 'chain2', position: cl.length - 1, chainPosition: cl.length - 1, sequence: cl };
  expect(cys()).toMatch(/CH1 EU 131.*unresolved interchain Cys/);
  expect(cys()).toMatch(/CL Kabat 214.*unresolved interchain Cys/);
  const bonded = cys({ version: 1, arms: [], disulfides: [{ left, right, evidence: 'canonical', source: 'fixture' }] });
  expect(bonded).toMatch(/H EU 226.*H EU 229/);
  expect(bonded).not.toMatch(/CH1 EU 131|CL Kabat 214/);
});

test('reports cysteines outside a supplied domain’s numbering map', async () => {
  const sequence = 'ACA';
  const numbering: DomainAnnotation[] = [{ domain_id: 1, domain_type: 'VH', variable_numbering: [{ scheme: 'IMGT',
    source: 'ANARCI', source_version: 'fixture', aseq_sha256: hash(sequence), unnumbered: 1,
    residues: [1, 3].map(i => ({ position: i, domain_position: i, insertion: '', observed: 'A' })),
  }] }];
  expect((await reviews(`VH(1)\nASEQ(1)=${sequence};`, 'EXTRA-CYS', numbering))[0]?.message).toContain('2 (VH)');
  const afterUnknown = `X-VH(1)-X(2)\nASEQ(1)=${sequence};ASEQ(2)=AC;`;
  expect((await reviews(afterUnknown, 'EXTRA-CYS', numbering))[0]?.message)
    .toContain('segment 2 residue 2 (VH), segment 3 residue 2 (X)');
});

test('reports moderate CDR motifs and new constant-region hotspots while suppressing reference matches', async () => {
  const variable = 'NHDD';
  const reference = HEAVY_REFERENCES.IgG1.CH2.sequence;
  const mutant = editEu(reference, 232, { 315: 'D' });
  const source = `VH(1)|CH2(2)|CH2(3)\nASEQ(1)=${variable};ASEQ(2)=${reference};ASEQ(3)=${mutant};`;
  const numbering: DomainAnnotation[] = [...euFixture(source), { domain_id: 1, domain_type: 'VH', variable_numbering: [{
    scheme: 'IMGT', source: 'ANARCI', source_version: 'fixture', aseq_sha256: hash(variable), unnumbered: 0,
    residues: [...variable].map((observed, i) => ({ position: 27 + i, domain_position: i + 1, insertion: '', observed })),
  }] }];
  const asn = await reviews(source, 'ASN-MOTIF', numbering);
  expect(asn.map(note => note.chains)).toEqual([[1], [2]]);
  expect(asn[0]?.message).toContain('NH 1-2 (VH) [CDR] (moderate motif)');
  expect(asn[1]?.message).toContain('conserved Fc hotspot');
  const asp = await reviews(source, 'ASP-MOTIF', numbering);
  expect(asp[0]?.message).toContain('DD 3-4 (VH) [CDR] (moderate motif)');
  expect(asp.find(note => note.chains[0] === 3)?.message).toContain('DG 84-85 (CH2) [Constant]');
});

test('reports moderate motifs in linkers and conditional mature N-terminal chemistry', () => {
  const leader = 'M' + 'A'.repeat(18);
  const source = `X(1)-VH(2)-L(3)\nASEQ(1)=${leader};ASEQ(2)=QA;ASEQ(3)=NHDD;`;
  const findings = reviewAntibodyEngineering(parseAbml(source).molecule);
  expect(findings.find(note => note.code === 'N-TERMINUS')?.message).toContain('If the leading segment is a signal peptide');
  expect(findings.find(note => note.code === 'N-TERMINUS')?.message).toContain('supplied residue 20');
  expect(findings.find(note => note.code === 'ASN-MOTIF')?.message).toContain('NH 22-23 (L) (moderate motif)');
  expect(findings.find(note => note.code === 'ASP-MOTIF')?.message).toContain('DD 24-25 (L) (moderate motif)');
});

test('reviews numbered VHH noncanonical cysteines as putative pairs only with balanced local evidence', async () => {
  for (const positions of [[23, 42, 104, 110], [23, 42, 50, 104, 110]]) {
    const sequence = 'C'.repeat(positions.length);
    const source = `VHH(1)\nASEQ(1)=${sequence};`;
    const numbering: DomainAnnotation[] = [{ domain_id: 1, domain_type: 'VHH', variable_numbering: [{
      scheme: 'IMGT', source: 'ANARCI', source_version: 'fixture', aseq_sha256: hash(sequence), unnumbered: 0,
      residues: positions.map((position, index) => ({ position, domain_position: index + 1, insertion: '', observed: 'C' })),
    }] }];
    for (const subclass of ['IgG2', 'IgG3'] as const) {
      expect(await reviews(source.replace('VHH(1)', 'VHH(1)-CH2(2)'), 'VHH-CYS-CANDIDATE', numbering,
        refs([2], subclass))).toHaveLength(positions.length === 4 ? 1 : 0);
    }
    expect(await reviews(source, 'VHH-CYS-CANDIDATE', numbering)).toHaveLength(positions.length === 4 ? 1 : 0);
    expect(await reviews(source, 'EXTRA-CYS', numbering)).toHaveLength(positions.length === 5 ? 1 : 0);
  }
});

test('labels Fc N297 where EU coordinates are resolved and skips inferred sequence chemistry', async () => {
  const source = `CH2(1)\nASEQ(1)=${HEAVY_REFERENCES.IgG1.CH2.sequence};`;
  expect(await reviews(source, 'N-SEQUON')).toEqual([]);
  expect((await reviews(source, 'FC-N297-GLYCAN'))[0]?.message).toContain('Fc EU N297');
  const nat = source.replace('NST', 'NAT');
  expect((await reviews(nat, 'FC-N297-GLYCAN'))[0]?.message).toContain('NAT');
  expect(await reviews(nat, 'N-SEQUON')).toEqual([]);
  expect(await reviews(source.replace('NST', 'NPT'), 'FC-N297-GLYCAN')).toEqual([]);
  const plusThreeProline = source.replace('NSTY', 'NATP');
  expect((await reviews(plusThreeProline, 'FC-N297-GLYCAN'))[0]?.message).toContain('following Pro');
  expect(await reviews(plusThreeProline, 'N-SEQUON')).toEqual([]);
  expect((await reviews(source, 'ASN-MOTIF')).map(note => note.message).join()).not.toContain('NS 66-67');
  expect((await reviews('CH2(1)', 'N-SEQUON', undefined, refs([1], 'IgG1')))).toEqual([]);
  expect((await reviews('X-X(2)\nASEQ(2)=NGT;', 'N-SEQUON'))[0]?.message).toContain('X(2) residues 1-3');
  expect((await reviews('X[LENGTH:9007199254740991]-X(2)\nASEQ(2)=NGT;', 'N-SEQUON'))[0]?.message).toContain('X(2) residues 1-3');
});

const dsFvNote = '[MOD:DISULFIDE,NOTE:DSFV-H44C]';
function dsFvDocument({ insertion = '', lightScheme = 'Kabat', lightSequence = 'AC', selected = true }:
  { insertion?: string; lightScheme?: 'Kabat' | 'IMGT'; lightSequence?: string; selected?: boolean } = {}):
  { source: string; annotations: readonly DomainAnnotation[] } {
  const source = `${selected ? `VH*(1:2)${dsFvNote}` : 'VH(1:2)'}|VL(2:1)\nASEQ(1)=CG;\nASEQ(2)=${lightSequence};`;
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
  expect(review?.message).toContain('Chain 1 VH Kabat 44: C (domain residue 1, chain residue 1; observed cysteine)');
  expect(review?.message).toContain('Chain 2 VL Kabat 100: C (domain residue 2, chain residue 2; original residue not declared; source: ANARCI fixture)');
  expect(review?.message).toContain('Both specified cysteines are present.');
  expect(review?.message).toContain('Connectivity is unconfirmed.');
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

test('keeps informational engineering reviews in CSV and omits them from the PDF report HTML', () => {
  const source = 'X(1)\nASEQ(1)=QNGT;';
  const result = renderBatchRow({ id: 'review', index: 0, source, original: source });
  expect(result.status).toBe('pass');
  expect(result.messages).toContainEqual(expect.stringContaining('[N-SEQUON]'));
  const report = readBatchTable(batchResultsCsv([result]), ',');
  expect(report.rows[0]?.[report.headers.indexOf('Diagnostics')]).toContain('NGT 2-4');
  expect(report.rows[0]?.[report.headers.indexOf('Diagnostics')]).not.toContain('[N-SEQUON]');
  expect(report.rows[0]?.[report.headers.indexOf('Diagnostic Codes')]?.split('\n')).toContain('N-SEQUON');
  expect(batchReportHtml([result])).not.toContain('NGT 2-4');
});


const editEu = (seq: string, first: number, edits: Readonly<Record<number, string>>): string =>
  [...seq].map((residue, index) => edits[first + index] ?? residue).join('');

test('qualifies proline at +3 and scans motifs across supplied/reference junctions', () => {
  const model = projectFixture('X(1)|X(2)-X(3)|X(4)-CH2(5)|X(6)\nASEQ(1)=NGTP;ASEQ(2)=NGT;ASEQ(3)=P;ASEQ(4)=NG;ASEQ(6)=NGT;', refs([5], 'IgG1'));
  expect(reviewAntibodyEngineering(model).filter(note => note.code === 'N-SEQUON').map(note => note.chains)).toEqual([[1], [2], [4]]);
  const template = projectFixture('X(1)-VL(2)\nASEQ(1)=NA;', { 2: { lightType: 'lambda' } });
  expect(reviewAntibodyEngineering(template).find(note => note.code === 'N-SEQUON')?.message).toContain('NAS 1-3 (junction)');
});

test('reports numbered CDR chemistry, noncanonical Cys and an isolated canonical Cys', async () => {
  const sequence = 'ACMWNGT';
  const source = `VH(1)-L(2)\nASEQ(1)=${sequence};ASEQ(2)=GC;`;
  const numbering: DomainAnnotation[] = [{ domain_id: 1, domain_type: 'VH', variable_numbering: [{ scheme: 'IMGT',
    source: 'ANARCI', source_version: 'fixture', aseq_sha256: hash(sequence), unnumbered: 0,
    residues: [23, 27, 28, 29, 30, 31, 104].map((position, i) => ({ position, domain_position: i + 1, insertion: '', observed: sequence[i]! })),
  }] }];
  const cys = (await reviews(source, 'EXTRA-CYS', numbering))[0]?.message;
  expect(cys).toContain('2 (VH IMGT 27) [CDR]');
  expect(cys).toContain('9 (L)');
  const model = parseAbml(source).molecule;
  const bound = assembleChains(model, await bindDomainAnnotations(model, numbering));
  expect(reviewAntibodyEngineering(model, undefined, bound).find(note => note.code === 'OXIDATION')?.message)
    .toContain('M3 (VH IMGT 28) [CDR], W4 (VH IMGT 29) [CDR]');
  expect((await reviews(source, 'N-SEQUON', numbering))[0]?.message).toContain('[CDR]');
  const isolated = `CH2(1)\nASEQ(1)=${editEu(HEAVY_REFERENCES.IgG1.CH2.sequence, 232, { 261: 'A' })};`;
  expect((await reviews(isolated, 'EXTRA-CYS'))[0]?.message).toContain('CH2 EU 321) [Constant] (isolated canonical Cys)');
  const lambda = `CL(1)\nASEQ(1)=${editEu(LIGHT_REFERENCES.lambda.sequence, 107, { 135: 'C' })};`;
  expect((await reviews(lambda, 'EXTRA-CYS'))[0]?.message).toContain('CL Kabat 135');
});

test.each([
  ['reverse KiH', { 366: 'W', 349: 'C' }, { 366: 'S', 368: 'A', 407: 'V', 354: 'C' }, 349, 354],
  ['DD–KK', { 356: 'K', 399: 'K', 354: 'C' }, { 392: 'D', 409: 'D', 349: 'C' }, 354, 349],
  ['ART-S3', { 356: 'K', 349: 'C' }, { 439: 'E', 354: 'C' }, 349, 354],
] as const)('reviews %s disulfides and whitelists validated bond endpoints', async (design, left, right, leftEu, rightEu) => {
  const [a, b] = [editEu(humanCh3, 342, left), editEu(humanCh3, 342, right)];
  const source = `CH3(1:2){1}|CH3(2:1){1}\nASEQ(1)=${a};ASEQ(2)=${b};`;
  const model = parseAbml(source).molecule;
  const chains = assembleChains(model, await bindDomainAnnotations(model, euFixture(source)));
  const endpoint = (id: number, eu: number, sequence: string) => ({ domainId: id, chain: `chain${id}`, position: eu - 341, chainPosition: eu - 341, sequence });
  const annotations: StructureAnnotations = { version: 1, arms: [], disulfides: [{ left: endpoint(1, leftEu, a), right: endpoint(2, rightEu, b), evidence: 'annotated', source: 'fixture' }] };
  const findings = reviewAntibodyEngineering(model, annotations, chains);
  expect(findings.find(note => note.code === 'KIH-DISULFIDE')?.message).toContain(`${design} design`);
  expect(findings.find(note => note.code === 'KIH-DISULFIDE')?.message).toContain('connectivity is annotated');
  expect(findings.some(note => note.code === 'EXTRA-CYS')).toBe(false);
  expect(reviewAntibodyEngineering(model, undefined, chains).filter(note => note.code === 'EXTRA-CYS')).toHaveLength(2);
});

test('reviews IHH-AAA, VHH, template IgG4, and ADCC conflicts', async () => {
  const h2 = editEu(HEAVY_REFERENCES.IgG1.CH2.sequence, 232, { 234: 'A', 235: 'A', 253: 'A', 310: 'A' });
  const h3 = editEu(humanCh3, 342, { 435: 'A' });
  const source = `VHH-CH2(1)[MOD:ENHANCEADCC]-CH3(2)\nASEQ(1)=${h2};ASEQ(2)=${h3};`;
  expect((await reviews(source, 'PROTEIN-A'))[0]?.message).toMatch(/IHH-AAA.*VHH/);
  expect((await reviews(source, 'FCRN-DESIGN'))[0]?.message).toContain('shorten half-life');
  expect((await reviews(source, 'EFFECTOR-CONFLICT'))[0]?.message).toContain('LALA');
  const template = 'H(1)-CH2(2)[MOD:ENHANCEADCC]-CH3(3)';
  expect((await reviews(template, 'IGG4-HINGE', undefined, refs([1, 2, 3], 'IgG4')))[0]?.message).toContain('EU S228');
  expect((await reviews(template, 'IGG4-CH3', undefined, refs([1, 2, 3], 'IgG4')))[0]?.message).toContain('R409');
  expect((await reviews(template, 'EFFECTOR-CONFLICT', undefined, refs([1, 2, 3], 'IgG4')))[0]?.message).toContain('IgG4 Fc');
  const unnamed = `H(1)\nASEQ(1)=${HEAVY_REFERENCES.IgG4.H.sequence};`;
  expect((await reviews(unnamed, 'IGG4-HINGE', []))[0]?.message).toContain('EU S228');
});

test('checks the enhanced ADCC goal against bound, unambiguous IgG2 evidence', async () => {
  const sequence = HEAVY_REFERENCES.IgG1.CH2.sequence;
  const source = `CH2(1)[MOD:ENHANCEADCC]\nASEQ(1)=${sequence};`;
  const [record] = euFixture(source);
  const mapped: DomainAnnotation = { ...record!, eu: { ...record!.eu!, reference: 'P01859' } };
  expect(await reviews(source, 'EFFECTOR-CONFLICT', [mapped])).toEqual([]);
  expect(await reviews(source, 'OUT-OF-SCOPE', [mapped])).toHaveLength(1);
  const ambiguous: DomainAnnotation = { ...mapped, eu: { ...mapped.eu!, alternate_reference: 'P01861_CH2' } };
  expect(await reviews(source, 'EFFECTOR-CONFLICT', [ambiguous])).toEqual([]);
  expect(await reviews(source, 'EFFECTOR-CONFLICT', [])).toEqual([]);
  expect(await reviews(source.replace('[MOD:ENHANCEADCC]', ''), 'EFFECTOR-CONFLICT', [mapped])).toEqual([]);
});

test.each([
  ['TM (L234F/L235E/P331S)', { 234: 'F', 235: 'E', 331: 'S' }],
  ['LALAGA', { 234: 'A', 235: 'A', 237: 'A' }],
  ['AEASS', { 234: 'A', 235: 'E', 237: 'A', 330: 'S', 331: 'S' }],
  ['DAPA', { 265: 'A', 329: 'A' }],
  ['FEA', { 234: 'F', 235: 'E', 265: 'A' }],
  ['LALAPA', { 234: 'A', 235: 'A', 329: 'A' }],
  ['D265A', { 265: 'A' }],
  ['G236R/L328R', { 236: 'R', 328: 'R' }],
  ['N297D', { 297: 'D' }],
  ['N297S', { 297: 'S' }],
  ['N297H', { 297: 'H' }],
  ['T299A', { 299: 'A' }],
] satisfies [string, Readonly<Record<number, string>>][])('reports %s in conflict with enhanced ADCC', async (signature, edits) => {
  const sequence = editEu(HEAVY_REFERENCES.IgG1.CH2.sequence, 232, edits);
  const source = `X(1)|CH2(2)[MOD:ENHANCEADCC]\nASEQ(1)=AS;ASEQ(2)=${sequence};`;
  expect(await reviews(source, 'EFFECTOR-CONFLICT')).toEqual([
    expect.objectContaining({ chains: [2], message: expect.stringContaining(`chain 2 ${signature}.`) }),
  ]);
  expect(await reviews(source.replace('[MOD:ENHANCEADCC]', ''), 'EFFECTOR-CONFLICT')).toEqual([]);
});

test('reports isolated L235E without inferring TM or G236R/L328R from partial signatures', async () => {
  const reference = HEAVY_REFERENCES.IgG1.CH2.sequence;
  const tmPartial = editEu(reference, 232, { 234: 'F', 235: 'E' });
  const g236r = editEu(reference, 232, { 236: 'R' });
  const l328r = editEu(reference, 232, { 328: 'R' });
  const source = `CH2(1)[MOD:ENHANCEADCC]|CH2(2)|CH2(3)\nASEQ(1)=${tmPartial};ASEQ(2)=${g236r};ASEQ(3)=${l328r};`;
  const [review] = await reviews(source, 'EFFECTOR-CONFLICT');
  expect(review?.message).toContain('L235E');
  expect(review?.message).not.toMatch(/TM|G236R\/L328R/);
});

test('requires explicit EU G236 deletion evidence for PVA-ΔG236', async () => {
  const sequence = editEu(HEAVY_REFERENCES.IgG1.CH2.sequence, 232, { 233: 'P', 234: 'V', 235: 'A' });
  const source = `CH2(1)[MOD:ENHANCEADCC]\nASEQ(1)=${sequence};`;
  const [record] = euFixture(source);
  const eu = record!.eu!;
  const deleted = sequence.slice(0, 4) + sequence.slice(5);
  const deletionSource = source.replace(sequence, deleted);
  const residues = eu.residues.filter(site => site.eu !== 236).map(site => ({ ...site,
    domain_position: site.domain_position - Number(site.eu > 236),
  }));
  const mapped: DomainAnnotation = { ...record!, eu: { ...eu, residues, aseq_sha256: hash(deleted),
    deletions: [{ eu: 236, reference: 'G', name: 'G236del', canonical_gap: true }] } };
  expect(await reviews(deletionSource, 'EFFECTOR-CONFLICT', [mapped])).toEqual([
    expect.objectContaining({ chains: [1], message: expect.stringContaining('PVA-ΔG236') }),
  ]);
  expect(await reviews(deletionSource, 'EFFECTOR-CONFLICT', [{ ...mapped, eu: { ...mapped.eu!, deletions: [] } }])).toEqual([]);
  expect(await reviews(source, 'EFFECTOR-CONFLICT')).toEqual([]);
});

test('names PE only with P228 and E235 on the same IgG4 chain', async () => {
  const ch2 = editEu(HEAVY_REFERENCES.IgG4.CH2.sequence, 232, { 235: 'E' });
  const source = `H(1)-CH2(2)[MOD:ENHANCEADCC]\nASEQ(1)=ESKYGPPCPPCPA;ASEQ(2)=${ch2};`;
  const fixtureMetadata = refs([1, 2], 'IgG4');
  expect((await reviews(source, 'EFFECTOR-CONFLICT', undefined, fixtureMetadata))[0]?.message).toContain('IgG4-PE');
  for (const other of [source.replace('PPCPA;', 'PSCPA;'), source.replace('-CH2', '|CH2')]) {
    expect((await reviews(other, 'EFFECTOR-CONFLICT'))[0]?.message).not.toContain('IgG4-PE');
  }
});

test.each([
  ['IgG4', { 234: 'A', 235: 'A', 329: 'G' }, 'FALA/P329G'],
  ['IgG4', { 235: 'E' }, 'L235E'],
  ['IgG1', { 234: 'A', 235: 'A', 329: 'G' }, 'LALAPG'],
] as const)('names the %s effector signature without hiding independent edits', async (subclass, mutations, signature) => {
  const sequence = editEu(HEAVY_REFERENCES[subclass].CH2.sequence, 232, mutations);
  const source = `CH2(1)[MOD:ENHANCEADCC]\nASEQ(1)=${sequence};`;
  const findings = await reviews(source, 'EFFECTOR-CONFLICT', undefined, refs([1], subclass));
  expect(findings).toHaveLength(1);
  expect(findings[0]).toMatchObject({ chains: [1] });
  expect(findings[0]?.message).toContain(`chain 1 ${signature}${subclass === 'IgG4' ? ',' : '.'}`);
  expect(await reviews(source.replace('[MOD:ENHANCEADCC]', ''), 'EFFECTOR-CONFLICT')).toEqual([]);
});

test.each([
  ['IgG1', 342, 'R', 'cFAE-K409R', 0],
  ['IgG4', 341, 'K', 'cFAE-R409K', 1],
] as const)('reviews historical cFAE roles for %s CrossMab', async (subclass, start, residue409, label, warnings) => {
  const arms = `VH-CL(2:8)-H(3:10)-CH2-CH3*(5:12)[MOD:OTHER,NOTE:cFAE-F405L]|VL-CH1(8:2)|VH-CL(9:15)-H(10:3)-CH2-CH3*(12:5)[MOD:OTHER,NOTE:${label}]|VL-CH1(15:9)`;
  const ch3 = HEAVY_REFERENCES[subclass].CH3.sequence;
  const first = editEu(ch3, start, { 405: 'L' });
  const second = editEu(ch3, start, { 409: residue409 });
  const source = `${arms}\nASEQ(5)=${first};ASEQ(12)=${second};`;
  expect(await reviews(source, 'CROSSMAB-FC-PAIRING', undefined, refs([5, 12], subclass))).toHaveLength(warnings);
  expect(serializeAbml(parseAbml(source).molecule)).toContain(`NOTE:${label}]`);
});

test('accepts IgG4 WT sites opposite the IgG4 double signature, not WT on both sides or an IgG1 cFAE role', async () => {
  const note = '[NOTE:cFAE-F405L-R409K]';
  const arms = `VH-CL(2:8)-H(3:10)-CH2-CH3*(5:12)${note}|VL-CH1(8:2)|VH-CL(9:15)-H(10:3)-CH2-CH3(12:5)|VL-CH1(15:9)`;
  const wt = HEAVY_REFERENCES.IgG4.CH3.sequence;
  const double = editEu(wt, 341, { 405: 'L', 409: 'K' });
  const igg1Role = editEu(HEAVY_REFERENCES.IgG1.CH3.sequence, 342, { 409: 'R' });
  for (const [partner, left, right, warnings] of [
    ['IgG4', double, wt, 0], ['IgG4', wt, double, 0], ['IgG4', wt, wt, 1],
    ['IgG4', double, editEu(wt, 341, { 405: 'V' }), 1], ['IgG1', double, igg1Role, 1],
  ] as const) {
    expect(await reviews(`${arms}\nASEQ(5)=${left};ASEQ(12)=${right};`, 'CROSSMAB-FC-PAIRING', undefined, { 5: { subclass: 'IgG4' }, 12: { subclass: partner } })).toHaveLength(warnings);
  }
});

test('warns about all-crossed Fab arms and missing complementary Fc designs independently', () => {
  const arms = 'VH-CL(2:8)-H(3:10)-CH2-CH3(5:12)|VL-CH1(8:2)|VH-CL(9:15)-H(10:3)-CH2-CH3(12:5)|VL-CH1(15:9)';
  const codes = (source: string) => reviewAntibodyEngineering(parseAbml(source).molecule).map(note => note.code);
  expect(codes(arms)).toEqual(expect.arrayContaining(['CROSSMAB-SYMMETRY', 'CROSSMAB-FC-PAIRING']));
  expect(codes(arms.replace('CH3(5:12)', 'CH3>(5:12)').replace('CH3(12:5)', 'CH3@(12:5)'))).not.toContain('CROSSMAB-FC-PAIRING');
  expect(codes(arms.replace('VH-CL(9:15)', 'VH-CH1(9:15)').replace('VL-CH1(15:9)', 'VL-CL(15:9)'))).not.toContain('CROSSMAB-SYMMETRY');
});


test('grades direct and intermediate scFv linkers and reports known Fc oxidation sites', () => {
  const source = 'VH-VL|VL-L[LENGTH:9]-VH|VH-L[LENGTH:13]-VL|CH2(1)-CH3(2)';
  const notes = reviewAntibodyEngineering(projectFixture(source, refs([1, 2], 'IgG1')));
  expect(notes.filter(note => note.code === 'SCFV-LINKER').map(note => note.message)).toEqual([
    expect.stringMatching(/VH-VL.*0 aa.*diabody/), expect.stringMatching(/VL-VH.*9 aa.*transition/),
    expect.stringMatching(/VH-VL.*13 aa.*intermediate/),
  ]);
  expect(notes.find(note => note.code === 'OXIDATION')?.message).toMatch(/CH2 EU 252.*CH3 EU 428/);
});

test('reports IgG4 hinge asymmetry, R409K, and an IgG1/IgG4 reference boundary', async () => {
  const { H, CH3 } = HEAVY_REFERENCES.IgG4;
  const p228 = editEu(H.sequence, 219, { 228: 'P' });
  const k409 = editEu(CH3.sequence, 341, { 409: 'K' });
  const source = `H(1:2)-CH3(3)|H(2:1)-CH3(4)\nASEQ(1)=${H.sequence};ASEQ(2)=${p228};ASEQ(3)=${k409};`;
  const fixtureMetadata = refs([1, 3, 2, 4], 'IgG4');
  expect((await reviews(source, 'IGG4-HINGE', undefined, fixtureMetadata)).some(note => /asymmetric S228P/.test(note.message))).toBe(true);
  expect((await reviews(source, 'IGG4-CH3', undefined, fixtureMetadata))[0]?.message).toContain('R409K');
  expect((await reviews('CH2(1)-CH3(2)', 'HYBRID-FC-BOUNDARY', undefined, { 1: { subclass: 'IgG1' }, 2: { subclass: 'IgG4' } }))[0]?.message).toContain('EU G341 once');
});


test('warns about an annotated IgG1 CrossMab that retains Cys220 on the long chain', () => {
  const model = parseAbml('VH(1)-CL(2:5)-H(3)-CH2|VL(4)-CH1(5:2)\nASEQ(1)=QV;ASEQ(2)=GAC;ASEQ(3)=EPKSCDKTHTCPPCPA;ASEQ(4)=SY;ASEQ(5)=AST;').molecule;
  const annotations: StructureAnnotations = { version: 1, arms: [{ ch1: 5, cl: 2, hinge: 3, longName: 'long', shortName: 'short',
    upper: '', ch1Sequence: 'AST', clSequence: 'GAC', hingeSequence: 'EPKSCDKTHTCPPCPA', source: 'fixture', bond: 'unknown' }] };
  expect(reviewAntibodyEngineering(model, annotations).find(note => note.code === 'CROSSMAB-UPPER-HINGE')?.message).toContain('retains EPKSC');
});

test('does not grade the spacer between tandem scFv units as an scFv linker', () => {
  const bite = 'VH(1:2)-L[LENGTH:15]-VL(2:1)-L[LENGTH:5]-VH(3:4)-L[LENGTH:15]-VL(4:3)';
  const notes = reviewAntibodyEngineering(projectFixture(bite, {}));
  expect(notes.filter(note => note.code === 'SCFV-LINKER').map(note => note.message)).toEqual([
    expect.stringContaining('VH-VL order with 15 aa linker'), expect.stringContaining('VH-VL order with 15 aa linker'),
  ]);
  const diagnostics = validateAbml(parseAbml('VH(1:2)-VL(2:1)-VH(3:4)-VL(4:3)').molecule);
  expect(diagnostics.filter(({ code }) => code === 'zero-length-fv-linker')).toHaveLength(2);
});

test.each(['IgG1', 'IgG4'] as const)('flags conserved %s Fc deamidation hotspots N315-G316 and N384-G385', async subclass => {
  const source = `CH2(1)-CH3(2)\nASEQ(1)=${HEAVY_REFERENCES[subclass].CH2.sequence};ASEQ(2)=${HEAVY_REFERENCES[subclass].CH3.sequence};`;
  const [note] = await reviews(source, 'ASN-MOTIF', undefined, refs([1, 2], subclass));
  expect(note?.message).toContain('conserved Fc hotspot');
  expect(note?.message).toMatch(/NG .*CH2.*conserved Fc hotspot/);
  expect(note?.message).toMatch(/NG .*CH3.*conserved Fc hotspot/);
});

test('flags HexaBody and SELF against complement and effector silencing, and unequal FcRn designs', async () => {
  const ch2 = HEAVY_REFERENCES.IgG1.CH2.sequence;
  const ch3 = HEAVY_REFERENCES.IgG1.CH3.sequence;
  const lala = editEu(ch2, 232, { 234: 'A', 235: 'A' });
  const hexa = editEu(ch3, 342, { 430: 'G' });
  const hexaSource = `CH2(1)-CH3(2)\nASEQ(1)=${lala};ASEQ(2)=${hexa};`;
  expect((await reviews(hexaSource, 'HEXABODY-CDC-CONFLICT'))[0]?.message).toContain('LALA');
  expect(await reviews(`CH2(1)-CH3(2)\nASEQ(1)=${ch2};ASEQ(2)=${hexa};`, 'HEXABODY-CDC-CONFLICT')).toEqual([]);
  const self = editEu(lala, 232, { 267: 'E', 328: 'F' });
  expect((await reviews(`CH2(1)-CH3(2)\nASEQ(1)=${self};ASEQ(2)=${ch3};`, 'SELF-EFFECTOR-CONFLICT'))[0]?.message).toContain('SELF');
  const ls = editEu(ch3, 342, { 428: 'L', 434: 'S' });
  const asym = `CH2(1)-CH3(2:4)|CH2(3)-CH3(4:2)\nASEQ(1)=${ch2};ASEQ(2)=${ls};ASEQ(3)=${ch2};ASEQ(4)=${ch3};`;
  expect((await reviews(asym, 'FCRN-ASYMMETRIC'))[0]?.message).toContain('LS vs none');
  expect(await reviews(asym.replace(`ASEQ(4)=${ch3}`, `ASEQ(4)=${ls}`), 'FCRN-ASYMMETRIC')).toEqual([]);
});

test('accepts ZW1 with S354C/Y349C as a complementary KiH disulfide design', async () => {
  const ch3 = HEAVY_REFERENCES.IgG1.CH3.sequence;
  const a = editEu(ch3, 342, { 350: 'V', 351: 'Y', 354: 'C', 405: 'A', 407: 'V' });
  const b = editEu(ch3, 342, { 350: 'V', 366: 'L', 392: 'L', 394: 'W', 349: 'C' });
  const source = `CH3(1:2)|CH3(2:1)\nASEQ(1)=${a};ASEQ(2)=${b};`;
  const [note] = await reviews(source, 'KIH-DISULFIDE');
  expect(note?.message).toContain('ZW1');
  expect(note?.message).not.toContain('lacks a uniquely resolved');
});

test.each([
  ['IGKV1-39', 'expected to support native Protein L'],
  ['IGKV2-28', 'outside the V-kappa 1/3/4 families'],
  ['IGLV3-21', 'outside the V-kappa 1/3/4 families'],
])('uses VL germline %s to grade Protein L binding', async (v_gene, expected) => {
  const sequence = 'DIQMTQ';
  const source = `VL(1)\nASEQ(1)=${sequence};`;
  const germline = { aseq_sha256: hash(sequence), source: 'ANARCI', source_version: 'fixture', hmm_species: 'human', v_gene, v_allele: `${v_gene}*01`,
    v_species: 'human', v_identity: 0.95, j_gene: 'IGKJ1', j_allele: 'IGKJ1*01', j_species: 'human', j_identity: 1 } as const;
  const record: DomainAnnotation = { domain_id: 1, domain_type: 'VL', germline };
  const [note] = await reviews(source, 'PROTEIN-L', [record]);
  expect(note?.message).toContain(expected);
  expect((await reviews(source, 'PROTEIN-L', []))[0]?.message).toContain('unresolved');
});

test.each(['IgG1', 'IgG2', 'IgG3'] as const)('retains independent variable findings on %s chains', async subclass => {
  const variable = 'NHDD';
  const source = `VH(1)-CH2(3)\nASEQ(1)=${variable};ASEQ(3)=NGCC;`;
  const metadata = refs([3], subclass);
  const annotations: DomainAnnotation[] = [{ domain_id: 1, domain_type: 'VH', variable_numbering: [{
    scheme: 'IMGT', source: 'ANARCI', source_version: 'fixture', aseq_sha256: hash(variable), unnumbered: 0,
    residues: [...variable].map((observed, i) => ({ position: 27 + i, domain_position: i + 1, insertion: '', observed })),
  }] }];
  const [note] = await reviews(source, 'ASN-MOTIF', annotations, metadata);
  expect(note?.message).toContain('NH 1-2 (VH) [CDR]');
  if (subclass !== 'IgG1') expect(note?.message).not.toContain('NG');
  const ds = dsFvDocument();
  expect(await reviews(ds.source.replace('|VL', '-CH2(3)|VL'), 'DSFV-SITES', ds.annotations, metadata)).toHaveLength(1);
});

test.each(['IgG1', 'IgG2', 'IgG3'] as const)('notes a possible VH3 Protein A contribution from germline on %s', async subclass => {
  const sequence = 'EVQLVE';
  const germline = { aseq_sha256: hash(sequence), source: 'ANARCI', source_version: 'fixture', hmm_species: 'human', v_gene: 'IGHV3-23', v_allele: 'IGHV3-23*01',
    v_species: 'human', v_identity: 0.9, j_gene: 'IGHJ4', j_allele: 'IGHJ4*01', j_species: 'human', j_identity: 1 } as const;
  const [note] = await reviews(`VH(1)-CH2(2)\nASEQ(1)=${sequence};`, 'PROTEIN-A', [{ domain_id: 1, domain_type: 'VH', germline }], refs([2], subclass));
  expect(note?.message).toContain('VH3');
});

test.each([
  ['classic five-exon', 'ELKTPLGDTTHTCPRCP' + 'EPKSCDTPPPCPRCP'.repeat(3) + 'A'],
  ['short single-exon', 'ELKTPLGDTTHTCPRCPEPKSCDTPPPCPRCPA'],
])('does not flag legitimate IgG3 %s hinge cysteines as EXTRA-CYS', async (_name, hinge) => {
  const source = `H(1)\nASEQ(1)=${hinge};`;
  expect(await reviews(source, 'EXTRA-CYS', [], {1:{subclass:'IgG3'}})).toEqual([]);
  expect(await reviews(source, 'OUT-OF-SCOPE', [], {1:{subclass:'IgG3'}})).toHaveLength(1);
});

test('checks the conserved CH4 intradomain Cys pair', async () => {
  expect(await reviews('CH4(1)\nASEQ(1)=AACAAAAAAC;', 'CH4-DISULFIDE')).toEqual([]);
  expect((await reviews('CH4(1)\nASEQ(1)=AACAAAAAAA;', 'CH4-DISULFIDE'))[0]?.message).toContain('CH4 has 1 Cys');
});

test('Phase 2 reviews topology without sequence and reports conflicts in Batch', async () => {
  const row = (source: string) => renderBatchRow({ id: 'x', original: source, source, index: 0 }, { domainAnnotations: euFixture(source) });
  expect(row('VH-CL(2:8)-H(3:10)-CH2-CH3(5:12)|VL-CH1(8:2)|VH-CL(9:15)-H(10:3)-CH2-CH3(12:5)|VL-CH1(15:9)').status).toBe('warning');
  const { CH2, CH3 } = HEAVY_REFERENCES.IgG1;
  const source = (a: Record<number, string>, b: Record<number, string>) =>
    `CH2(1)-CH3(2)\nASEQ(1)=${editEu(CH2.sequence, 232, a)};ASEQ(2)=${editEu(CH3.sequence, 342, b)};`;
  expect(row(source({234:'A',235:'A'}, {430:'G'})).status).toBe('warning');
  for (const [a,b] of [[{250:'Q'}, {428:'L'}],[{}, {434:'A'}]] as const) {
    expect(await reviews(source({...a,253:'A',310:'A'}, {...b,435:'A'}), 'FCRN-CONFLICT')).toHaveLength(1);
  }
  const both = source({}, {430:'G'}).replace('CH3(2)', 'CH3(2:4)|CH2(3)-CH3(4:2)')
    + `ASEQ(3)=${editEu(CH2.sequence,232,{322:'A'})};ASEQ(4)=${CH3.sequence};`;
  expect((await reviews(both,'HEXABODY-CDC-CONFLICT'))[0]?.chains).toEqual([1,2]);
});

test('limits FcRn conflicts to each adjacent Fc module including tandem Fc chains', async () => {
  const { CH2, CH3 } = HEAVY_REFERENCES.IgG1;
  const source = `CH2(1)-CH3(2)-L-CH2(3)-CH3(4)
ASEQ(1)=${editEu(CH2.sequence,232,{253:'A',310:'A'})};
ASEQ(2)=${editEu(CH3.sequence,342,{435:'A'})};
ASEQ(3)=${CH2.sequence};
ASEQ(4)=${editEu(CH3.sequence,342,{434:'A'})};`;
  expect(await reviews(source, 'FCRN-CONFLICT')).toEqual([]);
  expect(await reviews(source.replace('CH3(2)', 'L-CH3(2)'), 'FCRN-DESIGN')).not.toContainEqual(expect.objectContaining({ message: expect.stringContaining('IHH-AAA') }));
});

test('Phase 4 compares paired Fc signatures and keeps partial LPLIL local', async () => {
  const wt = HEAVY_REFERENCES.IgG1.CH2.sequence;
  const ch3 = HEAVY_REFERENCES.IgG1.CH3.sequence;
  const pair = (a: string, b = wt, right = ch3) =>
    `CH2(1)-CH3(2:4)|CH2(3)-CH3(4:2)\nASEQ(1)=${a};ASEQ(2)=${right};ASEQ(3)=${b};ASEQ(4)=${ch3};`;
  const n297a = editEu(wt, 232, { 297: 'A' });
  const lala = editEu(wt, 232, { 234: 'A', 235: 'A', 329: 'G' });
  const gaalie = editEu(wt, 232, { 236: 'A', 330: 'L', 332: 'E' });
  const lplil = editEu(wt, 232, { 243: 'L', 292: 'P', 300: 'L', 305: 'I' });
  const p396l = editEu(ch3, 342, { 396: 'L' });
  expect(await reviews(pair(gaalie, lala), 'EFFECTOR-CONFLICT')).toHaveLength(1);
  expect(await reviews(pair(lplil, n297a, p396l), 'EFFECTOR-CONFLICT')).toHaveLength(1);
  expect(await reviews(pair(lplil, n297a), 'EFFECTOR-CONFLICT')).toHaveLength(0);
  expect(await reviews(pair(n297a, lplil, p396l), 'EFFECTOR-CONFLICT')).toHaveLength(0);
  for (const source of [pair(lala), pair(n297a), pair(lala, n297a), pair(gaalie)]) {
    expect(await reviews(source, 'EFFECTOR-ASYMMETRIC')).toMatchObject([{ severity: 'warning', chains: [1, 2] }]);
  }
  expect(await reviews(pair(lala, lala), 'EFFECTOR-ASYMMETRIC')).toHaveLength(0);
  expect(await reviews(pair(lala), 'EFFECTOR-ASYMMETRIC', [])).toHaveLength(0);
  const ihh = pair(editEu(wt, 232, { 253: 'A', 310: 'A' }), wt, editEu(ch3, 342, { 435: 'A' }));
  expect((await reviews(ihh, 'FCRN-ASYMMETRIC'))[0]?.message).toContain('IHH-AAA');
  expect((await reviews(pair(gaalie, lala).replace(':4', '').replace(':2', ''), 'EFFECTOR-CONFLICT'))).toEqual([]);
  const igg4 = editEu(HEAVY_REFERENCES.IgG4.CH2.sequence, 232, { 236: 'A', 330: 'L', 332: 'E' });
  expect(await reviews(`CH2(1)\nASEQ(1)=${igg4};`, 'EFFECTOR-CONFLICT', undefined, refs([1], 'IgG4'))).toHaveLength(1);
  const yte = editEu(gaalie, 232, { 252: 'Y', 254: 'T', 256: 'E' });
  expect((await reviews(pair(yte), 'FCRN-DESIGN'))[0]?.message).toContain('effector activity');
  expect((await reviews(pair(yte).replace('CH2(1)', 'CH2(1)[MOD:ENHANCEFCGR]'), 'FCRN-DESIGN'))[0]?.message).toContain('effector activity');
});

test('groups only identical single-chain evidence and keeps distinct positions and sources', () => {
  const first = { code: 'ASN-MOTIF', chains: [3], message: 'Chain 3. NG 2-3', sourceUrl: 'a' };
  const second = { ...first, chains: [1], message: 'Chain 1. NG 2-3' };
  const warning = { ...first, severity: 'warning' as const };
  const grouped = groupEngineeringReviews([first, second, warning, { ...first, sourceUrl: 'b' },
    { ...first, message: 'Chain 3. NG 4-5' }]);
  expect(grouped).toHaveLength(4);
  expect(grouped[0]).toEqual(warning);
  expect(grouped[1]).toMatchObject({ chains: [1, 3], message: 'Chains 1, 3 · NG 2-3' });
  expect(first.chains).toEqual([3]);
  expect(groupEngineeringReviews([{ ...first, message: '链 3。相同' }, { ...second, message: '链 1。相同' }])[0]?.message)
    .toBe('链 1、3 · 相同');
});
