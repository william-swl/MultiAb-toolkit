import { describe, expect, it } from 'vitest';
import { BATCH_SUMMARY_HEADERS, MAX_BATCH_ROWS, batchArchiveFilename, batchInputs, batchSummaryTable, batchTableFromSheet, batchReportHtml, inferBatchMapping, readBatchTable, renderBatchRow } from './index.js';
import type { BatchResult } from './index.js';
import { ABML_LIBRARY } from './index.js';

const rows = (source: string) => {
  const table = readBatchTable(source, ',');
  return batchInputs(table, inferBatchMapping(table)).map((row) => renderBatchRow(row));
};
const summary = (results: readonly BatchResult[]) => {
  const data = batchSummaryTable(results);
  return (name: (typeof BATCH_SUMMARY_HEADERS)[number], index = 0) => data[index]?.[BATCH_SUMMARY_HEADERS.indexOf(name)];
};

describe('batch import and reports', () => {
  // docs/en/guide/batch-and-cli.md — Summary Excel `Modifications`
  it('lists each distinct modification once, without chain or domain, sorted and comma-joined', () => {
    const entry = (id: string) => ABML_LIBRARY.find((item) => item.id === id)!.abml;
    const render = (id: string) => renderBatchRow({ index: 0, id, source: entry(id), original: entry(id) });
    const kih = render('igg4-kih-crossmab-fab');
    expect(kih.modifications).toBe('KiH, KiH disulfide, S228P');
    expect(batchSummaryTable([kih])[0]![BATCH_SUMMARY_HEADERS.indexOf('Modifications')]).toBe('KiH, KiH disulfide, S228P');
    expect(batchSummaryTable(rows('ID,AbML\nplain,VHH.a(1)\n'))[0]![BATCH_SUMMARY_HEADERS.indexOf('Modifications')]).toBe('');
  });

  // docs/feature-map.md#批量预览及导出
  it('builds safe archive filenames with stable row numbers across duplicate IDs and errors', () => {
    const longId = 'x'.repeat(90);
    const results = rows(`ID,AbML\n中文/alpha:1,VHH.a(1)\nfailed,VG\n中文/alpha:1,CH5[MOD:test]\n${longId},VH\nempty,\n`);
    expect(results.map(({ status }) => status)).toEqual(['pass', 'error', 'warning', 'pass', 'error']);
    expect(results.map(row => batchArchiveFilename(row, 'fasta'))).toEqual([
      '1-中文-alpha-1.fasta', '2-failed.fasta', '3-中文-alpha-1.fasta', `4-${longId.slice(0, 80)}.fasta`, '5-empty.fasta',
    ]);
  });

  it('preserves UTF-8 IDs, quoted delimiters, escaped quotes and multiline structures', () => {
    const table = readBatchTable('﻿编号\tStructure\tNotes\r\n"中文\t甲"\t"VHH.a(1)\n[NOTE:two, words]"\t"a""b"\r\n', '\t');
    expect(batchInputs(table, inferBatchMapping(table))).toEqual([{ index: 0, id: '中文\t甲', source: 'VHH.a(1)\n[NOTE:two, words]', original: 'VHH.a(1)\n[NOTE:two, words]' }]);
    expect(table.rows[0]?.[2]).toBe('a"b');
    expect(() => readBatchTable('ID,AbML\n1,"x', ',')).toThrow(/Unclosed quoted field/);
    expect(() => batchInputs(table, { id: 1, abml: 1 })).toThrow(/distinct/);
  });

  it('round-trips matching code and message lines, preserving uncoded positions and empty fields', () => {
    const row = rows('ID,AbML\na,VHH')[0]!;
    const messages = ['free, "note"', 'Cys 3', 'Cys 7', 'last'];
    const diagnostics = messages.map((message, i) => ({ code: i === 1 || i === 2 ? 'CYS' : '', message }));
    const value = summary([{ ...row, messages, diagnostics }, { ...row, messages: [], diagnostics: [] }]);
    expect(String(value('Diagnostic Codes')).split('\n')).toEqual(['', 'CYS', 'CYS', '']);
    expect(value('Diagnostic Codes', 1)).toBe('');
  });

  it('shares worksheet normalization and bounds batch rows', () => {
    expect(batchTableFromSheet([[' ID ', 'AbML', null], [null, null], [12, 'VHH', new Date(0)]])).toEqual({
      headers: ['ID', 'AbML', ''], rows: [['12', 'VHH', '1970-01-01T00:00:00.000Z']],
    });
    expect(() => readBatchTable(`ID,AbML\n${'1,VHH\n'.repeat(MAX_BATCH_ROWS + 1)}`, ',')).toThrow(/at most 5000/);
    expect(() => batchTableFromSheet([['ID', 'AbML'], ...Array.from({ length: MAX_BATCH_ROWS + 1 }, () => ['1', 'VHH'])])).toThrow(/at most 5000/);
  });

  it('allows literal quotes inside TSV cells and removes trailing empty rows', () => {
    expect(readBatchTable('ID\tAbML\tNotes\n1\tVHH\tKeep "a" and "b"\n\t\t\n', '\t').rows)
      .toEqual([['1', 'VHH', 'Keep "a" and "b"']]);
    expect(batchTableFromSheet([['ID', 'AbML'], ['1', 'VHH'], ['', ' ']]).rows).toEqual([['1', 'VHH']]);
    expect(readBatchTable('ID\tAbML\tNotes\n1\tVHH\t"open quote', '\t').rows).toEqual([['1', 'VHH', '"open quote']]);
  });

  it('keeps duplicate IDs, failed and blank records, and guards spreadsheet and HTML contexts', () => {
    const result = rows('ID,AbML\n<one>,VHH.a(1)\n<one>,BROKEN\n=SUM(1),\n');
    expect(result.map(({ status }) => status)).toEqual(['pass', 'error', 'error']);
    expect(batchSummaryTable(result)[2]?.slice(0, 2)).toEqual(['=SUM(1)', 'error']);
    const report = batchReportHtml(result);
    expect(report).toContain('href="#row-2"');
    expect(report).toContain('<section id="row-2" class="detail"><h1>&lt;one&gt;</h1>');
    expect(report).toContain('Original AbML\nBROKEN');
    expect(report).toContain('<img alt="Structure diagram" src="data:image/svg+xml;charset=utf-8,%3Csvg');
    expect(report).not.toContain('<svg');
    expect(report).toContain('Content-Security-Policy');
  });

  it('rejects retired domains per row without rendering a partial antibody', () => {
    const result = rows('ID,AbML\nLegacy,VA-CA|VB-CB\nMixed,VH-CH1|VG-CG\nAntibody,"VHH(1)[ANTI:CD3][NOTE:VA and CD]\nASEQ(1)=VCAD;"');
    expect(result.map(({ status }) => status)).toEqual(['error', 'error', 'pass']);
    expect(result[0]?.messages).toContain('unknown-domain: Unsupported domain type: VA');
    expect(result[1]?.messages).toContain('unknown-domain: Unsupported domain type: VG');
    for (const row of result.slice(0, 2)) {
      expect(row?.normalized).toBeUndefined();
      expect(row?.svg).toBeUndefined();
    }
    expect(result[2]?.summary?.bindingSites[0]?.targets).toEqual(['CD3']);
    const report = batchReportHtml(result);
    expect(report.match(/<p>Render failed<\/p>/g)).toHaveLength(2);
    expect(report.match(/<div class="diagram">/g)).toHaveLength(1);
  });

  it('rejects rows with retired ADC syntax', () => {
    const result = rows('ID,AbML\nMolecule,VHH|[ADC]\nDomain,VHH^\nCrosslink,C[TYPE:SMCC]');
    expect(result.map(({ status }) => status)).toEqual(['error', 'error', 'pass']);
    expect(result[0]).toMatchObject({ messages: ['retired-adc: [ADC] is no longer supported'] });
    expect(result[1]).toMatchObject({ messages: ['retired-conjugation: Conjugation site modifier (^) is no longer supported'] });
    expect(result.slice(0, 2).map(({ svg }) => svg)).toEqual([undefined, undefined]);
    expect(result[2]?.svg).toContain('<svg');
  });

  // docs/stage-5-status.md#batch-状态与导出
  it('keeps informational diagnostics without promoting them to warnings', () => {
    const result = rows('ID,AbML\nInfo,CH5[CLASS:IgG]\nWarning,CH5[MOD:test]\nError,CH5(1:2)');
    expect(result.map(({ status }) => status)).toEqual(['pass', 'warning', 'error']);
    expect(result[0]?.messages).toEqual([expect.stringMatching(/^extension: CH5/), expect.stringMatching(/^extension: CLASS/)]);
    expect(result[0]?.svg).toContain('<svg');
    expect(result[1]?.messages).toContain('unknown-mod-term: Unknown MOD value: TEST');
    expect(result[0]?.warnings).toEqual([]);
    expect(result[1]?.warnings).toEqual(['Unknown MOD value: TEST']);
    expect(result[2]?.warnings).toHaveLength(1);
    expect(summary(result)('Diagnostic Codes')).toBe('extension\nextension');
    expect(result[2]?.summary).toBeUndefined();
  });

  it('keeps batch diagrams free of comment boxes and leads reports with the warning that explains the status', () => {
    const [row] = rows('ID,AbML\nReview,"CH5[CLASS:IgG,MOD:test,NOTE:Manual remark]"');
    expect(row?.status).toBe('warning');
    expect(row?.svg).not.toMatch(/>NOTE: Manual remark|>MOD: test/i);
    const report = batchReportHtml([row!]);
    const [detail, summary] = report.split('<h1>Errors and warnings</h1>');
    expect(detail).toContain('Unknown MOD value: TEST');
    expect(detail).not.toContain('extension: CH5');
    expect(summary).toContain('warning · Unknown MOD value: TEST');
    expect(summary).not.toContain('extension: CH5');
  });

  it('summarizes common-light molecules and keeps the copy review in the HTML report only', () => {
    const result = rows('ID,AbML\nShared,"VH.a(1:3)|VH.b(2:3)|VL(3:1,2)"');
    const value = summary(result);
    expect(value('Chains')).toBe(3);
    expect(value('Valency')).toBe(2);
    expect(BATCH_SUMMARY_HEADERS).not.toContain('Common-light copy review');
    expect(batchReportHtml(result)).toContain('Common-light copy review VL 3 referenced by VH 1, 2; confirm physical copies');
  });

  it('preserves incomplete split rows and exports only resolved valency', () => {
    const result = rows("ID,AbML\nLone,VHH'1.a(1)\nGap,VHH'1.a(1)-L-VHH'3.a(1)\nComplete,VHH'1.a(1)-X-VHH'2.a(1)\nMixed,VHH'1.a(1)|VHH.b\n");
    expect(result.map(({ status }) => status)).toEqual(['warning', 'warning', 'pass', 'warning']);
    expect(result[0]?.original).toBe("VHH'1.a(1)");
    expect(result[1]?.original).toBe("VHH'1.a(1)-L-VHH'3.a(1)");
    const value = summary(result);
    expect([0, 1, 2, 3].map(index => value('Valency', index))).toEqual([0, 0, 1, 1]);
  });

  it('exports additional summary values and leaves the failed-row fields empty', () => {
    const result = rows('ID,AbML\nOne,"VHH.a(1)[ANTI:<target>,MOD:test]"\nTwo,BROKEN\n');
    expect(result[0]?.status).toBe('warning');
    const value = summary(result);
    expect(value('Warning')).toBe(result[0]!.warnings.join('\n'));
    expect(value('Warning', 1)).toBe('');
    expect(summary([{ ...result[0]!, warnings: ['one', 'two', 'one'] }])('Warning')).toBe('one\ntwo');
    expect(value('Specificity valency')).toBe('a=1');
    expect(value('Targets')).toBe('<target>');
    expect(value('Targets', 1)).toBeUndefined();
    expect(BATCH_SUMMARY_HEADERS.filter((name) => /Diagnostics$|Inferred|Common-light|Modified|Unresolved|Payload sites|ADC|Template reference disulfides/.test(name))).toEqual([]);
    const report = batchReportHtml(result);
    expect(report).toContain('Targets &lt;target&gt;');
    expect(report).not.toMatch(/Payload sites|ADC|Template reference disulfides/);
  });
});

describe('batch export with inline sequences', () => {
  const [row] = rows('ID,AbML\nmol,"CH1(1)\nASEQ(1)=ASTKGPSVFPLA;"\n');
  it('excludes DSEQ from the summary AbML', () => {
    const [dna] = rows('ID,AbML\nmol,"VH(1)\nDSEQ(1)=ATG;"\n');
    expect(summary([dna!])('AbML')).toBe('VH(1)');
    expect(JSON.stringify(batchSummaryTable([dna!]))).not.toContain('DSEQ');
  });
  it('excludes ASEQ', () => {
    expect(summary([row!])('AbML')).toBe('CH1(1)');
    expect(batchReportHtml([row!])).not.toContain('ASEQ(1)=');
    expect(JSON.stringify(batchSummaryTable([row!]))).not.toContain('ASEQ(1)');
  });
});

it('only diagnostic reports retain invalid topology, separated from the corrected structure', async () => {
  const { batchReportSource } = await import('./abml-batch.js');
  for (const tail of ['ASEQ(1)=ACDE;', '\ndseq(2)=AC\nGT;', 'a S e Q (1)=ACDE', '\nASEQ(1=ACDE', '[NOTE:@MultiAb:secret]']) {
    const original = 'BROKEN<bad>[NOTE:x=y]' + tail;
    const row = { ...rows('ID,AbML\nm,VHH.a(1)')[0]!, original };
    const text = batchReportSource(row);
    expect(text).toContain('BROKEN<bad>[NOTE:x=y]');
    expect(text).toContain('\n\nEdited AbML\nVHH.a(1)');
    expect(text).not.toMatch(/ACDE|GT;|secret|@MultiAb/i);
    expect(batchReportHtml([row])).toContain('BROKEN&lt;bad&gt;');
    expect(JSON.stringify(batchSummaryTable([row]))).not.toContain('BROKEN');
  }
});

it('manifest honors empty normalization and excluded rows before falling back to parsing', async () => {
  const { batchManifest } = await import('./abml-batch.js');
  const base = rows('ID,AbML\nm,VHH.a(1)')[0]!;
  const cached = { ...base, get source(): string { throw Error('unexpected parse'); } };
  const csv = batchManifest([cached, {...base, id:'empty', normalized:''},
    {...base,id:'skip',skipped:true}, {...base,id:'bad',status:'error'}, {...base,id:'pending',status:'unfinished'}]);
  expect(csv).toContain('"m","pass","VHH.a(1)"');
  expect(csv.match(/,""\r\n/g)).toHaveLength(4);
});

it('records deduplicated uniqueChains in renderBatchRow matching groupChainSequences and omits incomplete molecules', async () => {
  const { assembleChains, groupChainSequences } = await import('./chain-sequences.js');
  const { parseAbml } = await import('./abml-parser.js');
  const { withDomainSequences } = await import('./abml-model.js');
  const iggAbml = 'VH.a(1:3)-CH1(2:4)|VL.a(3:1)-CL(4:2)|VH.a(5:7)-CH1(6:8)|VL.a(7:5)-CL(8:6)';
  const iggSeqs = [
    { kind: 'ASEQ' as const, id: 1, value: 'EVQLV' }, { kind: 'ASEQ' as const, id: 2, value: 'ASTKG' },
    { kind: 'ASEQ' as const, id: 3, value: 'DIQMT' }, { kind: 'ASEQ' as const, id: 4, value: 'RTVAA' },
    { kind: 'ASEQ' as const, id: 5, value: 'EVQLV' }, { kind: 'ASEQ' as const, id: 6, value: 'ASTKG' },
    { kind: 'ASEQ' as const, id: 7, value: 'DIQMT' }, { kind: 'ASEQ' as const, id: 8, value: 'RTVAA' },
  ];
  const sym = renderBatchRow({ index: 0, id: 'IgG', source: iggAbml, original: iggAbml }, { sequences: iggSeqs });
  const expectedSym = groupChainSequences(assembleChains(withDomainSequences(parseAbml(iggAbml).molecule, iggSeqs)))
    .map((group) => group.representative.sequence!);
  expect(sym.uniqueChains).toEqual(['EVQLVASTKG', 'DIQMTRTVAA']);
  expect(sym.uniqueChains).toEqual(expectedSym);

  const crossSeqs = [
    { kind: 'ASEQ' as const, id: 1, value: 'EVQLV' }, { kind: 'ASEQ' as const, id: 2, value: 'ASTKG' },
    { kind: 'ASEQ' as const, id: 3, value: 'DIQMT' }, { kind: 'ASEQ' as const, id: 4, value: 'RTVAA' },
    { kind: 'ASEQ' as const, id: 5, value: 'QVQLV' }, { kind: 'ASEQ' as const, id: 6, value: 'GQPKA' },
    { kind: 'ASEQ' as const, id: 7, value: 'SYVLT' }, { kind: 'ASEQ' as const, id: 8, value: 'SSAST' },
  ];
  const cross = renderBatchRow({ index: 1, id: 'CrossMab', source: iggAbml, original: iggAbml }, { sequences: crossSeqs });
  expect(cross.uniqueChains).toEqual(['EVQLVASTKG', 'DIQMTRTVAA', 'QVQLVGQPKA', 'SYVLTSSAST']);

  // Unresolved chain segment (e.g. X without ASEQ) leaves uniqueChains undefined without failing render.
  const unresolvedAbml = 'VH.a(1:2)-X(3)|VL.a(2:1)';
  const incomplete = renderBatchRow({ index: 2, id: 'Partial', source: unresolvedAbml, original: unresolvedAbml });
  expect(incomplete.status).toBe('pass');
  expect(incomplete.uniqueChains).toBeUndefined();
});

it('includes disulfide conflicts once and separates error diagnostics from warnings', () => {
  const source = 'J(1:2,3){1,2}|H(2:1){1}|H(3:1){3}';
  const row = renderBatchRow({ id: 'conflict', index: 0, source, original: source });
  expect(row.status).toBe('warning');
  expect(String(summary([row])('Warning')).match(/Conflicting disulfide/g)).toHaveLength(1);
  const error = { ...row, status: 'error' as const, warnings: ['invalid', 'review'], diagnostics: [
    { code: 'bad', message: 'invalid' }, { code: 'conflicting-disulfides', message: 'review', warning: true },
  ] };
  expect(summary([error])('Warning')).toBe('review');
  expect(summary([{ ...row, status: 'pass' }])('Warning')).toBe('');
});
