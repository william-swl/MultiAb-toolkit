export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function printHtml(html: string) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const printFrame = document.createElement('iframe');
  printFrame.title = 'MultiAb print preview';
  printFrame.style.cssText = 'position:fixed;width:1px;height:1px;bottom:0;left:0;border:0;opacity:0';
  printFrame.onload = async () => {
    const view = printFrame.contentWindow;
    if (!view) return;
    await view.document.fonts.ready;
    view.addEventListener('afterprint', () => {
      printFrame.remove();
      URL.revokeObjectURL(url);
    }, { once: true });
    view.focus();
    view.print();
  };
  printFrame.src = url;
  document.body.append(printFrame);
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

export async function exportDiagram(svg: string, format: 'svg' | 'png' | 'pdf') {
  if (format === 'pdf') {
    printHtml(`<!doctype html><html><meta charset="utf-8"><title>MultiAb diagram</title><style>@page{size:landscape;margin:12mm}html,body{margin:0}svg{display:block;max-width:100%;max-height:160mm;width:auto;height:auto;margin:auto;print-color-adjust:exact}</style>${svg}</html>`);
  } else {
    const blob = format === 'png' ? await diagramPng(svg) : new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    downloadBlob(blob, `multiab.${format}`);
  }
}
