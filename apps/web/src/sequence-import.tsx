import { useState } from 'react';
import type { BatchTable } from '@multiab/core';

const MAX_SEQUENCE_CHARACTERS = 500_000;

interface SequenceMolecule { id: string; abml: string; pending: string[]; specificity_note: string }

function errorDetail(body: unknown): string {
  if (!body || typeof body !== 'object' || !('detail' in body)) return '';
  if (typeof body.detail === 'string') return body.detail;
  if (!Array.isArray(body.detail)) return '';
  return body.detail.flatMap((issue: unknown) => {
    if (!issue || typeof issue !== 'object' || !('msg' in issue) || typeof issue.msg !== 'string') return [];
    const field = 'loc' in issue && Array.isArray(issue.loc) ? issue.loc.slice(1).join('.') : '';
    return [field ? `${field}: ${issue.msg}` : issue.msg];
  }).join(' ');
}

function isMolecule(value: unknown): value is SequenceMolecule {
  return typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string' &&
    'abml' in value && typeof value.abml === 'string' && 'pending' in value && Array.isArray(value.pending) &&
    value.pending.every((item) => typeof item === 'string') && 'specificity_note' in value && typeof value.specificity_note === 'string';
}

export function SequenceImport({ onImport, disabled }: { onImport: (value: BatchTable, filename: string) => void; disabled: boolean }) {
  const [endpoint, setEndpoint] = useState('http://localhost:8000/v1/annotate');
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [result, setResult] = useState<{ filename: string; molecules: SequenceMolecule[] }>();

  async function submit(source: File) {
    setBusy(true);
    setMessage('');
    setResult(undefined);
    try {
      const limitMessage = 'Choose a sequence file with at most 500,000 characters.';
      if (source.size > MAX_SEQUENCE_CHARACTERS * 4 + 3) throw new Error(limitMessage);
      const text = await source.text();
      let characters = 0;
      for (const character of text) {
        if (++characters > MAX_SEQUENCE_CHARACTERS) throw new Error(limitMessage);
      }
      const url = new URL(endpoint);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if ((!local && url.protocol !== 'https:') || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Use a local HTTP address or an HTTPS service address without credentials.');
      const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(75_000), body: JSON.stringify({ text, format: /\.csv$/i.test(source.name) ? 'csv' : 'fasta', id: source.name.replace(/\.[^.]*$/, '').slice(0, 200) || 'Molecule 1' }) });
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        const detail = errorDetail(body);
        throw new Error(`Sequence service returned ${response.status}${detail ? `: ${detail}` : ''}`);
      }
      const body: unknown = await response.json();
      if (!body || typeof body !== 'object' || !('molecules' in body) || !Array.isArray(body.molecules) || !body.molecules.length || !body.molecules.every(isMolecule)) throw new Error('The service returned no usable molecules.');
      setResult({ filename: source.name, molecules: body.molecules });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Sequence annotation failed.');
    } finally { setBusy(false); }
  }

  return <details className="batch-step sequence-import">
    <summary><h2>Or start from sequences</h2><span className="hint">FASTA or ID, Chain, Sequence CSV</span></summary>
    <p className="hint">Sends the file to the annotation service at the address below. Use only a service you trust; local addresses stay on this computer.</p>
    <form onSubmit={(event) => { event.preventDefault(); if (file && !disabled) void submit(file); }}>
      <label className="field stacked">Service URL<input type="url" required value={endpoint} disabled={busy} onChange={(event) => setEndpoint(event.currentTarget.value)} /></label>
      <label className="field stacked">Sequence file<input type="file" accept=".fa,.faa,.fasta,.csv" disabled={busy} onChange={(event) => { setFile(event.currentTarget.files?.[0]); setResult(undefined); setMessage(''); }} /></label>
      <button type="submit" disabled={!file || busy || disabled}>{busy ? 'Annotating…' : 'Send for annotation'}</button>
    </form>
    {message && <p className="alert" role="alert">{message}</p>}
    {result && <div className="annotation-result">
      <details><summary>Review notes for {result.molecules.length} molecule{result.molecules.length === 1 ? '' : 's'}</summary><ul>{result.molecules.map((item, index) => <li key={index}><b>{item.id}</b> {[...item.pending, item.specificity_note].join(' ')}</li>)}</ul></details>
      <button type="button" className="primary" disabled={disabled} onClick={() => {
        onImport({ headers: ['ID', 'AbML'], rows: result.molecules.map(({ id, abml }) => [id, abml]) }, result.filename);
      }}>Use annotation results</button>
    </div>}
  </details>;
}
