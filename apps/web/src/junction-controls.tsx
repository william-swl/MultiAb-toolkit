import { useState } from 'react';
import { canEditJunction, getJunctionEdit } from '@multiab/core';
import type { AbmlMolecule, ChainSequence as Chain, ChainSequenceSegment as Segment } from '@multiab/core';
import './chain-sequence-panel.css';

type JunctionValue = { kind: 'insert' | 'substitute'; residue: string };
const domainName = (s: Segment) => `${s.domain.type}${s.domain.id === undefined ? '' : `(${s.domain.id})`}${s.domain.split === undefined ? '' : ` part ${s.domain.split}`}`;

export function JunctionControls({ chain, constant, neighbor, linker, molecule, disabled, save, selectNeighbor }: {
  chain: Chain; constant: Segment; neighbor?: Segment | undefined; linker?: Segment | undefined; molecule: AbmlMolecule; disabled: boolean;
  save: (v: JunctionValue | null) => void; selectNeighbor: () => void;
}) {
  const current = getJunctionEdit(constant.domain);
  const [kind, setKind] = useState<JunctionValue['kind']>(current?.kind ?? 'substitute');
  const [residue, setResidue] = useState(current?.residue ?? 'S');
  const valid = /^[ACDEFGHIKLMNPQRSTVWY]$/.test(residue);
  const allowed = canEditJunction(molecule, chain.chainIndex, constant.domainIndex);
  const unchanged = current?.kind === kind && current.residue === residue;
  const observation = linker?.changes.find(c => c.junction && c.origin === 'observed');
  if (linker && observation) return <fieldset className="cs-junction"><legend>Variable–constant junction</legend>
    <p>Chain {chain.chainIndex + 1}: {neighbor ? domainName(neighbor) : 'Variable domain'} → {domainName(linker)} → {domainName(constant)}.</p>
    <p>Observed {observation.from ? `replacement (${observation.from} → ${observation.to})` : `insertion (${observation.to})`} is already included in the Linker ASEQ.</p>
    {neighbor && <button className="link" type="button" onClick={selectNeighbor}>Select other junction domain</button>}
  </fieldset>;
  const boundary = constant.changes.find(c => c.junction);
  const first = boundary ? (boundary.from || constant.sequence?.[1]) : constant.sequence?.[0];
  const blocked = disabled || !allowed || !valid || unchanged || (kind === 'substitute' && residue === first);
  return <fieldset className="cs-junction"><legend>Variable–constant junction</legend>
    <p>Chain {chain.chainIndex + 1}: {neighbor ? domainName(neighbor) : 'No preceding domain'} → {domainName(constant)}. Target: first residue of {domainName(constant)}{first ? ` (${first} before editing)` : ''}.</p>
    {neighbor && <button className="link" type="button" onClick={selectNeighbor}>Select other junction domain</button>}
    {!allowed && <p className="cs-missing">This boundary cannot be edited. Check its adjacency, the constant sequence source and any warnings.</p>}
    <div className="cs-junction-fields"><label>Junction operation<select value={kind} disabled={disabled || !allowed}
      onChange={e => setKind(e.target.value as JunctionValue['kind'])}><option value="substitute">Replace first constant residue (same length)</option><option value="insert">Insert before first constant residue (+1 aa)</option></select></label>
    <label>Junction residue<input value={residue} autoCapitalize="characters" autoComplete="off" spellCheck={false} disabled={disabled || !allowed}
      aria-invalid={!valid} onChange={e => setResidue(e.target.value.toUpperCase())} /></label></div>
    {!valid && <p className="cs-warning">Enter exactly one standard amino acid letter; X is not allowed.</p>}
    <div className="cs-junction-actions"><button type="button" disabled={blocked} onClick={() => save({ kind, residue })}>Apply junction edit</button>
    <button type="button" disabled={disabled || !current} onClick={() => save(null)}>Reset junction edit</button></div>
  </fieldset>;
}
