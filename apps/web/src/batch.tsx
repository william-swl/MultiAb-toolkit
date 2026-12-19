import { AbmlCopy } from './abml-copy';
import { DiagramImage } from './structure-preview';
import { removeGroup, type Group, type Workspace } from './app-session';
import { exportKinds, exportRows, flattenRows, hydrate } from './batch-export';
import type { ExportKind } from './batch-export';

import { useWorkbenchText } from './sequence-import-language';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { MAX_BATCH_BYTES, MAX_MOLECULE_NAME_LENGTH, inferBatchMapping, normalizeMoleculeName } from '@multiab/core';
import type { BatchMapping, BatchResult, BatchTable } from '@multiab/core';
import { Editor } from './editor';
import { VhhReview } from './vhh-review';
import { record } from './editor-state';
import type { EditorSnapshot, History } from './editor-state';
import type { BatchDisplayRow, BatchReply, BatchRequest } from './batch-worker';
import { batchPdfCaution, batchRowPdfFilename, batchRowSequencePdf } from './chain-sequence-report';
import { needsRetry, batchFastaNames, DuplicateFastaName, sequenceBatchColumns } from './batch-sequences';

import { batchReviewNote, sequenceImportText } from './sequence-import-language';
import type { HistoryAction, LanguagePreference } from './sequence-import-language';
import {
  FASTA_FILE_PATTERN,
  FASTA_FILE_TYPES,
  loadAnnotationEndpoint,
  rememberAnnotationEndpoint,
} from './sequence-request';
import { downloadBlob } from './export';

import { useConfirmDialog, ButtonHints, Icon } from './ui';
import type { IconName, ToastNotification } from './ui';

const PAGE_SIZE = 20;
const STATUS = {
  unfinished: { label: 'unfinished', icon: 'warning' },
  pass: { label: 'batchPass', icon: 'check' },
  warning: { label: 'batchWarning', icon: 'warning' },
  error: { label: 'batchError', icon: 'error' },
} as const satisfies Record<BatchResult['status'], { label: string; icon: IconName }>;
const TABLE_TYPES =
  '.csv,.tsv,.tab,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const TABLE_PATTERN = /\.(csv|tsv|tab|xlsx)$/i;
type Filter = 'all' | 'scope' | 'ready' | 'review' | 'skipped' | BatchResult['status'];
type BatchTask =
  | 'batchReading'
  | 'batchRendering'
  | 'batchAnnotating'
  | 'batchSaving'
  | 'batchPreparingPdf'
  | 'batchPreparingZip'
  | 'batchPreparingCsv';
type TableInput = Extract<BatchRequest, { kind: 'annotate' }>;
type PendingJob = {
  groupId?: string | undefined;
  input?: TableInput;
  retryId?: string;
  files?: Map<string, File>;
  kind: BatchRequest['kind'];
  filename?: string;
  renamed?: { index: number; history: History };
  reviewAction?: HistoryAction;
};

interface BatchProps extends LanguagePreference {
  active: boolean;

  state: Workspace;
  update: (fn: (s: Workspace) => Workspace) => void;
  onAdd: (s: EditorSnapshot) => void;
  onImport: (file: File) => void;
  onExport: () => void;
  editingActive: boolean;
  onEditingChange: (editing: boolean) => void;
  toolbar: HTMLDivElement | null;
  notify: (toast?: ToastNotification) => void;
}

function openHistory(row: BatchDisplayRow): History {
  const present: EditorSnapshot = {
    text: row.source,
    validText: row.svg ? row.source : (row.draftBase ?? ''),
    pins: row.pins ?? {},
    moleculeName: row.moleculeName ?? row.id,
    specificityDisplay: row.specificityDisplay,
    ...(row.sequences?.length ? { sequences: row.sequences } : {}),
    ...(row.provenance ? { provenance: row.provenance } : {}),
    ...(row.annotations ? { annotations: row.annotations } : {}),
    ...(row.domainAnnotations?.length ? { domainAnnotations: row.domainAnnotations } : {}),
    ...(row.domainMetadata ? { domainMetadata: row.domainMetadata } : {}),
  };
  return { past: [], present, future: [] };
}

function ExportDropdown({
  disabled,
  all,
  run,
  valid,
}: {
  disabled: boolean;
  all: boolean;
  valid: boolean;
  run: (kind: ExportKind) => void;
}) {
  const t = useWorkbenchText();
  const ref = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    function outside(e: Event) {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) close(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  function close(restoreFocus = true) {
    ref.current!.open = false;
    if (restoreFocus) ref.current!.querySelector('summary')?.focus();
  }
  return (
    <details
      className="bd-export"
      onToggle={(e) => {
        const host = e.currentTarget;
        if (!host.open) return;
        const rect = host.getBoundingClientRect();
        const up = innerHeight - rect.bottom < 290 && rect.top > innerHeight - rect.bottom;
        host.dataset.left = String(rect.right < 210);
        host.dataset.up = String(up);
        host.style.setProperty('--available', Math.max(60, (up ? rect.top : innerHeight - rect.bottom) - 14) + 'px');
      }}
      aria-label={t('batchExports')}
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && e.currentTarget.open) {
          e.preventDefault();
          close();
        }
        if (disabled && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) e.preventDefault();
        if (!disabled && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
          e.preventDefault();
          const host = e.currentTarget;
          host.open = true;
          const items = Array.from(host.querySelectorAll<HTMLButtonElement>('button:enabled'));
          const i = items.indexOf(e.target as HTMLButtonElement);
          items[
            i < 0
              ? e.key === 'ArrowDown'
                ? 0
                : items.length - 1
              : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
          ]?.focus();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
      }}
    >
      <summary
        aria-disabled={disabled}
        title={disabled ? t(valid ? 'bdBusy' : 'bdNoRows') : undefined}
        onClick={(e) => {
          if (disabled) e.preventDefault();
        }}
      >
        {t(all ? 'bdExportAll' : 'bdExport')} ▾
      </summary>
      <div>
        {exportKinds.map((k) => (
          <button
            key={k}
            title={!valid && !['batchResultsCsv', 'batchSummaryPdf', 'batchAllPdfs'].includes(k) ? t('bdNoRows') : undefined}
            disabled={disabled || (!valid && !['batchResultsCsv', 'batchSummaryPdf', 'batchAllPdfs'].includes(k))}
            onClick={() => {
              close();
              run(k);
            }}
          >
            {t(k)}
          </button>
        ))}
      </div>
    </details>
  );
}
export function CollectionView({
  state,
  update,

  onAdd,
  onImport,
  onExport,
  active,
  editingActive,
  onEditingChange,
  toolbar,
  notify,
  language,
}: BatchProps) {
  const { confirm, confirmDialog } = useConfirmDialog();
  const rootRef = useRef<HTMLDivElement>(null);
  const worker = useRef<Worker | null>(null);
  const fastaFiles = useRef(new Map<string, File>());
  const job = useRef<PendingJob | undefined>(undefined);

  const key = 'groups';
  const groups = state[key];
  const [sourceFilter, setSourceFilter] = useState('');
  const visibleGroups = groups.filter((g) => !sourceFilter || g.origin === sourceFilter);
  const label = { assembled: 'bdGenerated', parsed: 'bdParsed', editor: 'editor' } as const;
  const [selected, setSelected] = useState<string | null | undefined>();
  useEffect(() => {
    if (state.activeGroup && state.activeGroup !== selected) {
      showGroup(state.activeGroup);
    }
  }, [state.activeGroup]);
  const current =
    selected === undefined
      ? (groups.find((g) => g.id === state.activeGroup) ?? groups[0])
      : groups.find((g) => g.id === selected);
  useEffect(() => {
    if (active && current)
      rootRef.current?.querySelector('.bd-group[data-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [active, current?.id]);
  const rows = current?.rows ?? [];
  const stores = useRef(
    new Map<
      string,
      { input?: TableInput; drafts: Map<number, History>; files: Map<string, File>; page: number; filter: Filter }
    >()
  );
  function store(id: string) {
    if (!stores.current.has(id)) stores.current.set(id, { drafts: new Map(), files: new Map(), page: 0, filter: 'all' });
    return stores.current.get(id)!;
  }
  const local = store(current?.id ?? '');
  const drafts = useRef(local.drafts);
  drafts.current = local.drafts;
  fastaFiles.current = local.files;
  const latest = useRef({ add });
  latest.current = { add };
  const autoPair = state.autoPair;
  function setAutoPair(value: boolean) {
    update((s) => ({ ...s, autoPair: value }));
  }

  function change(id: string, fn: (g: Group) => Group) {
    update((s) => ({ ...s, [key]: s[key].map((g) => (g.id === id ? fn(g) : g)) }));
  }
  function setRows(fn: (prior: BatchDisplayRow[]) => BatchDisplayRow[]) {
    if (current) change(current.id, (g) => ({ ...g, rows: fn(g.rows) }));
  }
  function select(id: string | null) {
    showGroup(id);
    update((s) => ({ ...s, activeGroup: id ?? undefined }));
  }
  function showGroup(id: string | null) {
    setError('');
    local.filter = filter;
    local.page = page;
    const next = store(id ?? '');
    if (id && sourceFilter && groups.find((g) => g.id === id)?.origin !== sourceFilter) setSourceFilter('');
    setSelected(id);
    setPage(next.page);
    setFilter(next.filter);
    setRename(undefined);
  }
  function add(items: BatchDisplayRow[], files?: Map<string, File>, input?: TableInput) {
    const id = crypto.randomUUID();
    const name = files ? [...files.values()].map((file) => file.name).join(', ') : filename;
    const g: Group = { origin: 'parsed', id, name, filename: name, created: new Date().toISOString(), rows: items };
    if (input && items.some(needsRetry)) store(id).input = input;
    for (const r of items) if (needsRetry(r) && files?.has(r.id)) store(id).files.set(r.id, files.get(r.id)!);
    update((s) => ({ ...s, activeView: 'collection', activeGroup: id, [key]: [g, ...s[key]] }));
    setSourceFilter('');
    showGroup(id);
  }
  async function remove(id?: string) {
    if (
      !(await confirm({
        title: t(id ? 'bdDelete' : 'bdClear'),
        body: <p>{id ? groups.find((g) => g.id === id)?.name : t('bdClearBody', { count: groups.length })}</p>,
        danger: true,
        confirmLabel: t(id ? 'bdDelete' : 'bdClear'),
      }))
    )
      return;
    if (!id || id === current?.id) showGroup(null);
    if (id) {
      stores.current.delete(id);
      restored.current.delete(id);
    } else {
      stores.current.clear();
      restored.current.clear();
    }
    update((s) => removeGroup(s, id));
  }
  const latestLanguage = useRef(language);
  useLayoutEffect(() => {
    latestLanguage.current = language;
  }, [language]);

  const [table, setTable] = useState<BatchTable>();
  const [mapping, setMapping] = useState<BatchMapping>({ id: -1, abml: -1 });
  const [sequenceEndpoint, setSequenceEndpoint] = useState(loadAnnotationEndpoint);
  const savedEndpoint = useRef(sequenceEndpoint);
  useEffect(() => {
    if (!active) return;
    const saved = loadAnnotationEndpoint();
    if (saved !== savedEndpoint.current) setSequenceEndpoint(saved);
    savedEndpoint.current = saved;
  }, [active]);
  const [filename, setFilename] = useState('');
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState<BatchTask>();
  const [pdfRowName, setPdfRowName] = useState<string>();
  const [progress, setProgress] = useState<{ done: number; total: number; pairing?: boolean }>();
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ row: BatchDisplayRow; start: History }>();
  const [rename, setRename] = useState<{ index: number; name: string }>();
  const [dropping, setDropping] = useState<'table' | 'fasta' | 'header' | 'empty'>();
  const [workerFailed, setWorkerFailed] = useState(false);
  const t = sequenceImportText(language);

  const complete = !!current;
  const hasFastaRows = !!current && (!table || current.filename !== filename);
  const [workerEpoch, setWorkerEpoch] = useState(0);
  const restored = useRef(new Set<string>());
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
      const target = store(pending?.groupId ?? '');
      function updateTarget(fn: (prior: BatchDisplayRow[]) => BatchDisplayRow[]) {
        if (pending?.groupId) change(pending.groupId, (g) => ({ ...g, rows: fn(g.rows) }));
      }
      switch (data.kind) {
        case 'table':
          setFilename(pending?.filename ?? '');
          setTable(data.table);
          setMapping(data.mapping);
          break;
        case 'annotating':
          setProgress({ pairing: data.pairing, done: data.done, total: data.total });
          break;
        case 'rows':
          if (pending?.kind === 'hydrate') updateTarget((prior) => [...data.rows, ...prior.slice(data.rows.length)]);
          else if (pending?.retryId) {
            const updates = new Map(data.rows.map((r) => [r.id, r]));
            updateTarget((prior) =>
              prior.map((row) => {
                const next = updates.get(row.id);
                return needsRetry(row) && next ? { ...next, index: row.index } : row;
              })
            );
            if (!data.rows.some(needsRetry)) delete store(pending.retryId).input;
          } else latest.current.add(data.rows, undefined, pending?.input);
          break;
        case 'fastaRows': {
          if (data.mode === 'replace') {
            setTable(undefined);
            setFilename('');
            latest.current.add(data.rows, pending?.files);
          } else {
            updateTarget((prior) => prior.map((row) => data.rows.find((x) => x.index === row.index) ?? row));
            for (const r of data.rows) if (!needsRetry(r)) target.files.delete(r.id);
          }
          if (!data.rows.some(needsRetry)) {
            notify({ message: (language) => sequenceImportText(language)('batchFastaDone'), tone: 'success' });
          }
          break;
        }
        case 'edited':
          if (pending?.renamed) target.drafts.set(pending.renamed.index, pending.renamed.history);
          if (pending?.reviewAction) {
            const index = data.row.index;
            const prior = target.drafts.get(index);
            if (prior) target.drafts.set(index, record(prior, openHistory(data.row).present, false, pending.reviewAction));
          }
          updateTarget((prior) => prior.map((row) => (row.index === data.row.index ? data.row : row)));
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
          endJob();
          break;
      }
    };
    instance.onerror = onFailure;
    instance.onmessageerror = onFailure;
    return () => {
      instance.terminate();
      worker.current = null;
    };
  }, [notify, workerEpoch]);
  useEffect(() => {
    if (!active || !current || workerFailed || busy || (restored.current.has(current.id) && current.origin !== 'editor')) return;
    restored.current.add(current.id);
    if (rows.some((r) => !r.svg && !r.skipped && r.status !== 'error' && r.status !== 'unfinished'))
      run('batchRendering', { kind: 'hydrate', rows });
  }, [active, current?.id, rows.length, busy, workerFailed]);

  useEffect(() => {
    if (!table && !busy && !editing && !groups.length) return;
    const confirmUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', confirmUnload);
    return () => window.removeEventListener('beforeunload', confirmUnload);
  }, [table, busy, editing, groups.length]);

  function showError(message: string) {
    setError(message);
    notify({ message, tone: 'error' });
  }

  function run(task: BatchTask, request: BatchRequest, details?: Omit<PendingJob, 'kind'>) {
    const instance = worker.current;
    if (!instance || job.current) return;
    try {
      if (['edit', 'rename', 'reclassifyVhh'].includes(request.kind) || (request.kind === 'fasta' && request.retry))
        instance.postMessage({ kind: 'select', rows });
      instance.postMessage(request);
      job.current = {
        groupId: current?.id,
        kind: request.kind,
        ...(request.kind === 'annotate' ? { input: request } : {}),
        ...details,
      };
      setBusy(task);
      setError('');
    } catch (reason) {
      showError(reason instanceof Error ? reason.message : t('batchRunError'));
    }
  }

  const importInput = useRef<HTMLInputElement>(null);
  function importFiles(files: File[]) {
    if (unavailable || !files.length) return;
    if (files.length > 1 && files.some(f => TABLE_PATTERN.test(f.name))) return showError(t('iaOneTable'));
    if (files.length === 1 && TABLE_PATTERN.test(files[0]!.name)) loadTable(files[0]!);
    else loadFasta(files);
  }
  function loadTable(file: File) {
    if (!TABLE_PATTERN.test(file.name)) {
      showError(t('batchTableDrop'));
      return;
    }
    if (file.size > MAX_BATCH_BYTES) {
      showError(t('batchTableLimit'));
      return;
    }
    run(
      'batchReading',
      {
        kind: 'read', language,
        file,
        separator: /\.tsv$|\.tab$/i.test(file.name) || file.type === 'text/tab-separated-values' ? '\t' : ',',
      },
      { filename: file.name }
    );
  }

  function loadFasta(files: File[]) {
    if (!files.length) return;
    if (files.some((file) => !FASTA_FILE_PATTERN.test(file.name))) {
      showError(t('batchFastaTypes'));
      return;
    }
    try {
      const names = batchFastaNames(files, [], 'replace');
      run(
        'batchAnnotating',
        { kind: 'fasta', files, mode: 'replace', autoPair, endpoint: sequenceEndpoint.trim(), language },
        { files: new Map(names.map((name, index) => [name, files[index]!])) }
      );
    } catch (error) {
      showError(
        error instanceof DuplicateFastaName ? t('batchFastaDuplicate', { name: error.moleculeName }) : t('batchRunError')
      );
      return;
    }
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDropping(undefined);
    if (busy || workerFailed) return;
    const files = [...event.dataTransfer.files];
    importFiles(files);
  }

  function dropzoneHandlers(kind: 'table' | 'fasta' | 'header' | 'empty') {
    return {
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = busy || workerFailed ? 'none' : 'copy';
        if (!busy && !workerFailed) setDropping(kind);
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)))
          setDropping(undefined);
      },
      onDrop,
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
    if (!snapshot || snapshot === start.present) return;
    const id = snapshot.moleculeName || row.importedId || row.id;
    run('batchSaving', {
      kind: 'edit',
      row: { index: row.index, id, original: row.original, source: snapshot.text },
      pins: snapshot.pins,
      moleculeName: id,
      specificityDisplay: snapshot.specificityDisplay,
      sequences: snapshot.sequences,
      provenance: snapshot.provenance,
      annotations: snapshot.annotations,
      domainAnnotations: snapshot.domainAnnotations,
      domainMetadata: snapshot.domainMetadata,
    });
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
    run(
      'batchSaving',
      { kind: 'reclassifyVhh', index: row.index, domainId, action },
      { reviewAction: action === 'keep' ? 'historyVhhKeep' : 'historyVhhSwitch' }
    );
  }

  async function downloadPdf(row: BatchDisplayRow) {
    if (
      batchPdfCaution(row) &&
      !(await confirm({
        title: t('pdfCautionTitle'),
        confirmLabel: t('downloadAnyway'),
        body: <p>{t('batchPdfCaution', { count: 1 })}</p>,
      }))
    )
      return;
    setBusy('batchPreparingPdf');
    setPdfRowName(batchRowPdfFilename(row));
    try {
      downloadBlob(await batchRowSequencePdf(row, t), batchRowPdfFilename(row));
    } catch {
      showError(t('batchExportError'));
    } finally {
      setBusy(undefined);
      setPdfRowName(undefined);
    }
  }
  const [exportState, setExportState] = useState<'idle' | 'running' | 'aborting'>('idle');
  const exporting = useRef<AbortController | null>(null);
  useEffect(() => () => exporting.current?.abort(), []);
  async function download(kind: ExportKind, list: Group[]) {
    const controller = new AbortController();
    if (exporting.current) return;
    setExportState('running');
    exporting.current = controller;
    const source = flattenRows(list.map((g) => g.rows));
    setProgress({ done: 0, total: source.length });
    setBusy(
      kind === 'batchResultsCsv'
        ? 'batchPreparingCsv'
        : kind === 'batchSummaryPdf'
          ? 'batchPreparingPdf'
          : 'batchPreparingZip'
    );
    try {
      const items = await hydrate(source, controller.signal);
      const count = items.filter(batchPdfCaution).length;
      if (
        ['batchBundleZip', 'batchAllPdfs', 'bdUnique', 'bdAllChains'].includes(kind) &&
        count &&
        !(await confirm({
          title: t(kind === 'batchAllPdfs' ? 'pdfCautionTitle' : 'fastaCautionTitle'),
          confirmLabel: t('downloadAnyway'),
          body: <p>{t('batchPdfCaution', { count })}</p>,
        }))
      )
        return;
      const omitted = await exportRows(kind, items, t, (done) => setProgress({ done, total: items.length }), controller.signal);
      if (omitted) notify({ tone: 'warning', message: t('iaSkipped', { count: omitted }) });
    } catch (e) {
      if (!controller.signal.aborted) showError((e as Error).message);
    } finally {
      exporting.current = null;
      setExportState('idle');
      setBusy(undefined);
      setProgress(undefined);
    }
  }
  const views = {
    all: rows,
    scope: rows.filter((r) => r.diagnostics?.some((d) => d.code === 'OUT-OF-SCOPE')),
    ready: rows.filter((r) => !r.classificationReviews.length && ['pass', 'warning'].includes(r.status)),
    review: rows.filter((r) => r.classificationReviews.length),
    skipped: rows.filter((r) => r.skipped),
    pass: rows.filter((r) => r.status === 'pass'),
    warning: rows.filter((r) => r.status === 'warning'),
    error: rows.filter((r) => r.status === 'error'),
    unfinished: rows.filter(needsRetry),
  };
  useEffect(() => {
    if (!busy && filter !== 'all' && !views[filter].length) {
      setFilter('all');
      setPage(0);
    }
  }, [filter, busy, views[filter].length]);
  const visible = views[filter],
    counts = { unfinished: views.unfinished.length };
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount - 1);
  useEffect(() => { rootRef.current?.querySelector('.batch-table')?.scrollTo(0, 0); }, [activePage, current?.id]);
  useEffect(() => {
    if (page !== activePage) setPage(activePage);
  }, [page, activePage]);

  const retryPair = rows.some(r => r.status !== 'unfinished' && needsRetry(r));
  const sequenceColumns = table && sequenceBatchColumns(table, mapping.abml);
  const validMapping = mapping.id >= 0 && mapping.abml >= 0 && mapping.id !== mapping.abml;
  const unavailable = !!busy || workerFailed;
  const statusKey = workerFailed
    ? 'batchWorkerUnavailable'
    : (busy ??
      (counts.unfinished ? 'annotationStopped' : complete ? 'batchRendered' : filename ? 'batchImported' : 'batchWaiting'));
  const resultCount =
    sequenceColumns || hasFastaRows
      ? t('batchMolecules', { count: rows.length })
      : table
        ? t('batchRows', { count: rows.length, total: table.rows.length })
        : '';
  const step = complete ? 3 : table ? 2 : 1;
  const listActive = active && !editingActive;

  return (
    <div className="batch-workspace">
      <div className="workspace-view" data-active={listActive} inert={!listActive}>
        <div className="app batch-app" ref={rootRef}>
          <ButtonHints root={rootRef} />
          {confirmDialog}
          <main className="batch-main">
            <header className="ia-collection">
              <small>{t('iaLocalOnly')} <button onClick={onExport}>{t('exportSession')}</button></small>
              <h2>
                {t('bdParse')} · {groups.length}
              </h2>
              <button onClick={() => update((s) => ({ ...s, activeView: 'assemble' }))}>{t('iaGo')}</button>
              <button
                className="primary"
                disabled={unavailable}
                data-dropping={dropping === 'header' || undefined} {...dropzoneHandlers('header')}
                onClick={() => importInput.current?.click()}
              >
                ＋ {t('iaImport')}
              </button>
            </header>
            {!groups.length && !table && (
              <div className="ia-empty">
                <button onClick={() => update((s) => ({ ...s, activeView: 'assemble' }))}>
                  <strong>{t('iaNew')}</strong>
                  <small>{t('iaAttach')}</small>
                </button>
                <button
                  disabled={unavailable}
                  data-dropping={dropping === 'empty' || undefined} {...dropzoneHandlers('empty')}
                  onClick={() => importInput.current?.click()}
                >
                  <strong>{t('iaImport')}</strong>
                  <small>FASTA · CSV · TSV · XLSX</small>
                </button>
              </div>
            )}
            <details className="batch-service">
              <summary>{t('advancedSettings')}</summary>
              <label className="field stacked">
                {t('serviceUrl')}
                <input
                  type="url"
                  value={sequenceEndpoint}
                  disabled={unavailable}
                  onChange={(event) => setSequenceEndpoint(event.currentTarget.value)}
                  onBlur={(event) => {
                    if (event.currentTarget.value !== loadAnnotationEndpoint())
                      rememberAnnotationEndpoint(event.currentTarget.value);
                  }}
                />
              </label>
            </details>
            <section className="batch-setup" aria-label={t('batchSetup')}>
              <div className="batch-step batch-controls" data-current={step === 1 || undefined}>
                <h2>{t('batchLoadFasta')}</h2>

                <label
                  className="compact-dropzone"
                  data-dropping={dropping === 'fasta' || undefined}
                  data-disabled={unavailable || undefined}
                  {...dropzoneHandlers('fasta')}
                >
                  <input
                    type="file"
                    aria-label={t('batchLoadFasta')}
                    accept={FASTA_FILE_TYPES}
                    multiple
                    disabled={unavailable}
                    onChange={(event) => {
                      loadFasta([...(event.currentTarget.files ?? [])]);
                      event.currentTarget.value = '';
                    }}
                  />
                  <Icon name="upload" size={22} />
                  <span>
                    <strong>{t('batchFastaDrop')}</strong>
                    <small>{t('batchFastaHint')}</small>
                  </span>
                </label>
                <label className="switch-row switch-control">
                  <span>
                    <strong>{t('batchAutoPair')}</strong>
                    <small>{t('batchAutoPairHint')}</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={autoPair}
                    disabled={unavailable}
                    onChange={(event) => setAutoPair(event.currentTarget.checked)}
                  />
                </label>
              </div>
              <div className="batch-step batch-controls" data-current={step === 2 || undefined}>
                <h2>{t('batchLoadTable')}</h2>
                <label
                  className="dropzone"
                  data-dropping={dropping === 'table' || undefined}
                  data-disabled={unavailable || undefined}
                  {...dropzoneHandlers('table')}
                >
                  <input
                    type="file"
                    aria-label={t('batchTableFile')}
                    accept={TABLE_TYPES}
                    disabled={unavailable}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      if (file) loadTable(file);
                      event.currentTarget.value = '';
                    }}
                  />
                  <Icon name="upload" size={22} />
                  <span>
                    <strong>{filename || t('batchTableDrop')}</strong>
                    {table
                      ? t('batchTableShape', { rows: table.rows.length, columns: table.headers.length })
                      : t(busy === 'batchReading' ? 'batchReading' : 'batchTableHint')}
                  </span>
                </label>
                <section
                  aria-label={t(sequenceColumns ? 'batchSequenceHeading' : 'batchChooseColumns')}
                  aria-disabled={!table}
                >
                  {sequenceColumns && table ? (
                    <>
                      {inferBatchMapping(table).abml >= 0 && (
                        <label className="field stacked">
                          {t('batchAbmlColumn')}
                          <select
                            value={-1}
                            disabled={unavailable}
                            onChange={(event) => {
                              setMapping({ ...mapping, abml: Number(event.target.value) });
                            }}
                          >
                            <option value={-1}>{t('batchChooseColumn')}</option>
                            {table.headers.map((header, index) => (
                              <option key={index} value={index}>
                                {header || t('batchColumn', { number: index + 1 })}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <p className="hint">{t('batchSequenceHint')}</p>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={autoPair}
                          disabled={unavailable}
                          onChange={(event) => setAutoPair(event.currentTarget.checked)}
                        />
                        {t('batchAutoPair')}
                      </label>
                      <button
                        type="button"
                        className="primary batch-run"
                        disabled={!sequenceEndpoint.trim() || unavailable}
                        onClick={() => {
                          run('batchAnnotating', {
                            kind: 'annotate',
                            autoPair,
                            table,
                            columns: sequenceColumns,
                            endpoint: sequenceEndpoint.trim(),
                            language,
                          });
                        }}
                      >
                        {t('batchAnnotate')}
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="mapping">
                        {(['id', 'abml'] as const).map((field) => (
                          <label key={field} className="field stacked">
                            {t(field === 'id' ? 'batchIdColumn' : 'batchAbmlColumn')}
                            <select
                              disabled={unavailable || !table}
                              value={mapping[field]}
                              onChange={(event) => {
                                setMapping({ ...mapping, [field]: Number(event.target.value) });
                              }}
                            >
                              <option value={-1}>{field === 'abml' && table && sequenceBatchColumns(table, -1) ? t('sequence') : t('batchChooseColumn')}</option>
                              {table?.headers.map((header, index) => (
                                <option key={index} value={index}>
                                  {header || t('batchColumn', { number: index + 1 })}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="primary batch-run"
                        disabled={!table || !validMapping || unavailable}
                        onClick={() => {
                          if (!table) return;
                          run('batchRendering', { kind: 'render', table, mapping });
                        }}
                      >
                        {t('batchRender')}
                      </button>
                    </>
                  )}
                </section>
              </div>
            </section>
            <input
              hidden
              ref={importInput}
              type="file"
              multiple
              accept={FASTA_FILE_TYPES + ',' + TABLE_TYPES}
              onChange={(e) => {
                importFiles([...(e.target.files ?? [])]);
                e.target.value = '';
              }}
            />
            <section className="batch-results" aria-label={t('batchResults')} data-current={step === 3 || undefined}>
              <header className="results-bar">
                <div>
                  <h2>{t('batchResults')}</h2>
                  <p role="status">
                    {pdfRowName ? (
                      t('batchDownloadingRowPdf', { filename: pdfRowName })
                    ) : (
                      <>
                        {t(statusKey)}
                        {resultCount ? ` ${resultCount}` : ''}
                        {progress?.pairing && t('pairPhase')}
                        {progress ? ` (${t('batchProgress', { done: progress.done, total: progress.total })})` : ''}
                      </>
                    )}
                  </p>
                </div>
                {exportState !== 'idle' && <button disabled={exportState === 'aborting'} onClick={() => {
                  setExportState('aborting');
                  exporting.current?.abort();
                }}>{t(exportState === 'aborting' ? 'iaAborting' : 'abortDownload')}</button>}
                {!busy && counts.unfinished > 0 && local.input && current && (
                  <button
                    onClick={() => {
                      const input = local.input!;
                      const ids = new Set(rows.filter(needsRetry).map((r) => r.id));
                      const table = {
                        ...input.table,
                        rows: input.table.rows.filter((row) => ids.has(row[input.columns[0]!]!.trim())),
                      };
                      run(
                        'batchAnnotating',
                        { ...input, table, autoPair: retryPair || !!input.autoPair, language, endpoint: sequenceEndpoint.trim() },
                        { retryId: current.id }
                      );
                    }}
                  >
                    {t(retryPair ? 'iaRetryPair' : 'retryAnnotation')}
                  </button>
                )}
                {!busy && counts.unfinished > 0 && fastaFiles.current.size > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      run(
                        'batchAnnotating',
                        {
                          kind: 'fasta',
                          files: [...fastaFiles.current.values()],
                          mode: 'append',
                          retry: true,
                          autoPair: retryPair || autoPair,
                          endpoint: sequenceEndpoint.trim(),
                          language,
                        },
                        { files: new Map(fastaFiles.current) }
                      )
                    }
                  >
                    {t(retryPair ? 'iaRetryPair' : 'retryAnnotation')}
                  </button>
                )}
                {busy === 'batchAnnotating' && (
                  <button type="button" onClick={() => worker.current?.postMessage({ kind: 'stop' })}>
                    {t('stopAnnotation')}
                  </button>
                )}

                <div className="row wrap">
                  {visibleGroups.length > 1 && (
                    <ExportDropdown
                      all
                      valid={visibleGroups.some((g) =>
                        g.rows.some((r) => !r.skipped && ['pass', 'warning'].includes(r.status))
                      )}
                      disabled={unavailable}
                      run={(kind) => void download(kind, visibleGroups)}
                    />
                  )}
                  <button disabled={!groups.length || unavailable} onClick={() => void remove()}>
                    {t('bdClear')}
                  </button>
                </div>
              </header>
              {error && (
                <p className="alert" role="alert">
                  {error}
                  <button onClick={() => setError('')}>{t('dismissToast')}</button>
                </p>
              )}
              {workerFailed && (
                <button
                  onClick={() => {
                    setWorkerFailed(false);
                    setError('');
                    restored.current.clear();
                    setWorkerEpoch((n) => n + 1);
                  }}
                >
                  {t('restartWorker')}
                </button>
              )}
              {!groups.length && <div className="results-empty">{t('batchEmpty')}</div>}
              <div className="bd-bar">
                {groups.length > 0 && !visibleGroups.length && <small>{t('iaNoGroups')} <button onClick={() => setSourceFilter('')}>{t('iaShowAll')}</button></small>}
                <label>
                  {t('iaSource')}{' '}
                  <select
                    disabled={unavailable}
                    value={sourceFilter}
                    onChange={(e) => {
                      const value = e.target.value;
                      select(groups.find((g) => !value || g.origin === value)?.id ?? null);
                      setSourceFilter(value);
                    }}
                  >
                    <option value="">{t('batchAll')}</option>
                    {Object.entries(label).map(([value, key]) => (
                      <option key={value} value={value}>
                        {t(key)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {visibleGroups.map((g) => (
                <div key={g.id} className="bd-group" data-selected={g === current}>
                  <div className="bd-bar">
                    <button
                      disabled={unavailable}
                      aria-expanded={current === g}
                      onClick={() => select(g === current ? null : g.id)}
                    >
                      {current === g ? '▾' : '▸'} {t(label[g.origin])} · {g.rows.length}
                    </button>
                    <input
                      aria-label={t('batchRename')}
                      key={g.name}
                      defaultValue={g.name}
                      maxLength={120}
                      onKeyDown={e => {
                        if (e.key === 'Escape') e.currentTarget.value = g.name;
                        if (e.key === 'Escape' || e.key === 'Enter') e.currentTarget.blur();
                      }}
                      onBlur={e => {
                        const name = e.currentTarget.value.trim() || g.name || t(label[g.origin]);
                        e.currentTarget.value = name;
                        if (name !== g.name) change(g.id, x => ({ ...x, name }));
                      }}
                    />
                    <small>{new Date(g.created).toLocaleString(language)}</small>
                    <ExportDropdown
                      all={false}
                      valid={g.rows.some((r) => !r.skipped && ['pass', 'warning'].includes(r.status))}
                      disabled={unavailable || !g.rows.length}
                      run={(kind) => void download(kind, [g])}
                    />
                    <button disabled={unavailable} aria-label={t('bdDelete')} onClick={() => void remove(g.id)}>
                      ×
                    </button>
                  </div>
                  {current === g && (
                    <>
                      <div className="segmented filters" role="group" aria-label={t('batchFilter')}>
                        {(
                          (g.origin === 'assembled'
                            ? ['all', 'ready', 'warning', 'skipped']
                            : ['all', 'ready', 'review', 'warning', 'error', 'unfinished', 'scope']) as Filter[]
                        ).map((v) => (
                          <button
                            key={v}
                            aria-pressed={filter === v}
                            disabled={filter !== v && !views[v].length}
                            onClick={() => {
                              setFilter(v);
                              setPage(0);
                            }}
                          >
                            {t(
                              v === 'ready'
                                ? g.origin === 'assembled'
                                  ? 'bdGenerated'
                                  : 'bdParsed'
                                : v === 'review'
                                  ? 'bdReview'
                                  : v === 'skipped'
                                    ? 'bdSkipped'
                                    : v === 'all'
                                      ? 'batchAll'
                                      : v === 'scope'
                                        ? 'batchOutside'
                                        : STATUS[v].label
                            )}{' '}
                            <span className="count">{views[v].length}</span>
                          </button>
                        ))}
                      </div>
                      <div className="batch-table">
                        <table>
                          <thead>
                            <tr>
                              <th scope="col">{t('batchRow')}</th>
                              <th scope="col">{t('moleculeName')}</th>
                              <th scope="col">{t('batchStructure')}</th>
                              <th scope="col">{t('batchStatus')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {visible.slice(activePage * PAGE_SIZE, (activePage + 1) * PAGE_SIZE).map((row) => {
                              const canEditRows = complete && !row.skipped && !unavailable && row.status !== 'unfinished';
                              const localizedReasons = row.statusReasons.map((reason) =>
                                reason === 'CL_MUTATION_RESET'
                                  ? t('bdReset')
                                  : reason === 'CHECK_ELBOW'
                                    ? t('bdElbow')
                                    : reason === 'SLOT_KIND_MISMATCH'
                                      ? t('bdKind')
                                      : reason === 'COMMON_LIGHT_CONFLICT'
                                        ? t('bdCommon')
                                        : batchReviewNote(t, reason, row.diagnostics)
                              );
                              const reasons = row.classificationReviews.length
                                ? [t('vhhReviewTitle'), ...localizedReasons]
                                : localizedReasons;
                              const hiddenReasons = reasons.slice(2);
                              return (
                                <tr key={row.index} className={row.skipped ? 'bd-skipped' : ''}>
                                  <td className="numeric">{row.index + 1}</td>
                                  <th scope="row">
                                    {rename?.index === row.index ? (
                                      <form
                                        className="row wrap"
                                        onSubmit={(event) => {
                                          event.preventDefault();
                                          saveRename(row, rename.name);
                                        }}
                                        onKeyDown={(event) => {
                                          if (event.key === 'Escape') {
                                            event.preventDefault();
                                            setRename(undefined);
                                          }
                                        }}
                                      >
                                        <input
                                          autoFocus
                                          className="inline-name-input"
                                          aria-label={t('moleculeName')}
                                          maxLength={MAX_MOLECULE_NAME_LENGTH}
                                          value={rename.name}
                                          disabled={unavailable}
                                          onFocus={(event) => event.currentTarget.select()}
                                          onChange={(event) =>
                                            setRename({ index: row.index, name: event.currentTarget.value })
                                          }
                                        />
                                        <button className="batch-edit" type="submit" disabled={unavailable}>
                                          {t('batchSaveName')}
                                        </button>
                                        <button className="batch-edit" type="button" onClick={() => setRename(undefined)}>
                                          {t('batchCancelRename')}
                                        </button>
                                      </form>
                                    ) : (
                                      <div className="batch-row-actions">
                                        <button
                                          type="button"
                                          className="link"
                                          disabled={!canEditRows}
                                          onClick={() => openRow(row)}
                                        >
                                          {row.id}
                                        </button>
                                        <AbmlCopy
                                          source={
                                            !unavailable && !row.skipped && ['pass', 'warning'].includes(row.status)
                                              ? row.source
                                              : ''
                                          }
                                        />
                                        <button
                                          type="button"
                                          className="batch-edit"
                                          disabled={!canEditRows}
                                          aria-label={t('batchRenameRow', { name: row.id })}
                                          onClick={() => setRename({ index: row.index, name: row.id })}
                                        >
                                          {t('batchRename')}
                                        </button>
                                        <button
                                          type="button"
                                          className="batch-edit batch-download-pdf"
                                          disabled={!canEditRows}
                                          aria-label={t('batchDownloadRowPdf', { number: row.index + 1, name: row.id })}
                                          onClick={() => void downloadPdf(row)}
                                        >
                                          {t('batchRowPdf')}
                                        </button>
                                      </div>
                                    )}
                                  </th>
                                  <td className="batch-thumb">
                                    {row.svg ? (
                                      <button
                                        type="button"
                                        disabled={!canEditRows}
                                        aria-label={t('batchOpenStructure', { number: row.index + 1, name: row.id })}
                                        data-hint={t('batchOpenStructureHint')}
                                        onClick={() => openRow(row)}
                                      >
                                        <DiagramImage alt="" svg={row.svg} />
                                      </button>
                                    ) : (
                                      <span className="hint">{t('batchNoDiagram')}</span>
                                    )}
                                  </td>
                                  <td className={`batch-${row.status}`}>
                                    <div className="status-cell-stack">
                                      <div className="status-badges">
                                        <span className="status-pill">
                                          <Icon name={STATUS[row.status].icon} />
                                          {t(row.skipped ? 'bdSkipped' : STATUS[row.status].label)}
                                        </span>
                                        {row.autoPaired && <span className="paired-tag">{t('batchPaired')}</span>}
                                        {Boolean(drafts.current.get(row.index)?.past.length) && (
                                          <span className="edited-tag">{t('batchEdited')}</span>
                                        )}
                                      </div>
                                      {row.status !== 'pass' && reasons.length > 0 && (
                                        <ul className="status-reasons">
                                          {reasons.slice(0, 2).map((reason) => (
                                            <li key={reason}>{reason}</li>
                                          ))}
                                        </ul>
                                      )}
                                      {row.status !== 'pass' && hiddenReasons.length > 0 && (
                                        <details className="status-reason-more">
                                          <summary>{t('batchMoreReasons', { count: hiddenReasons.length })}</summary>
                                          <ul>
                                            {hiddenReasons.map((reason) => (
                                              <li key={reason}>{reason}</li>
                                            ))}
                                          </ul>
                                        </details>
                                      )}
                                      {row.changes?.map((c) => (
                                        <small key={c}>{c}</small>
                                      ))}
                                      {!!row.information?.length && (
                                        <details className="status-reason-more">
                                          <summary>
                                            {t('reviewInfo')} ({row.information.length})
                                          </summary>
                                          <ul>
                                            {row.information.map((note) => (
                                              <li key={note}>{batchReviewNote(t, note, row.diagnostics)}</li>
                                            ))}
                                          </ul>
                                        </details>
                                      )}
                                      {row.classificationReviews.map((group) => (
                                        <VhhReview
                                          key={group.domainIds[0]}
                                          group={group}
                                          language={language}
                                          inline
                                          disabled={!canEditRows}
                                          onResolve={(action) => resolveVhh(row, group.domainIds[0]!, action)}
                                        />
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <nav className="row batch-pages" aria-label={t('batchPages')}>
                        <button type="button" disabled={activePage === 0} onClick={() => setPage(activePage - 1)}>
                          {t('batchPrevious')}
                        </button>
                        <span>{t('iaRange', { start: activePage * PAGE_SIZE + 1, end: Math.min(visible.length, (activePage + 1) * PAGE_SIZE), total: visible.length })}</span>
                        <select aria-label={t('batchPages')} value={activePage} onChange={e => setPage(Number(e.target.value))}>
                          {Array.from({ length: pageCount }, (_, i) => <option value={i} key={i}>{t('batchPage', { page: i + 1, total: pageCount })}</option>)}
                        </select>
                        <button type="button" disabled={activePage + 1 >= pageCount} onClick={() => setPage(activePage + 1)}>
                          {t('batchNext')}
                        </button>
                      </nav>
                    </>
                  )}
                </div>
              ))}
            </section>
          </main>
        </div>
      </div>
      {editing && editingActive && (
        <div className="workspace-view batch-row-view" data-active={active} inert={!active}>
          <Editor
            onImport={onImport}
            onExport={onExport}
            key={editing.row.index}
            active={active}
            toolbar={toolbar}
            notify={notify}
            language={language}
            batch={{
              id: t('bdParse') + ' / ' + current?.name,
              history: editing.start,
              ...(editing.row.annotationEndpoint ? { annotationEndpoint: editing.row.annotationEndpoint } : {}),
              onHistoryChange: (history) => {
                const i = editing.row.index;
                if (drafts.current.get(i) === history) return;
                drafts.current.set(i, history);
                if (history === editing.start) return;
                const { text, validText, ...project } = history.present;
                setRows((prior) =>
                  prior.map((r) =>
                    r.index === i
                      ? {
                          ...r,
                          ...project,
                          sequences: project.sequences,
                          domainMetadata: project.domainMetadata,
                          annotations: project.annotations,
                          domainAnnotations: project.domainAnnotations,
                          id: project.moleculeName || r.id,
                          source: text,
                          ...(text === validText ? {} : { status: 'error' as const, draftBase: validText }),
                        }
                      : r
                  )
                );
              },
              onBack: () => onEditingChange(false),
            }}
          />
        </div>
      )}
    </div>
  );
}
