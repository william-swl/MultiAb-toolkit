import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { inferBatchMapping, MAX_BATCH_BYTES } from '@multiab/core';
import type { BatchMapping, BatchResult, BatchTable } from '@multiab/core';
import { Editor } from './editor';
import type { EditorSnapshot } from './editor-state';
import type { BatchDisplayRow, BatchReply, BatchRequest } from './batch-worker';
import { sequenceBatchColumns } from './batch-sequences';
import type { LanguagePreference } from './sequence-import-language';
import { loadAnnotationEndpoint } from './sequence-request';
import { diagramPng, downloadBlob } from './export';
import { storeZip } from './zip';
import { ButtonHints, Icon, TopBar } from './ui';
import type { IconName } from './ui';

const PAGE_SIZE = 20;
const STATUS: Record<BatchResult['status'], { label: string; icon: IconName }> = {
  pass: { label: 'Passed', icon: 'check' }, warning: { label: 'Warning', icon: 'warning' }, error: { label: 'Error', icon: 'error' },
};
const TABLE_TYPES = '.csv,.tsv,.tab,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
type Filter = 'all' | BatchResult['status'];

interface BatchProps extends LanguagePreference { onMode: (mode: 'editor' | 'batch') => void; theme: 'light' | 'dark'; onToggleTheme: () => void }

export function Batch({ onMode, theme, onToggleTheme, language, onLanguageChange }: BatchProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const worker = useRef<Worker | null>(null);
  const [table, setTable] = useState<BatchTable>();
  const [mapping, setMapping] = useState<BatchMapping>({ id: -1, abml: -1 });
  const [rows, setRows] = useState<BatchDisplayRow[]>([]);
  const [sequenceEndpoint, setSequenceEndpoint] = useState(loadAnnotationEndpoint);
  const [drafts, setDrafts] = useState<Record<number, EditorSnapshot>>({});
  const [filename, setFilename] = useState('');
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<BatchDisplayRow>();
  const [complete, setComplete] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [workerFailed, setWorkerFailed] = useState(false);

  useEffect(() => {
    function onFailure() {
      worker.current?.terminate();
      worker.current = null;
      setWorkerFailed(true);
      setError('The batch worker stopped. Reload the page to try again.');
      setBusy('');
      setProgress('');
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
      switch (data.kind) {
        case 'table': setTable(data.table); setMapping(data.mapping); break;
        case 'annotating': setProgress(`${data.done} / ${data.total} molecules`); break;
        case 'rows': setRows((prior) => [...prior, ...data.rows]); break;
        case 'edited': setRows((prior) => prior.map((row) => row.index === data.row.index ? data.row : row)); break;
        case 'exported':
          downloadBlob(new Blob([data.content], { type: 'text/csv;charset=utf-8' }), 'multiab-results.csv');
          break;
        case 'error': setError(data.message); setBusy(''); setProgress(''); break;
        case 'done':
          setProgress('');
          setBusy((task) => task === 'Rendering' || task === 'Annotating sequences' ? 'Rendered' : '');
          break;
      }
    };
    instance.onerror = onFailure;
    instance.onmessageerror = onFailure;
    return () => { instance.terminate(); worker.current = null; };
  }, []);

  useEffect(() => {
    if (busy === 'Rendered') { setComplete(true); setBusy(''); }
  }, [busy]);

  useEffect(() => {
    if (!table && !busy && !editing && !rows.length) return;
    const confirmUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', confirmUnload);
    return () => window.removeEventListener('beforeunload', confirmUnload);
  }, [table, busy, editing, rows.length]);

  function run(task: string, request: BatchRequest) {
    const instance = worker.current;
    if (!instance) return;
    try {
      instance.postMessage(request);
      setBusy(task);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not start batch processing.');
    }
  }

  function resetRows() {
    setRows([]);
    setDrafts({});
    setComplete(false);
    setPage(0);
    setFilter('all');
  }

  function load(file: File) {
    if (file.size > MAX_BATCH_BYTES) { setError('Choose a table file no larger than 10 MB.'); return; }
    setFilename(file.name);
    setTable(undefined);
    resetRows();
    run('Reading', { kind: 'read', file, separator: /\.tsv$|\.tab$/i.test(file.name) || file.type === 'text/tab-separated-values' ? '\t' : ',' });
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDropping(false);
    const file = event.dataTransfer.files[0];
    if (!file || busy || workerFailed) return;
    if (!/\.(csv|tsv|tab|xlsx)$/i.test(file.name)) { setError('Drop a CSV, TSV or XLSX file.'); return; }
    load(file);
  }

  async function downloadPdf() {
    setBusy('Preparing PDF');
    setError('');
    try {
      const { batchPdf } = await import('./batch-pdf');
      const pdf = await batchPdf(rows, (count) => setProgress(`${count} / ${rows.length}`));
      downloadBlob(pdf, 'multiab-batch.pdf');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not export PDF.'); }
    finally { setBusy(''); setProgress(''); }
  }

  async function archive(format: 'svg' | 'png') {
    setBusy('Archiving');
    setError('');
    try {
      const files = [];
      for (const row of rows) {
        if (!row.svg) continue;
        setProgress(`${row.index + 1} / ${rows.length}`);
        const id = row.id.replace(/[^\p{L}\p{N}_.-]+/gu, '-').slice(0, 80);
        files.push({ name: `${row.index + 1}-${id}.${format}`, data: format === 'png' ? await diagramPng(row.svg) : new Blob([row.svg], { type: 'image/svg+xml' }) });
      }
      downloadBlob(await storeZip(files), `multiab-${format}.zip`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not export ZIP.'); }
    finally { setBusy(''); setProgress(''); }
  }

  const counts = { all: rows.length, pass: 0, warning: 0, error: 0 };
  for (const row of rows) counts[row.status]++;
  const visible = filter === 'all' ? rows : rows.filter(({ status }) => status === filter);
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount - 1);
  useEffect(() => {
    if (page !== activePage) setPage(activePage);
  }, [page, activePage]);

  const sequenceColumns = table && sequenceBatchColumns(table, mapping.abml);
  if (editing) return <Editor key={editing.index} theme={theme} onToggleTheme={onToggleTheme} language={language} onLanguageChange={onLanguageChange} batch={{
    id: editing.id,
    ...(sequenceColumns ? { annotationEndpoint: sequenceEndpoint.trim() } : {}),
    snapshot: drafts[editing.index] ?? { text: editing.source, validText: editing.svg ? editing.source : '', pins: {},
      ...(editing.provenance ? { provenance: editing.provenance } : {}),
      ...(editing.annotations ? { annotations: editing.annotations } : {}),
      ...(editing.domainAnnotations?.length ? { domainAnnotations: editing.domainAnnotations } : {}) },
    onCancel: () => setEditing(undefined),
    onSave: (snapshot) => {
      if (!worker.current) { setEditing(undefined); return; }
      setDrafts((prior) => ({ ...prior, [editing.index]: snapshot }));
      setEditing(undefined);
      run('Saving row', { kind: 'edit', row: { index: editing.index, id: editing.id, original: editing.original, source: snapshot.text },
        pins: snapshot.pins, provenance: snapshot.provenance, annotations: snapshot.annotations, domainAnnotations: snapshot.domainAnnotations });
    },
  }} />;

  const validMapping = mapping.id >= 0 && mapping.abml >= 0 && mapping.id !== mapping.abml;
  const canEditRows = complete && !busy && !workerFailed;
  const rerunReplacesEdits = complete && Object.keys(drafts).length > 0;
  const state = (workerFailed && 'Worker unavailable') || busy || (complete ? 'Rendered' : filename ? 'Imported' : 'No table loaded');
  const resultCount = sequenceColumns ? `${rows.length} ${rows.length === 1 ? 'molecule' : 'molecules'}`
    : table ? `${rows.length} / ${table.rows.length} rows` : '';
  const step = complete ? 3 : table ? 2 : 1;

  return <div className="app batch-app" data-theme={theme} ref={rootRef}>
    <ButtonHints root={rootRef}/>
    <TopBar mode="batch" theme={theme} onToggleTheme={onToggleTheme} onMode={onMode}/>
    <main className="batch-main">
      <section className="batch-setup" aria-label="Batch setup">
        <div className="batch-step batch-controls" data-current={step === 1 || undefined}>
          <h2><span className="step-number">1</span>Load a table</h2>
          <label className="dropzone" data-dropping={dropping || undefined} data-disabled={busy || workerFailed ? true : undefined}
            onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDropping(true); } }}
            onDragLeave={(event) => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDropping(false); }} onDrop={onDrop}>
            <input type="file" aria-label="Table file" accept={TABLE_TYPES} disabled={!!busy || workerFailed} onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) load(file);
              event.currentTarget.value = '';
            }} />
            <Icon name="upload" size={22}/>
            {filename ? <span><strong>{filename}</strong>{table ? `${table.rows.length} rows, ${table.headers.length} columns` : busy ? 'Reading…' : 'Table unavailable'}</span>
              : <span><strong>Drop a CSV, TSV or XLSX file</strong>Use AbML or an ID, Chain and Sequence table.</span>}
          </label>
        </div>
        <div className="batch-step" data-current={step === 2 || undefined} aria-disabled={!table}>
          {sequenceColumns && table ? <>
            <h2><span className="step-number">2</span>Annotate sequences</h2>
            {inferBatchMapping(table).abml >= 0 && <label className="field stacked">AbML column
              <select value={-1} disabled={!!busy || workerFailed} onChange={event => {
                setMapping({ ...mapping, abml: Number(event.target.value) });
                resetRows();
              }}><option value={-1}>Choose a column</option>{table.headers.map((header, index) =>
                <option key={index} value={index}>{header || `Column ${index + 1}`}</option>)}</select>
            </label>}
            <label className="field stacked">Sequence service URL
              <input type="url" value={sequenceEndpoint} disabled={!!busy || workerFailed} onChange={(event) => setSequenceEndpoint(event.target.value)} />
            </label>
            <p className="hint">Annotate sends the sequence table to this service. Rows with the same ID form one molecule.</p>
            <button type="button" className="primary" disabled={!sequenceEndpoint.trim() || !!busy || workerFailed}
              aria-describedby={rerunReplacesEdits ? 'batch-rerun-note' : undefined} onClick={() => {
                resetRows();
                run('Annotating sequences', { kind: 'annotate', table, columns: sequenceColumns, endpoint: sequenceEndpoint.trim(), language });
              }}>{complete ? 'Re-annotate and render' : 'Annotate and render'}</button>
          </> : <>
            <h2><span className="step-number">2</span>Choose columns</h2>
            <div className="mapping">
              {(['id', 'abml'] as const).map((field) => <label key={field} className="field stacked">{field === 'id' ? 'ID column' : 'AbML column'}
                <select disabled={!!busy || workerFailed || !table} value={mapping[field]} onChange={(event) => {
                  setMapping({ ...mapping, [field]: Number(event.target.value) });
                  resetRows();
                }}><option value={-1}>Choose a column</option>{table?.headers.map((header, index) => <option key={index} value={index}>{header || `Column ${index + 1}`}</option>)}</select></label>)}
            </div>
            <button type="button" className="primary" disabled={!table || !validMapping || !!busy || workerFailed}
              aria-describedby={rerunReplacesEdits ? 'batch-rerun-note' : undefined} onClick={() => {
                if (!table) return;
                resetRows();
                run('Rendering', { kind: 'render', table, mapping });
              }}>{complete ? 'Re-render rows' : 'Render rows'}</button>
          </>}
          {rerunReplacesEdits && <p id="batch-rerun-note" className="hint">Running again uses the uploaded table and replaces saved row edits.</p>}
        </div>
      </section>

      <section className="batch-results" aria-label="Batch results" data-current={step === 3 || undefined}>
        <header className="results-bar">
          <div>
            <h2><span className="step-number">3</span>Review and export</h2>
            <p role="status">{state}{resultCount ? ` ${resultCount}` : ''}{progress ? ` (${progress})` : ''}</p>
          </div>
          {complete && <div className="row wrap" role="group" aria-label="Batch exports">
            <button type="button" className="primary" disabled={!!busy} onClick={() => void downloadPdf()}>Download batch PDF</button>
            <button type="button" disabled={!!busy || workerFailed} onClick={() => run('Preparing CSV', { kind: 'export', format: 'csv' })}>Results CSV</button>
            {(['svg', 'png'] as const).map((format) => <button type="button" key={format} disabled={!!busy || !rows.some(({ svg }) => svg)} onClick={() => void archive(format)}>{format.toUpperCase()} ZIP</button>)}
          </div>}
        </header>
        {error && <p className="alert" role="alert"><Icon name="error"/>{error}</p>}
        {rows.length > 0 ? <>
          <div className="segmented filters" role="group" aria-label="Filter rows">
            {(['all', 'pass', 'warning', 'error'] as const).map((value) => <button type="button" key={value} aria-pressed={filter === value} disabled={value !== 'all' && !counts[value]}
              onClick={() => { setFilter(value); setPage(0); }}>{value === 'all' ? 'All' : STATUS[value].label}<span className="count">{counts[value]}</span></button>)}
          </div>
          <div className="batch-table"><table>
            <thead><tr><th scope="col">Row</th><th scope="col">ID</th><th scope="col">Structure</th><th scope="col">Status</th><th scope="col">Diagnostics</th></tr></thead>
            <tbody>{visible.slice(activePage * PAGE_SIZE, (activePage + 1) * PAGE_SIZE).map((row) => <tr key={row.index}>
              <td className="numeric">{row.index + 1}</td>
              <th scope="row"><div className="row wrap">
                <button type="button" className="link" disabled={!canEditRows} title="Open this row in the editor" onClick={() => setEditing(row)}>{row.id}</button>
                <button type="button" className="batch-edit" disabled={!canEditRows} aria-label={`Edit row ${row.index + 1}: ${row.id}`} onClick={() => setEditing(row)}>Edit</button>
              </div></th>
              <td className="batch-thumb">{row.svg ? <button type="button" disabled={!canEditRows} aria-label={`Open structure for row ${row.index + 1}: ${row.id}`}
                title="Open this row in the editor. Exports render on light paper." onClick={() => setEditing(row)}>
                <img alt="" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(row.svg)}`} />
              </button> : <span className="hint">No diagram</span>}</td>
              <td className={`batch-${row.status}`}><span className="status-pill"><Icon name={STATUS[row.status].icon}/>{STATUS[row.status].label}</span></td>
              <td className="diagnostic-text">{row.messages.join('; ') || '—'}</td>
            </tr>)}</tbody>
          </table></div>
          <nav className="row batch-pages" aria-label="Batch pages">
            <button type="button" disabled={activePage === 0} onClick={() => setPage(activePage - 1)}>Previous</button>
            <span>Page {activePage + 1} of {pageCount}</span>
            <button type="button" disabled={activePage + 1 >= pageCount} onClick={() => setPage(activePage + 1)}>Next</button>
          </nav>
        </> : <div className="results-empty">
          <p>{table && !sequenceColumns ? 'Choose the ID and AbML columns, then render the rows.' : 'Rendered structures and diagnostics appear here.'}</p>
        </div>}
      </section>
    </main>
  </div>;
}
