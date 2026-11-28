import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import {
  ABML_COMMENT_KEYS, ABML_DOMAIN_TYPES, ABML_LIBRARY, ABML_MODIFIERS, ABML_PRESETS,
  NEW_SPAN, autoPairAbml, clearAbmlSplit, copyAbmlChain, createAbmlDomain, deleteAbmlDomain, hasAbmlPreset, isIsolatedAbmlSplit,
  layoutAbml, newAbmlComment, numberAbmlForEditing, renderAbmlSvg, serializeAbml,
  setAbmlPair, setAbmlPreset, summarizeAbml, updateAbmlDomainGroup, updateAbmlDomains,
} from '@multiab/core';
import type { AbmlComment, AbmlDomain, AbmlDomainType, AbmlMolecule, AbmlPreset, AbmlSequenceKind, DiagramNode } from '@multiab/core';
import { assess, loadHistory, pinLayout, record, relaxPins, STORAGE_KEY, travel } from './editor-state';
import type { EditorSnapshot, Offset } from './editor-state';
import { exportDiagram } from './export';

interface Drag { readonly pointer: number; readonly key?: string; readonly origin: Offset; readonly start: Offset; readonly scale: number }
const ZERO = { x: 0, y: 0 };
const TYPING_INTERVAL = 750;
const clampZoom = (value: number) => Math.max(.15, Math.min(5, value));
const FORMATS = ['svg', 'png', 'pdf'] as const;
const PANELS = ['Labels', 'Comments', 'Glycans'] as const;

interface EditorProps {
  batch?: { id: string; snapshot: EditorSnapshot; onSave: (snapshot: EditorSnapshot) => void; onCancel: () => void };
  onBatch?: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export function Editor({ batch, onBatch, theme, onToggleTheme }: EditorProps) {
  const [history, setHistory] = useState(() => batch ? { past: [], present: batch.snapshot, future: [] } : loadHistory());
  const { text, validText, pins } = history.present;
  const [selected, setSelected] = useState<string>();
  const [type, setType] = useState<AbmlDomainType>('VHH');
  const [display, setDisplay] = useState({ Labels: true, Comments: true, Glycans: true });
  const [{ zoom, pan }, setView] = useState({ zoom: 1, pan: ZERO });
  const lastTyping = useRef<number | undefined>(undefined);
  const [dragging, setDragging] = useState<{ key: string; offset: Offset }>();
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [partner, setPartner] = useState('');
  const [bonds, setBonds] = useState('0');
  const [commentKey, setCommentKey] = useState<AbmlComment['key']>('NOTE');
  const [commentValue, setCommentValue] = useState('');
  const drag = useRef<Drag | undefined>(undefined);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!batch) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(history.present)); } catch { /* Storage can be unavailable. */ }
    }
  }, [batch, history.present]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    function wheel(event: WheelEvent) {
      if (!viewport || !event.deltaY || drag.current || !viewport.querySelector('svg')) return;
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const cursor = { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
      setView((prior) => {
        const nextZoom = clampZoom(prior.zoom * Math.exp(-pixels * .002));
        if (nextZoom === prior.zoom) return prior;
        const scale = nextZoom / prior.zoom;
        return { zoom: nextZoom, pan: { x: cursor.x + (prior.pan.x - cursor.x) * scale, y: cursor.y + (prior.pan.y - cursor.y) * scale } };
      });
    }
    viewport.addEventListener('wheel', wheel, { passive: false });
    return () => viewport.removeEventListener('wheel', wheel);
  }, []);

  const current = useMemo(() => assess(text), [text]);
  const hasErrors = current.diagnostics.some(({ severity }) => severity === 'error');
  const displayModel = useMemo(() => assess(validText).molecule, [validText]);
  const summary = useMemo(() => summarizeAbml(displayModel), [displayModel]);
  const automatic = useMemo(() => layoutAbml(displayModel), [displayModel]);
  const frame = useMemo(() => pinLayout(automatic, dragging ? { ...pins, [dragging.key]: dragging.offset } : pins), [automatic, dragging, pins]);
  const active = frame.nodes.find(({ key }) => key === selected);
  const options = { theme, labels: display.Labels, comments: display.Comments, glycans: display.Glycans, layout: frame, ...(selected === undefined ? {} : { selected }) };
  const svg = renderAbmlSvg(displayModel, options);
  const canEdit = !hasErrors;

  function commitText(value: string, retainPins = false, typing = false) {
    const now = performance.now();
    const merge = typing && lastTyping.current !== undefined && now - lastTyping.current <= TYPING_INTERVAL;
    lastTyping.current = typing ? now : undefined;
    const result = assess(value);
    const valid = !result.diagnostics.some(({ severity }) => severity === 'error');
    setHistory((prior) => record(prior, { text: value, validText: valid ? value : prior.present.validText, pins: retainPins || !valid ? prior.present.pins : {} }, merge));
  }

  function edit(change: (molecule: AbmlMolecule) => AbmlMolecule, retainPins = true): boolean {
    if (!canEdit) return false;
    try {
      const value = serializeAbml(change(current.molecule));
      const issue = assess(value).diagnostics.find(({ severity }) => severity === 'error');
      if (issue) { setNotice(issue.message); return false; }
      commitText(value, retainPins);
      setNotice('');
      return true;
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not update the diagram.'); return false; }
  }

  function editSelected(update: (domain: AbmlDomain) => AbmlDomain, wholeSplit = false) {
    if (!active) return;
    edit((molecule) => wholeSplit
      ? updateAbmlDomainGroup(molecule, active, update)
      : updateAbmlDomains(molecule, (domain, address) => address.chain === active.chain && address.index === active.index ? update(domain) : domain));
  }

  function insert(position: 'before' | 'after' | 'chain' | 'split') {
    if (position === 'chain') {
      edit((molecule) => ({ ...molecule, chains: [...molecule.chains, { domains: [createAbmlDomain(type)], span: NEW_SPAN }] }), false);
      return;
    }
    if (!active) return;
    edit((raw) => {
      const molecule = position === 'split' ? numberAbmlForEditing(raw) : raw;
      return { ...molecule, chains: molecule.chains.map((chain, ci) => ci !== active.chain ? chain : {
        ...chain, domains: chain.domains.flatMap((domain, index) => index !== active.index ? [domain] :
          position === 'split' && domain.split === undefined
            ? [{ ...domain, split: 1 }, createAbmlDomain('X'), { ...domain, split: 2, partners: [], disulfides: [], commentGroups: [], modifiers: [] }]
            : position === 'before' ? [createAbmlDomain(type), domain] : [domain, createAbmlDomain(type)]),
      }) };
    }, false);
    if (position === 'before') setSelected(`c${active.chain}d${active.index + 1}`);
  }

  function applyPreset(preset: AbmlPreset, scope: 'all' | 'selected') {
    if (scope === 'selected' && active?.domain.type !== preset.domain) return;
    const targets = frame.nodes.filter((node) => node.domain.type === preset.domain && (scope === 'selected' ? node.key === active?.key : node.role === 'fc'));
    if (!targets.length) { setNotice('No matching Fc domain. Select the target domain first.'); return; }
    const keys = new Set(targets.map(({ key }) => key));
    const enabled = !targets.every(({ domain }) => hasAbmlPreset(domain, preset));
    edit((molecule) => updateAbmlDomains(molecule, (domain, { chain, index }) => keys.has(`c${chain}d${index}`) ? setAbmlPreset(domain, preset, enabled) : domain));
  }

  function setSequence(kind: AbmlSequenceKind, value: string): boolean {
    if (!active) return false;
    const residues = value.replace(/\s/g, '').toUpperCase();
    const currentValue = current.molecule.sequences.find((item) => item.id === active.domain.id && item.kind === kind)?.value ?? '';
    if (currentValue === residues) return true;
    if (!/^[A-Z]*$/.test(residues)) { setNotice('Sequence records accept letters only.'); return false; }
    return edit((raw) => {
      const molecule = numberAbmlForEditing(raw);
      const id = molecule.chains[active.chain]?.domains[active.index]?.id;
      if (id === undefined) return molecule;
      const sequences = molecule.sequences.filter((item) => item.id !== id || item.kind !== kind);
      if (residues) sequences.push({ id, kind, value: residues, span: NEW_SPAN });
      return { ...molecule, sequences };
    });
  }

  function pair(remove = false) {
    if (!active) return;
    edit((raw) => {
      const molecule = numberAbmlForEditing(raw);
      const id = molecule.chains[active.chain]?.domains[active.index]?.id;
      const target = frame.nodes.find(({ key }) => key === partner);
      const peer = target ? molecule.chains[target.chain]?.domains[target.index]?.id : undefined;
      const count = Number(bonds);
      if (id === undefined || peer === undefined || !Number.isSafeInteger(count) || count < 0) return raw;
      return setAbmlPair(molecule, id, peer, remove ? null : count);
    });
  }

  function undo(direction: 'undo' | 'redo') {
    lastTyping.current = undefined;
    setHistory((value) => travel(value, direction));
    setSelected(undefined);
    setPartner('');
  }

  function fit() {
    const target = viewportRef.current;
    if (!target) return;
    setView({ pan: ZERO, zoom: clampZoom(Math.min(1, (target.clientWidth - 32) / frame.width, (target.clientHeight - 32) / frame.height)) });
  }

  function setPan(pan: Offset) {
    setView((prior) => ({ ...prior, pan }));
  }

  function zoomBy(factor: number) {
    setView((prior) => ({ ...prior, zoom: clampZoom(prior.zoom * factor) }));
  }

  function updatePins(next: typeof pins) {
    lastTyping.current = undefined;
    setHistory((prior) => record(prior, { ...prior.present, pins: next }));
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    const target = event.target instanceof Element ? event.target.closest<SVGGElement>('[data-node]') : null;
    const key = target?.dataset.node;
    if (key) { setSelected(key); setPartner(''); }
    if (event.detail && event.detail > 1) return;
    const displayedSvg = event.currentTarget.querySelector('svg');
    const scale = displayedSvg ? displayedSvg.getBoundingClientRect().width / Number(displayedSvg.getAttribute('width')) : zoom;
    drag.current = { pointer: event.pointerId, ...(key && canEdit ? { key } : {}), origin: key && canEdit ? pins[key] ?? ZERO : pan, start: { x: event.clientX, y: event.clientY }, scale: scale || 1 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const currentDrag = drag.current;
    if (!currentDrag || event.pointerId !== currentDrag.pointer) return;
    const { key, origin, start, scale } = currentDrag;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (key) setDragging({ key, offset: { x: origin.x + dx / scale, y: origin.y + dy / scale } });
    else setPan({ x: origin.x + dx, y: origin.y + dy });
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>) {
    const data = drag.current;
    if (data?.key && dragging && Math.hypot(event.clientX - data.start.x, event.clientY - data.start.y) > 3) updatePins({ ...pins, [dragging.key]: dragging.offset });
    drag.current = undefined;
    setDragging(undefined);
  }

  function unpin(key: string) {
    if (!(key in pins)) return;
    const next = { ...pins };
    delete next[key];
    updatePins(next);
  }

  async function download(format: (typeof FORMATS)[number]) {
    try {
      if (!displayModel.chains.length) return;
      const { selected: _, ...withoutSelection } = options;
      await exportDiagram(renderAbmlSvg(displayModel, { ...withoutSelection, ...(format === 'svg' ? { metadata: validText } : {}) }), format);
      setNotice(format === 'pdf' ? 'Choose Save as PDF in the print dialog.' : `${format.toUpperCase()} export started.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Export failed.'); }
  }

  const presets = ABML_PRESETS.filter((preset) => preset.domain === active?.domain.type || preset.scope === 'fc');
  const expressionMatches = ABML_LIBRARY.filter(({ title, id }) => `${title} ${id}`.toLowerCase().includes(query.toLowerCase()));
  const previewStyle = { width: `${frame.width * zoom}px`, transform: `translate(${pan.x}px, ${pan.y}px)` };
  const chosen = active?.domain;

  return <div className="app" data-theme={theme} onKeyDown={(event) => {
    if ((!event.metaKey && !event.ctrlKey) || event.altKey) return;
    const target = event.target;
    if (target !== sourceRef.current && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    const key = event.key.toLowerCase();
    if (key === 'z' || (event.ctrlKey && key === 'y')) {
      event.preventDefault();
      undo(key === 'y' || event.shiftKey ? 'redo' : 'undo');
    }
  }}>
    <header className="topbar">
      <div className="brand"><span className="brand-mark" aria-hidden="true">Y</span><div><h1>MultiAb Toolkit</h1><p>Antibody structure editor</p></div></div>
      <div className="toolbar">{batch ? <><span>{batch.id}</span><button onClick={batch.onCancel}>Cancel row edit</button><button onClick={() => batch.onSave(history.present)}>Save row</button></> : <button onClick={onBatch}>Batch</button>}<span className="version">AbML 1.3</span><button onClick={onToggleTheme}>{theme === 'light' ? 'Dark theme' : 'Light theme'}</button>{FORMATS.map((format) => <button key={format} onClick={() => void download(format)} disabled={!displayModel.chains.length} aria-label={`Export ${format.toUpperCase()}`}>{format.toUpperCase()}</button>)}</div>
    </header>
    <main className="workspace">
      <section className="editor-column" aria-label="AbML and domain tools">
        <div className="section-head"><h2>AbML</h2><div className="toolbar"><button onClick={() => undo('undo')} disabled={!history.past.length}>Undo</button><button onClick={() => undo('redo')} disabled={!history.future.length}>Redo</button></div></div>
        <textarea aria-label="AbML source" className="source" ref={sourceRef} spellCheck={false} value={text} aria-invalid={hasErrors} onBlur={() => { lastTyping.current = undefined; }} onChange={(event) => {
          const inputType = (event.nativeEvent as InputEvent).inputType;
          commitText(event.target.value, true, inputType === 'insertText' || inputType === 'deleteContentBackward' || inputType === 'deleteContentForward');
        }}/>
        <div className="toolbar pad"><button disabled={!canEdit || !displayModel.chains.length} onClick={() => {
          try { commitText(serializeAbml(current.molecule, { numbering: 'sequential' }), true); } catch (error) { setNotice(String(error)); }
        }}>Tidy</button><button onClick={() => void navigator.clipboard.writeText(text).then(() => setNotice('AbML copied.')).catch(() => setNotice('Clipboard unavailable.'))}>Copy</button><button disabled={!canEdit || !displayModel.chains.length} onClick={() => edit((molecule) => autoPairAbml(numberAbmlForEditing(molecule)))}>Auto-pair</button><button aria-pressed={displayModel.adc} disabled={!canEdit || !displayModel.chains.length} onClick={() => edit((molecule) => ({ ...molecule, adc: !molecule.adc }))}>ADC</button></div>
        <details open className="tool-section"><summary>Domain palette</summary><div className="domain-grid">{ABML_DOMAIN_TYPES.map((item) => <button key={item} aria-pressed={item === type} onClick={() => setType(item)}>{item}</button>)}</div><div className="toolbar"><button disabled={!canEdit} onClick={() => insert('chain')}>New chain</button><button disabled={!canEdit || !active} onClick={() => insert('before')}>Insert before</button><button disabled={!canEdit || !active} onClick={() => insert('after')}>Insert after</button></div></details>
        <details className="tool-section"><summary>Structure library <span>{ABML_LIBRARY.length}</span></summary><input aria-label="Search library" placeholder="Find a structure…" value={query} onChange={(event) => setQuery(event.target.value)}/><div className="library">{expressionMatches.map(({ title, abml, id }) => <button key={id} onClick={() => { commitText(abml); setSelected(undefined); setPan(ZERO); setNotice(`Loaded ${title}.`); }}>{title}</button>)}</div></details>
        <details className="tool-section"><summary>Help</summary><p>Use <code>-</code> between domains and <code>|</code> between chains. Select a domain on the diagram or in the chain list to edit it. Scroll over the diagram to zoom. Drag a domain to pin it, or select it and choose Release pin.</p><p>When text is invalid, the diagram shows the last valid version. Select a diagnostic to find it in the source.</p></details>
      </section>
      <section className="canvas-column" aria-label="Structure diagram">
        <div className="section-head"><h2>Structure</h2><div className="toolbar"><button onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out">−</button><output aria-label="Zoom level">{Math.round(zoom * 100)}%</output><button onClick={() => zoomBy(1.25)} aria-label="Zoom in">+</button><button onClick={fit}>Fit</button></div></div>
        <div className="canvas-bar toolbar">{PANELS.map((item) => <label key={item}><input type="checkbox" checked={display[item]} onChange={(event) => setDisplay({ ...display, [item]: event.target.checked })}/>{item}</label>)}<button onClick={() => updatePins(relaxPins(automatic, pins))} disabled={!Object.keys(pins).length}>Relax</button><button onClick={() => { updatePins({}); fit(); }}>Re-layout</button><button disabled={!Object.keys(pins).length} onClick={() => updatePins({})}>Release pins</button></div>
        <div className="viewport" ref={viewportRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={() => { drag.current = undefined; setDragging(undefined); }} onDoubleClick={(event) => {
          const target = event.target instanceof Element ? event.target.closest<SVGGElement>('[data-node]') : null;
          const key = target?.dataset.node ?? selected;
          if (key) unpin(key);
        }}>
          {frame.nodes.length ? <div className="diagram" style={previewStyle} dangerouslySetInnerHTML={{ __html: svg }}/> : <p className="empty">Choose a domain and add a chain, or paste an AbML expression.</p>}
        </div>
        <div className="status-bar" role="status">{hasErrors ? 'Showing the last valid structure' : notice || `${summary.chainCount} chains · ${summary.domainCount} domains`}</div>
        <div className="legend"><span><i className="heavy"/> Heavy-chain domain</span><span><i className="light"/> Light-chain domain</span><span><i className="tcr"/> TCR domain</span><span><i className="interaction"/> Interaction</span></div>
      </section>
      <aside className="inspector" aria-label="Structure inspector">
        <div className="section-head"><h2>Inspector</h2><span className="version">{chosen ? `Chain ${(active?.chain ?? 0) + 1}` : 'No selection'}</span></div>
        {active && chosen && <fieldset disabled={!canEdit} className="tool-section"><legend>Domain {active.index + 1}</legend>
          <label className="field">Type<select value={chosen.type} onChange={(event) => editSelected((domain) => ({ ...domain, type: event.target.value as AbmlDomainType }), true)}>{[...ABML_DOMAIN_TYPES, ...(chosen.type === 'CH5' ? ['CH5'] : [])].map((item) => <option key={item}>{item}</option>)}</select></label>
          <label className="field">Specificity<input aria-label="Specificity" value={chosen.specificity ?? ''} onChange={(event) => {
            const value = event.target.value.trim().toLowerCase();
            if (!/^[a-z]*$/.test(value)) { setNotice('Specificity must contain letters only.'); return; }
            editSelected(({ specificity: _, ...domain }) => value ? { ...domain, specificity: value } : domain, true);
          }}/></label>
          <div className="domain-grid">{ABML_MODIFIERS.map((flag) => <button key={flag} aria-label={`Modifier ${flag}`} aria-pressed={chosen.modifiers.includes(flag)} onClick={() => editSelected((domain) => ({ ...domain, modifiers: domain.modifiers.includes(flag) ? domain.modifiers.filter((item) => item !== flag) : [...domain.modifiers, flag] }))}>{flag}</button>)}</div>
          <div className="toolbar"><button onClick={() => insert('split')} disabled={chosen.split !== undefined}>Insert within domain</button>{chosen.split !== undefined && <button disabled={!isIsolatedAbmlSplit(current.molecule, active)} onClick={() => edit((molecule) => clearAbmlSplit(molecule, active))}>Clear split</button>}<button disabled={!pins[active.key]} onClick={() => unpin(active.key)}>Release pin</button><button onClick={() => { edit((molecule) => deleteAbmlDomain(molecule, active), false); setSelected(undefined); }}>Delete</button></div>
          <label className="field">Partner<select value={partner} onChange={(event) => setPartner(event.target.value)}><option value="">Select a domain</option>{frame.nodes.filter((node) => node.key !== active.key).map((node) => <option key={node.key} value={node.key}>{addressLabel(node)}</option>)}</select></label>
          <label className="field">Disulfide count<input type="number" min="0" step="1" value={bonds} onChange={(event) => setBonds(event.target.value)}/></label>
          <div className="toolbar"><button disabled={!partner} onClick={() => pair()}>Set pair</button><button disabled={!partner} onClick={() => pair(true)}>Remove pair</button><button onClick={() => edit((molecule) => copyAbmlChain(numberAbmlForEditing(molecule), active.chain))}>Copy chain</button></div>
          {(['ASEQ', 'DSEQ'] as const).map((kind) => <label className="field" key={kind}>{kind}<SequenceField kind={kind} value={current.molecule.sequences.find(({ kind: k, id }) => k === kind && id === chosen.id)?.value ?? ''} onCommit={(value) => setSequence(kind, value)}/></label>)}
          <h3>Annotations</h3>
          {chosen.commentGroups.map((group, gi) => group.map((comment, ci) => <div className="annotation" key={`${gi}.${ci}`}><span><b>{comment.key}</b> {comment.value}</span><button aria-label={`Remove ${comment.key} annotation`} onClick={() => editSelected((domain) => ({ ...domain, commentGroups: domain.commentGroups.map((g, index) => index === gi ? g.filter((_, i) => i !== ci) : g).filter((g) => g.length > 0) }))}>×</button></div>))}
          <div className="toolbar"><select aria-label="Annotation key" value={commentKey} onChange={(event) => setCommentKey(event.target.value as AbmlComment['key'])}>{ABML_COMMENT_KEYS.map((key) => <option key={key}>{key}</option>)}</select><input aria-label="Annotation value" value={commentValue} onChange={(event) => setCommentValue(event.target.value)}/><button disabled={!commentValue.trim()} onClick={() => {
            if (commentValue.includes(']') || (commentKey !== 'NOTE' && commentValue.includes(','))) { setNotice('This annotation contains a reserved separator.'); return; }
            editSelected((domain) => ({ ...domain, commentGroups: [...domain.commentGroups, [newAbmlComment(commentKey, commentValue)]] })); setCommentValue('');
          }}>Add</button></div>
        </fieldset>}
        <details open className="tool-section"><summary>Fc presets</summary><div className="preset-list">{presets.map((preset) => <div key={preset.id} className="preset"><span>{preset.name}</span><button aria-label={`${preset.name} on selected domain`} disabled={!canEdit || chosen?.type !== preset.domain} onClick={() => applyPreset(preset, 'selected')}>{chosen && hasAbmlPreset(chosen, preset) ? 'Remove' : 'Selected'}</button>{preset.scope === 'fc' && <button aria-label={`${preset.name} on all Fc domains`} disabled={!canEdit} onClick={() => applyPreset(preset, 'all')}>All Fc</button>}</div>)}</div></details>
        <details open className="tool-section"><summary>Summary</summary><dl><dt>Chains</dt><dd>{summary.chainCount}</dd><dt>Domains</dt><dd>{summary.domainCount}</dd><dt>Valency</dt><dd>{summary.valency ?? 'Unresolved'}</dd><dt>Disulfides</dt><dd>{summary.disulfideCount}</dd><dt>Conjugation sites</dt><dd>{summary.payloadSites}{summary.nonspecificAdc ? ' + non-specific ADC' : ''}</dd></dl></details>
        <details className="tool-section"><summary>Chains</summary><div className="chain-list">{displayModel.chains.map((_, chain) => <div key={chain}><h3>Chain {chain + 1}</h3><div className="toolbar">{frame.nodes.filter((node) => node.chain === chain).map((node) => <button key={node.key} aria-pressed={selected === node.key} onClick={() => { setSelected(node.key); setPartner(''); }}>{node.domain.type}{node.domain.id ?? ''}</button>)}</div></div>)}</div></details>
        <details open className="tool-section"><summary>Diagnostics <span>{current.diagnostics.length}</span></summary>{current.diagnostics.length ? <ul className="diagnostics">{current.diagnostics.map(({ severity, message, span, code }, index) => <li key={`${code}-${index}`}><button data-severity={severity} onClick={() => { sourceRef.current?.focus(); sourceRef.current?.setSelectionRange(span.start, span.end); }}><b>{severity}</b> {message} <small>{span.start + 1}</small></button></li>)}</ul> : <p>No AbML issues.</p>}</details>
      </aside>
    </main>
  </div>;
}

function addressLabel(node: DiagramNode) { return `${node.chain + 1}.${node.index + 1} ${node.domain.type}${node.domain.id === undefined ? '' : ` (${node.domain.id})`}`; }

function SequenceField({ kind, value, onCommit }: { kind: AbmlSequenceKind; value: string; onCommit: (value: string) => boolean }) {
  const [draft, setDraft] = useState(value);
  const latest = useRef(value);
  useEffect(() => { latest.current = value; setDraft(value); }, [value]);
  return <textarea aria-label={`Domain ${kind}`} rows={2} value={draft} onChange={(event) => { latest.current = event.target.value; setDraft(event.target.value); }} onBlur={() => {
    if (!onCommit(latest.current)) { latest.current = value; setDraft(value); }
  }}/>;
}
