import { engineeringReviewText, evidenceText, useWorkbenchText } from './sequence-import-language';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { assembleChains, describeCrossMabBond, fabCrossoverTopology, reviewAntibodyEngineering } from '@multiab/core';
import type { AbmlMolecule, CrossMabBoundaryOptions, CrossMabDetails, DomainAnnotationBinding, StructureAnnotations } from '@multiab/core';
import { Panel } from './ui';

function CrossMabExchange({ details, disabled, onExchange }: {
  details: CrossMabDetails;
  disabled?: boolean;
  onExchange: (details: CrossMabDetails) => void;
}): ReactElement | null {
  const t = useWorkbenchText();
  if (!details.canExchange) return null;
  return <button className="crossmab-exchange" type="button" disabled={disabled} onClick={() => onExchange(details)}>
    {details.crossed ? t('restoreConventionalFab') : t('createCrossMab')}
  </button>;
}

export function CrossMabArmList({ molecule, annotations, bindings, arms, disabled, onExchange }: {
  molecule: AbmlMolecule;
  annotations: StructureAnnotations | undefined;
  bindings: ReadonlyMap<number, DomainAnnotationBinding> | undefined;
  arms: readonly CrossMabDetails[];
  disabled: boolean;
  onExchange: (details: CrossMabDetails) => void;
}): ReactElement {
  const t = useWorkbenchText();
  const kindText = (kind: string) => kind === 'Conventional Fab' ? t('conventionalFab') : evidenceText(t, kind);
  const topology = fabCrossoverTopology(molecule);
  const unannotated = topology.filter(({ ch1, kind }) => kind !== 'Conventional Fab' && !arms.some(({ arm }) => arm.ch1 === ch1.domain.id));
  const warnings = reviewAntibodyEngineering(molecule, annotations, assembleChains(molecule, bindings), engineeringReviewText(t))
    .filter(({ code }) => code.startsWith('CROSSMAB-'));
  if (!arms.length && !unannotated.length) return <p className="hint">{t('noRecognizedFabArms')}</p>;
  return <>
    {warnings.map(({ code, message }) => <p key={code} className="cs-warning" role="status">{message}</p>)}
    <ul className="fc-arm-list">{arms.map(details => <li key={`${details.arm.ch1}:${details.arm.cl}`}>
      <span>{t('crossMabChains', { 0: details.ch1.chain + 1, 1: details.cl.chain + 1 })} · {kindText(
        topology.find(({ ch1 }) => ch1.domain.id === details.arm.ch1)?.kind ?? (details.crossed ? 'CrossMab CH1–CL' : 'Conventional Fab'))}</span>
      {details.canExchange ? <CrossMabExchange details={details} disabled={disabled} onExchange={onExchange}/>
        : <small className="hint">{t('exchangeUnavailable')}</small>}
    </li>)}{unannotated.map(({ ch1, cl, kind }) => <li key={`${ch1.domain.id}:${cl.domain.id}`}>
      <span>{t('crossMabChains', { 0: ch1.chain + 1, 1: cl.chain + 1 })} · {kindText(kind)}</span>
      <small className="hint">{t('noCuratedBoundary')}</small>
    </li>)}</ul>
  </>;
}

export function CrossMabPanel({ details, suggestedUpper, onExchange, onAnnotate, showExchange = true }: {
  details: CrossMabDetails | undefined;
  suggestedUpper?: string | undefined;
  onExchange: (details: CrossMabDetails) => void;
  onAnnotate: (upper: string | null, source: string, options: CrossMabBoundaryOptions) => boolean;
  showExchange?: boolean;
}): ReactElement {
  const t = useWorkbenchText();
  const [open, setOpen] = useState(false);
  const { arm, crossed, upperEnd, upperAtChainEnd } = details ?? {};
  const ch1End = upperEnd === undefined || arm?.upper === null ? undefined : upperEnd - (arm?.upper?.length ?? 0);
  return <Panel title={crossed ? t('crossMabArm') : details ? t('conventionalFabArm') : t('fabHingeTransfer')}>
    {details && arm ? <dl className="crossmab-details" aria-label={t('fabTransferDetails')}>
      <div><dt>CH1</dt><dd>{crossed ? arm.shortName : arm.longName}{ch1End === undefined ? '' : ` · ${t('ch1EndsAt', { position: ch1End })}`}</dd></div>
      <div><dt>{t('upperHinge')}</dt><dd>{arm.upper === null ? t('transferUnknown') : arm.upper === '' ? t('noUpperHingeTransfer') : <>
        <code>{arm.upper}</code> · {t('residueRange', { start: ch1End! + 1, end: upperEnd! })}{upperAtChainEnd ? ' ' + t('chainEnd') : ''}
      </>}</dd></div>
      <div><dt>{t('fabDisulfide')}</dt><dd>{describeCrossMabBond(details, engineeringReviewText(t))}</dd></div>
    </dl> : <p className="hint">{t('unknownFabEvidence')}</p>}
    {showExchange && details && <CrossMabExchange details={details} onExchange={onExchange}/>}
    <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open}>{arm ? t('editAnnotation') : t('recordBoundaryBond')}</button>
    {open && <BoundaryForm details={details} suggestedUpper={suggestedUpper} save={(upper, source, options) => {
      if (onAnnotate(upper, source, options)) setOpen(false);
    }} />}
  </Panel>;
}

function BoundaryForm({ details, suggestedUpper, save }: {
  details: CrossMabDetails | undefined;
  suggestedUpper?: string | undefined;
  save: (upper: string | null, source: string, options: CrossMabBoundaryOptions) => void;
}) {
  const t = useWorkbenchText();
  const arm = details?.arm;
  const initialUpper = arm ? arm.upper : suggestedUpper;
  const [transfer, setTransfer] = useState(initialUpper ? 'fragment' : initialUpper === '' ? 'none' : 'unknown');
  const [upper, setUpper] = useState(initialUpper ?? '');
  const [source, setSource] = useState(arm?.source ?? '');
  const [bond, setBond] = useState(arm?.bond === 'annotated' || false);
  const [ch1, setCh1] = useState(arm?.endpoints?.ch1.toString() ?? '');
  const [cl, setCl] = useState(arm?.endpoints?.cl.toString() ?? '');
  return <form className="crossmab-details" onSubmit={event => {
    event.preventDefault();
    const fragment = transfer === 'fragment' ? upper.trim().toUpperCase() : transfer === 'none' ? '' : null;
    save(fragment, source.trim(), { boundaryOnly: !bond, ...(ch1 || cl ? { endpoints: { ch1: Number(ch1), cl: Number(cl) } } : {}) });
  }}>
    <label className="field stacked">{t('upperHingeTransfer')}<select value={transfer} onChange={event => setTransfer(event.currentTarget.value)}>
      <option value="unknown">{t('unknown')}</option><option value="none">{t('noTransfer')}</option><option value="fragment">{t('knownFragment')}</option>
    </select></label>
    {transfer === 'fragment' && <label className="field stacked">{t('upperHingeSequence')}<input value={upper} onChange={event => setUpper(event.currentTarget.value)} required maxLength={2500}/></label>}
    <label className="field stacked">{t('source')}<input value={source} onChange={event => setSource(event.currentTarget.value)} required maxLength={500}/></label>
    <label><input type="checkbox" checked={bond} onChange={event => setBond(event.currentTarget.checked)}/>{" "}{t('fabDisulfideSource')}</label>
    <label className="field stacked">{t('ch1CysPosition')}<input type="number" min={1} max={2500} value={ch1} onChange={event => setCh1(event.currentTarget.value)} required={!!cl} placeholder={t('detectAutomatically')}/></label>
    <label className="field stacked">{t('clCysPosition')}<input type="number" min={1} max={2500} value={cl} onChange={event => setCl(event.currentTarget.value)} required={!!ch1} placeholder={t('detectAutomatically')}/></label>
    <button type="submit">{t('saveAnnotation')}</button>
  </form>;
}
