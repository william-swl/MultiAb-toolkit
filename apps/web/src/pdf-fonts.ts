import type { jsPDF } from 'jspdf';

export const PDF_UNICODE_FONT = 'NotoSansSC';
const FONT_FILE = 'NotoSansSC.ttf';
let fontData: Promise<string> | undefined;

function loadFont(): Promise<string> {
  fontData ??= (async () => {
    const response = await fetch(new URL('./NotoSansSC.ttf.gzip', import.meta.url));
    if (!response.ok || !response.body) throw new Error('Could not load the PDF font.');
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    const blob = await new Response(stream).blob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.onerror = () => reject(new Error('Could not decode the PDF font.'));
      reader.readAsDataURL(blob);
    });
  })().catch((error: unknown) => { fontData = undefined; throw error; });
  return fontData;
}

export const usesPdfUnicode = (text: string): boolean => /[^\u0000-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/u.test(text);

export async function preparePdfFont(doc: jsPDF, text: string): Promise<void> {
  if (usesPdfUnicode(text) && !doc.getFontList()[PDF_UNICODE_FONT]) {
    doc.addFileToVFS(FONT_FILE, await loadFont());
    doc.addFont(FONT_FILE, PDF_UNICODE_FONT, 'normal');
  }
}

export async function preparePdfSvg(doc: jsPDF, element: SVGElement): Promise<void> {
  element.setAttribute('font-family', 'helvetica');
  for (const node of element.querySelectorAll('text')) {
    if (!usesPdfUnicode(node.textContent ?? '')) continue;
    await preparePdfFont(doc, node.textContent ?? '');
    node.setAttribute('font-family', PDF_UNICODE_FONT);
    node.setAttribute('font-weight', 'normal');
  }
}
