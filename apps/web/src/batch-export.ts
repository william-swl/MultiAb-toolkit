import {
  batchAbmlFiles,
  batchManifest,
  chainCsvRow,
  portableSource,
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
import { batchSequencePdfZip, batchRowSequencePdf } from './chain-sequence-report';
import { downloadBlob, diagramPng } from './export';
import { storeZip } from './zip';
import type { sequenceImportText } from './sequence-import-language';
export const exportKinds = [
  'batchBundleZip',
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
  signal?: AbortSignal
) {
  signal?.throwIfAborted();
  rows = rows.map((r) => ({
    ...r,
    normalized: !r.skipped && ['pass', 'warning'].includes(r.status) ? portableSource(r.source) : '',
  }));
  let omitted = 0;
  function save(blob: Blob, filename: string) {
    signal?.throwIfAborted();
    progress(rows.length);
    signal?.throwIfAborted();
    downloadBlob(blob, filename.replace(/(\.[^.]+)$/, `-${new Date().toISOString().slice(0, 10)}$1`));
    return omitted;
  }
  progress(0);
  switch (kind) {
    case 'batchResultsCsv':
      return save(new Blob([batchResultsCsv(rows)], { type: 'text/csv;charset=utf-8' }), 'multiab-results.csv');
    case 'batchAllPdfs':
      return save(await batchSequencePdfZip(rows, progress, t, signal), 'multiab-chain-reports.zip');
    case 'batchSummaryPdf':
      return save(await (await import('./batch-pdf')).batchPdf(rows, progress, signal), 'multiab-batch.pdf');
    case 'batchAbmlZip':
      return save(
        await storeZip(
          batchAbmlFiles(rows.filter((r) => !r.skipped)).map(({ name, text }) => ({ name, data: new Blob([text]) })),
          signal,
          progress
        ),
        'multiab-abml.zip'
      );
  }
  const png = kind === 'batchPngZip';
  const bundle = kind === 'batchBundleZip';
  const files: { name: string; data: Blob }[] = [];
  let chainCsv = '\ufeffID,Chain,Sequence\r\n';
  if (bundle) {
    if (!rows.some(row => row.normalized)) throw Error(t('batchNoDiagram'));
    for (const f of batchAbmlFiles(rows)) files.push({ name: 'abml/' + f.name, data: new Blob([f.text]) });
  }
  for (const r of rows) {
    if (r.index % 12 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    if (bundle)
      files.push({
        name: 'reports/' + batchArchiveFilename(r, 'abml').replace(/\.abml$/, '.pdf'),
        data: await batchRowSequencePdf(r, t, signal),
      });
    if (!r.svg || !r.normalized) {
      progress(r.index + 1);
      continue;
    }
    const name = batchArchiveFilename(r, 'png');
    if (png) files.push({ name, data: await diagramPng(r.svg) });
    else {
      const m = withDomainMetadata(withDomainSequences(parseAbml(r.source).molecule, r.sequences), r.domainMetadata);
      const chains = assembleChains(m, bindDomainAnnotationsSync(m, r.domainAnnotations));
      if (bundle && chains.some(chain => !chain.sequence)) {
        omitted++;
        const message = t('batchIncompleteChains');
        r.diagnostics = [
          ...r.messages.map((text, i) => r.diagnostics?.[i] ?? { code: '', message: text }),
          { code: 'INCOMPLETE-CHAINS', message },
        ];
        r.messages = [...r.messages, message];
        progress(r.index + 1);
        continue;
      }
      if (bundle)
        chains.forEach((c, i) => {
          chainCsv += chainCsvRow([r.id, i + 1, c.sequence]);
        });
      const text =
        kind === 'bdUnique' ? exportUniqueChainsFasta(groupChainSequences(chains), r.id) : exportChainsFasta(chains, r.id);
      if (text) files.push({ name: (bundle ? 'fasta/' : '') + name.replace(/\.png$/, '.fasta'), data: new Blob([text]) });
    }
    progress(r.index + 1);
  }
  if (!files.length) throw Error(t('batchNoDiagram'));
  files.push({ name: 'abml-manifest.csv', data: new Blob([batchManifest(rows)]) });
  if (bundle) {
    files.push({ name: 'results.csv', data: new Blob([batchResultsCsv(rows)]) });
    files.push({ name: 'chains.csv', data: new Blob([chainCsv]) });
  }
  return save(await storeZip(files, signal), bundle ? 'multiab-bundle.zip' : png ? 'multiab-png.zip' : 'multiab-fasta.zip');
}
