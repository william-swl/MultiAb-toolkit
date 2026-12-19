import { afterEach, describe, expect, it, vi } from 'vitest';
import { annotateBatchFasta, annotateBatchSequences, readBatchFasta, sequenceBatchColumns } from './batch-sequences';

const endpoint = 'http://localhost:8274/v1/annotate';
const columns = [0, 1, 2];
const headers = ['ID', 'Chain', 'Sequence'];
const response = (...ids: string[]): Response => Response.json({
  molecules: ids.map((id) => ({ id, abml: 'X(1)', pending: [], specificity_note: '' })),
});

afterEach(() => vi.restoreAllMocks());

describe('Batch sequence tables', () => {
  it('recognizes unique required headers and preserves the AbML workflow', () => {
    const table = { headers: [' Chain ', 'SEQUENCE', 'Id', 'Notes'], rows: [] };
    expect(sequenceBatchColumns(table, -1)).toEqual([2, 0, 1]);
    expect(sequenceBatchColumns(table, 3)).toBeUndefined();
    expect(sequenceBatchColumns({ ...table, headers: [...table.headers, 'id'] }, -1)).toBeUndefined();
  });

  it('keeps interleaved chains together, splitting requests at the service limit', async () => {
    const early = Array.from({ length: 127 }, (_, index) => [`Molecule ${index}`, 'A', 'ACDE']);
    const quoted = 'two, "chains"';
    const rows = [[quoted, 'first', 'ACDE'], ...early, [quoted, 'second', 'FGHI']];
    const send = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(response(quoted, ...early.slice(0, 126).map(([id]) => id!)))
      .mockResolvedValueOnce(response(early[126]![0]!));
    const progress = vi.fn();

    const result = await annotateBatchSequences({ headers, rows }, columns, endpoint, progress);
    expect(result.map(({ id }) => id)).toEqual([quoted, ...early.map(([id]) => id)]);
    const payloads = send.mock.calls.map(([, options]) => JSON.parse(String(options?.body)));
    expect(payloads).toHaveLength(2);
    expect(payloads[0]).toMatchObject({ format: 'csv' });
    const first = String(payloads[0].text).split('\r\n');
    expect(first).toHaveLength(129);
    expect(first.slice(0, 3)).toEqual(['ID,Chain,Sequence', '"two, ""chains""","first","ACDE"', '"two, ""chains""","second","FGHI"']);
    expect(payloads[1]).toEqual({ format: 'csv', text: 'ID,Chain,Sequence\r\n"Molecule 126","A","ACDE"' });
    expect(progress.mock.calls).toEqual([[127, 128], [128, 128]]);
  });

  it('rejects mismatched response IDs before exposing the results', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(response('Different molecule'));
    const progress = vi.fn();
    await expect(annotateBatchSequences({ headers, rows: [['Requested', 'A', 'ACDE']] }, columns, endpoint, progress))
      .rejects.toThrow('requested molecule IDs in order');
    expect(progress).not.toHaveBeenCalled();
  });

  it('splits by serialized CSV length without splitting a molecule', async () => {
    const sequence = 'ACDE'.repeat(600);
    const id = '样'.repeat(200);
    const chain = '列'.repeat(198);
    const rows = Array.from({ length: 128 }, (_, index) => [id, `${chain}${index}`, sequence]);
    // Trimming is separate from serialization, and doubling literal quotes can push 128 rows past the budget.
    const quoted = '"'.repeat(200);
    for (const row of rows) row[0] = quoted;
    const second = rows.splice(80).map(([, name, aseq]) => ['another', name!, `${aseq}${'A'.repeat(900)}`]);
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response(quoted)).mockResolvedValueOnce(response('another'));
    await annotateBatchSequences({ headers, rows: [...rows, ...second] }, columns, endpoint, vi.fn());
    expect(send).toHaveBeenCalledTimes(2);
    for (const [, options] of send.mock.calls) expect(Array.from(JSON.parse(String(options?.body)).text).length).toBeLessThanOrEqual(400_000);
  });
});

// .specs/feature-map.md#批量预览及导出
describe('Batch FASTA inputs', () => {
  it('uses one molecule per file, normalizes residues and ignores prior names in Replace mode', async () => {
    const first = new File(['>H\na c de*\n>L\nFGHI\n'], 'Candidate.FASTA');
    const next = new File(['>A\nKL'], 'Other.fa');
    expect(await readBatchFasta([first, next], ['Candidate'], 'replace')).toEqual([
      { id: 'Candidate', chains: [{ name: 'H', sequence: 'ACDE' }, { name: 'L', sequence: 'FGHI' }] },
      { id: 'Other', chains: [{ name: 'A', sequence: 'KL' }] },
    ]);
    const long = '分'.repeat(79) + '🧪';
    const [result] = await readBatchFasta([new File(['>A\nAC'], `${long}.fas`)], [], 'replace');
    expect(result?.id.isWellFormed()).toBe(true);
    await expect(readBatchFasta([new File(['ACDE'], 'broken.fasta')], [], 'append')).rejects.toThrow('broken.fasta: Start each FASTA');
    await expect(readBatchFasta([new File(['ACDE'], 'broken.txt')], [], 'append')).rejects.toThrow('Choose only');
  });

  it('rejects repeated normalized names within a selection and against saved rows on append', async () => {
    const first = new File(['>H\nACDE'], 'Candidate.FASTA');
    const sameName = new File(['>A\nKL'], ' candidate.fa');
    await expect(readBatchFasta([first, sameName], [], 'replace')).rejects.toMatchObject({ moleculeName: 'candidate' });
    await expect(readBatchFasta([first], ['CANDIDATE'], 'append')).rejects.toMatchObject({ moleculeName: 'Candidate' });
    const composed = new File(['>A\nKL'], 'Café.fa');
    await expect(readBatchFasta([composed], ['Café'], 'append')).rejects.toMatchObject({ moleculeName: 'Café' });
    await expect(readBatchFasta([sameName], ['Candidate'], 'replace')).resolves.toHaveLength(1);
  });

  it('resubmits only a symmetric half-molecule and retains reannotation evidence', async () => {
    const half = 'H(1)-CH2(2)-CH3(3)';
    const pair = 'H(1:4)-CH2(2)-CH3(3)|H(4:1)-CH2(5)-CH3(6)';
    const molecule = (id: string, abml: string, pending: string[] = []) => ({ id, abml, pending, specificity_note: '' });
    const initial = [molecule('symmetric', half), molecule('heterodimer', 'H(1)-CH2(2)-CH3>(3)'),
      molecule('paired', pair), molecule('count-mismatch', half), molecule('no-fc', 'X(1)')];
    const chain = { name: 'HC', sequence: 'ACDE' };
    const inputs = initial.map(({ id }) => ({ id, chains: id === 'paired' || id === 'count-mismatch'
      ? [chain, { ...chain, name: 'Other' }] : [chain] }));
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ molecules: initial }))
      .mockResolvedValueOnce(Response.json({ molecules: [molecule('symmetric', pair, ['Review assembled pairing'])] }));
    const progress = vi.fn();
    const result = await annotateBatchFasta(inputs, endpoint, true, progress);
    expect(result).toEqual([{ ...initial[0], autoPaired: true, abml: pair, pending: ['Review assembled pairing'] }, ...initial.slice(1)]);
    expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body))).toEqual({
      format: 'csv', text: 'ID,Chain,Sequence\r\n"symmetric","HC","ACDE"\r\n"symmetric","HC (copy 2)","ACDE"',
    });
    expect(progress.mock.calls).toEqual([[5, 5], [5, 6, true], [6, 6, true]]);

    send.mockClear();
    send.mockResolvedValueOnce(Response.json({ molecules: initial }));
    await expect(annotateBatchFasta(inputs, endpoint, false, vi.fn())).resolves.toEqual(initial);
    expect(send).toHaveBeenCalledTimes(1);

    send.mockResolvedValueOnce(Response.json({ molecules: initial }))
      .mockResolvedValueOnce(Response.json({ molecules: [initial[0]] }));
    const kept = await annotateBatchFasta(inputs, endpoint, true, vi.fn());
    expect(kept).toHaveLength(initial.length);
    expect(kept[0]).toMatchObject({ abml: initial[0]!.abml, warnings: [expect.objectContaining({ code: 'auto-pair-failed', message: expect.stringContaining('valid 2-chain structure') })] });
    expect(kept[0]).not.toHaveProperty('autoPaired');
    send.mockResolvedValueOnce(Response.json({ molecules: initial }));
    const controller = new AbortController();
    const stopped = await annotateBatchFasta(inputs, endpoint, true, (_, total) => {
      if (total > initial.length) controller.abort();
    }, controller.signal);
    expect(stopped[0]).toMatchObject({ abml: initial[0]!.abml, warnings: [expect.objectContaining({ code: 'auto-pair-aborted' })] });
  });
});

it.each([true, false])('uses table auto-pair=%s only within an eligible ID, preserving whitespace for the service', async auto => {
  const half = 'H(1)-CH2(2)-CH3(3)';
  const record = (id: string) => ({ id, abml: half, pending: [], specificity_note: '' });
  const limited = { ...record('limited'), domain_metadata: { 2: { subclass: 'IgG2' } } };
  const send = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ molecules: [limited, record('ok')] }))
    .mockResolvedValueOnce(Response.json({ molecules: [{ ...record('ok'), abml: half + '|H(4)-CH2(5)-CH3(6)' }] }));
  const rows = [['limited', 'HC', 'ABX'], ['ok', 'HC', 'AC D\nE']];
  const result = await annotateBatchSequences({ headers, rows }, columns, endpoint, vi.fn(), auto);
  expect(result.map(r => !!r.autoPaired)).toEqual([false, auto]);
  expect(send).toHaveBeenCalledTimes(auto ? 2 : 1);
  if (auto) expect(JSON.parse(String(send.mock.calls[1]?.[1]?.body)).text).not.toContain('limited');
});

it('keeps completed chunks and marks remaining IDs in order when stopped', async () => {
  const rows = Array.from({ length: 130 }, (_, index) => [String(index), 'A', 'ACDE']);
  const send = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response(...rows.slice(0, 128).map(row => row[0]!)));
  const controller = new AbortController();
  const results = await annotateBatchSequences({ headers, rows }, columns, endpoint, () => controller.abort(), false, controller.signal);
  expect(send).toHaveBeenCalledTimes(1);
  expect(results.map(item => item.id)).toEqual(rows.map(row => row[0]));
  expect(results.filter(item => item.unfinished).map(item => item.id)).toEqual(['128', '129']);
  const stopped = await annotateBatchFasta([{ id: 'first', chains: [{ name: 'A', sequence: 'ACDE' }] }], endpoint, true, vi.fn(), controller.signal);
  expect(stopped[0]).toMatchObject({ id: 'first', unfinished: true });
  expect(send).toHaveBeenCalledTimes(1);
});

it('uses the requested language for file and table validation', async () => {
  await expect(readBatchFasta([new File([], 'bad.tsv')], [], 'replace', 'zh')).rejects.toThrow('请选择');
  await expect(annotateBatchSequences({headers,rows:[['id','','AC']]},columns,endpoint,()=>{},false,undefined,'zh')).rejects.toThrow('第 1 行');
});
