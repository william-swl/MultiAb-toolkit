import { normalizeMoleculeName } from '@multiab/core';

export function moleculeFilename(moleculeName: string | undefined, fallback: string, suffix: string): string {
  const stem = normalizeMoleculeName(moleculeName).replace(/[<>:"/\\|?*]/g, '-').replace(/^[. ]+|[. ]+$/g, '');
  const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\s*\.|$)/i;
  const safeStem = reserved.test(stem) ? `_${stem}` : stem;
  return `${safeStem || fallback}${suffix}`;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function printHtml(html: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const printFrame = document.createElement('iframe');
  printFrame.title = 'MultiAb print preview';
  printFrame.style.cssText = 'position:fixed;width:1px;height:1px;bottom:0;left:0;border:0;opacity:0';
  return new Promise((resolve, reject) => {
    let done = false;
    let started = false;
    let timer: number;
    const finish = (error?: unknown) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      printFrame.remove();
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve();
    };
    timer = window.setTimeout(() => finish(new Error('The print preview could not load in time.')), 15_000);
    printFrame.onerror = () => finish(new Error('The print preview could not load.'));
    printFrame.onload = async () => {
      if (done || started) return;
      started = true;
      try {
        const view = printFrame.contentWindow;
        if (!view) throw new Error('The print window is unavailable.');
        await view.document.fonts.ready;
        if (done) return;
        clearTimeout(timer);
        timer = window.setTimeout(() => finish(), 120_000);
        view.addEventListener('afterprint', () => finish(), { once: true });
        view.focus();
        view.print();
        resolve();
      } catch (error) { finish(error); }
    };
    try {
      printFrame.src = url;
      document.body.append(printFrame);
    } catch (error) { finish(error); }
  });
}

export async function diagramPng(svg: string): Promise<Blob> {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(2, 4096 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Browser does not support canvas export');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('PNG export produced no image');
    return png;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportDiagram(svg: string, format: 'svg' | 'png' | 'pdf', moleculeName?: string) {
  if (format === 'pdf') {
    const title = moleculeFilename(moleculeName, 'MultiAb diagram', '').replaceAll('&', '&amp;').replaceAll('<', '&lt;');
    await printHtml(`<!doctype html><html><meta charset="utf-8"><title>${title}</title><style>@page{size:landscape;margin:12mm}html,body{margin:0}svg{display:block;max-width:100%;max-height:160mm;width:auto;height:auto;margin:auto;print-color-adjust:exact}</style>${svg}</html>`);
  } else {
    const blob = format === 'png' ? await diagramPng(svg) : new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    downloadBlob(blob, moleculeFilename(moleculeName, 'multiab', `.${format}`));
  }
}
