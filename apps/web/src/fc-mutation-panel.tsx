import { useMemo } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { ABML_PRESETS, FC_MUTATION_GROUPS, HUMAN_SUBCLASSES, fcReferenceSubclass, findFcUnits, listDomainFcMutations,
  planFcMutationAction, removeDomainFcMutation, swapDomainFcMutation } from '@multiab/core';
import type { AbmlMolecule, AppliedDomainMutation, BackendEuNumbering, DomainAddress, HumanSubclass } from '@multiab/core';
import { Panel } from './ui';

interface FcMutationPanelProps {
  molecule: AbmlMolecule;
  selection: DomainAddress | undefined;
  euByDomain: ReadonlyMap<number, BackendEuNumbering> | undefined;
  canEdit: boolean;
  onEdit: (molecule: AbmlMolecule) => void;
  onSubclass: (chains: readonly number[], subclass: HumanSubclass | null) => void;
  disulfide: ReactNode;
  crossMab: ReactNode;
  otherModifiers: ReactNode;
}

function presetName(id: string): string {
  return ABML_PRESETS.find(preset => preset.id === id)?.name ?? id;
}

function AppliedMutation({ mutation, molecule, selection, euByDomain, canEdit, onEdit }: {
  mutation: AppliedDomainMutation;
  molecule: AbmlMolecule;
  selection: DomainAddress;
  euByDomain: FcMutationPanelProps['euByDomain'];
  canEdit: boolean;
  onEdit: FcMutationPanelProps['onEdit'];
}): ReactElement {
  function action(label: string, change: () => AbmlMolecule): ReactElement {
    let next: AbmlMolecule | undefined;
    let reason = canEdit ? undefined : 'Fix the AbML errors first.';
    if (canEdit) {
      try { next = change(); }
      catch (error) { reason = error instanceof Error ? error.message : String(error); }
    }
    return <button type="button" disabled={!next} data-hint={reason} title={reason} onClick={() => next && onEdit(next)}>{label}</button>;
  }

  const { entry, local, partner, hasPartner, canSwap } = mutation;
  return <li data-mutation={entry.id}>
    <span><b>{local ? presetName(local) : `${presetName(partner!)} (on partner chain)`}</b>
      {local && partner && <small>Partner · {presetName(partner)}</small>}</span>
    <div className="row wrap">
      {local && action('Remove', () => removeDomainFcMutation(molecule, selection, mutation, 'single', euByDomain))}
      {hasPartner && action('Remove pair', () => removeDomainFcMutation(molecule, selection, mutation, 'pair', euByDomain))}
      {canSwap && action('Swap', () => swapDomainFcMutation(molecule, selection, mutation, euByDomain))}
    </div>
  </li>;
}

export function FcMutationPanel({ molecule, selection, euByDomain, canEdit, onEdit, onSubclass,
  disulfide, crossMab, otherModifiers }: FcMutationPanelProps): ReactElement {
  const units = useMemo(() => findFcUnits(molecule), [molecule]);
  const chains = [...new Set(units.flatMap(({ chains: [a, b] }) => b === undefined ? [a] : [a, b]))];
  const selectedChain = selection && chains.includes(selection.chain) ? selection.chain : undefined;
  const scope = selectedChain === undefined ? 'all Fc' : 'selected Fc unit';
  const selectedUnits = units.filter(unit => unit.chains.includes(selectedChain));
  const otherChain = selectedUnits.length === 1 ? selectedUnits[0]?.chains.find(chain => chain !== selectedChain) : undefined;
  const referenceChains = selectedChain === undefined ? chains : [selectedChain];
  const subclass = fcReferenceSubclass(molecule, referenceChains);
  const selectedDomain = selection && molecule.chains[selection.chain]?.domains[selection.index];
  const hasAppliedSection = selection && selectedDomain && selectedDomain.split === undefined
    && ['H', 'CH2', 'CH3'].includes(selectedDomain.type);
  const applied = hasAppliedSection ? listDomainFcMutations(molecule, selection) : [];
  const plans = useMemo(() => FC_MUTATION_GROUPS.map(group => group.entries.map(entry =>
    ({ entry, plan: canEdit ? planFcMutationAction(molecule, entry.id, selection, euByDomain) : undefined }))),
    [molecule, selection, euByDomain, canEdit]);

  return <>
    <Panel title={selectedChain === undefined ? 'All Fc' : otherChain === undefined ? `Chain ${selectedChain + 1}`
      : `Fc pair · chains ${Math.min(selectedChain, otherChain) + 1} and ${Math.max(selectedChain, otherChain) + 1}`}>
      <label className="field">Reference subclass<select aria-label="Fc preset subclass" value={subclass ?? ''}
        disabled={!canEdit || !referenceChains.length}
        onChange={event => onSubclass(referenceChains, HUMAN_SUBCLASSES.find(value => value === event.target.value) ?? null)}>
        <option value="">Not specified</option>{subclass === 'mixed' && <option disabled value="mixed">Mixed</option>}
        {HUMAN_SUBCLASSES.map(value => <option key={value}>{value}</option>)}
      </select></label>
    </Panel>
    {hasAppliedSection && <Panel title="Applied Fc mutations" className="applied-mutations">
      {applied.length ? <ul>{applied.map(mutation => <AppliedMutation key={mutation.entry.id} mutation={mutation}
        molecule={molecule} selection={selection} euByDomain={euByDomain} canEdit={canEdit} onEdit={onEdit}/>)}</ul>
        : <p className="hint">No applied Fc mutations on this domain or its partner.</p>}
    </Panel>}
    {FC_MUTATION_GROUPS.map((group, index) => <details open className="panel-section fc-mutation-group" key={group.name}>
      <summary>{group.name}</summary>
      {group.name === 'Disulfide' && disulfide}
      {group.name === 'CrossMab' && crossMab}
      {group.entries.length > 0 && <ul className="preset-list">{plans[index]?.map(({ entry, plan }) => {
        const next = plan?.molecule;
        const reason = plan?.reason ?? (!canEdit ? 'Fix the AbML errors first.' : undefined);
        const state = plan?.state ?? 'none';
        const label = state === 'all' ? 'Remove' : state === 'partial' ? 'Apply remaining' : selectedChain === undefined ? 'Apply all' : 'Apply';
        const unpaired = plan?.standaloneChains.map(chain => `Chain ${chain + 1} is unpaired.`).join(' ');
        const hint = reason || unpaired || `${label} ${entry.name} on ${scope}`;
        return <li className="preset" key={entry.id}><span><b>{entry.name}</b>
          <small>{entry.domain}{entry.annotationOnly ? ' · annotation only' : ''}</small>
          {state === 'partial' && <small className="fc-partial">Partial</small>}
          {reason && <small>{reason}</small>}
          {!reason && unpaired && (entry.presets[1] || entry.id === 'RF') && <small>{unpaired}</small>}
        </span><button type="button" className="toggle" aria-pressed={state === 'partial' ? 'mixed' : state === 'all'}
          aria-label={`${entry.name} on ${scope}`} disabled={!next} data-hint={hint} title={hint} onClick={() => next && onEdit(next)}>{label}</button></li>;
      })}</ul>}
      {group.name === 'Others' && otherModifiers}
    </details>)}
  </>;
}
