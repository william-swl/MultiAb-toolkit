import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { DragEvent, MouseEvent as ReactMouseEvent, PointerEvent } from 'react';
import {
  ABML_COMMENT_KEYS, ABML_DOMAIN_TYPES, ABML_MODIFIERS, ABML_PRESETS,
  NEW_SPAN, autoPairAbml, clearAbmlSplit, copyAbmlChain, createAbmlDomain, deleteAbmlDomain, hasAbmlPreset, isIsolatedAbmlSplit,
  layoutAbml, newAbmlComment, numberAbmlForEditing, renderAbmlSvg, serializeAbml,
  setAbmlPair, setAbmlPreset, summarizeAbml, updateAbmlDomainGroup, updateAbmlDomains,
} from '@multiab/core';
import type { AbmlComment, AbmlDomain, AbmlDomainType, AbmlModifier, AbmlMolecule, AbmlPreset, AbmlSequenceKind, ChainRole, DiagramNode } from '@multiab/core';
import { assess, loadHistory, pinLayout, record, relaxPins, sameSnapshot, STORAGE_KEY, travel } from './editor-state';
import type { EditorSnapshot, Offset } from './editor-state';
import { diagramPng, exportDiagram } from './export';
import { GalleryPanel } from './gallery-panel';
import { LibraryPanel } from './library-panel';
import { SequenceImport } from './sequence-import';
import { DOMAIN_NAMES, DomainChip, Icon, IconButton, Panel, TopBar, domainFamily } from './ui';

interface Drag { readonly pointer: number; readonly key?: string; readonly origin: Offset; readonly start: Offset; readonly scale: number }
const ZERO = { x: 0, y: 0 };
const TYPING_INTERVAL = 750;
const PANEL_KEY = 'multiab.panels.v1';
const clampZoom = (value: number) => Math.max(.15, Math.min(5, value));
const FORMATS = ['svg', 'png', 'pdf'] as const;
const LAYERS = ['Labels', 'Comments', 'Glycans'] as const;
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = MAC ? '⌘' : 'Ctrl';

const PALETTE: readonly { name: string; types: readonly AbmlDomainType[] }[] = [
  { name: 'Heavy', types: ['VH', 'CH1', 'H', 'CH2', 'CH3', 'CH4', 'CHS'] },
  { name: 'Light', types: ['VL', 'CL'] },
  { name: 'Single domain', types: ['VHH'] },
  { name: 'TCR', types: ['VA', 'CA', 'VB', 'CB', 'VG', 'CG', 'VD', 'CD'] },
  { name: 'Other', types: ['L', 'X', 'C', 'J'] },
];

const MODIFIER_NAMES: Record<AbmlModifier, string> = {
  '^': 'Specific conjugation site', '>': 'Knob', '@': 'Hole', '+': 'Positive charge pair', '_': 'Negative charge pair',
  '!': 'Glycosylation removed (CH2 only)', '*': 'Other engineered change',
};

const ROLE_NAMES: Record<ChainRole, string> = {
  fc: 'Fc chain', light: 'Light chain', fab: 'Fab fragment', scfv: 'scFv', vhh: 'Single-domain chain', tcr: 'TCR chain', fusion: 'Fusion chain', other: 'Chain',
};

const SHORTCUTS: readonly [string, string][] = [
  [`${MOD} Z`, 'Undo'], [MAC ? '⌘ ⇧ Z' : 'Ctrl Y', 'Redo'], ['Delete', 'Delete the selected domain'],
  ['← →', 'Previous or next domain in the chain'], ['↑ ↓', 'Same position in the previous or next chain'], ['Esc', 'Clear the selection'],
  ['F', 'Fit the diagram'], ['+ −', 'Zoom in or out'], ['0', 'Zoom to 100%'], ['Shift-click a type', 'Insert before the selection'],
];

type InsertMode = 'after' | 'before' | 'chain';
const SOURCE_TABS = ['source', 'library', 'gallery'] as const;
type SourceTab = typeof SOURCE_TABS[number];
const TAB_LABELS: Record<SourceTab, string> = { source: 'AbML', library: 'Library', gallery: 'Gallery' };

interface EditorProps {
  batch?: { id: string; snapshot: EditorSnapshot; onSave: (snapshot: EditorSnapshot) => void; onCancel: () => void };
  onMode?: (mode: 'editor' | 'batch') => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

function loadPanels() {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PANEL_KEY) ?? '{}');
    if (value && typeof value === 'object') return { source: !('source' in value) || value.source !== false, inspector: !('inspector' in value) || value.inspector !== false };
  } catch { /* Storage can be unavailable or hold an old value. */ }
  return { source: true, inspector: true };
}

function editable(target: EventTarget | null) {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable);
}

export function Editor({ batch, onMode, theme, onToggleTheme }: EditorProps) {
  const [history, setHistory] = useState(() => batch ? { past: [], present: batch.snapshot, future: [] } : loadHistory());
  const { text, validText, pins } = history.present;
  const [selected, setSelected] = useState<string>();
  const [insertMode, setInsertMode] = useState<InsertMode>('after');
  const [display, setDisplay] = useState({ Labels: true, Comments: true, Glycans: true });
  const [{ zoom, pan }, setView] = useState({ zoom: 1, pan: ZERO });
  const [panels, setPanels] = useState(loadPanels);
  const panelId = useId();
  const [libraryOpened, setLibraryOpened] = useState(false);
  const [tab, setTab] = useState<SourceTab>('source');
  const [sequenceOpen, setSequenceOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [dropping, setDropping] = useState(false);
  const lastTyping = useRef<number | undefined>(undefined);
  const pendingFit = useRef(true);
  const [dragging, setDragging] = useState<{ key: string; offset: Offset }>();
  const [notice, setNotice] = useState('');
  const [partner, setPartner] = useState('');
  const [bonds, setBonds] = useState('0');
  const [commentKey, setCommentKey] = useState<AbmlComment['key']>('NOTE');
  const [commentValue, setCommentValue] = useState('');
  const drag = useRef<Drag | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const helpButton = useRef<HTMLButtonElement>(null);
  const helpClose = useRef<HTMLButtonElement>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => undefined);

  useEffect(() => {
    if (!batch) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(history.present)); } catch { /* Storage can be unavailable. */ }
    }
  }, [batch, history.present]);

  useEffect(() => {
    try { localStorage.setItem(PANEL_KEY, JSON.stringify(panels)); } catch { /* Storage can be unavailable. */ }
  }, [panels]);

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

  useEffect(() => {
    // One listener per editor. A hidden editor (the main one while a batch row is open) ignores keys.
    const listener = (event: KeyboardEvent) => { if (!rootRef.current?.closest('[hidden]')) keyHandler.current(event); };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const current = useMemo(() => assess(text), [text]);
  const hasErrors = current.diagnostics.some(({ severity }) => severity === 'error');
  const displayModel = useMemo(() => assess(validText).molecule, [validText]);
  const summary = useMemo(() => summarizeAbml(displayModel), [displayModel]);
  const automatic = useMemo(() => layoutAbml(displayModel), [displayModel]);
  const frame = useMemo(() => pinLayout(automatic, dragging ? { ...pins, [dragging.key]: dragging.offset } : pins), [automatic, dragging, pins]);
  const active = frame.nodes.find(({ key }) => key === selected);
  const options = useMemo(() => ({ theme, labels: display.Labels, comments: display.Comments, glycans: display.Glycans, layout: frame, ...(selected === undefined ? {} : { selected }) }), [theme, display, frame, selected]);
  const svg = useMemo(() => renderAbmlSvg(displayModel, options), [displayModel, options]);
  const canEdit = !hasErrors;
  const effectiveInsert: InsertMode = active ? insertMode : 'chain';

  useEffect(() => {
    if (!pendingFit.current || !frame.nodes.length) return;
    pendingFit.current = false;
    fit();
  });

  function commitText(value: string, retainPins = false, typing = false) {
    const now = performance.now();
    const merge = typing && lastTyping.current !== undefined && now - lastTyping.current <= TYPING_INTERVAL;
    lastTyping.current = typing ? now : undefined;
    const result = assess(value);
    const valid = !result.diagnostics.some(({ severity }) => severity === 'error');
    setHistory((prior) => record(prior, { text: value, validText: valid ? value : prior.present.validText, pins: retainPins || !valid ? prior.present.pins : {} }, merge));
  }

  function loadText(value: string, label: string) {
    commitText(value);
    setSelected(undefined);
    pendingFit.current = true;
    setNotice(`Loaded ${label}.`);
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

  function insertType(type: AbmlDomainType, mode: InsertMode) {
    if (mode === 'chain' || !active) {
      const chain = current.molecule.chains.length;
      if (edit((molecule) => ({ ...molecule, chains: [...molecule.chains, { domains: [createAbmlDomain(type)], span: NEW_SPAN }] }), false)) setSelected(`c${chain}d0`);
      return;
    }
    const { chain, index } = active;
    const done = edit((molecule) => ({ ...molecule, chains: molecule.chains.map((entry, ci) => ci !== chain ? entry : {
      ...entry, domains: entry.domains.flatMap((domain, i) => i !== index ? [domain] : mode === 'before' ? [createAbmlDomain(type), domain] : [domain, createAbmlDomain(type)]),
    }) }), false);
    if (done) setSelected(`c${chain}d${mode === 'before' ? index : index + 1}`);
  }

  function splitSelected() {
    if (!active) return;
    edit((raw) => {
      const molecule = numberAbmlForEditing(raw);
      return { ...molecule, chains: molecule.chains.map((chain, ci) => ci !== active.chain ? chain : {
        ...chain, domains: chain.domains.flatMap((domain, index) => index !== active.index || domain.split !== undefined ? [domain] :
          [{ ...domain, split: 1 }, createAbmlDomain('X'), { ...domain, split: 2, partners: [], disulfides: [], commentGroups: [], modifiers: [] }]),
      }) };
    }, false);
  }

  function deleteSelected() {
    if (!active) return;
    if (edit((molecule) => deleteAbmlDomain(molecule, active), false)) setSelected(undefined);
  }

  function presetTargets(preset: AbmlPreset, scope: 'all' | 'selected') {
    return frame.nodes.filter((node) => node.domain.type === preset.domain && (scope === 'selected' ? node.key === active?.key : node.role === 'fc'));
  }

  function applyPreset(preset: AbmlPreset, scope: 'all' | 'selected') {
    if (scope === 'selected' && active?.domain.type !== preset.domain) return;
    const targets = presetTargets(preset, scope);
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

  function select(key: string | undefined) {
    setSelected(key);
    setPartner('');
  }

  function undo(direction: 'undo' | 'redo') {
    lastTyping.current = undefined;
    setHistory((value) => travel(value, direction));
    select(undefined);
  }

  function fit() {
    const target = viewportRef.current;
    if (!target) return;
    setView({ pan: ZERO, zoom: clampZoom(Math.min(1, (target.clientWidth - 48) / frame.width, (target.clientHeight - 48) / frame.height)) });
  }

  function setPan(next: Offset) {
    setView((prior) => ({ ...prior, pan: next }));
  }

  function zoomBy(factor: number) {
    setView((prior) => ({ ...prior, zoom: clampZoom(prior.zoom * factor) }));
  }

  function updatePins(next: typeof pins) {
    lastTyping.current = undefined;
    setHistory((prior) => record(prior, { ...prior.present, pins: next }));
  }

  function move(direction: 'left' | 'right' | 'up' | 'down') {
    const nodes = frame.nodes;
    if (!nodes.length) return;
    if (!active) { select(nodes[0]?.key); return; }
    if (direction === 'left' || direction === 'right') {
      const chain = nodes.filter((node) => node.chain === active.chain);
      const next = chain[chain.findIndex(({ key }) => key === active.key) + (direction === 'left' ? -1 : 1)];
      if (next) select(next.key);
      return;
    }
    const chains = [...new Set(nodes.map(({ chain }) => chain))];
    const target = chains[chains.indexOf(active.chain) + (direction === 'up' ? -1 : 1)];
    if (target === undefined) return;
    const row = nodes.filter((node) => node.chain === target);
    select((row[Math.min(active.index, row.length - 1)] ?? row[0])?.key);
  }

  function openTab(next: SourceTab) {
    if (next === 'library') setLibraryOpened(true);
    setTab(next);
  }

  function closeHelp() {
    setHelpOpen(false);
    helpButton.current?.focus();
  }

  useEffect(() => {
    if (helpOpen) helpClose.current?.focus();
  }, [helpOpen]);

  keyHandler.current = (event) => {
    if (sequenceOpen) return;
    const key = event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && !event.altKey) {
      if (event.target !== sourceRef.current && editable(event.target)) return;
      if (key === 'z' || (event.ctrlKey && key === 'y')) {
        event.preventDefault();
        undo(key === 'y' || event.shiftKey ? 'redo' : 'undo');
      }
      return;
    }
    if (event.altKey || editable(event.target)) return;
    if (key === 'escape') { if (helpOpen) closeHelp(); else select(undefined); return; }
    if (key === '?') { if (helpOpen) closeHelp(); else setHelpOpen(true); return; }
    const inDiagram = event.target instanceof Element && event.target.closest('.viewport, .chain-list');
    if ((key === 'delete' || (key === 'backspace' && inDiagram)) && active && canEdit) { event.preventDefault(); deleteSelected(); return; }
    const arrows: Record<string, 'left' | 'right' | 'up' | 'down'> = { arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down' };
    const direction = arrows[key];
    if (direction && (inDiagram || (active && !(event.target instanceof Element && event.target.closest('button'))))) { event.preventDefault(); move(direction); return; }
    if (event.target instanceof HTMLButtonElement && (key === ' ' || key === 'enter')) return;
    if (key === 'f') fit();
    else if (key === '+' || key === '=') zoomBy(1.25);
    else if (key === '-' || key === '_') zoomBy(1 / 1.25);
    else if (key === '0') setView((prior) => ({ ...prior, zoom: 1 }));
  };

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.currentTarget.focus({ preventScroll: true });
    const target = event.target instanceof Element ? event.target.closest<SVGGElement>('[data-node]') : null;
    const key = target?.dataset.node;
    if (key) select(key);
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
    const moved = data ? Math.hypot(event.clientX - data.start.x, event.clientY - data.start.y) > 3 : false;
    if (data?.key && dragging && moved) updatePins({ ...pins, [dragging.key]: dragging.offset });
    // A click on empty canvas clears the selection.
    if (data && !data.key && !moved && !(event.target instanceof Element && event.target.closest('[data-node]'))) select(undefined);
    drag.current = undefined;
    setDragging(undefined);
  }

  function unpin(key: string) {
    if (!(key in pins)) return;
    const next = { ...pins };
    delete next[key];
    updatePins(next);
  }

  function exportSvg(metadata: boolean) {
    const { selected: _, ...withoutSelection } = options;
    return renderAbmlSvg(displayModel, { ...withoutSelection, theme: 'light', ...(metadata ? { metadata: validText } : {}) });
  }

  async function download(format: (typeof FORMATS)[number]) {
    try {
      if (!displayModel.chains.length) return;
      await exportDiagram(exportSvg(format === 'svg'), format);
      setNotice(format === 'pdf' ? 'Choose Save as PDF in the print dialog.' : `${format.toUpperCase()} export started.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Export failed.'); }
  }

  async function copyImage() {
    try {
      const png = await diagramPng(exportSvg(false));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      setNotice('Diagram image copied. Paste it into slides or documents.');
    } catch { setNotice('This browser blocked image copying. Use PNG export instead.'); }
  }

  async function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDropping(false);
    const file = event.dataTransfer.files[0];
    const entry = [...event.dataTransfer.items].find(({ kind }) => kind === 'file')?.webkitGetAsEntry?.();
    if (entry?.isDirectory) { setNotice('Drop an AbML text or SVG file.'); return; }
    if (!file) return;
    if (file.size > 2_000_000) { setNotice('Drop an AbML text or exported SVG under 2 MB.'); return; }
    let content: string;
    try { content = await file.text(); } catch { setNotice(`Could not read ${file.name}.`); return; }
    if (/\.svg$/i.test(file.name) || content.trimStart().startsWith('<')) {
      const metadata = new DOMParser().parseFromString(content, 'image/svg+xml').querySelector('metadata')?.textContent?.trim();
      if (!metadata) { setNotice('This SVG has no embedded AbML. Export SVG from MultiAb to keep the structure.'); return; }
      loadText(metadata, file.name);
    } else loadText(content.trim(), file.name);
  }

  // With a selection, list only the presets for its domain type; otherwise the molecule-wide Fc presets.
  const presets = ABML_PRESETS.filter((preset) => active ? preset.domain === active.domain.type : preset.scope === 'fc');
  const previewStyle = { width: `${frame.width * zoom}px`, transform: `translate(${pan.x}px, ${pan.y}px)` };
  const chosen = active?.domain;
  const errors = current.diagnostics.filter(({ severity }) => severity === 'error').length;
  const warnings = current.diagnostics.filter(({ severity }) => severity === 'warning').length;
  const chainRoles = new Map(frame.nodes.map(({ chain, role }) => [chain, role]));
  const status = hasErrors ? 'Showing the last valid structure. Fix the highlighted AbML to update it.' : notice || `${summary.chainCount} chains, ${summary.domainCount} domains`;
  const insertHint = !canEdit ? 'Fix the AbML errors to edit the diagram.'
    : effectiveInsert === 'chain' ? 'Click a domain type to start a new chain.'
      : `Click a type to insert it ${effectiveInsert} ${chosen?.type ?? 'the selection'}. Shift-click inserts before.`;

  const presetPanel = presets.length > 0 && <Panel title={active ? `Presets for ${active.domain.type}` : 'Fc presets'} className="presets">
    <ul className="preset-list">{presets.map((preset) => {
      const onSelected = !!chosen && hasAbmlPreset(chosen, preset);
      const allTargets = presetTargets(preset, 'all');
      const onAll = allTargets.length > 0 && allTargets.every(({ domain }) => hasAbmlPreset(domain, preset));
      return <li key={preset.id} className="preset">
        <span><b>{preset.name}</b><small>{preset.term ? `${preset.domain}, ${preset.term}` : preset.domain}</small></span>
        <div className="row">
          {chosen?.type === preset.domain && <button type="button" className="toggle" aria-pressed={onSelected} aria-label={`${preset.name} on selected domain`} disabled={!canEdit} onClick={() => applyPreset(preset, 'selected')}>This domain</button>}
          {preset.scope === 'fc' && <button type="button" className="toggle" aria-pressed={onAll} aria-label={`${preset.name} on all Fc domains`} disabled={!canEdit} onClick={() => applyPreset(preset, 'all')}>All Fc</button>}
        </div>
      </li>;
    })}</ul>
  </Panel>;

  return <div className="app editor-app" data-theme={theme} ref={rootRef}
    data-source={panels.source ? 'open' : 'closed'} data-inspector={panels.inspector ? 'open' : 'closed'}>
    {sequenceOpen && <SequenceImport theme={theme} onClose={() => setSequenceOpen(false)} onLoad={({ abml, id }) => {
      openTab('source');
      loadText(abml, id);
    }}/>}
    <TopBar mode="editor" theme={theme} onToggleTheme={onToggleTheme} onMode={onMode}
      context={batch && <p className="row-context">Editing row <strong>{batch.id}</strong></p>}>
      <div className="row" role="group" aria-label="History">
        <IconButton icon="undo" label="Undo" disabled={!history.past.length} onClick={() => undo('undo')}/>
        <IconButton icon="redo" label="Redo" disabled={!history.future.length} onClick={() => undo('redo')}/>
      </div>
      <div className="export-group" role="group" aria-label="Export diagram">
        <span>Export</span>
        {FORMATS.map((format) => <button type="button" key={format} onClick={() => void download(format)} disabled={!displayModel.chains.length} aria-label={`Export ${format.toUpperCase()}`}>{format.toUpperCase()}</button>)}
        <IconButton icon="image" label="Copy diagram image" disabled={!displayModel.chains.length} onClick={() => void copyImage()}/>
      </div>
      {batch && <div className="row">
        <button type="button" onClick={() => { if (sameSnapshot(batch.snapshot, history.present) || window.confirm('Discard changes to this row?')) batch.onCancel(); }}>Cancel row edit</button>
        <button type="button" className="primary" onClick={() => batch.onSave(history.present)}>Save row</button>
      </div>}
    </TopBar>
    <main className="workspace">
      {panels.source && <section className="side source-panel" aria-label="AbML source and references">
        <div className="tabs" role="tablist" aria-label="Source panel" onKeyDown={(event) => {
          const current = SOURCE_TABS.indexOf(tab);
          const last = SOURCE_TABS.length - 1;
          const offsets: Record<string, number> = { Home: 0, End: last, ArrowLeft: (current + last) % SOURCE_TABS.length, ArrowRight: (current + 1) % SOURCE_TABS.length };
          const offset = offsets[event.key];
          const next = offset === undefined ? undefined : SOURCE_TABS[offset];
          if (!next) return;
          event.preventDefault();
          event.stopPropagation();
          openTab(next);
          event.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
        }}>
          {SOURCE_TABS.map((name) => <button type="button" key={name} role="tab" data-tab={name}
            id={`${panelId}-${name}-tab`} aria-controls={`${panelId}-${name}-panel`} aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1} onClick={() => openTab(name)}>{TAB_LABELS[name]}</button>)}
        </div>
        <div className="side-body source-body" role="tabpanel" id={`${panelId}-source-panel`} aria-labelledby={`${panelId}-source-tab`} hidden={tab !== 'source'}>
          <div className="source-head">
            <span className={`source-state ${errors ? 'is-error' : warnings ? 'is-warning' : 'is-ok'}`}>
              <Icon name={errors ? 'error' : warnings ? 'warning' : 'check'}/>
              {errors ? `${errors} error${errors > 1 ? 's' : ''}` : warnings ? `${warnings} warning${warnings > 1 ? 's' : ''}` : 'Valid AbML'}
            </span>
            <div className="row">
              <button type="button" disabled={!canEdit || !displayModel.chains.length} title="Renumber domain IDs from 1" onClick={() => {
                try { commitText(serializeAbml(current.molecule, { numbering: 'sequential' }), true); } catch (error) { setNotice(String(error)); }
              }}>Tidy</button>
              <IconButton icon="copy" label="Copy AbML" onClick={() => void navigator.clipboard.writeText(text).then(() => setNotice('AbML copied.')).catch(() => setNotice('Clipboard unavailable.'))}/>
            </div>
          </div>
          <textarea aria-label="AbML source" className="source" ref={sourceRef} spellCheck={false} value={text} aria-invalid={hasErrors}
            placeholder="VH.a(1:2)-CH1|VL.a(2:1)-CL" onBlur={() => { lastTyping.current = undefined; }} onChange={(event) => {
              const inputType = (event.nativeEvent as InputEvent).inputType;
              commitText(event.target.value, true, inputType === 'insertText' || inputType === 'deleteContentBackward' || inputType === 'deleteContentForward');
            }}/>
          {current.diagnostics.length > 0 ? <ul className="diagnostics" aria-label="AbML diagnostics">{current.diagnostics.map(({ severity, message, span, code }, index) => <li key={`${code}-${index}`}>
            <button type="button" data-severity={severity} onClick={() => { sourceRef.current?.focus(); sourceRef.current?.setSelectionRange(span.start, span.end); }}>
              <Icon name={severity === 'error' ? 'error' : 'warning'}/><span>{message}</span><small>char {span.start + 1}</small>
            </button></li>)}</ul>
            : <p className="hint">Separate domains with <code>-</code> and chains with <code>|</code>. Drop an exported SVG or an AbML text file on the canvas to open it.</p>}
        </div>
        <div className="side-body" role="tabpanel" id={`${panelId}-library-panel`} aria-labelledby={`${panelId}-library-tab`} hidden={tab !== 'library'}>
          {libraryOpened && <LibraryPanel theme={theme} active={tab === 'library'} onPick={loadText}/>}
        </div>
        <div className="side-body" role="tabpanel" id={`${panelId}-gallery-panel`} aria-labelledby={`${panelId}-gallery-tab`} hidden={tab !== 'gallery'}>
          <GalleryPanel theme={theme} active={tab === 'gallery'} onPick={loadText}/>
        </div>
      </section>}

      <section className="canvas" aria-label="Structure diagram">
        <div className="canvas-toolbar">
          <div className="row">
            <IconButton icon="panelLeft" label={panels.source ? 'Hide source panel' : 'Show source panel'} aria-pressed={panels.source} onClick={() => setPanels((value) => ({ ...value, source: !value.source }))}/>
            <div className="zoom" role="group" aria-label="Zoom">
              <IconButton icon="minus" label="Zoom out" onClick={() => zoomBy(1 / 1.25)}/>
              <output aria-label="Zoom level">{Math.round(zoom * 100)}%</output>
              <IconButton icon="plus" label="Zoom in" onClick={() => zoomBy(1.25)}/>
            </div>
            <button type="button" onClick={fit} title="Fit the diagram (F)">Fit</button>
            {!batch && <button type="button" className="sequence-trigger" aria-haspopup="dialog" onClick={() => setSequenceOpen(true)}>Start from sequences</button>}
          </div>
          <div className="row" role="group" aria-label="Diagram layers">
            {LAYERS.map((item) => <button type="button" key={item} className="toggle" aria-pressed={display[item]} onClick={() => setDisplay({ ...display, [item]: !display[item] })}>{item}</button>)}
          </div>
          <div className="row">
            <div className="row" role="group" aria-label="Pinned domains">
              <button type="button" onClick={() => updatePins(relaxPins(automatic, pins))} disabled={!Object.keys(pins).length} title="Move unpinned domains out of the way">Relax</button>
              <button type="button" onClick={() => { updatePins({}); pendingFit.current = true; if (!Object.keys(pins).length) fit(); }} title="Discard pins and lay the diagram out again">Re-layout</button>
              <button type="button" disabled={!Object.keys(pins).length} onClick={() => updatePins({})}>Release pins</button>
            </div>
            <IconButton icon="panelRight" label={panels.inspector ? 'Hide inspector' : 'Show inspector'} aria-pressed={panels.inspector} onClick={() => setPanels((value) => ({ ...value, inspector: !value.inspector }))}/>
          </div>
        </div>
        <div className="viewport" ref={viewportRef} tabIndex={0} aria-label="Diagram canvas. Arrow keys move between domains." data-dropping={dropping || undefined}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd}
          onPointerCancel={() => { drag.current = undefined; setDragging(undefined); }}
          onDoubleClick={(event: ReactMouseEvent<HTMLDivElement>) => {
            const target = event.target instanceof Element ? event.target.closest<SVGGElement>('[data-node]') : null;
            const key = target?.dataset.node ?? selected;
            if (key) unpin(key);
          }}
          onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDropping(true); } }}
          onDragLeave={(event) => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDropping(false); }} onDrop={(event) => void onDrop(event)}>
          {frame.nodes.length ? <div className="diagram" style={previewStyle} dangerouslySetInnerHTML={{ __html: svg }}/>
            : <div className="empty"><h2>Start a structure</h2><p>Pick a domain type below to begin a chain, or start from one of 56 formats in the library.</p>
              <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => { setPanels((value) => ({ ...value, source: true })); openTab('library'); }}>Open the library</button></div>}
          {dropping && <div className="drop-hint">Drop to open this AbML</div>}
        </div>
        <div className="dock" aria-label="Add domains">
          <div className="dock-head">
            <div className="segmented small" role="group" aria-label="Insert position">
              {(['after', 'before', 'chain'] as const).map((mode) => <button type="button" key={mode} aria-pressed={effectiveInsert === mode} disabled={mode !== 'chain' && !active}
                onClick={() => setInsertMode(mode)}>{mode === 'chain' ? 'New chain' : `Insert ${mode}`}</button>)}
            </div>
            <p className="hint">{insertHint}</p>
          </div>
          <div className="palette">{PALETTE.map(({ name, types }) => <div key={name} className="palette-group" role="group" aria-label={`${name} domains`}>
            <span>{name}</span>
            <div className="row">{types.map((type) => <DomainChip key={type} domain={type} disabled={!canEdit}
              onClick={(event) => insertType(type, event.shiftKey && active ? 'before' : effectiveInsert)}/>)}</div>
          </div>)}</div>
        </div>
        <footer className="status-bar">
          <p role="status" data-tone={hasErrors ? 'error' : undefined}>{status}</p>
          <IconButton ref={helpButton} icon="help" label="Keyboard shortcuts" aria-expanded={helpOpen} aria-controls={helpOpen ? `${panelId}-shortcuts` : undefined} onClick={() => helpOpen ? closeHelp() : setHelpOpen(true)}/>
          {helpOpen && <div className="shortcuts" id={`${panelId}-shortcuts`} role="dialog" aria-label="Keyboard shortcuts">
            <header><h3>Keyboard shortcuts</h3><IconButton ref={helpClose} icon="close" label="Close shortcuts" onClick={closeHelp}/></header>
            <dl>{SHORTCUTS.map(([keys, action]) => <div key={action}><dt><kbd>{keys}</kbd></dt><dd>{action}</dd></div>)}</dl>
          </div>}
        </footer>
      </section>

      {panels.inspector && <aside className="side inspector" aria-label="Structure inspector">
        <Panel title="Chains" actions={<span className="count">{displayModel.chains.length}</span>} className="outline">
          {displayModel.chains.length ? <ol className="chain-list">{displayModel.chains.map((_, chain) => <li key={chain}>
            <span className="chain-name">{chain + 1}. {ROLE_NAMES[chainRoles.get(chain) ?? 'other']}</span>
            <div className="row wrap">{frame.nodes.filter((node) => node.chain === chain).map((node) => <DomainChip key={node.key} domain={node.domain.type} domainId={node.domain.id} split={node.domain.split}
              aria-pressed={selected === node.key} onClick={() => select(node.key)}/>)}</div>
          </li>)}</ol> : <p className="hint">No chains yet.</p>}
        </Panel>

        {active && chosen ? <div className="selection">
          <header className="selection-head">
            <span className="domain-chip static" data-family={domainFamily(chosen.type)} aria-hidden="true">{chosen.type}</span>
            <div><h2>{DOMAIN_NAMES[chosen.type] ?? chosen.type}</h2><p>Chain {active.chain + 1}, position {active.index + 1}{chosen.id === undefined ? '' : `, ID ${chosen.id}`}{chosen.split === undefined ? '' : `, part ${chosen.split}`}</p></div>
            <IconButton icon="close" label="Clear selection" onClick={() => select(undefined)}/>
          </header>
          <fieldset disabled={!canEdit}>
          <Panel title="Domain">
            <label className="field">Type<select value={chosen.type} onChange={(event) => editSelected((domain) => ({ ...domain, type: event.target.value as AbmlDomainType }), true)}>
              {[...ABML_DOMAIN_TYPES, ...(chosen.type === 'CH5' ? ['CH5'] : [])].map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
            <label className="field">Specificity<input aria-label="Specificity" placeholder="a, b…" value={chosen.specificity ?? ''} onChange={(event) => {
              const value = event.target.value.trim().toLowerCase();
              if (!/^[a-z]*$/.test(value)) { setNotice('Specificity must contain letters only.'); return; }
              editSelected(({ specificity: _, ...domain }) => value ? { ...domain, specificity: value } : domain, true);
            }}/></label>
            <div className="field"><span>Modifiers</span><div className="modifiers" role="group" aria-label="Modifiers">{ABML_MODIFIERS.map((flag) => <button type="button" key={flag} className="toggle" aria-label={`Modifier ${flag}`} title={MODIFIER_NAMES[flag]}
              aria-pressed={chosen.modifiers.includes(flag)} onClick={() => editSelected((domain) => ({ ...domain, modifiers: domain.modifiers.includes(flag) ? domain.modifiers.filter((item) => item !== flag) : [...domain.modifiers, flag] }))}>{flag}</button>)}</div></div>
          </Panel>
          {presetPanel}
          <Panel title="Pairing">
            <label className="field">Partner<select value={partner} onChange={(event) => setPartner(event.target.value)}><option value="">Choose a domain</option>
              {frame.nodes.filter((node) => node.key !== active.key).map((node) => <option key={node.key} value={node.key}>{addressLabel(node)}</option>)}</select></label>
            <label className="field">Disulfides<input type="number" min="0" step="1" value={bonds} onChange={(event) => setBonds(event.target.value)}/></label>
            <div className="row end"><button type="button" disabled={!partner} onClick={() => pair(true)}>Remove pair</button><button type="button" className="primary" disabled={!partner} onClick={() => pair()}>Set pair</button></div>
          </Panel>
          <Panel title="Sequence">
            {(['ASEQ', 'DSEQ'] as const).map((kind) => <label className="field stacked" key={kind}>{kind === 'ASEQ' ? 'Amino acids (ASEQ)' : 'DNA (DSEQ)'}
              <SequenceField kind={kind} value={current.molecule.sequences.find(({ kind: k, id }) => k === kind && id === chosen.id)?.value ?? ''} onCommit={(value) => setSequence(kind, value)}/></label>)}
          </Panel>
          <Panel title="Annotations">
            {chosen.commentGroups.length > 0 && <ul className="annotations">{chosen.commentGroups.map((group, gi) => group.map((comment, ci) => <li className="annotation" key={`${gi}.${ci}`}>
              <span><b>{comment.key}</b> {comment.value}</span>
              <IconButton icon="close" label={`Remove ${comment.key} annotation`} onClick={() => editSelected((domain) => ({ ...domain, commentGroups: domain.commentGroups.map((g, index) => index === gi ? g.filter((_, i) => i !== ci) : g).filter((g) => g.length > 0) }))}/>
            </li>))}</ul>}
            <form className="annotation-form" onSubmit={(event) => {
              event.preventDefault();
              if (!commentValue.trim()) return;
              if (commentValue.includes(']') || (commentKey !== 'NOTE' && commentValue.includes(','))) { setNotice('This annotation contains a reserved separator.'); return; }
              editSelected((domain) => ({ ...domain, commentGroups: [...domain.commentGroups, [newAbmlComment(commentKey, commentValue)]] })); setCommentValue('');
            }}>
              <select aria-label="Annotation key" value={commentKey} onChange={(event) => setCommentKey(event.target.value as AbmlComment['key'])}>{ABML_COMMENT_KEYS.map((key) => <option key={key}>{key}</option>)}</select>
              <input aria-label="Annotation value" placeholder="Value" value={commentValue} onChange={(event) => setCommentValue(event.target.value)}/>
              <button type="submit" disabled={!commentValue.trim()}>Add</button>
            </form>
          </Panel>
          <Panel title="Structure">
            <div className="row wrap">
              <button type="button" onClick={splitSelected} disabled={chosen.split !== undefined} title="Split this domain around an inserted X">Insert within domain</button>
              {chosen.split !== undefined && <button type="button" disabled={!isIsolatedAbmlSplit(current.molecule, active)} onClick={() => edit((molecule) => clearAbmlSplit(molecule, active))}>Clear split</button>}
              <button type="button" onClick={() => edit((molecule) => copyAbmlChain(numberAbmlForEditing(molecule), active.chain))}>Copy chain</button>
              <button type="button" disabled={!pins[active.key]} onClick={() => unpin(active.key)}>Release pin</button>
              <button type="button" className="danger" onClick={deleteSelected} title="Delete the domain (Delete key)"><Icon name="trash"/>Delete</button>
            </div>
          </Panel>
          </fieldset>
        </div> : <Panel title="Summary">
          <dl className="summary">
            <div><dt>Chains</dt><dd>{summary.chainCount}</dd></div>
            <div><dt>Domains</dt><dd>{summary.domainCount}</dd></div>
            <div><dt>Binding sites</dt><dd>{summary.bindingSites.length}</dd></div>
            <div><dt>{summary.inferredBindingSiteCount ? 'Inferred valency' : 'Valency'}</dt><dd>{summary.valency ?? 'Unresolved'}</dd></div>
            <div><dt>Disulfides</dt><dd>{summary.disulfideCount}</dd></div>
            <div><dt>Conjugation sites</dt><dd>{summary.payloadSites}</dd></div>
          </dl>
          {summary.inferredBindingSiteCount > 0 && <p className="hint">{summary.inferredBindingSiteCount} sites inferred from shared light chains. Review physical chain copy counts.</p>}
          <div className="row wrap">
            <button type="button" disabled={!canEdit || !displayModel.chains.length} onClick={() => edit((molecule) => autoPairAbml(numberAbmlForEditing(molecule)))} title="Pair complementary domains automatically">Auto-pair</button>
            <button type="button" className="toggle" aria-pressed={displayModel.adc} disabled={!canEdit || !displayModel.chains.length} onClick={() => edit((molecule) => ({ ...molecule, adc: !molecule.adc }))} title="Mark the molecule as a non-specific ADC">ADC</button>
          </div>
          <p className="hint">Select a domain on the diagram or in the chain list to edit it.</p>
        </Panel>}
        {!active && presetPanel}

      </aside>}
    </main>
  </div>;
}

function addressLabel(node: DiagramNode) { return `Chain ${node.chain + 1}, ${node.domain.type}${node.domain.id === undefined ? '' : ` (${node.domain.id})`}`; }

function SequenceField({ kind, value, onCommit }: { kind: AbmlSequenceKind; value: string; onCommit: (value: string) => boolean }) {
  const [draft, setDraft] = useState(value);
  const latest = useRef(value);
  useEffect(() => { latest.current = value; setDraft(value); }, [value]);
  return <textarea aria-label={`Domain ${kind}`} rows={2} spellCheck={false} value={draft} onChange={(event) => { latest.current = event.target.value; setDraft(event.target.value); }} onBlur={() => {
    if (!onCommit(latest.current)) { latest.current = value; setDraft(value); }
  }}/>;
}
