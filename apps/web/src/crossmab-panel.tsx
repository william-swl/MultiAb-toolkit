import { useState } from 'react';
import { describeCrossMabBond } from '@multiab/core';
import type { CrossMabDetails } from '@multiab/core';
import { Panel } from './ui';

export function CrossMabPanel({ details, onExchange, onAnnotate }: {
  details: CrossMabDetails | undefined;
  onExchange: (details: CrossMabDetails) => void;
  onAnnotate: (upper: string, source: string) => boolean;
}) {
  const [upper, setUpper] = useState('');
  const [source, setSource] = useState('');
  const [open, setOpen] = useState(false);
  if (!details) return <Panel title="Fab hinge transfer" help="Record a source for the upper-hinge boundary and disulfide. The editor uses the recorded fragment to show which part of the hinge travels with CH1.">
    <p className="hint">Upper-hinge boundary and residue-level disulfide are unconfirmed.</p>
    <button type="button" data-hint="Enter the reviewed upper-hinge fragment and its source" onClick={() => setOpen((value) => !value)} aria-expanded={open}>Record boundary and bond</button>
    {open && <form className="crossmab-details" onSubmit={(event) => {
      event.preventDefault();
      if (onAnnotate(upper.trim().toUpperCase(), source.trim())) setOpen(false);
    }}>
      <label className="field stacked">Upper-hinge sequence<input value={upper} onChange={(event) => setUpper(event.currentTarget.value)} required maxLength={2500}/></label>
      <label className="field stacked">Source for the boundary and bond<input value={source} onChange={(event) => setSource(event.currentTarget.value)} required maxLength={500}/></label>
      <button type="submit" data-hint="Save the boundary and source with this arm">Save annotation</button>
    </form>}
  </Panel>;
  const { arm, crossed, upperEnd, upperAtChainEnd, canExchange } = details;
  const ch1End = upperEnd - arm.upper.length;
  return <Panel title={crossed ? 'CrossMab arm' : 'Conventional Fab arm'}>
    <dl className="crossmab-details" aria-label="Fab transfer details">
      <div><dt>CH1 and upper hinge</dt><dd>{crossed ? arm.shortName : arm.longName} · CH1 ends at {ch1End}</dd></div>
      <div><dt>Upper hinge</dt><dd><code>{arm.upper}</code> · residues {ch1End + 1}–{upperEnd}{upperAtChainEnd ? ' · chain end' : ''}</dd></div>
      <div><dt>Fab disulfide</dt><dd>{describeCrossMabBond(details)}</dd></div>
    </dl>
    {canExchange && <button type="button" title="Exchange CH1 and its upper hinge with CL" onClick={() => onExchange(details)}>{crossed ? 'Restore conventional Fab' : 'Create CrossMab arm'}</button>}
  </Panel>;
}
