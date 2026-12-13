import { evidenceText, mutationCategoryText, presetText, useWorkbenchText, WorkbenchLanguage } from './sequence-import-language';
import { useContext, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { IGG4_CFAE_PRESET, ABML_PRESETS, FC_MUTATION_GROUPS, fcHingeGuardrails, FR_PRESET_NAME, HUMAN_SUBCLASSES, MUTATION_CATEGORIES, applyFrPreset,
  describeFcMutationEntry, describePreset, findFvUnits, frPresetStatus, fvUnitUnavailableReason, importedFrRestoreOptions, removeFrPreset,
  fcPresetCategory, fcReferenceSubclass, referenceSubclassChains, findFcUnits, isFcPairEntry, listDomainFcMutations, planDomainFcMutationSwap, planFcMutationAction, removeDomainFcMutation } from '@multiab/core';
import type { AbmlMolecule, AppliedDomainMutation, BackendEuNumbering, DomainAddress, DomainAnnotationBinding,
  FvUnit, HumanSubclass, MutationCategory, StructureAnnotations } from '@multiab/core';
import { HintButton, Icon, Panel } from './ui';
import catalog from './fc-preset-catalog.json';

type MutationDisclosureSection = MutationCategory | 'crossmab';
export type MutationDisclosureOverrides = Partial<Record<MutationDisclosureSection, boolean>>;

interface FcMutationPanelProps {
  onLocate: (address: DomainAddress) => void;
  molecule: AbmlMolecule;
  selection: DomainAddress | undefined;
  euByDomain: ReadonlyMap<number, BackendEuNumbering> | undefined;
  bindings: ReadonlyMap<number, DomainAnnotationBinding> | undefined;
  annotations: StructureAnnotations | undefined;
  canEdit: boolean;
  onEdit: (molecule: AbmlMolecule) => void;
  onFrEdit: (molecule: AbmlMolecule, structure: StructureAnnotations | undefined) => void;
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
type CatalogRecord = (typeof catalog.entries)[keyof typeof catalog.entries] & { readonly link?: string; readonly example?: { name: string; link: string } };
const catalogRecords: Readonly<Record<string, CatalogRecord>> = catalog.entries;

function PatentReferences({ ids }: { ids: readonly string[] }) {
  const t = useWorkbenchText();
  const publications: Record<string, { number: string; expiry: string }> = catalog.publications;
  const records = ids.flatMap(id => publications[id] ? [publications[id]] : []);
  const dates = records.filter(record => record.expiry);
  return <>
    <dt>{t('fcPatents')}</dt><dd>{records.length ? records.map(({ number }) =>
      <div key={number}><a href={'https://patents.google.com/patent/' + number + '/en'} target="_blank" rel="noreferrer">{number}</a></div>) : t('fcMissing')}</dd>
    <dt>{t('fcExpiry')}</dt><dd>{dates.length ? dates.map(({ number, expiry }) =>
      <div key={number}>{number} · {expiry}</div>) : t('fcMissing')}
      <small>{t('fcPublic')} · Google Patents · {catalog.patentChecked}</small>
    </dd>
  </>;
}

function PresetDetails({ entry, siteDetail }: { entry?: CatalogEntry; siteDetail?: string }): ReactElement {
  const t = useWorkbenchText();
  const language = useContext(WorkbenchLanguage);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const title = useId();
  const [open, setOpen] = useState(false);
  const name = entry ? evidenceText(t, entry.name) : FR_PRESET_NAME;
  const id = entry?.id ?? 'dsfv';
  const extra = Object.entries(catalog.supplement).find(([key]) => key === id)?.[1];
  const summary = entry ? entryDetail(t, entry).split('\n') : [];
  const sites = entry ? summary.slice(1, -1).join('\n') || presetText(t, describePreset(entry.presets[0])).sites : 'VH 44C / VL 100C';
  const records = (id === 'cFAE' ? ['cFAE-IgG1', 'cFAE-IgG4'] : [id]).flatMap(key => {
    const record = catalogRecords[key];
    return record ? [{ id: key, record }] : [];
  });
  useLayoutEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal();
  }, [open]);
  function close() {
    dialog.current?.close();
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  return <>
    <button ref={trigger} type="button" className="fc-details-button" aria-haspopup="dialog" data-hint={siteDetail ?? (entry ? entryDetail(t, entry) : frHint(t))} data-hint-multiline aria-label={t('fcOpenDetails', { name })} onClick={() => setOpen(true)}><Icon name="info"/></button>
    {open && <dialog className="sequence-dialog fc-detail-dialog" ref={dialog} aria-labelledby={title}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
      }}
      onCancel={event => { event.preventDefault(); close(); }}>
      <header><h2 id={title}>{name}</h2><button type="button" autoFocus aria-label={t('fcCloseDetails')} onClick={close}>×</button></header>
      <div className="sequence-dialog-body">
        <dl>
          <dt>{entry ? t('fcEuSites') : 'Kabat'}</dt><dd>{sites}</dd>
          {siteDetail && <><dt>{t('appliedMutations')}</dt><dd>{siteDetail}</dd></>}
          {entry && <><dt>{t('referenceSubclass')}</dt><dd>{entry.domainLabel ?? entry.domain} · {(entry.supportedSubclasses ?? HUMAN_SUBCLASSES).join(' / ')}</dd></>}
          {!records.length && entry && <><dt>{t('fcPresetFunction')}</dt><dd>{summary.at(-1)}</dd></>}
        </dl>
        {extra && <section className="fc-detail-record"><dl>
          <dt>{t('fcLiterature')}</dt><dd><a href={extra.link} target="_blank" rel="noreferrer">{extra.ref}</a></dd>
          <dt>{t('fcClinical')}</dt><dd>{extra.examples || t('fcMissing')}</dd>
          <PatentReferences ids={[extra.pat]}/>
        </dl><p>{language === 'zh' ? extra.zh : extra.en}</p></section>}
        {records.map(({ id, record }) => {
          return <section key={id} className="fc-detail-record">
            {records.length > 1 && <h3>{record.templates}</h3>}
            <dl>
              <dt>{t('fcPresetFunction')}</dt><dd>{language === 'zh' ? record.notesZh : record.notes}</dd>
              <dt>{t('fcLiterature')}</dt><dd>{record.link ? <a href={record.link} target="_blank" rel="noreferrer">{record.literature}</a>
                : record.example ? <a href={record.example.link} target="_blank" rel="noreferrer">{t('source')}</a> : t('fcMissing')}</dd>
              <dt>{t('fcClinical')}</dt><dd>
                {record.example ? <a href={record.example.link} target="_blank" rel="noreferrer">{record.example.name}</a> : t('fcMissing')}
              </dd>
              <PatentReferences ids={record.patentIds}/>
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

type ConfirmMutation = (warnings: readonly string[], apply: () => void, both?: { message: string; preview: readonly string[]; apply: () => void }) => void;

function importPreview(before: AbmlMolecule, after: AbmlMolecule, t: ReturnType<typeof useWorkbenchText>) {
  const changed = before.sequences.filter(record => record.kind === 'ASEQ'
    && after.sequences.find(next => next.kind === 'ASEQ' && next.id === record.id)?.value !== record.value);
  return before.chains.flatMap((chain, i) => chain.domains.flatMap(domain => {
    const prior = changed.find(record => record.id === domain.id);
    if (!prior) return [];
    const next = after.sequences.find(record => record.kind === 'ASEQ' && record.id === domain.id)?.value;
    const sites = next?.length === prior.value.length ? Array.from(prior.value, (aa, j) =>
      aa === next[j] ? '' : `${aa}${j + 1} → ${next[j]}`).filter(Boolean).join(', ') : `${prior.value.length} → ${next?.length ?? 0} aa`;
    return [`${t('chainNumber', { number: i + 1 })} · ${domain.type}(${domain.id}) · ASEQ ${sites}`];
  }));
}

const mutationOrder = FC_MUTATION_GROUPS.flatMap(group => group.entries.map(entry => entry.id));
type AppliedSite = { address: DomainAddress; mutation: AppliedDomainMutation; kih: string | undefined };
type Removal = { label: string; warnings: string[]; apply: () => void };

function AppliedMutation({ sites, props, onSwap, choose }: {
  sites: AppliedSite[];
  props: FcMutationPanelProps;
  onSwap: (address: DomainAddress, mutation: AppliedDomainMutation) => void;
  choose: (options: Removal[]) => void;
}): ReactElement {
  const t = useWorkbenchText();
  const { molecule, euByDomain, annotations, canEdit, onEdit, onLocate } = props;
  const { entry } = sites[0]!.mutation;
  const chainName = (chain: number) => t('chainNumber', { number: chain + 1 });
  const domain = ({ chain, index }: DomainAddress) => molecule.chains[chain]!.domains[index]!;
  const byChain = Map.groupBy(sites, site => site.address.chain);
  const initial = ({ mutation }: AppliedSite) => entry.recognitionOnly || mutation.localState === 'imported';
  const mixed = sites.some(initial) && !sites.every(initial);
  const badge = (site: AppliedSite) => initial(site) ? <ImportedBadge/> :
    site.mutation.localState === 'sequence' ? <small className="fc-badge">{t('addedMutation')}</small> : null;
  const detail = sites.map(({ address, mutation }) => presetDetail(presetText(t, describePreset(mutation.local!)),
    chainName(address.chain) + ' · ' + domain(address).type)).join('\n\n');
  const swap = sites.find(({ mutation }) => mutation.canSwap);
  const options: Removal[] = [];
  const reasons: string[] = [];
  function add(site: AppliedSite, mode: 'single' | 'chain' | 'pair', label: string, reason?: string, warning?: string) {
    if (reason || !canEdit) { reasons.push(reason ?? t('fixAbmlFirst')); return; }
    const { mutation, address } = site;
    const imported = mode === 'single' ? initial(site) : mode === 'chain' ? mutation.chainImported : mutation.pairImported;
    const next = removeDomainFcMutation(molecule, address, mutation, mode, euByDomain, annotations);
    options.push({ label, warnings: [label, ...warning ? [warning] : [], ...imported ? [t('importChange')] : [],
      ...importPreview(molecule, next, t)], apply: () => onEdit(next) });
  }
  if (!entry.recognitionOnly) {
    for (const [chain, group] of byChain) {
      for (const site of group) {
        const m = site.mutation;
        if (!m.mixedParts) add(site, 'single', chainName(chain) + ' · ' + domain(site.address).type, m.removeReason, m.removeWarning);
      }
      const first = group[0]!;
      const m = first.mutation;
      if (m.canRemoveChain) add(first, 'chain', chainName(chain) + ' · ' + (m.mixedParts ? t('removeAddition') : entry.domainLabel),
        m.removeChainReason, m.removeChainWarning);
    }
    const first = sites[0]!;
    const m = first.mutation;
    if (byChain.size === 2 && m.hasPartner) add(first, 'pair', t('fcScopeBothChains') + (mixed ? ' · ' + t('removeAddition') : ''),
      m.removePairReason, m.removePairWarning);
  }
  return <li data-mutation={entry.id} style={mutationColor(fcPresetCategory(entry.presets[0]))}>
    <div className="preset-info"><div className="preset-head">
      <b className="preset-name">{evidenceText(t, entry.name)}</b><PresetDetails entry={entry} siteDetail={detail}/>
      {!mixed && badge(sites[0]!)}
    </div>
    <div className="row wrap">{[...byChain].map(([chain, group]) => {
      const site = group[0]!;
      const local = site.mutation.local!;
      const role = entry.id.startsWith('KiH') && site.kih ? t(site.kih === 'KIH-knob' ? 'knobRole' : 'holeRole')
        : entry.presets.length > 1 ? local : group.map(item => domain(item.address).type).join('+');
      return <span key={chain}><button type="button" onClick={() => onLocate(site.address)}>{chainName(chain)} · {role}</button>
        {mixed && (site.mutation.mixedParts ? group.map(item => <small key={item.address.index}>{domain(item.address).type} {badge(item)}</small>) : badge(site))}
        {group.some(({ address, mutation }) => mutation.localState === 'annotation' && !entry.annotationOnly && mutation.removeReason &&
          molecule.sequences.some(record => record.kind === 'ASEQ' && record.id === domain(address).id)) &&
          <small className="fc-badge" data-warning>{t('unverifiedImport')}</small>}
      </span>;
    })}</div></div>
    <div className="row wrap">
      {entry.recognitionOnly ? <small>{t('fcRecognitionOnly')}</small> :
        <HintButton disabled={!options.length} hint={reasons.map(reason => evidenceText(t, reason)).join(' ')}
          onClick={() => choose(options)}>{t(sites.some(initial) ? 'revert' : 'remove')}</HintButton>}
      {swap && <HintButton disabled={!canEdit || Boolean(swap.mutation.swapReason)}
        hint={swap.mutation.swapReason && evidenceText(t, swap.mutation.swapReason)}
        onClick={() => onSwap(swap.address, swap.mutation)}>{t('swap')}</HintButton>}
    </div>
  </li>;
}

type FrProps = Pick<FcMutationPanelProps, 'onLocate' | 'molecule' | 'annotations' | 'bindings' | 'canEdit' | 'onFrEdit'>;
function FrMutation({ onLocate, unit, appliedDomain, molecule, annotations, bindings, canEdit, onFrEdit, confirmMutation }: FrProps & {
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
  return <li className="preset fc-catalog-preset" data-mutation="dsfv" style={appliedDomain === undefined ? undefined : mutationColor('disulfide')}>
    <div className="preset-info">
      <div className="preset-head"><b className="preset-name">{FR_PRESET_NAME}</b><PresetDetails siteDetail={detail}/>
        {appliedDomain === undefined ? <small>VH {unit.vh.id} · VL {unit.vl.id}</small>
          : frRoles.map(role => <button key={role} type="button" onClick={() => onLocate(unit[role])}>
            {t('chainNumber', { number: unit[role].chain + 1 })} · {role.toUpperCase()} {unit[role].id}
          </button>)}
        {hasImported ? <ImportedBadge/> : appliedDomain !== undefined && <small className="fc-badge">{t('addedMutation')}</small>}{partial && <small className="fc-partial">{t('partial')}</small>}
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
      ? button(complete ? (hasImported ? t('revertPair') : t('removePair')) : partial ? t('applyRemaining') : t('applyPair'), complete ? 'remove' : 'apply', undefined, true)
      : (local?.status === 'applied' || local?.status === 'imported') && button(local.status === 'imported' ? t('revert') : t('remove'), 'remove', appliedDomain)}
    {(appliedDomain !== undefined || partial) && button(hasImported ? t('revertPair') : t('removePair'), 'remove')}
  </div></li>;
}

export function FcMutationPanel(props: FcMutationPanelProps): ReactElement {
  const t = useWorkbenchText();
  const { molecule, selection, euByDomain, annotations, canEdit, onEdit,
    disulfide, crossMab, junction, junctionAvailable, disclosureOverrides, onDisclosureChange } = props;
  const warningTitle = useId();
  const warningDialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState<{ molecule: AbmlMolecule; warnings: readonly string[];
    apply: () => void; options?: Removal[]; both?: { message: string; preview: readonly string[]; apply: () => void } }>();
  useLayoutEffect(() => {
    warningDialog.current?.close();
    setPending(undefined);
  }, [molecule, selection?.chain, selection?.index, canEdit, euByDomain, annotations]);
  useLayoutEffect(() => {
    const dialog = warningDialog.current;
    if (pending && dialog && !dialog.open) dialog.showModal();
  }, [pending]);
  const confirmMutation: ConfirmMutation = (warnings, apply, both) => {
    if (!warnings.length && !both) { apply(); return; }
    setPending({ molecule, warnings, apply, ...(both ? { both } : {}) });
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
  const [flips, setFlips] = useState<Record<string, number[]>>({});
  useLayoutEffect(() => setFlips(current => Object.keys(current).length ? {} : current), [molecule, selection?.chain, selection?.index]);
  const selectedUnits = units.filter(unit => unit.chains.includes(selectedChain));
  const otherChain = selectedUnits.length === 1 ? selectedUnits[0]?.chains.find(chain => chain !== selectedChain) : undefined;
  const eligibleReferenceChains = referenceSubclassChains(molecule);
  const individuallySelected = selection && eligibleReferenceChains.includes(selection.chain) ? selection.chain : undefined;
  const referenceChains = selectedChain === undefined
    ? individuallySelected !== undefined ? [individuallySelected] : chains.length ? chains : eligibleReferenceChains
    : otherChain === undefined ? [selectedChain] : [Math.min(selectedChain, otherChain), Math.max(selectedChain, otherChain)];

  const selectedDomain = selection && molecule.chains[selection.chain]?.domains[selection.index];
  const selectedVariable = selectedDomain?.type === 'VH' || selectedDomain?.type === 'VL';
  const selectedFv = selectedVariable ? fvUnits.find(unit => [unit.vh.id, unit.vl.id].some(id => id === selectedDomain.id)) : undefined;
  const visibleFv = selectedVariable ? (selectedFv ? [selectedFv] : []) : selection ? [] : fvUnits;
  const unavailableFv = visibleFv.length ? undefined : fvUnitUnavailableReason(molecule, selectedVariable ? selectedDomain.id : undefined);
  const appliedFr = fvUnits.flatMap(unit => {
    const site = frPresetStatus(molecule, unit, props.bindings).endpoints.find(site => site.status === 'applied' || site.status === 'imported');
    return site ? [{ unit, id: site.id }] : [];
  });
  const selectedFc = selectedDomain?.type === 'H' || selectedDomain?.type === 'CH2' || selectedDomain?.type === 'CH3';
  const selectedFabConstant = selectedDomain?.type === 'CH1' || selectedDomain?.type === 'CL';
  const hasAppliedFc = selection && selectedFc && selectedDomain.split === undefined;
  const applied = useMemo(() => molecule.chains.flatMap(({ domains }, chain) => domains.flatMap((domain, index) => {
    if (!['CH2', 'CH3', 'H'].includes(domain.type) || domain.split !== undefined) return [];
    const address = { chain, index };
    const items = listDomainFcMutations(molecule, address, euByDomain, annotations).filter(item => item.local);
    const kih = items.find(item => item.entry.id === 'KiH')?.local;
    return items.map(mutation => ({ address, mutation, kih }));
  })), [molecule, euByDomain, annotations]);
  const cards = Map.groupBy(applied, ({ address, mutation }) => {
    const unit = units.filter(unit => unit.chains.includes(address.chain));
    const key = unit.length === 1 ? unit[0]!.chains.join('-') : 'chain-' + address.chain;
    return mutation.entry.id + ':' + key;
  });
  function choose(options: Removal[]) {
    setPending({ molecule, options, ...options[0]! });
  }
  function previewSwap(address: DomainAddress, mutation: AppliedDomainMutation) {
    const change = planDomainFcMutationSwap(molecule, address, mutation, euByDomain, annotations);
    const roles = units.find(unit => unit.chains.includes(address.chain))?.chains.flatMap(chain => {
      if (chain === undefined) return [];
      const role = chain === address.chain ? mutation.partner : mutation.local;
      return [t('chainNumber', { number: chain + 1 }) + ' · ' + (role ? presetText(t, describePreset(role)).name : t('unchangedSide'))];
    }) ?? [];
    confirmMutation([...(change.warnings ?? []), t('swap'), ...roles, ...importPreview(molecule, change.molecule, t)], () => onEdit(change.molecule));
  }
  const plans = useMemo(() => new Map(FC_MUTATION_GROUPS.map(group => [group.id, group.entries.flatMap(entry => {
    if (!units.length || entry.recognitionOnly) return [];
    if (selection && (!hasAppliedFc || !(entry.parts?.some(part => part.domain === selectedDomain.type)
      ?? (entry.domain === selectedDomain.type)))) return [];
    const targets = selectedChain !== undefined && !isFcPairEntry(entry) ? [selectedChain] : referenceChains;
    const restricted = entry.supportedSubclasses;
    const refs = targets.map(chain => fcReferenceSubclass(molecule, [chain], euByDomain));
    const compatible = restricted && refs.filter(sc => sc && sc !== 'mixed' && restricted.includes(sc));
    if (compatible && !compatible.length && refs.some(sc => sc && sc !== 'mixed')) return [];
    const mismatch = Boolean(compatible?.length && compatible.length < refs.length);
    const plan = canEdit ? planFcMutationAction(molecule, entry.id, selection, euByDomain, annotations, flips[entry.id]) : undefined;
    return [{ entry, mismatch, plan }];
  })])), [molecule, selection, euByDomain, annotations, canEdit, flips, units]);
  const selectedCh2 = selectedDomain?.type === 'CH2';
  const selectedCh3 = selectedDomain?.type === 'CH3';
  const hingeGuardrails = fcHingeGuardrails(molecule, euByDomain);
  let stabilized = molecule;
  const eligible: string[] = [];
  const blocked: string[] = [];
  const hingeWarnings: string[] = [];
  for (const { chain, hinge, warning } of hingeGuardrails) {
    const plan = hinge && planFcMutationAction(stabilized, 'S228P', { chain, index: hinge.index }, euByDomain, annotations);
    if (plan?.state === 'none' && plan.molecule && !plan.reason) {
      eligible.push(t('chainNumber', { number: chain + 1 }));
      stabilized = plan.molecule;
      hingeWarnings.push(...plan.warnings ?? []);
    } else blocked.push(evidenceText(t, plan?.reason ?? warning));
  }
  const renderPreset = ({ entry, plan, mismatch }: { entry: CatalogEntry; mismatch: boolean; plan: ReturnType<typeof planFcMutationAction> | undefined }) => {
    const next = plan?.molecule;
    const restricted = entry.supportedSubclasses;
    const badge = mismatch && restricted ? t('subclassOnly', { subclasses: restricted.join(' / ') }) : undefined;
    const reason = badge ?? plan?.reason ?? (!canEdit ? t('fixAbmlFirst') : undefined);
    const needsEuNumbering = /(?:^| · )Verified backend EU numbering (?:is required|must confirm)/.test(reason ?? '');
    const localizedReason = reason && evidenceText(t, reason);
    const inlineReason = mismatch || needsEuNumbering ? undefined : localizedReason;
    const override = plan?.overrideNote && evidenceText(t, plan.overrideNote);
    const name = evidenceText(t, entry.name);
    const state = plan?.state ?? 'none';
    const paired = isFcPairEntry(entry);
    const many = !selection && units.length > 1;
    const actions = paired ? many
      ? ['applyAllPairs', 'removeAllPairs', 'revertAllPairs', 'completePairs'] as const
      : ['applyPair', 'removePair', 'revertPair', 'completePair'] as const
      : !selection ? ['applyAll', 'removeAllFc', 'revertAllFc', 'completeDomains'] as const
      : entry.parts ? ['applyCombination', 'removeChainMutation', 'revertChain', 'completeCombination'] as const
      : ['apply', 'remove', 'revert', 'applyRemaining'] as const;
    const label = plan?.retained?.length ? t('removeAddition') : t(actions[state === 'all' ? plan?.imported ? 2 : 1 : state === 'partial' ? 3 : 0]);
    const unpaired = paired && plan?.standaloneChains.map(chain => t('unpairedChain', { number: chain + 1 })).join(' ');
    const remaining = plan?.remaining?.map(({ chain, index }) => {
      const domain = molecule.chains[chain]!.domains[index]!;
      const part = entry.parts?.find(part => part.domain === domain.type);
      return `${t('chainNumber', { number: chain + 1 })} · ${domain.type} (${domain.id ?? index + 1})${part ? ' · ' + part.preset : ''}`;
    }).join(' / ');
    const hint = localizedReason || [override, unpaired, remaining && `${label} · ${remaining}`].filter(Boolean).join(' ') || `${label} · ${name}`;

    return <li className="preset fc-catalog-preset" key={entry.id}>
      <div className="preset-info">
        <div className="preset-head"><b className="preset-name">{name}</b><PresetDetails entry={entry}/>
          <small>{entry.domainLabel ?? entry.domain}{entry.annotationOnly ? t('annotationOnly') : ''}</small>
          {badge && <small className="fc-badge" data-warning={mismatch || undefined}>{badge}</small>}
          {plan?.imported && <ImportedBadge/>}{state === 'partial' && <small className="fc-partial">{t('presentParts')} · {plan?.present?.join(' / ')}</small>}
          {!!plan?.retained?.length && <small>{t('retainedParts')} · {plan.retained.join(' / ')}</small>}
        </div>
        {plan?.directions?.map(({ first, roles }) => <div className="row wrap" key={first}>
          <small>{roles.map(({ chain, preset }) => `${t('chainNumber', { number: chain + 1 })} · ${preset ? presetText(t, describePreset(preset)).name : t('unchangedSide')}`).join(' / ')}</small>

        </div>)}
        {remaining && <small>{label} · {remaining}</small>}
        {inlineReason && <small data-blocked={reason?.includes('EU 435') || undefined}>{inlineReason}</small>}
        {!reason && plan?.overrideNote && <small>{override}</small>}
        {unpaired && <small>{unpaired}</small>}
      </div>
      <div className="row wrap">
        {applied.filter(({ address, mutation }) => mutation.entry.id === entry.id && mutation.canSwap
          && (mutation.partner || mutation.local === IGG4_CFAE_PRESET) && (!selection || selection.chain === address.chain || mutation.local === IGG4_CFAE_PRESET && otherChain === address.chain)
          && (selection || mutation.local === IGG4_CFAE_PRESET || plan?.directions?.some(direction => direction.first === address.chain)))
          .map(({ address, mutation }) => <HintButton key={address.chain + ':' + address.index}
            aria-label={t('swap') + ' · ' + name + ' · ' + (address.chain + 1)}
            disabled={!canEdit || !!mutation.swapReason} hint={mutation.swapReason && evidenceText(t, mutation.swapReason)}
            onClick={() => previewSwap(address, mutation)}>⇄ {t('swap')}</HintButton>)}
        {plan?.directions?.map(({ first, roles, editable }) => editable && !mismatch && <button key={first} type="button" aria-label={`${t('swap')} · ${name} · ${roles.map(r => r.chain + 1).join(' / ')}`} onClick={() => {
            const current = flips[entry.id] ?? [];
            setFlips({ ...flips, [entry.id]: current.includes(first) ? current.filter(id => id !== first) : [...current, first] });
          }}>⇄ {t('swap')}</button>)}
        {!entry.recognitionOnly && <HintButton className="toggle" aria-pressed={state === 'partial' ? 'mixed' : state === 'all'}
        data-fc-action={name} aria-label={`${label} · ${name}`} disabled={!next || Boolean(mismatch)} hint={hint} multiline onClick={() => {
          if (!next) return;
          // A single-chain edit of a symmetric Fc design leaves the paired chain different; offer both scopes.
          const partnerIndex = selection && selectedChain !== undefined && otherChain !== undefined && !paired && selectedDomain
            ? molecule.chains[otherChain]?.domains.findIndex(domain => domain.type === selectedDomain.type && domain.split === undefined) : undefined;
          const partnerPlan = partnerIndex !== undefined && partnerIndex >= 0 && otherChain !== undefined
            ? planFcMutationAction(next, entry.id, { chain: otherChain, index: partnerIndex }, euByDomain, annotations) : undefined;
          const both = partnerPlan?.molecule && !partnerPlan.reason && partnerPlan.state === (state === 'all' ? 'all' : 'none') && otherChain !== undefined
            ? { preview: [...(partnerPlan.warnings ?? []), ...importPreview(molecule, partnerPlan.molecule, t)], message: t(state === 'all' ? 'fcRemoveScopeMessage' : 'fcScopeMessage', { name, chain: selectedChain! + 1, other: otherChain + 1 }), apply: () => onEdit(partnerPlan.molecule!) } : undefined;
          confirmMutation([...(plan?.warnings ?? []), ...(plan?.imported ? [t('importChange')] : []), ...(both || plan?.imported || plan?.overrideNote ? importPreview(molecule, next, t) : [])], () => onEdit(next), both);
        }}>{label}</HintButton>}
      </div>
    </li>;
  };
  const disclosureDefaults: Record<MutationDisclosureSection, boolean> = {
    disulfide: selectedVariable || selectedDomain?.type === 'H' || selectedCh3 || selectedFabConstant,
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
    <Panel title={t('appliedMutations')} className="applied-mutations">
      {applied.length || appliedFr.length ? <ul>{[...cards].sort(([, a], [, b]) =>
        mutationOrder.indexOf(a[0]!.mutation.entry.id) - mutationOrder.indexOf(b[0]!.mutation.entry.id)).map(([key, sites]) =>
        <AppliedMutation key={key} sites={sites} props={props} choose={choose} onSwap={previewSwap}/>)}
        {appliedFr.map(({ unit, id }) => <FrMutation key={id} {...props} unit={unit}
          appliedDomain={id} confirmMutation={confirmMutation}/>)}</ul>
        : <p className="hint">{t('noAppliedMutations')}</p>}
    </Panel>
    {hingeGuardrails.length > 0 && <Panel title="IgG4 · S228P">
      <div className="fc-guardrail">
        {!!eligible.length && <p>{t('fcHingeMissingP228', { 0: eligible.join(', ') })}</p>}
        {blocked.map((reason, i) => <p key={i}>{reason}</p>)}
        {!!eligible.length && <HintButton disabled={!canEdit} onClick={() => confirmMutation([
          eligible.join(', ') + ' · S228P', ...new Set(hingeWarnings), ...importPreview(molecule, stabilized, t)],
          () => onEdit(stabilized))}>{t('fcAddS228P')}</HintButton>}
      </div>
    </Panel>}
    {MUTATION_CATEGORIES.map(({ id }) => <div className="fc-group-slot" key={id}>
      {id === 'other' && crossMab && <details {...disclosure('crossmab')} className="panel-section fc-mutation-group"><summary>CrossMab</summary>{crossMab}</details>}
      {(id === 'disulfide' && (!!disulfide || !!visibleFv.length || !!chains.length || !!annotations?.disulfides?.length) || (id === 'other' && junctionAvailable) || !!plans.get(id)?.length) && <details {...disclosure(id)} className="panel-section fc-mutation-group" data-category={id} style={mutationColor(id)}>
        <summary>{mutationCategoryText(t, id)}</summary>
        {id === 'disulfide' && (!selection || selectedVariable) && <ul className="preset-list">
          {visibleFv.length ? visibleFv.map(unit => <FrMutation key={`${unit.vh.id}:${unit.vl.id}`} {...props} unit={unit} confirmMutation={confirmMutation}/>)
            : <li className="preset fc-catalog-preset"><div className="preset-info">
              <div className="preset-head"><b className="preset-name">{FR_PRESET_NAME}</b><PresetDetails/></div>
              <small>{unavailableFv && evidenceText(t, unavailableFv)}</small>
            </div><div className="row wrap"><HintButton className="toggle" disabled hint={canEdit && unavailableFv ? evidenceText(t, unavailableFv) : t('fixAbmlFirst')} multiline>{t('applyPair')}</HintButton></div></li>}
        </ul>}
        {id === 'effector' ? (['fcAttenuation', 'fcEnhancement'] as const).map(section => {
          const rows = plans.get(id)?.filter(({ entry }) => {
            const term = ABML_PRESETS.find(preset => preset.id === entry.presets[0])?.term;
            return (term?.startsWith('ENHANCE') === true) === (section === 'fcEnhancement');
          });
          return rows?.length ? <div key={section} className="fc-preset-section">
            <h3>{t(section)}</h3><ul className="preset-list">{rows.map(renderPreset)}</ul>
          </div> : null;
        }) : !!plans.get(id)?.length && <ul className="preset-list">{plans.get(id)?.map(renderPreset)}</ul>}
        {id === 'disulfide' && disulfide}
        {id === 'other' && junction}
      </details>}
    </div>)}
    {pending && <dialog className="sequence-dialog" ref={warningDialog} aria-labelledby={warningTitle} onCancel={event => {
      event.preventDefault();
      finish();
    }}>
      <header><h2 id={warningTitle}>{t('confirmMutationChange')}</h2></header>
      {pending.options && pending.options.length > 1 && <div className="sequence-dialog-body">
        {pending.options.map((option, i) => <div key={i}><label>
          <input type="radio" name="scope" checked={pending.apply === option.apply}
            onChange={() => setPending({ ...pending, ...option })}/> {option.label}
        </label></div>)}
      </div>}
      {pending.both && <p>{pending.both.message}</p>}
      {pending.both && <strong>{t('fcScopeThisChain')}</strong>}
      <ul>{pending.warnings.map(warning => <li key={warning}>{evidenceText(t, warning)}</li>)}</ul>
      {pending.both && <><strong>{t('fcScopeBothChains')}</strong><ul>{pending.both.preview.map(item => <li key={item}>{evidenceText(t, item)}</li>)}</ul></>}
      <footer className="row wrap end">
        <button type="button" autoFocus onClick={() => finish()}>{t('cancel')}</button>
        {pending.both ? <>
          <button type="button" onClick={() => finish(pending.apply)}>{t('fcScopeThisChain')}</button>
          <button type="button" className="primary" onClick={() => finish(pending.both!.apply)}>{t('fcScopeBothChains')}</button>
        </> : <button type="button" className="primary" onClick={() => finish(pending.apply)}>{t('continue')}</button>}
      </footer>
    </dialog>}
  </>;
}
