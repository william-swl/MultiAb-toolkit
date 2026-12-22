import { expect, test } from 'vitest';
import { batchRowPdfStructure } from './chain-sequence-report';
import type { BatchDisplayRow } from './batch-worker';

test('Collection PDF labels override the saved row only for this export and fall back per domain', () => {
  const source = 'VHH.a(1)[ANTI:IL17]|VHH.b(2)[ANTI:IL1b]|VHH.c(3)';
  const row: BatchDisplayRow = { source, original: source, id: 'targets', index: 0, status: 'pass', svg: '<svg/>',
    warnings: [], messages: [], classificationReviews: [], statusReasons: [], specificityDisplay: 'antigen' };
  const saved = batchRowPdfStructure(row).formatSvg!;
  expect(saved).toContain('data-specificity-antigen="IL17"');
  expect(saved).toContain('data-specificity-antigen="IL1b"');
  expect(saved).toContain('>.c</text>');
  const codes = batchRowPdfStructure(row, 'code').formatSvg!;
  expect(codes).toContain('>.a</text>');
  expect(codes).toContain('>.b</text>');
  expect(codes).not.toContain('data-specificity-antigen');
  expect(batchRowPdfStructure({ ...row, specificityDisplay: 'code' }, 'antigen').formatSvg).toBe(saved);
  expect(row.specificityDisplay).toBe('antigen');
});
