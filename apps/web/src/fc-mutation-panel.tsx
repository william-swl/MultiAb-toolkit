import { evidenceText, mutationCategoryText, presetText, useWorkbenchText, WorkbenchLanguage } from './sequence-import-language';
import { useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { ABML_PRESETS, FC_MUTATION_GROUPS, applyFcPreset, fcHingeGuardrails, FR_PRESET_NAME, HUMAN_SUBCLASSES, MUTATION_CATEGORIES, applyFrPreset, describeDomainMutations,
  describeFcMutationEntry, describePreset, findFvUnits, frPresetStatus, fvUnitUnavailableReason, importedFrRestoreOptions, removeFrPreset,
  fcPresetCategory, fcReferenceSubclass, referenceSubclassChains, findFcUnits, listDomainFcMutations, planDomainFcMutationSwap, planFcMutationAction, removeDomainFcMutation } from '@multiab/core';
import type { AbmlMolecule, AppliedDomainMutation, BackendEuNumbering, DomainAddress, DomainAnnotationBinding,
  FvUnit, HumanSubclass, MutationCategory, StructureAnnotations } from '@multiab/core';
import { HintButton, Panel } from './ui';
import catalog from './fc-preset-catalog.json';

type MutationDisclosureSection = MutationCategory | 'crossmab';
export type MutationDisclosureOverrides = Partial<Record<MutationDisclosureSection, boolean>>;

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
  junction: ReactNode;
  junctionAvailable: boolean;
  disclosureOverrides: MutationDisclosureOverrides;
  onDisclosureChange: (section: MutationDisclosureSection, open: boolean) => void;
}

const mutationColors = new Map(MUTATION_CATEGORIES.map(({ id, color }) =>
  [id, { '--mutation-color': color } as CSSProperties]));

function mutationColor(category: MutationCategory | undefined): CSSProperties | undefined {
  return category && mutationColors.get(category);
}

function MutationName({ name, detail }: { name: string; detail: string }): ReactElement {
  return <b className="preset-name" tabIndex={0} data-hint={detail} data-hint-multiline data-hint-on-tap>{name}</b>;
}

function presetDetail(preset: ReturnType<typeof describePreset>, role?: string): string {
  return [[role, preset.name, preset.sites].filter(Boolean).join(' · '), preset.summary].filter(Boolean).join('\n');
}

const frRoles = ['vh', 'vl'] as const;
const frPresets = { vh: describePreset('DSFV-H44C'), vl: describePreset('DSFV-L100C') };
function frHint(t: ReturnType<typeof useWorkbenchText>): string {
  return [frPresets.vh.sites, frPresets.vl.sites, evidenceText(t, frPresets.vh.summary)].filter(Boolean).join('\n');
}
function entryDetail(t: ReturnType<typeof useWorkbenchText>, entry: Parameters<typeof describeFcMutationEntry>[0]): string {
  return describeFcMutationEntry(entry).split('\n').map(line => evidenceText(t, line)).join('\n');
}

type CatalogEntry = Parameters<typeof describeFcMutationEntry>[0];
type CatalogRecord = (typeof catalog.entries)[keyof typeof catalog.entries] & { readonly link?: string };
const catalogRecords: Readonly<Record<string, CatalogRecord>> = catalog.entries;

function PresetDetails({ entry, siteDetail }: { entry: CatalogEntry; siteDetail?: string }): ReactElement {
  const t = useWorkbenchText();
  const language = useContext(WorkbenchLanguage);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = useId();
  const [open, setOpen] = useState(false);
  const name = evidenceText(t, entry.name);
  const summary = entryDetail(t, entry).split('\n');
  const sites = summary.slice(1, -1).join('\n');
  const records = (entry.id === 'cFAE' ? ['cFAE-IgG1', 'cFAE-IgG4'] : [entry.id]).flatMap(id => {
    const record = catalogRecords[id];
    return record ? [{ id, record }] : [];
  });
  useLayoutEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  function close() {
    dialog.current?.close();
    setOpen(false);
    trigger.current?.focus();
  }
  return <>
    <button ref={trigger} type="button" className="fc-details-button" aria-label={t('fcOpenDetails', { name })} onClick={() => setOpen(true)}>{t('presetDetail')}</button>
    {open && <dialog className="sequence-dialog fc-detail-dialog" ref={dialog} aria-labelledby={title}
      onCancel={event => { event.preventDefault(); close(); }}>
      <header><h2 id={title}>{name}</h2><button type="button" autoFocus onClick={close}>{t('fcCloseDetails')}</button></header>
      <div className="sequence-dialog-body">
        <dl>
          <dt>{t('fcEuSites')}</dt><dd>{sites || presetText(t, describePreset(entry.presets[0])).sites}</dd>
          {siteDetail && <><dt>{t('appliedMutations')}</dt><dd>{siteDetail}</dd></>}
          <dt>{t('referenceSubclass')}</dt><dd>{entry.domainLabel ?? entry.domain} · {(entry.supportedSubclasses ?? HUMAN_SUBCLASSES).join(' / ')}</dd>
          {!records.length && <><dt>{t('fcPresetFunction')}</dt><dd>{summary.at(-1)}</dd></>}
        </dl>
        {records.map(({ id, record }) => {
          const sheet = t(record.sheet === 'audit' ? 'fcReviewSheet' : 'fcProposedSheet');
          const status = t(record.patentStatus === 'expired' ? 'fcPatentExpired' : record.patentStatus === 'active' ? 'fcPatentActive' : 'fcPatentMixed');
          const review = record.review === 'reviewed' ? t('fcReviewed') : record.review === 'reinforce' ? t('fcReinforce')
            : record.review === 'limited' ? t('fcLimited') : record.review;
          return <section key={id} className="fc-detail-record">
            {records.length > 1 && <h3>{record.templates}</h3>}
            <dl>
              <dt>{t('fcPresetFunction')}</dt><dd>{language === 'zh' ? record.notesZh : record.notes}</dd>
              <dt>{t('fcLiterature')}</dt><dd>{record.link ? <a href={record.link} target="_blank" rel="noreferrer">{record.literature}</a> : record.literature}</dd>
              <dt>{t('fcClinical')}</dt><dd>
                {language === 'zh' ? record.clinicalSource : record.clinical}
                <div className="hint">{t('fcWorkbookEstimate', { value: language === 'zh' ? record.estimate : record.estimate.replace('单用', 'standalone') })}</div>
              </dd>
              <dt>{t('fcPatents')}</dt><dd>
                {record.patentIds.length > 0 && <div>{record.patentIds.join(' · ')}</div>}
                {record.patentDates.length > 0 && <div>{t('fcPatentDates', { dates: record.patentDates.join(' · ') })}</div>}
                <div className="hint">{t('fcPatentSnapshot', { status, date: catalog.snapshot })}</div>
                <details><summary>{t('fcSourceText')}</summary>{record.patentSource}</details>
              </dd>
              <dt>{t('fcWorkbookRecord')}</dt><dd>{t('fcWorkbookRow', { sheet, row: record.row })} · {review}</dd>
            </dl>
          </section>;
        })}
      </div>
    </dialog>}
  </>;
}

function ImportedBadge(): ReactElement {
  const t = useWorkbenchText();
  return <small className="fc-badge">{t('imported')}</small>;
}

type ConfirmMutation = (warnings: readonly string[], apply: () => void) => void;

function AppliedMutation({ mutation, molecule, selection, euByDomain, annotations, canEdit, onEdit, confirmMutation }: {
  mutation: AppliedDomainMutation;
  molecule: AbmlMolecule;
  selection: DomainAddress;
  euByDomain: FcMutationPanelProps['euByDomain'];
  annotations: StructureAnnotations | undefined;
  canEdit: boolean;
  onEdit: FcMutationPanelProps['onEdit'];
  confirmMutation: ConfirmMutation;
}): ReactElement {
  const t = useWorkbenchText();
  function action(label: string, unavailable: string | undefined, change: () => {
    molecule: AbmlMolecule; warnings?: readonly string[];
  }): ReactElement {
    let next: ReturnType<typeof change> | undefined;
    let reason = canEdit ? unavailable : t('fixAbmlFirst');
    if (!reason) {
      try { next = change(); }
      catch (error) { reason = error instanceof Error ? error.message : String(error); }
    }
    const hint = reason ? evidenceText(t, reason) : next?.warnings?.map(warning => evidenceText(t, warning)).join(' ');
    return <HintButton disabled={!next} hint={hint} multiline onClick={() => {
      if (!next) return;
      const { molecule: result, warnings } = next;
      confirmMutation(warnings ?? [], () => onEdit(result));
    }}>{label}</HintButton>;
  }

  const { entry, local, partner, hasPartner, canSwap, localState, partnerState } = mutation;
  const imported = entry.recognitionOnly || (mutation.pairImported ?? (localState === 'imported' || partnerState === 'imported'));
  const localPreset = local ? presetText(t, describePreset(local)) : undefined;
  const partnerPreset = partner ? presetText(t, describePreset(partner)) : undefined;
  const domains = molecule.chains[selection.chain]?.domains ?? [];
  const type = domains[selection.index]?.type ?? entry.domain;
  const localRole = (domainType: string) => `${t('chainNumber', { number: selection.chain + 1 })} · ${domainType}`;
  const localParts = entry.parts ? domains.flatMap((domain, index) => {
    const part = entry.parts?.find(part => part.domain === domain.type);
    if (!part || index === selection.index) return [];
    const described = describeDomainMutations(molecule, selection.chain, index, euByDomain).find(({ id }) => id === part.preset);
    return described ? [presetDetail(presetText(t, described), localRole(domain.type))] : [];
  }) : [];
  const localHint = [localPreset && presetDetail(localPreset, localRole(type)), ...localParts].filter(Boolean).join('\n\n');
  const partnerHint = partnerPreset && presetDetail(partnerPreset, `${t('partnerChain')} · ${type}`);
  const name = entry.parts ? evidenceText(t, entry.name) : localPreset ? localPreset.name : t('onPartnerChain', { name: partnerPreset?.name ?? evidenceText(t, entry.name) });
  const detail = localHint || partnerHint || `${t('presetDetail')}\n${entryDetail(t, entry)}`;
  return <li data-mutation={entry.id} style={mutationColor(fcPresetCategory(entry.presets[0]))}>
    <div className="preset-info"><div className="preset-head">
      <MutationName name={name} detail={detail}/>
      {entry.domainLabel && <small>{entry.domainLabel}</small>}
      {localHint && partnerPreset && partnerHint && <small className="preset-name" tabIndex={0} data-hint={partnerHint} data-hint-multiline data-hint-on-tap>
        {t('partner')} · {partnerPreset.name}
      </small>}{imported && <ImportedBadge/>}
    </div></div>
    <div className="row wrap">
      {entry.recognitionOnly && <small>{t('fcRecognitionOnly')}</small>}
      {!entry.recognitionOnly && local && action(localState === 'imported' ? t(entry.parts ? 'revertDomainMutation' : 'revert') : t(entry.parts ? 'removeDomainMutation' : 'remove'), mutation.removeReason,
        () => ({ molecule: removeDomainFcMutation(molecule, selection, mutation, 'single', euByDomain, annotations),
          warnings: mutation.removeWarning ? [mutation.removeWarning] : [] }))}
      {mutation.canRemoveChain && action(mutation.chainImported ? t('revertChain') : t('removeChainMutation'), mutation.removeChainReason,
        () => ({ molecule: removeDomainFcMutation(molecule, selection, mutation, 'chain', euByDomain, annotations),
          warnings: mutation.removeChainWarning ? [mutation.removeChainWarning] : [] }))}
      {hasPartner && action(imported ? t('revertPair') : t('removePair'), mutation.removePairReason,
        () => ({ molecule: removeDomainFcMutation(molecule, selection, mutation, 'pair', euByDomain, annotations) }))}
      {canSwap && action(t('swap'), mutation.swapReason, () => planDomainFcMutationSwap(molecule, selection, mutation, euByDomain, annotations))}
      <PresetDetails entry={entry} siteDetail={detail}/>
    </div>
  </li>;
}

type FrProps = Pick<FcMutationPanelProps, 'molecule' | 'annotations' | 'bindings' | 'canEdit' | 'onFrEdit'>;
function FrMutation({ unit, appliedDomain, molecule, annotations, bindings, canEdit, onFrEdit, confirmMutation }: FrProps & {
  unit: FvUnit; appliedDomain?: number; confirmMutation: ConfirmMutation;
}): ReactElement {
  const t = useWorkbenchText();
  const state = frPresetStatus(molecule, unit, bindings);
  const hasImported = state.endpoints.some(site => site.status === 'imported');
  const complete = state.endpoints.length === 2 && state.endpoints.every(site => site.status === 'applied' || site.status === 'imported');
  const partial = !complete && state.status === 'partial';
  const local = state.endpoints.find(site => site.id === appliedDomain);
  const appliedSites = frRoles.flatMap(role => {
    const { id, chain } = unit[role];
    const endpoint = state.endpoints.find(site => site.id === id);
    if (endpoint?.status !== 'applied' && endpoint?.status !== 'imported') return [];
    const { name, sites } = frPresets[role];
    return [`${id === appliedDomain ? t('selectedDomain') : t('partnerDomain')} · ${t('chainNumber', { number: chain + 1 })} · ${sites || name}`];
  });
  const detail = appliedDomain === undefined ? frHint(t) : [...appliedSites, evidenceText(t, frPresets.vh.summary)].join('\n');
  const [restoreSelection, setRestoreSelection] = useState<Record<number, string>>({});
  const restoration = [unit.vh, unit.vl].flatMap(({ chain, index, id }) => {
    const domain = molecule.chains[chain]?.domains[index];
    if (!domain || !state.endpoints.some(site => site.id === id && site.status === 'imported')) return [];
    const options = importedFrRestoreOptions(domain);
    const chosen = restoreSelection[id];
    return [{ domain, id, options, value: chosen && options.includes(chosen) ? chosen : options[0]! }];
  });
  const restore = Object.fromEntries(restoration.map(({ id, value }) => [id, value]));
  function button(label: string, operation: 'apply' | 'remove', id?: number, primary = false): ReactElement {
    const result = !canEdit ? { ok: false as const, reason: t('fixAbmlFirst') } : operation === 'apply'
      ? applyFrPreset(molecule, annotations, unit, bindings) : removeFrPreset(molecule, annotations, unit, bindings, id, restore);
    return <HintButton className={primary ? 'toggle' : undefined}
      aria-pressed={primary ? (partial ? 'mixed' : complete) : undefined}
      disabled={!result.ok} hint={result.ok ? undefined : evidenceText(t, result.reason)} multiline
      onClick={() => {
        if (!result.ok) return;
        const warnings = operation === 'remove' && id !== undefined && complete
          ? [t('dsFvUnpairedWarning')] : [];
        confirmMutation(warnings, () => onFrEdit(result.molecule, result.annotations));
      }}>{label}</HintButton>;
  }
  return <li className="preset" data-mutation="dsfv" style={appliedDomain === undefined ? undefined : mutationColor('fr')}>
    <div className="preset-info">
      <div className="preset-head"><MutationName name={FR_PRESET_NAME} detail={detail}/>
        <small>VH {unit.vh.id} · VL {unit.vl.id}</small>
        {hasImported && <ImportedBadge/>}{partial && <small className="fc-partial">{t('partial')}</small>}
      </div>
      {state.reason && <small>{evidenceText(t, state.reason)}</small>}
      {hasImported && <small>{t('restoreResidueHint')}</small>}
      {restoration.map(({ domain, id, options, value }) => <label className="field" key={id}>
       {t('restoreTo', { domain: domain.type, id })} <select value={value} disabled={!canEdit}
          onChange={event => setRestoreSelection({ ...restoreSelection, [id]: event.target.value })}>
          {options.map(option => <option key={option}>{option}</option>)}
        </select>
      </label>)}
    </div><div className="row wrap">
    {appliedDomain === undefined
      ? button(complete ? (hasImported ? t('revert') : t('remove')) : partial ? t('applyRemaining') : t('apply'), complete ? 'remove' : 'apply', undefined, true)
      : (local?.status === 'applied' || local?.status === 'imported') && button(local.status === 'imported' ? t('revert') : t('remove'), 'remove', appliedDomain)}
    {(appliedDomain !== undefined || partial) && button(hasImported ? t('revertPair') : t('removePair'), 'remove')}
  </div></li>;
}

export function FcMutationPanel(props: FcMutationPanelProps): ReactElement {
  const t = useWorkbenchText();
  const { molecule, selection, euByDomain, annotations, canEdit, canEditSubclass, onEdit, onSubclass,
    disulfide, crossMab, junction, junctionAvailable, disclosureOverrides, onDisclosureChange } = props;
  const subclassHint = useId();
  const warningTitle = useId();
  const warningDialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState<{ molecule: AbmlMolecule; warnings: readonly string[];
    apply: () => void }>();
  useLayoutEffect(() => {
    const dialog = warningDialog.current;
    if (pending && dialog && !dialog.open) dialog.showModal();
  }, [pending]);
  const confirmMutation: ConfirmMutation = (warnings, apply) => {
    if (!warnings.length) { apply(); return; }
    setPending({ molecule, warnings, apply });
  };
  function finish(action?: () => void) {
    warningDialog.current?.close();
    setPending(undefined);
    if (pending?.molecule === molecule && canEdit) action?.();
  }
  const units = useMemo(() => findFcUnits(molecule), [molecule]);
  const fvUnits = useMemo(() => findFvUnits(molecule), [molecule]);
  const chains = [...new Set(units.flatMap(({ chains: [a, b] }) => b === undefined ? [a] : [a, b]))];
  const selectedChain = selection && chains.includes(selection.chain) ? selection.chain : undefined;
  const scope = selectedChain === undefined ? t('allFcLower') : t('selectedFcUnit');
  const selectedUnits = units.filter(unit => unit.chains.includes(selectedChain));
  const otherChain = selectedUnits.length === 1 ? selectedUnits[0]?.chains.find(chain => chain !== selectedChain) : undefined;
  const eligibleReferenceChains = referenceSubclassChains(molecule);
  const individuallySelected = selection && eligibleReferenceChains.includes(selection.chain) ? selection.chain : undefined;
  const referenceChains = selectedChain === undefined
    ? individuallySelected !== undefined ? [individuallySelected] : chains.length ? chains : eligibleReferenceChains
    : otherChain === undefined ? [selectedChain] : [Math.min(selectedChain, otherChain), Math.max(selectedChain, otherChain)];
  const subclass = fcReferenceSubclass(molecule, referenceChains, euByDomain);
  const selectedDomain = selection && molecule.chains[selection.chain]?.domains[selection.index];
  const selectedVariable = selectedDomain?.type === 'VH' || selectedDomain?.type === 'VL';
  const selectedFv = selectedVariable ? fvUnits.find(unit => [unit.vh.id, unit.vl.id].some(id => id === selectedDomain.id)) : undefined;
  const visibleFv = selectedVariable ? (selectedFv ? [selectedFv] : []) : fvUnits;
  const unavailableFv = visibleFv.length ? undefined : fvUnitUnavailableReason(molecule, selectedVariable ? selectedDomain.id : undefined);
  const selectedFrStatus = selectedFv && frPresetStatus(molecule, selectedFv, props.bindings);
  const hasFr = selectedFrStatus?.endpoints.some(site => site.status === 'applied' || site.status === 'imported');
  const selectedFc = selectedDomain?.type === 'H' || selectedDomain?.type === 'CH2' || selectedDomain?.type === 'CH3';
  const selectedFabConstant = selectedDomain?.type === 'CH1' || selectedDomain?.type === 'CL';
  const hasAppliedFc = selection && selectedFc && selectedDomain.split === undefined;
  const applied = hasAppliedFc ? listDomainFcMutations(molecule, selection, euByDomain, annotations) : [];
  const plans = useMemo(() => new Map(FC_MUTATION_GROUPS.map(group => [group.id, group.entries.map(entry =>
    ({ entry, plan: canEdit ? planFcMutationAction(molecule, entry.id, selection, euByDomain, annotations) : undefined }))])),
    [molecule, selection, euByDomain, annotations, canEdit]);
  const selectedCh2 = selectedDomain?.type === 'CH2';
  const selectedCh3 = selectedDomain?.type === 'CH3';
  const hingeGuardrails = fcHingeGuardrails(molecule, euByDomain).filter(({ chain }) => referenceChains.includes(chain));
  const renderPreset = ({ entry, plan }: { entry: CatalogEntry; plan: ReturnType<typeof planFcMutationAction> | undefined }) => {
    const next = plan?.molecule;
    const restricted = entry.supportedSubclasses;
    const mismatch = restricted && subclass && subclass !== 'mixed' && !restricted.includes(subclass);
    const badge = restricted ? t('subclassOnly', { subclasses: restricted.join(' / ') }) : undefined;
    const restriction = mismatch ? t('subclassMismatch', { restriction: badge ?? '', subclass }) : undefined;
    const reason = restriction ?? plan?.reason ?? (!canEdit ? t('fixAbmlFirst') : undefined);
    const needsEuNumbering = /(?:^| · )Verified backend EU numbering (?:is required|must confirm)/.test(reason ?? '');
    const localizedReason = reason && evidenceText(t, reason);
    const inlineReason = mismatch || needsEuNumbering ? undefined : localizedReason;
    const override = plan?.overrideNote && evidenceText(t, plan.overrideNote);
    const name = evidenceText(t, entry.name);
    const state = plan?.state ?? 'none';
    const label = state === 'all' ? (plan?.imported ? t('revert') : t('remove')) : state === 'partial' ? t('applyRemaining') : selectedChain === undefined ? t('applyAll') : t('apply');
    const unpaired = plan?.standaloneChains.map(chain => t('unpairedChain', { number: chain + 1 })).join(' ');
    const hint = localizedReason || [override, unpaired].filter(Boolean).join(' ') || t('presetAction', { action: label, name, scope });
    const revert = plan?.revertMolecule;
    return <li className="preset fc-catalog-preset" key={entry.id}>
      <div className="preset-info">
        <div className="preset-head"><MutationName name={name} detail={entryDetail(t, entry)}/>
          <small>{entry.domainLabel ?? entry.domain}{entry.annotationOnly ? t('annotationOnly') : ''}</small>
          {restricted && <small className="fc-badge" data-warning={mismatch || undefined}>{badge}</small>}
          {plan?.imported && <ImportedBadge/>}{state === 'partial' && <small className="fc-partial">{t('partial')}</small>}
        </div>
        {inlineReason && <small data-blocked={reason?.includes('EU 435') || undefined}>{inlineReason}</small>}
        {!reason && plan?.overrideNote && <small>{override}</small>}
        {!reason && unpaired && (entry.presets[1] || entry.id === 'RF') && <small>{unpaired}</small>}
      </div>
      <div className="row wrap"><PresetDetails entry={entry}/>{!entry.recognitionOnly && <HintButton className="toggle" aria-pressed={state === 'partial' ? 'mixed' : state === 'all'}
        aria-label={t('presetScope', { name, scope })} disabled={!next || Boolean(mismatch)} hint={hint} multiline onClick={() => {
          if (!next) return;
          confirmMutation(plan?.warnings ?? [], () => onEdit(next));
        }}>{label}</HintButton>}
        {state === 'partial' && plan?.imported && <HintButton disabled={!revert || Boolean(mismatch)}
          hint={restriction ?? (plan.revertReason && evidenceText(t, plan.revertReason))} multiline onClick={() => revert && onEdit(revert)}>{t('revert')}</HintButton>}
      </div>
    </li>;
  };
  const disclosureDefaults: Record<MutationDisclosureSection, boolean> = {
    fr: selectedVariable,
    disulfide: selectedDomain?.type === 'H' || selectedCh3 || selectedFabConstant,
    fcrn: selectedCh2 || selectedCh3,
    effector: selectedCh2,
    kih: selectedCh3 || !selectedDomain,
    crossmab: selectedFabConstant,
    other: selectedCh3 || selectedFabConstant && junctionAvailable,
  };

  function disclosure(section: MutationDisclosureSection) {
    const open = disclosureOverrides[section] ?? disclosureDefaults[section];
    return {
      open,
      onToggle: (event: React.SyntheticEvent<HTMLDetailsElement>) => {
        if (event.currentTarget.open !== open) onDisclosureChange(section, event.currentTarget.open);
      },
    };
  }

  return <>
    <Panel title={selectedChain === undefined ? individuallySelected !== undefined ? t('chainNumber', { number: individuallySelected + 1 })
      : t(chains.length ? 'allFc' : 'referenceSettings') : otherChain === undefined ? t('chainNumber', { number: selectedChain + 1 })
      : t('fcPair', { a: Math.min(selectedChain, otherChain) + 1, b: Math.max(selectedChain, otherChain) + 1 })}>
      <label className="field">{t('referenceSubclass')}<select data-reference-subclass aria-label={t('fcPresetSubclass')} value={subclass ?? ''}
        disabled={!canEdit || !canEditSubclass || !referenceChains.length}
        aria-describedby={!canEditSubclass ? subclassHint : undefined}
        onChange={event => onSubclass(referenceChains, HUMAN_SUBCLASSES.find(value => value === event.target.value) ?? null)}>
        <option value="">{t('notSpecified')}</option>{subclass === 'mixed' && <option disabled value="mixed">{t('mixed')}</option>}
        {HUMAN_SUBCLASSES.map(value => <option key={value}>{value}</option>)}
      </select></label>
      {!canEditSubclass && <p id={subclassHint} className="hint">{t('fcLockedSubclass')}</p>}
      {hingeGuardrails.map(({ chain, warning, hinge }) => {
        let next: AbmlMolecule | undefined;
        let reason: string | undefined;
        if (canEdit && hinge) {
          try { next = applyFcPreset(molecule, chain, hinge.index, 'S228P', true, hinge.id === undefined ? undefined : euByDomain?.get(hinge.id)); }
          catch (error) { reason = evidenceText(t, error instanceof Error ? error.message : String(error)); }
        }
        return <div className="fc-guardrail" key={chain}><p>{evidenceText(t, warning)}</p>
          {hinge && <HintButton disabled={!next} hint={reason} onClick={() => next && onEdit(next)}>{t('fcAddS228P')}</HintButton>}
        </div>;
      })}
    </Panel>
    {(hasAppliedFc || selectedVariable) && <Panel title={t('appliedMutations')} className="applied-mutations">
      {applied.length || hasFr ? <ul>{hasAppliedFc && applied.map(mutation => <AppliedMutation key={mutation.entry.id} mutation={mutation}
        molecule={molecule} selection={selection} euByDomain={euByDomain} annotations={annotations}
        canEdit={canEdit} onEdit={onEdit} confirmMutation={confirmMutation}/>)}
        {hasFr && selectedFv && selectedDomain?.id !== undefined && <FrMutation {...props} unit={selectedFv}
          appliedDomain={selectedDomain.id} confirmMutation={confirmMutation}/>}</ul>
        : <p className="hint">{t('noAppliedMutations')}</p>}
    </Panel>}
    {MUTATION_CATEGORIES.map(({ id }) => <div className="fc-group-slot" key={id}>
      {id === 'other' && <details {...disclosure('crossmab')} className="panel-section fc-mutation-group"><summary>CrossMab</summary>{crossMab}</details>}
      <details {...disclosure(id)} className="panel-section fc-mutation-group" data-category={id} style={mutationColor(id)}>
        <summary>{mutationCategoryText(t, id)}</summary>
        {id === 'fr' && <ul className="preset-list">
          {visibleFv.length ? visibleFv.map(unit => <FrMutation key={`${unit.vh.id}:${unit.vl.id}`} {...props} unit={unit} confirmMutation={confirmMutation}/>)
            : <li className="preset"><div className="preset-info">
              <div className="preset-head"><MutationName name={FR_PRESET_NAME} detail={frHint(t)}/></div>
              <small>{unavailableFv && evidenceText(t, unavailableFv)}</small>
            </div><HintButton className="toggle" disabled hint={canEdit && unavailableFv ? evidenceText(t, unavailableFv) : t('fixAbmlFirst')} multiline>{t('apply')}</HintButton></li>}
        </ul>}
        {id === 'disulfide' && disulfide}
        {id === 'effector' ? (['fcAttenuation', 'fcEnhancement'] as const).map(section => (
          <div key={section} className="fc-preset-section">
            <h3>{t(section)}</h3>
            <ul className="preset-list">{plans.get(id)?.filter(({ entry }) => {
              const term = ABML_PRESETS.find(preset => preset.id === entry.presets[0])?.term;
              return (term?.startsWith('ENHANCE') === true) === (section === 'fcEnhancement');
            }).map(renderPreset)}</ul>
          </div>
        )) : !!plans.get(id)?.length && <ul className="preset-list">{plans.get(id)?.map(renderPreset)}</ul>}
        {id === 'other' && junction}
      </details>
    </div>)}
    {pending && <dialog className="sequence-dialog" ref={warningDialog} aria-labelledby={warningTitle} onCancel={event => {
      event.preventDefault();
      finish();
    }}>
      <header><h2 id={warningTitle}>{t('confirmMutationChange')}</h2></header>
      <ul>{pending.warnings.map(warning => <li key={warning}>{evidenceText(t, warning)}</li>)}</ul>
      <footer className="row wrap end">
        <button type="button" autoFocus onClick={() => finish()}>{t('cancel')}</button>
        <button type="button" className="primary" onClick={() => finish(pending.apply)}>{t('continue')}</button>
      </footer>
    </dialog>}
  </>;
}
