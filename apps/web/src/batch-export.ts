import {
  batchAbmlFiles,
  batchArchiveFilename,
  batchResultsCsv,
  assembleChains,
  bindDomainAnnotationsSync,
  withDomainSequences,
  withDomainMetadata,
  parseAbml,
  exportChainsFasta,
  exportUniqueChainsFasta,
  groupChainSequences,
} from '@multiab/core';
import type { BatchDisplayRow } from './batch-worker';
import { batchSequencePdfZip } from './chain-sequence-report';
import { downloadBlob, diagramPng } from './export';
import { storeZip } from './zip';
import type { sequenceImportText } from './sequence-import-language';
export const exportKinds = [
  'bdUnique',
  'bdAllChains',
  'batchAllPdfs',
  'batchSummaryPdf',
  'batchResultsCsv',
  'batchAbmlZip',
  'batchPngZip',
] as const;
export type ExportKind = (typeof exportKinds)[number];
export const flattenRows = (groups: BatchDisplayRow[][]) => groups.flat().map((row, index) => ({ ...row, index }));
export function hydrate(rows: BatchDisplayRow[]): Promise<BatchDisplayRow[]> {
  if (!rows.some(r => !r.svg && !r.skipped && r.status !== 'error' && r.status !== 'unfinished')) return Promise.resolve(rows);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./batch-worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = e => {
      worker.terminate();
      reject(Error(e.message));
    };
    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.kind === 'rows') resolve(data.rows);
      else reject(Error(data.message));
    };
    worker.postMessage({ kind: 'hydrate', rows });
  });
}
export async function exportRows(
  kind: ExportKind,
  rows: BatchDisplayRow[],
  includeSequences: boolean,
  t: ReturnType<typeof sequenceImportText>,
  progress: (n: number) => void
) {
  switch (kind) {
    case 'batchResultsCsv':
      return downloadBlob(
        new Blob([batchResultsCsv(rows, { includeSequences })], { type: 'text/csv;charset=utf-8' }),
        'multiab-results.csv'
      );
    case 'batchAllPdfs':
      return downloadBlob(await batchSequencePdfZip(rows, progress, t), 'multiab-chain-reports.zip');
    case 'batchSummaryPdf':
      return downloadBlob(await (await import('./batch-pdf')).batchPdf(rows, progress), 'multiab-batch.pdf');
    case 'batchAbmlZip':
      return downloadBlob(
        await storeZip(
          batchAbmlFiles(
            rows.filter(r => !r.skipped),
            { includeSequences }
          ).map(({ name, text }) => ({ name, data: new Blob([text]) }))
        ),
        'multiab-abml.zip'
      );
  }
  const png = kind === 'batchPngZip';
  const files = [];
  for (const r of rows) {
    if (!r.svg) continue;
    const name = batchArchiveFilename(r, 'png');
    if (png) files.push({ name, data: await diagramPng(r.svg) });
    else {
      const m = withDomainMetadata(withDomainSequences(parseAbml(r.source).molecule, r.sequences), r.domainMetadata);
      const chains = assembleChains(m, bindDomainAnnotationsSync(m, r.domainAnnotations));
      const text =
        kind === 'bdUnique' ? exportUniqueChainsFasta(groupChainSequences(chains), r.id) : exportChainsFasta(chains, r.id);
      if (text) files.push({ name: name.replace(/\.png$/, '.fasta'), data: new Blob([text]) });
    }
    progress(r.index + 1);
  }
  if (!files.length) throw Error(t('batchNoDiagram'));
  downloadBlob(await storeZip(files), png ? 'multiab-png.zip' : 'multiab-fasta.zip');
}
