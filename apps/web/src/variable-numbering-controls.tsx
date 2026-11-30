import { useState } from 'react';
import { formatVariableNumberingRows, VARIABLE_NUMBERING_SCHEMES } from '@multiab/core';
import type { VariableNumbering, VariableNumberingInput, VariableNumberingScheme } from '@multiab/core';

export type SaveVariableNumbering = (input: VariableNumberingInput | VariableNumberingScheme) => boolean;

function NumberingForm({ scheme, map, disabled, save }: {
  scheme: VariableNumberingScheme; map: VariableNumbering | undefined; disabled: boolean; save: SaveVariableNumbering;
}) {
  const initialRows = map ? formatVariableNumberingRows(map.residues) : '';
  const [source, setSource] = useState(map?.source ?? '');
  const [rows, setRows] = useState(initialRows);
  const [error, setError] = useState('');
  return <form className="cs-replacement" onSubmit={event => {
    event.preventDefault();
    setError('');
    try {
      if (!disabled && rows.trim() && source.trim()) save({ scheme, source, rows });
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Could not save numbering.');
    }
  }}>
    <label>Numbering source<input value={source} onChange={event => setSource(event.target.value)} disabled={disabled} /></label>
    <label>Numbering rows<textarea rows={3} spellCheck={false} autoCapitalize="off" value={rows}
      onChange={event => setRows(event.target.value)} disabled={disabled} aria-describedby="variable-numbering-row-format" /></label>
    <p id="variable-numbering-row-format">One per line: domain position, scheme label, observed amino acid, optional original amino acid. Example: <code>45 44A C G</code>. Leave unmapped positions out; this tool does not infer numbering.</p>
    {error && <p role="alert">{error}</p>}
    <div className="cs-junction-actions">
      <button type="submit" disabled={disabled || !rows.trim() || !source.trim() || (source === map?.source && rows === initialRows)}>Apply numbering</button>
      <button type="button" disabled={disabled} onClick={() => { if (save(scheme)) { setSource(''); setRows(''); } }}>Clear {scheme} declaration</button>
    </div>
  </form>;
}

export function VariableNumberingControls({ maps, disabled, save }: {
  maps: readonly VariableNumbering[]; disabled: boolean; save: SaveVariableNumbering;
}) {
  const [scheme, setScheme] = useState<VariableNumberingScheme>(maps[0]?.scheme ?? 'Kabat');
  const map = maps.find(entry => entry.scheme === scheme);
  return <details className="cs-junction"><summary>Edit variable numbering</summary>
    <label>Numbering scheme<select value={scheme} onChange={event => setScheme(event.target.value as VariableNumberingScheme)}>
      {VARIABLE_NUMBERING_SCHEMES.map(value => <option key={value}>{value}</option>)}
    </select></label>
    <NumberingForm key={`${scheme}:${map?.source ?? ''}:${map ? formatVariableNumberingRows(map.residues) : ''}`} scheme={scheme} map={map} disabled={disabled} save={save} />
  </details>;
}

export function numberingHeading(map: VariableNumbering): string {
  return `${map.scheme} numbering (${map.source}) · ${map.unnumbered} residues unnumbered`;
}

export function numberingLabels(map: VariableNumbering): string[] {
  return map.residues.map(({ position, insertion, observed, original, domainPosition, chainPosition }) =>
    `${position}${insertion} ${observed}${original ? ` (original ${original})` : ''}, domain residue ${domainPosition}, ${chainPosition === null ? 'chain position unresolved' : `chain residue ${chainPosition}`}`);
}
