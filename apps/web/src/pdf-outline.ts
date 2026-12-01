import type { jsPDF } from 'jspdf';

export interface PdfBookmark {
  readonly title: string;
  readonly page: number;
  readonly top: number;
  readonly children: PdfBookmark[];
}

type PdfObjectWriter = jsPDF['internal'] & {
  newObjectDeferred(): number;
  newObjectDeferredBegin(id: number, writeHeader: boolean): number;
  write(value: string): void;
};

function pdfTitle(title: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < title.length; i++) hex += title.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${hex}>`;
}

/** jsPDF's built-in outline only targets page tops. Write explicit XYZ destinations for section headings. */
export function addPdfOutline(doc: jsPDF, bookmarks: readonly PdfBookmark[]): void {
  if (!bookmarks.length) return;
  const pdf = doc.internal as PdfObjectWriter;
  let root: number;
  const ref = (id: number): string => `${id} 0 R`;
  const ends = (ids: readonly number[]): string => `/First ${ref(ids[0]!)} /Last ${ref(ids[ids.length - 1]!)}`;
  function write(id: number, dictionary: string): void {
    pdf.newObjectDeferredBegin(id, true);
    pdf.write(`<< ${dictionary} >>\nendobj`);
  }
  function writeChildren(parent: number, items: readonly PdfBookmark[], ids: readonly number[]): number {
    let count = items.length;
    for (const [index, item] of items.entries()) {
      const id = ids[index]!;
      const children = item.children.map(() => pdf.newObjectDeferred());
      const descendantCount = writeChildren(id, item.children, children);
      const page = doc.getPageInfo(item.page).objId;
      const previous = index ? `/Prev ${ref(ids[index - 1]!)}` : '';
      const next = index + 1 < ids.length ? `/Next ${ref(ids[index + 1]!)}` : '';
      const descendants = descendantCount ? `${ends(children)} /Count ${descendantCount}` : '';
      write(id, `/Title ${pdfTitle(item.title)} /Parent ${ref(parent)} ${previous} ${next} ${descendants} /Dest [${ref(page)} /XYZ 0 ${item.top.toFixed(2)} null]`);
      count += descendantCount;
    }
    return count;
  }
  pdf.events.subscribe('postPutResources', () => {
    root = pdf.newObjectDeferred();
    const ids = bookmarks.map(() => pdf.newObjectDeferred());
    const count = writeChildren(root, bookmarks, ids);
    write(root, `/Type /Outlines ${ends(ids)} /Count ${count}`);
  });
  pdf.events.subscribe('putCatalog', () => pdf.write(`/Outlines ${ref(root)}`));
}
