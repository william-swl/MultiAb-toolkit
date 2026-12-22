import { expect, test, vi } from 'vitest';
import { flattenRows } from './batch-export';
import { batchArchiveFilename } from '@multiab/core';
test('same name across batches has distinct filenames', () => {
  const row = {
    id: 'same',
    source: 'VH',
    original: 'VH',
    index: 0,
    status: 'pass' as const,
    warnings: [],
    messages: [],
    classificationReviews: [],
    statusReasons: [],
  };
  expect(flattenRows([[row], [row]]).map(r => r.id)).toEqual(['same', 'same-2']);
  expect(new Set(flattenRows([[row], [row]]).map(r => batchArchiveFilename(r, 'fasta'))).size).toBe(2);
});

test('an aborted export never starts a worker or download', async () => {
  const { hydrate, exportRows } = await import('./batch-export');
  const { sequenceImportText } = await import('./sequence-import-language');
  const signal = AbortSignal.abort();
  await expect(hydrate([], signal)).rejects.toMatchObject({ name: 'AbortError' });
  for (const kind of ['bdUnique', 'batchAllPdfs', 'batchSummaryXlsx'] as const)
    await expect(exportRows(kind, [], sequenceImportText('zh'), () => {}, signal)).rejects.toMatchObject({ name: 'AbortError' });
});

test('manifest strips inline records and internal notes and never echoes invalid drafts',async()=>{
 const {batchManifest}=await import('@multiab/core');
 const base={id:'m',index:0,source:'VH(1)[NOTE:tag=x;@MultiAb:test]\nASEQ(1)=AC;',original:'',status:'pass' as const,messages:[],warnings:[]};
 const csv=batchManifest([base,{...base,id:'bad',status:'error'}]);
 expect(csv).toContain('VH(1)[NOTE:tag=x]');
 expect(csv).toContain('"bad","error",""');
 expect(csv).not.toMatch(/ASEQ|@MultiAb/);
});

test('FASTA export rejects empty, failed and skipped selections before generating files', async () => {
  const { exportRows } = await import('./batch-export');
  const { sequenceImportText } = await import('./sequence-import-language');
  const t = sequenceImportText('en');
  const row = {id:'m',index:0,source:'VH(1)',original:'VH(1)',messages:[],warnings:[],classificationReviews:[],statusReasons:[]};
  for (const rows of [[], [{...row,status:'error' as const}], [{...row,status:'pass' as const,skipped:true}]])
    await expect(exportRows('bdUnique', rows, t, () => {})).rejects.toThrow(t('batchNoDiagram'));
});

test('export filenames use the local date and time without colons', async () => {
  const { localStamp } = await import('./batch-export');
  expect(localStamp(new Date(2026, 0, 2, 23, 59, 7))).toBe('2026-01-02-235907');
  expect(localStamp(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31-000100');
});

test('FASTA export skips molecules with unresolved chain segments and stamps the archive with local time', async () => {
  const saved: { blob: Blob; name: string }[] = [];
  vi.doMock('./export', () => ({ downloadBlob: (blob: Blob, name: string) => saved.push({ blob, name }) }));
  vi.resetModules();
  const { exportRows } = await import('./batch-export');
  const { sequenceImportText } = await import('./sequence-import-language');
  const base = { index: 0, status: 'pass' as const, messages: [], warnings: [], classificationReviews: [], statusReasons: [], svg: '<svg/>' };
  const rows = [
    { ...base, id: 'whole', source: 'VHH.a(1)', original: 'VHH.a(1)', sequences: [{ kind: 'ASEQ' as const, id: 1, value: 'ACDE' }] },
    { ...base, index: 1, id: 'gap', source: 'VHH.a(1)|X(2)', original: 'VHH.a(1)|X(2)', sequences: [{ kind: 'ASEQ' as const, id: 1, value: 'ACDE' }] },
  ];
  const now = new Date(2026, 11, 21, 9, 30, 5);
  expect(await exportRows('bdUnique', rows, sequenceImportText('en'), () => {}, undefined, now)).toBe(1);
  expect(saved.map(({ name }) => name)).toEqual(['multiab-fasta-2026-12-21-093005.zip']);
  const text = new TextDecoder().decode(await saved[0]!.blob.arrayBuffer());
  expect(text).toContain('1-whole.fasta');
  expect(text).not.toContain('2-gap.fasta');
  vi.doUnmock('./export');
});
