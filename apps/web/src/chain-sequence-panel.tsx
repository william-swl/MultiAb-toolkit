import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent } from 'react';
import { ABML_DOMAIN_TYPES, ABML_PRESETS, areExclusiveAbmlPresets, assembleChains, crossMabDetails, DEFAULT_LINKER_SEQUENCE, describeDomainMutations,
  describePreset, exportChainsFasta, exportUniqueChainsFasta, fabTruncationWarnings, fcPresetCategory, getDomainLightType, groupChainSequences,
  hasAbmlPreset, haveMatchingChainDomainStructure,
  inferredDomainSubclass, MUTATION_CATEGORIES, normalizeDomainAseq, reviewAntibodyEngineering, variableRegionsForScheme } from '@multiab/core';
import type { AbmlDomainType, AbmlMolecule, BackendEuNumbering, ChainSequence as Chain, ChainSequenceGroup, ChainSequenceSegment as Segment,
  DomainAddress, DomainAnnotationBinding, StructureAnnotations, VariableNumbering, VariableNumberingScheme } from '@multiab/core';
import type { PdfDomainMutation, SequenceTextRun } from './chain-sequence-pdf';
import { downloadBlob, moleculeFilename } from './export';
import { DOMAIN_NAMES, HintButton } from './ui';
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
const originName = { aseq: 'Supplied ASEQ', reference: 'Reference template', framework: 'Framework template', unknown: 'Unknown sequence' };
const aseqKey = 'ASEQ: supplied residues. Reference and framework templates are not molecule-specific evidence.';
const legend = [aseqKey, 'X marks an unknown residue.'];
const cdrKey = 'CDR (amber): complementarity-determining region.';
const deltaKey = 'Bold, underlined residues are changed. Numbering labels describe the reference scheme, not the physical position. Deletions can be inspected on the nearest residue.';
const categories = new Map(MUTATION_CATEGORIES.map(category => [category.id, category]));
const ink = (p: (typeof MUTATION_CATEGORIES)[number]) => `light-dark(${p.light}, ${p.dark})`;
export function SequenceColorHelp() {
  return <div className="cs-color-help"><strong>Residue colors</strong><ul>{MUTATION_CATEGORIES.map(category =>
    <li key={category.id}><i aria-hidden="true" style={{ backgroundColor: ink(category) }} />{category.label}</li>)}</ul>
    <p className="cs-cdr-key"><i aria-hidden="true" className="cs-cdr-swatch" />{cdrKey}</p>
    <p>{deltaKey}</p>
  </div>;
}
const variable = (s: Segment) => ['VH', 'VL', 'VHH'].includes(s.domain.type);
const constant = (s: Segment) => ['CH1', 'H', 'CH2', 'CH3', 'CL'].includes(s.domain.type);
const domainName = (s: Segment) => `${s.domain.type}${s.domain.id === undefined ? '' : `(${s.domain.id})`}${s.domain.split === undefined ? '' : ` part ${s.domain.split}`}`;
const domainFullName = (type: AbmlDomainType) => DOMAIN_NAMES[type] ?? type;

function domainHintDetails(molecule: AbmlMolecule, chain: number, segment: Segment, euByDomain: ReadonlyMap<number, BackendEuNumbering> | undefined): string {
  const { domain, domainIndex, length } = segment;
  const subtype = inferredDomainSubclass(domain, euByDomain) ?? getDomainLightType(domain);
  const mutations = describeDomainMutations(molecule, chain, domainIndex, euByDomain);
  return [
    [length === null ? 'Length unknown' : `${length} aa`, subtype, domain.specificity].filter(Boolean).join(' · '),
    ...mutations.map(({ name, sites, summary }) => [[name, sites].filter(Boolean).join(' · '), summary].filter(Boolean).join('\n')),
  ].join('\n');
}

const chainSource = (isTemplate: boolean): string => isTemplate ? 'Template assembly' : 'Supplied sequence';
function groupMembers(group: ChainSequenceGroup): string {
  return `Chains ${group.chains.map(chain => chain.chainIndex + 1).join(', ')} / ${group.chains.length} ${group.chains.length === 1 ? 'copy' : 'copies'}`;
}
function groupHeading(group: ChainSequenceGroup, index: number): string {
  const { length, sequence } = group.representative;
  return `${sequence ? `Unique ${index + 1}` : 'Unresolved'} / ${groupMembers(group)} / ${length === null ? 'Length unknown' : `${length} aa`} / ${chainSource(group.isTemplate)}`;
}
type Change = Segment['changes'][number];
function changeSignature(change: Change, segment: Segment): string | null {
  if (change.eu === null) return null;
  const position = segment.eu?.residues.find(site => site.eu === change.eu)?.position ?? change.eu;
  return `${change.from}${position}${change.to || 'del'}`;
}
const schemes = ['IMGT', 'Kabat'] as const;
type Regions = ReturnType<typeof variableRegionsForScheme>;

export function projectResidues(chain: Chain, scheme: VariableNumberingScheme) {
  let chainOffset: number | null = 0;
  return chain.segments.map(segment => {
    const { id, split } = segment.domain;
    const partOffset = split === undefined ? 0 : chain.segments.reduce((offset, part) =>
      part.domain.id === id && part.domain.split !== undefined && part.domain.split < split ? offset + (part.length ?? 0) : offset, 0);
    const maps = new Map(segment.variableNumbering?.maps.map(map => [map.scheme, map]));
    const selectedMap = maps.get(scheme);
    // Numbering describes the full domain even when AbML splits it into physical parts.
    const localMap: VariableNumbering | undefined = selectedMap && (partOffset ? { ...selectedMap,
      residues: selectedMap.residues.map(site => ({ ...site, domainPosition: site.domainPosition - partOffset })),
    } : selectedMap);
    const length = segment.sequence?.length ?? 0;
    const regions: Regions = localMap ? variableRegionsForScheme(segment.domain.type, length, localMap) : [];
    const changes = new Map<number, Change[]>();
    for (const change of segment.changes) {
      // A deletion has no glyph. Inspect it on the next surviving residue, or the last one for K447del.
      const index = change.to ? change.index : Math.min(change.index, length - 1);
      const entries = changes.get(index);
      if (entries) entries.push(change);
      else changes.set(index, [change]);
    }
    const projection = { chainOffset, partOffset, maps, regions, changes };
    chainOffset = chainOffset === null || segment.length === null ? null : chainOffset + segment.length;
    return projection;
  });
}
type Projection = ReturnType<typeof projectResidues>[number];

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

export function pdfRuns(segment: Segment, projection: Projection): SequenceTextRun[] {
  const sequence = segment.sequence ?? '';
  if (segment.origin === 'unknown') return [sequence.length > 250 ? { text: '', placeholderLength: sequence.length } : { text: sequence }];
  const colors = new Map<number, Change['category']>();
  for (const [start, changes] of projection.changes) {
    const change = changes.find(change => change.to);
    if (!change) continue;
    for (let i = 0; i < change.to.length; i++) colors.set(start + i, change.category);
  }
  const runs: SequenceTextRun[] = [];
  for (let start = 0; start < sequence.length;) {
    const category = colors.get(start);
    const cdr = projection.regions[start]?.startsWith('CDR') ?? false;
    let end = start + 1;
    while (end < sequence.length && (projection.regions[end]?.startsWith('CDR') ?? false) === cdr &&
      colors.get(end) === category) end++;
    runs.push({ text: sequence.slice(start, end), ...(category && { category }), ...(cdr && { cdr }) });
    start = end;
  }
  return runs;
}

export function pdfDomainMutations(molecule: AbmlMolecule, chain: Chain, segment: Segment,
  euByDomain?: ReadonlyMap<number, BackendEuNumbering>): PdfDomainMutation[] {
  const presets = new Map(describeDomainMutations(molecule, chain.chainIndex, segment.domainIndex, euByDomain).map(preset => [preset.id, preset]));
  const changedPresets = new Map<string, Change['category']>();
  for (const change of segment.changes) {
    if (change.presetId === null) continue;
    changedPresets.set(change.presetId, change.category);
    const combined = presets.has('LALAPG') && (change.presetId === 'LALA' || change.presetId === 'P329G');
    if (!combined && !presets.has(change.presetId)) presets.set(change.presetId, { id: change.presetId, ...describePreset(change.presetId) });
  }
  // Legacy charge labels carry no residue edits and can also be attached to supplied ASEQ.
  for (const preset of ABML_PRESETS) {
    if ((preset.id === 'charge-positive' || preset.id === 'charge-negative') && hasAbmlPreset(segment.domain, preset)
      && !presets.has(preset.id) && ![...presets.keys()].some(id => areExclusiveAbmlPresets(id, preset.id))) {
      presets.set(preset.id, { id: preset.id, ...describePreset(preset.id) });
    }
  }
  const entries = new Map<string, PdfDomainMutation>();
  const scheme = segment.eu?.coordinateSystem ?? 'EU';
  const coveredSites = new Set<string>();
  function add(label: string, category?: Change['category']): void {
    if (!entries.has(label)) entries.set(label, { label, ...(category && { category }) });
  }
  for (const { id, name, sites } of presets.values()) {
    const siteList = sites.replace(/ \((EU|Kabat)\)$/, '');
    const siteScheme = sites === siteList ? '' : sites.slice(siteList.length + 2, -1);
    if (siteScheme) for (const site of siteList.split(' / ')) coveredSites.add(`${site} (${siteScheme})`);
    const label = !sites || name === sites ? name : name === siteList ? sites
      : `${name} (${siteList.replaceAll(' / ', '/')}${siteScheme ? `, ${siteScheme}` : ''})`;
    add(label, changedPresets.get(id) ?? fcPresetCategory(id));
  }
  const unassigned = segment.changes.filter(change => !change.junction && !presets.has(change.presetId ?? ''));
  for (const change of unassigned.filter(change => change.to)) {
    const site = segment.eu?.residues.find(site => site.domainPosition === change.index + 1);
    const label = site ? `${change.from}${site.position}${change.to} (${scheme})` : `${change.from}->${change.to} (domain pos ${change.index + 1})`;
    if (!coveredSites.has(label)) add(label, change.category);
  }
  for (const change of unassigned.filter(change => !change.to)) {
    // The deleted residue is absent from the coordinate row for the next surviving residue.
    const signature = changeSignature(change, segment);
    const label = signature ? `${signature} (${scheme})` : `${change.from}del (domain pos ${change.index + 1})`;
    if (!coveredSites.has(label)) add(label, change.category);
  }
  for (const site of segment.eu?.evidence?.deletions ?? []) {
    const label = `${site.name} (${scheme})`;
    if (!site.canonical_gap && !coveredSites.has(label)) add(label, 'other');
  }
  for (const { from, to, category } of segment.changes.filter(change => change.junction)) {
    add(!from ? `Junction insertion +${to}` : !to ? `Junction deletion -${from}` : `Junction substitution ${from}->${to}`, category);
  }
  return [...entries.values()];
}

export function pdfGroupMutations(molecule: AbmlMolecule, members: readonly Chain[], domainIndex: number,
  euByDomain?: ReadonlyMap<number, BackendEuNumbering>): PdfDomainMutation[] {
  const lists = members.map(chain => pdfDomainMutations(molecule, chain, chain.segments[domainIndex]!, euByDomain));
  const [first = []] = lists;
  const signature = (items: PdfDomainMutation[]) => items.map(({ label, category }) => JSON.stringify([label, category])).sort().join('\n');
  const firstSignature = signature(first);
  if (lists.every(items => signature(items) === firstSignature)) return first;
  return lists.flatMap((items, index) => items.map((item, itemIndex) => itemIndex ? item : { ...item, chain: members[index]!.chainIndex + 1 }));
}

type Hover = { anchor: HTMLElement; chain: number; domain: number; index: number };

function readHover(e: MouseEvent<HTMLElement>): Hover | null {
  if (!(e.target instanceof HTMLElement)) return null;
  const anchor = e.target.closest<HTMLElement>('.cs-residue');
  if (!anchor) return null;
  return { anchor, chain: Number(anchor.dataset.chain), domain: Number(anchor.dataset.domain), index: Number(anchor.dataset.residue) };
}

function ResidueTooltip({ hover, segment, projection }: { hover: Hover; segment: Segment; projection: Projection }) {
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
  const provenance = !hasNumbering ? null : segment.origin === 'aseq' ? 'Numbering: backend annotation'
    : `Numbering: ${originName[segment.origin].toLowerCase()}`;
  return <div className="cs-residue-tooltip" role="tooltip" ref={tooltip}>
    <div className="cs-tooltip-heading"><strong>{segment.sequence?.[index]}</strong> {domainName(segment)} · Domain {domainPosition} · Chain {chain + 1}{chainPosition === null ? ' (position unknown)' : `, residue ${chainPosition}`}</div>
    {(region || labels.length > 0) && <div className="cs-tooltip-labels">
      {region && <strong>{region}</strong>}{labels.map(([scheme, label]) => <span key={scheme}>{scheme} <strong>{label}</strong></span>)}
    </div>}
    {provenance && <div className="cs-tooltip-provenance">{provenance}</div>}
    {projection.changes.get(index)?.map((change, i) => {
      const category = categories.get(change.category);
      const signature = changeSignature(change, segment);
      const preset = change.presetId ? describePreset(change.presetId) : undefined;
      const name = preset?.name || signature || (change.junction ? 'Junction edit' : 'Residue edit');
      return <div className="cs-tooltip-change" key={i}>
        {category && <span className="cs-tooltip-category"><i aria-hidden="true" style={{ backgroundColor: ink(category) }} />{category.label}</span>}
        <strong>{name}{signature && name !== signature ? ` (${signature})` : ''}</strong>
        <span>{change.from || '—'} → {change.to || '—'} · {change.origin}{change.to ? '' : ' · deletion'}</span>
        {preset?.sites && <div className="cs-tooltip-preset-detail">{preset.sites}</div>}
        {preset?.summary && <div className="cs-tooltip-preset-detail">{preset.summary}</div>}
      </div>;
    })}
  </div>;
}

const linkerUnit = 'GGGGS';
const maxLinkerRepeats = 50;
const structureWarning = 'These chains have different domain boundaries or types. Switch to All chains to edit them individually.';

function validatedSequence(raw: string): { sequence: string; length: number; issue: string } {
  const residues = raw.replace(/\s/g, '');
  if (/X/i.test(residues)) return { sequence: '', length: residues.length, issue: 'X marks an unknown residue. Replace each X before saving this sequence.' };
  if (residues && !/^[ACDEFGHIKLMNPQRSTVWY]+$/i.test(residues)) {
    return { sequence: '', length: residues.length, issue: 'Use only the 20 standard amino acids.' };
  }
  try { return { sequence: normalizeDomainAseq(residues), length: residues.length, issue: '' }; }
  catch (error) { return { sequence: '', length: residues.length, issue: error instanceof Error ? error.message : 'Invalid amino acid sequence.' }; }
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
    ? { sequence: '', length: 0, issue: `Enter a whole number from 1 to ${maxLinkerRepeats}.` }
    : validatedSequence(mode === 'repeat' ? generated : custom ?? generated);
  const confirm = () => { if (!issue) onConfirm(sequence); };
  useLayoutEffect(() => {
    const field = countInput.current ?? sequenceInput.current;
    field?.closest('.cs-domain')?.scrollIntoView({ block: 'nearest' });
    field?.focus({ preventScroll: true });
  }, []);
  return <div className="cs-inline-edit" role="group" aria-label={`Edit ${label} sequence`} onKeyDown={event => editKeys(event, onCancel, confirm)}>
    {count > 1 && <p>Editing corresponding domains in {count} chains.</p>}
    {linker && <div className="segmented small" role="group" aria-label="Linker sequence mode">
      <button type="button" aria-pressed={mode === 'repeat'} onClick={() => setMode('repeat')}>(G₄S)ₙ</button>
      <button type="button" aria-pressed={mode === 'custom'} onClick={() => setMode('custom')}>Custom</button>
    </div>}
    {mode === 'repeat' ? <>
      <div className="cs-edit-fields">
        <div className="segmented small" role="group" aria-label="Quick repeat counts">{[1, 2, 3, 4, 5, 6].map(value =>
          <button type="button" key={value} aria-pressed={n === value} onClick={() => setCopies(String(value))}>×{value}</button>)}</div>
        <label>Repeats <input ref={countInput} type="number" min={1} max={maxLinkerRepeats} step={1} value={copies}
          onChange={event => setCopies(event.target.value)} aria-invalid={!!issue} /></label>
      </div>
      {!!generated && <div className="cs-sequence">(G₄S) × {n} · <code>{generated}</code></div>}
    </> : <textarea ref={sequenceInput} aria-label={`Amino acid sequence for ${label}`} aria-invalid={!!issue} rows={3}
      value={custom ?? generated} onChange={event => setCustom(event.target.value)} spellCheck={false} />}
    <div className="cs-edit-footer">
      <p aria-live="polite">{length} aa{issue && <> · <span className="cs-edit-error">{issue}</span></>}</p>
      <div className="cs-domain-actions"><button type="button" disabled={!!issue} onClick={confirm}>Confirm</button>
        <button type="button" onClick={onCancel}>Cancel</button></div>
    </div>
  </div>;
}

function DomainInsert({ chain, members, onConfirm, onCancel }: {
  chain: Chain; members: readonly Chain[];
  onConfirm: (targets: readonly DomainAddress[], mode: 'before' | 'after', type: AbmlDomainType) => void; onCancel: () => void;
}) {
  const [index, setIndex] = useState(chain.segments.at(-1)?.domainIndex ?? 0);
  const [mode, setMode] = useState<'before' | 'after'>('after');
  const [type, setType] = useState<AbmlDomainType>('L');
  const typeSelect = useRef<HTMLSelectElement>(null);
  useLayoutEffect(() => { typeSelect.current?.focus(); }, []);
  const confirm = () => onConfirm(members.map(member => ({ chain: member.chainIndex, index })), mode, type);
  return <div className="cs-inline-edit cs-inline-insert" role="group" aria-label="Add domain" onKeyDown={event => editKeys(event, onCancel, confirm)}>
    {members.length > 1 && <p>Adding the domain at the same position in {members.length} chains.</p>}
    <div className="cs-edit-fields">
      <label>Domain type <select ref={typeSelect} value={type} onChange={event => setType(event.target.value as AbmlDomainType)}>
        {ABML_DOMAIN_TYPES.map(value => <option value={value} key={value}>{value} — {domainFullName(value)}</option>)}
      </select></label>
      <label>Position <select value={mode} onChange={event => setMode(event.target.value === 'before' ? 'before' : 'after')}>
        <option value="before">Before</option><option value="after">After</option>
      </select></label>
      <label>Relative to <select value={index} onChange={event => setIndex(Number(event.target.value))}>
        {chain.segments.map(segment => <option key={segment.domainIndex} value={segment.domainIndex}>
          {segment.domainIndex + 1}. {domainName(segment)}
        </option>)}
      </select></label>
      <div className="cs-domain-actions"><button type="button" onClick={confirm}>Confirm add</button>
        <button type="button" onClick={onCancel}>Cancel</button></div>
    </div>
  </div>;
}

function DomainDelete({ label, count, onConfirm, onCancel }: {
  label: string; count: number; onConfirm: () => void; onCancel: () => void;
}) {
  const cancelButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { cancelButton.current?.focus(); }, []);
  return <div className="cs-inline-edit" role="group" aria-label={`Delete ${label}`} onKeyDown={event => editKeys(event, onCancel)}>
    <p>{count > 1 ? `Delete ${label} from all ${count} chains in this group?` : `Delete ${label} from this chain?`}</p>
    <div className="cs-domain-actions"><button type="button" className="danger" onClick={onConfirm}>Confirm delete</button>
      <button type="button" ref={cancelButton} onClick={onCancel}>Cancel</button></div>
  </div>;
}

type PanelAction = { molecule: AbmlMolecule; view: ChainView; chain: number } & (
  { kind: 'add' } | { kind: 'edit' | 'delete'; index: number; targets: readonly DomainAddress[] }
);

export function ChainSequencePanel({ molecule, moleculeName, annotations, bindings, view, onViewChange, selected, getFormatSvg, onSelect, disabled = false,
  onEditSequence, onAddDomain, onDeleteDomains, onHoverChains }: ChainSequencePanelProps) {
  const chains = useMemo(() => assembleChains(molecule, bindings), [molecule, bindings]);
  const euByDomain = useMemo(() => bindings && new Map([...bindings].flatMap(([id, { eu }]) => eu ? [[id, eu] as const] : [])), [bindings]);
  const domainDetails = useMemo(() => chains.map(chain => chain.segments.map(segment => domainHintDetails(molecule, chain.chainIndex,
    segment, euByDomain))), [chains, molecule, euByDomain]);
  const engineeringReview = useMemo(() => reviewAntibodyEngineering(molecule, annotations, chains), [molecule, annotations, chains]);
  const truncationWarnings = useMemo(() => chains.flatMap(chain => fabTruncationWarnings(molecule, chain.chainIndex)), [chains, molecule]);
  const lightWarnings = useMemo(() => {
    const warnings = new Map<string, string>();
    function variableBefore(segments: readonly Segment[], index: number): Segment | undefined {
      const prior = segments[index - 1];
      return prior?.domain.type === 'L' && (prior.length === 1 || prior.length === 2) ? segments[index - 2] : prior;
    }
    function compare(v: Segment | undefined, c: Segment | undefined, clChain: number, vlChain: number, crossed = false): void {
      if (v?.domain.type !== 'VL' || c?.domain.type !== 'CL' || v.domain.split !== undefined || c.domain.split !== undefined) return;
      const vl = getDomainLightType(v.domain);
      const cl = getDomainLightType(c.domain);
      if (vl && cl && vl !== cl) warnings.set(`${clChain}:${c.domainIndex}`,
        `${crossed ? 'Light chain design note' : 'Light type mismatch'}: ${domainName(v)} on chain ${vlChain + 1} is ${vl}, while ${domainName(c)} on chain ${clChain + 1} is ${cl}.`);
    }
    for (const chain of chains) for (const c of chain.segments) compare(chain.segments[c.domainIndex - 1], c, chain.chainIndex, chain.chainIndex);
    const crossed = crossMabDetails(molecule, annotations).filter(arm => arm.crossed);
    for (const { ch1, cl } of crossed) {
      if (crossed.filter(arm => arm.ch1.domain.id === ch1.domain.id || arm.cl.domain.id === cl.domain.id).length !== 1) continue;
      if (molecule.chains[cl.chain]?.domains[cl.index - 1]?.type !== 'VH') continue;
      const prior = chains[ch1.chain]?.segments[ch1.index - 1];
      compare(prior?.domain.type === 'L' ? chains[ch1.chain]?.segments[ch1.index - 2] : prior,
        chains[cl.chain]?.segments[cl.index], cl.chain, ch1.chain, true);
    }
    const domainsById = new Map<number, { chain: number; segment: Segment } | null>();
    for (const chain of chains) for (const segment of chain.segments) {
      const { id, split } = segment.domain;
      if (id !== undefined) domainsById.set(id, split !== undefined || domainsById.has(id) ? null : { chain: chain.chainIndex, segment });
    }
    function uniquePartner(segment: Segment, expected: string): { chain: number; segment: Segment } | undefined {
      const { id, partners } = segment.domain;
      if (id === undefined || !domainsById.get(id)) return;
      const matches = [...new Set(partners)].map(partner => domainsById.get(partner));
      if (matches.some(match => !match)) return;
      const typed = matches.filter(match => match?.segment.domain.type === expected);
      const target = typed[0];
      if (typed.length === 1 && target?.segment.domain.partners.includes(id)) return target;
    }
    for (const chain of chains) for (const c of chain.segments) {
      const vh = variableBefore(chain.segments, c.domainIndex);
      if (c.domain.type !== 'CL' || vh?.domain.type !== 'VH' || warnings.has(`${chain.chainIndex}:${c.domainIndex}`)) continue;
      const pairedCh1 = uniquePartner(c, 'CH1');
      const pairedVl = uniquePartner(vh, 'VL');
      if (!pairedCh1 || !pairedVl || pairedCh1.chain === chain.chainIndex || pairedVl.chain !== pairedCh1.chain
          || variableBefore(chains[pairedCh1.chain]!.segments, pairedCh1.segment.domainIndex) !== pairedVl.segment
          || uniquePartner(pairedCh1.segment, 'CL')?.segment !== c || uniquePartner(pairedVl.segment, 'VH')?.segment !== vh) continue;
      compare(pairedVl.segment, c, chain.chainIndex, pairedVl.chain, true);
    }
    return warnings;
  }, [chains, molecule, annotations]);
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
  function warnings(chain: Chain, segment: Segment): string[] {
    return [lightWarnings.get(`${chain.chainIndex}:${segment.domainIndex}`), ...segment.mutationWarnings,
      ...segment.numbering?.warnings ?? [], ...segment.variableNumbering?.warnings ?? [],
    ].filter((note): note is string => !!note);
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
  const blocked = disabled || !chains.length || unresolved.length > 0 || chains.some(c => c.sequence === null);
  async function copySequence(sequence: string, index: number): Promise<void> {
    setError('');
    setCopied('');
    try {
      await navigator.clipboard.writeText(sequence);
      setCopied(`Copied unique sequence ${index + 1}.`);
    } catch (error) {
      setError(error instanceof Error ? `Clipboard unavailable: ${error.message}` : 'Clipboard unavailable.');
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
        const selections = unique ? groups.map((group, index) => ({
          chain: group.representative, members: group.chains, aligned: group.aligned,
          name: `Unique ${index + 1}`, source: `${groupMembers(group)} / ${chainSource(group.isTemplate)}`,
        })) : chains.map(chain => ({ chain, members: [chain], aligned: true, name: `Chain ${chain.chainIndex + 1}`, source: chainSource(chain.isTemplate) }));
        const pdfChains = selections.map(({ chain, members, aligned, name, source }) => {
          if (chain.sequence === null) throw new Error(`The sequence for ${name} is unresolved.`);
          const chainNotes = members.flatMap(member => fabTruncationWarnings(molecule, member.chainIndex));
          if (!aligned) {
            chainNotes.push(`${name}: ${structureWarning}`);
            for (const member of members.filter(item => item !== chain)) for (const segment of member.segments) {
              chainNotes.push(...warnings(member, segment).map(note => `Chain ${member.chainIndex + 1} / ${domainName(segment)}: ${note}`));
            }
          }
          let offset = 0;
          const fullRuns: SequenceTextRun[] = [];
          const domains = chain.segments.map(segment => {
            const length = segment.sequence?.length ?? 0;
            const start = offset + 1;
            offset += length;
            const projection = projections[chain.chainIndex]![segment.domainIndex]!;
            const runs = pdfRuns(segment, projection);
            fullRuns.push(...runs);
            const chainWarnings = (aligned ? members : [chain]).flatMap(member => warnings(member, member.segments[segment.domainIndex]!)
              .map(note => members.length === 1 ? note : `Chain ${member.chainIndex + 1}: ${note}`));
            return {
              name: domainName(segment), range: length ? `Residues ${start}-${offset} / ${length} aa` : '0 aa',
              notes: [...new Set(chainWarnings)], runs,
              mutations: pdfGroupMutations(molecule, aligned ? members : [chain], segment.domainIndex, euByDomain),
            };
          });
          return { name, source, sequenceLength: chain.sequence.length, notes: [...new Set(chainNotes)], fullRuns, domains };
        });
        const notes = [aseqKey, 'X: unknown residue, not a predicted amino acid.'];
        if (unique) notes.push('Each group shows its first physical chain and warnings from all members.');
        const physicalChains = `${chains.length} physical ${chains.length === 1 ? 'chain' : 'chains'}`;
        const pdf = await chainSequencePdf({
          formatSvg: getFormatSvg(), formatCaption: unique ? `${physicalChains} / ${pdfChains.length} unique sequence groups` : physicalChains,
          ...(moleculeName ? { moleculeName } : {}),
          chains: pdfChains, legend: notes, cdrScheme: scheme,
        });
        downloadBlob(pdf, filename);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Sequence export failed.'); }
    finally { setBusy(false); }
  }
  function renderChain(chain: Chain, members: readonly Chain[], aligned: boolean, group?: ChainSequenceGroup, groupIndex = 0) {
    const { sequence, length, chainIndex } = chain;
    const title = group ? (sequence ? `Unique ${groupIndex + 1}` : 'Unresolved') : `Chain ${chainIndex + 1}`;
    const copyable = group && sequence && !group.isTemplate && /^[ACDEFGHIKLMNPQRSTVWY]+$/.test(sequence);
    const draft = currentAction?.chain === chainIndex ? currentAction : undefined;
    const start = (event: MouseEvent<HTMLButtonElement>, next: PanelAction) => {
      restoreFocus.current = event.currentTarget;
      setHover(null);
      setAction(next);
    };
    const base = { molecule, view, chain: chainIndex };
    const draftReason = disabled ? 'Fix the AbML errors first.' : undefined;
    const addReason = draftReason ?? (!aligned ? structureWarning : !chain.segments.length ? 'Add a chain before inserting a domain.' : undefined);
    const representedChains = aligned ? members : [chain];
    return <section className={group ? 'cs-chain cs-unique-chain' : 'cs-chain'} key={chainIndex} aria-label={group ? groupHeading(group, groupIndex) : title}
      onMouseEnter={group ? () => setHoveredGroup(chainIndex) : undefined} onMouseLeave={group ? () => setHoveredGroup(undefined) : undefined}>
      <header><div><h3>{title}</h3><span>{group && <>{groupMembers(group)} · </>}{length === null ? 'Length unknown' : `${length} aa`} · {chainSource(group?.isTemplate ?? chain.isTemplate)}</span></div>
        <div className="cs-domain-actions">
          {onAddDomain && <HintButton disabled={!!addReason} hint={addReason ?? 'Insert a domain before or after an existing domain.'}
            multiline={!!addReason} aria-expanded={draft?.kind === 'add'}
            onClick={event => start(event, { ...base, kind: 'add' })}>+ Add domain</HintButton>}
          {copyable && <button type="button" disabled={disabled} aria-label={`Copy unique sequence ${groupIndex + 1}`}
            onClick={() => void copySequence(sequence, groupIndex)}>Copy sequence</button>}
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
      {group && !sequence && <p className="cs-missing">Unresolved chain sequence.</p>}
      {chain.segments.map(segment => {
        const index = segment.domainIndex;
        const active = selected?.index === index && (selected.chain === chainIndex || aligned && members.some(member => member.chainIndex === selected.chain));
        const name = domainName(segment);
        const label = members.length > 1 ? `${segment.domain.type}${segment.domain.split === undefined ? '' : ` part ${segment.domain.split}`}` : name;
        const mappedDomains = new Map<string, string[]>();
        for (const member of representedChains) {
          const details = domainDetails[member.chainIndex]![index]!;
          const locations = mappedDomains.get(details) ?? [];
          locations.push(`Chain ${member.chainIndex + 1} · ${domainName(member.segments[index]!)}`);
          mappedDomains.set(details, locations);
        }
        const domainHint = [domainFullName(segment.domain.type), ...Array.from(mappedDomains, ([details, locations]) =>
          `${locations.join('\n')}\n${details}`)].join('\n\n');
        const reason = draftReason ?? (!aligned ? structureWarning : segment.domain.split !== undefined ? 'Split domains cannot be edited or deleted here.' : undefined);
        const blocked = !!reason;
        const targets = members.map(member => ({ chain: member.chainIndex, index }));
        const rowAction = draft?.kind !== 'add' && draft?.index === index ? draft : undefined;
        const notes = (aligned ? members : [chain]).flatMap(member => warnings(member, member.segments[index]!));
        return <div key={index} className="cs-domain" data-selected={active} ref={active ? selectedRow : undefined}>
          <button type="button" className="cs-domain-select" aria-pressed={active} aria-label={`Select ${name} in chain ${chainIndex + 1}`}
            data-hint={domainHint} data-hint-multiline onClick={() => onSelect(chainIndex, index)}>{label}</button>
          <div className="cs-detail">
            {segment.sequence !== null ? <div className="cs-sequence"><code><ResidueSpans chain={chainIndex} segment={segment}
              projection={projections[chainIndex]![index]!} /></code></div>
              : <p className="cs-missing">Sequence unavailable: {segment.source}.</p>}
            {notes.map((warning, i) => <p key={i} className={warning.startsWith('Light chain design note:') ? 'hint' : 'cs-warning'}>{warning}</p>)}
          </div>
          {(onEditSequence || onDeleteDomains) && <div className="cs-domain-actions cs-row-actions">
            {onEditSequence && <HintButton disabled={blocked} hint={reason ?? 'Edit the amino acid sequence for this domain.'}
              multiline={blocked} aria-expanded={rowAction?.kind === 'edit'}
              onClick={event => start(event, { ...base, kind: 'edit', index, targets })}>Edit</HintButton>}
            {onDeleteDomains && <HintButton disabled={blocked} hint={reason ?? 'Delete this domain from the selected chain or group.'}
              multiline={blocked} aria-expanded={rowAction?.kind === 'delete'}
              onClick={event => start(event, { ...base, kind: 'delete', index, targets })}>Delete</HintButton>}
          </div>}
          {!blocked && rowAction?.kind === 'edit' && onEditSequence && <SequenceEdit segment={segment} label={label} count={rowAction.targets.length}
            onCancel={closeAction} onConfirm={async seq => { if (await onEditSequence(rowAction.targets, seq)) closeAction(); }} />}
          {!blocked && rowAction?.kind === 'delete' && onDeleteDomains && <DomainDelete label={label} count={rowAction.targets.length}
            onCancel={closeAction} onConfirm={() => { if (onDeleteDomains(rowAction.targets)) closeAction(); }} />}
        </div>;
      })}
      {!aligned && members.filter(member => member !== chain).flatMap(member => member.segments.flatMap(segment =>
        warnings(member, segment).map((note, i) => <p className={note.startsWith('Light chain design note:') ? 'hint' : 'cs-warning'}
          key={`${member.chainIndex}:${segment.domainIndex}:${i}`}>{note}</p>)))}
    </section>;
  }
  return <section className="chain-sequence-panel" aria-label="Chain sequences" onMouseOver={onMouseOver} onMouseLeave={() => setHover(null)}
    onKeyDown={event => { if (event.key === 'Delete') event.stopPropagation(); }}>
    <div className="cs-toolbar"><div>
      <div className="segmented small" role="group" aria-label="Chain sequence view">
        <button type="button" aria-pressed={!unique} data-hint="Show each physical chain separately."
          onClick={() => onViewChange('all')}>All chains</button>
        <button type="button" aria-pressed={unique} data-hint="Group chains with identical sequences and show their copy counts."
          onClick={() => onViewChange('unique')}>Unique</button>
      </div>
      <div className="segmented small" role="group" aria-label="Variable region numbering">
        {schemes.map(value => <button type="button" key={value} aria-pressed={scheme === value}
          data-hint={`Highlight variable-domain CDR boundaries using ${value} numbering.`} onClick={() => setScheme(value)}>{value}</button>)}
      </div>
    </div><div><button type="button" disabled={blocked || busy} onClick={() => void download('fasta')}>Download FASTA</button>
      <button type="button" disabled={blocked || busy} onClick={() => void download('pdf')}>Download PDF</button></div></div>
    {!chains.length && <p>Add a chain to see its sequence.</p>}
    {disabled && <p className="cs-warning">Fix the AbML draft to export these sequences.</p>}
    {!!unresolved.length && <p className="cs-warning">Export blocked: unresolved length or sequence for {unresolved.join('; ')}. Choose the relevant subclass or light type, supply an ASEQ, or resolve the domain’s LENGTH.</p>}
    {truncationWarnings.map(message => <p className="cs-warning" key={message}>{message}</p>)}
    {!!engineeringReview.length && <details className="cs-legend"><summary>Engineering review ({engineeringReview.length})</summary>
      <ul>{engineeringReview.map(({ code, message, sourceUrl }, index) => <li key={`${code}:${index}`}>
        <strong>{code}</strong> · {message}{sourceUrl && <> <a href={sourceUrl} target="_blank" rel="noreferrer">Source</a></>}
      </li>)}</ul>
    </details>}
    {error && <p className="cs-warning" role="alert">{error}</p>}
    {unique && copied && <p className="cs-copy-status" role="status">{copied}</p>}
    {unique ? groups.map((group, index) => renderChain(group.representative, group.chains, group.aligned, group, index))
      : chains.map(chain => renderChain(chain, [chain], true))}
    {hover && hoveredSegment && hoveredProjection && <ResidueTooltip hover={hover} segment={hoveredSegment} projection={hoveredProjection} />}
    <details className="cs-legend cs-sequence-legend">
      <summary>Sequence legend &amp; residue colors</summary>
      {legend.map(line => <p key={line}>{line}</p>)}
      <SequenceColorHelp />
    </details>
  </section>;
}
