import {
  type SpecificityDisplay,
  batchManifest,
  portableSource,
  batchArchiveFilename,
  assembleChains,
  bindDomainAnnotationsSync,
  withDomainSequences,
  withDomainMetadata,
  parseAbml,
  exportUniqueChainsFasta,
  groupChainSequences,
} from '@multiab/core';
import { uniqueId } from './batch-design-state';
import type { BatchDisplayRow } from './batch-worker';
import { batchSequencePdf } from './chain-sequence-report';
import { downloadBlob } from './export';
import { storeZip } from './zip';
import type { sequenceImportText } from './sequence-import-language';
export const exportKinds = ['bdUnique', 'batchAllPdfs', 'batchSummaryXlsx'] as const;
export type ExportKind = (typeof exportKinds)[number];
/** Local `YYYY-MM-DD-HHmmss` for export filenames (no colons, safe on Windows), matching the local time stamped inside archives. */
export function localStamp(now: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return [now.getFullYear(), two(now.getMonth() + 1), two(now.getDate())].join('-') + '-' + [now.getHours(), now.getMinutes(), now.getSeconds()].map(two).join('');
}
export const flattenRows = (groups: BatchDisplayRow[][]) => {
  const used = new Set<string>();
  return groups.flat().map((row, index) => ({ ...row, index, id: uniqueId(used, row.id) }));
};
export async function hydrate(rows: BatchDisplayRow[], signal?: AbortSignal): Promise<BatchDisplayRow[]> {
  signal?.throwIfAborted();
  if (!rows.some((r) => !r.svg && !r.skipped && r.status !== 'error' && r.status !== 'unfinished'))
    return Promise.resolve(rows);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./batch-worker.ts', import.meta.url), { type: 'module' });
    const stop = () => {
      worker.terminate();
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', stop, { once: true });
    worker.onerror = (e) => {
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
  t: ReturnType<typeof sequenceImportText>,
  progress: (n: number) => void,
  signal?: AbortSignal,
  now: Date = new Date(),
  specificityDisplay?: SpecificityDisplay,
): Promise<number> {
  signal?.throwIfAborted();
  rows = rows.map((r) => ({
    ...r,
    normalized: !r.skipped && ['pass', 'warning'].includes(r.status) ? portableSource(r.source) : '',
  }));
  // FASTA cannot hold unresolved chain segments; those molecules are skipped and counted instead of failing the export.
  let omitted = 0;
  function save(blob: Blob, filename: string) {
    signal?.throwIfAborted();
    progress(rows.length);
    downloadBlob(blob, filename.replace(/(\.[^.]+)$/, `-${localStamp(now)}$1`));
    return omitted;
  }
  progress(0);
  if (kind === 'batchAllPdfs') return save(await batchSequencePdf(rows, progress, t, signal, specificityDisplay), 'multiab-chain-reports.pdf');
  if (kind === 'batchSummaryXlsx')
    return save(await (await import('./batch-xlsx')).batchSummaryXlsx(rows, progress, signal, now), 'multiab-summary.xlsx');
  const files: { name: string; data: Blob }[] = [];
  for (const r of rows) {
    if (r.index % 12 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    if (r.svg && r.normalized) {
      const m = withDomainMetadata(withDomainSequences(parseAbml(r.source).molecule, r.sequences), r.domainMetadata);
      const chains = assembleChains(m, bindDomainAnnotationsSync(m, r.domainAnnotations));
      if (chains.some((chain) => !chain.sequence)) omitted++;
      else files.push({ name: batchArchiveFilename(r, 'fasta'), data: new Blob([exportUniqueChainsFasta(groupChainSequences(chains), r.id)]) });
    }
    progress(r.index + 1);
  }
  if (!files.length) throw Error(t('batchNoDiagram'));
  files.push({ name: 'abml-manifest.csv', data: new Blob([batchManifest(rows)]) });
  return save(await storeZip(files, signal, undefined, now), 'multiab-fasta.zip');
}
