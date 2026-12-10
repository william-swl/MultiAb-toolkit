import { expect, test } from 'vitest';
import { usesPdfUnicode } from './pdf-fonts';

// Regression for d6a4bfe: any non-ASCII character used to trigger the embedded CJK font download.
// docs/stage-4-acceptance.md: the font is fetched only for characters the standard PDF fonts cannot show.
test.each(['Plain ID 42', 'Café · Müller ±5 µg', 'Range 1–2 — “quoted” ‘single’ • item…'])(
  'keeps Latin-1 text and common punctuation on the standard fonts: %s', (text) => {
    expect(usesPdfUnicode(text)).toBe(false);
  });

test.each(['抗体 A', 'κ light chain'])('needs the Unicode font for %s', (text) => {
  expect(usesPdfUnicode(text)).toBe(true);
});
