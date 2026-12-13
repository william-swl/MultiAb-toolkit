import { engineeringReviewText, evidenceText, useWorkbenchText } from './sequence-import-language';
import type { ReactElement } from 'react';
import { assembleChains, describeCrossMabBond, fabCrossoverTopology, reviewAntibodyEngineering } from '@multiab/core';
import type { AbmlMolecule, CrossMabDetails, DomainAnnotationBinding, StructureAnnotations } from '@multiab/core';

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
  const unannotated = topology.filter(({ ch1 }) => !arms.some(({ arm }) => arm.ch1 === ch1.domain.id));
  const warnings = reviewAntibodyEngineering(molecule, annotations, assembleChains(molecule, bindings), engineeringReviewText(t))
    .filter(({ code }) => code.startsWith('CROSSMAB-'));
  if (!arms.length && !unannotated.length) return <p className="hint">{t('noRecognizedFabArms')}</p>;
  return <>
    {warnings.map(({ code, message }) => <p key={code} className="cs-warning" role="status">{message}</p>)}
    <ul className="fc-arm-list">{arms.map(details => <li key={`${details.arm.ch1}:${details.arm.cl}`}>
      <span>{t('crossMabChains', { 0: details.ch1.chain + 1, 1: details.cl.chain + 1 })} · {kindText(
        topology.find(({ ch1 }) => ch1.domain.id === details.arm.ch1)?.kind ?? (details.crossed ? 'CrossMab CH1–CL' : 'Conventional Fab'))}</span>
      <small>{describeCrossMabBond(details, engineeringReviewText(t)).split(' · ').slice(0, details.bondPositions ? 2 : 1).join(' · ')}</small>
      <details><summary>{t('fabTransferDetails')}</summary><small aria-label={t('fabTransferDetails')}>{details.arm.upper && <>
        {t('residueRange', { start: details.upperEnd - details.arm.upper.length + 1, end: details.upperEnd })}
        {details.upperAtChainEnd ? ' ' + t('chainEnd') : ''} · </>}{describeCrossMabBond(details, engineeringReviewText(t))}</small></details>
      {details.canExchange ? <CrossMabExchange details={details} disabled={disabled} onExchange={onExchange}/>
        : <small className="hint">{t('exchangeUnavailable')}</small>}
    </li>)}{unannotated.map(({ ch1, cl, kind }) => <li key={`${ch1.domain.id}:${cl.domain.id}`}>
      <span>{t('crossMabChains', { 0: ch1.chain + 1, 1: cl.chain + 1 })} · {kindText(kind)}</span>
      <small className="hint">{t('noCuratedBoundary')}</small>
    </li>)}</ul>
  </>;
}
