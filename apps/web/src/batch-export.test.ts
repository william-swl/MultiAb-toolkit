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
  await expect(exportRows('batchResultsCsv', [], false, sequenceImportText('zh'), () => {}, signal)).rejects.toMatchObject({ name: 'AbortError' });
});
