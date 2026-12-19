import { HintButton } from './ui';
import { useWorkbenchText } from './sequence-import-language';
import { useId, useState } from 'react';
import { canEditJunction, getJunctionEdit } from '@multiab/core';
import type { AbmlMolecule, ChainSequence as Chain, ChainSequenceSegment as Segment } from '@multiab/core';
import './chain-sequence-panel.css';

type JunctionValue = NonNullable<Parameters<typeof import('@multiab/core').applyJunctionEdit>[3]>;
const domainName = (t: ReturnType<typeof useWorkbenchText>, s: Segment) => `${s.domain.type}${s.domain.id === undefined ? '' : `(${s.domain.id})`}${s.domain.split === undefined ? '' : t('domainPart', { part: s.domain.split })}`;

export function JunctionControls({ chain, constant, neighbor, linker, selectedIndex, molecule, disabled, save, selectNeighbor }: {
  chain: Chain; selectedIndex: number; constant: Segment; neighbor?: Segment | undefined; linker?: Segment | undefined; molecule: AbmlMolecule; disabled: boolean;
  save: (v: JunctionValue | null) => void; selectNeighbor: () => void;
}) {
  const t = useWorkbenchText();
  const current = getJunctionEdit(constant.domain);
  const errorId = useId();
  const [kind, setKind] = useState<JunctionValue['kind']>(current?.kind ?? 'substitute');
  const [residue, setResidue] = useState(current && current.kind !== 'delete' ? current.residue : '');
  const [count, setCount] = useState<1 | 2>(current?.kind === 'delete' ? current.count : 1);
  const valid = kind === 'delete' || /^[ACDEFGHIKLMNPQRSTVWY]{1,2}$/.test(residue);
  const allowed = canEditJunction(molecule, chain.chainIndex, constant.domainIndex);
  const change: JunctionValue = kind === 'delete' ? { kind, count } : { kind, residue };
  const unchanged = current?.kind === kind && (current.kind === 'delete' ? current.count === count : current.residue === residue);
  const observation = linker?.changes.find(c => c.junction && c.origin === 'observed');
  const chainLabel = t('chainNumber', { number: chain.chainIndex + 1 });
  const other = neighbor?.domainIndex === selectedIndex ? constant : neighbor;
  const header = <div className="row wrap"><h4>{t('variableConstantJunction')}</h4>
    {other && <button type="button" onClick={selectNeighbor}>{t('selectOtherJunction', { domain: domainName(t, other) })}</button>}
  </div>;
  if (linker && observation) return <div className="cs-junction">{header}
    <p>{chainLabel}: {neighbor ? domainName(t, neighbor) : t('variableDomain')} → {domainName(t, linker)} → {domainName(t, constant)}.</p>
    <p>{t('observedJunctionChange', { change: observation.from ? t('replacement', { from: observation.from, to: observation.to }) : t('insertion', { to: observation.to }) })}</p>
  </div>;
  const boundary = constant.changes.find(c => c.junction);
  const baseline = boundary ? boundary.from + (constant.sequence ?? '').slice(boundary.to.length) : constant.sequence ?? '';
  const reason = disabled ? t('fixAbmlFirst') : !allowed ? t('junctionEditBlocked') : !valid ? t('junctionResidueValidation')
    : (kind === 'delete' && count >= baseline.length) || (kind === 'substitute' && residue.length > baseline.length)
      ? t('shortJunction') : unchanged || (kind === 'substitute' && baseline.startsWith(residue)) ? t('sameJunction') : '';
  const prefix = baseline.slice(0, 2);
  const preview = kind === 'delete' ? prefix.slice(count) : residue + prefix.slice(kind === 'insert' ? 0 : residue.length);
  return <div className="cs-junction">{header}
    <p>{chainLabel} · {neighbor ? domainName(t, neighbor) : t('noPrecedingDomain')} → {domainName(t, constant)}{baseline ? ` · ${t('junctionInitial', { residue: baseline.slice(0, 2) })}` : ''}.</p>
    {!allowed && <p className="cs-missing">{t('junctionEditBlocked')}</p>}
    <div className="cs-junction-fields"><label>{t('junctionOperation')}<select value={kind} disabled={disabled || !allowed}
      onChange={e => {
        const operation = e.target.value as JunctionValue['kind'];
        setKind(operation);
        setResidue(current?.kind === operation && current.kind !== 'delete' ? current.residue : '');
      }}><option value="substitute">{t('replaceConstantStart')}</option><option value="insert">{t('insertBeforeConstant')}</option><option value="delete">{t('deleteConstantStart')}</option></select></label>
    {kind === 'delete' ? <label>{t('residuesToDelete')}<select value={count} disabled={disabled || !allowed}
      onChange={event => setCount(event.target.value === '2' ? 2 : 1)}><option>1</option><option>2</option></select></label>
      : <label>{t('junctionResidue')}<input value={residue} autoCapitalize="characters" autoComplete="off" spellCheck={false} disabled={disabled || !allowed}
        placeholder={t('junctionExample', { value: kind === 'insert' ? 'G' : 'AS' })}
        maxLength={2} aria-invalid={!!residue && !valid} aria-describedby={residue && !valid ? errorId : undefined} onChange={e => setResidue(e.target.value.toUpperCase())} /></label>}</div>
    {allowed && valid && <output>{prefix} → {preview || '∅'}</output>}
    {allowed && residue && !valid && <p className="cs-warning" id={errorId} role="alert">{t('junctionResidueValidation')}</p>}
    {kind !== 'delete' && residue.includes('C') && <p className="cs-warning">{t('junctionCysWarning')}</p>}
    {kind !== 'delete' && residue.includes('P') && <p className="cs-warning">{t('junctionProWarning')}</p>}
    {reason === t('sameJunction') && <p className="hint">{reason}</p>}
    <div className="row cs-junction-actions"><HintButton type="button" className="primary" aria-label={t('applyJunction')} disabled={!!reason} hint={reason} onClick={() => save(change)}>{t('apply')}</HintButton>
    <HintButton type="button" aria-label={t('resetJunction')} disabled={disabled || !current} hint={disabled ? t('fixAbmlFirst') : current ? t('resetJunction') : t('noJunctionEdit')} onClick={() => save(null)}>{t('resetJunctionShort')}</HintButton></div>
  </div>;
}
