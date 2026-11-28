import { describe, expect, it } from 'vitest';
import { batchInputs, batchReportHtml, batchResultsCsv, inferBatchMapping, readBatchTable, renderBatchRow } from './index.js';

const rows = (source: string) => {
  const table = readBatchTable(source, ',');
  return batchInputs(table, inferBatchMapping(table)).map((row) => renderBatchRow(row));
};

describe('batch import and reports', () => {
  it('preserves UTF-8 IDs, quoted delimiters, escaped quotes and multiline structures', () => {
    const table = readBatchTable('﻿编号\tStructure\tNotes\r\n"中文\t甲"\t"VHH.a(1)\n[NOTE:two, words]"\t"a""b"\r\n', '\t');
    expect(batchInputs(table, inferBatchMapping(table))).toEqual([{ index: 0, id: '中文\t甲', source: 'VHH.a(1)\n[NOTE:two, words]', original: 'VHH.a(1)\n[NOTE:two, words]' }]);
    expect(table.rows[0]?.[2]).toBe('a"b');
    expect(() => readBatchTable('ID,AbML\n1,"x', ',')).toThrow(/Unclosed quoted field/);
    expect(() => batchInputs(table, { id: 1, abml: 1 })).toThrow(/distinct/);
  });

  it('keeps duplicate IDs, failed and blank records, and guards spreadsheet and HTML contexts', () => {
    const result = rows('ID,AbML\n<one>,VHH.a(1)\n<one>,BROKEN\n=SUM(1),\n');
    expect(result.map(({ status }) => status)).toEqual(['pass', 'error', 'error']);
    expect(batchResultsCsv(result)).toContain('"\'=SUM(1)","error"');
    const report = batchReportHtml(result);
    expect(report).toContain('href="#row-2"');
    expect(report).toContain('<section id="row-2" class="detail"><h1>&lt;one&gt;</h1>');
    expect(report).toContain('Original AbML\nBROKEN');
  });

  it('exports additional summary values and leaves the failed-row fields empty', () => {
    const result = rows('ID,AbML\nOne,"VHH.a(1)[ANTI:<target>,MOD:test]|[ADC]"\nTwo,BROKEN\n');
    expect(result[0]?.status).toBe('warning');
    const { headers, rows: data } = readBatchTable(batchResultsCsv(result), ',');
    const value = (name: string, index = 0) => data[index]?.[headers.indexOf(name)];
    expect(value('Domain parts')).toBe('1');
    expect(value('Resolved binding sites')).toBe('1');
    expect(value('Specificity valency')).toBe('a=1');
    expect(value('Binding targets')).toBe('<target>');
    expect(value('Modified domain parts')).toBe('1');
    expect(value('Nonspecific ADC')).toBe('Yes');
    expect(value('Nonspecific ADC', 1)).toBe('');
    expect(batchReportHtml(result)).toContain('Binding targets &lt;target&gt;');
  });
});
