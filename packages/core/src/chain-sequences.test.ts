import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { parseAbml } from './abml-parser.js';
import { serializeAbml } from './abml-serializer.js';
import { assembleChains, exportChainsFasta, getDomainLightType, getDomainSubclass, setDomainLightType, setDomainSubclass } from './chain-sequences.js';
const molecule = (s: string) => parseAbml(s).molecule;
const chains = (s: string) => assembleChains(molecule(s));

test.each([
  ['IgG1', 'P01857-1', [98,16,110,106], 'd922a9eda9e8b64ce762148360f43ca04cf98131a81930d706fdefdf98ba7d15'],
  ['IgG4', 'P01861-1', [98,13,109,107], '4248d24fb1aa7ea1636840c0c99676b4cdee7057cefc6bd72bc3bbb5eb5be06c'],
] as const)('tiles the exact secreted %s isoform FASTA (including hinge junctions and terminal GK)', (subclass, accession, lengths, digest) => {
  const [chain] = chains(['CH1','H','CH2','CH3'].map(d => `${d}[NOTE:@MultiAb:subclass=${subclass}]`).join('-'));
  expect(chain!.segments.map(s => s.length)).toEqual(lengths);
  expect(chain!.segments.every(s => s.accession === accession && s.origin === 'reference')).toBe(true);
  expect(createHash('sha256').update(chain!.sequence!).digest('hex')).toBe(digest);
});

test.each([['VH', '3WD5_3', [8,8,14]], ['VL[NOTE:@MultiAb:lightType=kappa]', '3WD5_2', [6,3,9]], ['VL[NOTE:@MultiAb:lightType=lambda]', '1LIL_1', [6,3,10]]] as const)('masks exactly the three IMGT CDRs of %s', (input, accession, cdrLengths) => {
  const s = chains(input)[0]!.segments[0]!;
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

test('metadata is immutable, domain-scoped, serializable, and separate from manual notes', () => {
  const m = molecule('CL[NOTE:manual,keep]-VL');
  const original = m.chains[0]!.domains[0]!;
  const typed = setDomainLightType(original, 'lambda');
  const changed = { ...m, chains: [{ ...m.chains[0]!, domains: [typed, m.chains[0]!.domains[1]!] }] };
  const [a,b] = chains(serializeAbml(changed))[0]!.segments;
  expect(a!.accession).toBe('P0CG04'); expect(a!.length).toBe(106); expect(b!.sequence).toBeNull();
  expect(getDomainLightType(original)).toBeNull(); expect(setDomainLightType(typed, null)).toEqual(original);
  const d = molecule('CH2[NOTE:@MultiAb:subclass=IgG1][NOTE:@MultiAb:subclass=IgG4]').chains[0]!.domains[0]!;
  expect(getDomainSubclass(d)).toBeNull(); expect(getDomainSubclass(setDomainSubclass(d, 'IgG4'))).toBe('IgG4');
  expect(chains('CH2[NOTE:IgG1]-H[NOTE:@MultiAb:subclass=IgG2]-VL[LENGTH:108]-CL-VHH-CH2[LENGTH:110]').flatMap(c => c.segments).every(s => s.sequence === null)).toBe(true);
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
