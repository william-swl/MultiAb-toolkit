import { useState } from 'react';
import type { ReactElement } from 'react';
import { describeCrossMabBond } from '@multiab/core';
import type { CrossMabBoundaryOptions, CrossMabDetails } from '@multiab/core';
import { Panel } from './ui';

function CrossMabExchange({ details, disabled, onExchange }: {
  details: CrossMabDetails;
  disabled?: boolean;
  onExchange: (details: CrossMabDetails) => void;
}): ReactElement | null {
  if (!details.canExchange) return null;
  return <button type="button" disabled={disabled} onClick={() => onExchange(details)}>
    {details.crossed ? 'Restore conventional Fab' : 'Create CrossMab arm'}
  </button>;
}

export function CrossMabArmList({ arms, disabled, onExchange }: {
  arms: readonly CrossMabDetails[];
  disabled: boolean;
  onExchange: (details: CrossMabDetails) => void;
}): ReactElement {
  if (!arms.length) return <p className="hint">No Fab arms with recognized boundaries.</p>;
  return <ul className="fc-arm-list">{arms.map(details => <li key={`${details.arm.ch1}:${details.arm.cl}`}>
    <span>Chains {details.ch1.chain + 1} and {details.cl.chain + 1} · {details.crossed ? 'CrossMab' : 'Conventional Fab'}</span>
    {details.canExchange ? <CrossMabExchange details={details} disabled={disabled} onExchange={onExchange}/>
      : <small className="hint">Exchange unavailable for these boundaries.</small>}
  </li>)}</ul>;
}

export function CrossMabPanel({ details, onExchange, onAnnotate, showExchange = true }: {
  details: CrossMabDetails | undefined;
  onExchange: (details: CrossMabDetails) => void;
  onAnnotate: (upper: string | null, source: string, options: CrossMabBoundaryOptions) => boolean;
  showExchange?: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const { arm, crossed, upperEnd, upperAtChainEnd } = details ?? {};
  const ch1End = upperEnd === undefined || arm?.upper === null ? undefined : upperEnd - (arm?.upper?.length ?? 0);
  return <Panel title={crossed ? 'CrossMab arm' : details ? 'Conventional Fab arm' : 'Fab hinge transfer'}>
    {details && arm ? <dl className="crossmab-details" aria-label="Fab transfer details">
      <div><dt>CH1</dt><dd>{crossed ? arm.shortName : arm.longName}{ch1End === undefined ? '' : ` · CH1 ends at ${ch1End}`}</dd></div>
      <div><dt>Upper hinge</dt><dd>{arm.upper === null ? 'Transfer unknown' : arm.upper === '' ? 'No upper-hinge transfer' : <>
        <code>{arm.upper}</code> · residues {ch1End! + 1}–{upperEnd}{upperAtChainEnd ? ' · chain end' : ''}
      </>}</dd></div>
      <div><dt>Fab disulfide</dt><dd>{describeCrossMabBond(details)}</dd></div>
    </dl> : <p className="hint">Upper-hinge transfer and residue-level disulfide are unknown.</p>}
    {showExchange && details && <CrossMabExchange details={details} onExchange={onExchange}/>}
    <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open}>{arm ? 'Edit annotation' : 'Record boundary and bond'}</button>
    {open && <BoundaryForm details={details} save={(upper, source, options) => {
      if (onAnnotate(upper, source, options)) setOpen(false);
    }} />}
  </Panel>;
}

function BoundaryForm({ details, save }: {
  details: CrossMabDetails | undefined;
  save: (upper: string | null, source: string, options: CrossMabBoundaryOptions) => void;
}) {
  const arm = details?.arm;
  const [transfer, setTransfer] = useState(arm?.upper ? 'fragment' : arm?.upper === '' ? 'none' : 'unknown');
  const [upper, setUpper] = useState(arm?.upper ?? '');
  const [source, setSource] = useState(arm?.source ?? '');
  const [bond, setBond] = useState(arm?.bond === 'annotated' || false);
  const [ch1, setCh1] = useState(arm?.endpoints?.ch1.toString() ?? (bond ? arm?.ch1Sequence.length.toString() ?? '' : ''));
  const [cl, setCl] = useState(arm?.endpoints?.cl.toString() ?? (bond ? arm?.clSequence.length.toString() ?? '' : ''));
  return <form className="crossmab-details" onSubmit={event => {
    event.preventDefault();
    const fragment = transfer === 'fragment' ? upper.trim().toUpperCase() : transfer === 'none' ? '' : null;
    save(fragment, source.trim(), { boundaryOnly: !bond, ...(ch1 || cl ? { endpoints: { ch1: Number(ch1), cl: Number(cl) } } : {}) });
  }}>
    <label className="field stacked">Upper-hinge transfer<select value={transfer} onChange={event => setTransfer(event.currentTarget.value)}>
      <option value="unknown">Unknown</option><option value="none">No transfer</option><option value="fragment">Known fragment</option>
    </select></label>
    {transfer === 'fragment' && <label className="field stacked">Upper-hinge sequence<input value={upper} onChange={event => setUpper(event.currentTarget.value)} required maxLength={2500}/></label>}
    <label className="field stacked">Source<input value={source} onChange={event => setSource(event.currentTarget.value)} required maxLength={500}/></label>
    <label><input type="checkbox" checked={bond} onChange={event => setBond(event.currentTarget.checked)}/> Source annotates a Fab disulfide</label>
    <label className="field stacked">CH1 cysteine position in final ASEQ<input type="number" min={1} max={2500} value={ch1} onChange={event => setCh1(event.currentTarget.value)} required={bond || !!cl}/></label>
    <label className="field stacked">CL cysteine position in ASEQ<input type="number" min={1} max={2500} value={cl} onChange={event => setCl(event.currentTarget.value)} required={bond || !!ch1}/></label>
    <button type="submit">Save annotation</button>
  </form>;
}
