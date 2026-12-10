import { mutationCategoryText, useWorkbenchText } from './sequence-import-language';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent } from 'react';
import { ABML_DOMAIN_TYPES, assembleChains, DEFAULT_LINKER_SEQUENCE, describeDomainMutations,
  describePreset, exportChainsFasta, exportUniqueChainsFasta, fabTruncationWarnings, getDomainLightType, groupChainSequences,
  haveMatchingChainDomainStructure,
  inferredDomainSubclass, MUTATION_CATEGORIES, normalizeDomainAseq, reviewAntibodyEngineering } from '@multiab/core';
import type { AbmlDomainType, AbmlMolecule, BackendEuNumbering, ChainSequence as Chain, ChainSequenceGroup, ChainSequenceSegment as Segment,
  DomainAddress, DomainAnnotationBinding, StructureAnnotations, VariableNumberingScheme } from '@multiab/core';
import { buildChainSequenceReport, changeSignature, domainName, lightTypeWarnings,
  projectResidues, sequenceWarnings } from './chain-sequence-report';
import type { Projection } from './chain-sequence-report';
import { downloadBlob, moleculeFilename } from './export';
import { domainDisplayName, HintButton } from './ui';
import './chain-sequence-panel.css';

export type ChainView = 'all' | 'unique';
export interface ChainSequencePanelProps {
  view: ChainView;
  onViewChange: (view: ChainView) => void;
  molecule: AbmlMolecule;
  moleculeName?: string | undefined;
  annotations?: StructureAnnotations | undefined;
  bindings?: ReadonlyMap<number, DomainAnnotationBinding> | undefined;
  selected?: { chain: number; index: number } | undefined;
  getFormatSvg: () => string;
  onSelect: (chain: number, index: number) => void;
  disabled?: boolean;
  onEditSequence?: (targets: readonly DomainAddress[], sequence: string) => boolean | Promise<boolean>;
  onAddDomain?: (targets: readonly DomainAddress[], mode: 'before' | 'after', type: AbmlDomainType) => readonly DomainAddress[] | undefined;
  onDeleteDomains?: (targets: readonly DomainAddress[]) => boolean;
  onHoverChains?: (chains: readonly number[] | undefined) => void;
}
const originKey = { aseq: 'aseqOrigin', reference: 'referenceOrigin', framework: 'frameworkOrigin', unknown: 'unknownOrigin' } as const;
const categories = new Map(MUTATION_CATEGORIES.map(category => [category.id, category]));
const ink = (p: (typeof MUTATION_CATEGORIES)[number]) => `light-dark(${p.light}, ${p.dark})`;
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
function chainSource(t: Text, isTemplate: boolean): string {
  return t(isTemplate ? 'sequenceTemplate' : 'sequenceSupplied');
}

function groupMembers(t: Text, group: ChainSequenceGroup): string {
  return t('groupMembers', { chains: group.chains.map(chain => chain.chainIndex + 1).join(', '), count: group.chains.length });
}

function domainHintDetails(t: ReturnType<typeof useWorkbenchText>, molecule: AbmlMolecule, chain: number, segment: Segment, euByDomain: ReadonlyMap<number, BackendEuNumbering> | undefined): string {
  const { domain, domainIndex, length } = segment;
  const subtype = inferredDomainSubclass(domain, euByDomain) ?? getDomainLightType(domain);
  const mutations = describeDomainMutations(molecule, chain, domainIndex, euByDomain);
  return [
    [length === null ? t('lengthUnknown') : `${length} aa`, subtype, domain.specificity].filter(Boolean).join(' · '),
    ...mutations.map(({ name, sites, summary }) => [[name, sites].filter(Boolean).join(' · '), summary].filter(Boolean).join('\n')),
  ].join('\n');
}

function groupHeading(t: ReturnType<typeof useWorkbenchText>, group: ChainSequenceGroup, index: number): string {
  const { length, sequence } = group.representative;
  return `${sequence ? t('uniqueNumber', { number: index + 1 }) : t('unresolved')} / ${groupMembers(t, group)} / ${length === null ? t('lengthUnknown') : `${length} aa`} / ${chainSource(t, group.isTemplate)}`;
}
const schemes = ['IMGT', 'Kabat'] as const;
const ResidueSpans = memo(function ResidueSpans({ chain, segment, projection }: { chain: number; segment: Segment; projection: Projection }) {
  // A LENGTH-only placeholder can contain up to a million Xs and has no individual annotation.
  if (segment.origin === 'unknown') return segment.sequence;
  return (segment.sequence ?? '').split('').map((residue, index) => {
    const region = projection.regions[index];
    const change = projection.changes.get(index)?.find(change => change.to);
    const category = change && categories.get(change.category);
    return <span key={index} className={category ? 'cs-residue cs-residue-change' : 'cs-residue'}
      data-chain={chain} data-domain={segment.domainIndex} data-residue={index} data-region={region ?? undefined}
      data-category={category?.id} data-preset={change?.presetId ?? undefined} style={category ? { color: ink(category) } : undefined}>{residue}</span>;
  });
});

type Hover = { anchor: HTMLElement; chain: number; domain: number; index: number };

function readHover(e: MouseEvent<HTMLElement>): Hover | null {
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
    <div className="cs-tooltip-heading"><strong>{segment.sequence?.[index]}</strong> {domainName(segment)} · {t('domainResidue', { position: domainPosition })} · {t('chainNumber', { number: chain + 1 })}{chainPosition === null ? ' ' + t('positionUnknown') : t('chainAndResidue', { position: chainPosition })}</div>
    {(region || labels.length > 0) && <div className="cs-tooltip-labels">
      {region && <strong>{region}</strong>}{labels.map(([scheme, label]) => <span key={scheme}>{scheme} <strong>{label}</strong></span>)}
    </div>}
    {provenance && <div className="cs-tooltip-provenance">{provenance}</div>}
    {projection.changes.get(index)?.map((change, i) => {
      const category = categories.get(change.category);
      const signature = changeSignature(change, segment);
      const preset = change.presetId ? describePreset(change.presetId) : undefined;
      const name = preset?.name || signature || (change.junction ? t('junctionEdit') : t('residueEdit'));
      return <div className="cs-tooltip-change" key={i}>
        {category && <span className="cs-tooltip-category"><i aria-hidden="true" style={{ backgroundColor: ink(category) }} />{mutationCategoryText(t, category.id)}</span>}
        <strong>{name}{signature && name !== signature ? ` (${signature})` : ''}</strong>
        <span>{change.from || '—'} → {change.to || '—'} · {change.origin}{change.to ? '' : ' ' + t('deletionSuffix')}</span>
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
  catch (error) { return { sequence: '', length: residues.length, issue: error instanceof Error ? error.message : t('invalidSequence') }; }
}

function editKeys(event: ReactKeyboardEvent<HTMLElement>, cancel: () => void, confirm?: () => void): void {
  if (event.key === 'Escape' || event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') cancel();
    else confirm?.();
  }
}

function SequenceEdit({ segment, label, count, onConfirm, onCancel }: {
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
    const field = countInput.current ?? sequenceInput.current;
    field?.closest('.cs-domain')?.scrollIntoView({ block: 'nearest' });
    field?.focus({ preventScroll: true });
  }, []);
  return <div className="cs-inline-edit" role="group" aria-label={t('editDomainSequence', { label })} onKeyDown={event => editKeys(event, onCancel, confirm)}>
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
      <div className="cs-domain-actions"><button type="button" disabled={!!issue} onClick={confirm}>{t('confirm')}</button>
        <button type="button" onClick={onCancel}>{t('cancel')}</button></div>
    </div>
  </div>;
}

function DomainInsert({ chain, members, onConfirm, onCancel }: {
  chain: Chain; members: readonly Chain[];
  onConfirm: (targets: readonly DomainAddress[], mode: 'before' | 'after', type: AbmlDomainType) => void; onCancel: () => void;
}) {
  const t = useWorkbenchText();
  const [index, setIndex] = useState(chain.segments.at(-1)?.domainIndex ?? 0);
  const [mode, setMode] = useState<'before' | 'after'>('after');
  const [type, setType] = useState<AbmlDomainType>('L');
  const typeSelect = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => { typeSelect.current?.focus(); }, []);
  const confirm = () => onConfirm(members.map(member => ({ chain: member.chainIndex, index })), mode, type);
  return <div className="cs-inline-edit cs-inline-insert" role="group" aria-label={t('addDomain')} onKeyDown={event => editKeys(event, onCancel, confirm)}>
    {members.length > 1 && <p>{t('insertMatchingDomains', { count: members.length })}</p>}
    <div className="cs-edit-fields">
      <label>{t('domainType')}{" "}<select ref={typeSelect} value={type} onChange={event => setType(event.target.value as AbmlDomainType)}>
        {ABML_DOMAIN_TYPES.map(value => <option value={value} key={value}>{value} — {domainDisplayName(t, value)}</option>)}
      </select></label>
      <label>{t('position')}{" "}<select value={mode} onChange={event => setMode(event.target.value === 'before' ? 'before' : 'after')}>
        <option value="before">{t('before')}</option><option value="after">{t('after')}</option>
      </select></label>
      <label>{t('relativeTo')}{" "}<select value={index} onChange={event => setIndex(Number(event.target.value))}>
        {chain.segments.map(segment => <option key={segment.domainIndex} value={segment.domainIndex}>
          {segment.domainIndex + 1}. {domainName(segment)}
        </option>)}
      </select></label>
      <div className="cs-domain-actions"><button type="button" onClick={confirm}>{t('confirmAdd')}</button>
        <button type="button" onClick={onCancel}>{t('cancel')}</button></div>
    </div>
  </div>;
}

function DomainDelete({ label, count, onConfirm, onCancel }: {
  label: string; count: number; onConfirm: () => void; onCancel: () => void;
}) {
  const t = useWorkbenchText();
  const cancelButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { cancelButton.current?.focus(); }, []);
  return <div className="cs-inline-edit" role="group" aria-label={t('deleteDomainLabel', { label })} onKeyDown={event => editKeys(event, onCancel)}>
    <p>{count > 1 ? t('deleteGroupDomain', { label, count }) : t('deleteChainDomain', { label })}</p>
    <div className="cs-domain-actions"><button type="button" className="danger" onClick={onConfirm}>{t('confirmDelete')}</button>
      <button type="button" ref={cancelButton} onClick={onCancel}>{t('cancel')}</button></div>
  </div>;
}

type PanelAction = { molecule: AbmlMolecule; view: ChainView; chain: number } & (
  { kind: 'add' } | { kind: 'edit' | 'delete'; index: number; targets: readonly DomainAddress[] }
);

export function ChainSequencePanel({ molecule, moleculeName, annotations, bindings, view, onViewChange, selected, getFormatSvg, onSelect, disabled = false,
  onEditSequence, onAddDomain, onDeleteDomains, onHoverChains }: ChainSequencePanelProps) {
  const t = useWorkbenchText();
  const chains = useMemo(() => assembleChains(molecule, bindings), [molecule, bindings]);
  const euByDomain = useMemo(() => bindings && new Map([...bindings].flatMap(([id, { eu }]) => eu ? [[id, eu] as const] : [])), [bindings]);
  const domainDetails = useMemo(() => chains.map(chain => chain.segments.map(segment => domainHintDetails(t, molecule, chain.chainIndex,
    segment, euByDomain))), [t, chains, molecule, euByDomain]);
  const engineeringReview = useMemo(() => reviewAntibodyEngineering(molecule, annotations, chains), [molecule, annotations, chains]);
  const truncationWarnings = useMemo(() => chains.flatMap(chain => fabTruncationWarnings(molecule, chain.chainIndex)), [chains, molecule]);
  const lightWarnings = useMemo(() => lightTypeWarnings(chains, molecule, annotations), [chains, molecule, annotations]);
  const [scheme, setScheme] = useState<VariableNumberingScheme>('IMGT');
  const projections = useMemo(() => chains.map(chain => projectResidues(chain, scheme)), [chains, scheme]);
  const [hover, setHover] = useState<Hover | null>(null);
  useEffect(() => { setHover(null); }, [chains, view, scheme]);
  useEffect(() => {
    if (!hover) return;
    const dismiss = () => setHover(null);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('keydown', escape);
    };
  }, [hover !== null]);
  const hoveredSegment = hover ? chains[hover.chain]?.segments[hover.domain] : undefined;
  const hoveredProjection = hover ? projections[hover.chain]?.[hover.domain] : undefined;
  function onMouseOver(event: MouseEvent<HTMLElement>): void {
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
  const [action, setAction] = useState<PanelAction>();
  const restoreFocus = useRef<HTMLButtonElement | null>(null);
  const inserted = useRef<{ molecule: AbmlMolecule; view: ChainView; targets: readonly DomainAddress[] } | null>(null);
  useLayoutEffect(() => {
    if (disabled || action?.view !== view || action.molecule !== molecule) setAction(undefined);
    const pending = inserted.current;
    if (!pending) return;
    if (disabled || pending.view !== view) { inserted.current = null; return; }
    if (pending.molecule === molecule) return;
    inserted.current = null;
    const first = pending.targets[0];
    if (!first || !onEditSequence || !pending.targets.every(({ chain, index }) => {
      const domain = molecule.chains[chain]?.domains[index];
      return !!domain && domain.split === undefined;
    })) return;
    const group = unique ? groups.find(group => group.chainIndices.includes(first.chain)) : undefined;
    const chain = group?.representative.chainIndex ?? first.chain;
    if (group && (!group.aligned || group.chainIndices.some(index => !pending.targets.some(target => target.chain === index)))) return;
    // Adding an unresolved domain can split a Unique group. Keep the exact inserted addresses for its first edit.
    setAction({ kind: 'edit', molecule, view, chain, index: first.index, targets: pending.targets });
  }, [action, disabled, groups, molecule, onEditSequence, unique, view]);
  const currentAction = !disabled && action?.molecule === molecule && action.view === view ? action : undefined;
  function closeAction(): void {
    setAction(undefined);
    restoreFocus.current?.focus({ preventScroll: true });
    restoreFocus.current = null;
  }
  const [copied, setCopied] = useState('');
  useEffect(() => { setCopied(''); }, [molecule, view]);
  const selectedRow = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { selectedRow.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [selected?.chain, selected?.index, view]);
  const unresolved = chains.flatMap(c => c.segments.filter(s => s.sequence === null).map(s => `chain ${c.chainIndex + 1}, ${domainName(s)}`));
  const structureWarning = t('chainBoundariesDiffer');
  const blocked = disabled || !chains.length || unresolved.length > 0 || chains.some(c => c.sequence === null);
  async function copySequence(sequence: string, index: number): Promise<void> {
    setError('');
    setCopied('');
    try {
      await navigator.clipboard.writeText(sequence);
      setCopied(t('copiedUniqueSequence', { number: index + 1 }));
    } catch (error) {
      setError(error instanceof Error ? t('clipboardError', { detail: error.message }) : t('clipboardUnavailable'));
    }
  }
  async function download(format: 'pdf' | 'fasta'): Promise<void> {
    if (blocked || busy) return;
    setError(''); setBusy(true);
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
    finally { setBusy(false); }
  }
  function renderChain(chain: Chain, members: readonly Chain[], aligned: boolean, group?: ChainSequenceGroup, groupIndex = 0) {
    const { sequence, length, chainIndex } = chain;
    const title = group ? (sequence ? t('uniqueNumber', { number: groupIndex + 1 }) : t('unresolved')) : t('chainNumber', { number: chainIndex + 1 });
    const copyable = group && sequence && !group.isTemplate && /^[ACDEFGHIKLMNPQRSTVWY]+$/.test(sequence);
    const draft = currentAction?.chain === chainIndex ? currentAction : undefined;
    const start = (event: MouseEvent<HTMLButtonElement>, next: PanelAction) => {
      restoreFocus.current = event.currentTarget;
      setHover(null);
      setAction(next);
    };
    const base = { molecule, view, chain: chainIndex };
    const draftReason = disabled ? t('fixAbmlFirst') : undefined;
    const addReason = draftReason ?? (!aligned ? structureWarning : !chain.segments.length ? t('addChainBeforeDomain') : undefined);
    const representedChains = aligned ? members : [chain];
    return <section className={group ? 'cs-chain cs-unique-chain' : 'cs-chain'} key={chainIndex} aria-label={group ? groupHeading(t, group, groupIndex) : title}
      onMouseEnter={group ? () => setHoveredGroup(chainIndex) : undefined} onMouseLeave={group ? () => setHoveredGroup(undefined) : undefined}>
      <header><div><h3>{title}</h3><span>{group && <>{groupMembers(t, group)} · </>}{length === null ? t('lengthUnknown') : `${length} aa`} · {chainSource(t, group?.isTemplate ?? chain.isTemplate)}</span></div>
        <div className="cs-domain-actions">
          {onAddDomain && <HintButton disabled={!!addReason} hint={addReason ?? t('insertRelative')}
            multiline={!!addReason} aria-expanded={draft?.kind === 'add'}
            onClick={event => start(event, { ...base, kind: 'add' })}>{t('plusAddDomain')}</HintButton>}
          {copyable && <button type="button" disabled={disabled} aria-label={t('copyUniqueSequence', { number: groupIndex + 1 })}
            onClick={() => void copySequence(sequence, groupIndex)}>{t('copySequence')}</button>}
        </div>
      </header>
      {draft?.kind === 'add' && onAddDomain && aligned && <DomainInsert chain={chain} members={members} onCancel={closeAction}
        onConfirm={(targets, mode, type) => {
          const addresses = onAddDomain(targets, mode, type);
          if (!addresses?.length) return;
          inserted.current = { molecule, view, targets: addresses };
          setAction(undefined);
        }} />}
      {!aligned && <p className="cs-warning">{structureWarning}</p>}
      {group && !sequence && <p className="cs-missing">{t('unresolvedChain')}</p>}
      {chain.segments.map(segment => {
        const index = segment.domainIndex;
        const active = selected?.index === index && (selected.chain === chainIndex || aligned && members.some(member => member.chainIndex === selected.chain));
        const name = domainName(segment);
        const label = members.length > 1 ? `${segment.domain.type}${segment.domain.split === undefined ? '' : ` part ${segment.domain.split}`}` : name;
        const mappedDomains = new Map<string, string[]>();
        for (const member of representedChains) {
          const details = domainDetails[member.chainIndex]![index]!;
          const locations = mappedDomains.get(details) ?? [];
          locations.push(`${t('chainNumber', { number: member.chainIndex + 1 })} · ${domainName(member.segments[index]!)}`);
          mappedDomains.set(details, locations);
        }
        const domainHint = [domainDisplayName(t, segment.domain.type), ...Array.from(mappedDomains, ([details, locations]) =>
          `${locations.join('\n')}\n${details}`)].join('\n\n');
        const reason = draftReason ?? (!aligned ? structureWarning : segment.domain.split !== undefined ? t('splitSequenceEditBlocked') : undefined);
        const blocked = !!reason;
        const targets = members.map(member => ({ chain: member.chainIndex, index }));
        const rowAction = draft?.kind !== 'add' && draft?.index === index ? draft : undefined;
        const notes = (aligned ? members : [chain]).flatMap(member => sequenceWarnings(lightWarnings, member, member.segments[index]!));
        return <div key={index} className="cs-domain" data-selected={active} ref={active ? selectedRow : undefined}>
          <button type="button" className="cs-domain-select" aria-pressed={active} aria-label={t('selectDomainInChain', { name, number: chainIndex + 1 })}
            data-hint={domainHint} data-hint-multiline onClick={() => onSelect(chainIndex, index)}>{label}</button>
          <div className="cs-detail">
            {segment.sequence !== null ? <div className="cs-sequence"><code><ResidueSpans chain={chainIndex} segment={segment}
              projection={projections[chainIndex]![index]!} /></code></div>
              : <p className="cs-missing">{t('sequenceUnavailable')}{" "}{segment.source}.</p>}
            {notes.map((warning, i) => <p key={i} className={warning.startsWith('Light chain design note:') ? 'hint' : 'cs-warning'}>{warning}</p>)}
          </div>
          {(onEditSequence || onDeleteDomains) && <div className="cs-domain-actions cs-row-actions">
            {onEditSequence && <HintButton disabled={blocked} hint={reason ?? t('editSequenceHint')}
              multiline={blocked} aria-expanded={rowAction?.kind === 'edit'}
              onClick={event => start(event, { ...base, kind: 'edit', index, targets })}>{t('edit')}</HintButton>}
            {onDeleteDomains && <HintButton disabled={blocked} hint={reason ?? t('deleteSequenceDomainHint')}
              multiline={blocked} aria-expanded={rowAction?.kind === 'delete'}
              onClick={event => start(event, { ...base, kind: 'delete', index, targets })}>{t('delete')}</HintButton>}
          </div>}
          {!blocked && rowAction?.kind === 'edit' && onEditSequence && <SequenceEdit segment={segment} label={label} count={rowAction.targets.length}
            onCancel={closeAction} onConfirm={async seq => { if (await onEditSequence(rowAction.targets, seq)) closeAction(); }} />}
          {!blocked && rowAction?.kind === 'delete' && onDeleteDomains && <DomainDelete label={label} count={rowAction.targets.length}
            onCancel={closeAction} onConfirm={() => { if (onDeleteDomains(rowAction.targets)) closeAction(); }} />}
        </div>;
      })}
      {!aligned && members.filter(member => member !== chain).flatMap(member => member.segments.flatMap(segment =>
        sequenceWarnings(lightWarnings, member, segment).map((note, i) => <p className={note.startsWith('Light chain design note:') ? 'hint' : 'cs-warning'}
          key={`${member.chainIndex}:${segment.domainIndex}:${i}`}>{note}</p>)))}
    </section>;
  }
  return <section className="chain-sequence-panel" aria-label={t('chainSequences')} onMouseOver={onMouseOver} onMouseLeave={() => setHover(null)}
    onKeyDown={event => { if (event.key === 'Delete') event.stopPropagation(); }}>
    <div className="cs-toolbar"><div>
      <div className="segmented small" role="group" aria-label={t('chainSequenceView')}>
        <button type="button" aria-pressed={!unique} data-hint={t('allChainsHint')}
          onClick={() => onViewChange('all')}>{t('allChains')}</button>
        <button type="button" aria-pressed={unique} data-hint={t('uniqueChainsHint')}
          onClick={() => onViewChange('unique')}>{t('unique')}</button>
      </div>
      <div className="segmented small" role="group" aria-label={t('variableNumbering')}>
        {schemes.map(value => <button type="button" key={value} aria-pressed={scheme === value}
          data-hint={t('numberingSchemeHint', { scheme: value })} onClick={() => setScheme(value)}>{value}</button>)}
      </div>
    </div><div><button type="button" disabled={blocked || busy} onClick={() => void download('fasta')}>{t('downloadFasta')}</button>
      <button type="button" disabled={blocked || busy} onClick={() => void download('pdf')}>{t('downloadPdf')}</button></div></div>
    {!chains.length && <p>{t('addChainSequence')}</p>}
    {disabled && <p className="cs-warning">{t('fixSequenceExport')}</p>}
    {!!unresolved.length && <p className="cs-warning">{t('exportUnresolved', { domains: unresolved.join('; ') })}</p>}
    {truncationWarnings.map(message => <p className="cs-warning" key={message}>{message}</p>)}
    {!!engineeringReview.length && <details className="cs-legend"><summary>{t('engineeringReview', { count: engineeringReview.length })}</summary>
      <ul>{engineeringReview.map(({ code, message, sourceUrl }, index) => <li key={`${code}:${index}`}>
        <strong>{code}</strong> · {message}{sourceUrl && <> <a href={sourceUrl} target="_blank" rel="noreferrer">{t('source')}</a></>}
      </li>)}</ul>
    </details>}
    {error && <p className="cs-warning" role="alert">{error}</p>}
    {unique && copied && <p className="cs-copy-status" role="status">{copied}</p>}
    {unique ? groups.map((group, index) => renderChain(group.representative, group.chains, group.aligned, group, index))
      : chains.map(chain => renderChain(chain, [chain], true))}
    {hover && hoveredSegment && hoveredProjection && <ResidueTooltip hover={hover} segment={hoveredSegment} projection={hoveredProjection} />}
    <details className="cs-legend cs-sequence-legend">
      <summary>{t('sequenceEvidenceLegend')}</summary>
      <p>{t('suppliedAseqEvidence')}</p><p>{t('unknownResidue')}</p>
    </details>
  </section>;
}
