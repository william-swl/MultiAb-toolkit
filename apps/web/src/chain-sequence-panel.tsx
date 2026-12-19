import { reviewCategory, engineeringReviewText, evidenceText, mutationCategoryText, presetText, useWorkbenchText } from './sequence-import-language';
import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent } from 'react';
import { assembleChains, DEFAULT_LINKER_SEQUENCE, describeDomainMutations,
  describePreset, exportChainsFasta, exportUniqueChainsFasta, fabTruncationWarnings, getDomainLightType, groupChainSequences,
  haveMatchingChainDomainStructure,
  inferredDomainSubclass, MUTATION_CATEGORIES, normalizeDomainAseq, groupEngineeringReviews, reviewAntibodyEngineering } from '@multiab/core';
import type { AbmlMolecule, BackendEuNumbering, ChainSequence as Chain, ChainSequenceGroup, ChainSequenceSegment as Segment,
  DomainAddress, DomainAnnotationBinding, StructureAnnotations, VariableNumberingScheme } from '@multiab/core';
import { buildChainSequenceReport, changeSignature, hingeDifference, lightTypeWarnings,
  projectNumbering, projectResidues, sequenceWarnings } from './chain-sequence-report';
import type { Projection } from './chain-sequence-report';
import { downloadBlob, moleculeFilename } from './export';
import { domainDisplayName, HintButton, Icon, SegmentedControl } from './ui';
import type { ConfirmRequest } from './ui';
import { ambiguousResidues } from './sequence-request';
import { baselineKey, domainState, type BaselineSequences } from './editor-state';
import './chain-sequence-panel.css';

export type ChainView = 'all' | 'unique';
export interface ChainSequencePanelProps {
  dirty?: { current: boolean };
  view: ChainView;
  onViewChange: (view: ChainView) => void;
  baselineSequences?: BaselineSequences | undefined;
  molecule: AbmlMolecule;
  moleculeName?: string | undefined;
  annotations?: StructureAnnotations | undefined;
  bindings?: ReadonlyMap<number, DomainAnnotationBinding> | undefined;
  selected?: { chain: number; index: number } | undefined;
  getFormatSvg: () => string;
  onSelect: (chain: number, index: number) => void;
  disabled?: boolean;
  onEditSequence?: (targets: readonly DomainAddress[], sequence: string) => boolean | Promise<boolean>;
  onHoverChains?: (chains: readonly number[] | undefined) => void;
  /** Ask before an action with a gentle side effect; resolves true when the user continues. */
  onConfirm?: (request: ConfirmRequest) => Promise<boolean>;
}
const originKey = { aseq: 'aseqOrigin', reference: 'referenceOrigin', framework: 'frameworkOrigin', unknown: 'unknownOrigin' } as const;
const categories = new Map(MUTATION_CATEGORIES.map(category => [category.id, category]));
const ink = (p: (typeof MUTATION_CATEGORIES)[number]) => p.color;
export function SequenceColorHelp() {
  const t = useWorkbenchText();
  return <div className="cs-color-help"><strong>{t('residueColors')}</strong><ul>{MUTATION_CATEGORIES.map(category =>
    <li key={category.id}><i aria-hidden="true" style={{ backgroundColor: ink(category) }} />{mutationCategoryText(t, category.id)}</li>)}</ul>
    <p className="cs-cdr-key"><i aria-hidden="true" className="cs-cdr-swatch" />{t('cdrColor')}</p>
    <p>{t('residueChangesLegend')}</p>
  </div>;
}
const variable = (s: Segment) => ['VH', 'VL', 'VHH'].includes(s.domain.type);
const constant = (s: Segment) => ['CH1', 'H', 'CH2', 'CH3', 'CL'].includes(s.domain.type);
type Text = ReturnType<typeof useWorkbenchText>;
function localizedDomainName(t: Text, { domain }: Segment, numbered = true): string {
  return domain.type + (numbered && domain.id !== undefined ? `(${domain.id})` : '')
    + (domain.split === undefined ? '' : t('domainPart', { part: domain.split }));
}
function groupMembers(t: Text, group: ChainSequenceGroup): string {
  return t('groupMembers', { chains: group.chains.map(chain => chain.chainIndex + 1).join(', '), count: group.chains.length });
}

function domainHintDetails(t: ReturnType<typeof useWorkbenchText>, molecule: AbmlMolecule, chain: number, segment: Segment, euByDomain: ReadonlyMap<number, BackendEuNumbering> | undefined): string {
  const { domain, domainIndex, length } = segment;
  const subtype = inferredDomainSubclass(domain, euByDomain) ?? getDomainLightType(domain);
  const mutations = describeDomainMutations(molecule, chain, domainIndex, euByDomain).map(mutation => presetText(t, mutation));
  return [
    [length === null ? t('lengthUnknown') : `${length} aa`, subtype, domain.specificity].filter(Boolean).join(' · '),
    ...mutations.map(({ name, sites, summary }) => [[name, sites].filter(Boolean).join(' · '), summary].filter(Boolean).join('\n')),
  ].join('\n');
}

const schemes = ['IMGT', 'Kabat'] as const;
export const ResidueSpans = memo(function ResidueSpans({ chain, segment, projection, navigable }: { navigable?: boolean; chain: number; segment: Segment; projection: Projection }) {
  // A LENGTH-only placeholder can contain up to a million Xs and has no individual annotation.
  if (segment.origin === 'unknown') return segment.sequence;
  return (segment.sequence ?? '').split('').map((residue, index) => {
    const region = projection.regions[index];
    const change = projection.changes.get(index)?.find(change => change.to);
    const category = change && categories.get(change.category);
    return <span key={index} className={category ? 'cs-residue cs-residue-change' : 'cs-residue'}
      tabIndex={navigable ? (index ? -1 : 0) : undefined}
      data-chain={chain} data-domain={segment.domainIndex} data-residue={index} data-region={region ?? undefined}
      data-category={category?.id} data-preset={change?.presetId ?? undefined} style={category ? { color: ink(category) } : undefined}>{residue}</span>;
  });
});

type Hover = { anchor: HTMLElement; chain: number; domain: number; index: number };

function readHover(e: { target: EventTarget }): Hover | null {
  if (!(e.target instanceof HTMLElement)) return null;
  const anchor = e.target.closest<HTMLElement>('.cs-residue');
  if (!anchor) return null;
  return { anchor, chain: Number(anchor.dataset.chain), domain: Number(anchor.dataset.domain), index: Number(anchor.dataset.residue) };
}

function ResidueTooltip({ hover, segment, projection }: { hover: Hover; segment: Segment; projection: Projection }) {
  const t = useWorkbenchText();
  const { index, anchor, chain } = hover;
  const tooltip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = tooltip.current;
    if (!element) return;
    const gap = 8;
    const { clientWidth, clientHeight } = document.documentElement;
    const target = anchor.getBoundingClientRect();
    const { width, height } = element.getBoundingClientRect();
    const left = Math.max(gap, Math.min(target.left, clientWidth - width - gap));
    const below = target.bottom + gap;
    const above = target.top - height - gap;
    const top = Math.max(gap, below + height <= clientHeight - gap ? below : above);
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  }, [anchor, segment, projection]);
  const domainPosition = projection.partOffset + index + 1;
  const chainPosition = projection.chainOffset === null ? null : projection.chainOffset + index + 1;
  const region = projection.regions[index];
  const eu = segment.eu;
  const constantLabel = eu?.coordinateSystem ?? 'EU';
  const numbered = (scheme: VariableNumberingScheme) => {
    const site = projection.maps.get(scheme)?.residues.find(site => site.domainPosition === domainPosition);
    return site ? `${site.position}${site.insertion}` : '—';
  };
  const labels = variable(segment) ? [ ['Kabat', numbered('Kabat')], ['IMGT', numbered('IMGT')] ] : constant(segment) ? [
    ['IMGT', segment.constantImgt?.get(index + 1) ?? '—'],
    [constantLabel, eu?.residues.find(site => site.domainPosition === index + 1)?.position ?? '—'],
  ] : [];
  const hasNumbering = labels.some(([, label]) => label !== '—');
  const provenance = !hasNumbering ? null : segment.origin === 'aseq' ? t('numberingBackend')
    : t('numberingOrigin', { origin: t(originKey[segment.origin]).toLowerCase() });
  return <div className="cs-residue-tooltip" role="tooltip" ref={tooltip}>
    <div className="cs-tooltip-heading"><strong>{segment.sequence?.[index]}</strong> {localizedDomainName(t, segment)} · {t('domainResidue', { position: domainPosition })} · {t('chainNumber', { number: chain + 1 })}{chainPosition === null ? ' ' + t('positionUnknown') : t('chainAndResidue', { position: chainPosition })}</div>
    {(region || labels.length > 0) && <div className="cs-tooltip-labels">
      {region && <strong>{region}</strong>}{labels.map(([scheme, label]) => <span key={scheme}>{scheme} <strong>{label}</strong></span>)}
    </div>}
    {provenance && <div className="cs-tooltip-provenance">{provenance}</div>}
    {projection.changes.get(index)?.map((change, i) => {
      const category = categories.get(change.category);
      const signature = changeSignature(change, segment);
      const preset = change.presetId ? presetText(t, describePreset(change.presetId)) : undefined;
      const name = preset?.name || signature || (change.junction ? t('junctionEdit') : t('residueEdit'));
      return <div className="cs-tooltip-change" key={i}>
        {category && <span className="cs-tooltip-category"><i aria-hidden="true" style={{ backgroundColor: ink(category) }} />{mutationCategoryText(t, category.id)}</span>}
        <strong>{name}{signature && name !== signature ? ` (${signature})` : ''}</strong>
        <span>{change.from || '—'} → {change.to || '—'} · {t(change.origin === 'engineered' ? 'mutationEngineered' : 'mutationObserved')}{change.to ? '' : ' ' + t('deletionSuffix')}</span>
        {preset?.sites && <div className="cs-tooltip-preset-detail">{preset.sites}</div>}
        {preset?.summary && <div className="cs-tooltip-preset-detail">{preset.summary}</div>}
      </div>;
    })}
  </div>;
}

const linkerUnit = 'GGGGS';
const maxLinkerRepeats = 50;

function validatedSequence(t: ReturnType<typeof useWorkbenchText>, raw: string): { sequence: string; length: number; issue: string } {
  const residues = raw.replace(/\s/g, '');
  if (/X/i.test(residues)) return { sequence: '', length: residues.length, issue: t('replaceUnknownBeforeSave') };
  if (residues && !/^[ACDEFGHIKLMNPQRSTVWY]+$/i.test(residues)) {
    return { sequence: '', length: residues.length, issue: t('standardResiduesOnly') };
  }
  try { return { sequence: normalizeDomainAseq(residues), length: residues.length, issue: '' }; }
  catch (error) { return { sequence: '', length: residues.length, issue: error instanceof Error ? evidenceText(t, error.message) : t('invalidSequence') }; }
}

function editKeys(event: ReactKeyboardEvent<HTMLElement>, cancel: () => void, confirm?: () => void): void {
  if (event.key === 'Escape' || event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') cancel();
    else confirm?.();
  }
}

function SequenceEdit({ segment, label, count, onConfirm, onCancel, dirty }:
  { dirty: { current: boolean } } & {
  segment: Segment; label: string; count: number; onConfirm: (sequence: string) => void; onCancel: () => void;
}) {
  const t = useWorkbenchText();
  const initial = segment.origin === 'unknown' ? '' : segment.sequence ?? '';
  const linker = segment.domain.type === 'L';
  const repeat = /^(GGGGS)+$/.test(initial);
  const [mode, setMode] = useState<'repeat' | 'custom'>(linker && (!initial || repeat) ? 'repeat' : 'custom');
  const [copies, setCopies] = useState(String((repeat ? initial.length : DEFAULT_LINKER_SEQUENCE.length) / linkerUnit.length));
  const [custom, setCustom] = useState<string | null>(linker && (repeat || !initial) ? null : initial);
  const countInput = useRef<HTMLInputElement>(null);
  const sequenceInput = useRef<HTMLTextAreaElement>(null);
  const n = Number(copies);
  const validRepeat = /^\d+$/.test(copies) && n >= 1 && n <= maxLinkerRepeats;
  const generated = validRepeat ? linkerUnit.repeat(n) : '';
  const { sequence, length, issue } = mode === 'repeat' && !validRepeat
    ? { sequence: '', length: 0, issue: t('repeatRange', { max: maxLinkerRepeats }) }
    : validatedSequence(t, mode === 'repeat' ? generated : custom ?? generated);
  const confirm = () => { if (!issue) onConfirm(sequence); };
  useLayoutEffect(() => {
    dirty.current = (mode === 'repeat' ? generated : custom ?? generated) !== initial;
    return () => { dirty.current = false; };
  }, [dirty, mode, generated, custom, initial]);
  const cancel = () => onCancel();
  useLayoutEffect(() => {
    const field = countInput.current ?? sequenceInput.current;
    field?.closest('.cs-domain')?.scrollIntoView({ block: 'nearest' });
    field?.focus({ preventScroll: true });
  }, []);
  return <div className="cs-inline-edit" role="group" aria-label={t('editDomainSequence', { label })} onKeyDown={event => editKeys(event, cancel, confirm)}>
    {count > 1 && <p>{t('editMatchingDomains', { count })}</p>}
    {linker && <div className="segmented small" role="group" aria-label={t('linkerMode')}>
      <button type="button" aria-pressed={mode === 'repeat'} onClick={() => setMode('repeat')}>(G₄S)ₙ</button>
      <button type="button" aria-pressed={mode === 'custom'} onClick={() => setMode('custom')}>{t('custom')}</button>
    </div>}
    {mode === 'repeat' ? <>
      <div className="cs-edit-fields">
        <div className="segmented small" role="group" aria-label={t('quickRepeats')}>{[1, 2, 3, 4, 5, 6].map(value =>
          <button type="button" key={value} aria-pressed={n === value} onClick={() => setCopies(String(value))}>×{value}</button>)}</div>
        <label>{t('repeats')}{" "}<input ref={countInput} type="number" min={1} max={maxLinkerRepeats} step={1} value={copies}
          onChange={event => setCopies(event.target.value)} aria-invalid={!!issue} /></label>
      </div>
      {!!generated && <div className="cs-sequence">(G₄S) × {n} · <code>{generated}</code></div>}
    </> : <textarea ref={sequenceInput} aria-label={t('sequenceForDomain', { label })} aria-invalid={!!issue} rows={3}
      value={custom ?? generated} onChange={event => setCustom(event.target.value)} spellCheck={false} />}
    <div className="cs-edit-footer">
      <p aria-live="polite">{length} aa{issue && <> · <span className="cs-edit-error">{issue}</span></>}</p>
      <div className="cs-domain-actions"><button type="button" className="primary" disabled={!!issue} data-hint={/Mac/.test(navigator.platform) ? '⌘ + Enter' : 'Ctrl + Enter'} onClick={confirm}>{t('confirm')}</button>
        <button type="button" onClick={cancel}>{t('cancel')}</button></div>
    </div>
  </div>;
}

type PanelAction = { molecule: AbmlMolecule; view: ChainView; chain: number; index: number; targets: readonly DomainAddress[] };

export function ChainSequencePanel({ dirty, baselineSequences, molecule, moleculeName, annotations, bindings, view, onViewChange, selected, getFormatSvg, onSelect, disabled = false,
  onEditSequence, onHoverChains, onConfirm }: ChainSequencePanelProps) {
  const t = useWorkbenchText();
  const chains = useMemo(() => assembleChains(molecule, bindings), [molecule, bindings]);
  const euByDomain = useMemo(() => bindings && new Map([...bindings].flatMap(([id, { eu }]) => eu ? [[id, eu] as const] : [])), [bindings]);
  const domainDetails = useMemo(() => chains.map(chain => chain.segments.map(segment => domainHintDetails(t, molecule, chain.chainIndex,
    segment, euByDomain))), [t, chains, molecule, euByDomain]);
  const engineeringReview = useMemo(() => groupEngineeringReviews(reviewAntibodyEngineering(molecule, annotations, chains, engineeringReviewText(t))), [molecule, annotations, chains, t]);
  const warnings = engineeringReview.filter(item => item.severity === 'warning');
  const information = engineeringReview.filter(item => item.severity !== 'warning');
  function reviewList(items: typeof engineeringReview) {
    return <ul>{items.map(({ code, message, sourceUrl }, index) => <li key={code + index}>
      <strong>{reviewCategory(t, code)}</strong> · {message}{sourceUrl && <> <a href={sourceUrl} target="_blank" rel="noreferrer">{t('source')}</a></>}
    </li>)}</ul>;
  }
  const truncationWarnings = useMemo(() => chains.flatMap(chain => fabTruncationWarnings(molecule, chain.chainIndex)), [chains, molecule]);
  const lightWarnings = useMemo(() => lightTypeWarnings(chains, molecule, annotations), [chains, molecule, annotations]);
  const [scheme, setScheme] = useState<VariableNumberingScheme>('IMGT');
  const deferredScheme = useDeferredValue(scheme);
  const baseProjections = useMemo(() => chains.map(chain => projectResidues(chain)), [chains]);
  const projections = useMemo(() => baseProjections.map((segments, chain) =>
    segments.map((projection, index) => projectNumbering(chains[chain]!.segments[index]!, projection, deferredScheme))),
  [chains, baseProjections, deferredScheme]);
  const pinned = useRef(false);
  const [hover, setHover] = useState<Hover | null>(null);
  useEffect(() => { setHover(null); }, [chains, view, scheme]);
  useEffect(() => {
    if (!hover) return;
    const dismiss = () => { pinned.current = false; setHover(null); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); dismiss(); } };
    const scroll = (event: Event) => {
      if (event.target instanceof Node && event.target.contains(hover.anchor)) dismiss();
    };
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('keydown', escape, true);
    };
  }, [hover?.anchor]);
  const hoveredSegment = hover ? chains[hover.chain]?.segments[hover.domain] : undefined;
  const hoveredProjection = hover ? projections[hover.chain]?.[hover.domain] : undefined;
  function onMouseOver(event: MouseEvent<HTMLElement>): void {
    if (pinned.current) return;
    const target = readHover(event);
    setHover(current => current?.anchor === target?.anchor ? current : target);
  }
  const unique = view === 'unique';
  const groups = useMemo(() => groupChainSequences(chains).map(group => ({ ...group,
    chainIndices: group.chains.map(chain => chain.chainIndex),
    aligned: haveMatchingChainDomainStructure(group.chains),
  })), [chains]);
  const [hoveredGroup, setHoveredGroup] = useState<number>();
  const hoverCallback = useRef(onHoverChains);
  useLayoutEffect(() => { hoverCallback.current = onHoverChains; }, [onHoverChains]);
  const highlighted = unique ? groups.find(group => group.representative.chainIndex === hoveredGroup)?.chainIndices : undefined;
  useEffect(() => { hoverCallback.current?.(highlighted); }, [highlighted]);
  useEffect(() => () => hoverCallback.current?.(undefined), []);
  useEffect(() => { if (!unique) setHoveredGroup(undefined); }, [unique]);
  const localDirty = useRef(false);
  const draftDirty = dirty ?? localDirty;
  async function mayDiscard() {
    return !draftDirty.current || !onConfirm || await onConfirm({
      title: t('discardEdit'), body: t('discardBody'), danger: true, confirmLabel: t('confirm'),
    });
  }
  const [action, setAction] = useState<PanelAction>();
  const restoreFocus = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (action && (disabled || action.view !== view || action.molecule !== molecule)) setAction(undefined);
  }, [action, disabled, molecule, view]);
  const currentAction = !disabled && action?.molecule === molecule && action.view === view ? action : undefined;
  function closeAction(): void {
    setAction(undefined);
    restoreFocus.current?.focus({ preventScroll: true });
    restoreFocus.current = null;
  }
  const [copied, setCopied] = useState('');
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(''), 3000);
    return () => clearTimeout(timer);
  }, [copied]);
  useEffect(() => { setCopied(''); }, [molecule, view]);
  const selectedRow = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'pdf' | 'fasta'>();
  useEffect(() => { selectedRow.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [selected?.chain, selected?.index, view]);
  const unresolved = chains.flatMap(c => c.segments.filter(s => s.sequence === null).map(s => `${t('chainNumber', { number: c.chainIndex + 1 }).toLowerCase()}, ${localizedDomainName(t, s)}`));
  const structureWarning = t('chainBoundariesDiffer');
  const blocked = disabled || !chains.length || unresolved.length > 0 || chains.some(c => c.sequence === null);
  async function copySequence(sequence: string, index: number, template: boolean, label: string): Promise<void> {
    setError('');
    setCopied('');
    const residues = ambiguousResidues(sequence);
    if (template && onConfirm && !await onConfirm({ title: t('copyTemplate'), body: t('fastaCautionTemplate', { label }), confirmLabel: t('copyAnyway') })) return;
    if (!template && residues && onConfirm && !await onConfirm({ title: t('copyAmbiguousTitle'), confirmLabel: t('copyAnyway'),
      body: <p>{t('copyAmbiguousBody', { residues })}</p> })) return;
    try {
      await navigator.clipboard.writeText(sequence);
      setCopied(String(index));
    } catch (error) {
      setError(error instanceof Error ? t('clipboardError', { detail: error.message }) : t('clipboardUnavailable'));
    }
  }
  async function download(format: 'pdf' | 'fasta'): Promise<void> {
    if (blocked || busy) return;
    setError('');
    if (onConfirm) {
      const cautions = (unique ? groups.map((group, index) => ({ label: t('uniqueNumber', { number: index + 1 }), chain: group.representative, isTemplate: group.isTemplate }))
        : chains.map(chain => ({ label: t('chainNumber', { number: chain.chainIndex + 1 }), chain, isTemplate: chain.isTemplate })))
        .flatMap(({ label, chain, isTemplate }) => [
          ...isTemplate ? [t('fastaCautionTemplate', { label })] : [],
          ...ambiguousResidues(chain.sequence) ? [t('fastaCautionAmbiguous', { label, residues: ambiguousResidues(chain.sequence) })] : [],
        ]);
      if (cautions.length && !await onConfirm({ title: t(format === 'pdf' ? 'pdfCautionTitle' : 'fastaCautionTitle'), confirmLabel: t('downloadAnyway'),
        body: <><p>{t('fastaCautionIntro')}</p><ul>{cautions.map(line => <li key={line}>{line}</li>)}</ul></> })) return;
    }
    setBusy(format);
    try {
      const filename = moleculeFilename(moleculeName, 'multiab', `-chains.${format}`);
      if (format === 'fasta') {
        const fasta = unique ? exportUniqueChainsFasta(groups, moleculeName) : exportChainsFasta(chains, moleculeName);
        downloadBlob(new Blob([fasta], { type: 'text/plain;charset=utf-8' }), filename);
      } else {
        const { chainSequencePdf } = await import('./chain-sequence-pdf');
        const pdf = await chainSequencePdf(buildChainSequenceReport({
          molecule, annotations, bindings, moleculeName, formatSvg: getFormatSvg(), unique, scheme,
        }));
        downloadBlob(pdf, filename);
      }
    } catch (e) { setError(e instanceof Error ? e.message : t('sequenceExportFailed')); }
    finally { setBusy(undefined); }
  }
  function renderChain(chain: Chain, members: readonly Chain[], aligned: boolean, group?: ChainSequenceGroup, groupIndex = 0) {
    const { sequence, length, chainIndex } = chain;
    const isTemplate = group?.isTemplate ?? chain.isTemplate;
    const title = group ? (sequence ? t('uniqueNumber', { number: groupIndex + 1 }) : t('unresolved')) : t('chainNumber', { number: chainIndex + 1 });
    const copyable = sequence && /^[ACDEFGHIKLMNPQRSTVWYBXZJUO]+$/i.test(sequence);
    const draft = currentAction?.chain === chainIndex ? currentAction : undefined;
    const start = async (event: MouseEvent<HTMLButtonElement>, next: PanelAction) => {
      const button = event.currentTarget;
      if (!await mayDiscard()) return;
      restoreFocus.current = button;
      setHover(null);
      setAction(next);
    };
    const base = { molecule, view, chain: chainIndex };
    const draftReason = disabled ? t('fixAbmlFirst') : undefined;
    const subtitle = [length === null ? t('lengthUnknown') : `${length} aa`, group && groupMembers(t, group)].filter(Boolean).join(' / ');
    const representedChains = aligned ? members : [chain];
    return <section className={group ? 'cs-chain cs-unique-chain' : 'cs-chain'} key={chainIndex} aria-label={group ? [title, subtitle, isTemplate && t('sequenceTemplate')].filter(Boolean).join(' / ') : title}
      onMouseEnter={group ? () => setHoveredGroup(chainIndex) : undefined} onMouseLeave={group ? () => setHoveredGroup(undefined) : undefined}>
      <header><div><h3>{isTemplate && <span className="cs-template-warning" role="img" aria-label={t('templateAssemblyWarning')}
        tabIndex={0} data-hint={t('templateAssemblyWarning')} data-hint-multiline=""><Icon name="warning" size={14}/></span>}{title}</h3>
        <span>{subtitle}</span>
        {isTemplate && <> / <span className="cs-template-label">{t('sequenceTemplate')}</span></>}</div>
        <div className="cs-domain-actions">
          {copyable && <button type="button" className="cs-copy-sequence" disabled={disabled} aria-label={group ? t('copyUniqueSequence', { number: groupIndex + 1 }) : t('copySequence') + ' · ' + title}
            onClick={() => void copySequence(sequence, chainIndex, !!isTemplate, title)}>{t(copied === String(chainIndex) ? 'copyDone' : 'copySequence')}</button>}
        </div>
      </header>
      {!aligned && <p className="cs-warning">{structureWarning}</p>}
      {group && !sequence && <p className="cs-missing">{t('unresolvedChain')}</p>}
      {chain.segments.map(segment => {
        const index = segment.domainIndex;
        const active = selected?.index === index && (selected.chain === chainIndex || aligned && members.some(member => member.chainIndex === selected.chain));
        const name = localizedDomainName(t, segment);
        const label = members.length > 1 ? localizedDomainName(t, segment, false) : name;
        const mappedDomains = new Map<string, string[]>();
        for (const member of representedChains) {
          const details = domainDetails[member.chainIndex]![index]!;
          const locations = mappedDomains.get(details) ?? [];
          locations.push(`${t('chainNumber', { number: member.chainIndex + 1 })} · ${localizedDomainName(t, member.segments[index]!)}`);
          mappedDomains.set(details, locations);
        }
        const modified = representedChains.some(member => {
          const part = member.segments[index]!;
          const initial = baselineSequences?.[baselineKey(part, member.chainIndex)];
          return initial !== undefined && initial !== domainState(part);
        });
        const suffix = modified ? ' · ' + t('domainModified') : '';
        const domainHint = [domainDisplayName(t, segment.domain.type) + suffix, ...Array.from(mappedDomains, ([details, locations]) =>
          `${locations.join('\n')}\n${details}`)].join('\n\n');
        const reason = draftReason ?? (!aligned ? structureWarning : segment.domain.split !== undefined ? t('splitSequenceEditBlocked') : undefined);
        const blocked = !!reason;
        const targets = members.map(member => ({ chain: member.chainIndex, index }));
        const rowAction = draft?.index === index ? draft : undefined;
        const notes = (aligned ? members : [chain]).flatMap(member => sequenceWarnings(lightWarnings, member, member.segments[index]!));
        return <div key={index} className="cs-domain" data-selected={active} ref={active ? selectedRow : undefined}>
          <button type="button" className="cs-domain-select" data-modified={modified || undefined} aria-pressed={active} aria-label={t('selectDomainInChain', { name, number: chainIndex + 1 }) + suffix}
            data-hint={domainHint} data-hint-multiline onClick={() => onSelect(chainIndex, index)}>{label}</button>
          <div className="cs-detail">
            {segment.sequence !== null ? <div className="cs-sequence"><code><ResidueSpans navigable chain={chainIndex} segment={segment}
              projection={projections[chainIndex]![index]!} /></code></div>
              : <p className="cs-missing">{t('sequenceUnavailable')}{" "}{evidenceText(t, segment.source)}.</p>}
            {(aligned ? members : [chain]).map(member => {
              const diff = hingeDifference(molecule, member.segments[index]!, annotations);
              return diff && <div key={member.chainIndex} className="hint">
                {diff.transfer && <p>{t('upperTransferNote')} · {diff.transfer}</p>}
                {diff.local && <p>{t('localGapNote')} · {diff.local}</p>}
              </div>;
            })}
            {notes.map((warning, i) => <p key={i} className={warning.startsWith('Light chain design note:') ? 'hint' : 'cs-warning'}>{evidenceText(t, warning)}</p>)}
          </div>
          {onEditSequence && <div className="cs-domain-actions cs-row-actions">
            <HintButton disabled={blocked} hint={reason ?? t('editSequenceHint')} multiline={blocked}
              aria-expanded={!!rowAction} onClick={event => start(event, { ...base, index, targets })}>{t('edit')}</HintButton>
          </div>}
          {!blocked && rowAction && onEditSequence && <SequenceEdit dirty={draftDirty} segment={segment} label={label} count={rowAction.targets.length}
            onCancel={async () => { if (await mayDiscard()) closeAction(); }} onConfirm={async seq => { if (await onEditSequence(rowAction.targets, seq)) closeAction(); }} />}
        </div>;
      })}
      {!aligned && members.filter(member => member !== chain).flatMap(member => member.segments.flatMap(segment =>
        sequenceWarnings(lightWarnings, member, segment).map((note, i) => <p className={note.startsWith('Light chain design note:') ? 'hint' : 'cs-warning'}
          key={`${member.chainIndex}:${segment.domainIndex}:${i}`}>{evidenceText(t, note)}</p>)))}
    </section>;
  }
  return <section className="chain-sequence-panel" aria-label={t('chainSequences')} onMouseOver={onMouseOver} onMouseLeave={() => { if (!pinned.current) setHover(null); }}
    onFocus={event => { const item = readHover(event); if (item) { pinned.current = true; setHover(item); } }}
    onClick={event => {
      if ((event.target as Element).closest('.cs-residue-tooltip')) return;
      const item = readHover(event);
      pinned.current = !!item;
      setHover(item);
    }}
    onKeyDown={event => {
      if (event.key === 'Delete' || event.key === 'Backspace') event.stopPropagation();
      const item = readHover(event);
      if (!item || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'ArrowRight' ? item.anchor.nextElementSibling : item.anchor.previousElementSibling;
      if (next instanceof HTMLElement) {
        item.anchor.tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
      }
    }}>
    <div className="cs-toolbar"><div>
      <SegmentedControl label={t('chainSequenceView')} value={view} onChange={async next => { if (next !== view && await mayDiscard()) onViewChange(next); }} compact
        options={[{ value: 'all', label: t('allChains'), hint: t('allChainsHint') },
          { value: 'unique', label: t('unique'), hint: t('uniqueChainsHint') }]}/>
      <SegmentedControl label={t('variableNumbering')} value={scheme} onChange={setScheme} compact
        options={schemes.map(value => ({ value, label: value, hint: t('numberingSchemeHint', { scheme: value }) }))}/>
    </div><div><HintButton hint={disabled ? t('fixAbmlFirst') : blocked ? t('unresolvedChain') : t('downloadFasta')} disabled={blocked || !!busy} aria-busy={busy === 'fasta'} onClick={() => void download('fasta')}>{t(busy === 'fasta' ? 'exportBusy' : 'downloadFasta')}</HintButton>
      <HintButton hint={disabled ? t('fixAbmlFirst') : blocked ? t('unresolvedChain') : t('downloadPdf')} disabled={blocked || !!busy} aria-busy={busy === 'pdf'} onClick={() => void download('pdf')}>{t(busy === 'pdf' ? 'exportBusy' : 'downloadPdf')}</HintButton></div></div>
    {!chains.length && <p>{t('addChainSequence')}</p>}
    {disabled && <p className="cs-warning">{t('fixSequenceExport')}</p>}
    {!!unresolved.length && <p className="cs-warning">{t('exportUnresolved', { domains: unresolved.join('; ') })}</p>}
    {unique && groups.some(group => !group.aligned) && <p className="cs-warning">{t('uniqueBoundariesDiffer')}</p>}
    {truncationWarnings.map(message => <p className="cs-warning" key={message}>{evidenceText(t, message)}</p>)}
    {!!engineeringReview.length && <details className="cs-legend" open={warnings.length > 0}>
      <summary>{t('engineeringReview', { count: engineeringReview.length })}</summary>
      {!!warnings.length && <div className="cs-warning">{!!information.length && <b>{t('reviewWarnings')} ({warnings.length})</b>}{reviewList(warnings)}</div>}
      {!!information.length && <div>{!!warnings.length && <b>{t('reviewInfo')} ({information.length})</b>}{reviewList(information)}</div>}
    </details>}
    {error && <p className="cs-warning" role="alert">{error}</p>}
    {unique ? groups.map((group, index) => renderChain(group.representative, group.chains, group.aligned, group, index))
      : chains.map(chain => renderChain(chain, [chain], true))}
    {hover && hoveredSegment && hoveredProjection && <ResidueTooltip hover={hover} segment={hoveredSegment} projection={hoveredProjection} />}
    <details className="cs-legend cs-sequence-legend">
      <summary>{t('sequenceEvidenceLegend')}</summary>
      <p>{t('templateEvidence')}</p><p>{t('unknownResidue')}</p>
    </details>
  </section>;
}
