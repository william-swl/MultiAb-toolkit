import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { MAX_BATCH_BYTES, MAX_MOLECULE_NAME_LENGTH, batchAbmlFiles, batchArchiveFilename, inferBatchMapping, normalizeMoleculeName } from '@multiab/core';
import type { BatchMapping, BatchResult, BatchTable } from '@multiab/core';
import { Editor } from './editor';
import { VhhReview } from './vhh-review';
import { record, sameSnapshot } from './editor-state';
import type { EditorSnapshot, History } from './editor-state';
import type { BatchDisplayRow, BatchReply, BatchRequest } from './batch-worker';
import { batchPdfCaution, batchRowPdfFilename, batchRowSequencePdf, batchSequencePdfZip } from './chain-sequence-report';
import { batchFastaNames, DuplicateFastaName, sequenceBatchColumns } from './batch-sequences';
import type { BatchUploadMode } from './batch-sequences';
import { batchReviewNote, sequenceImportText } from './sequence-import-language';
import type { HistoryAction, LanguagePreference } from './sequence-import-language';
import { FASTA_FILE_PATTERN, FASTA_FILE_TYPES, loadAnnotationEndpoint, rememberAnnotationEndpoint } from './sequence-request';
import { diagramPng, downloadBlob } from './export';
import { storeZip } from './zip';
import { useConfirmDialog, ButtonHints, Icon, SegmentedControl } from './ui';
import type { IconName, ToastNotification } from './ui';

const PAGE_SIZE = 20;
const STATUS = {
  unfinished: { label: 'unfinished', icon: 'warning' },
  pass: { label: 'batchPass', icon: 'check' },
  warning: { label: 'batchWarning', icon: 'warning' },
  error: { label: 'batchError', icon: 'error' },
} as const satisfies Record<BatchResult['status'], { label: string; icon: IconName }>;
const TABLE_TYPES = '.csv,.tsv,.tab,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const TABLE_PATTERN = /\.(csv|tsv|tab|xlsx)$/i;
type Filter = 'all' | 'scope' | BatchResult['status'];
type BatchTask = 'batchReading' | 'batchRendering' | 'batchAnnotating' | 'batchSaving' | 'batchPreparingPdf' | 'batchPreparingZip' | 'batchPreparingCsv';
type PendingJob = { files?: Map<string, File>; kind: BatchRequest['kind']; filename?: string; renamed?: { index: number; history: History }; reviewAction?: HistoryAction };

interface BatchProps extends LanguagePreference {
  active: boolean;
  editingActive: boolean;
  onEditingChange: (editing: boolean) => void;
  toolbar: HTMLDivElement | null;
  notify: (toast?: ToastNotification) => void;
}

function openHistory(row: BatchDisplayRow): History {
  const present: EditorSnapshot = {
    text: row.source, validText: row.svg ? row.source : '', pins: row.pins ?? {},
    moleculeName: row.moleculeName ?? row.id, specificityDisplay: row.specificityDisplay,
    ...(row.sequences?.length ? { sequences: row.sequences } : {}),
    ...(row.provenance ? { provenance: row.provenance } : {}),
    ...(row.annotations ? { annotations: row.annotations } : {}),
    ...(row.domainAnnotations?.length ? { domainAnnotations: row.domainAnnotations } : {}),
    ...(row.domainMetadata ? { domainMetadata: row.domainMetadata } : {}),
  };
  return { past: [], present, future: [] };
}

export function Batch({ active, editingActive, onEditingChange, toolbar, notify, language }: BatchProps) {
  const { confirm, confirmDialog } = useConfirmDialog();
  const rootRef = useRef<HTMLDivElement>(null);
  const worker = useRef<Worker | null>(null);
  const fastaFiles = useRef(new Map<string, File>());
  const job = useRef<PendingJob | undefined>(undefined);
  const drafts = useRef(new Map<number, History>());
  const latestLanguage = useRef(language);
  useLayoutEffect(() => { latestLanguage.current = language; }, [language]);

  const [table, setTable] = useState<BatchTable>();
  const [mapping, setMapping] = useState<BatchMapping>({ id: -1, abml: -1 });
  const [rows, setRows] = useState<BatchDisplayRow[]>([]);
  const [sequenceEndpoint, setSequenceEndpoint] = useState(loadAnnotationEndpoint);
  const [filename, setFilename] = useState('');
  const [hasFastaRows, setHasFastaRows] = useState(false);
  const [fastaMode, setFastaMode] = useState<BatchUploadMode>('replace');
  const [autoPair, setAutoPair] = useState(true);
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState<BatchTask>();
  const [includeSequences, setIncludeSequences] = useState(false);
  const [pdfRowName, setPdfRowName] = useState<string>();
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ row: BatchDisplayRow; start: History }>();
  const [rename, setRename] = useState<{ index: number; name: string }>();
  const [complete, setComplete] = useState(false);
  const [dropping, setDropping] = useState<'table' | 'fasta'>();
  const [workerFailed, setWorkerFailed] = useState(false);
  const t = sequenceImportText(language);

  function clearRows() {
    setRows([]);
    drafts.current.clear();
    setComplete(false);
    setHasFastaRows(false);
    setPage(0);
    setFilter('all');
    setRename(undefined);
  }

  useEffect(() => {
    function endJob() {
      job.current = undefined;
      setBusy(undefined);
      setProgress(undefined);
    }
    function onFailure() {
      worker.current?.terminate();
      worker.current = null;
      setWorkerFailed(true);
      const message = sequenceImportText(latestLanguage.current)('batchWorkerError');
      setError(message);
      notify({ message, tone: 'error' });
      endJob();
    }
    let instance: Worker;
    try {
      instance = new Worker(new URL('./batch-worker.ts', import.meta.url), { type: 'module' });
    } catch {
      onFailure();
      return;
    }
    worker.current = instance;
    instance.onmessage = ({ data }: MessageEvent<BatchReply>) => {
      const pending = job.current;
      switch (data.kind) {
        case 'table':
          clearRows();
          fastaFiles.current.clear();
          setFilename(pending?.filename ?? '');
          setTable(data.table);
          setMapping(data.mapping);
          break;
        case 'annotating': setProgress({ done: data.done, total: data.total }); break;
        case 'rows':
          clearRows();
          fastaFiles.current.clear();
          setRows(data.rows);
          break;
        case 'fastaRows': {
          if (data.mode === 'replace') {
            clearRows();
            setTable(undefined);
            setFilename('');
          }
          setRows(prior => {
            if (data.mode === 'replace') return data.rows;
            const next = [...prior];
            for (const row of data.rows) next[row.index] = row;
            return next;
          });
          setHasFastaRows(true);
          setComplete(true);
          if (data.mode === 'replace') fastaFiles.current.clear();
          for (const row of data.rows) {
            const file = pending?.files?.get(row.id);
            if (row.status === 'unfinished' && file) fastaFiles.current.set(row.id, file);
            else fastaFiles.current.delete(row.id);
          }
          if (!data.rows.some(row => row.status === 'unfinished')) {
            notify({ message: language => sequenceImportText(language)('batchFastaDone'), tone: 'success' });
          }
          break;
        }
        case 'edited':
          if (pending?.renamed) drafts.current.set(pending.renamed.index, pending.renamed.history);
          if (pending?.reviewAction) {
            const index = data.row.index;
            const prior = drafts.current.get(index);
            if (prior) drafts.current.set(index, record(prior, openHistory(data.row).present, false, pending.reviewAction));
          }
          setRows(prior => prior.map(row => row.index === data.row.index ? data.row : row));
          break;
        case 'exported':
          downloadBlob(new Blob([data.content], { type: 'text/csv;charset=utf-8' }), 'multiab-results.csv');
          break;
        case 'error':
          setError(data.message);
          notify({ message: data.message, tone: 'error' });
          endJob();
          break;
        case 'done':
          if (pending?.kind === 'render' || pending?.kind === 'annotate') setComplete(true);
          endJob();
          break;
      }
    };
    instance.onerror = onFailure;
    instance.onmessageerror = onFailure;
    return () => { instance.terminate(); worker.current = null; };
  }, [notify]);

  useEffect(() => {
    if (!table && !busy && !editing && !rows.length) return;
    const confirmUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', confirmUnload);
    return () => window.removeEventListener('beforeunload', confirmUnload);
  }, [table, busy, editing, rows.length]);

  function showError(message: string) {
    setError(message);
    notify({ message, tone: 'error' });
  }

  function run(task: BatchTask, request: BatchRequest, details?: Omit<PendingJob, 'kind'>) {
    const instance = worker.current;
    if (!instance || job.current) return;
    try {
      instance.postMessage(request);
      job.current = { kind: request.kind, ...details };
      setBusy(task);
      setError('');
    } catch (reason) {
      showError(reason instanceof Error ? reason.message : t('batchRunError'));
    }
  }

  function loadTable(file: File) {
    if (!TABLE_PATTERN.test(file.name)) { showError(t('batchTableDrop')); return; }
    if (file.size > MAX_BATCH_BYTES) { showError(t('batchTableLimit')); return; }
    run('batchReading', { kind: 'read', file,
      separator: /\.tsv$|\.tab$/i.test(file.name) || file.type === 'text/tab-separated-values' ? '\t' : ',' }, { filename: file.name });
  }

  function loadFasta(files: File[]) {
    if (!files.length) return;
    if (files.some(file => !FASTA_FILE_PATTERN.test(file.name))) { showError(t('batchFastaTypes')); return; }
    try {
      const names = batchFastaNames(files, rows.map(({ id }) => id), fastaMode);
      run('batchAnnotating', { kind: 'fasta', files, mode: fastaMode, autoPair, endpoint: sequenceEndpoint.trim(), language },
        { files: new Map(names.map((name, index) => [name, files[index]!])) });
    } catch (error) {
      showError(error instanceof DuplicateFastaName ? t('batchFastaDuplicate', { name: error.moleculeName }) : t('batchRunError'));
      return;
    }
  }

  function onDrop(event: DragEvent<HTMLLabelElement>, kind: 'table' | 'fasta') {
    event.preventDefault();
    setDropping(undefined);
    if (busy || workerFailed) return;
    const files = [...event.dataTransfer.files];
    if (kind === 'fasta') loadFasta(files);
    else if (files[0]) loadTable(files[0]);
  }

  function dropzoneHandlers(kind: 'table' | 'fasta') {
    return {
      onDragOver(event: DragEvent<HTMLLabelElement>) {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = busy || workerFailed ? 'none' : 'copy';
        if (!busy && !workerFailed) setDropping(kind);
      },
      onDragLeave(event: DragEvent<HTMLLabelElement>) {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDropping(undefined);
      },
      onDrop: (event: DragEvent<HTMLLabelElement>) => onDrop(event, kind),
    };
  }

  function openRow(row: BatchDisplayRow) {
    setRename(undefined);
    setEditing({ row, start: drafts.current.get(row.index) ?? openHistory(row) });
    onEditingChange(true);
  }

  useLayoutEffect(() => {
    if (editingActive || !editing) return;
    const { row, start } = editing;
    const snapshot = drafts.current.get(row.index)?.present;
    setEditing(undefined);
    if (!snapshot || sameSnapshot(snapshot, start.present)) return;
    const id = snapshot.moleculeName || row.importedId || row.id;
    run('batchSaving', { kind: 'edit', row: { index: row.index, id, original: row.original, source: snapshot.text },
      pins: snapshot.pins, moleculeName: id, specificityDisplay: snapshot.specificityDisplay, sequences: snapshot.sequences, provenance: snapshot.provenance, annotations: snapshot.annotations, domainAnnotations: snapshot.domainAnnotations, domainMetadata: snapshot.domainMetadata });
  }, [editing, editingActive]);

  function saveRename(row: BatchDisplayRow, value: string) {
    setRename(undefined);
    const name = normalizeMoleculeName(value) || row.importedId || row.id;
    if (name === row.id) return;
    const prior = drafts.current.get(row.index) ?? openHistory(row);
    const history = record(prior, { ...prior.present, moleculeName: name }, false, 'historyRename');
    run('batchSaving', { kind: 'rename', index: row.index, name }, { renamed: { index: row.index, history } });
  }

  function resolveVhh(row: BatchDisplayRow, domainId: number, action: 'keep' | 'switch') {
    if (!drafts.current.has(row.index)) drafts.current.set(row.index, openHistory(row));
    run('batchSaving', { kind: 'reclassifyVhh', index: row.index, domainId, action },
      { reviewAction: action === 'keep' ? 'historyVhhKeep' : 'historyVhhSwitch' });
  }

  async function downloadPdf(kind: 'summary' | 'individual' | BatchDisplayRow) {
    if (kind !== 'summary') {
      const count = (kind === 'individual' ? rows : [kind]).filter(batchPdfCaution).length;
      if (count && !await confirm({ title: t('fastaCautionTitle'), confirmLabel: t('downloadAnyway'),
        body: <p>{t('batchPdfCaution', { count })}</p> })) return;
    }
    const filename = typeof kind === 'string' ? undefined : batchRowPdfFilename(kind);
    setPdfRowName(filename);
    setBusy('batchPreparingPdf');
    setError('');
    const onProgress = (done: number) => setProgress({ done, total: rows.length });
    try {
      if (typeof kind !== 'string') {
        downloadBlob(await batchRowSequencePdf(kind, t), batchRowPdfFilename(kind));
      } else if (kind === 'summary') {
        const { batchPdf } = await import('./batch-pdf');
        downloadBlob(await batchPdf(rows, onProgress, t), 'multiab-batch.pdf');
      } else {
        downloadBlob(await batchSequencePdfZip(rows, onProgress, t), 'multiab-chain-reports.zip');
      }
    } catch (reason) { showError(reason instanceof Error ? reason.message : t('batchExportError')); }
    finally { setBusy(undefined); setProgress(undefined); setPdfRowName(undefined); }
  }

  async function archive(format: 'abml' | 'svg' | 'png') {
    setBusy('batchPreparingZip');
    setError('');
    try {
      const files: { name: string; data: Blob }[] = [];
      if (format === 'abml') {
        files.push(...batchAbmlFiles(rows, { includeSequences }).map(({ name, text }) => ({ name, data: new Blob([text], { type: 'text/plain' }) })));
      } else {
        const diagrams = rows.flatMap(({ id, index, svg }) => svg ? [{ id, index, svg }] : []);
        for (const [index, row] of diagrams.entries()) {
          files.push({
            name: batchArchiveFilename(row, format),
            data: format === 'png' ? await diagramPng(row.svg) : new Blob([row.svg], { type: 'image/svg+xml' }),
          });
          setProgress({ done: index + 1, total: diagrams.length });
        }
      }
      downloadBlob(await storeZip(files), `multiab-${format}.zip`);
    } catch (reason) { showError(reason instanceof Error ? reason.message : t('batchExportError')); }
    finally { setBusy(undefined); setProgress(undefined); }
  }

  const outside = rows.filter(row => row.diagnostics?.some(item => item.code === 'OUT-OF-SCOPE'));
  const counts = { all: rows.length, scope: outside.length, unfinished: 0, pass: 0, warning: 0, error: 0 };
  for (const row of rows) counts[row.status]++;
  const visible = filter === 'all' ? rows : filter === 'scope' ? outside : rows.filter(({ status }) => status === filter);
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount - 1);
  useEffect(() => {
    if (page !== activePage) setPage(activePage);
  }, [page, activePage]);

  const sequenceColumns = table && sequenceBatchColumns(table, mapping.abml);
  const validMapping = mapping.id >= 0 && mapping.abml >= 0 && mapping.id !== mapping.abml;
  const unavailable = !!busy || workerFailed;

  const rerunReplacesEdits = complete && ([...drafts.current.values()].some(({ past, future }) => past.length || future.length) || hasFastaRows);
  const state = workerFailed ? 'batchWorkerUnavailable' : busy ?? (counts.unfinished ? 'annotationStopped' : complete ? 'batchRendered' : filename ? 'batchImported' : 'batchWaiting');
  const resultCount = sequenceColumns || hasFastaRows ? t('batchMolecules', { count: rows.length })
    : table ? t('batchRows', { count: rows.length, total: table.rows.length }) : '';
  const step = complete ? 3 : table ? 2 : 1;
  const listActive = active && !editingActive;

  return <div className="batch-workspace">
    <div className="workspace-view" data-active={listActive} inert={!listActive}>
      <div className="app batch-app" ref={rootRef}>
        <ButtonHints root={rootRef}/>{confirmDialog}
        <main className="batch-main">
          <section className="batch-setup" aria-label={t('batchSetup')}>
            <div className="batch-step batch-controls" data-current={step === 1 || undefined}>
              <h2>{t('batchLoadFasta')}</h2>
              <details className="batch-service">
                <summary>{t('advancedSettings')}</summary>
                <label className="field stacked">{t('serviceUrl')}
                  <input type="url" value={sequenceEndpoint} disabled={unavailable}
                    onChange={event => setSequenceEndpoint(event.currentTarget.value)}
                    onBlur={event => { if (event.currentTarget.value !== loadAnnotationEndpoint()) rememberAnnotationEndpoint(event.currentTarget.value); }}/>
                </label>
              </details>
              <label className="compact-dropzone" data-dropping={dropping === 'fasta' || undefined} data-disabled={unavailable || undefined} {...dropzoneHandlers('fasta')}>
                <input type="file" aria-label={t('batchLoadFasta')} accept={FASTA_FILE_TYPES} multiple disabled={unavailable}
                  onChange={event => {
                    loadFasta([...(event.currentTarget.files ?? [])]);
                    event.currentTarget.value = '';
                  }}/>
                <Icon name="upload" size={22}/>
                <span><strong>{t('batchFastaDrop')}</strong><small>{t('batchFastaHint')}</small></span>
              </label>
              <div className="switch-row">
                <span>{t('batchUploadMode')}</span>
                <SegmentedControl label={t('batchUploadMode')} value={fastaMode} onChange={setFastaMode} compact disabled={unavailable}
                  options={[{ value: 'replace', label: t('batchReplace') }, { value: 'append', label: t('batchAppend') }]}/>
              </div>
              <label className="switch-row switch-control">
                <span><strong>{t('batchAutoPair')}</strong><small>{t('batchAutoPairHint')}</small></span>
                <input type="checkbox" checked={autoPair} disabled={unavailable} onChange={event => setAutoPair(event.currentTarget.checked)}/>
              </label>
            </div>
            <div className="batch-step batch-controls" data-current={step === 2 || undefined}>
              <h2>{t('batchLoadTable')}</h2>
              <label className="dropzone" data-dropping={dropping === 'table' || undefined} data-disabled={unavailable || undefined} {...dropzoneHandlers('table')}>
                <input type="file" aria-label={t('batchTableFile')} accept={TABLE_TYPES} disabled={unavailable} onChange={event => {
                  const file = event.currentTarget.files?.[0];
                  if (file) loadTable(file);
                  event.currentTarget.value = '';
                }}/>
                <Icon name="upload" size={22}/>
                <span><strong>{filename || t('batchTableDrop')}</strong>
                  {table ? t('batchTableShape', { rows: table.rows.length, columns: table.headers.length }) : t(busy === 'batchReading' ? 'batchReading' : 'batchTableHint')}
                </span>
              </label>
              <section aria-label={t(sequenceColumns ? 'batchSequenceHeading' : 'batchChooseColumns')} aria-disabled={!table}>
                {sequenceColumns && table ? <>
                  {inferBatchMapping(table).abml >= 0 && <label className="field stacked">{t('batchAbmlColumn')}
                    <select value={-1} disabled={unavailable} onChange={event => {
                      setMapping({ ...mapping, abml: Number(event.target.value) });
                    }}><option value={-1}>{t('batchChooseColumn')}</option>{table.headers.map((header, index) =>
                      <option key={index} value={index}>{header || t('batchColumn', { number: index + 1 })}</option>)}</select>
                  </label>}
                  <p className="hint">{t('batchSequenceHint')}</p>
                  <label className="check"><input type="checkbox" checked={autoPair} disabled={unavailable}
                    onChange={event => setAutoPair(event.currentTarget.checked)}/>{t('batchAutoPair')}</label>
                  <button type="button" className="primary batch-run" disabled={!sequenceEndpoint.trim() || unavailable}
                    aria-describedby={rerunReplacesEdits ? 'batch-rerun-note' : undefined} onClick={() => {
                      run('batchAnnotating', { kind: 'annotate', autoPair, table, columns: sequenceColumns, endpoint: sequenceEndpoint.trim(), language });
                    }}>{t(complete ? 'batchReannotate' : 'batchAnnotate')}</button>
                </> : <>
                  <div className="mapping">
                    {(['id', 'abml'] as const).map(field => <label key={field} className="field stacked">{t(field === 'id' ? 'batchIdColumn' : 'batchAbmlColumn')}
                      <select disabled={unavailable || !table} value={mapping[field]} onChange={event => {
                        setMapping({ ...mapping, [field]: Number(event.target.value) });
                      }}><option value={-1}>{t('batchChooseColumn')}</option>{table?.headers.map((header, index) =>
                        <option key={index} value={index}>{header || t('batchColumn', { number: index + 1 })}</option>)}</select></label>)}
                  </div>
                  <button type="button" className="primary batch-run" disabled={!table || !validMapping || unavailable}
                    aria-describedby={rerunReplacesEdits ? 'batch-rerun-note' : undefined} onClick={() => {
                      if (!table) return;
                      run('batchRendering', { kind: 'render', table, mapping });
                    }}>{t(complete ? 'batchRerender' : 'batchRender')}</button>
                </>}
                {table && rerunReplacesEdits && <p id="batch-rerun-note" className="hint">{t('batchRerunNote')}</p>}
              </section>
            </div>
          </section>

          <section className="batch-results" aria-label={t('batchResults')} data-current={step === 3 || undefined}>
            <header className="results-bar">
              <div>
                <h2>{t('batchReview')}</h2>
                <p role="status">{pdfRowName ? t('batchDownloadingRowPdf', { filename: pdfRowName }) : <>
                  {t(state)}{resultCount ? ` ${resultCount}` : ''}{progress ? ` (${t('batchProgress', progress)})` : ''}
                </>}</p>
              </div>
              {!busy && counts.unfinished > 0 && fastaFiles.current.size > 0 && <button type="button" onClick={() =>
                run('batchAnnotating', { kind: 'fasta', files: [...fastaFiles.current.values()], mode: 'append', retry: true,
                  autoPair, endpoint: sequenceEndpoint.trim(), language }, { files: new Map(fastaFiles.current) })}>{t('retryAnnotation')}</button>}
              {busy === 'batchAnnotating' && <button type="button" onClick={() => worker.current?.postMessage({ kind: 'stop' })}>{t('stopAnnotation')}</button>}
              {complete && <div className="row wrap" role="group"  aria-label={t('batchExports')}>
                <button type="button" className="primary" disabled={!!busy || !rows.length} onClick={() => void downloadPdf('individual')}>{t('batchAllPdfs')}</button>
                <button type="button" disabled={!!busy || !rows.length} onClick={() => void downloadPdf('summary')}>{t('batchSummaryPdf')}</button>
                <button type="button" disabled={unavailable || !rows.length} onClick={() => run('batchPreparingCsv', { kind: 'export', format: 'csv', includeSequences })}>{t('batchResultsCsv')}</button>
                <button type="button" disabled={!!busy || !rows.length} onClick={() => void archive('abml')}>{t('batchAbmlZip')}</button>
                {(['svg', 'png'] as const).map(format => <button type="button" key={format} disabled={!!busy || !rows.some(({ svg }) => svg)}
                  onClick={() => void archive(format)}>{t('batchArchiveFormat', { format: format.toUpperCase() })}</button>)}
                <label className="check" title={t('batchIncludeSequencesHint')}>
                  <input type="checkbox" checked={includeSequences} onChange={event => setIncludeSequences(event.target.checked)}/>
                  {t('batchIncludeSequences')}
                </label>
              </div>}
            </header>
            {error && <p className="alert"><Icon name="error"/>{error}</p>}
            {rows.length > 0 ? <>
              <div className="segmented filters" role="group" aria-label={t('batchFilter')}>
                {(['all', 'pass', 'warning', 'error', 'unfinished', 'scope'] as const).map(value => value === 'unfinished' && !counts.unfinished && filter !== value || value === 'scope' && !counts.scope && filter !== 'scope' ? null : <button type="button" key={value} aria-pressed={filter === value} disabled={value !== 'all' && !counts[value]}
                  onClick={() => { setFilter(value); setPage(0); }}>{t(value === 'all' ? 'batchAll' : value === 'scope' ? 'batchOutside' : STATUS[value].label)}<span className="count">{counts[value]}</span></button>)}
              </div>
              <div className="batch-table"><table>
                <thead><tr><th scope="col">{t('batchRow')}</th><th scope="col">{t('moleculeName')}</th><th scope="col">{t('batchStructure')}</th><th scope="col">{t('batchStatus')}</th></tr></thead>
                <tbody>{visible.slice(activePage * PAGE_SIZE, (activePage + 1) * PAGE_SIZE).map(row => {
                  const canEditRows = complete && !unavailable && row.status !== 'unfinished';
                  const localizedReasons = row.statusReasons.map(reason => batchReviewNote(t, reason, row.diagnostics));
                  const reasons = row.classificationReviews.length ? [t('vhhReviewTitle'), ...localizedReasons] : localizedReasons;
                  const hiddenReasons = reasons.slice(2);
                  return <tr key={row.index}>
                    <td className="numeric">{row.index + 1}</td>
                    <th scope="row">
                      {rename?.index === row.index ? <form className="row wrap" onSubmit={event => {
                        event.preventDefault(); saveRename(row, rename.name);
                      }} onKeyDown={event => {
                        if (event.key === 'Escape') { event.preventDefault(); setRename(undefined); }
                      }}>
                        <input autoFocus className="inline-name-input" aria-label={t('moleculeName')} maxLength={MAX_MOLECULE_NAME_LENGTH}
                          value={rename.name} disabled={unavailable} onFocus={event => event.currentTarget.select()}
                          onChange={event => setRename({ index: row.index, name: event.currentTarget.value })}/>
                        <button className="batch-edit" type="submit" disabled={unavailable}>{t('batchSaveName')}</button>
                        <button className="batch-edit" type="button" onClick={() => setRename(undefined)}>{t('batchCancelRename')}</button>
                      </form> : <div className="batch-row-actions">
                        <button type="button" className="link" disabled={!canEditRows} onClick={() => openRow(row)}>{row.id}</button>
                        <button type="button" className="batch-edit" disabled={!canEditRows}
                          aria-label={t('batchRenameRow', { name: row.id })} onClick={() => setRename({ index: row.index, name: row.id })}>{t('batchRename')}</button>
                        <button type="button" className="batch-edit batch-download-pdf" disabled={!canEditRows}
                          aria-label={t('batchDownloadRowPdf', { number: row.index + 1, name: row.id })}
                          onClick={() => void downloadPdf(row)}>{t('batchRowPdf')}</button>
                      </div>}
                    </th>
                    <td className="batch-thumb">{row.svg ? <button type="button" disabled={!canEditRows} aria-label={t('batchOpenStructure', { number: row.index + 1, name: row.id })}
                      data-hint={t('batchOpenStructureHint')} onClick={() => openRow(row)}><img alt="" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(row.svg)}`}/></button>
                      : <span className="hint">{t('batchNoDiagram')}</span>}</td>
                    <td className={`batch-${row.status}`}>
                      <div className="status-cell-stack">
                        <div className="status-badges">
                          <span className="status-pill"><Icon name={STATUS[row.status].icon}/>{t(STATUS[row.status].label)}</span>
                          {row.autoPaired && <span className="paired-tag">{t('batchPaired')}</span>}
                          {Boolean(drafts.current.get(row.index)?.past.length) && <span className="edited-tag">{t('batchEdited')}</span>}
                        </div>
                        {row.status !== 'pass' && reasons.length > 0 && <ul className="status-reasons">
                          {reasons.slice(0, 2).map(reason => <li key={reason}>{reason}</li>)}
                        </ul>}
                        {row.status !== 'pass' && hiddenReasons.length > 0 && <details className="status-reason-more">
                          <summary>{t('batchMoreReasons', { count: hiddenReasons.length })}</summary>
                          <ul>{hiddenReasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
                        </details>}
                        {!!row.information?.length && <details className="status-reason-more">
                          <summary>{t('reviewInfo')} ({row.information.length})</summary>
                          <ul>{row.information.map(note => <li key={note}>{batchReviewNote(t, note, row.diagnostics)}</li>)}</ul>
                        </details>}
                        {row.classificationReviews.map(group => <VhhReview key={group.domainIds[0]} group={group} language={language}
                          inline disabled={!canEditRows} onResolve={action => resolveVhh(row, group.domainIds[0]!, action)}/>)}
                      </div>
                    </td>
                  </tr>;
                })}</tbody>
              </table></div>
              <nav className="row batch-pages" aria-label={t('batchPages')}>
                <button type="button" disabled={activePage === 0} onClick={() => setPage(activePage - 1)}>{t('batchPrevious')}</button>
                <span>{t('batchPage', { page: activePage + 1, total: pageCount })}</span>
                <button type="button" disabled={activePage + 1 >= pageCount} onClick={() => setPage(activePage + 1)}>{t('batchNext')}</button>
              </nav>
            </> : <div className="results-empty"><p>{t(table && !sequenceColumns ? 'batchEmptyMapped' : 'batchEmpty')}</p></div>}
          </section>
        </main>
      </div>
    </div>
    {editing && editingActive && <div className="workspace-view batch-row-view" data-active={active} inert={!active}>
      <Editor key={editing.row.index} active={active} toolbar={toolbar} notify={notify} language={language} batch={{
        id: editing.row.importedId ?? editing.row.id,
        history: editing.start,
        ...(editing.row.annotationEndpoint ? { annotationEndpoint: editing.row.annotationEndpoint } : {}),
        onHistoryChange: history => { drafts.current.set(editing.row.index, history); },
        onBack: () => onEditingChange(false),
      }}/>
    </div>}
  </div>;
}
