import { afterEach, describe, expect, it, vi } from 'vitest';
import { annotateBatchSequences, sequenceBatchColumns } from './batch-sequences';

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
