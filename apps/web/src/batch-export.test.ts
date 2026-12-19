import { expect, test } from 'vitest';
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
  expect(new Set(flattenRows([[row], [row]]).map(r => batchArchiveFilename(r, 'png'))).size).toBe(2);
});

test('an aborted export never starts a worker or download', async () => {
  const { hydrate, exportRows } = await import('./batch-export');
  const { sequenceImportText } = await import('./sequence-import-language');
  const signal = AbortSignal.abort();
  await expect(hydrate([], signal)).rejects.toMatchObject({ name: 'AbortError' });
  await expect(exportRows('batchResultsCsv', [], sequenceImportText('zh'), () => {}, signal)).rejects.toMatchObject({ name: 'AbortError' });
});

test('manifest strips inline records and internal notes and never echoes invalid drafts',async()=>{
 const {batchManifest}=await import('@multiab/core');
 const base={id:'m',index:0,source:'VH(1)[NOTE:tag=x;@MultiAb:test]\nASEQ(1)=AC;',original:'',status:'pass' as const,messages:[],warnings:[]};
 const csv=batchManifest([base,{...base,id:'bad',status:'error'}]);
 expect(csv).toContain('VH(1)[NOTE:tag=x]');
 expect(csv).toContain('"bad","error",""');
 expect(csv).not.toMatch(/ASEQ|@MultiAb/);
});

test('bundle rejects empty, failed and skipped selections before generating files', async () => {
  const { exportRows } = await import('./batch-export');
  const { sequenceImportText } = await import('./sequence-import-language');
  const t = sequenceImportText('en');
  const row = {id:'m',index:0,source:'VH(1)',original:'VH(1)',messages:[],warnings:[],classificationReviews:[],statusReasons:[]};
  for (const rows of [[], [{...row,status:'error' as const}], [{...row,status:'pass' as const,skipped:true}]])
    await expect(exportRows('batchBundleZip', rows, t, () => {})).rejects.toThrow(t('batchNoDiagram'));
});
