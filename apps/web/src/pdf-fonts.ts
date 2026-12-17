import type { jsPDF } from 'jspdf';

export const usesPdfUnicode = (text: string): boolean =>
  /[^\u0000-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/u.test(text);
const needsChinese = (text: string) => /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u.test(text);
export function diagramFace(text: string, weight: number, italic: boolean) {
  const family = needsChinese(text) ? 'NotoSansSC' : 'DiagramSans';
  return family + '-' + (weight < 600 ? 'Regular' : italic && family === 'DiagramSans' ? 'BoldItalic' : 'Bold');
}
export function pdfFamily(text: string) {
  return usesPdfUnicode(text) ? diagramFace(text, 400, false).split('-')[0]! : 'helvetica';
}
const fontUrls: Record<string, URL> = {
  'DiagramSans-Bold.ttf.gzip': new URL('./fonts/DiagramSans-Bold.ttf.gzip', import.meta.url),
  'DiagramSans-Bold.woff2': new URL('./fonts/DiagramSans-Bold.woff2', import.meta.url),
  'DiagramSans-BoldItalic.ttf.gzip': new URL('./fonts/DiagramSans-BoldItalic.ttf.gzip', import.meta.url),
  'DiagramSans-BoldItalic.woff2': new URL('./fonts/DiagramSans-BoldItalic.woff2', import.meta.url),
  'DiagramSans-Regular.ttf.gzip': new URL('./fonts/DiagramSans-Regular.ttf.gzip', import.meta.url),
  'DiagramSans-Regular.woff2': new URL('./fonts/DiagramSans-Regular.woff2', import.meta.url),
  'NotoSansSC-Bold.ttf.gzip': new URL('./fonts/NotoSansSC-Bold.ttf.gzip', import.meta.url),
  'NotoSansSC-Bold.woff2': new URL('./fonts/NotoSansSC-Bold.woff2', import.meta.url),
  'NotoSansSC-Regular.ttf.gzip': new URL('./fonts/NotoSansSC-Regular.ttf.gzip', import.meta.url),
  'NotoSansSC-Regular.woff2': new URL('./fonts/NotoSansSC-Regular.woff2', import.meta.url),
};
const cache = new Map<string, Promise<string>>();
export function fontData(face: string, web = false): Promise<string> {
  const key = face + (web ? '.woff2' : '.ttf.gzip');
  let job = cache.get(key);
  if (!job) {
    job = (async () => {
      const url = fontUrls[key]!;
      const response = await fetch(url);
      if (!response.ok || !response.body) throw Error('Could not load ' + key);
      const blob = web
        ? await response.blob()
        : await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).blob();
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]!);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    })().catch(error => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, job);
  }
  return job;
}
async function register(doc: jsPDF, face: string) {
  const [family, style] = face.split('-') as [string, string];
  const kind = style === 'Regular' ? 'normal' : style.toLowerCase();
  if (doc.getFontList()[family]?.includes(kind)) return;
  const file = face + '.ttf';
  doc.addFileToVFS(file, await fontData(face));
  doc.addFont(file, family, kind);
}
export async function preparePdfFont(doc: jsPDF, text: string) {
  if (!usesPdfUnicode(text)) return;
  for (const family of ['DiagramSans', ...(needsChinese(text) ? ['NotoSansSC'] : [])])
    for (const style of ['Regular', 'Bold']) await register(doc, family + '-' + style);
}
export async function preparePdfSvg(doc: jsPDF, element: SVGElement) {
  const nodes=element.querySelectorAll('text');
  if(!nodes.length)return;
  await register(doc, 'DiagramSans-Regular');
  element.setAttribute('font-family', 'DiagramSans');
  for (const node of nodes) {
    const weight = node.getAttribute('font-weight');
    const face = diagramFace(
      node.textContent ?? '',
      weight === 'bold' ? 700 : Number(weight),
      node.getAttribute('font-style') === 'italic'
    );
    await register(doc, face);
    node.setAttribute('font-family', face.split('-')[0]!);
    node.setAttribute('font-weight', face.endsWith('Regular') ? 'normal' : 'bold');
    node.setAttribute('font-style', face.endsWith('Italic') ? 'italic' : 'normal');
  }
}
