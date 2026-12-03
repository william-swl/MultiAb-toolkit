import { useState } from 'react';
import { canEditJunction, getJunctionEdit } from '@multiab/core';
import type { AbmlMolecule, ChainSequence as Chain, ChainSequenceSegment as Segment } from '@multiab/core';
import './chain-sequence-panel.css';

type JunctionValue = NonNullable<Parameters<typeof import('@multiab/core').applyJunctionEdit>[3]>;
const domainName = (s: Segment) => `${s.domain.type}${s.domain.id === undefined ? '' : `(${s.domain.id})`}${s.domain.split === undefined ? '' : ` part ${s.domain.split}`}`;

export function JunctionControls({ chain, constant, neighbor, linker, molecule, disabled, save, selectNeighbor }: {
  chain: Chain; constant: Segment; neighbor?: Segment | undefined; linker?: Segment | undefined; molecule: AbmlMolecule; disabled: boolean;
  save: (v: JunctionValue | null) => void; selectNeighbor: () => void;
}) {
  const current = getJunctionEdit(constant.domain);
  const [kind, setKind] = useState<JunctionValue['kind']>(current?.kind ?? 'substitute');
  const [residue, setResidue] = useState(current && current.kind !== 'delete' ? current.residue : 'S');
  const [count, setCount] = useState<1 | 2>(current?.kind === 'delete' ? current.count : 1);
  const valid = kind === 'delete' || /^[ACDEFGHIKLMNPQRSTVWY]{1,2}$/.test(residue);
  const allowed = canEditJunction(molecule, chain.chainIndex, constant.domainIndex);
  const change: JunctionValue = kind === 'delete' ? { kind, count } : { kind, residue };
  const unchanged = current?.kind === kind && (current.kind === 'delete' ? current.count === count : current.residue === residue);
  const observation = linker?.changes.find(c => c.junction && c.origin === 'observed');
  if (linker && observation) return <fieldset className="cs-junction"><legend>Variable–constant junction</legend>
    <p>Chain {chain.chainIndex + 1}: {neighbor ? domainName(neighbor) : 'Variable domain'} → {domainName(linker)} → {domainName(constant)}.</p>
    <p>Observed {observation.from ? `replacement (${observation.from} → ${observation.to})` : `insertion (${observation.to})`} is already included in the Linker ASEQ.</p>
    {neighbor && <button className="link" type="button" onClick={selectNeighbor}>Select other junction domain</button>}
  </fieldset>;
  const boundary = constant.changes.find(c => c.junction);
  const baseline = boundary ? boundary.from + (constant.sequence ?? '').slice(boundary.to.length) : constant.sequence ?? '';
  const blocked = disabled || !allowed || !valid || unchanged || (kind === 'substitute' && baseline.startsWith(residue));
  return <fieldset className="cs-junction"><legend>Variable–constant junction</legend>
    <p>Chain {chain.chainIndex + 1} · {neighbor ? domainName(neighbor) : 'No preceding domain'} → {domainName(constant)}{baseline ? ` · starts with ${baseline.slice(0, 2)} before editing` : ''}.</p>
    {neighbor && <button className="link" type="button" onClick={selectNeighbor}>Select other junction domain</button>}
    {!allowed && <p className="cs-missing">This boundary cannot be edited. Check its adjacency, the constant sequence source and any warnings.</p>}
    <div className="cs-junction-fields"><label>Junction operation<select value={kind} disabled={disabled || !allowed}
      onChange={e => setKind(e.target.value as JunctionValue['kind'])}><option value="substitute">Replace at start of constant domain</option><option value="insert">Insert before constant domain</option><option value="delete">Delete from start of constant domain</option></select></label>
    {kind === 'delete' ? <label>Residues to delete<select value={count} disabled={disabled || !allowed}
      onChange={event => setCount(event.target.value === '2' ? 2 : 1)}><option>1</option><option>2</option></select></label>
      : <label>Junction residue<input value={residue} autoCapitalize="characters" autoComplete="off" spellCheck={false} disabled={disabled || !allowed}
        maxLength={2} aria-invalid={!valid} onChange={e => setResidue(e.target.value.toUpperCase())} /></label>}</div>
    {!valid && <p className="cs-warning">Enter one or two standard amino acid letters.</p>}
    {kind !== 'delete' && residue.includes('C') && <p className="cs-warning">An unpaired junction cysteine may form unintended disulfides and promote aggregation.</p>}
    {kind !== 'delete' && residue.includes('P') && <p className="cs-warning">A junction proline may change elbow flexibility and local structure.</p>}
    <div className="cs-junction-actions"><button type="button" disabled={blocked} onClick={() => save(change)}>Apply junction edit</button>
    <button type="button" disabled={disabled || !current} onClick={() => save(null)}>Reset junction edit</button></div>
  </fieldset>;
}
