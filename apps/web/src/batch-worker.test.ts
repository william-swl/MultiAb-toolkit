import { afterEach, expect, test, vi } from 'vitest';
import type { BatchReply, BatchRequest } from './batch-worker';

afterEach(() => vi.unstubAllGlobals());

test('preserves informational notes and row status through sequence import, edits and CSV export', async () => {
  const worker = new EventTarget();
  const replies: BatchReply[] = [];
  vi.stubGlobal('self', Object.assign(worker, { postMessage: (reply: BatchReply) => replies.push(reply) }));
  const molecules = ['clean', 'review', 'invalid'].map(id => ({
    id, abml: id === 'invalid' ? 'BROKEN' : 'VHH.a(1)', pending: id === 'review' ? ['Check pairing'] : [],
    specificity_note: 'Specificity unconfirmed.',
  }));
  vi.stubGlobal('fetch', async () => Response.json({ molecules }));
  await import('./batch-worker');
  async function send(data: BatchRequest) {
    replies.length = 0;
    worker.dispatchEvent(new MessageEvent('message', { data }));
    await vi.waitFor(() => expect(replies.at(-1)?.kind).toBe('done'));
  }
  await send({ kind: 'annotate', table: { headers: ['ID', 'Chain', 'Sequence'], rows: molecules.map(m => [m.id, 'A', 'ACDE']) },
    columns: [0, 1, 2], endpoint: 'http://localhost:8274/v1/annotate' });
  const reply = replies.find(r => r.kind === 'rows');
  expect(reply?.rows.map(r => r.status)).toEqual(['pass', 'warning', 'error']);
  for (const row of reply!.rows) {
    await send({ kind: 'edit', row, pins: {} });
    const edited = replies.find(r => r.kind === 'edited')?.row;
    expect(edited?.status).toBe(row.status);
    expect(edited?.messages).toContain('Sequence import: Specificity unconfirmed.');
  }
  await send({ kind: 'export', format: 'csv' });
  const csv = replies.find(r => r.kind === 'exported')?.content;
  for (const row of reply!.rows) expect(csv).toContain(`"${row.id}","${row.status}"`);
  expect(csv).toContain('Check pairing');
  expect(csv).toContain('Specificity unconfirmed.');
  const editedInput = { ...reply!.rows[1]!, source: 'VHH.b(1)' };
  await send({ kind: 'edit', row: editedInput, pins: {} });
  const edited = replies.find(r => r.kind === 'edited')?.row;
  expect(edited?.status).toBe('pass');
  expect(edited?.sequenceNotes).toBeUndefined();
});
