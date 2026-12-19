import { describe, expect, test } from 'vitest';
import { renumberAbml, parseAbml, serializeAbml, validateAbml } from '@multiab/core';

const cases = [
  'VL-CL|VH-CH1-H-CH2-CH3',
  "vl.ab’1*(17)-L[LENGTH:15]-X[TYPE:FUSION,NOTE:SiDe, case]|VH(8)",
  "VL'1(9)-L-X-L-VL'2(9)-CL(4)",
  'J(81:8,80){1,1}|H(8:81){1}|H(80:81){1}',
  'CH2*[MOD:REMDISULPHIDE][MOD:REMDISULFIDE][NOTE:Retain, case]',
  'VL(9)-CL\naseq(9)=AC DE;\ndseq(9)=acgt;',
];

function issueCodes(input: string): string[] {
  const parsed = parseAbml(input);
  return [...parsed.diagnostics, ...validateAbml(parsed.molecule)].map(({ code }) => code);
}

describe('AbML structure', () => {
  test.each(cases.filter((item) => !item.includes('’1')))('round trips: %s', (input) => {
    const parsed = parseAbml(input);
    expect(parsed.diagnostics).toEqual([]);
    expect(validateAbml(parsed.molecule)).toEqual([]);
    const canonical = serializeAbml(parsed.molecule);
    expect(serializeAbml(parseAbml(canonical).molecule)).toBe(canonical);
  });

  test.each(['VA', 'CA', 'VB', 'CB', 'VG', 'CG', 'VD', 'CD'])('rejects retired domain %s in both modes', (type) => {
    const input = `VH-${type.toLowerCase()}-CH1`;
    for (const strict of [false, true]) {
      const { diagnostics } = parseAbml(input, { strict });
      expect(diagnostics).toEqual([{ severity: 'error', code: 'unknown-domain', message: `Unsupported domain type: ${type}`, span: { start: 3, end: 5 } }]);
    }
  });

  test.each([false, true])('retires ADC syntax and recovers later domains, chains, and records (strict=%s)', (strict) => {
    const input = 'VH^.a(1)-CH1[NOTE:keep ^] | [ aDc ] | C[TYPE:SMCC]\nASEQ(1)=ACDE;';
    const { diagnostics, molecule } = parseAbml(input, { strict });
    expect(diagnostics.map(({ code, severity, message, span }) => [code, severity, message, input.slice(span.start, span.end)])).toEqual([
      ['retired-conjugation', 'error', 'Conjugation site modifier (^) is no longer supported', '^'],
      ['retired-adc', 'error', '[ADC] is no longer supported', '[ aDc ]'],
    ]);
    expect(validateAbml(molecule)).toEqual([]);
    expect(serializeAbml(molecule)).toBe('VH.a(1)-CH1[NOTE:keep ^]|C[TYPE:SMCC]');
  expect(molecule.sequences.map(r=>[r.kind,r.id,r.value])).toEqual([['ASEQ', 1, 'ACDE']]);
  });

  test('preserves comment whitespace and canonicalizes qualifier order', () => {
    const { molecule, diagnostics } = parseAbml("vl.ab’1*(17)-L[LENGTH:15]-X[TYPE:FUSION,NOTE:SiDe, case]|VH(8)");
    expect(diagnostics).toEqual([]);
    expect(serializeAbml(molecule)).toBe("VL*'1.ab(17)-L[LENGTH:15]-X[TYPE:FUSION,NOTE:SiDe, case]|VH(8)");
    expect(serializeAbml(parseAbml('X[NOTE:  Keep \n this, text ]').molecule)).toBe('X[NOTE:  Keep \n this, text ]');
  });

  test('renumbers split domains, cross-chain references, and both kinds of sequence record', () => {
    const input = "VL'1(9:40)-L-VL'2(9)|VH(40:9)\nASEQ(9)=ACDE; DSEQ(40)=ACGT;";
    const { molecule } = parseAbml(input);
    const output = serializeAbml(molecule, { numbering: 'sequential' });
    expect(output).toBe("VL'1(1:3)-L(2)-VL'2(1)|VH(3:1)");
  expect(renumberAbml(molecule).molecule.sequences.map(r=>[r.kind,r.id,r.value])).toEqual([['ASEQ', 1, 'ACDE'], ['DSEQ', 3, 'ACGT']]);
    expect(issueCodes(output)).toEqual([]);
  });

  test('keeps every partner, disulfide value, and sequence on the model', () => {
    const { molecule } = parseAbml('J(81:8,80){1,2}|H(8:81){1}|H(80:81){2}ASEQ(81)=AC DE;');
    expect(molecule.chains[0]?.domains[0]).toMatchObject({ id: 81, partners: [8, 80], disulfides: [1, 2] });
    expect(molecule.sequences[0]).toMatchObject({ id: 81, kind: 'ASEQ', value: 'ACDE' });
  });

  test('recovers across domains, chains and malformed sequence records at original offsets', () => {
    const input = 'V H - WRONG - CH1 | VL(9)\n ASEQ(9)=?; DSEQ(9)=acgt;';
    const { diagnostics, molecule } = parseAbml(input);
    expect(diagnostics.map(({ code, span }) => [code, input.slice(span.start, span.end)])).toEqual([
      ['unknown-domain', 'WRONG'], ['invalid-sequence', '?'],
    ]);
    expect(molecule.chains.map(({ domains }) => domains.map(({ type }) => type))).toEqual([['VH', 'CH1'], ['VL']]);
    expect(molecule.sequences.map(({ kind }) => kind)).toEqual(['DSEQ']);
  });

  test('recovers a record after a missing sequence semicolon', () => {
    const { diagnostics, molecule } = parseAbml('VL(1)\nASEQ(1)=ACDE\nDSEQ(1)=ACGT;');
    expect(diagnostics.map(({ code }) => code)).toEqual(['expected-token']);
    expect(molecule.sequences.map(({ kind }) => kind)).toEqual(['DSEQ']);
  });

  test('finds a sequence section after a final unnumbered domain', () => {
    const { diagnostics, molecule } = parseAbml('VL(1)-CL\nASEQ(1)=ACDE;');
    expect(diagnostics).toEqual([]);
    expect(molecule.chains[0]?.domains[1]?.type).toBe('CL');
    expect(molecule.sequences[0]?.value).toBe('ACDE');
  });

  test('reports compatibility syntax in both modes', () => {
    expect(parseAbml('CH5[CLASS:IgG]').diagnostics.map(({ severity }) => severity)).toEqual(['info', 'info']);
    expect(parseAbml('CH5[CLASS:IgG]', { strict: true }).diagnostics.map(({ severity }) => severity)).toEqual(['error', 'error']);
  });

  test.each([
    ["VL'1(1)-L(2)-X(3)-L(4)-VL'2(1)-CL(4)", 'duplicate-id'],
    ['VH-CH(11:9)|[ADC]', 'unknown-domain'],
    ['J(81:8,80){2}', 'disulfide-count'],
    ['H(4:5)|H(5)', 'one-way-pair'],
    ["VH'1(1)", 'isolated-split'],
    ['H(4:5){1}|H(5:4){2}', 'conflicting-disulfides'],
    ['H(3:7,10){1,2}|CL(7:2,3)|CH1(2:7)|H(10:3){2}', 'conflicting-disulfides'],
    ['H(4:5)', 'dangling-partner'],
    ['VH>!', 'invalid-glycan-modifier'],
    ['CH3>@', 'conflicting-modifiers'],
    ['VH(1)DSEQ(4)=ACGT;', 'dangling-sequence'],
    ['C[MOD:CONJUGATION]', 'unknown-mod-term'],
    ['X[TYPE:SMCC]', 'invalid-type-term'],
  ])('reports the issue for %s', (input, code) => {
    expect(issueCodes(input)).toContain(code);
  });
});

describe('parser recovery and syntax boundaries', () => {
  // docs/abml-grammar.md#二硫键校验和编辑
  test.each(['VH(1){2}', 'H(3:7,10){1}'])('refuses to serialize invalid bond lists in %s', source => {
    const { molecule } = parseAbml(source);
    expect(() => serializeAbml(molecule)).toThrow(/number of disulfide values/);
  });

  test('an unclosed comment bracket does not discard later chains', () => {
    const { molecule, diagnostics } = parseAbml('VH[NOTE:abc | VL(1) - CL(2)');
    expect(diagnostics.map(({ code }) => code)).toContain('unclosed-comment');
    expect(molecule.chains.map(({ domains }) => domains.map(({ type }) => type))).toEqual([['VL', 'CL']]);
    expect(parseAbml('VH[NOTE:abc] | VL(1) - CL(2)').molecule.chains).toHaveLength(2);
  });

  test('specificity may end in letters that spell a sequence keyword', () => {
    const { molecule, diagnostics } = parseAbml('VL.baseq(1)\nASEQ(1)=ACDE;');
    expect(diagnostics).toEqual([]);
    expect(molecule.chains[0]?.domains[0]?.specificity).toBe('baseq');
    expect(molecule.sequences[0]?.value).toBe('ACDE');
  });

  test('comment groups keep NOTE last and reject unrepresentable values', () => {
    const { molecule } = parseAbml('CH2(1)[MOD:NOFCGR]');
    const domain = molecule.chains[0]?.domains[0];
    if (!domain) throw new Error('Expected a domain');
    const note = { key: 'NOTE' as const, value: 'first', span: { start: 0, end: 0 } };
    const mod = domain.commentGroups[0]?.[0];
    if (!mod) throw new Error('Expected MOD');
    const reordered = { ...molecule, chains: [{ ...molecule.chains[0]!, domains: [{ ...domain, commentGroups: [[note, mod]] }] }] };
    const text = serializeAbml(reordered);
    expect(text).toBe('CH2(1)[MOD:NOFCGR,NOTE:first]');
    expect(parseAbml(text).molecule.chains[0]?.domains[0]?.commentGroups[0]?.map(({ key }) => key)).toEqual(['MOD', 'NOTE']);
    const invalid = (comments: typeof note[]) => validateAbml({ ...molecule, chains: [{ ...molecule.chains[0]!, domains: [{ ...domain, commentGroups: [comments] }] }] }).map(({ code }) => code);
    expect(invalid([note, { ...note, value: 'second' }])).not.toContain('multiple-notes');
    const split = serializeAbml({ ...molecule, chains: [{ ...molecule.chains[0]!, domains: [{ ...domain, commentGroups: [[mod, note, { ...note, value: 'second' }]] }] }] });
    expect(split).toBe('CH2(1)[MOD:NOFCGR,NOTE:first][NOTE:second]');
    expect(parseAbml(split).molecule.chains[0]?.domains[0]?.commentGroups.flat().map(({ value }) => value)).toEqual(['NOFCGR', 'first', 'second']);
    expect(invalid([{ ...mod, value: 'A,B' }])).toContain('reserved-comment-character');
    expect(invalid([{ ...note, value: 'a]b' }])).toContain('reserved-comment-character');
    for (const numbering of ['preserve', 'sequential'] as const) {
      const broken = [
        { ...molecule, sequences: [{ kind: 'ASEQ' as const, id: 1, value: '', span: domain.span }] },
        ...[[[]], [[{ ...note, value: "a]b" }]], [[{ ...mod, value: 'A,B' }]]].map((commentGroups) => ({
          ...molecule, chains: [{ ...molecule.chains[0]!, domains: [{ ...domain, commentGroups }] }],
        })),
      ];
      for (const input of broken) expect(() => serializeAbml(input, { numbering })).toThrow(/invalid AbML/);
    }
  });
});

test('DSEQ accepts IUPAC DNA only and unusual antibody topology remains warning-only', () => {
  const valid = parseAbml('CH3(1:2)-VH(2:1)|CH2(3:4){1}|CH2(4:3){1}\nDSEQ(1)=acgtrykmswbdhvn;');
  expect(validateAbml(valid.molecule).map(({ code, severity }) => [code, severity])).toEqual(expect.arrayContaining([
    ['unusual-domain-order', 'warning'], ['unusual-domain-pair', 'warning'],
  ]));
  expect(validateAbml(valid.molecule).every(({ severity }) => severity === 'warning')).toBe(true);
  expect(validateAbml(parseAbml('VH(1)\nDSEQ(1)=ACGUZ;').molecule)).toEqual([
    expect.objectContaining({ code: 'invalid-sequence', severity: 'error' }),
  ]);
});
