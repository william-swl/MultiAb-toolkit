import { diagramFace, fontData } from './pdf-fonts';
import { normalizeMoleculeName } from '@multiab/core';

export function moleculeFilename(moleculeName: string | undefined, fallback: string, suffix: string): string {
  const stem = normalizeMoleculeName(moleculeName)
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/^[. ]+|[. ]+$/g, '');
  const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\s*\.|$)/i;
  const safeStem = reserved.test(stem) ? `_${stem}` : stem;
  return `${safeStem || fallback}${suffix}`;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  try { link.click(); } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}

const styles = new Map<string, Promise<Blob>>();
function styleFor(face: string) {
  let style = styles.get(face);
  if (!style) {
    style = fontData(face, true)
      .then(
        data =>
          new Blob([
            '@font-face{font-family:' +
              face.split('-')[0] +
              ';font-weight:' +
              (face.endsWith('Regular') ? 400 : 700) +
              ';font-style:' +
              (face.endsWith('Italic') ? 'italic' : 'normal') +
              ';src:url(data:font/woff2;base64,',
            data,
            ') format("woff2")}',
          ])
      )
      .catch(error => {
        styles.delete(face);
        throw error;
      });
    styles.set(face, style);
  }
  return style;
}
export async function diagramBlob(svg: string) {
  const faces = new Set<string>();
  if (svg.includes('<text')) {
    const xml = new DOMParser().parseFromString(svg, 'image/svg+xml');
    for (const text of xml.querySelectorAll('text')) {
      const weight = Number(text.getAttribute('font-weight'));
      const italic = text.getAttribute('font-style') === 'italic';
      faces.add(diagramFace('', weight, italic));
      faces.add(diagramFace(text.textContent ?? '', weight, italic));
    }
  }
  const end = svg.indexOf('>') + 1;
  const css = await Promise.all([...faces].map(styleFor));
  return new Blob([svg.slice(0, end), '<style>', ...css, '</style>', svg.slice(end)], {
    type: 'image/svg+xml;charset=utf-8',
  });
}
export async function diagramPng(svg: string, maxSize = 4096): Promise<Blob> {
  const blob = await diagramBlob(svg);
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(2, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Browser does not support canvas export');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('PNG export produced no image');
    return png;
  } finally {
    URL.revokeObjectURL(url);
  }
}
