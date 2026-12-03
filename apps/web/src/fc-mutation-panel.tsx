import { useId, useMemo } from 'react';
import type { ButtonHTMLAttributes, CSSProperties, ReactElement, ReactNode } from 'react';
import { ABML_PRESETS, FC_MUTATION_GROUPS, FR_PRESET_NAME, HUMAN_SUBCLASSES, MUTATION_CATEGORIES, applyFrPreset, findFvUnits,
  frPresetStatus, fvUnitUnavailableReason, removeFrPreset, fcPresetCategory, fcReferenceSubclass, findFcUnits,
  listDomainFcMutations, planFcMutationAction, removeDomainFcMutation, swapDomainFcMutation } from '@multiab/core';
import type { AbmlMolecule, AppliedDomainMutation, BackendEuNumbering, DomainAddress, DomainAnnotationBinding,
  FvUnit, HumanSubclass, MutationCategory, StructureAnnotations } from '@multiab/core';
import { Panel } from './ui';

interface FcMutationPanelProps {
  molecule: AbmlMolecule;
  selection: DomainAddress | undefined;
  euByDomain: ReadonlyMap<number, BackendEuNumbering> | undefined;
  bindings: ReadonlyMap<number, DomainAnnotationBinding> | undefined;
  annotations: StructureAnnotations | undefined;
  canEdit: boolean;
  canEditSubclass: boolean;
  onEdit: (molecule: AbmlMolecule) => void;
  onFrEdit: (molecule: AbmlMolecule, structure: StructureAnnotations | undefined) => void;
  onSubclass: (chains: readonly number[], subclass: HumanSubclass | null) => void;
  disulfide: ReactNode;
  crossMab: ReactNode;
  otherModifiers: ReactNode;
  junction: ReactNode;
}

const fixAbml = 'Fix the AbML errors first.';
const mutationColors = new Map(MUTATION_CATEGORIES.map(({ id, light, dark }) =>
  [id, { '--mutation-color': `light-dark(${light}, ${dark})` } as CSSProperties]));

function mutationColor(category: MutationCategory | undefined): CSSProperties | undefined {
  return category && mutationColors.get(category);
}

function PresetButton({ hint, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { hint?: string | undefined }): ReactElement {
  const id = useId();
  const hasDisabledHint = props.disabled && hint;
  const buttonId = props.id ?? (hasDisabledHint ? id : undefined);
  const button = <button {...props} id={buttonId} type="button" data-hint={hint} title={hint}/>;
  return hasDisabledHint
    ? <span className="preset-button-hint" role="group" tabIndex={0} aria-labelledby={buttonId}
      data-hint={hint} data-hint-on-tap>{button}</span>
    : button;
}

function presetName(id: string): string {
  return ABML_PRESETS.find(preset => preset.id === id)?.name ?? id;
}

function ImportedBadge(): ReactElement {
  return <small className="fc-badge">Imported</small>;
}

function AppliedMutation({ mutation, molecule, selection, euByDomain, canEdit, onEdit }: {
  mutation: AppliedDomainMutation;
  molecule: AbmlMolecule;
  selection: DomainAddress;
  euByDomain: FcMutationPanelProps['euByDomain'];
  canEdit: boolean;
  onEdit: FcMutationPanelProps['onEdit'];
}): ReactElement {
  function action(label: string, unavailable: string | undefined, change: () => AbmlMolecule): ReactElement {
    let next: AbmlMolecule | undefined;
    let reason = canEdit ? unavailable : fixAbml;
    if (!reason) {
      try { next = change(); }
      catch (error) { reason = error instanceof Error ? error.message : String(error); }
    }
    return <button type="button" disabled={!next} data-hint={reason} title={reason} onClick={() => next && onEdit(next)}>{label}</button>;
  }

  const { entry, local, partner, hasPartner, canSwap, localState, partnerState } = mutation;
  const imported = mutation.pairImported ?? (localState === 'imported' || partnerState === 'imported');
  return <li data-mutation={entry.id} style={mutationColor(fcPresetCategory(entry.presets[0]))}>
    <div className="preset-info"><div className="preset-head">
      <b className="preset-name">{entry.parts ? entry.name : local ? presetName(local) : `${presetName(partner!)} (on partner chain)`}</b>
      {entry.domainLabel && <small>{entry.domainLabel}</small>}
      {local && partner && !entry.parts && <small>Partner · {presetName(partner)}</small>}{imported && <ImportedBadge/>}
    </div></div>
    <div className="row wrap">
      {local && action(`${localState === 'imported' ? 'Revert' : 'Remove'}${entry.parts ? ' domain' : ''}`, mutation.removeReason,
        () => removeDomainFcMutation(molecule, selection, mutation, 'single', euByDomain))}
      {mutation.canRemoveChain && action(mutation.chainImported ? 'Revert chain' : 'Remove chain', mutation.removeChainReason,
        () => removeDomainFcMutation(molecule, selection, mutation, 'chain', euByDomain))}
      {hasPartner && action(imported ? 'Revert pair' : 'Remove pair', mutation.removePairReason,
        () => removeDomainFcMutation(molecule, selection, mutation, 'pair', euByDomain))}
      {canSwap && action('Swap', mutation.swapReason, () => swapDomainFcMutation(molecule, selection, mutation, euByDomain))}
    </div>
  </li>;
}

type FrProps = Pick<FcMutationPanelProps, 'molecule' | 'annotations' | 'bindings' | 'canEdit' | 'onFrEdit'>;
function FrMutation({ unit, appliedDomain, molecule, annotations, bindings, canEdit, onFrEdit }: FrProps & {
  unit: FvUnit; appliedDomain?: number;
}): ReactElement {
  const state = frPresetStatus(molecule, unit, bindings);
  const hasImported = state.endpoints.some(site => site.status === 'imported');
  const complete = state.endpoints.length === 2 && state.endpoints.every(site => site.status === 'applied' || site.status === 'imported');
  const partial = !complete && state.status === 'partial';
  const local = state.endpoints.find(site => site.id === appliedDomain);
  function button(label: string, operation: 'apply' | 'remove', id?: number, primary = false): ReactElement {
    const result = !canEdit ? { ok: false as const, reason: fixAbml } : operation === 'apply'
      ? applyFrPreset(molecule, annotations, unit, bindings) : removeFrPreset(molecule, annotations, unit, bindings, id);
    return <button type="button" className={primary ? 'toggle' : undefined}
      aria-pressed={primary ? (partial ? 'mixed' : complete) : undefined}
      disabled={!result.ok} data-hint={result.ok ? undefined : result.reason} title={result.ok ? undefined : result.reason}
      onClick={() => { if (result.ok) onFrEdit(result.molecule, result.annotations); }}>{label}</button>;
  }
  return <li className="preset" data-mutation="dsfv" style={appliedDomain === undefined ? undefined : mutationColor('fr')}>
    <div className="preset-info">
      <div className="preset-head"><b className="preset-name">{FR_PRESET_NAME}</b>
        <small>VH {unit.vh.id} · VL {unit.vl.id}</small>
        {hasImported && <ImportedBadge/>}{partial && <small className="fc-partial">Partial</small>}
      </div>
      {state.reason && <small>{state.reason}</small>}
    </div><div className="row wrap">
    {appliedDomain === undefined
      ? button(complete ? (hasImported ? 'Revert' : 'Remove') : partial ? 'Apply remaining' : 'Apply', complete ? 'remove' : 'apply', undefined, true)
      : (local?.status === 'applied' || local?.status === 'imported') && button(local.status === 'imported' ? 'Revert' : 'Remove', 'remove', appliedDomain)}
    {(appliedDomain !== undefined || partial) && button(hasImported ? 'Revert pair' : 'Remove pair', 'remove')}
  </div></li>;
}

export function FcMutationPanel(props: FcMutationPanelProps): ReactElement {
  const { molecule, selection, euByDomain, canEdit, canEditSubclass, onEdit, onSubclass, disulfide, crossMab, otherModifiers, junction } = props;
  const subclassHint = useId();
  const units = useMemo(() => findFcUnits(molecule), [molecule]);
  const fvUnits = useMemo(() => findFvUnits(molecule), [molecule]);
  const chains = [...new Set(units.flatMap(({ chains: [a, b] }) => b === undefined ? [a] : [a, b]))];
  const selectedChain = selection && chains.includes(selection.chain) ? selection.chain : undefined;
  const scope = selectedChain === undefined ? 'all Fc' : 'selected Fc unit';
  const selectedUnits = units.filter(unit => unit.chains.includes(selectedChain));
  const otherChain = selectedUnits.length === 1 ? selectedUnits[0]?.chains.find(chain => chain !== selectedChain) : undefined;
  const referenceChains = selectedChain === undefined ? chains : [selectedChain];
  const subclass = fcReferenceSubclass(molecule, referenceChains, euByDomain);
  const selectedDomain = selection && molecule.chains[selection.chain]?.domains[selection.index];
  const selectedVariable = selectedDomain?.type === 'VH' || selectedDomain?.type === 'VL';
  const selectedFv = selectedVariable ? fvUnits.find(unit => [unit.vh.id, unit.vl.id].some(id => id === selectedDomain.id)) : undefined;
  const visibleFv = selectedVariable ? (selectedFv ? [selectedFv] : []) : fvUnits;
  const selectedFrStatus = selectedFv && frPresetStatus(molecule, selectedFv, props.bindings);
  const hasFr = selectedFrStatus?.endpoints.some(site => site.status === 'applied' || site.status === 'imported');
  const hasAppliedFc = selection && selectedDomain && selectedDomain.split === undefined && ['H', 'CH2', 'CH3'].includes(selectedDomain.type);
  const applied = hasAppliedFc ? listDomainFcMutations(molecule, selection, euByDomain) : [];
  const plans = useMemo(() => new Map(FC_MUTATION_GROUPS.map(group => [group.id, group.entries.map(entry =>
    ({ entry, plan: canEdit ? planFcMutationAction(molecule, entry.id, selection, euByDomain) : undefined }))])),
    [molecule, selection, euByDomain, canEdit]);

  return <>
    <Panel title={selectedChain === undefined ? 'All Fc' : otherChain === undefined ? `Chain ${selectedChain + 1}`
      : `Fc pair · chains ${Math.min(selectedChain, otherChain) + 1} and ${Math.max(selectedChain, otherChain) + 1}`}>
      <label className="field">Reference subclass<select aria-label="Fc preset subclass" value={subclass ?? ''}
        disabled={!canEdit || !canEditSubclass || !referenceChains.length}
        aria-describedby={!canEditSubclass ? subclassHint : undefined}
        onChange={event => onSubclass(referenceChains, HUMAN_SUBCLASSES.find(value => value === event.target.value) ?? null)}>
        <option value="">Not specified</option>{subclass === 'mixed' && <option disabled value="mixed">Mixed</option>}
        {HUMAN_SUBCLASSES.map(value => <option key={value}>{value}</option>)}
      </select></label>
      {!canEditSubclass && <p id={subclassHint} className="hint">The input source determines the reference subclass. Paste a complete AbML document to edit it.</p>}
    </Panel>
    {(hasAppliedFc || selectedVariable) && <Panel title="Applied mutations" className="applied-mutations">
      {applied.length || hasFr ? <ul>{hasAppliedFc && applied.map(mutation => <AppliedMutation key={mutation.entry.id} mutation={mutation}
        molecule={molecule} selection={selection} euByDomain={euByDomain} canEdit={canEdit} onEdit={onEdit}/>)}
        {hasFr && selectedFv && selectedDomain?.id !== undefined && <FrMutation {...props} unit={selectedFv} appliedDomain={selectedDomain.id}/>}</ul>
        : <p className="hint">No applied mutations on this domain or its partner.</p>}
    </Panel>}
    {MUTATION_CATEGORIES.map(({ id, label: groupName }) => <div className="fc-group-slot" key={id}>
      {id === 'other' && <details open className="panel-section fc-mutation-group"><summary>CrossMab</summary>{crossMab}</details>}
      <details open className="panel-section fc-mutation-group" data-category={id} style={mutationColor(id)}>
        <summary>{groupName}</summary>
        {id === 'fr' && <ul className="preset-list">
          {visibleFv.length ? visibleFv.map(unit => <FrMutation key={`${unit.vh.id}:${unit.vl.id}`} {...props} unit={unit}/>)
            : <li className="preset"><div className="preset-info">
              <div className="preset-head"><b className="preset-name">{FR_PRESET_NAME}</b></div>
              <small>{fvUnitUnavailableReason(molecule, selectedVariable ? selectedDomain.id : undefined)}</small>
            </div><button type="button" className="toggle" disabled>Apply</button></li>}
        </ul>}
        {id === 'disulfide' && disulfide}
        {!!plans.get(id)?.length && <ul className="preset-list">{plans.get(id)?.map(({ entry, plan }) => {
          const next = plan?.molecule;
          const restricted = entry.supportedSubclasses;
          const mismatch = restricted && subclass && subclass !== 'mixed' && !restricted.includes(subclass);
          const badge = restricted?.includes('IgG4') ? 'IgG4 only' : 'IgG1 only';
          const restriction = mismatch ? `${badge} · current subclass is ${subclass}` : undefined;
          const reason = restriction ?? plan?.reason ?? (!canEdit ? fixAbml : undefined);
          const needsEuNumbering = /(?:^| · )Verified backend EU numbering (?:is required|must confirm)/.test(reason ?? '');
          const inlineReason = mismatch || needsEuNumbering ? undefined : reason;
          const state = plan?.state ?? 'none';
          const label = state === 'all' ? (plan?.imported ? 'Revert' : 'Remove') : state === 'partial' ? 'Apply remaining' : selectedChain === undefined ? 'Apply all' : 'Apply';
          const unpaired = plan?.standaloneChains.map(chain => `Chain ${chain + 1} is unpaired.`).join(' ');
          const hint = reason || [plan?.overrideNote, unpaired].filter(Boolean).join(' ') || `${label} ${entry.name} on ${scope}`;
          const revert = plan?.revertMolecule;
          return <li className="preset" key={entry.id}>
            <div className="preset-info">
              <div className="preset-head"><b className="preset-name">{entry.name}</b>
                <small>{entry.domainLabel ?? entry.domain}{entry.annotationOnly ? ' · annotation only' : ''}</small>
                {restricted && <small className="fc-badge" data-warning={mismatch || undefined}>{badge}</small>}
                {plan?.imported && <ImportedBadge/>}{state === 'partial' && <small className="fc-partial">Partial</small>}
              </div>
              {inlineReason && <small>{inlineReason}</small>}
              {!reason && plan?.overrideNote && <small>{plan.overrideNote}</small>}
              {!reason && unpaired && (entry.presets[1] || entry.id === 'RF') && <small>{unpaired}</small>}
            </div>
            <div className="row wrap"><PresetButton className="toggle" aria-pressed={state === 'partial' ? 'mixed' : state === 'all'}
              aria-label={`${entry.name} on ${scope}`} disabled={!next || Boolean(mismatch)} hint={hint} onClick={() => next && onEdit(next)}>{label}</PresetButton>
              {state === 'partial' && plan?.imported && <PresetButton disabled={!revert || Boolean(mismatch)}
                hint={restriction ?? plan.revertReason} onClick={() => revert && onEdit(revert)}>Revert</PresetButton>}
            </div>
          </li>;
        })}</ul>}
        {id === 'other' && <>{junction}{otherModifiers}</>}
      </details>
    </div>)}
  </>;
}
