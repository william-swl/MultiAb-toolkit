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
  expect(new Set(flattenRows([[row], [row]]).map(r => batchArchiveFilename(r, 'png'))).size).toBe(2);
});
