import { expect, test } from 'vitest';
import { diagramFace, usesPdfUnicode } from './pdf-fonts';

// Regression for d6a4bfe: any non-ASCII character used to trigger the embedded CJK font download.
// docs/stage-4-acceptance.md: the font is fetched only for characters the standard PDF fonts cannot show.
test.each(['Plain ID 42', 'Café · Müller ±5 µg', 'Range 1–2 — “quoted” ‘single’ • item…'])(
  'keeps Latin-1 text and common punctuation on the standard fonts: %s',
  text => {
    expect(usesPdfUnicode(text)).toBe(false);
  }
);

test.each(['抗体 A', 'κ light chain'])('needs the Unicode font for %s', text => {
  expect(usesPdfUnicode(text)).toBe(true);
});


test('diagram fonts preserve weights and distinguish Greek from Chinese', () => {
  expect(diagramFace('CD3ε κ', 700, false)).toBe('DiagramSans-Bold');
  expect(diagramFace('CD20', 500, false)).toBe('DiagramSans-Regular');
  expect(diagramFace('注释 κ', 600, true)).toBe('NotoSansSC-Bold');
  expect(diagramFace('LS', 700, true)).toBe('DiagramSans-BoldItalic');
});
