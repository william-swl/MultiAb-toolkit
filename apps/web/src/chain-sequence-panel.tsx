import { useEffect, useMemo, useRef, useState } from 'react';
import { assembleChains, canEditJunction, getJunctionEdit, exportChainsFasta, getDomainLightType, getDomainSubclass } from '@multiab/core';
import type { AbmlMolecule } from '@multiab/core';
import { downloadBlob } from './export';
import './chain-sequence-panel.css';

type Segment = ReturnType<typeof assembleChains>[number]['segments'][number];
type Chain = ReturnType<typeof assembleChains>[number];
type JunctionValue = { kind: 'insert' | 'substitute'; residue: string };
type Subclass = 'IgG1' | 'IgG4' | null;
type LightType = 'kappa' | 'lambda' | null;
export interface ChainSequencePanelProps {
  molecule: AbmlMolecule;
  selected?: { chain: number; index: number } | undefined;
  onSelect: (chain: number, index: number) => void;
  onReplaceVariable: (chain: number, index: number, aseq: string) => void;
  onJunctionEdit: (chain: number, constantIndex: number, edit: JunctionValue | null) => void;
  onSubclass: (chain: number, subclass: Subclass) => void;
  onLightType: (chain: number, type: LightType) => void;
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
const chainHeading = (c: Chain) => `Chain ${c.chainIndex + 1} / ${c.length === null ? 'Length unknown' : `${c.length} aa`} / ${c.isTemplate ? 'Template assembly' : 'Supplied sequence'}`;
type Change = Segment['changes'][number];
function changeLabel(c: Change, chain: Chain, segment: Segment) {
  if (c.eu !== null) return `${c.from}${c.eu}${c.to} (EU; ${palette[c.category].name}; ${c.origin}${c.presetId ? `; ${c.presetId}` : ''})`;
  const position = chain.segments.slice(0, segment.domainIndex).reduce<number | null>((n, s) => n === null || s.length === null ? null : n + s.length, c.index + 1);
  return `${c.junction ? 'Junction' : 'Domain'} ${c.from ? `substitution ${c.from} to ${c.to}` : `insertion of ${c.to}`} (${domainName(segment)} residue ${c.index + 1}; ${position === null ? 'chain position unresolved' : `chain position ${position}`}; ${c.origin})`;
}
/** Merge domain-local annotation boundaries without making a DOM node per residue. */
function pieces(s: Segment) {
  const seq = s.sequence ?? '';
  type Run = { text: string; change?: Change };
  const groups: { name: string; runs: Run[] }[] = [];
  const changes = [...s.changes].sort((a,b) => a.index - b.index);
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

export function ChainSequencePanel({ molecule, selected, onSelect, onReplaceVariable, onSubclass, onLightType, onJunctionEdit, disabled = false }: ChainSequencePanelProps) {
  const chains = useMemo(() => assembleChains(molecule), [molecule]);
  const selectedRow = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { selectedRow.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [selected?.chain, selected?.index]);
  const unresolved = chains.flatMap(c => c.segments.filter(s => s.sequence === null).map(s => `chain ${c.chainIndex + 1}, ${domainName(s)}`));
  const blocked = disabled || !chains.length || unresolved.length > 0 || chains.some(c => c.sequence === null);
  async function download(format: 'pdf' | 'fasta') {
    if (blocked || busy) return;
    setError(''); setBusy(true);
    try {
      if (format === 'fasta') downloadBlob(new Blob([exportChainsFasta(chains)], { type: 'text/plain;charset=utf-8' }), 'multiab-chains.fasta');
      else {
        const { chainSequencePdf } = await import('./chain-sequence-pdf');
        downloadBlob(chainSequencePdf(chains.map(c => ({ heading: chainHeading(c), domains: c.segments.map(s => ({
          heading: `${domainName(s)} / ${s.length} aa`, source: `${originName[s.origin]}: ${s.source}`,
          regions: s.regions.map(r => `${r.name} ${r.start + 1}-${r.end}`).join('; '),
          notes: [...s.mutationWarnings, ...s.changes.map(change => changeLabel(change,c,s))],
          runs: pieces(s).flatMap(p => p.runs.map(run => ({ text: run.text,
            color: run.change ? palette[run.change.category].light : p.name.startsWith('CDR') ? '#8a4800' : '#243744', bold: Boolean(run.change) }))),
        })) })), [...legend, deltaKey], Object.values(palette).map(p => ({ text: p.name, color: p.light }))), 'multiab-chains.pdf');
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Sequence export failed.'); }
    finally { setBusy(false); }
  }
  return <section className="chain-sequence-panel" aria-label="Chain sequences">
    <div className="cs-toolbar"><p>Chains in N-to-C order</p><div><button type="button" disabled={blocked || busy} onClick={() => void download('fasta')}>Download FASTA</button>
      <button type="button" disabled={blocked || busy} onClick={() => void download('pdf')}>Download PDF</button></div></div>
    {!chains.length && <p>Add a chain to see its sequence.</p>}
    {disabled && <p className="cs-warning">Fix the AbML draft to edit or export these sequences.</p>}
    {!!unresolved.length && <p className="cs-warning">Export blocked: unresolved length or sequence for {unresolved.join('; ')}. Choose the relevant subclass or light type, supply an ASEQ, or resolve the domain’s LENGTH.</p>}
    {error && <p className="cs-warning" role="alert">{error}</p>}
    {chains.map(c => {
      const heavy = c.segments.filter(s => ['H', 'CH1', 'CH2', 'CH3'].includes(s.domain.type));
      const light = c.segments.filter(s => ['VL', 'CL'].includes(s.domain.type));
      const subclass = commonChoice(heavy.map(s => getDomainSubclass(s.domain)));
      const lightType = commonChoice(light.map(s => getDomainLightType(s.domain)));
      return <section className="cs-chain" key={c.chainIndex} aria-label={`Chain ${c.chainIndex + 1}`}>
        <header><div><h3>Chain {c.chainIndex + 1}</h3><span>{c.length === null ? 'Length unknown' : `${c.length} aa`} · {c.isTemplate ? 'Template assembly' : 'Supplied sequence'}</span></div>
          <div className="cs-choices">{!!heavy.length && <label>Subclass<select disabled={disabled} value={subclass} onChange={e => onSubclass(c.chainIndex, (e.target.value || null) as Subclass)}>
            <option value="">Not specified</option>{subclass === 'mixed' && <option value="mixed" disabled>Mixed</option>}<option>IgG1</option><option>IgG4</option></select></label>}
          {!!light.length && <label>Light type<select disabled={disabled} value={lightType} onChange={e => onLightType(c.chainIndex, (e.target.value || null) as LightType)}>
            <option value="">Not specified</option>{lightType === 'mixed' && <option value="mixed" disabled>Mixed</option>}<option value="kappa">Kappa</option><option value="lambda">Lambda</option></select></label>}</div></header>
        {c.segments.map(s => {
          const active = selected?.chain === c.chainIndex && selected.index === s.domainIndex;
          const isConstant = (d?: Segment) => d?.domain.type === 'CL' || d?.domain.type === 'CH1';
          const isVariableNeighbor = (d?: Segment) => d?.domain.type === 'VL' || d?.domain.type === 'VH';
          const target = !active ? undefined : isConstant(s) ? s : isVariableNeighbor(s) ? c.segments[s.domainIndex + 1] : undefined;
          const neighbor = target && c.segments[target.domainIndex - 1];
          return <div key={s.domainIndex} className="cs-domain" data-selected={active} ref={active ? selectedRow : undefined}>
            <button type="button" className="cs-domain-select" aria-pressed={active} aria-label={`Select ${domainName(s)} in chain ${c.chainIndex + 1}`} onClick={() => onSelect(c.chainIndex, s.domainIndex)}>{domainName(s)}</button>
            <div className="cs-detail"><p className="cs-source"><strong>{originName[s.origin]}</strong> · {s.source} · {s.length === null ? 'Length unknown' : `${s.length} aa`}
              {s.sourceUrl && /^https:\/\//.test(s.sourceUrl) && <> · <a href={s.sourceUrl} target="_blank" rel="noreferrer">{s.sourceUrl.includes('uniprot.org/') ? `UniProt ${s.accession ?? 'entry'}` : 'View reference'}</a></>}</p>
              {s.sequence !== null ? <div className="cs-sequence">{pieces(s).map((p,i) => <span key={i} className={p.name ? 'cs-region' : undefined} data-cdr={p.name.startsWith('CDR')}>
                {p.name && <small>{p.name}</small>}<code>{p.runs.map((run,j) => run.change ? <strong key={j} className="cs-residue-change" data-category={run.change.category} style={{ color: ink(palette[run.change.category]) }} title={changeLabel(run.change,c,s)}>{run.text}</strong> : run.text)}</code></span>)}</div> : <p className="cs-missing">Sequence unavailable; no residues assumed.</p>}
              {!!s.changes.length && <p className="cs-mutation-notes">{s.changes.map(change => changeLabel(change,c,s)).join(' · ')}</p>}
              {s.mutationWarnings.map((msg,i) => <p key={i} className="cs-warning">{msg}</p>)}
              {active && variable(s) && s.domain.split !== undefined && <p className="cs-missing">Split parts share one ASEQ. Edit the full record in the inspector.</p>}
              {active && variable(s) && s.domain.split === undefined && <Replacement key={`${s.origin}:${s.sequence ?? ''}`} segment={s} disabled={disabled} save={value => onReplaceVariable(c.chainIndex, s.domainIndex, value)} />}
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
