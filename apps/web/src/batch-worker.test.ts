import { afterEach, expect, test, vi } from 'vitest';
import type { BatchReply, BatchRequest } from './batch-worker';

afterEach(() => vi.unstubAllGlobals());

// docs/stage-5-status.md#batch-状态与导出
test('exports actionable sequence reviews and drops routine notes from row status and CSV', async () => {
  const worker = new EventTarget();
  const replies: BatchReply[] = [];
  vi.stubGlobal('self', Object.assign(worker, { postMessage: (reply: BatchReply) => replies.push(reply) }));
  const molecules = ['clean', 'review', 'damaged', 'invalid'].map(id => ({
    id, abml: id === 'invalid' ? 'BROKEN' : 'VHH.a(1)', pending: ['Stoichiometry is not inferred; each input record represents one chain.',
      'Tentative Fab pairing: heavy / light.', 'heavy: CH3 EU substitutions relative to reference: T366W.',
      ...(id === 'review' ? ['Check pairing'] : [])],
    specificity_note: 'Specificity unconfirmed.',
    ...(id === 'damaged' ? { domain_annotations: [
      { domain_id: 1, domain_type: 'VHH' }, { domain_id: 7, domain_type: 'CL', eu: {} },
      { domain_id: 8, domain_type: 'H' }, { domain_id: 8, domain_type: 'H' }, {},
    ] } : {}),
  }));
  vi.stubGlobal('fetch', async () => Response.json({ molecules }));
  await import('./batch-worker');
  async function send(data: BatchRequest) {
    replies.length = 0;
    worker.dispatchEvent(new MessageEvent('message', { data }));
    await vi.waitFor(() => expect(replies.at(-1)?.kind).toBe('done'));
  }
  await send({ kind: 'annotate', table: { headers: ['ID', 'Chain', 'Sequence'], rows: molecules.map(m => [m.id, 'A', 'ACDE']) },
    columns: [0, 1, 2], endpoint: 'http://localhost:8274/v1/annotate', language: 'zh' });
  const reply = replies.find(r => r.kind === 'rows');
  await send({kind:"hydrate",rows:reply!.rows});
  expect(replies.find(r=>r.kind==="rows")?.rows[0]?.svg).toBeTruthy();
  expect(reply?.rows.map(r => r.status)).toEqual(['pass', 'warning', 'warning', 'error']);
  const numberingMessages = ['部分域编号不可用。域记录损坏（ID 7）。', '部分域编号不可用。域记录冲突（ID 8）。', '部分域编号不可用。第 5 条记录损坏。'];
  expect(reply?.rows[2]?.domainAnnotations).toEqual([{ domain_id: 1, domain_type: 'VHH' }]);
  for (const row of reply!.rows) {
    await send({ kind: 'edit', row, pins: {}, domainAnnotations: row.domainAnnotations, annotations: row.annotations });
    const edited = replies.find(r => r.kind === 'edited')?.row;
    expect(edited?.status).toBe(row.status);
    expect(edited?.messages.join('\n')).not.toMatch(/Specificity unconfirmed|Stoichiometry|Tentative Fab pairing|EU substitutions/);
    if (row.id === 'damaged') expect(edited?.messages).toEqual(expect.arrayContaining(numberingMessages));
  }
  await send({ kind: 'export', format: 'csv' });
  const csv = replies.find(r => r.kind === 'exported')?.content;
  for (const row of reply!.rows) expect(csv).toContain(`"${row.id}","${row.status}"`);
  expect(csv).toContain('Check pairing');
  expect(csv).not.toMatch(/Specificity unconfirmed|Stoichiometry|Tentative Fab pairing|EU substitutions/);
  for (const message of numberingMessages) expect(csv).toContain(message);
  const editedInput = { ...reply!.rows[1]!, source: 'VHH.b(1)' };
  await send({ kind: 'edit', row: editedInput, pins: {} });
  const edited = replies.find(r => r.kind === 'edited')?.row;
  expect(edited?.status).toBe('pass');
  expect(edited?.messages).not.toContain('Sequence import: Check pairing');
  expect(edited?.statusReasons).toEqual([]);
});

// docs/antibody-engineering-qa.md#vhvhh-分类与复核
test('clears resolved VH/VHH warnings from current Batch diagnostics and CSV', async () => {
  vi.resetModules();
  const worker = new EventTarget();
  const replies: BatchReply[] = [];
  vi.stubGlobal('self', Object.assign(worker, { postMessage: (reply: BatchReply) => replies.push(reply) }));
  const structure = 'VHH.b(1)|VHH.b(2)|VH.c(3)-CH1(4)';
  const domain_sequences = { '1': 'ACDE', '2': 'ACDE', '3': 'FGHI' };
  const map = {
    scheme: 'IMGT', aseq_sha256: 'f50b9a1db8767fb7cdc8b89cf1a78c9fac1e0e2d5bb5367aeec14709396d5c5e',
    source: 'ANARCI', source_version: 'test', unnumbered: 3,
    residues: [{ domain_position: 1, position: 1, insertion: '', observed: 'A' }],
  };
  const evidence = [1, 2].map(domain_id => ({
    domain_id, domain_type: 'VHH', classification_review: { current: 'VHH', alternate: 'VH', rule: 'topology' },
    variable_numbering: [map],
  }));
  const junction = { domain_id: 3, domain_type: 'VH', classification_review: { current: 'VH', alternate: 'VHH', rule: 'constant_junction' } };
  const pending = ['Initial stoichiometry note', 'Initial topology message', 'Initial junction message'];
  vi.stubGlobal('fetch', async () => Response.json({ molecules: [{
    id: 'Review', abml: structure, domain_sequences, pending, specificity_note: 'Specificity unconfirmed.',
    domain_annotations: [...evidence, junction],
    warnings: [
      { code: 'vhh_classification', message: pending[1], domain_ids: [1, 2] },
      { code: 'vhh_classification', message: pending[2], domain_ids: [3] },
    ],
  }] }));
  await import('./batch-worker');
  async function send(data: BatchRequest) {
    replies.length = 0;
    worker.dispatchEvent(new MessageEvent('message', { data }));
    await vi.waitFor(() => expect(replies.at(-1)?.kind).toBe('done'));
  }
  await send({ kind: 'annotate', table: { headers: ['ID', 'Chain', 'Sequence'], rows: [['Review', 'A', 'ACDE']] },
    columns: [0, 1, 2], endpoint: 'http://localhost:8274/v1/annotate', language: 'en' });
  const initial = replies.find(reply => reply.kind === 'rows')!.rows[0]!;
  expect(initial.status).toBe('warning');
  expect(initial.warnings).toEqual(['Review VH/VHH classification']);
  expect(initial.classificationReviews.map(group => group.domainIds)).toEqual([[1, 2], [3]]);
  await send({ kind: 'reclassifyVhh', index: 0, domainId: 1, action: 'switch' });
  const switched = replies.find(reply => reply.kind === 'edited')!.row;
  expect(switched.status).toBe('warning');
  expect(switched.warnings).toEqual(['Review VH/VHH classification']);
  expect(switched.classificationReviews.map(group => group.domainIds)).toEqual([[3]]);
  expect(switched.source).toBe('VH.b(1)|VH.b(2)|VH.c(3)-CH1(4)');
  expect(switched.sequences).toEqual([
    { kind: 'ASEQ', id: 1, value: 'ACDE' },
    { kind: 'ASEQ', id: 2, value: 'ACDE' },
    { kind: 'ASEQ', id: 3, value: 'FGHI' },
  ]);
  expect(switched.domainAnnotations?.slice(0, 2)).toEqual([1, 2].map(domain_id => ({
    domain_id, domain_type: 'VH', variable_numbering: [map],
  })));
  expect(switched.svg).not.toBe(initial.svg);
  await send({ kind: 'reclassifyVhh', index: 0, domainId: 3, action: 'keep' });
  const kept = replies.find(reply => reply.kind === 'edited')!.row;
  expect(kept).toMatchObject({ status: 'pass', source: switched.source, classificationReviews: [], statusReasons: [] });
  await send({ kind: 'export', format: 'csv' });
  const csv = replies.find(reply => reply.kind === 'exported')!.content;
  expect(csv).toContain('"Review","pass"');
  for (const note of [...pending, 'Review VH/VHH classification']) expect(csv).not.toContain(note);
  await send({ kind: 'edit', row: initial, pins: {}, sequences: initial.sequences, domainAnnotations: initial.domainAnnotations });
  expect(replies.find(reply => reply.kind === 'edited')?.row).toMatchObject({ status: 'warning' });
});

// .specs/feature-map.md#批量预览及导出
test('commits FASTA replace and append atomically and exports the latest renamed and edited rows', async () => {
  vi.resetModules();
  const worker = new EventTarget();
  const replies: BatchReply[] = [];
  vi.stubGlobal('self', Object.assign(worker, { postMessage: (reply: BatchReply) => replies.push(reply) }));
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const { text } = JSON.parse(String(init.body));
    const data = String(text).split('\r\n').slice(1);
    const id = JSON.parse(data[0]!.split(',')[0]!) as string;
    const abml = data.length === 1 ? 'H(1)-CH2(2)-CH3(3)' : 'H(1:4)-CH2(2)-CH3(3)|H(4:1)-CH2(5)-CH3(6)';
    return Response.json({ molecules: [{ id, abml, pending: [], specificity_note: 'Review specificity.' }] });
  });
  vi.stubGlobal('fetch', fetch);
  await import('./batch-worker');

  async function send(data: BatchRequest, end: 'done' | 'error' = 'done') {
    replies.length = 0;
    worker.dispatchEvent(new MessageEvent('message', { data }));
    await vi.waitFor(() => expect(replies.at(-1)?.kind).toBe(end));
  }

  const input = {
    kind: 'fasta', files: [new File(['>HC\nACDE'], 'Batch.fasta')], mode: 'replace', autoPair: true,
    endpoint: 'http://localhost:8274/v1/annotate', language: 'en',
  } as const;
  await send({ ...input, files: [...input.files] });
  expect(replies.find(reply => reply.kind === 'fastaRows')?.rows[0]).toMatchObject({ id: 'Batch', index: 0, autoPaired: true,
    annotationEndpoint: input.endpoint, summary: { chainCount: 2 } });
  expect(fetch).toHaveBeenCalledTimes(2);

  await send({ kind: 'rename', index: 0, name: 'Renamed' });
  const renamed = replies.find(reply => reply.kind === 'edited')!.row;
  expect(renamed).toMatchObject({ id: 'Renamed', moleculeName: 'Renamed', importedId: 'Batch', autoPaired: true });
  expect(renamed.messages).not.toContain('Sequence import: Review specificity.');

  const source = 'X(1)';
  const sequences = [{ kind: 'ASEQ' as const, id: 1, value: 'FGHI' }];
  await send({ kind: 'edit', row: { ...renamed, id: 'Batch', source }, pins: { c0d0: { x: 15, y: 5 } }, sequences, moleculeName: 'Batch' });
  const edited = replies.find(reply => reply.kind === 'edited')?.row;
  expect(edited).toMatchObject({ id: 'Batch', importedId: 'Batch', source, sequences, pins: { c0d0: { x: 15, y: 5 } } });
  expect(edited?.svg).toContain('aria-label="Batch"');
  expect(edited?.svg).not.toContain('<metadata>');

  await send({ ...input, files: [...input.files], mode: 'append', autoPair: false, language: 'zh' }, 'error');
  expect(replies.at(-1)).toMatchObject({ message: expect.stringContaining('“Batch”重名') });
  expect(fetch).toHaveBeenCalledTimes(2);
  await send({ ...input, files: [new File(['>HC\nACDE'], 'Next.fa')], mode: 'append', autoPair: false });
  expect(replies.find(reply => reply.kind === 'fastaRows')?.rows[0]).toMatchObject({ id: 'Next', index: 1, summary: { chainCount: 1 } });

  await send({ ...input, files: [new File(['Invalid'], 'broken.fa')] }, 'error');
  await send({ kind: 'export', format: 'csv' });
  const csv = replies.find(reply => reply.kind === 'exported')?.content;
  expect(csv).toContain('"Batch","pass","X(1)"');
  expect(csv).not.toContain('ASEQ(');
  expect(csv).toContain('"Next"');
  expect(csv).not.toContain('"Renamed"');
});

// .specs/feature-map.md#特异性抗原标注和导出
test('keeps the edited specificity display through Batch rendering, rename and the PDF diagram', async () => {
  vi.resetModules();
  const worker = new EventTarget();
  const replies: BatchReply[] = [];
  vi.stubGlobal('self', Object.assign(worker, { postMessage: (reply: BatchReply) => replies.push(reply) }));
  await import('./batch-worker');
  const { batchRowPdfStructure } = await import('./chain-sequence-report');
  async function send(data: BatchRequest) {
    replies.length = 0;
    worker.dispatchEvent(new MessageEvent('message', { data }));
    await vi.waitFor(() => expect(replies.at(-1)?.kind).toBe('done'));
  }
  const source = 'VHH.a(1)[ANTI:抗原A]';
  await send({ kind: 'render', table: { headers: ['ID', 'AbML'], rows: [['Initial', source]] }, mapping: { id: 0, abml: 1 } });
  const row = replies.find(reply => reply.kind === 'rows')!.rows[0]!;
  expect(row.svg).not.toContain('data-specificity-antigen');
  await send({ kind: 'edit', row, pins: {}, specificityDisplay: 'antigen' });
  await send({ kind: 'rename', index: 0, name: 'Renamed' });
  const renamed = replies.find(reply => reply.kind === 'edited')!.row;
  expect(renamed.specificityDisplay).toBe('antigen');
  expect(renamed.svg).toContain('data-specificity-antigen="抗原A"');
  expect(renamed.svg).not.toContain('<metadata>');
  expect(batchRowPdfStructure(renamed).formatSvg).toContain('data-specificity-antigen="抗原A"');
});

// docs/antibody-engineering-qa.md#导入突变的证据与移除范围
test('Batch edit and rename keep the independently applied hinge separate from combination additions', async () => {
  vi.resetModules();
  const worker = new EventTarget();
  const replies: BatchReply[] = [];
  vi.stubGlobal('self', Object.assign(worker, { postMessage: (reply: BatchReply) => replies.push(structuredClone(reply)) }));
  await import('./batch-worker');
  const { parseAbml, serializeAbml, reviewFcSubclassBatch, planFcMutationAction, extractDomainMetadata, withDomainMetadata } = await import('@multiab/core');
  const text = 'H(1)-CH2(2)-CH3(3)';
  const start = reviewFcSubclassBatch(parseAbml(text).molecule, [0], 'IgG4').molecule;
  const hinge = planFcMutationAction(start, 'S228P').molecule!;
  const edited = planFcMutationAction(hinge, 'IgG4-PE').molecule!;
  async function send(data: BatchRequest) {
    replies.length = 0;
    worker.dispatchEvent(new MessageEvent('message', { data: structuredClone(data) }));
    await vi.waitFor(() => expect(replies.at(-1)?.kind).toBe('done'));
  }
  await send({ kind: 'render', table: { headers: ['ID', 'AbML'], rows: [['A', text]] }, mapping: { id: 0, abml: 1 } });
  const first = replies.find(r => r.kind === 'rows')!.rows[0]!;
  await send({ kind: 'edit', row: { ...first, source: serializeAbml(edited) }, pins: {}, domainMetadata: extractDomainMetadata(edited) });
  await send({ kind: 'rename', index: first.index, name: 'B' });
  const row = replies.find(r => r.kind === 'edited')!.row;
  const reopened = withDomainMetadata(parseAbml(row.source).molecule, row.domainMetadata);
  expect(serializeAbml(planFcMutationAction(reopened, 'IgG4-PE').molecule!)).toBe(serializeAbml(hinge));
});

test('stops an in-flight FASTA job, exports unfinished status and retries in place', async () => {
  vi.resetModules();
  const worker = new EventTarget();
  const replies: BatchReply[] = [];
  vi.stubGlobal('self', Object.assign(worker, { postMessage: (message: BatchReply) => replies.push(message) }));
  let signal: AbortSignal | undefined;
  vi.stubGlobal('fetch', (_: string, options: RequestInit) => new Promise((_, reject) => {
    signal = options.signal!;
    signal.addEventListener('abort', () => reject(signal!.reason), { once: true });
  }));
  await import('./batch-worker');
  const send = (data: BatchRequest) => worker.dispatchEvent(new MessageEvent('message', { data }));
  const fasta = { kind: 'fasta', files: [new File(['>A\nACDE'], 'sample.fa')], mode: 'replace',
    endpoint: 'http://localhost:8274/v1/annotate', language: 'en', autoPair: false } satisfies BatchRequest;
  send(fasta);
  await vi.waitFor(() => expect(signal).toBeDefined());
  send({ kind: 'stop' });
  await vi.waitFor(() => expect(replies.at(-1)?.kind).toBe('done'));
  expect(signal?.aborted).toBe(true);
  expect(replies.find(r => r.kind === 'fastaRows')?.rows).toMatchObject([{ index: 0, id: 'sample', status: 'unfinished' }]);
  const exported = async () => {
    replies.length = 0;
    send({ kind: 'export', format: 'csv' });
    await vi.waitFor(() => expect(replies.at(-1)?.kind).toBe('done'));
    return replies.find(r => r.kind === 'exported')?.content;
  };
  expect(await exported()).toContain('"sample","unfinished"');
  vi.stubGlobal('fetch', async () => Response.json({ molecules: [{ id: 'sample', abml: 'X(1)', pending: [], specificity_note: '' }] }));
  replies.length = 0;
  send({ ...fasta, mode: 'append', retry: true });
  await vi.waitFor(() => expect(replies.at(-1)?.kind).toBe('done'));
  expect(await exported()).toContain('"sample","pass"');
  expect(await exported()).not.toContain('"unfinished"');
});
