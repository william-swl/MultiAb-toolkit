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
import { uniqueId } from './batch-design-state';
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
export const flattenRows = (groups: BatchDisplayRow[][]) => {
  const used = new Set<string>();
  return groups.flat().map((row, index) => ({ ...row, index, id: uniqueId(used, row.id) }));
};
export async function hydrate(rows: BatchDisplayRow[], signal?: AbortSignal): Promise<BatchDisplayRow[]> {
  signal?.throwIfAborted();
  if (!rows.some(r => !r.svg && !r.skipped && r.status !== 'error' && r.status !== 'unfinished')) return Promise.resolve(rows);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./batch-worker.ts', import.meta.url), { type: 'module' });
    const stop = () => { worker.terminate(); reject(signal?.reason); };
    signal?.addEventListener('abort', stop, { once: true });
    worker.onerror = e => {
      signal?.removeEventListener('abort', stop);
      worker.terminate();
      reject(Error(e.message));
    };
    worker.onmessage = ({ data }) => {
      signal?.removeEventListener('abort', stop);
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
  progress: (n: number) => void,
  signal?: AbortSignal
) {
  signal?.throwIfAborted();
  function save(blob: Blob, filename: string) {
    signal?.throwIfAborted();
    progress(rows.length);
    downloadBlob(blob, filename);
  }
  progress(0);
  switch (kind) {
    case 'batchResultsCsv':
      return save(
        new Blob([batchResultsCsv(rows, { includeSequences })], { type: 'text/csv;charset=utf-8' }),
        'multiab-results.csv'
      );
    case 'batchAllPdfs':
      return save(await batchSequencePdfZip(rows, progress, t, signal), 'multiab-chain-reports.zip');
    case 'batchSummaryPdf':
      return save(await (await import('./batch-pdf')).batchPdf(rows, progress, signal), 'multiab-batch.pdf');
    case 'batchAbmlZip':
      return save(
        await storeZip(
          batchAbmlFiles(
            rows.filter(r => !r.skipped),
            { includeSequences }
          ).map(({ name, text }) => ({ name, data: new Blob([text]) })), signal, progress
        ),
        'multiab-abml.zip'
      );
  }
  const png = kind === 'batchPngZip';
  const files = [];
  for (const r of rows) {
    if (r.index % 12 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    if (!r.svg) { progress(r.index + 1); continue; }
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
  save(await storeZip(files, signal), png ? 'multiab-png.zip' : 'multiab-fasta.zip');
}
