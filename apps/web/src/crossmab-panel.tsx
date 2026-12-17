import { HintButton, useConfirmDialog } from './ui';
import { engineeringReviewText, evidenceText, useWorkbenchText } from './sequence-import-language';
import type { ReactElement } from 'react';
import { assembleChains, describeCrossMabBond, fabCrossoverTopology, reviewAntibodyEngineering } from '@multiab/core';
import type { AbmlMolecule, CrossMabDetails, DomainAnnotationBinding, StructureAnnotations } from '@multiab/core';

export function upperHingeRange({ arm, upperEnd }: CrossMabDetails): string {
  return arm.upper ? `${arm.upper} (${upperEnd - arm.upper.length + 1}–${upperEnd})` : '';
}

function CrossMabExchange({ details, disabled, onExchange }: {
  details: CrossMabDetails;
  disabled?: boolean;
  onExchange: (details: CrossMabDetails) => void;
}): ReactElement | null {
  const t = useWorkbenchText();
  const { confirm, confirmDialog } = useConfirmDialog();
  const label = details.crossed ? t('restoreConventionalFab') : t('createCrossMab');
  return <><HintButton className="crossmab-exchange" disabled={disabled || !details.canExchange}
    hint={disabled ? t('fixAbmlFirst') : !details.canExchange ? t('exchangeUnavailable') : label}
    onClick={async () => { if (await confirm({ title: label, body: t('exchangeSummary'), confirmLabel: label })) onExchange(details); }}>
    {label}</HintButton>{confirmDialog}</>;
}

export function CrossMabArmList({ molecule, annotations, bindings, arms, selectedArm, disabled, onExchange }: {
  molecule: AbmlMolecule;
  annotations: StructureAnnotations | undefined;
  bindings: ReadonlyMap<number, DomainAnnotationBinding> | undefined;
  arms: readonly CrossMabDetails[];
  selectedArm: number | undefined;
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
  const cards = [
    ...arms.map(details => ({ id: details.arm.ch1, body: <>
      <span>{t('crossMabChains', { 0: details.ch1.chain + 1, 1: details.cl.chain + 1 })} · {kindText(
        topology.find(({ ch1 }) => ch1.domain.id === details.arm.ch1)?.kind ?? (details.crossed ? 'CrossMab CH1–CL' : 'Conventional Fab'))}</span>
      <small>{describeCrossMabBond(details, engineeringReviewText(t))}</small>
      {details.arm.upper && <small>{t('fabHingeTransfer')} {upperHingeRange(details)}{details.upperAtChainEnd ? ' ' + t('chainEnd') : ''}</small>}
      {<CrossMabExchange details={details} disabled={disabled} onExchange={onExchange}/>
        }
    </> })),
    ...unannotated.map(({ ch1, cl, kind }) => ({ id: ch1.domain.id!, body: <>
      <span>{t('crossMabChains', { 0: ch1.chain + 1, 1: cl.chain + 1 })} · {kindText(kind)}</span>
      <small className="hint">{t('noCuratedBoundary')}</small>
    </> })),
  ].sort((a, b) => Number(b.id === selectedArm) - Number(a.id === selectedArm));
  return <>
    {warnings.map(({ code, message }) => <p key={code} className="cs-warning" role="status">{message}</p>)}
    <ul className="fc-arm-list">{cards.map(({ id, body }) => <li key={id} aria-current={id === selectedArm || undefined}>
      {id === selectedArm && <small className="fc-badge">{t('selectedArm')}</small>}
      {body}
    </li>)}</ul>
  </>;
}
