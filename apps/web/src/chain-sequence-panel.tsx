import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { assembleChains, bindDomainAnnotations, crossMabDetails, exportChainsFasta, exportUniqueChainsFasta, fabTruncationWarnings, formatEngineeringReview, FR_PRESET_NAME, getDomainLightType, groupChainSequences, MUTATION_CATEGORIES, reviewAntibodyEngineering, variableRegionsForScheme } from '@multiab/core';
import type { AbmlMolecule, ChainSequence as Chain, ChainSequenceGroup, ChainSequenceSegment as Segment, DomainAnnotation, DomainAnnotationBinding, StructureAnnotations, VariableNumbering, VariableNumberingScheme } from '@multiab/core';
import type { SequenceTextRun } from './chain-sequence-pdf';
import { downloadBlob } from './export';
import { euHeading, euLabels, numberingHeading, numberingLabels } from './variable-numbering-controls';
import './chain-sequence-panel.css';

export type ChainView = 'all' | 'unique';
export interface ChainSequencePanelProps {
  view: ChainView;
  onViewChange: (view: ChainView) => void;
  molecule: AbmlMolecule;
  annotations?: StructureAnnotations | undefined;
  domainAnnotations?: readonly DomainAnnotation[] | undefined;
  selected?: { chain: number; index: number } | undefined;
  getFormatSvg: () => string;
  onSelect: (chain: number, index: number) => void;
  disabled?: boolean;
}
const originName = { aseq: 'Supplied ASEQ', reference: 'Reference template', framework: 'Framework template', unknown: 'Unknown sequence' };
const legend = [
  'ASEQ: supplied residues. Reference and framework templates are not molecule-specific evidence.',
  'FR (neutral): framework region. CDR (amber): complementarity-determining region. X: unknown residue, not a predicted amino acid.',
];
const deltaKey = 'Bold, underlined residues are changed. Numbering labels describe the reference scheme, not the physical position. Deletions can be inspected on the nearest residue.';
const categories = new Map(MUTATION_CATEGORIES.map(category => [category.id, category]));
const ink = (p: (typeof MUTATION_CATEGORIES)[number]) => `light-dark(${p.light}, ${p.dark})`;
export function SequenceColorHelp() {
  return <div className="cs-color-help"><strong>Residue colors</strong><ul>{MUTATION_CATEGORIES.map(category =>
    <li key={category.id}><i aria-hidden="true" style={{ backgroundColor: ink(category) }} />{category.label}</li>)}</ul><p>{deltaKey}</p></div>;
}
const variable = (s: Segment) => ['VH', 'VL', 'VHH'].includes(s.domain.type);
const constant = (s: Segment) => ['CH1', 'H', 'CH2', 'CH3', 'CL'].includes(s.domain.type);
const domainName = (s: Segment) => `${s.domain.type}${s.domain.id === undefined ? '' : `(${s.domain.id})`}${s.domain.split === undefined ? '' : ` part ${s.domain.split}`}`;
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
function changeLabel(c: Change, chain: Chain, segment: Segment) {
  const position = chain.segments.slice(0, segment.domainIndex).reduce<number | null>((n, s) => n === null || s.length === null ? null : n + s.length, c.index + 1);
  const location = !c.to ? 'residue deleted' : position === null ? 'chain position unresolved' : `chain position ${position}`;
  const signature = changeSignature(c, segment);
  if (signature) {
    const scheme = segment.eu?.coordinateSystem ?? 'EU';
    const reference = segment.eu?.reference;
    return `${signature} (${scheme}; ${categories.get(c.category)?.label}; ${c.origin}${c.presetId && c.presetId !== signature ? `; ${c.presetId}` : ''}; ${domainName(segment)}; ${location}${reference ? `; ${reference.accession}${reference.version ? ` ${reference.version}` : ''}` : ''})`;
  }
  const event = !c.to ? `deletion of ${c.from}` : c.from ? `substitution ${c.from} to ${c.to}` : `insertion of ${c.to}`;
  return `${c.junction ? 'Junction' : 'Domain'} ${event} (${domainName(segment)} residue ${c.index + 1}; ${location}; ${c.origin}${c.presetId ? `; ${c.presetId}` : ''})`;
}
const schemes = ['IMGT', 'Kabat'] as const;
type Regions = ReturnType<typeof variableRegionsForScheme>;

function projectResidues(chain: Chain, scheme: VariableNumberingScheme) {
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

function pdfRegions(regions: Regions): string {
  const ranges: string[] = [];
  for (let index = 0; index < regions.length;) {
    const region = regions[index];
    let end = index + 1;
    while (end < regions.length && regions[end] === region) end++;
    if (region) ranges.push(`${region} ${index + 1}-${end}`);
    index = end;
  }
  return ranges.join('; ');
}

function pdfRuns(segment: Segment, projection: Projection): SequenceTextRun[] {
  const sequence = segment.sequence ?? '';
  if (segment.origin === 'unknown') return [{ text: sequence }];
  const runs: SequenceTextRun[] = [];
  for (let start = 0; start < sequence.length;) {
    const category = projection.changes.get(start)?.find(change => change.to)?.category;
    const cdr = projection.regions[start]?.startsWith('CDR') ?? false;
    let end = start + 1;
    while (end < sequence.length && (projection.regions[end]?.startsWith('CDR') ?? false) === cdr &&
      projection.changes.get(end)?.find(change => change.to)?.category === category) end++;
    runs.push(category ? { text: sequence.slice(start, end), category } : { text: sequence.slice(start, end), color: cdr ? '#8a4800' : '#243744' });
    start = end;
  }
  return runs;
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
      const name = change.category === 'fr' ? FR_PRESET_NAME : change.presetId ?? signature ?? (change.junction ? 'Junction edit' : 'Residue edit');
      return <div className="cs-tooltip-change" key={i}>
        {category && <span className="cs-tooltip-category"><i aria-hidden="true" style={{ backgroundColor: ink(category) }} />{category.label}</span>}
        <strong>{name}{signature && name !== signature ? ` (${signature})` : ''}</strong>
        <span>{change.from || '—'} → {change.to || '—'} · {change.origin}{change.to ? '' : ' · deletion'}</span>
      </div>;
    })}
  </div>;
}

export function ChainSequencePanel({ molecule, annotations, domainAnnotations, view, onViewChange, selected, getFormatSvg, onSelect, disabled = false }: ChainSequencePanelProps) {
  const [verification, setVerification] = useState<{ molecule: AbmlMolecule; records: typeof domainAnnotations;
    bindings?: ReadonlyMap<number, DomainAnnotationBinding>; error?: string }>();
  useEffect(() => {
    if (!domainAnnotations?.length) return;
    let active = true;
    void bindDomainAnnotations(molecule, domainAnnotations).then(bindings => {
      if (active) setVerification({ molecule, records: domainAnnotations, bindings });
    }).catch((error: unknown) => {
      if (active) setVerification({ molecule, records: domainAnnotations, error: error instanceof Error ? error.message : 'Numbering fingerprint validation failed.' });
    });
    return () => { active = false; };
  }, [molecule, domainAnnotations]);
  const currentVerification = verification?.molecule === molecule && verification.records === domainAnnotations ? verification : undefined;
  const bindings = currentVerification?.bindings;
  const verifying = !!domainAnnotations?.length && !currentVerification;
  const chains = useMemo(() => assembleChains(molecule, bindings), [molecule, bindings]);
  const engineeringReview = useMemo(() => reviewAntibodyEngineering(molecule, annotations, chains), [molecule, annotations, chains]);
  const truncationWarnings = useMemo(() => chains.flatMap(chain => fabTruncationWarnings(molecule, chain.chainIndex)), [chains, molecule]);
  const lightWarnings = useMemo(() => {
    const warnings = new Map<string, string>();
    function compare(v: Segment | undefined, c: Segment | undefined, clChain: number, vlChain: number): void {
      if (v?.domain.type !== 'VL' || c?.domain.type !== 'CL' || v.domain.split !== undefined || c.domain.split !== undefined) return;
      const vl = getDomainLightType(v.domain);
      const cl = getDomainLightType(c.domain);
      if (vl && cl && vl !== cl) warnings.set(`${clChain}:${c.domainIndex}`,
        `Light type mismatch: ${domainName(v)} on chain ${vlChain + 1} is ${vl}, while ${domainName(c)} on chain ${clChain + 1} is ${cl}.`);
    }
    for (const chain of chains) for (const c of chain.segments) compare(chain.segments[c.domainIndex - 1], c, chain.chainIndex, chain.chainIndex);
    const crossed = crossMabDetails(molecule, annotations).filter(arm => arm.crossed);
    for (const { ch1, cl } of crossed) {
      if (crossed.filter(arm => arm.ch1.domain.id === ch1.domain.id || arm.cl.domain.id === cl.domain.id).length !== 1) continue;
      if (molecule.chains[cl.chain]?.domains[cl.index - 1]?.type !== 'VH') continue;
      compare(chains[ch1.chain]?.segments[ch1.index - 1], chains[cl.chain]?.segments[cl.index], cl.chain, ch1.chain);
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
      const vh = chain.segments[c.domainIndex - 1];
      if (c.domain.type !== 'CL' || vh?.domain.type !== 'VH' || warnings.has(`${chain.chainIndex}:${c.domainIndex}`)) continue;
      const pairedCh1 = uniquePartner(c, 'CH1');
      const pairedVl = uniquePartner(vh, 'VL');
      if (!pairedCh1 || !pairedVl || pairedCh1.chain === chain.chainIndex || pairedVl.chain !== pairedCh1.chain
          || pairedVl.segment.domainIndex + 1 !== pairedCh1.segment.domainIndex
          || uniquePartner(pairedCh1.segment, 'CL')?.segment !== c || uniquePartner(pairedVl.segment, 'VH')?.segment !== vh) continue;
      compare(pairedVl.segment, c, chain.chainIndex, pairedVl.chain);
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
  const groups = useMemo(() => groupChainSequences(chains), [chains]);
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
    if (blocked || busy || (format === 'pdf' && verifying)) return;
    setError(''); setBusy(true);
    try {
      if (format === 'fasta') downloadBlob(new Blob([unique ? exportUniqueChainsFasta(groups) : exportChainsFasta(chains)], { type: 'text/plain;charset=utf-8' }), 'multiab-chains.fasta');
      else {
        const { chainSequencePdf } = await import('./chain-sequence-pdf');
        const selections = unique ? groups.map((group, index) => ({
          chain: group.representative, name: `Unique ${index + 1}`, source: `${groupMembers(group)} / ${chainSource(group.isTemplate)}`,
        })) : chains.map(chain => ({ chain, name: `Chain ${chain.chainIndex + 1}`, source: chainSource(chain.isTemplate) }));
        const pdfChains = selections.map(({ chain, name, source }) => {
          if (chain.sequence === null) throw new Error(`The sequence for ${name} is unresolved.`);
          let offset = 0;
          const domains = chain.segments.map(segment => {
            const length = segment.sequence?.length ?? 0;
            const start = offset + 1;
            offset += length;
            const projection = projections[chain.chainIndex]![segment.domainIndex]!;
            const regions = pdfRegions(projection.regions);
            return {
              name: domainName(segment), range: length ? `Residues ${start}-${offset} / ${length} aa` : '0 aa',
              source: `${originName[segment.origin]}: ${segment.source}`,
              ...(regions ? { regions: `${scheme} regions: ${regions}` } : {}),
              notes: [...warnings(chain, segment), ...segment.changes.map(change => changeLabel(change, chain, segment)),
                ...segment.variableNumbering?.maps.flatMap(map => [numberingHeading(map), numberingLabels(map).join(' · ')]) ?? [],
                ...(segment.eu ? [euHeading(segment.eu), euLabels(segment.eu).join(' · ')] : []),
              ].filter(Boolean),
              runs: pdfRuns(segment, projection),
            };
          });
          return { name, source, sequence: chain.sequence, domains };
        });
        const notes = [...legend, 'Bold residues show substitutions or insertions; deletions are listed in domain notes.'];
        if (unique) notes.push('Domain annotations describe the first physical chain in each group.');
        const physicalChains = `${chains.length} physical ${chains.length === 1 ? 'chain' : 'chains'}`;
        const pdf = await chainSequencePdf({
          formatSvg: getFormatSvg(), formatCaption: unique ? `${physicalChains} / ${pdfChains.length} unique sequence groups` : physicalChains,
          chains: pdfChains, legend: notes,
          review: [...truncationWarnings, ...engineeringReview.map(formatEngineeringReview)],
        });
        downloadBlob(pdf, 'multiab-chains.pdf');
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Sequence export failed.'); }
    finally { setBusy(false); }
  }
  return <section className="chain-sequence-panel" aria-label="Chain sequences" onMouseOver={onMouseOver} onMouseLeave={() => setHover(null)}>
    <div className="cs-toolbar"><div>
      <div className="segmented small" role="group" aria-label="Chain sequence view">
        <button type="button" aria-pressed={!unique} onClick={() => onViewChange('all')}>All chains</button>
        <button type="button" aria-pressed={unique} onClick={() => onViewChange('unique')}>Unique</button>
      </div>
      <div className="segmented small" role="group" aria-label="Variable region numbering">
        {schemes.map(value => <button type="button" key={value} aria-pressed={scheme === value} onClick={() => setScheme(value)}>{value}</button>)}
      </div>
    </div><div><button type="button" disabled={blocked || busy} onClick={() => void download('fasta')}>Download FASTA</button>
      <button type="button" disabled={blocked || busy || verifying} onClick={() => void download('pdf')}>Download PDF</button></div></div>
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
    {currentVerification?.error && <p className="cs-warning" role="alert">{currentVerification.error}</p>}
    {unique && copied && <p className="cs-copy-status" role="status">{copied}</p>}
    {unique && groups.map((group, index) => {
      const chain = group.representative;
      const { sequence, length, chainIndex } = chain;
      const copyable = sequence && !group.isTemplate && /^[ACDEFGHIKLMNPQRSTVWY]+$/.test(sequence);
      return <section className="cs-chain cs-unique-chain" key={chainIndex} aria-label={groupHeading(group, index)}>
        <header><div><h3>{sequence ? `Unique ${index + 1}` : 'Unresolved'}</h3><span>{groupMembers(group)} · {length === null ? 'Unknown length' : `${length} aa`} · {chainSource(group.isTemplate)}</span></div>
          {copyable && <button type="button" disabled={disabled} aria-label={`Copy unique sequence ${index + 1}`} onClick={() => void copySequence(sequence, index)}>Copy sequence</button>}</header>
        {sequence ? <div className="cs-sequence"><code>{chain.segments.map(segment => <ResidueSpans key={segment.domainIndex}
          chain={chainIndex} segment={segment} projection={projections[chainIndex]![segment.domainIndex]!} />)}</code></div>
          : <p className="cs-missing">Unresolved chain sequence.</p>}
        {group.chains.flatMap(member => member.segments.flatMap(segment => warnings(member, segment).map((warning, i) =>
          <p className="cs-warning" key={`${member.chainIndex}:${segment.domainIndex}:${i}`}>{warning}</p>)))}
      </section>;
    })}
    {!unique && chains.map(chain => <section className="cs-chain" key={chain.chainIndex} aria-label={`Chain ${chain.chainIndex + 1}`}>
      <header><div><h3>Chain {chain.chainIndex + 1}</h3><span>{chain.length === null ? 'Length unknown' : `${chain.length} aa`} · {chainSource(chain.isTemplate)}</span></div></header>
      {chain.segments.map(segment => {
        const active = selected?.chain === chain.chainIndex && selected.index === segment.domainIndex;
        return <div key={segment.domainIndex} className="cs-domain" data-selected={active} ref={active ? selectedRow : undefined}>
          <button type="button" className="cs-domain-select" aria-pressed={active} aria-label={`Select ${domainName(segment)} in chain ${chain.chainIndex + 1}`}
            onClick={() => onSelect(chain.chainIndex, segment.domainIndex)}>{domainName(segment)}</button>
          <div className="cs-detail">
            {segment.sequence !== null ? <div className="cs-sequence"><code><ResidueSpans chain={chain.chainIndex} segment={segment}
              projection={projections[chain.chainIndex]![segment.domainIndex]!} /></code></div>
              : <p className="cs-missing">Sequence unavailable: {segment.source}.</p>}
            {warnings(chain, segment).map((warning, i) => <p key={i} className="cs-warning">{warning}</p>)}
          </div>
        </div>;
      })}
    </section>)}
    {hover && hoveredSegment && hoveredProjection && <ResidueTooltip hover={hover} segment={hoveredSegment} projection={hoveredProjection} />}
    <aside className="cs-legend" aria-label="Sequence legend"><strong>Legend</strong>{legend.map(l => <p key={l}>{l}</p>)}<SequenceColorHelp /></aside>
  </section>;
}
