import { createPortal } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, CSSProperties, DragEvent, PointerEvent, ReactElement } from 'react';
import {
  ABML_COMMENT_KEYS, ABML_DOMAIN_TYPES, ABML_PRESETS, hasAbmlPreset, assembleChains, disulfideEditWarnings, changeFrLightType, getDomainLightType, getJunctionEdit, reviewFcSubclassBatch, applyJunctionEdit, rebaseJunctionStructure, describeDomainMutations, visibleAbmlComments, MOD_TERM_LABELS,
  autoPairAbml, clearAbmlSplit, copyAbmlChain, createAbmlDomain, deleteAbmlDomain, deleteAbmlDomains, duplicateAbmlDomain, insertAbmlDomains, insertDomainAcrossChains, isDomainModifierAllowed, isIsolatedAbmlSplit, setAbmlDomainType, setAbmlPair, setDomainAseq, supportsDomainSpecificity,
  annotateCrossMabArm, crossMabDetails, disulfideKey, editAbmlDisulfide, exchangeCrossMabArm, fabCrossoverTopology, layoutAbml, newAbmlComment, residueDisulfideDetails,
  bindDomainAnnotations, bindDomainAnnotationsSync, carryForwardDomainAnnotations, classificationReviewGroups, resolveClassificationReview, domainAnnotationRequest, extractDomainSequences, fabSubclassBondWarnings, parseAbml, remapDomainAnnotations, retainDomainAnnotations, retainDomainSequences, numberAbmlForEditing, renderAbmlDomainIcon, renderAbmlLegend, renderAbmlDiagram, renderAbmlSvg, serializeAbml, serializePortableAbml, serializeStructureAbml, summarizeAbml, updateAbmlDomainGroup, updateAbmlDomains, validatedStructureAnnotations,
  MAX_MOLECULE_NAME_LENGTH, normalizeMoleculeName, clearNonIggSubclasses, findNonIggConstantDomains,
} from '@multiab/core';
import type { AbmlComment, AbmlDomain, AbmlDomainType, AbmlModifier, AbmlMolecule, ChainRole, ClassificationReviewGroup, CrossMabDetails, DiagramNode, DomainAddress, DomainAnnotation, HumanSubclass, HumanLightType, StructureAnnotations } from '@multiab/core';
import { assess, attachAutomaticNumbering, canSetFcSubclass, keepsImportedSequence, jumpToHistory, libraryProject, loadHistory, matchesNumberingTarget, pinLayout, readSvgMetadata, record, recordNumberingResult, relaxPins, sequenceProvenance, splitAbmlSequences, STORAGE_KEY, svgMetadata, travel } from './editor-state';
import { ChainSequencePanel, SequenceColorHelp, type ChainView } from './chain-sequence-panel';
import { sequenceReportDiagram } from './chain-sequence-report';
import { CrossMabArmList, CrossMabPanel } from './crossmab-panel';
import { FcMutationPanel, type MutationDisclosureOverrides } from './fc-mutation-panel';
import { JunctionControls } from './junction-controls';
import type { EditorProject, EditorProvenance, EditorSnapshot, History, NumberingTarget, Offset } from './editor-state';
import { diagramPng, exportDiagram } from './export';
import { GalleryPanel } from './gallery-panel';
import { LibraryPanel } from './library-panel';
import { SequenceImport } from './sequence-import';
import { VhhReview } from './vhh-review';
import { domainNumberingMessages, sequenceImportText } from './sequence-import-language';
import type { HistoryAction, LanguagePreference } from './sequence-import-language';
import { annotateDomain, loadAnnotationEndpoint, rememberAnnotationEndpoint } from './sequence-request';
import { ButtonHints, DOMAIN_NAMES, DomainChip, HintButton, Icon, IconButton, Panel, ResizeHandle, domainFamily, useConfirmDialog } from './ui';
import type { ToastNotification } from './ui';
import { LAYOUT_KEY, LAYOUT_SIZES, loadLayout, type LayoutSize } from './editor-layout';

interface Drag { readonly pointer: number; readonly key?: string; readonly origin: Offset; readonly start: Offset; readonly scale: number; readonly inspect: boolean }
const ZERO = { x: 0, y: 0 };
const TYPING_INTERVAL = 750;
const MAX_ABML_BYTES = 2_000_000;
const MAX_PROJECT_SVG_BYTES = 32_000_000;
const PANEL_KEY = 'multiab.panels.v1';
const clampZoom = (value: number) => Math.max(.15, Math.min(5, value));
const FORMATS = ['svg', 'png', 'pdf'] as const;
const LAYERS = ['Labels', 'Comments', 'Glycans'] as const;
const RESOLVE_OVERLAPS_HINT = 'Keep pinned domains fixed and move overlapping unpinned domains down';
const RELEASE_PINS_HINT = 'Release all manual positions while keeping the current zoom and pan';
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = MAC ? '⌘' : 'Ctrl';

const PALETTE: readonly { name: string; types: readonly AbmlDomainType[] }[] = [
  { name: 'Heavy', types: ['VH', 'CH1', 'H', 'CH2', 'CH3', 'CH4', 'CHS'] },
  { name: 'Light', types: ['VL', 'CL'] },
  { name: 'Single domain', types: ['VHH'] },
  { name: 'Other', types: ['L', 'X', 'C', 'J'] },
];

const MODIFIER_NAMES: Record<AbmlModifier, string> = {
  '>': 'Knob', '@': 'Hole', '+': 'Positive charge pair', '_': 'Negative charge pair',
  '!': 'Glycosylation removed (CH2 only)', '*': 'Other engineered change',
};

const ROLE_NAMES: Record<ChainRole, string> = {
  fc: 'Fc chain', light: 'Light chain', fab: 'Fab fragment', scfv: 'scFv', vhh: 'Single-domain chain', fusion: 'Fusion chain', other: 'Chain',
};

const SHORTCUTS: readonly [string, string][] = [
  [`${MOD} Z`, 'Undo'], [MAC ? '⌘ ⇧ Z' : 'Ctrl Y', 'Redo'], ['Delete', 'Delete the selected domain'],
  ['← →', 'Previous or next domain in the chain'], ['↑ ↓', 'Same position in the previous or next chain'], ['Esc', 'Clear the selection'],
  ['F', 'Fit the diagram'], ['+ −', 'Zoom in or out'], ['0', 'Zoom to 100%'], ['Shift-click a type', 'Insert before the selection'],
  ['Double-click a domain', 'Release its pin'],
];

type InsertMode = 'after' | 'before' | 'chain';
const SOURCE_TABS = ['source', 'library', 'gallery'] as const;
type SourceTab = typeof SOURCE_TABS[number];
const TAB_LABELS: Record<SourceTab, string> = { source: 'AbML', library: 'Library', gallery: 'Gallery' };
const INSPECTOR_TABS = ['info', 'modification', 'legend'] as const;
type InspectorTab = typeof INSPECTOR_TABS[number];
const INSPECTOR_LABELS: Record<InspectorTab, string> = { info: 'Info', modification: 'Modification', legend: 'Legend' };

interface EditorProps extends LanguagePreference {
  batch?: { id: string; history: History; annotationEndpoint?: string; onHistoryChange: (history: History) => void; onBack: () => void };
  theme: 'light' | 'dark';
  active: boolean;
  toolbar: HTMLDivElement | null;
  notify: (toast?: ToastNotification) => void;
}

function loadPanels() {
  let value: unknown;
  try {
    value = JSON.parse(localStorage.getItem(PANEL_KEY) ?? '{}');
  } catch {
    return { source: true, inspector: true };
  }
  if (value && typeof value === 'object') return { source: !('source' in value) || value.source !== false, inspector: !('inspector' in value) || value.inspector !== false };
  return { source: true, inspector: true };
}

function editable(target: EventTarget | null) {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable);
}

export function Editor({ batch, active: workspaceActive, toolbar, notify: publishToast, theme, language, onLanguageChange }: EditorProps): ReactElement {
  const [history, setHistory] = useState(() => batch?.history ?? loadHistory());
  const { text, validText, pins, sequences, annotations, domainAnnotations, moleculeName } = history.present;
  const [nameDraft, setNameDraft] = useState<string>();
  const t = sequenceImportText(language);
  const [annotationEndpoint, setAnnotationEndpoint] = useState(loadAnnotationEndpoint);
  const [refreshingDomain, setRefreshingDomain] = useState<number>();
  const numberingGeneration = useRef(0);
  const pendingNumbering = useRef<{ controller: AbortController; target: NumberingTarget } | undefined>(undefined);
  const automaticNumbering = useRef(new Map<AbortController, readonly NumberingTarget[]>());
  const [hoveredChains, setHoveredChains] = useState<readonly number[]>();
  const [selected, setSelected] = useState<string>();
  const [insertMode, setInsertMode] = useState<InsertMode>('after');
  const [display, setDisplay] = useState({ Labels: true, Comments: true, Glycans: true });
  const [{ zoom, pan, center }, setView] = useState({ zoom: 1, pan: ZERO, center: ZERO });
  const [panels, setPanels] = useState(loadPanels);
  const [layout, setLayout] = useState(loadLayout);
  const [resizing, setResizing] = useState<LayoutSize>();
  const panelId = useId();
  const [libraryOpened, setLibraryOpened] = useState(false);
  const [tab, setTab] = useState<SourceTab>('source');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('info');
  const [mutationDisclosure, setMutationDisclosure] = useState<MutationDisclosureOverrides>({});
  const { confirm, confirmDialog } = useConfirmDialog();
  const latestHistory = useRef(history);
  const latestSnapshot = useRef(history.present);
  useLayoutEffect(() => {
    latestHistory.current = history;
    latestSnapshot.current = history.present;
    batch?.onHistoryChange(history);
  }, [batch, history]);
  async function confirmCurrent(options: Parameters<typeof confirm>[0]): Promise<boolean> {
    const snapshot = history.present;
    return snapshot === latestSnapshot.current && await confirm(options) && snapshot === latestSnapshot.current;
  }
  const [sequenceOpen, setSequenceOpen] = useState(false);
  const [drawer, setDrawer] = useState<'sequences' | 'palette' | 'history'>();
  const historyOpen = drawer === 'history';
  const currentHistoryButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const button = currentHistoryButton.current;
    const list = button?.closest('ol');
    if (!button || !list) return;
    const current = button.getBoundingClientRect();
    const frame = list.getBoundingClientRect();
    if (current.bottom > frame.bottom) list.scrollTop += current.bottom - frame.bottom;
    else if (current.top < frame.top) list.scrollTop += current.top - frame.top;
  }, [historyOpen, history.past.length]);
  const chainsOpen = drawer === 'sequences';
  const paletteOpen = drawer === 'palette';
  const [chainView, setChainView] = useState<ChainView>('all');
  const [helpOpen, setHelpOpen] = useState(false);
  const [dropping, setDropping] = useState(false);
  const lastTyping = useRef<number | undefined>(undefined);
  const pendingFit = useRef(true);
  const manualView = useRef(false);
  const lastFitSize = useRef<Offset | undefined>(undefined);
  const [, setViewportSize] = useState(ZERO);
  const [dragging, setDragging] = useState<{ key: string; offset: Offset }>();
  const [specificityDraft, setSpecificityDraft] = useState<string>();
  const [commentError, setCommentError] = useState<string>();
  const [notice, setNotice] = useState('');
  const announcedNotice = useRef('');
  const [partner, setPartner] = useState('');
  const [commentKey, setCommentKey] = useState<AbmlComment['key']>('NOTE');
  const [commentValue, setCommentValue] = useState('');
  const drag = useRef<Drag | undefined>(undefined);
  const pressedModule = useRef<string | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const layoutMenu = useRef<HTMLDetailsElement>(null);
  const layoutTrigger = useRef<HTMLElement>(null);
  const helpButton = useRef<HTMLButtonElement>(null);
  const helpClose = useRef<HTMLButtonElement>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => undefined);

  const initialWarnings = useRef(domainNumberingMessages(language, history.present.domainNumberingIssues));
  useEffect(() => {
    if (initialWarnings.current.length) publishToast({ message: initialWarnings.current.join(' '), tone: 'warning' });
    const jobs = automaticNumbering.current;
    return () => {
      pendingNumbering.current?.controller.abort();
      for (const controller of jobs.keys()) controller.abort();
      jobs.clear();
    };
  }, [publishToast]);

  useEffect(() => {
    if (!workspaceActive) cancelNumberingRefresh();
  }, [workspaceActive]);

  useEffect(() => {
    if (batch) return;
    const { actionLabel: _, ...project } = history.present;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(project)); }
    catch { console.warn('Could not save the Editor document to browser storage.'); }
  }, [batch, history.present]);

  useEffect(() => {
    try { localStorage.setItem(PANEL_KEY, JSON.stringify(panels)); }
    catch { console.warn('Could not save the Editor panel preferences.'); }
  }, [panels]);

  useEffect(() => {
    if (resizing) return;
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); }
    catch { console.warn('Could not save the Editor layout preferences.'); }
  }, [layout, resizing]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    function wheel(event: WheelEvent) {
      if (!viewport || !event.deltaY || drag.current || !viewport.querySelector('svg')) return;
      event.preventDefault();
      manualView.current = true;
      const rect = viewport.getBoundingClientRect();
      const cursor = { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
      setView((prior) => {
        const nextZoom = clampZoom(prior.zoom * Math.exp(-pixels * .002));
        if (nextZoom === prior.zoom) return prior;
        const scale = nextZoom / prior.zoom;
        return { ...prior, zoom: nextZoom, pan: { x: cursor.x + (prior.pan.x - cursor.x) * scale, y: cursor.y + (prior.pan.y - cursor.y) * scale } };
      });
    }
    viewport.addEventListener('wheel', wheel, { passive: false });
    return () => viewport.removeEventListener('wheel', wheel);
  }, []);

  useEffect(() => {
    // One listener per editor. A hidden editor (the main one while a batch row is open) ignores keys.
    const listener = (event: KeyboardEvent): void => { if (rootRef.current && !rootRef.current.closest('[inert]')) keyHandler.current(event); };
    const dismissLayout = (event: globalThis.PointerEvent): void => {
      const menu = layoutMenu.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };
    window.addEventListener('keydown', listener);
    document.addEventListener('pointerdown', dismissLayout, true);
    return () => {
      window.removeEventListener('keydown', listener);
      document.removeEventListener('pointerdown', dismissLayout, true);
    };
  }, []);

  const hasPins = Object.keys(pins).length > 0;
  const current = useMemo(() => assess(text, sequences), [text, sequences]);
  const hasErrors = current.diagnostics.some(({ severity }) => severity === 'error');
  const vhhReviews = useMemo(() => hasErrors ? [] : classificationReviewGroups(current.molecule, history.present.domainAnnotations),
    [current, hasErrors, history.present.domainAnnotations]);
  const nonIgg = useMemo(() => hasErrors ? [] : findNonIggConstantDomains(current.molecule), [current, hasErrors]);
  const displayModel = useMemo(() => assess(validText, sequences).molecule, [validText, sequences]);
  const bindings = useMemo(() => domainAnnotations?.length ? bindDomainAnnotationsSync(displayModel, domainAnnotations) : undefined,
    [displayModel, domainAnnotations]);
  const euByDomain = useMemo(() => bindings && new Map([...bindings].flatMap(([id, { eu }]) => eu ? [[id, eu] as const] : [])), [bindings]);
  useEffect(() => {
    const jobs = automaticNumbering.current;
    return () => {
      pendingNumbering.current?.controller.abort();
      for (const controller of jobs.keys()) controller.abort();
      jobs.clear();
    };
  }, []);
  const summary = useMemo(() => summarizeAbml(displayModel, annotations), [displayModel, annotations]);
  const automatic = useMemo(() => layoutAbml(displayModel, false, bindings), [displayModel, bindings]);
  const committedLayout = useMemo(() => pinLayout(automatic, pins), [automatic, pins]);
  const frame = useMemo(() => dragging ? pinLayout(automatic, { ...pins, [dragging.key]: dragging.offset }) : committedLayout,
    [automatic, committedLayout, dragging, pins]);
  const active = frame.nodes.find(({ key }) => key === selected);
  const arms = useMemo(() => crossMabDetails(displayModel, annotations), [displayModel, annotations]);
  const activeArm = active && arms.find(({ arm }) => arm.ch1 === active.domain.id || arm.cl === active.domain.id);
  const residueBonds = useMemo(() => residueDisulfideDetails(displayModel, annotations), [displayModel, annotations]);
  const selectedResidueBonds = residueBonds.filter(({ bond, leftPosition, rightPosition }) => {
    if (bond.left.domainId !== active?.domain.id && bond.right.domainId !== active?.domain.id) return false;
    if (!activeArm?.bondPositions) return true;
    const { arm, bondPositions } = activeArm;
    return !((bond.left.domainId === arm.ch1 && bond.right.domainId === arm.cl && leftPosition === bondPositions.ch1 && rightPosition === bondPositions.cl)
      || (bond.right.domainId === arm.ch1 && bond.left.domainId === arm.cl && rightPosition === bondPositions.ch1 && leftPosition === bondPositions.cl));
  });
  const bondTargets = active && active.domain.split === undefined
    ? frame.nodes.filter((node) => node.key !== active.key && node.domain.split === undefined
      && (node.domain.id === undefined || node.domain.id !== active.domain.id)) : [];
  const bondTarget = bondTargets.find(({ key }) => key === partner);
  const fromId = active?.domain.id;
  const toId = bondTarget?.domain.id;
  const bondPair = fromId === undefined || toId === undefined ? undefined : disulfideKey(fromId, toId);
  const referenceBond = bondPair !== undefined && activeArm && disulfideKey(activeArm.arm.ch1, activeArm.arm.cl) === bondPair
    ? activeArm.arm.bond : undefined;
  const declaredBond = frame.edges.find(({ from, to, kind, disulfides }) => kind === 'interaction' && disulfides > 0
    && ((from === active?.key && to === bondTarget?.key) || (from === bondTarget?.key && to === active?.key)))?.disulfides;
  const bondStatus = referenceBond === 'annotated' ? 'Annotated' : declaredBond ? 'Declared in AbML' : '';
  const hingeBond = active?.domain.type === 'H' && bondTarget?.domain.type === 'H';
  const [bondCount, setBondCount] = useState('');
  const options = useMemo(() => ({ theme, labels: display.Labels, comments: display.Comments, glycans: display.Glycans, layout: frame, automaticLayout: automatic,
    interactive: true, ...(annotations ? { annotations } : {}), ...(bindings ? { bindings } : {}),
    ...(selected === undefined ? {} : { selected }) }), [theme, display, frame, automatic, selected, annotations, bindings]);
  const legend = useMemo(() => renderAbmlLegend(theme), [theme]);
  const paletteGlyphs = useMemo(() => new Map(PALETTE.flatMap(({ types }) => types.map((type) => [type, renderAbmlDomainIcon(type, theme)]))), [theme]);
  const { svg, bounds } = useMemo(() => renderAbmlDiagram(displayModel, options), [displayModel, options]);
  useEffect(() => {
    const diagram = viewportRef.current?.querySelector('.diagram');
    if (!diagram) return;
    const chains = new Set(hoveredChains?.map(String));
    diagram.toggleAttribute('data-highlighting', chains.size > 0);
    for (const element of diagram.querySelectorAll('[data-chain]')) {
      element.toggleAttribute('data-chain-highlight', chains.has(element.getAttribute('data-chain') ?? ''));
    }
  }, [hoveredChains, svg]);
  const canEdit = !hasErrors;
  const effectiveInsert: InsertMode = active ? insertMode : 'chain';

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const measure = (): void => {
      setViewportSize({ x: viewport.clientWidth, y: viewport.clientHeight });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !frame.nodes.length || drag.current) return;
    const resized = viewport.clientWidth !== lastFitSize.current?.x || viewport.clientHeight !== lastFitSize.current?.y;
    if (pendingFit.current || (resized && !manualView.current)) fit();
  });

  function cancelNumberingRefresh(cancelAutomatic = true): void {
    numberingGeneration.current++;
    pendingNumbering.current?.controller.abort();
    pendingNumbering.current = undefined;
    setRefreshingDomain(undefined);
    if (cancelAutomatic) {
      for (const controller of automaticNumbering.current.keys()) controller.abort();
      automaticNumbering.current.clear();
    }
  }

  async function refreshNumbering(chain: number, index: number): Promise<void> {
    if (!canEdit) return;
    const input = domainAnnotationRequest(current.molecule, chain, index);
    if (!input) { setNotice('Numbering requires an unambiguous domain with a valid ASEQ.'); return; }
    cancelNumberingRefresh(false);
    const generation = numberingGeneration.current;
    const controller = new AbortController();
    const target = { chain, index, input };
    pendingNumbering.current = { controller, target };
    setRefreshingDomain(input.domain_id);
    setNotice('');
    const isCurrent = () => generation === numberingGeneration.current && !controller.signal.aborted;
    try {
      const annotation = await annotateDomain(input, batch?.annotationEndpoint ?? annotationEndpoint, controller.signal);
      if (!isCurrent()) return;
      const binding = (await bindDomainAnnotations(current.molecule, [annotation])).get(input.domain_id);
      if (!binding || binding.stale.length) throw new Error('The sequence service returned numbering that does not match the requested domain.');
      if (!isCurrent()) return;
      lastTyping.current = undefined;
      setHistory(prior => isCurrent() ? recordNumberingResult(prior, target, annotation) : prior);
      if (binding.status === 'unavailable') notify('The sequence service could not number this domain.', 'warning');
      else setNotice('Updated the domain numbering.');
    } catch (error) {
      if (!isCurrent()) return;
      notify(error instanceof DOMException && error.name === 'TimeoutError' ? 'The sequence service timed out. Try again.'
        : error instanceof TypeError ? 'Could not reach the sequence service. Check that it is running and allows this site.'
        : error instanceof Error ? error.message : 'Numbering refresh failed.', 'error');
    } finally {
      if (isCurrent()) {
        pendingNumbering.current = undefined;
        setRefreshingDomain(undefined);
      }
    }
  }

  async function autoNumberDomains(molecule: AbmlMolecule, addresses: readonly DomainAddress[]): Promise<void> {
    const targets = addresses.flatMap(({ chain, index }) => {
      const input = domainAnnotationRequest(molecule, chain, index);
      return input ? [{ chain, index, input }] : [];
    });
    if (!targets.length) return;
    const groups = new Map<string | number, NumberingTarget[]>();
    for (const target of targets) {
      const { domain_type, aseq, domain_id } = target.input;
      const key = ['VH', 'VL', 'VHH'].includes(domain_type) ? `${domain_type}:${aseq}` : domain_id;
      const grouped = groups.get(key);
      if (grouped) grouped.push(target);
      else groups.set(key, [target]);
    }
    const controller = new AbortController();
    const jobs = automaticNumbering.current;
    jobs.set(controller, targets);
    const queue = [...groups.values()];
    const results: { target: NumberingTarget; annotation: DomainAnnotation }[] = [];
    let unavailable = 0;
    setNotice('Saved sequence. Auto-numbering…');
    async function numberGroup(): Promise<void> {
      while (queue.length && !controller.signal.aborted) {
        const group = queue.shift()!;
        const { input } = group[0]!;
        try {
          const annotation = await annotateDomain(input, batch?.annotationEndpoint ?? annotationEndpoint, controller.signal);
          if (controller.signal.aborted) return;
          const binding = (await bindDomainAnnotations(molecule, [annotation])).get(input.domain_id);
          if (annotation.domain_id !== input.domain_id || !binding || binding.stale.length || binding.status === 'unavailable') {
            unavailable += group.length;
            continue;
          }
          for (const target of group) results.push({ target, annotation: { ...annotation, domain_id: target.input.domain_id } });
        } catch {
          if (!controller.signal.aborted) unavailable += group.length;
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(2, queue.length) }, numberGroup));
    const latest = [...jobs.keys()].at(-1) === controller;
    jobs.delete(controller);
    if (controller.signal.aborted) return;
    if (results.length) setHistory(prior => controller.signal.aborted ? prior : attachAutomaticNumbering(prior, results));
    if (latest) setNotice(unavailable ? 'Saved sequence. Auto-numbering unavailable for some domains; check the sequence service.' : 'Saved sequence and updated numbering.');
  }

  function notify(message: string, tone: ToastNotification['tone'], undoFrom?: EditorSnapshot): void {
    announcedNotice.current = message;
    setNotice(message);
    publishToast({ message, tone, ...(undoFrom ? { action: () => {
      if (latestHistory.current.past.at(-1) === undoFrom && !rootRef.current?.closest('[inert]')) undo('undo');
      else publishToast();
    } } : {}) });
  }

  function changeAnnotationEndpoint(endpoint: string): void {
    rememberAnnotationEndpoint(endpoint);
    setAnnotationEndpoint(endpoint);
  }

  function saveName(value: string): void {
    setNameDraft(undefined);
    const name = normalizeMoleculeName(value);
    if (name === (moleculeName ?? '')) return;
    lastTyping.current = undefined;
    publishToast();
    setHistory(prior => {
      const { moleculeName: _, ...snapshot } = prior.present;
      return record(prior, { ...snapshot, ...(name ? { moleculeName: name } : {}) }, false, 'historyRename');
    });
  }

  function commitText(value: string, retainPins = false, typing = false, annotationInput?: StructureAnnotations | null,
    domainAnnotationInput?: readonly DomainAnnotation[] | 'carry' | null, project?: Pick<EditorProject, 'sequences' | 'provenance' | 'pins' | 'moleculeName'>,
    actionLabel: HistoryAction = 'historySource'): void {
    publishToast();
    const now = performance.now();
    const merge = typing && lastTyping.current !== undefined && now - lastTyping.current <= TYPING_INTERVAL;
    lastTyping.current = typing ? now : undefined;
    const split = typing ? { abml: value, sequences: project?.sequences } : splitAbmlSequences(value, project?.sequences);
    const hasExplicitSequences = !typing && ((project !== undefined && 'sequences' in project) || split.abml !== value);
    const baseSequences = hasExplicitSequences ? split.sequences : latestSnapshot.current.sequences;
    const previousMolecule = parseAbml(latestSnapshot.current.validText).molecule;
    const previewParsed = parseAbml(split.abml);
    const previewSequences = hasExplicitSequences ? baseSequences : retainDomainSequences(previewParsed.molecule, baseSequences, previousMolecule);
    const result = assess(split.abml, previewSequences);
    const valid = !result.diagnostics.some(({ severity }) => severity === 'error');
    const pending = pendingNumbering.current;
    if (pending && (!valid || !matchesNumberingTarget(result.molecule, pending.target))) cancelNumberingRefresh(false);
    for (const [controller, targets] of automaticNumbering.current) {
      if (valid && targets.some(target => matchesNumberingTarget(result.molecule, target))) continue;
      controller.abort();
      automaticNumbering.current.delete(controller);
    }
    setHistory((prior) => {
      const priorValid = parseAbml(prior.present.validText).molecule;
      const priorSequences = hasExplicitSequences ? split.sequences : prior.present.sequences;
      const parsed = parseAbml(split.abml);
      const retainedSequences = hasExplicitSequences ? priorSequences : retainDomainSequences(parsed.molecule, priorSequences, priorValid);
      const assessed = assess(split.abml, retainedSequences);
      const isValid = !assessed.diagnostics.some(({ severity }) => severity === 'error');
      const unrelated = isValid && typing && Boolean(prior.present.provenance?.backendAnnotation)
        && !keepsImportedSequence(assess(prior.present.validText, prior.present.sequences).molecule, assessed.molecule);
      const nextSequences = isValid ? (unrelated ? undefined : retainedSequences) : prior.present.sequences;
      const next = isValid ? validatedStructureAnnotations(assessed.molecule, annotationInput === undefined && !unrelated ? prior.present.annotations : annotationInput ?? undefined)
        : prior.present.annotations;
      const records = unrelated ? undefined : prior.present.domainAnnotations;
      let domains = records;
      if (isValid) {
        if (domainAnnotationInput === 'carry') {
          domains = records && carryForwardDomainAnnotations(assess(prior.present.validText, prior.present.sequences).molecule, assessed.molecule, records);
        } else if (domainAnnotationInput !== undefined) domains = domainAnnotationInput ?? undefined;
        else if (records) domains = retainDomainAnnotations(assessed.molecule, records);
      }
      const source = (isValid && project?.provenance) || (unrelated ? { source: 'abml-paste' as const } : prior.present.provenance);
      const name = isValid && project ? project.moleculeName ?? (batch ? prior.present.moleculeName : undefined) : prior.present.moleculeName;
      return record(prior, { text: split.abml, validText: isValid ? split.abml : prior.present.validText, pins: retainPins || !isValid ? prior.present.pins : project?.pins ?? {},
        ...(nextSequences?.length ? { sequences: nextSequences } : {}),
        ...(name ? { moleculeName: name } : {}),
        ...(next ? { annotations: next } : {}), ...(domains?.length ? { domainAnnotations: domains } : {}),
        ...(source ? { provenance: source } : {}) }, merge, actionLabel);
    });
  }

  function loadText(value: string, label: string, { sequences: projectSequences, annotations, domainAnnotations, domainNumberingIssues, ...project }: EditorProject): void {
    const split = splitAbmlSequences(value, projectSequences);
    const issue = assess(split.abml, split.sequences).diagnostics.find(({ severity }) => severity === 'error');
    if (issue) { notify(`Could not load ${label}. ${issue.message}`, 'error'); return; }
    cancelNumberingRefresh();
    setNameDraft(undefined);
    commitText(split.abml, false, false, annotations ?? null, domainAnnotations ?? null,
      { ...project, sequences: split.sequences, provenance: project.provenance ?? { source: 'unknown' } }, 'historyLoad');
    select(undefined);
    pendingFit.current = true;
    const replaced = Boolean(text || validText || moleculeName) && project.provenance?.source === 'library';
    const warnings = domainNumberingMessages(language, domainNumberingIssues);
    if (warnings.length) notify(warnings.join(' '), 'warning');
    else notify(project.provenance?.source === 'library' ? t('libraryLoaded', { title: label }) : `Loaded ${label}.`,
      'success', replaced ? history.present : undefined);
  }

  function resolveVhh(group: ClassificationReviewGroup, action: 'keep' | 'switch'): void {
    if (!canEdit || !history.present.domainAnnotations) return;
    const { molecule, domainAnnotations } = resolveClassificationReview(
      current.molecule, history.present.domainAnnotations, group, action);
    commitText(action === 'keep' ? text : serializeStructureAbml(molecule), true, false, undefined, domainAnnotations,
      action === 'keep' ? undefined : { sequences: extractDomainSequences(molecule) },
      action === 'keep' ? 'historyVhhKeep' : 'historyVhhSwitch');
  }

  function clearNonIggTags(): void {
    const next = clearNonIggSubclasses(current.molecule);
    commitText(serializeStructureAbml(next), true, false, undefined, undefined, { sequences: extractDomainSequences(next) }, 'historyClearNonIgg');
    notify(t('nonIggCleared'), 'success', history.present);
  }

  function pasteAbml(event: ClipboardEvent<HTMLTextAreaElement>): void {
    const field = event.currentTarget;
    if (field.selectionStart !== 0 || field.selectionEnd !== field.value.length) return;
    const value = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    const { molecule, diagnostics } = assess(value);
    if (!molecule.chains.length || diagnostics.some(({ severity }) => severity === 'error')) return;
    event.preventDefault();
    loadText(value, 'pasted AbML', { provenance: { source: 'abml-paste' } });
  }

  function edit(change: (molecule: AbmlMolecule) => AbmlMolecule, retainPins = true, carryNumbering = false, actionLabel: HistoryAction = 'historyDomain'): boolean {
    if (!canEdit) return false;
    try {
      const next = change(current.molecule);
      const value = serializeStructureAbml(next);
      const nextSequences = extractDomainSequences(next);
      const issue = assess(value, nextSequences).diagnostics.find(({ severity }) => severity === 'error');
      if (issue) { setNotice(issue.message); return false; }
      commitText(value, retainPins, false, undefined, carryNumbering ? 'carry' : undefined, { sequences: nextSequences }, actionLabel);
      setNotice('');
      return true;
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not update the diagram.'); return false; }
  }

  async function exchangeArm(details: CrossMabDetails): Promise<void> {
    const next = exchangeCrossMabArm(text, details);
    if (next === text) return;
    if (!details.crossed && details.arm.upper === '' && details.arm.hingeSequence.startsWith('EPKSC')
      && !await confirmCurrent({
        title: 'Create CrossMab arm without upper-hinge transfer?',
        body: 'The IgG1 upper hinge EPKSC contains Cys220. With this edit, the CL cysteine and hinge Cys220 stay on the long chain and the short chain can lack its interchain cysteine.',
        confirmLabel: 'Create CrossMab arm',
      })) return;
    const affected = new Set([details.arm.ch1, details.arm.cl, details.arm.hinge]);
    const moved = new Set([details.arm.ch1, details.arm.cl, details.ch1JunctionLinker?.id]);
    const retainedBonds = (annotations?.disulfides ?? []).flatMap(bond => {
      const left = moved.has(bond.left.domainId);
      const right = moved.has(bond.right.domainId);
      if (left !== right) return [];
      return left ? [{ ...bond, evidence: 'predicted' as const }] : [bond];
    });
    const changed: StructureAnnotations = { version: 1, arms: (annotations?.arms ?? []).map((arm) =>
      arm === details.arm && arm.bond === 'annotated' ? { ...arm, bond: 'unknown' } : arm),
      disulfides: retainedBonds };
    const model = assess(next, sequences).molecule;
    const retained = domainAnnotations?.filter(record => !affected.has(record.domain_id)
      && !record.eu?.dependencies?.some(dependency => affected.has(dependency.domain_id)));
    commitText(next, true, false, changed, retained ?? null, undefined, 'historyCrossMab');
    const targets = model.chains.flatMap(({ domains }, chain) => domains.flatMap(({ id }, index) =>
      id !== undefined && (affected.has(id) || domainAnnotations?.some(record => record.domain_id === id && !retained?.includes(record))) ? [{ chain, index }] : []));
    if (targets.length) void autoNumberDomains(model, targets);
    select(`c${details.cl.chain}d${details.cl.index + Number(!!details.ch1JunctionLinker)}`);
    setNotice(details.crossed ? 'Restored the conventional arrangement on the selected arm.'
      : details.arm.upper ? 'Exchanged CH1 and its upper hinge with CL on the selected arm.' : 'Exchanged CH1 and CL on the selected arm.');
  }

  function annotateArm(upper: string | null, source: string, options: Parameters<typeof annotateCrossMabArm>[4]): boolean {
    if (!canEdit || active?.domain.id === undefined) return false;
    try {
      const domains = current.molecule.chains.flatMap(chain => chain.domains);
      const selected = active.domain;
      const ch1 = selected.type === 'CH1' ? selected : domains.find(domain => domain.type === 'CH1' && domain.id !== undefined
        && (selected.partners.includes(domain.id) || domain.partners.includes(selected.id!)));
      const ch1Eu = ch1?.id === undefined ? undefined : euByDomain?.get(ch1.id);
      const { molecule, arm, disulfides } = annotateCrossMabArm(current.molecule, active.domain.id, upper, source, {
        ...options, ...(annotations ? { annotations } : {}), ...(ch1Eu ? { ch1Eu } : {}),
      });
      const prior = (annotations?.arms ?? []).find(other => other.ch1 === arm.ch1 && other.cl === arm.cl && other.hinge === arm.hinge);
      const priorCh1 = prior?.endpoints?.ch1 ?? prior?.ch1Sequence.length;
      const sameSite = prior?.ch1Sequence === arm.ch1Sequence && (arm.endpoints?.ch1 ?? arm.ch1Sequence.length) === priorCh1;
      const updated = sameSite && prior?.eu !== undefined ? { ...arm, eu: prior.eu } : arm;
      const others = (annotations?.arms ?? []).filter((other) => other.ch1 !== arm.ch1 && other.cl !== arm.cl && other.hinge !== arm.hinge);
      commitText(serializeStructureAbml(molecule), true, false, { version: 1, arms: [...others, updated],
        ...(disulfides ? { disulfides } : {}) }, undefined, { sequences: extractDomainSequences(molecule) }, 'historyArm');
      setNotice('Saved the Fab annotation.');
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not record this annotation.');
      return false;
    }
  }

  function tidy(): void {
    try {
      const reordered = parseAbml(serializeAbml(current.molecule, { numbering: 'sequential' })).molecule;
      const value = serializeStructureAbml(reordered);
      const nextSequences = extractDomainSequences(reordered);
      const ids = new Map<number, number>();
      current.molecule.chains.forEach(({ domains }, chain) => domains.forEach(({ id }, index) => {
        const nextId = reordered.chains[chain]?.domains[index]?.id;
        if (id !== undefined && nextId !== undefined) ids.set(id, nextId);
      }));
      const remap = (id: number) => ids.get(id) ?? id;
      const next: StructureAnnotations | undefined = annotations && { version: 1, arms: annotations.arms.map((arm) => ({ ...arm,
        ch1: remap(arm.ch1), cl: remap(arm.cl), hinge: remap(arm.hinge) })),
        ...(annotations.disulfides ? { disulfides: annotations.disulfides.map(bond => ({ ...bond,
          left: { ...bond.left, domainId: remap(bond.left.domainId) }, right: { ...bond.right, domainId: remap(bond.right.domainId) } })) } : {}) };
      cancelNumberingRefresh();
      commitText(value, true, false, next, domainAnnotations && remapDomainAnnotations(domainAnnotations, ids), { sequences: nextSequences }, 'historyTidy');
    } catch (error) { setNotice(String(error)); }
  }

  function editSelected(update: (domain: AbmlDomain) => AbmlDomain, wholeSplit = false, actionLabel: HistoryAction = 'historyDomain'): boolean {
    if (!active) return false;
    return edit((molecule) => wholeSplit
      ? updateAbmlDomainGroup(molecule, active, update)
      : updateAbmlDomains(molecule, (domain, address) => address.chain === active.chain && address.index === active.index ? update(domain) : domain), true, false, actionLabel);
  }

  async function editDomainSequence(targets: readonly DomainAddress[], sequence: string): Promise<boolean> {
    if (!canEdit) return false;
    try {
      const { molecule, domainIds } = setDomainAseq(current.molecule, targets, sequence, euByDomain, bindings);
      const value = serializeStructureAbml(molecule);
      const nextSequences = extractDomainSequences(molecule);
      const issue = assess(value, nextSequences).diagnostics.find(({ severity }) => severity === 'error');
      if (issue) { setNotice(issue.message); return false; }
      const before = new Map(current.molecule.sequences.filter(record => record.kind === 'ASEQ').map(record => [record.id, record.value]));
      const after = new Map(molecule.sequences.filter(record => record.kind === 'ASEQ').map(record => [record.id, record.value]));
      const changed = new Set(domainIds.filter(id => before.get(id) !== after.get(id)));
      const affected = new Set(changed);
      for (const annotation of domainAnnotations ?? []) {
        if (annotation.eu?.dependencies?.some(dependency => changed.has(dependency.domain_id))) affected.add(annotation.domain_id);
      }
      const remaining = domainAnnotations?.filter(annotation => !affected.has(annotation.domain_id));
      const previousBonds = annotations?.disulfides ?? [];
      function refreshEndpoint(endpoint: (typeof previousBonds)[number]['left']): (typeof previousBonds)[number]['left'] {
        const sequence = after.get(endpoint.domainId);
        return changed.has(endpoint.domainId) && before.get(endpoint.domainId) === endpoint.sequence
          && sequence?.length === endpoint.sequence.length && sequence[endpoint.position - 1] === 'C'
          ? { ...endpoint, sequence } : endpoint;
      }
      const refreshed = annotations?.disulfides?.length ? { ...annotations, disulfides: previousBonds.map(bond => ({
        ...bond, left: refreshEndpoint(bond.left), right: refreshEndpoint(bond.right),
      })) } : annotations;
      const nextStructure = validatedStructureAnnotations(molecule, refreshed);
      const droppedBonds = previousBonds.length - (nextStructure?.disulfides?.length ?? 0);
      let edited = molecule;
      if (droppedBonds > 0) {
        const retainedCounts = new Map<string, number>();
        for (const bond of nextStructure?.disulfides ?? []) {
          const key = disulfideKey(bond.left.domainId, bond.right.domainId);
          retainedCounts.set(key, (retainedCounts.get(key) ?? 0) + 1);
        }
        const lostCounts = new Map<string, { left: number; right: number; count: number }>();
        for (const { left, right } of previousBonds) {
          const key = disulfideKey(left.domainId, right.domainId);
          const endpoints = [left, right].filter(endpoint => changed.has(endpoint.domainId));
          if (!endpoints.some(endpoint => after.get(endpoint.domainId)?.[endpoint.position - 1] !== 'C')) continue;
          const old = lostCounts.get(key);
          lostCounts.set(key, { left: left.domainId, right: right.domainId, count: (old?.count ?? 0) + 1 });
        }
        if (lostCounts.size) {
          let removed = 0;
          for (const [key, loss] of lostCounts) {
            const domain = edited.chains.flatMap(chain => chain.domains).find(item => item.id === loss.left);
            const count = domain?.disulfides[domain.partners.indexOf(loss.right)] ?? 0;
            const next = Math.max(retainedCounts.get(key) ?? 0, count - loss.count, 0);
            if (next >= count) continue;
            edited = setAbmlPair(edited, loss.left, loss.right, next);
            removed += count - next;
          }
          if (removed && !await confirmCurrent({
            title: 'Save sequence and remove affected bonds?',
            body: `This edit removes cysteines from ${removed} declared disulfide bond${removed === 1 ? '' : 's'}.`,
            confirmLabel: 'Save sequence', danger: true,
          })) return false;
        }
      }
      commitText(serializeStructureAbml(edited), true, false, nextStructure ?? null, remaining ?? null, { sequences: extractDomainSequences(edited) }, 'historySequence');
      const numbering = edited.chains.flatMap(({ domains }, chain) => domains.flatMap(({ id }, index) =>
        id !== undefined && affected.has(id) ? [{ chain, index }] : []));
      if (numbering.length) void autoNumberDomains(edited, numbering);
      else setNotice(`Saved sequence for ${domainIds.length === 1 ? '1 domain' : `${domainIds.length} domains`}.`);
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not save the sequence.');
      return false;
    }
  }

  function insertDomains(targets: readonly DomainAddress[], mode: InsertMode, type: AbmlDomainType): readonly DomainAddress[] | undefined {
    if (!canEdit) return undefined;
    try {
      const { molecule, inserted } = mode !== 'chain' && targets.length > 1
        ? insertDomainAcrossChains(current.molecule, targets, mode, type)
        : insertAbmlDomains(current.molecule, targets, type, mode);
      if (!edit(() => molecule, false, false, 'historyInsert')) return undefined;
      const first = inserted[0];
      if (first) select(`c${first.chain}d${first.index}`);
      return inserted;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not insert the domain.');
      return undefined;
    }
  }

  function deleteSequenceDomains(targets: readonly DomainAddress[]): boolean {
    if (!edit(molecule => deleteAbmlDomains(molecule, targets), false, false, 'historyDelete')) return false;
    select(undefined);
    return true;
  }

  function insertType(type: AbmlDomainType, mode: InsertMode): void {
    if (mode === 'chain' || !active) insertDomains([], 'chain', type);
    else insertDomains([active], mode, type);
  }

  function clearCanvas(): void {
    cancelNumberingRefresh();
    setNameDraft(undefined);
    commitText('', false, false, null, null, { sequences: undefined, provenance: { source: 'unknown' } }, 'historyClear');
    select(undefined);
    pendingFit.current = true;
    notify('Canvas cleared. Undo restores the project.', 'success', history.present);
  }

  function duplicateSelected(): void {
    if (!active || active.domain.split !== undefined) return;
    if (edit((molecule) => duplicateAbmlDomain(molecule, active), false, false, 'historyDuplicate')) {
      select(`c${active.chain}d${active.index + 1}`);
      setNotice('Duplicated the selected domain.');
    }
  }

  function splitSelected() {
    if (!active) return;
    edit((raw) => {
      const molecule = numberAbmlForEditing(raw);
      return { ...molecule, chains: molecule.chains.map((chain, ci) => ci !== active.chain ? chain : {
        ...chain, domains: chain.domains.flatMap((domain, index) => index !== active.index || domain.split !== undefined ? [domain] :
          [{ ...domain, split: 1 }, createAbmlDomain('X'), { ...domain, split: 2, partners: [], disulfides: [], commentGroups: [], modifiers: [] }]),
      }) };
    }, false, false, 'historySplit');
  }

  function deleteSelected() {
    if (!active) return;
    if (edit((molecule) => deleteAbmlDomain(molecule, active), false, false, 'historyDelete')) select(undefined);
  }

  async function setFcSubclass(chains: readonly number[], subclass: HumanSubclass | null): Promise<void> {
    if (!canEdit || !canSetFcSubclass(history.present)) return;
    try {
      const review = reviewFcSubclassBatch(current.molecule, chains, subclass, euByDomain);
      if (review.conflicts.length && !await confirmCurrent({
        title: 'Change subclass and remove conflicting edits?',
        body: <><p>Changing reference subclass to {subclass ?? 'unspecified'} conflicts with these managed edits.</p>
          <ul>{review.conflicts.map((conflict, index) => <li key={index}>{conflict}</li>)}</ul></>,
        confirmLabel: 'Change subclass', danger: true,
      })) return;
      const warnings = chains.flatMap(chain => fabSubclassBondWarnings(review.molecule, chain));
      if (edit(() => review.molecule, true, true, 'historySubclass') && warnings.length) setNotice(warnings.join(' '));
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not change subclass.'); }
  }

  type JunctionChange = Parameters<typeof applyJunctionEdit>[3];
  async function changeJunction(chain: number, index: number, change: JunctionChange): Promise<void> {
    if (!canEdit) return;
    try {
      const next = applyJunctionEdit(current.molecule, chain, index, change);
      const updated = rebaseJunctionStructure(current.molecule, next, annotations, chain, index);
      const valid = validatedStructureAnnotations(next, updated);
      if (((annotations?.arms.length ?? 0) > (valid?.arms.length ?? 0)
        || (annotations?.disulfides?.length ?? 0) > (valid?.disulfides?.length ?? 0))
        && !await confirmCurrent({
          title: 'Apply junction edit and remove affected annotations?',
          body: 'This junction edit removes curated Fab boundary or cysteine evidence.',
          confirmLabel: 'Apply junction edit', danger: true,
        })) return;
      const value = serializeStructureAbml(next);
      const nextSequences = extractDomainSequences(next);
      const issue = assess(value, nextSequences).diagnostics.find(d => d.severity === 'error');
      if (issue) throw Error(issue.message);
      commitText(value, true, false, valid ?? null, 'carry', { sequences: nextSequences }, 'historyJunction');
      setNotice('Junction updated.');
      void autoNumberDomains(next, [{ chain, index }]);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not update the junction.'); }
  }

  async function setLightType(chain: number, index: number, type: HumanLightType | null): Promise<void> {
    if (!canEdit) return;
    const molecule = current.molecule;
    const domain = molecule.chains[chain]?.domains[index];
    if (!domain || (domain.type !== 'VL' && domain.type !== 'CL') || getDomainLightType(domain) === type) return;
    try {
      const resetJunction = domain.type === 'CL' && getJunctionEdit(domain)
        && !molecule.sequences.some(record => record.kind === 'ASEQ' && record.id === domain.id);
      if (resetJunction && !await confirmCurrent({
        title: 'Change light chain type?', body: 'Changing this CL reference resets its junction edit.',
        confirmLabel: 'Change light chain type', danger: true,
      })) return;
      edit(() => updateAbmlDomains(resetJunction ? applyJunctionEdit(molecule, chain, index, null) : molecule,
        (entry, address) => address.chain === chain && address.index === index ? changeFrLightType(entry, type) : entry), true, false, 'historyLightType');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not update the light type.'); }
  }

  async function changeDisulfide(enabled: boolean): Promise<void> {
    if (!canEdit || !active || !bondTarget) return;
    try {
      const count = enabled && hingeBond ? Number(bondCount || declaredBond || 2) : undefined;
      if (enabled && (!declaredBond || (count ?? 0) > declaredBond)) {
        const molecule = current.molecule;
        const warnings = disulfideEditWarnings(molecule, assembleChains(molecule, bindings), active, bondTarget, count ?? 1,
          residueBonds.map(({ bond }) => bond));
        if (warnings.length && !await confirmCurrent({
          title: 'Declare disulfide?', body: <ul>{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>,
          confirmLabel: 'Declare disulfide',
        })) return;
      }
      const next = editAbmlDisulfide(current.molecule, annotations, active, bondTarget, enabled, count);
      if (next.molecule === current.molecule && next.annotations === annotations) return;
      commitText(serializeStructureAbml(next.molecule), true, false, next.annotations ?? null, undefined, { sequences: extractDomainSequences(next.molecule) }, 'historyDisulfide');
      if (!enabled) setBondCount('');
      setNotice(enabled ? declaredBond ? 'Updated the disulfide count.' : 'Added a disulfide.' : 'Removed the disulfide.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not update the disulfide.');
    }
  }

  function select(key: string | undefined) {
    if (key !== selected) {
      setSpecificityDraft(undefined);
      setCommentError(undefined);
    }
    setSelected(key);
    setPartner('');
    setBondCount('');
  }

  function undo(direction: 'undo' | 'redo'): void {
    restoreHistory(prior => travel(prior, direction), t(direction));
  }

  function restoreHistory(transition: (prior: History) => History, message: string): void {
    const currentHistory = latestHistory.current;
    const next = transition(currentHistory);
    if (next === currentHistory) return;
    setNameDraft(undefined);
    cancelNumberingRefresh();
    lastTyping.current = undefined;
    publishToast();
    setNotice(message);
    setHistory(transition);
    if (selected) {
      const target = assess(next.present.validText).molecule;
      if (!target.chains.some(({ domains }, chain) => domains.some((_, index) => `c${chain}d${index}` === selected))) select(undefined);
    }
    setSpecificityDraft(undefined);
    setCommentError(undefined);
  }

  function fit(): void {
    const target = viewportRef.current;
    if (!target || drag.current || !frame.nodes.length) return;
    pendingFit.current = false;
    manualView.current = false;
    lastFitSize.current = { x: target.clientWidth, y: target.clientHeight };
    setView({ pan: ZERO, center: { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
      zoom: clampZoom(Math.min(2, target.clientWidth / bounds.width, target.clientHeight / bounds.height)) });
  }

  function setPan(next: Offset): void {
    setView((prior) => ({ ...prior, pan: next }));
  }

  function zoomBy(factor: number): void {
    if (drag.current) return;
    manualView.current = true;
    setView((prior) => ({ ...prior, zoom: clampZoom(prior.zoom * factor) }));
  }

  function updatePins(next: typeof pins, actionLabel: HistoryAction = 'historyPin') {
    lastTyping.current = undefined;
    publishToast();
    setHistory((prior) => record(prior, { ...prior.present, pins: next }, false, actionLabel));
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

  function closeLayoutMenu(): boolean {
    const menu = layoutMenu.current;
    if (!menu?.open) return false;
    menu.open = false;
    layoutTrigger.current?.focus({ preventScroll: true });
    return true;
  }

  useEffect(() => {
    if (helpOpen) helpClose.current?.focus();
  }, [helpOpen]);

  keyHandler.current = (event) => {
    if (sequenceOpen || confirmDialog || event.defaultPrevented || (event.target instanceof Element && event.target.closest('dialog'))) return;
    const key = event.key.toLowerCase();
    if (key === 'escape' && closeLayoutMenu()) {
      event.preventDefault();
      return;
    }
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
    else if (key === '0' && !drag.current) {
      manualView.current = true;
      setView((prior) => ({ ...prior, zoom: 1 }));
    }
  };

  function selectAnnotation(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    const node = target.closest<SVGGElement>('[data-part]')?.closest<SVGGElement>('[data-node]')?.dataset.node;
    if (!node) return false;
    select(node);
    setInspectorTab('info');
    setPanels((value) => value.inspector ? value : { ...value, inspector: true });
    return true;
  }

  function showNodeInfo(): void {
    setInspectorTab('info');
    setPanels(value => value.inspector ? value : { ...value, inspector: true });
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || drag.current) return;
    pressedModule.current = undefined;
    event.currentTarget.focus({ preventScroll: true });
    const element = event.target instanceof Element ? event.target : null;
    const target = element?.closest<SVGGElement>('[data-node]');
    const key = target?.dataset.node;
    const node = key === undefined ? undefined : frame.nodes.find(item => item.key === key);
    const inspect = Boolean(node && element?.closest('[data-part]'));
    if (node) select(node.key);
    if (node?.domain.type === 'L' || (node && !canEdit)) {
      if (inspect) showNodeInfo();
      return;
    }
    pressedModule.current = node?.key;
    // The view center stays in diagram coordinates while the SVG bounding box follows the content.
    drag.current = { pointer: event.pointerId, ...(node ? { key: node.key } : {}), inspect,
      origin: node ? pins[node.key] ?? ZERO : pan, start: { x: event.clientX, y: event.clientY }, scale: zoom };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>): void {
    const currentDrag = drag.current;
    if (!currentDrag || event.pointerId !== currentDrag.pointer) return;
    const { key, origin, start, scale } = currentDrag;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (key) setDragging(Math.hypot(dx, dy) > 3 ? { key, offset: { x: origin.x + dx / scale, y: origin.y + dy / scale } } : undefined);
    else setPan(Math.hypot(dx, dy) > 3 ? { x: origin.x + dx, y: origin.y + dy } : origin);
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>): void {
    const data = drag.current;
    if (!data || event.pointerId !== data.pointer) return;
    const { key, origin, start, scale, inspect } = data;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const moved = Math.hypot(dx, dy) > 3;
    drag.current = undefined;
    setDragging(undefined);
    if (moved) {
      manualView.current = true;
      if (key) updatePins({ ...pins, [key]: { x: origin.x + dx / scale, y: origin.y + dy / scale } });
      else setPan({ x: origin.x + dx, y: origin.y + dy });
    } else if (inspect) showNodeInfo();
    else if (!key) select(undefined);
  }

  function onPointerCancel(event: PointerEvent<HTMLDivElement>): void {
    const data = drag.current;
    if (!data || event.pointerId !== data.pointer) return;
    drag.current = undefined;
    pressedModule.current = undefined;
    setDragging(undefined);
    if (!data.key) setPan(data.origin);
  }

  function unpin(key: string) {
    if (!(key in pins)) return;
    const next = { ...pins };
    delete next[key];
    updatePins(next, 'historyUnpin');
  }

  function exportSvg(format: (typeof FORMATS)[number]) {
    const { selected: _, ...withoutSelection } = options;
    const comments = format === 'pdf' && display.Comments;
    const layout = comments ? pinLayout(layoutAbml(displayModel, true, bindings), pins) : committedLayout;
    return renderAbmlSvg(displayModel, { ...withoutSelection, layout, comments, interactive: false, theme: 'light', pdfMutationKey: format === 'pdf',
      ...(moleculeName ? { moleculeName } : {}),
      ...(format === 'svg' ? { metadata: svgMetadata(validText, history.present) } : {}) });
  }

  function sequenceFormatSvg(): string {
    return sequenceReportDiagram(displayModel, committedLayout, automatic, annotations, bindings, display.Glycans);
  }

  async function download(format: (typeof FORMATS)[number]) {
    try {
      if (!displayModel.chains.length) return;
      await exportDiagram(exportSvg(format), format, moleculeName);
      notify(format === 'pdf' ? 'Choose Save as PDF in the print dialog.' : `${format.toUpperCase()} export started.`, 'info');
    } catch (error) { notify(error instanceof Error ? error.message : 'Export failed.', 'error'); }
  }

  async function copyImage() {
    try {
      const png = await diagramPng(exportSvg('png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      notify('Diagram image copied. Paste it into slides or documents.', 'success');
    } catch { notify('This browser blocked image copying. Use PNG export instead.', 'error'); }
  }

  async function copyAbml(): Promise<void> {
    try {
      const portable = serializePortableAbml(displayModel);
      await navigator.clipboard.writeText(portable);
      const stripped = portable !== serializeStructureAbml(displayModel);
      const detail = stripped ? ' Portable AbML omits MultiAb project metadata such as reference subclasses and template edits.' : '';
      const exportAdvice = stripped || sequences?.length || annotations || domainAnnotations?.length || moleculeName ? ' Export the project SVG for a complete round trip.' : '';
      notify(`AbML copied.${detail}${exportAdvice}`, exportAdvice ? 'warning' : 'success');
    } catch { notify('Clipboard unavailable.', 'error'); }
  }

  async function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDropping(false);
    const file = event.dataTransfer.files[0];
    const entry = [...event.dataTransfer.items].find(({ kind }) => kind === 'file')?.webkitGetAsEntry?.();
    if (entry?.isDirectory) { setNotice('Drop an AbML text or SVG file.'); return; }
    if (!file) return;
    const isSvg = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml';
    if (file.size > (isSvg ? MAX_PROJECT_SVG_BYTES : MAX_ABML_BYTES)) {
      setNotice(isSvg ? 'Drop an exported SVG under 32 MB.' : 'Drop an AbML text file under 2 MB.');
      return;
    }
    cancelNumberingRefresh();
    let content: string;
    try { content = await file.text(); } catch { setNotice(`Could not read ${file.name}.`); return; }
    if (isSvg || content.trimStart().startsWith('<')) {
      const metadata = new DOMParser().parseFromString(content, 'image/svg+xml').querySelector('metadata')?.textContent?.trim();
      if (!metadata) { setNotice('This SVG has no embedded AbML. Export SVG from MultiAb to keep the structure.'); return; }
      try {
        const project = readSvgMetadata(metadata);
        loadText(project.abml, file.name, project);
      } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not open this SVG.'); }
    } else loadText(content.trim(), file.name, { provenance: { source: 'abml-file' } });
  }

  const previewStyle = { width: `${bounds.width * zoom}px`, transform: `translate(${pan.x + (bounds.x - center.x) * zoom}px, ${pan.y + (bounds.y - center.y) * zoom}px)` };
  // Automatic layout already includes 24 diagram units of padding on each side.
  const chosen = active && displayModel.chains[active.chain]?.domains[active.index];
  const fabTopology = fabCrossoverTopology(displayModel);
  const selectedFab = chosen?.id === undefined ? undefined : fabTopology.find(({ ch1, cl }) => chosen.id === ch1.domain.id || chosen.id === cl.domain.id);
  const selectedHinge = selectedFab && [selectedFab.ch1, selectedFab.cl].map(({ chain, index }) =>
    displayModel.chains[chain]?.domains[index + 1]).find(domain => domain?.type === 'H');
  const hingeAseq = selectedHinge?.id === undefined ? undefined : displayModel.sequences.find(record => record.kind === 'ASEQ' && record.id === selectedHinge.id)?.value;
  const selectedCh1Eu = selectedFab?.ch1.domain.id === undefined ? undefined : euByDomain?.get(selectedFab.ch1.domain.id);
  const selectedCh1Aseq = displayModel.sequences.find(record => record.kind === 'ASEQ' && record.id === selectedFab?.ch1.domain.id)?.value;
  const suggestedUpper = hingeAseq?.startsWith('EPKSC') || selectedFab?.kind === 'CrossMab CH1–CL' && selectedCh1Aseq?.endsWith('EPKSC') ? 'EPKSC'
    : selectedCh1Eu?.reference === 'P01861' || hingeAseq?.startsWith('ESKYG') ? '' : undefined;
  const availableCommentKeys = ABML_COMMENT_KEYS.filter(key => key !== 'ANTI' || (chosen && supportsDomainSpecificity(chosen.type)));
  const selectedCommentKey = availableCommentKeys.find(key => key === commentKey) ?? 'NOTE';
  const numberingTarget = active && domainAnnotationRequest(displayModel, active.chain, active.index);
  const numberingBinding = numberingTarget && bindings?.get(numberingTarget.domain_id);
  const junctionChain = useMemo(() => active && inspectorTab === 'modification' ? assembleChains(displayModel)[active.chain] : undefined,
    [active, displayModel, inspectorTab]);
  const followsSelection = active && junctionChain?.segments[active.index + 1];
  const junctionIndex = active && chosen && (chosen.type === 'VH' || chosen.type === 'VL'
    ? active.index + (followsSelection?.changes.some(change => change.junction) ? 2 : 1)
    : chosen.type === 'L' && junctionChain?.segments[active.index]?.changes.some(change => change.junction) ? active.index + 1 : active.index);
  const junctionConstant = junctionIndex === undefined ? undefined : junctionChain?.segments[junctionIndex];
  const junctionPrior = junctionConstant && junctionChain?.segments[junctionConstant.domainIndex - 1];
  const junctionLinker = junctionPrior?.domain.type === 'L' && junctionPrior.changes.some(change => change.junction) ? junctionPrior : undefined;
  const junctionNeighbor = junctionConstant && junctionChain?.segments[junctionConstant.domainIndex - (junctionLinker ? 2 : 1)];
  const junctionVisible = junctionConstant && junctionNeighbor && junctionConstant.domain.split === undefined && junctionNeighbor.domain.split === undefined
    && (junctionConstant.domain.type === 'CH1' || junctionConstant.domain.type === 'CL')
    && (junctionNeighbor.domain.type === 'VH' || junctionNeighbor.domain.type === 'VL');
  const errors = current.diagnostics.filter(({ severity }) => severity === 'error').length;
  const warnings = current.diagnostics.filter(({ severity }) => severity === 'warning').length;
  const chainRoles = new Map(frame.nodes.map(({ chain, role }) => [chain, role]));
  const status = hasErrors
    ? `${notice ? `${notice} ` : ''}Showing the last valid structure. Fix the highlighted AbML to update it.`
    : notice || `${summary.chainCount} chains, ${summary.domainCount} domains`;
  const insertHint = !canEdit ? 'Fix the AbML errors to edit the diagram.'
    : effectiveInsert === 'chain' ? 'Click a domain type to start a new chain.'
      : `Click a type to insert it ${effectiveInsert} ${chosen?.type ?? 'the selection'}. Shift-click inserts before.`;

  function resizeHandle(key: LayoutSize, label: string, orientation: 'horizontal' | 'vertical', direction: 1 | -1 = 1): ReactElement {
    return <ResizeHandle label={label} orientation={orientation} direction={direction} value={layout[key]} {...LAYOUT_SIZES[key]}
      onChange={(value) => setLayout(prefs => ({ ...prefs, [key]: value }))}
      onResizing={(dragging) => setResizing(dragging ? key : undefined)}/>;
  }

  const sourceCollapsed = layout.sourceEditorCollapsed && !hasErrors;
  const workspaceStyle: CSSProperties & Record<`--${string}`, string> = {
    '--preferred-source-width': `${layout.sourceWidth}px`,
    '--preferred-inspector-width': `${layout.inspectorWidth}px`,
    '--source-editor-height': `${layout.sourceEditorHeight}px`,
    '--sequence-drawer-height': `${layout.sequenceDrawerHeight}px`,
  };
  const selectedMutations = active ? describeDomainMutations(displayModel, active.chain, active.index, euByDomain) : [];
  const comments = chosen ? visibleAbmlComments(chosen) : [];

  function modifierButtons(flags: readonly AbmlModifier[]): ReactElement | undefined {
    if (!chosen) return undefined;
    return <div className="modifiers" role="group" aria-label="Domain modifiers">{flags.map(flag => {
      const owners = ABML_PRESETS.filter(preset => preset.flag === flag && hasAbmlPreset(chosen, preset));
      const hasCH4 = active && displayModel.chains[active.chain]?.domains.some(domain => domain.type === 'CH4');
      const allowed = isDomainModifierAllowed(chosen.type, flag, hasCH4);
      const rival = flag === '>' ? '@' : flag === '@' ? '>' : flag === '+' ? '_' : flag === '_' ? '+' : undefined;
      const managedRival = rival && ABML_PRESETS.some(preset => preset.flag === rival && hasAbmlPreset(chosen, preset));
      const reason = !canEdit ? 'Fix the AbML errors to edit modifiers.'
        : owners.length ? `Managed by ${owners.map(preset => preset.name).join(', ')}. Edit in Modification.`
          : managedRival ? 'Conflicts with a managed modifier. Edit in Modification.'
            : !allowed ? `Not available for ${chosen.type} domains.` : undefined;
      return <HintButton type="button" key={flag} className="toggle" aria-label={`Modifier ${flag}`}
        hint={[MODIFIER_NAMES[flag], reason].filter(Boolean).join('\n')} multiline disabled={Boolean(reason)} aria-pressed={chosen.modifiers.includes(flag)}
        onClick={() => editSelected(domain => ({ ...domain, modifiers: domain.modifiers.includes(flag)
          ? domain.modifiers.filter(item => item !== flag) : [...domain.modifiers.filter(item => item !== rival), flag] }), false, 'historyModifier')}>{flag}</HintButton>;
    })}</div>;
  }

  return <div className="app editor-app" data-theme={theme} ref={rootRef}
    data-source={panels.source ? 'open' : 'closed'} data-inspector={panels.inspector ? 'open' : 'closed'} data-resizing={resizing}>
    <ButtonHints root={rootRef}/>
    {confirmDialog}
    {sequenceOpen && <SequenceImport theme={theme} language={language} onLanguageChange={onLanguageChange} initialEndpoint={annotationEndpoint} onClose={() => setSequenceOpen(false)}
      onEndpointConfirmed={changeAnnotationEndpoint}
      onLoad={({ abml, id, sequences: loadedSequences, annotations, domainAnnotations }) => {
        openTab('source');
        loadText(abml, id, { sequences: loadedSequences, annotations, domainAnnotations,
          provenance: sequenceProvenance('sequences', abml, { sequences: loadedSequences, annotations, domainAnnotations }) });
      }}/>}
    {workspaceActive && toolbar && createPortal(<>
      {batch && <p className="row-context" title={t('batchEditing', { name: moleculeName || batch.id })}>{t('batchEditing', { name: moleculeName || batch.id })}</p>}
      <div className="row" role="group" aria-label={t('history')}>
        <IconButton icon="undo" label={t('undo')} title={history.past.length ? `${t('undo')} (${MOD} Z)` : undefined} disabled={!history.past.length} onClick={() => undo('undo')}/>
        <IconButton icon="redo" label={t('redo')} title={history.future.length ? `${t('redo')} (${MAC ? '⌘ ⇧ Z' : 'Ctrl Y'})` : undefined} disabled={!history.future.length} onClick={() => undo('redo')}/>
      </div>
      <div className="export-group" role="group" aria-label="Export diagram">
        <span>Export</span>
        {FORMATS.map((format) => <button type="button" key={format} onClick={() => void download(format)} disabled={!displayModel.chains.length}
          data-hint={format === 'svg' ? 'Save a reopenable SVG project' : format === 'png' ? 'Download a PNG of the diagram' : 'Open the print dialog to save a PDF'}
          aria-label={`Export ${format.toUpperCase()}`}>{format.toUpperCase()}</button>)}
        <IconButton icon="image" label="Copy diagram image" disabled={!displayModel.chains.length} onClick={() => void copyImage()}/>
      </div>
      {batch && <button type="button" className="primary" onClick={() => batch.onBack()}>{t('batchBack')}</button>}
    </>, toolbar)}
    <main className="workspace" style={workspaceStyle}>
      <section className="side source-panel" aria-label="Chains, AbML and references">
        <header className="side-heading">
          <h2 data-collapsed={!panels.source || undefined}>{tab === 'source' ? 'Chains' : tab === 'library' ? t('libraryTab') : TAB_LABELS[tab]}
            {tab === 'source' && panels.source && <span className="count">{displayModel.chains.length}</span>}</h2>
          <IconButton icon="panelLeft" label={panels.source ? 'Hide source panel' : 'Show source panel'} aria-expanded={panels.source}
            aria-controls={`${panelId}-source-content`} onClick={() => setPanels((value) => ({ ...value, source: !value.source }))}/>
        </header>
        <div className="side-content" id={`${panelId}-source-content`} hidden={!panels.source}>
          <EditorTabs id={panelId} label="Source panel" tabs={SOURCE_TABS} names={{ ...TAB_LABELS, library: t('libraryTab') }} active={tab} onSelect={openTab}/>
          <div className="source-workspace" role="tabpanel" id={`${panelId}-source-panel`} aria-labelledby={`${panelId}-source-tab`} hidden={tab !== 'source'}>
          {tab === 'source' && <div className="chain-outline">
            {displayModel.chains.length ? <ol className="chain-list" data-highlighting={Boolean(hoveredChains?.length) || undefined}>{displayModel.chains.map((_, chain) => <li key={chain} data-highlighted={hoveredChains?.includes(chain) || undefined}>
              <span className="chain-name">{chain + 1}. {ROLE_NAMES[chainRoles.get(chain) ?? 'other']}{arms.flatMap(({ arm, ch1, cl, crossed }) => {
                if (ch1.chain === chain) return [crossed ? arm.shortName : arm.longName];
                if (cl.chain === chain) return [crossed ? arm.longName : arm.shortName];
                return [];
              }).map((name) => ` · ${name}`).join('')}</span>
              <div className="row wrap">{frame.nodes.filter((node) => node.chain === chain).map((node) => {
                const { domain, index } = node;
                const mutations = describeDomainMutations(displayModel, chain, index, euByDomain);
                const hint = [addressLabel(node, true), DOMAIN_NAMES[domain.type], domain.specificity && `Specificity: ${domain.specificity}`,
                  ...mutations.map(({ name, sites, summary: detail }) => [[name, sites].filter(Boolean).join(' — '), detail].filter(Boolean).join('\n'))].filter(Boolean).join('\n');
                return <DomainChip key={node.key} domain={domain.type} domainId={domain.id} split={domain.split}
                  data-hint={hint} data-hint-multiline="" data-mutated={mutations.length ? 'true' : undefined}
                  aria-pressed={selected === node.key} onClick={() => select(node.key)}/>;
              })}</div>
            </li>)}</ol> : <p className="hint">No chains yet.</p>}
          </div>}
          {!sourceCollapsed && tab === 'source' && resizeHandle('sourceEditorHeight', 'Resize AbML editor', 'horizontal', -1)}
          <div className="side-body source-body" data-collapsed={sourceCollapsed || undefined}>
            <div className="source-head">
              <span className={`source-state ${errors ? 'is-error' : warnings ? 'is-warning' : 'is-ok'}`}>
                <Icon name={errors ? 'error' : warnings ? 'warning' : 'check'}/>
                {errors ? `${errors} error${errors > 1 ? 's' : ''}` : warnings ? `${warnings} warning${warnings > 1 ? 's' : ''}` : 'Valid AbML'}
              </span>
              <div className="row">
                <button type="button" disabled={!canEdit || !displayModel.chains.length} data-hint="Renumber domain IDs from 1" onClick={tidy}>Tidy</button>
                <IconButton icon="copy" label="Copy AbML" disabled={!canEdit} onClick={() => void copyAbml()}/>
                <HintButton type="button" aria-expanded={!sourceCollapsed} aria-controls={`${panelId}-source-fields`}
                  disabled={hasErrors} hint={hasErrors ? 'Fix the AbML errors before collapsing the editor' : undefined}
                  onClick={() => setLayout(prefs => ({ ...prefs, sourceEditorCollapsed: !prefs.sourceEditorCollapsed }))}>{sourceCollapsed ? 'Expand AbML' : 'Collapse AbML'}</HintButton>
              </div>
            </div>
            <div className="source-fields" id={`${panelId}-source-fields`} hidden={sourceCollapsed}>
            <textarea aria-label="AbML source" className="source" ref={sourceRef} spellCheck={false} value={text} aria-invalid={hasErrors}
              placeholder="VH.a(1:2)-CH1|VL.a(2:1)-CL" onPaste={pasteAbml} onBlur={() => { lastTyping.current = undefined; }} onChange={(event) => {
                const inputType = (event.nativeEvent as InputEvent).inputType;
                setNotice('');
                commitText(event.target.value, true, inputType === 'insertText' || inputType === 'deleteContentBackward' || inputType === 'deleteContentForward');
              }}/>
            {current.diagnostics.length > 0 ? <ul className="diagnostics" aria-label="AbML diagnostics">{current.diagnostics.map(({ severity, message, span, code }, index) => <li key={`${code}-${index}`}>
              <button type="button" data-severity={severity} data-hint={`Highlight the AbML at character ${span.start + 1}`} onClick={() => { sourceRef.current?.focus(); sourceRef.current?.setSelectionRange(span.start, span.end); }}>
                <Icon name={severity === 'error' ? 'error' : 'warning'}/><span>{message}</span><small>char {span.start + 1}</small>
              </button></li>)}</ul>
              : <p className="hint">Separate domains with <code>-</code> and chains with <code>|</code>. Drop an exported SVG or an AbML text file on the canvas to open it.</p>}
            </div>
          </div>
          </div>
          <div className="side-body library-body" role="tabpanel" id={`${panelId}-library-panel`} aria-labelledby={`${panelId}-library-tab`} hidden={tab !== 'library'}>
            {libraryOpened && <LibraryPanel theme={theme} language={language} active={tab === 'library'}
              onPick={entry => loadText(entry.abml, entry.title, libraryProject(entry))}/>}
          </div>
          <div className="side-body" role="tabpanel" id={`${panelId}-gallery-panel`} aria-labelledby={`${panelId}-gallery-tab`} hidden={tab !== 'gallery'}>
            <GalleryPanel theme={theme} active={tab === 'gallery' && panels.source} endpoint={annotationEndpoint} onEndpointChange={changeAnnotationEndpoint} onPick={loadText}/>
          </div>
        </div>
      </section>

      {panels.source && <div className="sidebar-resize source-resize">{resizeHandle('sourceWidth', 'Resize source panel', 'vertical')}</div>}
      <section className="canvas" aria-label="Structure diagram" data-drawers-open={chainsOpen || paletteOpen || undefined}>
        <div className="molecule-name-row" lang={language}>
          <label className="molecule-name-field">
            <span>{t('moleculeName')}</span>
            <input type="text" value={nameDraft ?? moleculeName ?? ''} placeholder={t('moleculeNamePlaceholder')}
              maxLength={MAX_MOLECULE_NAME_LENGTH} autoComplete="off" spellCheck={false}
              onChange={event => setNameDraft(event.currentTarget.value)}
              onBlur={event => { if (nameDraft !== undefined) saveName(event.currentTarget.value); }}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
                event.preventDefault();
                if (event.key === 'Escape') event.currentTarget.value = moleculeName ?? '';
                event.currentTarget.blur();
              }}/>
          </label>
          <select aria-label={t('editorLanguage')} value={language} onChange={event => onLanguageChange(event.currentTarget.value === 'zh' ? 'zh' : 'en')}>
            <option value="en" lang="en">English</option><option value="zh" lang="zh">简体中文</option>
          </select>
        </div>
        <div className="canvas-toolbar">
          <div className="row">
            <div className="zoom" role="group" aria-label="Zoom">
              <IconButton icon="minus" label="Zoom out" onClick={() => zoomBy(1 / 1.25)}/>
              <output aria-label="Zoom level">{Math.round(zoom * 100)}%</output>
              <IconButton icon="plus" label="Zoom in" onClick={() => zoomBy(1.25)}/>
            </div>
            <button type="button" onClick={fit} data-hint="Fit the entire diagram in view (F)">Fit</button>
            <details className="layout-menu" ref={layoutMenu}>
              <summary ref={layoutTrigger} data-hint="Manage manual positions and overlap">Layout</summary>
              <div className="layout-options">
                <LayoutOption hint={RESOLVE_OVERLAPS_HINT} disabledReason={hasPins ? undefined : 'Drag a domain first to fix its position'}
                  onClick={() => { updatePins(relaxPins(automatic, pins, display.Glycans), 'historyLayout'); closeLayoutMenu(); }}>Resolve overlaps</LayoutOption>
                <LayoutOption hint="Discard manual positions and fit the automatic layout" onClick={() => {
                  updatePins({}, 'historyResetLayout');
                  if (hasPins) pendingFit.current = true;
                  else fit();
                  closeLayoutMenu();
                }}>Re-layout</LayoutOption>
                <LayoutOption hint={RELEASE_PINS_HINT} disabledReason={hasPins ? undefined : 'No domains have manual positions'}
                  onClick={() => { updatePins({}, 'historyReleasePins'); closeLayoutMenu(); }}>Release pins</LayoutOption>
                <details className="layout-help">
                  <summary data-hint="Explain pins and overlap resolution"><Icon name="info"/>Layout help</summary>
                  <p className="help-note">Dragging a domain pins its position. Double-click a domain to release its pin. Resolve overlaps keeps pinned domains fixed and shifts overlapping unpinned domains down. Re-layout restores the automatic positions and fits the diagram. Release pins keeps your current view.</p>
                </details>
              </div>
            </details>
            {!batch && <button type="button" className="sequence-trigger" aria-haspopup="dialog" data-hint={t('sequenceTriggerHint')} onClick={() => setSequenceOpen(true)}>{t('title')}</button>}
          </div>
          <div className="row" role="group" aria-label="Diagram layers">
            {LAYERS.map((item) => <button type="button" key={item} className="toggle" aria-pressed={display[item]}
              data-hint={`${display[item] ? 'Hide' : 'Show'} ${item === 'Comments' ? 'comments when hovering over a domain' : `${item.toLowerCase()} in the diagram`}`}
              onClick={() => setDisplay({ ...display, [item]: !display[item] })}>{item}</button>)}
            <div className="clear-canvas-action">
              <IconButton icon="trash" label="Clear canvas" disabled={!text && !validText && !moleculeName}
                title={text || validText || moleculeName ? 'Clear the project in one undoable step' : 'The canvas is already empty'} onClick={clearCanvas}/>
            </div>
          </div>
        </div>
        {nonIgg.length > 0 && <div className="non-igg-banner" lang={language}>
          <div className="non-igg-banner-copy" role="alert">
            <strong><Icon name="warning"/>{t('nonIggTitle', { subclasses: [...new Set(nonIgg.flatMap(({ subclasses }) => subclasses))].join(language === 'zh' ? '、' : ', ') })}</strong>
            <span>{t('nonIggBody')}</span>
          </div>
          <button type="button" className="non-igg-clear-btn" onClick={clearNonIggTags}>{t('nonIggClear')}</button>
        </div>}
        {vhhReviews.length > 0 && <div className="non-igg-banner vhh-banner" role="region" aria-label={t('vhhReviewTitle')} lang={language}>
          <div className="non-igg-banner-copy">
            <strong><Icon name="warning"/>{t('vhhReviewTitle')}</strong>
            <span>{t('vhhReviewBody')}</span>
            <div className="vhh-banner-list">{vhhReviews.map(group => <VhhReview key={group.domainIds[0]} group={group}
              language={language} disabled={!canEdit} onResolve={action => resolveVhh(group, action)}/>)}</div>
          </div>
        </div>}
        <div className="viewport" ref={viewportRef} tabIndex={0} aria-label="Diagram canvas. Arrow keys move between domains." data-dropping={dropping || undefined}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd}
          onKeyDown={(event) => {
            if ((event.key === 'Enter' || event.key === ' ') && selectAnnotation(event.target)) {
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.focus({ preventScroll: true });
            }
          }}
          onPointerCancel={onPointerCancel}
          onDoubleClick={() => { if (pressedModule.current) unpin(pressedModule.current); }}
          onDragOver={(event) => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDropping(true); } }}
          onDragLeave={(event) => { if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDropping(false); }} onDrop={(event) => void onDrop(event)}>
          {frame.nodes.length ? <div className="diagram" style={previewStyle} dangerouslySetInnerHTML={{ __html: svg }}/>
            : <div className="empty"><h2>Start a structure</h2><p>Use Add domains to begin a chain, or choose a format from the library.</p>
              <div className="row wrap" onPointerDown={event => event.stopPropagation()}>
                <button type="button" className="primary" onClick={() => { setDrawer('palette'); document.getElementById(`${panelId}-palette-toggle`)?.focus(); }}>Add domains</button>
                <button type="button" onClick={() => { setPanels(value => ({ ...value, source: true })); openTab('library'); }}>Open the library</button>
              </div></div>}
          {dropping && <div className="drop-hint">Drop to open this AbML</div>}
        </div>
        <div className="bottom-panels">
          <section className="chain-sequence-drawer" id={`${panelId}-chains`} aria-label="Chain sequence workspace" hidden={!chainsOpen}>
            {chainsOpen && <>
              {resizeHandle('sequenceDrawerHeight', 'Resize sequence drawer', 'horizontal', -1)}
              <div className="sequence-drawer-scroll"><ChainSequencePanel view={chainView} onViewChange={setChainView} molecule={displayModel} annotations={annotations} bindings={bindings} selected={active} disabled={!canEdit}
                getFormatSvg={sequenceFormatSvg} moleculeName={moleculeName} onHoverChains={setHoveredChains} onEditSequence={editDomainSequence}
                onAddDomain={insertDomains} onDeleteDomains={deleteSequenceDomains}
                onSelect={(chain, index) => select(`c${chain}d${index}`)}/></div>
            </>}
          </section>
          <section className="dock" id={`${panelId}-palette`} aria-label="Domain palette" hidden={!paletteOpen}>
            <div className="dock-head">
              <div className="segmented small" role="group" aria-label="Insert position">
                {(['after', 'before', 'chain'] as const).map((mode) => <button type="button" key={mode} aria-pressed={effectiveInsert === mode} disabled={mode !== 'chain' && !active}
                  data-hint={mode === 'chain' ? 'Start a separate chain with the next chosen type' : !active ? 'Select a domain first' : `Insert the next chosen type ${mode} the selection`}
                  onClick={() => setInsertMode(mode)}>{mode === 'chain' ? 'New chain' : `Insert ${mode}`}</button>)}
              </div>
              <p className="hint">{insertHint}</p>
            </div>
            <div className="palette">{PALETTE.map(({ name, types }) => <div key={name} className="palette-group" role="group" aria-label={`${name} domains`}>
              <span>{name}</span>
              <div className="row">{types.map((type) => <DomainChip key={type} domain={type} disabled={!canEdit}
                glyph={<span className="palette-glyph" dangerouslySetInnerHTML={{ __html: paletteGlyphs.get(type) ?? '' }}/>}
                data-hint={canEdit ? `Add ${DOMAIN_NAMES[type] ?? type}` : 'Fix the AbML errors to add domains'}
                onClick={(event) => insertType(type, event.shiftKey && active ? 'before' : effectiveInsert)}/>)}</div>
            </div>)}</div>
          </section>
          <section className="history-drawer" id={`${panelId}-history`} aria-label={t('history')} hidden={!historyOpen}>
            <header className="history-head"><strong>{t('history')}</strong>
              <span className="hint">{history.past.length + 1} / {history.past.length + history.future.length + 1}</span>
            </header>
            {historyOpen && <ol className="history-list">
              {[...history.past, history.present, ...history.future].map((snapshot, index) => {
                const current = index === history.past.length;
                return <li key={index} data-state={current ? 'current' : index > history.past.length ? 'future' : undefined}>
                  <button type="button" ref={current ? currentHistoryButton : undefined} aria-current={current ? 'step' : undefined}
                    onClick={() => restoreHistory(prior => jumpToHistory(prior, index), t('historyJumped'))}>
                    <span>{index + 1}. {t(snapshot.actionLabel ?? 'historyInitial')}</span>
                    {current && <span className="history-badge">{t('historyCurrent')}</span>}
                  </button>
                </li>;
              })}
            </ol>}
          </section>
          <div className="bottom-panel-tools" role="group" aria-label="Canvas panels">
            <button type="button" aria-label={t('sequencesDrawer')} aria-expanded={chainsOpen} aria-controls={`${panelId}-chains`}
              onClick={() => setDrawer(open => open === 'sequences' ? undefined : 'sequences')}><Icon name="sequences"/>{t('sequencesDrawer')}</button>
            <button type="button" id={`${panelId}-palette-toggle`} aria-label={t('historyInsert')} aria-expanded={paletteOpen} aria-controls={`${panelId}-palette`}
              onClick={() => setDrawer(open => open === 'palette' ? undefined : 'palette')}><Icon name="addDomain"/>{t('historyInsert')}</button>
            <button type="button" aria-expanded={historyOpen} aria-controls={`${panelId}-history`}
              onClick={() => setDrawer(open => open === 'history' ? undefined : 'history')}><Icon name="history"/>{t('history')}</button>
          </div>
        </div>
        <footer className="status-bar">
          <p role="status" aria-live={notice && notice === announcedNotice.current ? 'off' : undefined} title={status} data-tone={hasErrors ? 'error' : undefined}>{status}</p>
          <IconButton ref={helpButton} icon="help" label="Help: keyboard shortcuts and sequence colors" aria-expanded={helpOpen} aria-controls={helpOpen ? `${panelId}-shortcuts` : undefined} onClick={() => helpOpen ? closeHelp() : setHelpOpen(true)}/>
          {helpOpen && <div className="shortcuts" id={`${panelId}-shortcuts`} role="dialog" aria-label="Editor help">
            <header><h3>Editor help</h3><IconButton ref={helpClose} icon="close" label="Close help" onClick={closeHelp}/></header>
            <h4>Keyboard shortcuts</h4>
            <dl>{SHORTCUTS.map(([keys, action]) => <div key={action}><dt><kbd>{keys}</kbd></dt><dd>{action}</dd></div>)}</dl>
            <SequenceColorHelp/>
          </div>}
        </footer>
      </section>

      {panels.inspector && <div className="sidebar-resize inspector-resize">{resizeHandle('inspectorWidth', 'Resize inspector', 'vertical', -1)}</div>}
      <aside className="side inspector" aria-label="Structure inspector">
        <header className="side-heading">
          <h2 data-collapsed={!panels.inspector || undefined}>Inspector</h2>
          <IconButton icon="panelRight" label={panels.inspector ? 'Hide inspector' : 'Show inspector'} aria-expanded={panels.inspector}
            aria-controls={`${panelId}-inspector-content`} onClick={() => setPanels((value) => ({ ...value, inspector: !value.inspector }))}/>
        </header>
        <div className="side-content" id={`${panelId}-inspector-content`} hidden={!panels.inspector}>
          <EditorTabs id={panelId} label="Inspector" tabs={INSPECTOR_TABS} names={INSPECTOR_LABELS} active={inspectorTab} onSelect={setInspectorTab}/>
            {active && chosen && inspectorTab !== 'legend' && <div className="selection">
              <header className="selection-head">
                <span className="domain-chip static" data-family={domainFamily(chosen.type)} aria-hidden="true">{chosen.type}</span>
                <div><h2>{DOMAIN_NAMES[chosen.type] ?? chosen.type}</h2><p>Chain {active.chain + 1}, position {active.index + 1}{chosen.id === undefined ? '' : `, ID ${chosen.id}`}{chosen.split === undefined ? '' : `, part ${chosen.split}`}</p></div>
                <div className="row selection-actions">
                  <IconButton icon="copy" label="Duplicate domain" disabled={!canEdit || chosen.split !== undefined}
                    title={!canEdit ? 'Fix the AbML errors to duplicate a domain' : chosen.split !== undefined ? 'Split fragments share a domain ID and cannot be duplicated alone' : 'Insert a copy after the selected domain'} onClick={duplicateSelected}/>
                  <IconButton icon="trash" className="icon-button danger" label="Delete domain" disabled={!canEdit}
                    title="Delete the domain (Delete key)" onClick={deleteSelected}/>
                  <IconButton icon="close" label="Clear selection" title="Deselect this domain (Esc)" onClick={() => select(undefined)}/>
                </div>
              </header>
              <details className="domain-actions">
                <summary data-hint="Show layout and editing actions for this selection">Domain actions</summary>
                <fieldset className="row wrap" disabled={!canEdit}>
                  <button type="button" onClick={splitSelected} disabled={chosen.split !== undefined} data-hint="Split this domain around an inserted X">Insert within domain</button>
                  {chosen.split !== undefined && <button type="button" disabled={!isIsolatedAbmlSplit(current.molecule, active)} data-hint="Turn a lone split fragment back into a domain" onClick={() => edit((molecule) => clearAbmlSplit(molecule, active), true, false, 'historyClearSplit')}>Clear split</button>}
                  <button type="button" data-hint="Duplicate the entire selected chain" onClick={() => edit((molecule) => copyAbmlChain(numberAbmlForEditing(molecule), active.chain), true, false, 'historyCopyChain')}>Copy chain</button>
                  <button type="button" disabled={!pins[active.key]} data-hint="Return this domain to its automatic position" onClick={() => unpin(active.key)}>Release pin</button>
                </fieldset>
              </details>
            </div>}
          <div className="inspector-body">
            <div role="tabpanel" id={`${panelId}-info-panel`} aria-labelledby={`${panelId}-info-tab`} hidden={inspectorTab !== 'info'}>
              {active && chosen ? <fieldset disabled={!canEdit}>
                <Panel title="Domain">
                  <label className="field">Type<select value={chosen.type} onChange={async event => {
                    const type = ABML_DOMAIN_TYPES.find(item => item === event.target.value);
                    if (!type || chosen.type === type) return;
                    const hasRecords = chosen.id !== undefined && current.molecule.sequences.some(record => record.id === chosen.id);
                    if ((hasRecords || chosen.partners.length || chosen.commentGroups.length || chosen.specificity || chosen.modifiers.length)
                      && !await confirmCurrent({
                        title: 'Change domain type?', body: 'The edit clears incompatible sequence, pairings, disulfides and annotations.',
                        confirmLabel: 'Change domain type', danger: true,
                      })) return;
                    if (edit(molecule => setAbmlDomainType(molecule, active, type), true, false, 'historyDomainType')) setSpecificityDraft(undefined);
                  }}>
                    {[...ABML_DOMAIN_TYPES, ...(chosen.type === 'CH5' ? ['CH5' as const] : [])].map((item) => <option key={item} value={item}>{item} — {DOMAIN_NAMES[item]}</option>)}</select></label>
                  <label className="field">Specificity<input disabled={!supportsDomainSpecificity(chosen.type)} aria-label="Specificity" placeholder="a, b…"
                    value={specificityDraft ?? chosen.specificity ?? ''} aria-invalid={specificityDraft !== undefined}
                    aria-describedby={specificityDraft !== undefined ? `${panelId}-specificity-error` : undefined} onChange={event => {
                      const value = event.target.value.trim().toLowerCase();
                      if (!/^[a-z]*$/.test(value)) { setSpecificityDraft(event.target.value); return; }
                      setSpecificityDraft(undefined);
                      editSelected(({ specificity: _, ...domain }) => value ? { ...domain, specificity: value } : domain, true, 'historySpecificity');
                    }}/></label>
                  {specificityDraft !== undefined && <p className="field-error" id={`${panelId}-specificity-error`} role="alert">Specificity must contain letters only.</p>}
                  {(chosen.type === 'VL' || chosen.type === 'CL') && chosen.split === undefined &&
                    <label className="field">Light chain type<select aria-label="Light chain type" value={getDomainLightType(chosen) ?? ''} onChange={event => {
                      const value = event.target.value;
                      void setLightType(active.chain, active.index, value === 'kappa' || value === 'lambda' ? value : null);
                    }}><option value="">Unspecified</option><option value="kappa">Kappa</option><option value="lambda">Lambda</option></select></label>}
                  {numberingTarget && <button type="button" disabled={refreshingDomain === numberingTarget.domain_id}
                    onClick={() => void refreshNumbering(active.chain, active.index)}>
                    {refreshingDomain === numberingTarget.domain_id ? 'Annotating…' : numberingBinding ? 'Re-annotate' : 'Annotate domain'}
                  </button>}
                </Panel>
                {selectedResidueBonds.length > 0 && <Panel title="Disulfide evidence">
                  <dl className="crossmab-details" aria-label="Disulfide evidence">
                    {selectedResidueBonds.map(({ bond, leftChain, rightChain, leftPosition, rightPosition }) => <div key={`${bond.left.domainId}:${bond.left.position}`}>
                      <dt>{{ annotated: 'Reference annotation', canonical: 'Canonical · confirmed', predicted: 'Predicted' }[bond.evidence]}</dt>
                      <dd>Chain {leftChain + 1} Cys{leftPosition} ↔ Chain {rightChain + 1} Cys{rightPosition}</dd>
                      <dd>{bond.source}</dd>
                    </div>)}
                  </dl>
                </Panel>}
                <Panel title="Comments" help="Attach AbML comments to the selected domain. ANTI records the target, MOD describes an engineering change, and NOTE holds free text.">
                  {(comments.length > 0 || selectedMutations.length > 0) && <ul className="annotations">{comments.map(({ key, value, groupIndex, commentIndex, managed }) => {
                    const detail = key === 'MOD' ? MOD_TERM_LABELS[value] : undefined;
                    const mutation = managed && key === 'NOTE' ? selectedMutations.find(({ id }) => id === value) : undefined;
                    const hint = detail ?? mutation?.summary;
                    return <li className="annotation" key={`${groupIndex}.${commentIndex}`}>
                      <span tabIndex={hint ? 0 : undefined} data-hint={hint}><b>{key}</b> {mutation?.name ?? value}{managed && <small className="managed-badge">Managed</small>}
                        {mutation?.sites && <small className="annotation-sites">{mutation.sites}</small>}</span>
                      <HintButton type="button" className="icon-button" aria-label={`Remove ${key} comment`} disabled={!canEdit || managed}
                        hint={managed ? 'Managed by Modification panel' : !canEdit ? 'Fix the AbML errors to remove a comment' : `Remove ${key} comment`}
                        onClick={() => editSelected((domain) => ({ ...domain, commentGroups: domain.commentGroups.map((g, index) => index === groupIndex ? g.filter((_, i) => i !== commentIndex) : g).filter((g) => g.length > 0) }), false, 'historyComment')}><Icon name="close"/></HintButton>
                    </li>;
                  })}{selectedMutations.filter(({ id }) => !comments.some(comment => comment.managed && comment.key === 'NOTE' && comment.value === id)).map(({ id, name, sites, summary: detail }) => <li className="annotation" key={id}>
                    <span tabIndex={detail ? 0 : undefined} data-hint={detail}><b>Mutation</b> {name}{sites && <small className="annotation-sites">{sites}</small>}</span>
                  </li>)}</ul>}
                  <form className="annotation-form" onSubmit={(event) => {
                    event.preventDefault();
                    if (!commentValue.trim()) return;
                    if (selectedCommentKey === 'NOTE' && commentValue.includes('@MultiAb:')) { setCommentError('MultiAb metadata is managed by the editor.'); return; }
                    if (commentValue.includes(']') || (selectedCommentKey !== 'NOTE' && commentValue.includes(','))) { setCommentError('This comment contains a reserved separator.'); return; }
                    if (editSelected(domain => ({ ...domain, commentGroups: [...domain.commentGroups, [newAbmlComment(selectedCommentKey, commentValue)]] }), false, 'historyComment')) setCommentValue('');
                  }}>
                    <select aria-label="Comment key" value={selectedCommentKey} onChange={event => {
                      setCommentKey(availableCommentKeys.find(key => key === event.target.value) ?? 'NOTE');
                      setCommentError(undefined);
                    }}>{availableCommentKeys.map(key => <option key={key}>{key}</option>)}</select>
                    <input aria-label="Comment value" placeholder="Value" value={commentValue} aria-invalid={Boolean(commentError)}
                      aria-describedby={commentError ? `${panelId}-comment-error` : undefined} onChange={event => {
                        setCommentValue(event.target.value);
                        setCommentError(undefined);
                      }}/>
                    <button type="submit" disabled={!commentValue.trim()} data-hint={commentValue.trim() ? 'Add the comment to this domain' : 'Enter a comment value first'}>Add</button>
                  </form>
                  {commentError && <p className="field-error" id={`${panelId}-comment-error`} role="alert">{commentError}</p>}
                </Panel>
                {(chosen.type === 'CH1' || chosen.type === 'CL') && chosen.id !== undefined &&
                  <Panel title="Fab arrangement">
                    <p className="hint">{activeArm ? activeArm.crossed ? 'CrossMab CH1–CL' : 'Conventional Fab' : 'Fab arrangement is unverified.'}</p>
                    <button type="button" onClick={() => {
                      setMutationDisclosure(previous => ({ ...previous, crossmab: true }));
                      setInspectorTab('modification');
                    }}>Edit in Modification</button>
                  </Panel>}
              </fieldset> : <><Panel title="Summary">
                <dl className="summary">
                  <div><dt>Chains</dt><dd>{summary.chainCount}</dd></div>
                  <div><dt>Domains</dt><dd>{summary.domainCount}</dd></div>
                  <div><dt>Binding sites</dt><dd>{summary.bindingSites.length}</dd></div>
                  <div><dt>{summary.inferredBindingSiteCount ? 'Inferred valency' : 'Valency'}</dt><dd>{summary.valency ?? 'Unresolved'}</dd></div>
                  <div><dt>Disulfides</dt><dd>{summary.disulfideCount}</dd></div>
                </dl>
                {summary.inferredBindingSiteCount > 0 && <p className="hint">{summary.inferredBindingSiteCount} sites inferred from shared light chains. Review physical chain copy counts.</p>}
                <div className="row wrap">
                  <button type="button" disabled={!canEdit || !displayModel.chains.length} onClick={() => edit((molecule) => autoPairAbml(numberAbmlForEditing(molecule), false), true, false, 'historyPair')} data-hint="Pair complementary domains without creating disulfides">Auto-pair</button>
                </div>
                <p className="hint">Select a domain on the diagram or in the chain list to edit it.</p>
              </Panel>{arms.length > 0 && <Panel title="Fab arms">
                <CrossMabArmList molecule={displayModel} annotations={annotations} bindings={bindings} arms={arms} disabled={!canEdit} onExchange={details => void exchangeArm(details)}/>
              </Panel>}</>}
            </div>
            <div role="tabpanel" id={`${panelId}-modification-panel`} aria-labelledby={`${panelId}-modification-tab`} hidden={inspectorTab !== 'modification'}>
              {inspectorTab === 'modification' && <FcMutationPanel molecule={displayModel} selection={active} euByDomain={euByDomain}
                annotations={annotations} bindings={bindings} onFrEdit={(next, structure) => {
                  commitText(serializeStructureAbml(next), true, false, structure ?? null, 'carry', { sequences: extractDomainSequences(next) }, 'historyFr');
                  const previous = new Map(current.molecule.sequences.filter(record => record.kind === 'ASEQ').map(record => [record.id, record.value]));
                  const changed = new Set(next.sequences.filter(record => record.kind === 'ASEQ' && previous.get(record.id) !== record.value).map(record => record.id));
                  const targets = next.chains.flatMap(({ domains }, chain) => domains.flatMap(({ id }, index) =>
                    id !== undefined && changed.has(id) ? [{ chain, index }] : []));
                  if (targets.length) void autoNumberDomains(next, targets);
                }}
                canEdit={canEdit} canEditSubclass={canSetFcSubclass(history.present)} onEdit={next => edit(() => next, true, true, 'historyFc')} onSubclass={(chains, subclass) => void setFcSubclass(chains, subclass)}
                junctionAvailable={Boolean(junctionVisible)} disclosureOverrides={mutationDisclosure}
                onDisclosureChange={(section, open) => setMutationDisclosure(previous => ({ ...previous, [section]: open }))}
                junction={junctionVisible && junctionChain && junctionConstant && junctionNeighbor
                  ? <JunctionControls key={`${junctionChain.chainIndex}:${junctionConstant.domainIndex}:${JSON.stringify(getJunctionEdit(junctionConstant.domain))}`}
                    chain={junctionChain} constant={junctionConstant} neighbor={junctionNeighbor} linker={junctionLinker} molecule={displayModel} disabled={!canEdit}
                    save={value => void changeJunction(junctionChain.chainIndex, junctionConstant.domainIndex, value)}
                    selectNeighbor={() => select(`c${junctionChain.chainIndex}d${active?.index === junctionNeighbor.domainIndex ? junctionConstant.domainIndex : junctionNeighbor.domainIndex}`)}/>
                  : <p className="hint">Select a variable–constant boundary to edit its junction.</p>}
                disulfide={<>
                  {bondTargets.length ? <fieldset disabled={!canEdit}>
                    <label className="field">Other domain<select value={bondTarget?.key ?? ''} onChange={(event) => { setPartner(event.target.value); setBondCount(''); }}>
                      <option value="">Choose a different domain</option>
                      {bondTargets.map((node) => <option key={node.key} value={node.key}>{addressLabel(node, true)}</option>)}
                    </select></label>
                    {hingeBond && <label className="field">Hinge bond count<input type="number" min={1} step={1}
                      value={bondCount || declaredBond || 2} onChange={event => setBondCount(event.target.value)}/></label>}
                    <div className="row end bond-action">
                      {bondStatus && <span className="hint" role="status">{bondStatus}</span>}
                      <button type="button" className={bondStatus ? '' : 'primary'} disabled={!bondTarget}
                        data-hint={!bondTarget ? 'Choose a different domain' : bondStatus ? 'Remove the disulfide between these domains' : 'Add a disulfide between these domains'}
                        onClick={() => void changeDisulfide(!bondStatus)}>{bondStatus ? 'Remove S–S' : 'Add S–S'}</button>
                      {hingeBond && declaredBond !== undefined && Number(bondCount || declaredBond) !== declaredBond &&
                        <button type="button" onClick={() => void changeDisulfide(true)}>Update count</button>}
                    </div>
                  </fieldset> : <p className="hint">{!chosen ? 'Select a domain to edit its disulfide.' : chosen.split !== undefined
                    ? 'Select an unsplit domain to edit its disulfide.' : 'Add another unsplit domain.'}</p>}
                </>}
                crossMab={<>
                  <CrossMabArmList molecule={displayModel} annotations={annotations} bindings={bindings} arms={arms} disabled={!canEdit} onExchange={details => void exchangeArm(details)}/>
                  {chosen && (chosen.type === 'CH1' || chosen.type === 'CL') && chosen.id !== undefined &&
                    <fieldset disabled={!canEdit}><CrossMabPanel key={chosen.id} details={activeArm} suggestedUpper={suggestedUpper} onExchange={details => void exchangeArm(details)}
                      onAnnotate={annotateArm} showExchange={false}/></fieldset>}
                </>}
                otherModifiers={modifierButtons(['*', '>', '@', '+', '_', '!'])}/>}
            </div>
            <div className="diagram-legend" role="tabpanel" id={`${panelId}-legend-panel`} aria-labelledby={`${panelId}-legend-tab`} hidden={inspectorTab !== 'legend'}>
              <div dangerouslySetInnerHTML={{ __html: legend }}/>
              <SequenceColorHelp/>
            </div>
          </div>
        </div>
      </aside>
    </main>
  </div>;
}

function LayoutOption({ disabledReason, hint, onClick, children }: {
  disabledReason?: string | undefined; hint: string; onClick: () => void; children: string;
}): ReactElement {
  const unavailable = disabledReason ? `${hint}. ${disabledReason}.` : undefined;
  return <div className="layout-option" data-hint={unavailable}>
    <button type="button" disabled={Boolean(unavailable)} data-hint={hint} aria-description={unavailable} onClick={onClick}>{children}</button>
  </div>;
}

function EditorTabs<T extends string>({ id, label, tabs, names, active, onSelect }: {
  id: string; label: string; tabs: readonly T[]; names: Record<T, string>; active: T; onSelect: (tab: T) => void;
}) {
  return <div className="tabs" role="tablist" aria-label={label} onKeyDown={(event) => {
    const current = tabs.indexOf(active);
    const last = tabs.length - 1;
    const offsets: Record<string, number> = { Home: 0, End: last, ArrowLeft: (current + last) % tabs.length, ArrowRight: (current + 1) % tabs.length };
    const offset = offsets[event.key];
    const next = offset === undefined ? undefined : tabs[offset];
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    onSelect(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
  }}>
    {tabs.map((name) => <button type="button" key={name} role="tab" data-tab={name} data-hint={`Show ${names[name]}`}
      id={`${id}-${name}-tab`} aria-controls={`${id}-${name}-panel`} aria-selected={active === name}
      tabIndex={active === name ? 0 : -1} onClick={() => onSelect(name)}>{names[name]}</button>)}
  </div>;
}

function addressLabel(node: DiagramNode, includePosition = false): string {
  return `Chain ${node.chain + 1}, ${node.domain.type}${node.domain.id === undefined ? '' : ` (${node.domain.id})`}${includePosition ? `, position ${node.index + 1}` : ''}`;
}
