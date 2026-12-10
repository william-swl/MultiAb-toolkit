import { renderBatchRow } from '@multiab/core';
import { expect, test, vi } from 'vitest';
import { diagramKey } from './batch-pdf';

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
