import { renderBatchRow } from '@multiab/core';
import { expect, test, vi } from 'vitest';
import { batchRowPdfFilename } from './chain-sequence-report';
import { diagramKey, reportNotes } from './batch-pdf';

// svg2pdf.js patches jsPDF for browsers and needs a DOM at import time; the cache key does not use it.
vi.mock('svg2pdf.js', () => ({}));

// Regression for d6a4bfe: the row ID in the SVG root label and title made identical structures miss the PDF diagram cache.
// docs/stage-4-acceptance.md: identical structures reuse the render cache across rows with different IDs.
test('identical structures in rows with different IDs share one PDF diagram cache key', () => {
  const svg = (id: string, source: string): string => {
    const markup = renderBatchRow({ index: 0, id, source, original: source }).svg;
    if (!markup) throw new Error(`Expected a diagram for ${id}`);
    return markup;
  };
  const first = svg('Row A', 'VH-CH1|VL-CL');
  const second = svg('Another row', 'VH-CH1|VL-CL');
  expect(first).not.toBe(second);
  expect(diagramKey(first)).toBe(diagramKey(second));
  expect(diagramKey(svg('Row A', 'VHH'))).not.toBe(diagramKey(first));
});

test('names batch sequence PDFs after the current molecule, preserving Unicode and safe file names', () => {
  expect(batchRowPdfFilename({ id: 'Original', moleculeName: '候选 A/B' })).toBe('候选 A-B.pdf');
  expect(batchRowPdfFilename({ id: 'Latest' })).toBe('Latest.pdf');
  expect(batchRowPdfFilename({ id: 'CON' })).toBe('_CON.pdf');
});

test('keeps all engineering information separate from warnings without a code whitelist', () => {
  expect(reportNotes({ warnings: ['Review pairing', 'Review pairing'], information: ['[NEW] Verify evidence', '[NEW] Verify evidence'] }))
    .toEqual('Warnings\nReview pairing\n\nEngineering information\n[NEW] Verify evidence');
});
