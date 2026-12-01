import { useEffect, useMemo, useRef, useState } from 'react';
import { assembleChains, bindDomainAnnotations, crossMabDetails, hasDsFvReview, HUMAN_SUBCLASSES, canEditJunction, getJunctionEdit, exportChainsFasta, exportUniqueChainsFasta, fabTruncationWarnings, groupChainSequences, getDomainLightType, getDomainSubclass, formatEngineeringReview, reviewAntibodyEngineering } from '@multiab/core';
import type { AbmlMolecule, ChainSequenceGroup, DomainAnnotation, DomainAnnotationBinding, HumanSubclass, HumanLightType, StructureAnnotations } from '@multiab/core';
import { downloadBlob } from './export';
import { euHeading, euLabels, numberingHeading, numberingLabels } from './variable-numbering-controls';
import './chain-sequence-panel.css';

type Segment = ReturnType<typeof assembleChains>[number]['segments'][number];
type Chain = ReturnType<typeof assembleChains>[number];
type JunctionValue = { kind: 'insert' | 'substitute'; residue: string };
export type ChainView = 'all' | 'unique';
export interface ChainSequencePanelProps {
  view: ChainView;
  onViewChange: (view: ChainView) => void;
  molecule: AbmlMolecule;
  annotations?: StructureAnnotations | undefined;
  domainAnnotations?: readonly DomainAnnotation[] | undefined;
  refreshingDomain?: number | undefined;
  selected?: { chain: number; index: number } | undefined;
  getFormatSvg: () => string;
  onSelect: (chain: number, index: number) => void;
  onReplaceVariable: (chain: number, index: number, aseq: string) => void;
  onRefreshNumbering: (chain: number, index: number) => void;
  onDsFvReview: (chain: number, index: number, enabled: boolean) => void;
  onJunctionEdit: (chain: number, constantIndex: number, edit: JunctionValue | null) => void;
  onSubclass: (chain: number, subclass: HumanSubclass | null) => void;
  onLightType: (chain: number, index: number, type: HumanLightType | null) => void;
  disabled?: boolean;
}
const originName = { aseq: 'Supplied ASEQ', reference: 'Reference template', framework: 'Framework template', unknown: 'Unknown sequence' };
const legend = [
  'ASEQ: supplied residues. Reference and framework templates are not molecule-specific evidence.',
  'FR: framework region. CDR (amber): complementarity-determining region. X: unknown residue, not a predicted amino acid.',
];
const palette = {
  disulfide: { name: 'Disulfide', light: '#184F95', dark: '#3987E5' },
  fcrn: { name: 'FcRn', light: '#B54A20', dark: '#D95926' },
  effector: { name: 'Effector function', light: '#6250D6', dark: '#9085E9' },
  other: { name: 'Other residue edit', light: '#008300', dark: '#25AF38' },
} as const;
const deltaKey = 'Only changed residues are highlighted. EU numbers refer to the constant-region reference, not the chain position. Junction edits instead use the physical chain position when known.';
const ink = (p: (typeof palette)[keyof typeof palette]) => `light-dark(${p.light}, ${p.dark})`;
export function SequenceColorHelp() {
  return <div className="cs-color-help"><strong>Residue colors</strong><ul>{Object.entries(palette).map(([key,p]) =>
    <li key={key}><i aria-hidden="true" style={{ backgroundColor: ink(p) }} />{p.name}</li>)}</ul><p>{deltaKey}</p></div>;
}
const variable = (s: Segment) => ['VH', 'VL', 'VHH'].includes(s.domain.type);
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
function changeLabel(c: Change, chain: Chain, segment: Segment) {
  const position = chain.segments.slice(0, segment.domainIndex).reduce<number | null>((n, s) => n === null || s.length === null ? null : n + s.length, c.index + 1);
  if (c.eu !== null) {
    const signature = `${c.from}${c.eu}${c.to || 'del'}`;
    const reference = segment.eu?.reference;
    const location = !c.to ? 'residue deleted' : position === null ? 'chain position unresolved' : `chain position ${position}`;
    return `${signature} (EU; ${palette[c.category].name}; ${c.origin}${c.presetId && c.presetId !== signature ? `; ${c.presetId}` : ''}; ${domainName(segment)}; ${location}${reference ? `; ${reference.accession}${reference.version ? ` ${reference.version}` : ''}` : ''})`;
  }
  const event = !c.to ? `deletion of ${c.from}` : c.from ? `substitution ${c.from} to ${c.to}` : `insertion of ${c.to}`;
  const location = !c.to ? 'residue deleted' : position === null ? 'chain position unresolved' : `chain position ${position}`;
  return `${c.junction ? 'Junction' : 'Domain'} ${event} (${domainName(segment)} residue ${c.index + 1}; ${location}; ${c.origin}${c.presetId ? `; ${c.presetId}` : ''})`;
}
/** Merge domain-local annotation boundaries without making a DOM node per residue. */
function pieces(s: Segment) {
  const seq = s.sequence ?? '';
  type Run = { text: string; change?: Change };
  const groups: { name: string; runs: Run[] }[] = [];
  const changes = s.changes.filter(change => change.to).sort((a,b) => a.index - b.index);
  function group(name: string, start: number, end: number) {
    const runs: Run[] = []; let pos = start;
    for (const c of changes) {
      if (c.index < pos || c.index >= end) continue;
      if (c.index > pos) runs.push({ text: seq.slice(pos, c.index) });
      runs.push({ text: seq[c.index]!, change: c }); pos = c.index + 1;
    }
    if (pos < end) runs.push({ text: seq.slice(pos,end) });
    groups.push({ name, runs });
  }
  let start = 0;
  for (const r of s.regions) {
    if (r.start > start) group('', start, r.start);
    group(r.name, r.start, r.end); start = r.end;
  }
  if (start < seq.length) group('', start, seq.length);
  return groups;
}
function commonChoice<T extends string>(choices: (T | null)[]): T | '' | 'mixed' {
  return choices.every(v => v === choices[0]) ? (choices[0] ?? '') : 'mixed';
}
function Replacement({ segment, disabled, save }: { segment: Segment; disabled: boolean; save: (s: string) => void }) {
  const initial = segment.origin === 'aseq' ? segment.sequence ?? '' : '';
  const [text, setText] = useState(initial);
  const clean = text.replace(/\s/g, '').toUpperCase();
  const invalid = /[^ACDEFGHIKLMNPQRSTVWYX]/.test(clean);
  return <form className="cs-replacement" onSubmit={e => { e.preventDefault(); if (!disabled && clean && !invalid && clean !== initial) save(clean); }}>
    <label>Replacement variable ASEQ<textarea rows={2} value={text} spellCheck={false} disabled={disabled}
      placeholder="Enter amino acid letters" aria-invalid={invalid} onChange={e => setText(e.target.value)} /></label>
    {invalid && <span role="alert">Use the 20 standard amino acid letters or X, without a FASTA header.</span>}
    <button type="submit" disabled={disabled || !clean || invalid || clean === initial}>Apply ASEQ</button>
  </form>;
}

function JunctionControls({ chain, constant, neighbor, molecule, disabled, save, selectNeighbor }: {
  chain: Chain; constant: Segment; neighbor: Segment | undefined; molecule: AbmlMolecule; disabled: boolean;
  save: (v: JunctionValue | null) => void; selectNeighbor: () => void;
}) {
  const current = getJunctionEdit(constant.domain);
  const [kind, setKind] = useState<JunctionValue['kind']>(current?.kind ?? 'substitute');
  const [residue, setResidue] = useState(current?.residue ?? 'S');
  const valid = /^[ACDEFGHIKLMNPQRSTVWY]$/.test(residue);
  const allowed = canEditJunction(molecule, chain.chainIndex, constant.domainIndex);
  const unchanged = current?.kind === kind && current.residue === residue;
  const boundary = constant.changes.find(c => c.junction);
  const first = boundary ? (boundary.from || constant.sequence?.[1]) : constant.sequence?.[0];
  const blocked = disabled || !allowed || !valid || unchanged || (kind === 'substitute' && residue === first);
  return <fieldset className="cs-junction"><legend>Variable–constant junction</legend>
    <p>Chain {chain.chainIndex + 1}: {neighbor ? domainName(neighbor) : 'No preceding domain'} → {domainName(constant)}. Target: first residue of {domainName(constant)}{first ? ` (${first} before editing)` : ''}.</p>
    {neighbor && <button className="link" type="button" onClick={selectNeighbor}>Select other junction domain</button>}
    {!allowed && <p className="cs-missing">This boundary cannot be edited. Check its adjacency, the constant sequence source and any warnings.</p>}
    <div className="cs-junction-fields"><label>Junction operation<select value={kind} disabled={disabled || !allowed}
      onChange={e => setKind(e.target.value as JunctionValue['kind'])}><option value="substitute">Replace first constant residue (same length)</option><option value="insert">Insert before first constant residue (+1 aa)</option></select></label>
    <label>Junction residue<input value={residue} autoCapitalize="characters" autoComplete="off" spellCheck={false} disabled={disabled || !allowed}
      aria-invalid={!valid} onChange={e => setResidue(e.target.value.toUpperCase())} /></label></div>
    {!valid && <p className="cs-warning">Enter exactly one standard amino acid letter; X is not allowed.</p>}
    <div className="cs-junction-actions"><button type="button" disabled={blocked} onClick={() => save({ kind, residue })}>Apply junction edit</button>
    <button type="button" disabled={disabled || !current} onClick={() => save(null)}>Reset junction edit</button></div>
  </fieldset>;
}

export function ChainSequencePanel({ molecule, annotations, domainAnnotations, refreshingDomain, view, onViewChange, selected, getFormatSvg, onSelect, onReplaceVariable, onRefreshNumbering, onDsFvReview, onSubclass, onLightType, onJunctionEdit, disabled = false }: ChainSequencePanelProps) {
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
  const engineeringReview = useMemo(() => disabled ? [] : reviewAntibodyEngineering(molecule, annotations, chains), [disabled, molecule, annotations, chains]);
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
            return {
              name: domainName(segment), range: length ? `Residues ${start}-${offset} / ${length} aa` : '0 aa',
              source: `${originName[segment.origin]}: ${segment.source}`,
              regions: segment.regions.map(region => `${region.name} ${region.start + 1}-${region.end}`).join('; '),
              notes: [...segment.mutationWarnings, ...segment.changes.map(change => changeLabel(change, chain, segment)), lightWarnings.get(`${chain.chainIndex}:${segment.domainIndex}`),
                ...segment.numbering?.warnings ?? [], ...segment.variableNumbering?.maps.flatMap(map => [numberingHeading(map), numberingLabels(map).join(' · ')]) ?? [],
                ...(segment.eu ? [euHeading(segment.eu), euLabels(segment.eu).join(' · ')] : []),
              ].filter((note): note is string => !!note),
              runs: pieces(segment).flatMap(piece => piece.runs.map(run => ({ text: run.text,
                color: run.change ? palette[run.change.category].light : piece.name.startsWith('CDR') ? '#8a4800' : '#243744', bold: Boolean(run.change) }))),
            };
          });
          return { name, source, sequence: chain.sequence, domains };
        });
        const notes = [...legend, deltaKey];
        if (unique) notes.push('Domain annotations describe the first physical chain in each group.');
        const physicalChains = `${chains.length} physical ${chains.length === 1 ? 'chain' : 'chains'}`;
        const pdf = await chainSequencePdf({
          formatSvg: getFormatSvg(), formatCaption: unique ? `${physicalChains} / ${pdfChains.length} unique sequence groups` : physicalChains,
          chains: pdfChains, legend: notes, swatches: Object.values(palette).map(p => ({ text: p.name, color: p.light })),
          review: [...truncationWarnings, ...engineeringReview.map(formatEngineeringReview)],
        });
        downloadBlob(pdf, 'multiab-chains.pdf');
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Sequence export failed.'); }
    finally { setBusy(false); }
  }
  return <section className="chain-sequence-panel" aria-label="Chain sequences">
    <div className="cs-toolbar"><div className="segmented small" role="group" aria-label="Chain sequence view">
      <button type="button" aria-pressed={!unique} onClick={() => onViewChange('all')}>All chains</button>
      <button type="button" aria-pressed={unique} onClick={() => onViewChange('unique')}>Unique</button>
    </div><div><button type="button" disabled={blocked || busy} onClick={() => void download('fasta')}>Download FASTA</button>
      <button type="button" disabled={blocked || busy || verifying} onClick={() => void download('pdf')}>Download PDF</button></div></div>
    {!chains.length && <p>Add a chain to see its sequence.</p>}
    {disabled && <p className="cs-warning">Fix the AbML draft to edit or export these sequences.</p>}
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
      const { sequence } = group.representative;
      const copyable = sequence && !group.isTemplate && /^[ACDEFGHIKLMNPQRSTVWY]+$/.test(sequence);
      return <section className="cs-chain cs-unique-chain" key={group.representative.chainIndex} aria-label={groupHeading(group, index)}>
        <header><div><h3>{sequence ? `Unique ${index + 1}` : 'Unresolved'}</h3><span>{groupMembers(group)} · {group.representative.length ?? 'Unknown length'}{group.representative.length === null ? '' : ' aa'} · {group.isTemplate ? 'Template assembly' : 'Supplied sequence'}</span></div>
          {copyable && <button type="button" disabled={disabled} aria-label={`Copy unique sequence ${index + 1}`} onClick={() => void copySequence(sequence, index)}>Copy sequence</button>}</header>
        {sequence ? <div className="cs-sequence"><code>{sequence}</code></div> : <p className="cs-missing">Unresolved chain sequence.</p>}
      </section>;
    })}
    {!unique && chains.map(c => {
      const heavy = c.segments.filter(s => ['H', 'CH1', 'CH2', 'CH3'].includes(s.domain.type));
      const subclass = commonChoice(heavy.map(s => getDomainSubclass(s.domain)));
      return <section className="cs-chain" key={c.chainIndex} aria-label={`Chain ${c.chainIndex + 1}`}>
        <header><div><h3>Chain {c.chainIndex + 1}</h3><span>{c.length === null ? 'Length unknown' : `${c.length} aa`} · {c.isTemplate ? 'Template assembly' : 'Supplied sequence'}</span></div>
          <div className="cs-choices">{!!heavy.length && <label>Subclass<select disabled={disabled} value={subclass} onChange={e => onSubclass(c.chainIndex, (e.target.value || null) as HumanSubclass | null)}>
            <option value="">Default example (IgG1)</option>{subclass === 'mixed' && <option value="mixed" disabled>Mixed</option>}{HUMAN_SUBCLASSES.map(value => <option key={value}>{value}</option>)}</select></label>}
          </div></header>
        {c.segments.map(s => {
          const warning = lightWarnings.get(`${c.chainIndex}:${s.domainIndex}`);
          const active = selected?.chain === c.chainIndex && selected.index === s.domainIndex;
          const isConstant = (d?: Segment) => d?.domain.type === 'CL' || d?.domain.type === 'CH1';
          const isVariableNeighbor = (d?: Segment) => d?.domain.type === 'VL' || d?.domain.type === 'VH';
          const target = !active ? undefined : isConstant(s) ? s : isVariableNeighbor(s) ? c.segments[s.domainIndex + 1] : undefined;
          const neighbor = target && c.segments[target.domainIndex - 1];
          return <div key={s.domainIndex} className="cs-domain" data-selected={active} ref={active ? selectedRow : undefined}>
            <button type="button" className="cs-domain-select" aria-pressed={active} aria-label={`Select ${domainName(s)} in chain ${c.chainIndex + 1}`} onClick={() => onSelect(c.chainIndex, s.domainIndex)}>{domainName(s)}</button>
            <div className="cs-detail"><p className="cs-source"><strong>{originName[s.origin]}</strong> · {s.source} · {s.length === null ? 'Length unknown' : `${s.length} aa`}
              {s.sourceUrl && /^https:\/\//.test(s.sourceUrl) && <> · <a href={s.sourceUrl} target="_blank" rel="noreferrer">{s.sourceUrl.includes('uniprot.org/') ? `UniProt ${s.accession ?? 'entry'}` : 'View reference'}</a></>}</p>
              {(s.domain.type === 'VL' || s.domain.type === 'CL') && <label className="cs-light-type">{domainName(s)} type<select
                aria-label={`${domainName(s)} type in chain ${c.chainIndex + 1}`} disabled={disabled} value={getDomainLightType(s.domain) ?? ''}
                onChange={e => onLightType(c.chainIndex, s.domainIndex, (e.target.value || null) as HumanLightType | null)}>
                <option value="">{s.origin === 'aseq' ? 'Unspecified' : 'Unspecified (kappa example)'}</option><option value="kappa">Kappa</option><option value="lambda">Lambda</option>
              </select></label>}
              {s.sequence !== null ? <div className="cs-sequence">{pieces(s).map((p,i) => <span key={i} className={p.name ? 'cs-region' : undefined} data-cdr={p.name.startsWith('CDR')}>
                {p.name && <small>{p.name}</small>}<code>{p.runs.map((run,j) => run.change ? <strong key={j} className="cs-residue-change" data-category={run.change.category} style={{ color: ink(palette[run.change.category]) }} title={changeLabel(run.change,c,s)}>{run.text}</strong> : run.text)}</code></span>)}</div> : <p className="cs-missing">Sequence unavailable; no residues assumed.</p>}
              {!!s.changes.length && <p className="cs-mutation-notes">{s.changes.map(change => changeLabel(change,c,s)).join(' · ')}</p>}
              {warning && <p className="cs-warning" role="status">{warning}</p>}
              {s.mutationWarnings.map((msg,i) => <p key={i} className="cs-warning">{msg}</p>)}
              {s.numbering?.warnings.map((message, index) => <p key={index} className="cs-warning">{message}</p>)}
              {s.eu && <details className="cs-junction cs-numbering"><summary>{euHeading(s.eu)}</summary>
                <ul>{euLabels(s.eu).map((label, index) => <li key={index}>{label}</li>)}</ul>
              </details>}
              {s.variableNumbering?.maps.map(map => <details className="cs-junction cs-numbering" key={map.scheme}>
                <summary>{numberingHeading(map)}</summary>
                <ul>{numberingLabels(map).map(label => <li key={label}>{label}</li>)}</ul>
              </details>)}
              {active && variable(s) && s.domain.split !== undefined && <p className="cs-missing">Split parts share one ASEQ. Edit the full record in the inspector.</p>}
              {active && variable(s) && s.domain.split === undefined && <Replacement key={`${s.origin}:${s.sequence ?? ''}`} segment={s} disabled={disabled} save={value => onReplaceVariable(c.chainIndex, s.domainIndex, value)} />}
              {s.numbering && (s.origin === 'aseq' || s.numbering.status === 'stale') && <div className="cs-numbering-actions" data-status={verifying ? 'checking' : s.numbering.status}>
                <span role="status">{verifying ? 'Checking numbering fingerprint…' : {
                  valid: 'Numbering verified against ASEQ', stale: 'Numbering stale', unavailable: 'Numbering unavailable',
                  'not-annotated': 'Not annotated',
                }[s.numbering.status]}</span>{s.origin === 'aseq' && s.numbering.status !== 'valid' && <button type="button"
                  disabled={disabled || verifying || refreshingDomain !== undefined} onClick={() => onRefreshNumbering(c.chainIndex, s.domainIndex)}>
                  {refreshingDomain === s.domain.id && refreshingDomain !== undefined ? 'Annotating…' : s.numbering.status === 'not-annotated' ? 'Annotate domain' : 'Re-annotate'}</button>}
              </div>}
              {active && s.domain.type === 'VH' && s.domain.split === undefined && <label className="cs-light-type"><input
                type="checkbox" checked={hasDsFvReview(s.domain)} disabled={disabled}
                onChange={e => onDsFvReview(c.chainIndex, s.domainIndex, e.target.checked)} />Review dsFv Kabat VH44 / VL100</label>}
              {target && isConstant(target) && (isVariableNeighbor(neighbor) || getJunctionEdit(target.domain)) &&
                <JunctionControls key={`${target.domainIndex}:${JSON.stringify(getJunctionEdit(target.domain))}`} chain={c} constant={target} neighbor={neighbor} molecule={molecule}
                  disabled={disabled} save={value => onJunctionEdit(c.chainIndex, target.domainIndex, value)}
                  selectNeighbor={() => onSelect(c.chainIndex, s === target ? target.domainIndex - 1 : target.domainIndex)} />}
            </div>
          </div>;
        })}
      </section>;
    })}
    <aside className="cs-legend" aria-label="Sequence legend"><strong>Legend</strong>{legend.map(l => <p key={l}>{l}</p>)}<SequenceColorHelp /></aside>
  </section>;
}
