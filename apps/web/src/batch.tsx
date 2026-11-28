import { useEffect, useRef, useState } from 'react';
import type { BatchMapping, BatchResult, BatchTable } from '@multiab/core';
import { Editor } from './editor';
import type { EditorSnapshot } from './editor-state';
import type { BatchReply, BatchRequest } from './batch-worker';
import { diagramPng, downloadBlob } from './export';
import { storeZip } from './zip';
import { SequenceImport } from './sequence-import';

const PAGE_SIZE = 20;
const STATUS = { pass: 'Passed', warning: 'Warning', error: 'Error' };

export function Batch({ onBack, theme, onToggleTheme }: { onBack: () => void; theme: 'light' | 'dark'; onToggleTheme: () => void }) {
  const worker = useRef<Worker | null>(null);
  const [table, setTable] = useState<BatchTable>();
  const [mapping, setMapping] = useState<BatchMapping>({ id: -1, abml: -1 });
  const [rows, setRows] = useState<BatchResult[]>([]);
  const [drafts, setDrafts] = useState<Record<number, EditorSnapshot>>({});
  const [filename, setFilename] = useState('');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<BatchResult>();
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    const instance = new Worker(new URL('./batch-worker.ts', import.meta.url), { type: 'module' });
    worker.current = instance;
    instance.onmessage = ({ data }: MessageEvent<BatchReply>) => {
      switch (data.kind) {
        case 'table': setTable(data.table); setMapping(data.mapping); break;
        case 'rows': setRows((prior) => [...prior, ...data.rows]); break;
        case 'edited': setRows((prior) => prior.map((row) => row.index === data.row.index ? data.row : row)); break;
        case 'exported':
          downloadBlob(new Blob([data.content], { type: 'text/csv;charset=utf-8' }), 'multiab-results.csv');
          break;
        case 'error': setError(data.message); setBusy(''); break;
        case 'done':
          setBusy((task) => task === 'Rendering' ? 'Rendered' : '');
          break;
      }
    };
    instance.onerror = () => { setError('The batch worker stopped. Reload and try again.'); setBusy(''); };
    return () => { instance.terminate(); worker.current = null; };
  }, []);

  useEffect(() => {
    if (busy === 'Rendered') { setComplete(true); setBusy(''); }
  }, [busy]);

  function run(task: string, request: BatchRequest) {
    setBusy(task);
    setError('');
    worker.current?.postMessage(request);
  }

  function resetRows() {
    setRows([]);
    setDrafts({});
    setComplete(false);
    setPage(0);
  }

  function load(file: File) {
    setFilename(file.name);
    setTable(undefined);
    resetRows();
    run('Reading', { kind: 'read', file, separator: /\.tsv$|\.tab$/i.test(file.name) || file.type === 'text/tab-separated-values' ? '\t' : ',' });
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

  if (editing) return <Editor key={editing.index} theme={theme} onToggleTheme={onToggleTheme} batch={{
    id: editing.id,
    snapshot: drafts[editing.index] ?? { text: editing.source, validText: editing.svg ? editing.source : '', pins: {} },
    onCancel: () => setEditing(undefined),
    onSave: (snapshot) => {
      setDrafts((prior) => ({ ...prior, [editing.index]: snapshot }));
      setEditing(undefined);
      run('Saving row', { kind: 'edit', row: { index: editing.index, id: editing.id, original: editing.original, source: snapshot.text }, pins: snapshot.pins });
    },
  }} />;

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const validMapping = mapping.id >= 0 && mapping.abml >= 0 && mapping.id !== mapping.abml;
  return <div className="app" data-theme={theme}>
    <header className="topbar">
      <div className="brand"><span className="brand-mark" aria-hidden="true">Y</span><div><h1>MultiAb Toolkit</h1><p>Batch structures</p></div></div>
      <div className="toolbar"><button onClick={onToggleTheme}>{theme === 'light' ? 'Dark theme' : 'Light theme'}</button><button onClick={onBack}>Back to editor</button></div>
    </header>
    <main className="batch-main">
      <div className="batch-controls">
        <label>CSV, TSV or XLSX<input type="file" accept=".csv,.tsv,.tab,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={!!busy} onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) load(file);
          event.currentTarget.value = '';
        }} /></label>
        {table && <>
          {(['id', 'abml'] as const).map((field) => <label key={field}>{field === 'id' ? 'ID column' : 'AbML column'}<select disabled={!!busy} value={mapping[field]} onChange={(event) => {
            setMapping({ ...mapping, [field]: Number(event.target.value) });
            resetRows();
          }}><option value={-1}>Choose a column</option>{table.headers.map((header, index) => <option key={index} value={index}>{header || `Column ${index + 1}`}</option>)}</select></label>)}
          <button disabled={!validMapping || !!busy || complete} onClick={() => { resetRows(); run('Rendering', { kind: 'render', table, mapping }); }}>Render rows</button>
        </>}
      </div>
      <SequenceImport disabled={!!busy} onImport={(nextTable, nextFilename) => {
        resetRows();
        setError('');
        setTable(nextTable);
        setMapping({ id: 0, abml: 1 });
        setFilename(nextFilename);
      }} />
      <div className="section-head">
        <p role="status">{busy || (complete ? 'Rendered' : filename ? 'Imported' : '')}{table ? ` ${rows.length} / ${table.rows.length} rows` : ''}{progress ? ` (${progress})` : ''}{filename ? ` · ${filename}` : ''}</p>
        {complete && <div className="toolbar" aria-label="Batch exports">
          <button disabled={!!busy} onClick={() => void downloadPdf()}>Download batch PDF</button>
          <button disabled={!!busy} onClick={() => run('Preparing CSV', { kind: 'export', format: 'csv' })}>Results CSV</button>
          {(['svg', 'png'] as const).map((format) => <button key={format} disabled={!!busy || !rows.some(({ svg }) => svg)} onClick={() => void archive(format)}>{format.toUpperCase()} ZIP</button>)}
        </div>}
      </div>
      {error && <p role="alert">{error}</p>}
      {rows.length > 0 && <>
        <div className="batch-table"><table><thead><tr><th scope="col">Row</th><th scope="col">ID</th><th scope="col">Structure</th><th scope="col">Status</th><th scope="col">Diagnostics</th></tr></thead>
          <tbody>{rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((row) => <tr key={row.index}>
            <td>{row.index + 1}</td><th scope="row"><button disabled={!complete || !!busy} onClick={() => setEditing(row)}>{row.id}</button></th>
            <td className="batch-thumb">{row.svg ? <img alt="Structure thumbnail" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(row.svg)}`} /> : '—'}</td>
            <td className={`batch-${row.status}`}>{STATUS[row.status]}</td><td>{row.messages.join(' · ') || '—'}</td>
          </tr>)}</tbody>
        </table></div>
        <nav className="toolbar batch-pages" aria-label="Batch pages"><button disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1} / {pageCount}</span><button disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}>Next</button></nav>
      </>}
    </main>
  </div>;
}
