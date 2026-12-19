import { engineeringReviewText, evidenceText, presetText, type WorkbenchKey } from './sequence-import-language';
import { createPortal } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, CSSProperties, DragEvent, PointerEvent, ReactElement } from 'react';
import {
  inferredDomainSubclass, LIGHT_REFERENCES, setDomainMetadata, assembleChains, disulfideEditWarnings, getDomainLightType, getDomainSubclass, getJunctionEdit, applyJunctionEdit, rebaseJunctionStructure, describeDomainMutations, declaredDisulfidesForDomain, visibleAbmlComments, MOD_TERM_LABELS,
  collectSpecificityAntigens, setSpecificityAntigen, createAbmlDomain, deleteAbmlDomain, insertAbmlDomains, setDomainAseq, supportsDomainSpecificity,
  automaticFabExchanges, crossMabDetails, describeCrossMabBond, disulfideKey, editAbmlDisulfide, exchangeEvidence, exchangeCrossMabArm, restoreFabBoundary, fabCrossoverTopology, layoutAbml, newAbmlComment, residueDisulfideDetails,
  bindDomainAnnotations, bindDomainAnnotationsSync, carryForwardDomainAnnotations, classificationReviewGroups, resolveClassificationReview, domainAnnotationRequest, extractDomainMetadata, extractDomainSequences, parseAbml, retainDomainAnnotations, retainDomainSequences, numberAbmlForEditing, renderAbmlDomainIcon, renderAbmlLegend, renderAbmlDiagram, renderAbmlSvg, serializeMinimalAbml, serializeStructureAbml, formatSlotProfile, formatValency, summarizeAbml, updateAbmlDomainGroup, updateAbmlDomains, validatedStructureAnnotations, withDomainMetadata,
  portableSource,MAX_MOLECULE_NAME_LENGTH, normalizeMoleculeName, clearNonIggSubclasses, findNonIggConstantDomains,
} from '@multiab/core';
import type { AbmlComment, AbmlDomain, AbmlDomainType, AbmlLibraryEntry, AbmlMolecule, ClassificationReviewGroup, CrossMabDetails, DiagramNode, DomainAddress, DomainAnnotation, HumanLightType, SpecificityAntigen, StructureAnnotations } from '@multiab/core';
import { appendLibraryProject, assess, assessDraft, attachAutomaticNumbering, keepsImportedSequence, libraryProject, loadHistory, matchesNumberingTarget, pinLayout, reconcileSequenceBonds, reconcileFcEdit, record, recordNumberingResult, retainSourceMetadata, sequenceProvenance, splitAbmlSequences, STORAGE_KEY, travel } from './editor-state';
import { ChainSequencePanel, SequenceColorHelp, type ChainView } from './chain-sequence-panel';
import { sequenceReportDiagram } from './chain-sequence-report';
import { CrossMabArmList, upperHingeRange } from './crossmab-panel';
import { FcMutationPanel, type MutationDisclosureOverrides } from './fc-mutation-panel';
import { InspectorReference } from './inspector-reference';
import { JunctionControls } from './junction-controls';
import type { EditorProject, EditorProvenance, EditorSnapshot, History, NumberingTarget, Offset } from './editor-state';
import { diagramPng, downloadBlob, moleculeFilename } from './export';
import { GalleryPanel } from './gallery-panel';
import { LibraryPanel } from './library-panel';
import { SequenceImport } from './sequence-import';
import { VhhReview } from './vhh-review';
import { domainNumberingMessages, sequenceImportText } from './sequence-import-language';
import type { HistoryAction, LanguagePreference } from './sequence-import-language';
import { annotateDomain, loadAnnotationEndpoint, rememberAnnotationEndpoint } from './sequence-request';
import { ButtonHints, domainDisplayName, DomainChip, HintButton, Icon, IconButton, Panel, ResizeHandle, SegmentedControl, domainFamily, useConfirmDialog } from './ui';
import type { ToastNotification } from './ui';
import { LAYOUT_KEY, LAYOUT_SIZES, loadLayout, type LayoutSize } from './editor-layout';
import { abmlDomainTokens, abmlSelectionKeys, abmlSourceParts, type AbmlDomainToken } from './abml-sync';

interface Drag { readonly pointer: number; readonly key?: string; readonly origin: Offset; readonly start: Offset; readonly scale: number; readonly inspect: boolean }
const ZERO = { x: 0, y: 0 };
const TYPING_INTERVAL = 750;
const MAX_ABML_BYTES = 2_000_000;
const PANEL_KEY = 'multiab.panels.v1';
const clampZoom = (value: number) => Math.max(.15, Math.min(5, value));
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = MAC ? '⌘' : 'Ctrl';

const PALETTE: readonly { name: WorkbenchKey; types: readonly AbmlDomainType[] }[] = [
  { name: 'heavyDomains', types: ['VH', 'CH1', 'H', 'CH2', 'CH3', 'CH4', 'CHS'] },
  { name: 'lightDomains', types: ['VL', 'CL'] },
  { name: 'singleDomain', types: ['VHH'] },
  { name: 'other', types: ['L', 'X', 'C', 'J'] },
];

const legendKeys: Readonly<Record<string, WorkbenchKey>> = {
  'Domain and connection legend': 'diagramKey',
  'Antibody constant domain': 'legendConstant',
  'Extra domain (X) / J chain': 'legendExtra',
  'Chemical cross-linker (C)': 'legendChemical',
  'Hinge (H)': 'legendHinge',
  'Linker (L)': 'legendLinker',
  Disulfide: 'disulfides',
  'Fc N-glycan (CH2 ! hides)': 'legendGlycan',
  'Charge pair (+ / _)': 'legendCharges',
  'Knob (>) / Hole (@)': 'legendKnobHole',
};

const NOTE_HELP = [['NOTE', 'noteHelpNote'], ['MOD', 'noteHelpMod'], ['ANTI', 'noteHelpAnti'], ['TYPE', 'noteHelpType'], ['LENGTH', 'noteHelpLength']] as const;

const SHORTCUTS: readonly [string, WorkbenchKey][] = [
  [`${MOD} Z`, 'undo'], [MAC ? '⌘ ⇧ Z' : 'Ctrl Y', 'redo'], ['Delete', 'deleteSelected'],
  ['← →', 'shortcutHorizontal'], ['↑ ↓', 'shortcutVertical'], ['Esc', 'shortcutClear'],
  ['F', 'shortcutFit'], ['+ −', 'shortcutZoom'], ['0', 'shortcutZoomReset'], ['shortcutShiftClick', 'shortcutInsert'],
  ['shortcutDoubleClick', 'shortcutReleasePin'],
];

type InsertMode = 'after' | 'before' | 'chain';
const SOURCE_TABS = ['source', 'library', 'gallery'] as const;
type SourceTab = typeof SOURCE_TABS[number];
const INSPECTOR_TABS = ['info', 'modification'] as const;
type InspectorTab = typeof INSPECTOR_TABS[number];

interface EditorProps extends LanguagePreference {
  resetEpoch?:number;
  initial?: EditorSnapshot | undefined;
  onSnapshot?: (s:EditorSnapshot)=>void;
  onCollect?:(s:EditorSnapshot)=>void;
  onAdd?: (s:EditorSnapshot)=>void;
  onImport: (file:File)=>void;
  onExport: ()=>void;
  batch?: { id: string; history: History; annotationEndpoint?: string; onHistoryChange: (history: History) => void; onBack: () => void };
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

export function Editor({ resetEpoch,initial,onSnapshot,onCollect,onAdd,onImport,onExport,batch, active: workspaceActive, toolbar, notify: publishToast, language }: EditorProps): ReactElement {
  const [history, setHistory] = useState<History>(() => batch?.history ?? (initial ? {past:[],present:initial,future:[]} : loadHistory()));
  const { text, validText, pins, sequences, annotations, domainAnnotations, domainMetadata, moleculeName, specificityDisplay = 'code' } = history.present;
  const [nameDraft, setNameDraft] = useState<string>();
  const t = sequenceImportText(language);
  useEffect(() => { if (history.recoveryWarning) notify(t('restoreDraft'), 'warning'); }, []);
  const sourceLabels = { source: t('chainsTab'), library: t('libraryTab'), gallery: t('gallery') };
  const inspectorLabels = { info: t('info'), modification: t('modification') };
  const [annotationEndpoint, setAnnotationEndpoint] = useState(loadAnnotationEndpoint);
  const [refreshingDomain, setRefreshingDomain] = useState<number>();
  const numberingGeneration = useRef(0);
  const pendingNumbering = useRef<{ controller: AbortController; target: NumberingTarget } | undefined>(undefined);
  const automaticNumbering = useRef(new Map<AbortController, readonly NumberingTarget[]>());
  const [hoveredChains, setHoveredChains] = useState<readonly number[]>();
  const [bondEnds, setBondEnds] = useState<string>();
  const [hoveredDomain, setHoveredDomain] = useState<string>();
  const [sourceSelectedDomains, setSourceSelectedDomains] = useState<{ tokens: readonly AbmlDomainToken[]; keys: string[] }>();
  const [selected, setSelected] = useState<string>();
  const [insertMode, setInsertMode] = useState<InsertMode>('after');
  const [{ zoom, pan, center }, setView] = useState({ zoom: 1, pan: ZERO, center: ZERO });
  const [panels, setPanels] = useState(loadPanels);
  const [layout, setLayout] = useState(loadLayout);
  const [resizing, setResizing] = useState<LayoutSize>();
  const panelId = useId();
  const [libraryOpened, setLibraryOpened] = useState(false);
  const [tab, setTab] = useState<SourceTab>('source');
  const [mini, setMini] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('info');
  const [mutationDisclosure, setMutationDisclosure] = useState<MutationDisclosureOverrides>({});
  const { confirm, confirmDialog } = useConfirmDialog();
  const latestHistory = useRef(history);
  const latestSnapshot = useRef(history.present);
  useLayoutEffect(() => {
    latestHistory.current = history;
    latestSnapshot.current = history.present;
    batch?.onHistoryChange(history);
    onSnapshot?.(history.present);
  }, [batch, history]);
  async function confirmCurrent(options: Parameters<typeof confirm>[0]): Promise<boolean> {
    const snapshot = history.present;
    return snapshot === latestSnapshot.current && await confirm(options) && snapshot === latestSnapshot.current;
  }
  const resetConfirmed = useRef(false);
  const exchangeSnapshots = useRef(new WeakMap<CrossMabDetails['arm'], { arm: CrossMabDetails['arm']; disulfides: NonNullable<StructureAnnotations['disulfides']> }>());
  const [sequenceOpen, setSequenceOpen] = useState(false);
  const [drawer, setDrawer] = useState<'sequences' | 'palette'>();
  const chainsOpen = drawer === 'sequences';
  const dirtySequence = useRef(false);
  function discardDraft() {
    return confirmCurrent({ title: t('discardEdit'), body: t('discardBody'), danger: true, confirmLabel: t('confirm') });
  }
  async function toggleDrawer(next: 'sequences' | 'palette') {
    if (dirtySequence.current && !await discardDraft()) return;
    setDrawer(open => open === next ? undefined : next);
  }
  const paletteOpen = drawer === 'palette';
  const [chainView, setChainView] = useState<ChainView>('all');
  const [dropping, setDropping] = useState(false);
  const lastTyping = useRef<number | undefined>(undefined);
  const pendingFit = useRef(true);
  const manualView = useRef(false);
  const lastFitSize = useRef<Offset | undefined>(undefined);
  const [, setViewportSize] = useState(ZERO);
  const [dragging, setDragging] = useState<{ key: string; offset: Offset }>();
  const [specificityDraft, setSpecificityDraft] = useState<string>();
  const invalidSpecificity = !!specificityDraft && !/^[a-z]*$/i.test(specificityDraft.trim());
  const [commentError, setCommentError] = useState<string>();
  const [saveFailed, setSaveFailed] = useState(false);
  const [notice, setNotice] = useState('');
  const announcedNotice = useRef('');
  const [partner, setPartner] = useState('');
  const [commentValue, setCommentValue] = useState('');
  const drag = useRef<Drag | undefined>(undefined);
  const pressedModule = useRef<string | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpDialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (helpOpen) helpDialog.current?.showModal();
  }, [helpOpen]);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const importGeneration = useRef(0);
  const backdropRef = useRef<HTMLDivElement>(null);
  const lastExternalSelection = useRef<{ value: string; start: number; end: number } | undefined>(undefined);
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
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
      setSaveFailed(false);
    } catch { setSaveFailed(true); }
  }, [batch, history.present]);

  useEffect(() => {
    if (!saveFailed) return;
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [saveFailed]);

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
      if (event.target instanceof Element && event.target.closest('.format-sketch')) {
        event.preventDefault();
        return;
      }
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
    window.addEventListener('keydown', listener);
    return () => {
      window.removeEventListener('keydown', listener);
    };
  }, []);

  const hasPins = Object.keys(pins).length > 0;
  const current = useMemo(() => {
    const input = text.replace(/\r\n?/g, '\n');
    if (text !== validText) {
      const draft = assessDraft(input);
      if (draft.diagnostics.some(d => d.severity === 'error')) return draft;
    }
    return assess(input, sequences, domainMetadata);
  }, [text, validText, sequences, domainMetadata]);
  const hasErrors = current.diagnostics.some(({ severity }) => severity === 'error');
  const vhhReviews = useMemo(() => hasErrors ? [] : classificationReviewGroups(current.molecule, history.present.domainAnnotations),
    [current, hasErrors, history.present.domainAnnotations]);
  const nonIgg = useMemo(() => hasErrors ? [] : findNonIggConstantDomains(current.molecule), [current, hasErrors]);
  const displayModel = useMemo(() => assess(validText, sequences, domainMetadata).molecule, [validText, sequences, domainMetadata]);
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
  const pairedVl = (() => {
    const partners = active && current.molecule.chains[active.chain]?.domains[active.index]?.partners;
    if (!active || !partners?.length) return undefined;
    for (const [chain, { domains }] of current.molecule.chains.entries()) {
      const index = domains.findIndex(domain => domain.type === 'VL' && domain.id !== undefined && partners.includes(domain.id));
      if (index >= 0) return { chain, index };
    }
    return undefined;
  })();
  const arms = useMemo(() => crossMabDetails(displayModel, annotations), [displayModel, annotations]);
  const exchanges = useMemo(() => inspectorTab === 'modification' ? automaticFabExchanges(displayModel, annotations, bindings) : [],
    [inspectorTab, displayModel, annotations, bindings]);
  const activeArm = active && arms.find(({ arm }) => arm.ch1 === active.domain.id || arm.cl === active.domain.id);
  const residueBonds = useMemo(() => residueDisulfideDetails(displayModel, annotations), [displayModel, annotations]);
  const selectedResidueBonds = residueBonds.filter(({ bond, leftPosition, rightPosition }) => {
    if (bond.left.domainId !== active?.domain.id && bond.right.domainId !== active?.domain.id) return false;
    if (!activeArm?.bondPositions) return true;
    const { arm, bondPositions } = activeArm;
    return !((bond.left.domainId === arm.ch1 && bond.right.domainId === arm.cl && leftPosition === bondPositions.ch1 && rightPosition === bondPositions.cl)
      || (bond.right.domainId === arm.ch1 && bond.left.domainId === arm.cl && rightPosition === bondPositions.ch1 && leftPosition === bondPositions.cl));
  });
  const bondTargets = active && active.domain.type !== 'L' && active.domain.split === undefined
    ? frame.nodes.filter((node) => node.key !== active.key && node.domain.type !== 'L' && node.domain.split === undefined
      && (node.domain.id === undefined || node.domain.id !== active.domain.id)) : [];
  const bondTarget = bondTargets.find(({ key }) => key === partner);
  const fromId = active?.domain.id;
  const toId = bondTarget?.domain.id;
  const bondPair = fromId === undefined || toId === undefined ? undefined : disulfideKey(fromId, toId);
  const referenceBond = bondPair !== undefined && activeArm && disulfideKey(activeArm.arm.ch1, activeArm.arm.cl) === bondPair
    ? activeArm.arm.bond : undefined;
  const declaredBond = frame.edges.find(({ from, to, kind, disulfides }) => kind === 'interaction' && disulfides > 0
    && ((from === active?.key && to === bondTarget?.key) || (from === bondTarget?.key && to === active?.key)))?.disulfides;
  const bondStatus = referenceBond === 'annotated' ? t('annotated') : declaredBond ? t('declaredAbml') : '';
  const hingeBond = active?.domain.type === 'H' && bondTarget?.domain.type === 'H';
  const [bondCount, setBondCount] = useState<string>();
  const countValue = bondCount ?? declaredBond ?? 2;
  const invalidCount = !Number.isSafeInteger(Number(countValue)) || Number(countValue) < 1;
  const options = useMemo(() => ({ chainLabels: true, specificityDisplay, layout: frame, automaticLayout: automatic,
    interactive: true, formatHoverText: (value: string) => evidenceText(t, value), ...(annotations ? { annotations } : {}), ...(bindings ? { bindings } : {}),
    ...(selected === undefined ? {} : { selected }) }), [specificityDisplay, frame, automatic, selected, annotations, bindings, t]);
  const legend = useMemo(() => renderAbmlLegend(language === 'en' ? undefined : label => {
    const specificity = /^(.*) · specificity \.([a-z])$/.exec(label);
    return specificity ? t('legendSpecificity', { domain: specificity[1]!, code: specificity[2]! })
      : legendKeys[label] ? t(legendKeys[label]) : label;
  }), [language, t]);
  const paletteGlyphs = useMemo(() => new Map(PALETTE.flatMap(({ types }) => types.map((type) => [type, renderAbmlDomainIcon(type)]))), []);
  const { svg, bounds } = useMemo(() => renderAbmlDiagram(displayModel, options), [displayModel, options]);
  const diagramMarkup = useMemo(() => ({ __html: svg }), [svg]);
  useEffect(() => {
    const diagram = viewportRef.current?.querySelector('.diagram');
    if (!diagram) return;
    const chains = new Set(hoveredChains?.map(String));
    diagram.toggleAttribute('data-highlighting', chains.size > 0);
    for (const element of diagram.querySelectorAll('[data-chain]')) {
      element.toggleAttribute('data-chain-highlight', chains.has(element.getAttribute('data-chain') ?? ''));
    }
  }, [hoveredChains, svg]);
  const addReason = !summary.domainCount ? t('bdNoCanvas') : hasErrors ? t('bdFix') : formatSlotProfile(displayModel).valid ? ''
    : displayModel.chains.some(chain=>chain.domains.some(d=>['VH','VL','VHH'].includes(d.type) && d.specificity && d.id===undefined))
      ? t('bdNoIds') : t('bdMissing');
  const canEdit = !hasErrors;
  const miniSource = useMemo(() => mini && canEdit ? serializeMinimalAbml(displayModel) : undefined, [mini, canEdit, displayModel]);
  // Match the LF line endings used by textarea.value and its selection offsets.
  const displayedSource = (miniSource ?? text).replace(/\r\n?/g, '\n');
  const sourceVisible = panels.source && tab === 'source';
  const sourceTokens = useMemo(() => canEdit ? abmlDomainTokens(displayedSource) : [], [canEdit, displayedSource]);
  const sourceParts = useMemo(() => abmlSourceParts(displayedSource, sourceTokens), [displayedSource, sourceTokens]);
  const rangeKeys = sourceVisible && sourceSelectedDomains?.tokens === sourceTokens ? sourceSelectedDomains.keys : undefined;
  const highlightedDomains = useMemo(() => {
    if (bondEnds) return new Set(bondEnds.split(' '));
    const keys = new Set(rangeKeys);
    if (canEdit && hoveredDomain) keys.add(hoveredDomain);
    return keys;
  }, [rangeKeys, canEdit, hoveredDomain, bondEnds]);
  useLayoutEffect(() => {
    const diagram = viewportRef.current?.querySelector('.diagram');
    if (!diagram) return;
    for (const node of diagram.querySelectorAll<SVGGElement>('[data-node]')) {
      const key = node.dataset.node!;
      node.toggleAttribute('data-domain-highlight', highlightedDomains.has(key));
      node.toggleAttribute('data-domain-selected', canEdit && key === selected);
    }
  }, [canEdit, highlightedDomains, selected, svg]);

  function syncSourceScroll(): void {
    const field = sourceRef.current;
    const backdrop = backdropRef.current;
    if (!field || !backdrop) return;
    backdrop.scrollTop = field.scrollTop;
    backdrop.scrollLeft = field.scrollLeft;
  }

  useLayoutEffect(() => {
    const field = sourceRef.current;
    const backdrop = backdropRef.current;
    if (!field || !backdrop) return;
    function alignSource() {
      if (!field || !backdrop) return;
      // Match the textarea's text area, excluding any visible scrollbars.
      backdrop.style.width = `${field.clientWidth}px`;
      backdrop.style.height = `${field.clientHeight}px`;
      syncSourceScroll();
    }
    alignSource();
    const observer = new ResizeObserver(alignSource);
    observer.observe(field);
    return () => observer.disconnect();
  }, [displayedSource, sourceVisible]);

  function revealSourceDomain(key: string | undefined): void {
    const field = sourceRef.current;
    const backdrop = backdropRef.current;
    if (!key || !field?.clientHeight || !backdrop) return;
    syncSourceScroll();
    const token = backdrop.querySelector(`[data-source-domain="${key}"]`);
    const visible = backdrop.getBoundingClientRect();
    const rects = Array.from(token?.getClientRects() ?? []);
    const first = rects[0];
    if (!first || rects.some(rect => rect.top >= visible.top && rect.bottom <= visible.bottom)) return;
    field.scrollTop += first.top < visible.top ? first.top - visible.top : first.bottom - visible.bottom;
    syncSourceScroll();
  }

  useLayoutEffect(() => {
    if (sourceVisible && sourceRef.current !== document.activeElement) revealSourceDomain(selected);
  }, [sourceVisible, sourceTokens, selected]);

  function hoverSource(event: PointerEvent<HTMLTextAreaElement>): void {
    if (event.pointerType === 'touch' || !sourceTokens.length) return;
    const { clientX, clientY } = event;
    const backdrop = backdropRef.current;
    if (!backdrop) return;
    const visible = backdrop.getBoundingClientRect();
    let key: string | undefined;
    if (clientX >= visible.left && clientX < visible.right && clientY >= visible.top && clientY < visible.bottom) {
      for (const token of backdrop.querySelectorAll<HTMLElement>('[data-source-domain]')) {
        if (!Array.from(token.getClientRects()).some(rect => clientX >= rect.left && clientX < rect.right && clientY >= rect.top && clientY < rect.bottom)) continue;
        key = token.dataset.sourceDomain;
        break;
      }
    }
    setHoveredDomain(key);
  }

  function selectSource(field: HTMLTextAreaElement, locateCaret: boolean): void {
    if (!sourceTokens.length || field.value !== displayedSource) return;
    if (!locateCaret && field.selectionStart === field.selectionEnd) return;
    const external = lastExternalSelection.current;
    if (!locateCaret && external?.value === field.value && external.start === field.selectionStart && external.end === field.selectionEnd) return;
    lastExternalSelection.current = undefined;
    const keys = abmlSelectionKeys(sourceTokens, field.selectionStart, field.selectionEnd);
    if (locateCaret && keys.length === 1 && keys[0] !== selected) select(keys[0], true);
    setSourceSelectedDomains(keys.length > (locateCaret ? 1 : 0) ? { tokens: sourceTokens, keys } : undefined);
  }
  const topologyOnly = !!summary.domainCount && !displayModel.sequences.some(record => record.kind === 'ASEQ')
    && !annotations?.arms.length && !annotations?.disulfides?.length
    && ['abml-paste', 'abml-file', 'batch-abml', 'unknown'].includes(history.present.provenance?.source ?? 'unknown');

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
    if (!input) { setNotice(t('numberingRequiresAseq')); return; }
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
      if (!binding || binding.stale.length) throw new Error(t('numberingMismatch'));
      if (!isCurrent()) return;
      lastTyping.current = undefined;
      setHistory(prior => isCurrent() ? recordNumberingResult(prior, target, annotation) : prior);
      if (binding.status === 'unavailable') notify(t('numberingFailedDomain'), 'warning');
      else setNotice(t('numberingUpdated'));
    } catch (error) {
      if (!isCurrent()) return;
      notify(error instanceof DOMException && error.name === 'TimeoutError' ? t('numberingTimedOut')
        : error instanceof TypeError ? t('numberingUnreachable')
        : error instanceof Error ? evidenceText(t, error.message) : t('numberingRefreshFailed'), 'error');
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
    setNotice(t('sequenceAutoNumbering'));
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
    if (latest) setNotice(unavailable ? t('sequenceAutoNumberingPartial') : t('sequenceAutoNumbered'));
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
    domainAnnotationInput?: readonly DomainAnnotation[] | 'carry' | null, project?: Pick<EditorProject, 'sequences' | 'domainMetadata' | 'provenance' | 'pins' | 'moleculeName' | 'specificityDisplay'>,
    actionLabel: HistoryAction = 'historySource'): void {
    publishToast();
    const now = performance.now();
    const merge = typing && lastTyping.current !== undefined && now - lastTyping.current <= TYPING_INTERVAL;
    lastTyping.current = typing ? now : undefined;
    const split = splitAbmlSequences(value, project?.sequences ?? (typing ? latestSnapshot.current.sequences : undefined));
    const hasExplicitSequences = (!typing && project !== undefined && 'sequences' in project)
      || split.sequences !== (project?.sequences ?? (typing ? latestSnapshot.current.sequences : undefined));
    const baseSequences = hasExplicitSequences ? split.sequences : latestSnapshot.current.sequences;
    const previousMolecule = parseAbml(latestSnapshot.current.validText).molecule;
    const extracted=split.abml!==value&&!!parseAbml(value).molecule.sequences.length;
    const previewParsed = parseAbml(split.abml);
    const previewSequences = hasExplicitSequences ? baseSequences : retainDomainSequences(previewParsed.molecule, baseSequences, previousMolecule);
    const result = assess(split.abml, previewSequences);
    const valid = !result.diagnostics.some(({ severity }) => severity === 'error');
    if(valid&&extracted)notify(t('iaExtract'),'success');
    if (typing && valid && !resetConfirmed.current && latestSnapshot.current.provenance?.backendAnnotation
      && !keepsImportedSequence(assess(latestSnapshot.current.validText, latestSnapshot.current.sequences).molecule, result.molecule)) {
      // The edit no longer resembles the imported molecule, so its sequences and numbering would be cleared.
      lastTyping.current = undefined;
      void confirmCurrent({ title: t('resetImportedTitle'), body: <p>{t('resetImportedBody')}</p>, confirmLabel: t('resetImportedConfirm'), danger: true })
        .then(accepted => {
          if (!accepted) return;
          resetConfirmed.current = true;
          try { commitText(value, retainPins, typing, annotationInput, domainAnnotationInput, project, actionLabel); }
          finally { resetConfirmed.current = false; }
        });
      return;
    }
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
      const explicitMetadata = !!project && ('domainMetadata' in project || project.provenance !== undefined);
      const model = explicitMetadata ? withDomainMetadata(assessed.molecule, project.domainMetadata)
        : retainSourceMetadata(assessed.molecule, priorValid, prior.present.domainMetadata);
      const nextMetadata = extractDomainMetadata(model);
      const isValid = !assessed.diagnostics.some(({ severity }) => severity === 'error');
      const unrelated = isValid && typing && Boolean(prior.present.provenance?.backendAnnotation)
        && !keepsImportedSequence(assess(prior.present.validText, prior.present.sequences).molecule, assessed.molecule);
      const nextSequences = isValid ? (unrelated&&!extracted ? undefined : retainedSequences) : prior.present.sequences;
      const metadata = isValid ? (unrelated ? undefined : nextMetadata) : prior.present.domainMetadata;
      const next = isValid ? validatedStructureAnnotations(assessed.molecule, annotationInput === undefined && !unrelated ? prior.present.annotations : annotationInput ?? undefined)
        : prior.present.annotations;
      const records = unrelated ? undefined : prior.present.domainAnnotations;
      let domains = records;
      if (isValid) {
        if (domainAnnotationInput === 'carry') {
          domains = records && carryForwardDomainAnnotations(assess(prior.present.validText, prior.present.sequences, prior.present.domainMetadata).molecule, model, records);
        } else if (domainAnnotationInput !== undefined) domains = domainAnnotationInput ?? undefined;
        else if (records) domains = retainDomainAnnotations(assessed.molecule, records);
      }
      const source = (isValid && project?.provenance) || (unrelated ? { source: 'abml-paste' as const } : prior.present.provenance);
      const replaceProject = isValid && project?.provenance !== undefined;
      const name = replaceProject ? project.moleculeName ?? (batch ? prior.present.moleculeName : undefined) : prior.present.moleculeName;
      const mode = replaceProject ? project.specificityDisplay : prior.present.specificityDisplay;
      return record(prior, { text: split.abml, validText: isValid ? split.abml : prior.present.validText, pins: retainPins || !isValid ? prior.present.pins : project?.pins ?? {},
        ...(nextSequences?.length ? { sequences: nextSequences } : {}), ...(metadata ? { domainMetadata: metadata } : {}),
        ...(name ? { moleculeName: name } : {}),
        ...(mode ? { specificityDisplay: mode } : {}),
        ...(next ? { annotations: next } : {}), ...(domains?.length ? { domainAnnotations: domains } : {}),
        ...(source ? { provenance: source } : {}) }, merge&&!extracted, unrelated || (isValid && !typing && actionLabel === 'historySource' && hasExplicitSequences) ? 'historyLoad' : actionLabel);
    });
  }

  async function loadText(value: string, label: string, { sequences: projectSequences, annotations, domainAnnotations, domainNumberingIssues, ...project }: EditorProject, draftChecked = false): Promise<void> {
    if (!draftChecked && dirtySequence.current && !await discardDraft()) return;
    const split = splitAbmlSequences(value, projectSequences);
    const issue = assess(split.abml, split.sequences).diagnostics.find(({ severity }) => severity === 'error');
    if (issue) { notify(t('loadStructureFailed', { name: label, detail: evidenceText(t, issue.message) }), 'error'); return; }
    cancelNumberingRefresh();
    setNameDraft(undefined);
    setMini(false);
    if (project.provenance?.source === 'sequences') openTab('source');
    commitText(split.abml, false, false, annotations ?? null, domainAnnotations ?? null,
      { ...project, sequences: split.sequences, provenance: project.provenance ?? { source: 'unknown' } }, 'historyLoad');
    select(undefined);
    pendingFit.current = true;
    const fromCatalog = project.provenance?.source === 'library' || project.provenance?.source === 'gallery';
    const previous = fromCatalog && Boolean(text || validText || moleculeName) ? history.present : undefined;
    const warnings = domainNumberingMessages(language, domainNumberingIssues);
    if (warnings.length) notify(warnings.join(' '), 'warning', previous);
    else notify(fromCatalog ? t('libraryLoaded', { title: label }) : t('loadedStructure', { name: label }), 'success', previous);
  }

  function pickLibrary(entry: AbmlLibraryEntry): void {
    if (entry.group !== 'blocks') {
      loadText(entry.abml, entry.title, libraryProject(entry));
      return;
    }
    const previous = latestHistory.current.present;
    const added = canEdit ? appendLibraryProject(previous, entry) : undefined;
    if (!added) {
      notify(t('libraryAddBlocked'), 'warning');
      return;
    }
    cancelNumberingRefresh();
    lastTyping.current = undefined;
    setNameDraft(undefined);
    setHistory(prior => record(prior, added.snapshot, false, 'historyAddBlock'));
    select(`c${added.firstAdded.chain}d${added.firstAdded.index}`);
    if (added.wasEmpty || !manualView.current) pendingFit.current = true;
    notify(t('libraryAdded', { title: entry.title }), 'success', previous);
  }

  function resolveVhh(group: ClassificationReviewGroup, action: 'keep' | 'switch'): void {
    if (!canEdit || !history.present.domainAnnotations) return;
    const { molecule, domainAnnotations } = resolveClassificationReview(
      current.molecule, history.present.domainAnnotations, group, action);
    commitText(action === 'keep' ? text : serializeStructureAbml(molecule), true, false, undefined, domainAnnotations,
      action === 'keep' ? undefined : { sequences: extractDomainSequences(molecule), domainMetadata: extractDomainMetadata(molecule) },
      action === 'keep' ? 'historyVhhKeep' : 'historyVhhSwitch');
  }

  function clearNonIggTags(): void {
    const next = clearNonIggSubclasses(current.molecule);
    commitText(serializeStructureAbml(next), true, false, undefined, undefined, { sequences: extractDomainSequences(next), domainMetadata: extractDomainMetadata(next) }, 'historyClearNonIgg');
    notify(t('nonIggCleared'), 'success', history.present);
  }

  async function pasteAbml(event: ClipboardEvent<HTMLTextAreaElement>): Promise<void> {
    const field = event.currentTarget;
    const fromMini = miniSource !== undefined;
    if (!fromMini && (field.selectionStart !== 0 || field.selectionEnd !== field.value.length)) return;
    if (!event.clipboardData.types.includes('text/plain')) return;
    const value = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    const { diagnostics } = assessDraft(value);
    const invalid = diagnostics.some(({ severity }) => severity === 'error');
    if (invalid && !fromMini) return;
    event.preventDefault();
    if (dirtySequence.current && !await discardDraft()) return;
    if (fromMini) {
      setSourceSelectedDomains(undefined);
      setHoveredDomain(undefined);
      setDiagnosticsOpen(diagnostics.length > 0);
    }
    if (invalid) {
      // Preserve the pasted source verbatim, including invalid inline sequences.
      setMini(false);
      lastTyping.current = undefined;
      cancelNumberingRefresh();
      setNotice('');
      publishToast();
      setHistory(prior => record(prior, { ...prior.present, text: value }, false, 'historySource'));
      return;
    }
    await loadText(value, t('pastedAbml'), { provenance: { source: 'abml-paste' } }, true);
  }

  function edit(change: (molecule: AbmlMolecule) => AbmlMolecule, retainPins = true, carryNumbering = false, actionLabel: HistoryAction = 'historyDomain', structure?: StructureAnnotations | null): boolean {
    if (!canEdit) return false;
    try {
      const changed = change(current.molecule);
      const next = changed.chains.some(chain => chain.domains.some(domain => domain.metadata && domain.id === undefined))
        ? numberAbmlForEditing(changed) : changed;
      const value = serializeStructureAbml(next);
      const nextSequences = extractDomainSequences(next);
      const issue = assess(value, nextSequences).diagnostics.find(({ severity }) => severity === 'error');
      if (issue) { setNotice(issue.message); return false; }
      commitText(value, retainPins, false, structure, carryNumbering ? 'carry' : undefined, { sequences: nextSequences, domainMetadata: extractDomainMetadata(next) }, actionLabel);
      setNotice('');
      return true;
    } catch (error) { setNotice(error instanceof Error ? evidenceText(t, error.message) : t('diagramUpdateFailed')); return false; }
  }

  async function exchangeArm(details: CrossMabDetails): Promise<void> {
    const plan = exchanges.find(item => item.details === details);
    const input = plan?.source ?? text;
    const structure = plan?.annotations ?? annotations;
    const domainSequences = plan?.sequences ?? sequences;
    const next = exchangeCrossMabArm(input, details);
    if (next === input) return;
    if (!details.crossed && details.arm.upper === '' && details.arm.hingeSequence.startsWith('EPKSC')
      && !await confirmCurrent({
        title: t('crossMabWithoutHingeTitle'),
        body: t('crossMabWithoutHingeBody'),
        confirmLabel: t('createCrossMab'),
      })) return;
    const affected = new Set([details.arm.ch1, details.arm.cl, details.arm.hinge]);
    const moved = new Set([details.arm.ch1, details.arm.cl, details.ch1JunctionLinker?.id]);
    const bonds = structure?.disulfides ?? [];
    // Each exchange has its own identity, including when revisiting it through undo.
    const snapshot = details.crossed ? exchangeSnapshots.current.get(details.arm) : undefined;
    const exchangedArm = snapshot?.arm ?? { ...details.arm,
      bond: details.arm.bond === 'annotated' ? 'unknown' as const : details.arm.bond };
    if (!details.crossed) exchangeSnapshots.current.set(exchangedArm, { arm: details.arm,
      disulfides: bonds.filter(bond => moved.has(bond.left.domainId) || moved.has(bond.right.domainId)) });
    let changed: StructureAnnotations = { version: 1,
      arms: (structure?.arms ?? []).map(arm => arm === details.arm ? exchangedArm : arm),
      disulfides: exchangeEvidence(bonds, moved, snapshot?.disulfides) };
    let model = assess(next, domainSequences, domainMetadata).molecule;
    const restore = details.crossed && details.arm.upper;
    if (restore) {
      try {
        ({ molecule: model, annotations: changed } = restoreFabBoundary(model, details.arm, changed));
      } catch (error) {
        setNotice(error instanceof Error ? evidenceText(t, error.message) : t('diagramUpdateFailed'));
        return;
      }
    }
    const retained = domainAnnotations?.filter(record => !affected.has(record.domain_id)
      && !record.eu?.dependencies?.some(dependency => affected.has(dependency.domain_id)));
    commitText(restore ? serializeStructureAbml(model) : next, true, false, changed, retained ?? null,
      { sequences: restore ? extractDomainSequences(model) : domainSequences, domainMetadata }, 'historyCrossMab');
    const targets = model.chains.flatMap(({ domains }, chain) => domains.flatMap(({ id }, index) =>
      id !== undefined && (affected.has(id) || domainAnnotations?.some(record => record.domain_id === id && !retained?.includes(record))) ? [{ chain, index }] : []));
    if (targets.length) void autoNumberDomains(model, targets);
    select(`c${details.cl.chain}d${details.cl.index + Number(!!details.ch1JunctionLinker)}`);
    setNotice(details.crossed ? t('restoredFab')
      : `${details.arm.upper ? t('crossMabExchangedHinge') : t('crossMabExchanged')} ${t('crossMabElbowCheck')}`);
  }

  function editSelected(update: (domain: AbmlDomain) => AbmlDomain, wholeSplit = false, actionLabel: HistoryAction = 'historyDomain', structure?: StructureAnnotations | null): boolean {
    if (!active) return false;
    return edit((molecule) => wholeSplit
      ? updateAbmlDomainGroup(molecule, active, update)
      : updateAbmlDomains(molecule, (domain, address) => address.chain === active.chain && address.index === active.index ? update(domain) : domain), true, false, actionLabel);
  }

  function applyFcEdit(next: AbmlMolecule): void {
    const { molecule, structure, review } = reconcileFcEdit(displayModel, next, annotations);
    if (edit(() => molecule, true, true, 'historyFc', structure ?? null) && review) notify(t('fabBondReview'), 'warning');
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
      const { molecule: edited, removed, structure: nextStructure } = reconcileSequenceBonds(molecule, annotations, before, after, changed);
      if (removed && !await confirmCurrent({
        title: t('saveSequenceRemoveBonds'),
        body: t('aseqRemovedBonds', { count: removed }),
        confirmLabel: t('saveSequence'), danger: true,
      })) return false;
      const overwritten = [...new Set(targets.map(({ chain }) => chain + 1))].sort((a, b) => a - b);
      const lostFcEdits = [...new Set(targets.flatMap(({ chain, index }) =>
        (current.molecule.chains[chain]?.domains[index]?.metadata?.fcEdits?.length ?? 0) > (edited.chains[chain]?.domains[index]?.metadata?.fcEdits?.length ?? 0)
          ? [chain + 1] : []))].sort((a, b) => a - b);
      if ((overwritten.length > 1 || lostFcEdits.length) && !await confirmCurrent({
        title: t('saveSequenceScopeTitle'),
        body: <ul>
          {overwritten.length > 1 && <li>{t('saveSequenceOverwrites', { chains: overwritten.join(', ') })}</li>}
          {lostFcEdits.length > 0 && <li>{t('saveSequenceClearsFcEdits', { chains: lostFcEdits.join(', ') })}</li>}
        </ul>,
        confirmLabel: t('saveSequence'),
      })) return false;
      commitText(serializeStructureAbml(edited), true, false, nextStructure ?? null, remaining ?? null, { sequences: extractDomainSequences(edited), domainMetadata: extractDomainMetadata(edited) }, 'historySequence');
      const numbering = edited.chains.flatMap(({ domains }, chain) => domains.flatMap(({ id }, index) =>
        id !== undefined && affected.has(id) ? [{ chain, index }] : []));
      if (numbering.length) void autoNumberDomains(edited, numbering);
      else setNotice(t('sequenceSaved', { count: domainIds.length }));
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? evidenceText(t, error.message) : t('saveSequenceFailed'));
      return false;
    }
  }

  function insertType(type: AbmlDomainType, mode: InsertMode): void {
    if (!canEdit) return;
    try {
      const target = mode === 'chain' ? undefined : active;
      const { molecule, inserted } = insertAbmlDomains(current.molecule, target ? [target] : [], type, target ? mode : 'chain');
      if (edit(() => molecule, false, false, 'historyInsert') && inserted[0]) {
        select(`c${inserted[0].chain}d${inserted[0].index}`);
      }
    } catch (error) {
      setNotice(error instanceof Error ? evidenceText(t, error.message) : t('insertFailed'));
    }
  }

  const hasProjectContent = Boolean(text || validText || moleculeName || history.present.sequences?.length || history.present.annotations);
  async function clearCanvas(): Promise<void> {
    if (!hasProjectContent || (dirtySequence.current && !await discardDraft())) return;
    if (!await confirmCurrent({ title: t('historyClear'), body: <p>{t('clearCheck')}</p>, confirmLabel: t('historyClear'), danger: true })) return;
    cancelNumberingRefresh();
    setNameDraft(undefined);
    commitText('', false, false, null, null, { sequences: undefined, provenance: { source: 'unknown' } }, 'historyClear');
    select(undefined);
    pendingFit.current = true;
    notify(t('canvasCleared'), 'success', history.present);
  }

  function deleteSelected() {
    if (!active) return;
    if (edit((molecule) => deleteAbmlDomain(molecule, active), false, false, 'historyDelete')) {
      select(undefined);
      notify(t('historyDelete'), 'success', history.present);
    }
  }

  type JunctionChange = Parameters<typeof applyJunctionEdit>[3];
  async function changeJunction(chain: number, index: number, change: JunctionChange): Promise<void> {
    if (!canEdit) return;
    try {
      const next = applyJunctionEdit(numberAbmlForEditing(current.molecule), chain, index, change);
      const updated = rebaseJunctionStructure(current.molecule, next, annotations, chain, index);
      const valid = validatedStructureAnnotations(next, updated);
      if (((annotations?.arms.length ?? 0) > (valid?.arms.length ?? 0)
        || (annotations?.disulfides?.length ?? 0) > (valid?.disulfides?.length ?? 0))
        && !await confirmCurrent({
          title: t('junctionReviewTitle'),
          body: t('junctionReviewBody'),
          confirmLabel: t('applyJunction'), danger: true,
        })) return;
      const value = serializeStructureAbml(next);
      const nextSequences = extractDomainSequences(next);
      const issue = assess(value, nextSequences).diagnostics.find(d => d.severity === 'error');
      if (issue) throw Error(issue.message);
      commitText(value, true, false, valid ?? null, 'carry', { sequences: nextSequences, domainMetadata: extractDomainMetadata(next) }, 'historyJunction');
      setNotice(t('junctionUpdated'));
      void autoNumberDomains(next, [{ chain, index }]);
    } catch (error) { setNotice(error instanceof Error ? evidenceText(t, error.message) : t('junctionFailed')); }
  }

  async function setLightType(chain: number, index: number, type: HumanLightType): Promise<void> {
    const base = current.molecule;
    const domain = base.chains[chain]?.domains[index];
    if (!canEdit || !domain?.metadata?.libraryCL || domain.type !== 'CL' || !domain.id || domain.split !== undefined) return;
    const previous = getDomainLightType(domain);
    if (!previous || previous === type) return;
    const before = LIGHT_REFERENCES[previous].sequence;
    if (!base.sequences.some(r => r.kind === 'ASEQ' && r.id === domain.id && r.value === before)) return;
    const ref = LIGHT_REFERENCES[type];
    const sequence = ref.sequence;
    cancelNumberingRefresh(false);
    const generation = numberingGeneration.current;
    const snapshot = history.present;
    const controller = new AbortController();
    try {
      const edited = setDomainAseq(base, [{ chain, index }], sequence, euByDomain, bindings).molecule;
      const next = updateAbmlDomains(edited, d => d.id === domain.id ? setDomainMetadata(d, { libraryCL: true, lightType: type }) : d);
      const input = domainAnnotationRequest(next, chain, index);
      if (!input) throw Error(t('numberingMismatch'));
      pendingNumbering.current = { controller, target: { chain, index, input } };
      setRefreshingDomain(domain.id);
      const annotation = await annotateDomain(input, annotationEndpoint, controller.signal);
      const binding = (await bindDomainAnnotations(next, [annotation])).get(domain.id);
      if (binding?.eu?.reference !== ref.accession || binding.stale.length) throw Error(t('numberingMismatch'));
      if (generation !== numberingGeneration.current || snapshot !== latestHistory.current.present) return;
      const position = sequence.lastIndexOf('C') + 1;
      const downstream = new Set(base.chains[chain]!.domains.slice(index + 1).map(d => d.id));
      const arms = annotations?.arms.map(arm => {
        if (arm.cl !== domain.id) return arm;
        const endpoints = arm.endpoints ?? (arm.bond === 'unknown' ? undefined : { ch1: arm.ch1Sequence.length, cl: before.length });
        return { ...arm, clSequence: sequence, ...(endpoints ? { endpoints: { ...endpoints, cl: position } } : {}) };
      });
      const bonds = annotations?.disulfides?.map(bond => {
        const move = (site: typeof bond.left) => {
          if (downstream.has(site.domainId)) return { ...site, chainPosition: site.chainPosition + sequence.length - before.length };
          if (site.domainId !== domain.id) return site;
          if (site.position !== before.lastIndexOf('C') + 1) throw Error(t('numberingMismatch'));
          return { ...site, sequence, position, chainPosition: site.chainPosition + position - site.position };
        };
        return { ...bond, left: move(bond.left), right: move(bond.right),
          source: [bond.left, bond.right].some(site => site.domainId === domain.id) ? ref.accession + ' CL' : bond.source };
      });
      const structure = validatedStructureAnnotations(next, annotations && arms
        ? { ...annotations, arms, ...(bonds ? { disulfides: bonds } : {}) } : annotations);
      if (arms?.length && structure?.arms.length !== arms.length) throw Error(t('numberingMismatch'));
      if (bonds?.length && structure?.disulfides?.length !== bonds.length) throw Error(t('numberingMismatch'));
      const records = retainDomainAnnotations(next, [...(domainAnnotations ?? []).filter(a => a.domain_id !== domain.id), annotation]);
      commitText(serializeStructureAbml(next), true, false, structure ?? null, records ?? null,
        { sequences: extractDomainSequences(next), domainMetadata: extractDomainMetadata(next) }, 'historyLightType');
      setNotice(t('clSwitchCheck'));
    } catch (error) {
      if (!controller.signal.aborted) setNotice(t('lightTypeFailed'));
    } finally {
      if (pendingNumbering.current?.controller === controller) {
        pendingNumbering.current = undefined;
        setRefreshingDomain(undefined);
      }
    }
  }

  async function changeDisulfide(enabled: boolean): Promise<void> {
    if (!canEdit || !active || !bondTarget || (enabled && hingeBond && invalidCount)) return;
    try {
      const count = enabled && hingeBond ? Number(countValue) : undefined;
      if (enabled && (!declaredBond || (count ?? 0) > declaredBond)) {
        const molecule = current.molecule;
        const warnings = disulfideEditWarnings(molecule, assembleChains(molecule, bindings), active, bondTarget, count ?? 1,
          residueBonds.map(({ bond }) => bond));
        if (warnings.length && !await confirmCurrent({
          title: t('declareBondTitle'), body: <ul>{warnings.map((warning, index) => <li key={index}>{evidenceText(t, warning)}</li>)}</ul>,
          confirmLabel: t('declareBond'),
        })) return;
      }
      const next = editAbmlDisulfide(current.molecule, annotations, active, bondTarget, enabled, count);
      if (next.molecule === current.molecule && next.annotations === annotations) return;
      commitText(serializeStructureAbml(next.molecule), true, false, next.annotations ?? null, undefined, { sequences: extractDomainSequences(next.molecule), domainMetadata: extractDomainMetadata(next.molecule) }, 'historyDisulfide');
      if (!enabled) setBondCount(undefined);
      setNotice(enabled ? declaredBond ? t('bondCountUpdated') : t('bondAdded') : t('bondRemoved'));
    } catch (error) {
      setNotice(error instanceof Error ? evidenceText(t, error.message) : t('bondUpdateFailed'));
    }
  }

  function select(key: string | undefined, fromSource = false) {
    if (!fromSource) {
      setSourceSelectedDomains(undefined);
      const field = sourceRef.current;
      // A delayed select event for the existing caret must not replace an external selection.
      lastExternalSelection.current = field && field === document.activeElement
        ? { value: field.value, start: field.selectionStart, end: field.selectionEnd } : undefined;
      revealSourceDomain(key);
    }
    if (key !== selected) {
      setSpecificityDraft(undefined);
      setCommentError(undefined);
    }
    setSelected(key);
    setPartner('');
    setBondCount(undefined);
  }

  function historyHint(direction: 'undo' | 'redo') {
    const action = (direction === 'undo' ? history.present : history.future[0])?.actionLabel;
    return action ? t(direction) + ' · ' + t(action) : t(direction);
  }
  function undo(direction: 'undo' | 'redo'): void {
    restoreHistory(prior => travel(prior, direction), historyHint(direction));
  }

  async function restoreHistory(transition: (prior: History) => History, message: string): Promise<void> {
    if (dirtySequence.current && !await discardDraft()) return;
    const currentHistory = latestHistory.current;
    const next = transition(currentHistory);
    if (next === currentHistory) return;
    if (!manualView.current || [currentHistory.present, next.present].some(s => s.actionLabel === 'historyClear' || s.actionLabel === 'historyLoad')) pendingFit.current = true;
    setNameDraft(undefined);
    cancelNumberingRefresh();
    lastTyping.current = undefined;
    publishToast();
    setNotice(message);
    setDiagnosticsOpen(next.present.text !== next.present.validText);
    setHistory(transition);
    setPartner('');
    setBondCount(undefined);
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

  keyHandler.current = (event) => {
    if (sequenceOpen || confirmDialog || event.defaultPrevented || (event.target instanceof Element && event.target.closest('dialog'))) return;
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
    if (key === 'escape') { if (document.querySelector('.toast, :popover-open, dialog[open]')) return; select(undefined); return; }
    if (key === '?') { setHelpOpen(true); return; }
    const inDiagram = event.target instanceof Element && event.target.closest('.viewport, .chain-list');
    if ((key === 'delete' || key === 'backspace') && inDiagram && active && canEdit) { event.preventDefault(); deleteSelected(); return; }
    const arrows: Record<string, 'left' | 'right' | 'up' | 'down'> = { arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down' };
    const direction = arrows[key];
    if (direction && inDiagram) { event.preventDefault(); move(direction); return; }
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
    const bond = event.target instanceof Element ? event.target.closest<SVGGElement>('[data-bond-ends]') : null;
    setBondEnds(bond?.dataset.bondEnds);
    if (bond) { bond.focus(); return; }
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

  const dragFrame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(dragFrame.current), []);
  function onPointerMove(event: PointerEvent<HTMLDivElement>): void {
    const currentDrag = drag.current;
    if (!currentDrag) {
      if (canEdit && event.pointerType !== 'touch') {
        setBondEnds(event.target instanceof Element ? event.target.closest<SVGGElement>('[data-bond-ends]')?.dataset.bondEnds : undefined);
        setHoveredDomain(event.target instanceof Element ? event.target.closest<SVGGElement>('[data-node]')?.dataset.node : undefined);
      }
      return;
    }
    if (event.pointerId !== currentDrag.pointer) return;
    const { key, origin, start, scale } = currentDrag;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    cancelAnimationFrame(dragFrame.current);
    dragFrame.current = requestAnimationFrame(() => {
    if (key) setDragging(Math.hypot(dx, dy) > 3 ? { key, offset: { x: origin.x + dx / scale, y: origin.y + dy / scale } } : undefined);
    else setPan(Math.hypot(dx, dy) > 3 ? { x: origin.x + dx, y: origin.y + dy } : origin);
    });
  }

  function onPointerEnd(event: PointerEvent<HTMLDivElement>): void {
    const data = drag.current;
    if (!data || event.pointerId !== data.pointer) return;
    const { key, origin, start, scale, inspect } = data;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const moved = Math.hypot(dx, dy) > 3;
    cancelAnimationFrame(dragFrame.current);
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
    cancelAnimationFrame(dragFrame.current);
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

  const [sketchOpen, setSketchOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 660);
  const sketch = useMemo(() => {
    if (!displayModel.chains.length) return;
    const svg = renderAbmlSvg(displayModel, {
      transparent: true, labels: false, chainLabels: false, comments: false, glycans: true,
      layout: committedLayout, automaticLayout: automatic, specificityDisplay,
      ...(annotations ? { annotations } : {}), ...(bindings ? { bindings } : {}),
    });
    return { svg, src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) };
  }, [displayModel, committedLayout, automatic, specificityDisplay, annotations, bindings]);

  function renderStaticDiagramSvg() {
    return renderAbmlSvg(displayModel, { chainLabels: true, layout: committedLayout, automaticLayout: automatic,
      comments: false, specificityDisplay,
      ...(annotations ? { annotations } : {}), ...(bindings ? { bindings } : {}), ...(moleculeName ? { moleculeName } : {}) });
  }

  function sequenceFormatSvg(): string {
    return sequenceReportDiagram(displayModel, committedLayout, automatic, annotations, bindings, specificityDisplay);
  }

  const priorEpoch=useRef(resetEpoch);
  const priorImport = useRef(initial);
  useLayoutEffect(()=>{
    if(!initial||initial===priorImport.current)return;
    priorImport.current=initial;
    cancelNumberingRefresh();
    lastTyping.current=undefined;
    setNameDraft(undefined);
    setMini(false);
    setDiagnosticsOpen(false);
    const reset=priorEpoch.current!==resetEpoch;
    priorEpoch.current=resetEpoch;
    setHistory(prior=>reset?{past:[],present:initial,future:[]}:record(prior,initial,false,'historyLoad'));
    select(undefined);
    openTab('source');
    pendingFit.current=true;
  },[initial]);

  async function copyImage(formatOnly = false) {
    if (hasErrors || !sketch) return;
    try {
      const png = diagramPng(formatOnly ? sketch.svg : renderStaticDiagramSvg());
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      notify(t(formatOnly ? 'formatSketchCopied' : 'diagramCopied'), 'success');
    } catch { notify(t('diagramCopyFailed'), 'error'); }
  }

  async function copyAbml(): Promise<void> {
    const copiedProject = history.present;
    try {
      await navigator.clipboard.writeText(miniSource ?? portableSource(text));
      const containsProjectData = Boolean(sequences?.length || annotations || domainMetadata || domainAnnotations?.length || moleculeName || specificityDisplay === 'antigen' || hasPins);
      const detail = miniSource !== undefined && (containsProjectData || displayModel.chains.some(chain =>
        chain.domains.some(domain => domain.commentGroups.length))) ? t('miniCopyDetail')
        : containsProjectData ? t('roundTripAdvice') : '';
      const message = [t(miniSource !== undefined ? 'miniCopied' : 'abmlCopied'), detail].filter(Boolean).join(' ');
      if (miniSource !== undefined && detail && latestSnapshot.current === copiedProject) {
        publishToast({ message, tone: 'warning', actionLabel: 'exportSession', action: () => {
          if (latestSnapshot.current === copiedProject && !rootRef.current?.closest('[inert]')) onExport();
          else publishToast();
        } });
      } else notify(message, detail ? 'warning' : 'success');
    } catch { notify(t('clipboardUnavailable'), 'error'); }
  }

  async function importFile(file: File): Promise<void> {
    const attempt = ++importGeneration.current;
    const before = latestSnapshot.current;
    const isJson = /\.json$/i.test(file.name) || file.type === 'application/json';
    if(isJson)return onImport(file);
    if (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml') { notify(t('dropAbmlJson'), 'error'); return; }
    if (file.size > MAX_ABML_BYTES) {
      notify(t('abmlLimit'), 'error');
      return;
    }
    const stillCurrent = () => attempt === importGeneration.current && before === latestSnapshot.current
      && rootRef.current && !rootRef.current.closest('[inert]');
    let content: string;
    try { content = await file.text(); }
    catch { if (stillCurrent()) notify(t('readFileFailed', { name: file.name }), 'error'); return; }
    if (!stillCurrent()) return;
    if (content.trimStart().startsWith('<')) { notify(t('dropAbmlJson'), 'error'); return; }
    loadText(content.trim(), file.name, { provenance: { source: 'abml-file' } });
  }

  function onDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDropping(false);
    const entry = [...event.dataTransfer.items].find(({ kind }) => kind === 'file')?.webkitGetAsEntry?.();
    if (entry?.isDirectory) { notify(t('dropAbmlJson'), 'error'); return; }
    const file = event.dataTransfer.files[0];
    if (file) void importFile(file);
  }

  const previewStyle = { width: `${bounds.width * zoom}px`, transform: `translate(${pan.x + (bounds.x - center.x) * zoom}px, ${pan.y + (bounds.y - center.y) * zoom}px)` };
  // Automatic layout already includes 24 diagram units of padding on each side.
  const chosen = active && displayModel.chains[active.chain]?.domains[active.index];
  const fabTopology = fabCrossoverTopology(displayModel);
  const associatedArm = active && fabTopology.find(({ ch1, cl }) => [ch1, cl].some(site => {
    if (site.chain !== active.chain) return false;
    const offset = active.index - site.index;
    if (offset === 0 || (offset === 1 && chosen?.type === 'H')) return true;
    const linker = displayModel.chains[site.chain]?.domains[site.index - 1]?.type === 'L';
    return (chosen?.type === 'VH' || chosen?.type === 'VL') && offset === (linker ? -2 : -1);
  }));
  const selectedArm = associatedArm?.ch1.domain.id ?? (chosen?.type === 'H'
    ? arms.find(({ arm }) => arm.hinge === chosen.id)?.arm.ch1 : activeArm?.arm.ch1);
  const selectedFab = chosen?.id === undefined ? undefined : fabTopology.find(({ ch1, cl }) => chosen.id === ch1.domain.id || chosen.id === cl.domain.id);
  const antigens = collectSpecificityAntigens(displayModel);
  const selectedAntigen = antigens.find(item => item.specificity === chosen?.specificity);
  const numberingTarget = active && domainAnnotationRequest(displayModel, active.chain, active.index);
  const numberingBinding = numberingTarget && bindings?.get(numberingTarget.domain_id);
  const hasSelection = Boolean(active);
  const assembled = useMemo(() => hasSelection ? assembleChains(displayModel, bindings) : [], [hasSelection, displayModel, bindings]);
  const selectedChain = active && assembled[active.chain];
  const junctionChain = inspectorTab === 'modification' ? selectedChain : undefined;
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

  const status = hasErrors
    ? [notice, t('lastValidStructure')].filter(Boolean).join(' ')
    : notice || t('diagramCounts', { chains: summary.chainCount, domains: summary.domainCount });
  const insertHint = !canEdit ? t('fixAbmlDiagram')
    : effectiveInsert === 'chain' ? t('startChainHint')
      : t(effectiveInsert === 'before' ? 'insertBeforeHint' : 'insertAfterHint');

  function resizeHandle(key: LayoutSize, label: string, orientation: 'horizontal' | 'vertical', direction: 1 | -1 = 1): ReactElement {
    return <ResizeHandle label={label} orientation={orientation} direction={direction} value={layout[key]} {...LAYOUT_SIZES[key]}
      onChange={(value) => setLayout(prefs => ({ ...prefs, [key]: value }))}
      onResizing={(dragging) => setResizing(dragging ? key : undefined)}/>;
  }

  const workspaceStyle: CSSProperties & Record<`--${string}`, string> = {
    '--preferred-source-width': `${layout.sourceWidth}px`,
    '--preferred-inspector-width': `${layout.inspectorWidth}px`,
    '--source-editor-height': `${layout.sourceEditorHeight}px`,
    '--sequence-drawer-height': `${layout.sequenceDrawerHeight}px`,
  };
  const subclasses = [...new Set(displayModel.chains.flatMap(chain => chain.domains.flatMap(domain =>
    ['CH1', 'H', 'CH2', 'CH3'].includes(domain.type) ? [inferredDomainSubclass(domain, euByDomain) ?? t('notSpecified')] : [])))];
  const armNote = chosen?.id === undefined ? undefined : arms.find(({ arm }) => [arm.ch1, arm.cl, arm.hinge].includes(chosen.id!));
  const declaredNotes = chosen?.id === undefined ? [] : [...declaredDisulfidesForDomain(displayModel, chosen.id)];
  const segment = active && selectedChain?.segments[active.index];
  const junctionNotes = active && selectedChain?.segments.slice(active.index, active.index + 3).flatMap((item, offset, nearby) => {
    if (offset && segment?.domain.type !== 'VH' && segment?.domain.type !== 'VL' && segment?.domain.type !== 'L') return [];
    if (offset === 2 && nearby[1]?.domain.type !== 'L') return [];
    return item.changes.filter(change => change.junction && change.origin === 'engineered');
  });
  const changes: { id: string; name: string; sites?: string | undefined }[] = [
    ...(chosen?.metadata?.subclass && (chosen.split !== undefined || !getDomainSubclass(chosen) || !['CH1', 'H', 'CH2', 'CH3'].includes(chosen.type)) ? [{ id: 'subclass', name: t('referenceSubclass'), sites: chosen.metadata.subclass }] : []),
    ...(selectedFab && selectedFab.kind !== 'Conventional Fab' ? [{ id: 'crossover', name: evidenceText(t, selectedFab.kind) }] : []),
    ...(armNote?.arm.upper ? [{ id: 'hinge-transfer', name: t('fabHingeTransfer'),
      sites: upperHingeRange(armNote) }] : []),
    ...(junctionNotes?.length || chosen && getJunctionEdit(chosen) ? [{
      id: 'junction', name: t('junctionEdit'), sites: junctionNotes?.map(({ from, to }) => `${from || '∅'} → ${to || '∅'}`).join(' · '),
    }] : []),
  ];
  const bondNotes = [
    ...(armNote ? [{ id: 'fab', sites: describeCrossMabBond(armNote, engineeringReviewText(t)) }] : []),
    ...declaredNotes.map(([id, count]) => ({ id: `declared-${id}`, name: t('declaredAbml'), sites: t('noteDeclaredBond', { id, count }) })),
    ...selectedResidueBonds.map(({ bond, leftChain, rightChain, leftPosition, rightPosition }) => ({
      id: `bond-${bond.left.domainId}-${bond.left.position}-${bond.right.domainId}-${bond.right.position}`,
      name: { annotated: t('referenceAnnotation'), canonical: t('canonicalConfirmed'), predicted: t('predicted') }[bond.evidence],
      sites: t('residueBondDescription', { leftChain: leftChain + 1, rightChain: rightChain + 1, leftPosition, rightPosition }),
    })),
  ];
  const groups = chosen ? groupNotes(visibleAbmlComments(chosen).filter(comment => !comment.managed)) : [];


  return <div className="app editor-app" ref={rootRef}
    data-source={panels.source ? 'open' : 'closed'} data-inspector={panels.inspector ? 'open' : 'closed'} data-resizing={resizing}>
    <ButtonHints root={rootRef}/>
    {confirmDialog}
    {sequenceOpen && <SequenceImport language={language} initialEndpoint={annotationEndpoint} onClose={() => setSequenceOpen(false)}
      onEndpointConfirmed={changeAnnotationEndpoint}
      onLoad={({ abml, id, sequences: loadedSequences, annotations, domainAnnotations, domainMetadata }, exampleName) => {
        void loadText(abml, id, { ...(exampleName && !(batch && moleculeName) ? { moleculeName: exampleName } : {}), sequences: loadedSequences, annotations, domainAnnotations, domainMetadata,
          provenance: sequenceProvenance('sequences', abml, { sequences: loadedSequences, annotations, domainAnnotations, domainMetadata }) });
      }}/>}
    {workspaceActive && toolbar && createPortal(<>
      {batch && <p className="row-context" title={batch.id}>{batch.id} · {moleculeName}</p>}
      <div className="row" role="group" aria-label={t('history')}>
        <IconButton icon="undo" label={t('undo')} data-hint={history.past.length ? `${historyHint('undo')} (${MOD} Z)` : undefined} disabled={!history.past.length} onClick={() => undo('undo')}/>
        <IconButton icon="redo" label={t('redo')} data-hint={history.future.length ? `${historyHint('redo')} (${MAC ? '⌘ ⇧ Z' : 'Ctrl Y'})` : undefined} disabled={!history.future.length} onClick={() => undo('redo')}/>
      </div>
      {onCollect&&<button type="button" disabled={hasErrors||!summary.domainCount} onClick={()=>onCollect(history.present)}>{t('iaSave')}</button>}
      {onAdd && <HintButton type="button" hint={addReason || undefined} disabled={!!addReason} onClick={()=>onAdd(history.present)}>{t('bdAdd')}</HintButton>}
      {batch && <button type="button" className="primary" onClick={() => batch.onBack()}>{t('batchBack')}</button>}
    </>, toolbar)}
    <main className="workspace" style={workspaceStyle}>
      <section className="side source-panel" aria-label={t('sourceRegion')}>
        <header className="side-heading">
          {panels.source && <EditorTabs id={panelId} label={t('sourcePanel')} tabs={SOURCE_TABS} names={sourceLabels} active={tab} onSelect={openTab}/>}
          <IconButton icon="panelLeft" label={panels.source ? t('hideSource') : t('showSource')} aria-expanded={panels.source}
            aria-controls={`${panelId}-source-content`} onClick={() => setPanels((value) => ({ ...value, source: !value.source }))}/>
        </header>
        <div className="side-content" id={`${panelId}-source-content`} hidden={!panels.source}>
          <div className="source-workspace" role="tabpanel" id={`${panelId}-source-panel`} aria-labelledby={`${panelId}-source-tab`} hidden={tab !== 'source'}>
          {tab === 'source' && <div className="chain-outline">
            {displayModel.chains.length ? <ol className="chain-list" data-highlighting={Boolean(hoveredChains?.length) || undefined}>{displayModel.chains.map((_, chain) => <li key={chain} data-highlighted={hoveredChains?.includes(chain) || undefined}>
              <div className="chain-heading"><span className="chain-name">{t('chainNumber', { number: chain + 1 })}</span>
              </div>
              <div className="row wrap">{frame.nodes.filter((node) => node.chain === chain).map((node) => {
                const { domain, index } = node;
                const mutations = describeDomainMutations(displayModel, chain, index, euByDomain);
                const hint = [addressLabel(t, node), domainDisplayName(t, domain.type), domain.specificity && t('specificityValue', { code: domain.specificity }),
                  ...mutations.map(({ name, sites, summary: detail }) => [[evidenceText(t, name), evidenceText(t, sites)].filter(Boolean).join(' — '), evidenceText(t, detail)].filter(Boolean).join('\n'))].filter(Boolean).join('\n');
                return <DomainChip key={node.key} domain={domain.type} domainId={domain.id} split={domain.split}
                  data-hint={hint} data-hint-multiline="" data-mutated={mutations.length ? 'true' : undefined}
                  data-domain-highlight={highlightedDomains.has(node.key) || undefined}
                  onPointerEnter={event => { if (canEdit && event.pointerType !== 'touch') setHoveredDomain(node.key); }}
                  onPointerLeave={() => setHoveredDomain(undefined)}
                  aria-pressed={selected === node.key} onClick={() => select(node.key)}/>;
              })}</div>
            </li>)}</ol> : <p className="hint">{t('noChains')}</p>}
          </div>}
          {tab === 'source' && resizeHandle('sourceEditorHeight', t('resizeAbml'), 'horizontal', -1)}
          <div className="side-body source-body">
            <div className="source-head" onKeyDown={event => {
              if (event.key === 'Escape' && diagnosticsOpen) {
                event.preventDefault();
                setDiagnosticsOpen(false);
                event.currentTarget.querySelector<HTMLButtonElement>('.source-state')?.focus();
              }
            }} onBlur={event => {
              if (!event.currentTarget.contains(event.relatedTarget)) setDiagnosticsOpen(false);
            }}>
              <SegmentedControl compact label={t('abmlFormat')} value={miniSource === undefined ? 'standard' : 'mini'}
                options={[{ value: 'standard', label: t('standardAbml'), hint: t('standardSourceHint') },
                  { value: 'mini', label: t('miniAbml'), hint: t('miniSourceHint') }]}
                disabled={!canEdit || !summary.domainCount} onChange={value => {
                  setSourceSelectedDomains(undefined);
                  setHoveredDomain(undefined);
                  setMini(value === 'mini');
                }}/>
              {current.diagnostics.length ? <button type="button" className={`source-state ${hasErrors ? 'is-error' : 'is-warning'}`}
                aria-expanded={diagnosticsOpen} aria-controls={`${panelId}-diagnostics`} data-hint={t('abmlDiagnostics')}
                onClick={() => setDiagnosticsOpen(!diagnosticsOpen)}>
                <Icon name={hasErrors ? 'error' : 'warning'}/>AbML 1.3 · {t(hasErrors ? 'errorAbml' : 'warningAbml')} ({current.diagnostics.length})<Icon name="expand"/>
              </button> : <span className="source-state is-ok"><Icon name="check"/>AbML 1.3 · {t('validAbml')}</span>}
              {current.diagnostics.length > 0 && <ul className="diagnostics" id={`${panelId}-diagnostics`}
                aria-label={t('abmlDiagnostics')} hidden={!diagnosticsOpen}>{current.diagnostics.map(({ severity, message, span, code }, index) =>
                  <li key={`${code}-${index}`}>
                    <button type="button" data-severity={severity} aria-label={`${t(severity === 'error' ? 'errorAbml' : severity === 'warning' ? 'warningAbml' : 'info')} · ${evidenceText(t, message)}`}
                      onClick={() => {
                        setMini(false);
                        setDiagnosticsOpen(false);
                        requestAnimationFrame(() => {
                          sourceRef.current?.focus();
                          sourceRef.current?.setSelectionRange(span.start, span.end);
                        });
                      }}>
                      <Icon name={severity === 'error' ? 'error' : 'warning'}/><span>{evidenceText(t, message)}</span><small>{t('characterNumber', { position: span.start + 1 })}</small>
                    </button>
                  </li>)}</ul>}
            </div>
            <div className="source-editor">
              <div aria-hidden="true" className="source-backdrop" ref={backdropRef}>
                {sourceParts.map(({ key, text: part }) => key === undefined ? part : <span key={key} className="source-token" data-source-domain={key}
                  data-selected={selected === key || undefined} data-highlighted={highlightedDomains.has(key) || undefined}>{part}</span>)}
                {displayedSource.endsWith('\n') && '\u200b'}
              </div>
              <textarea aria-label={t(miniSource !== undefined ? 'miniAbmlSource' : 'abmlSource')} className="source" ref={sourceRef} spellCheck={false}
              value={displayedSource} readOnly={miniSource !== undefined} aria-invalid={hasErrors} placeholder="VH.a(1:2)-CH1|VL.a(2:1)-CL"
              onScroll={syncSourceScroll} onPointerMove={hoverSource} onPointerLeave={() => setHoveredDomain(undefined)}
              onPointerDown={() => { lastExternalSelection.current = undefined; }}
              onFocus={() => { lastExternalSelection.current = undefined; }}
              onSelect={event => selectSource(event.currentTarget, false)} onClick={event => selectSource(event.currentTarget, true)}
              onKeyUp={event => {
                if (/^(Arrow(?:Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(event.key)) selectSource(event.currentTarget, true);
              }}
              onKeyDown={event => {
                if (event.key === 'Escape' && diagnosticsOpen) { event.preventDefault(); setDiagnosticsOpen(false); }
              }}
              onPaste={pasteAbml}
              onBlur={() => { lastTyping.current = undefined; }} onChange={(event) => {
                const inputType = (event.nativeEvent as InputEvent).inputType;
                setNotice('');
                setMini(false);
                setDiagnosticsOpen(false);
                setHoveredDomain(undefined);
                commitText(event.target.value, true, inputType === 'insertText' || inputType === 'deleteContentBackward' || inputType === 'deleteContentForward');
              }}/>
              <IconButton className="icon-button source-copy" icon="copy" label={t(miniSource !== undefined ? 'copyMiniAbml' : 'copyAbml')}
                disabled={!displayedSource.trim()||hasErrors} onClick={() => void copyAbml()}/>
            </div>
          </div>
          </div>
          <div className="side-body library-body" role="tabpanel" id={`${panelId}-library-panel`} aria-labelledby={`${panelId}-library-tab`} hidden={tab !== 'library'}>
            {libraryOpened && <LibraryPanel language={language} active={tab === 'library'}
              onPick={pickLibrary}/>}
          </div>
          <div className="side-body" role="tabpanel" id={`${panelId}-gallery-panel`} aria-labelledby={`${panelId}-gallery-tab`} hidden={tab !== 'gallery'}>
            {tab === 'gallery' && panels.source && <GalleryPanel onPick={loadText}/>}
          </div>
        </div>
      </section>

      {panels.source && <div className="sidebar-resize source-resize">{resizeHandle('sourceWidth', t('resizeSource'), 'vertical')}</div>}
      <section className="canvas" aria-label={t('structureDiagram')} data-drawers-open={chainsOpen || paletteOpen || undefined}>
        <div className="canvas-toolbar">
          <div className="row">
            <div className="zoom" role="group" aria-label={t('zoom')}>
              <IconButton icon="minus" label={t('zoomOut')} onClick={() => zoomBy(1 / 1.25)}/>
              <output aria-label={t('zoomLevel')}>{Math.round(zoom * 100)}%</output>
              <IconButton icon="plus" label={t('zoomIn')} onClick={() => zoomBy(1.25)}/>
            </div>
            <IconButton icon="fit" label={t('fitDiagram')} data-hint={t('fitDiagramHint')} onClick={fit}/>
            <IconButton icon="reset" label={t('resetLayout')} data-hint={t('resetLayoutHint')} disabled={!displayModel.chains.length}
              onClick={() => {
                if (hasPins) {
                  pendingFit.current = true;
                  updatePins({}, 'historyResetLayout');
                } else fit();
              }}/>
            {!batch && <button type="button" className="sequence-trigger" aria-haspopup="dialog" data-hint={t('sequenceTriggerHint')} onClick={() => setSequenceOpen(true)}>{t('title')}</button>}
          </div>
          <div className="canvas-toolbar-right">
            <input type="text" className="toolbar-name-input" aria-label={t('moleculeName')} value={nameDraft ?? moleculeName ?? ''} placeholder={t('moleculeNamePlaceholder')}
              maxLength={MAX_MOLECULE_NAME_LENGTH} autoComplete="off" spellCheck={false}
              onChange={event => setNameDraft(event.currentTarget.value)}
              onBlur={event => { if (nameDraft !== undefined) saveName(event.currentTarget.value); }}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
                event.preventDefault();
                if (event.key === 'Escape') event.currentTarget.value = moleculeName ?? '';
                event.currentTarget.blur();
              }}/>
            <SegmentedControl compact label={t('toggleSpecificity')} value={specificityDisplay}
              options={[{ value: 'code', label: '.a / .b' }, { value: 'antigen', label: t('antigenDisplay') }]}
              onChange={mode => {
                if (mode === specificityDisplay) return;
                lastTyping.current = undefined;
                setHistory(prior => record(prior, { ...prior.present, specificityDisplay: mode }, false, 'historySpecificityDisplay'));
              }}/>
            <span className="toolbar-divider" aria-hidden="true"/>
            <IconButton icon="image" label={t('copyDiagram')} disabled={hasErrors || !displayModel.chains.length} onClick={() => void copyImage()}/>
            <IconButton icon="copy" label={t('copyFormatSketch')} data-hint={t('copyFormatSketchHint')}
              disabled={hasErrors || !sketch} onClick={() => void copyImage(true)}/>
            <IconButton className="icon-button clear-canvas" icon="trash" label={t('historyClear')} disabled={!hasProjectContent}
              data-hint={t(hasProjectContent ? 'clearCanvasHint' : 'canvasEmpty')} onClick={clearCanvas}/>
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
        <div className="viewport" ref={viewportRef} tabIndex={0} aria-label={t('diagramCanvas')} data-dropping={dropping || undefined}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd}
          onPointerLeave={() => { setHoveredDomain(undefined); setBondEnds(undefined); }}
          onFocus={event => setBondEnds(event.target.closest<SVGGElement>("[data-bond-ends]")?.dataset.bondEnds)}
          onBlur={() => setBondEnds(undefined)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && bondEnds) { event.preventDefault(); setBondEnds(undefined); }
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
          {frame.nodes.length ? <div className="diagram" style={previewStyle} dangerouslySetInnerHTML={diagramMarkup}/>
            : <div className="empty"><h2>{t('startStructure')}</h2><p>{t('emptyStructureHint')}</p>
              <div className="row wrap" onPointerDown={event => event.stopPropagation()}>
                <button type="button" className="primary" onClick={() => { setDrawer('palette'); document.getElementById(`${panelId}-palette-toggle`)?.focus(); }}>{t('historyInsert')}</button>
                <button type="button" onClick={() => { setPanels(value => ({ ...value, source: true })); openTab('library'); }}>{t('openLibrary')}</button>
              </div></div>}
          {sketch && frame.nodes.length > 0 && <div className="format-sketch" data-open={sketchOpen}
            onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
            {sketchOpen && <button type="button" className="sketch-image" aria-label={t('copyFormatSketch')}
              disabled={hasErrors} onClick={() => void copyImage(true)}>
              <img src={sketch.src} alt={t('formatSketch')} draggable={false}/>
              <Icon name="copy"/>
            </button>}
            <button type="button" className="sketch-toggle" aria-expanded={sketchOpen}
              aria-label={t(sketchOpen ? 'collapseSketch' : 'expandSketch')} onClick={() => setSketchOpen(open => !open)}>
              <Icon name={sketchOpen ? 'expand' : 'collapse'}/>
            </button>
          </div>}
          {dropping && <div className="drop-hint">{t('dropAbml')}</div>}
        </div>
        <div className="bottom-panels">
          {saveFailed && <strong role="alert">{t('projectSaveFailed')}</strong>}
          <section className="chain-sequence-drawer" id={`${panelId}-chains`} aria-label={t('sequenceWorkspace')} hidden={!chainsOpen}>
            {chainsOpen && <>
              {resizeHandle('sequenceDrawerHeight', t('resizeSequenceDrawer'), 'horizontal', -1)}
              <div className="sequence-drawer-scroll"><ChainSequencePanel dirty={dirtySequence} baselineSequences={history.present.baselineSequences} view={chainView} onViewChange={setChainView} molecule={displayModel} annotations={annotations} bindings={bindings} selected={active} disabled={!canEdit}
                getFormatSvg={sequenceFormatSvg} moleculeName={moleculeName} onHoverChains={setHoveredChains} onEditSequence={editDomainSequence} onConfirm={confirmCurrent}
                onSelect={(chain, index) => select(`c${chain}d${index}`)}/></div>
            </>}
          </section>
          <section className="dock" id={`${panelId}-palette`} aria-label={t('domainPalette')} hidden={!paletteOpen}>
            <div className="dock-head">
              <div className="segmented small" role="group" aria-label={t('insertPosition')}>
                {(['after', 'before', 'chain'] as const).map((mode) => <HintButton type="button" key={mode} aria-pressed={effectiveInsert === mode} disabled={mode !== 'chain' && !active}
                  data-hint={mode === 'chain' ? t('startSeparateChain') : !active ? t('selectDomainFirst') : t(mode === 'before' ? 'insertBeforeHint' : 'insertAfterHint')}
                  onClick={() => setInsertMode(mode)}>{mode === 'chain' ? t('newChain') : t(mode === 'before' ? 'insertBefore' : 'insertAfter')}</HintButton>)}
              </div>
              <p className="hint">{insertHint}</p>
            </div>
            <div className="palette">{PALETTE.map(({ name, types }) => <div key={name} className="palette-group" role="group" aria-label={t('paletteGroup', { name: t(name) })}>
              <span>{t(name)}</span>
              <div className="row">{types.map((type) => <DomainChip key={type} domain={type} disabled={!canEdit}
                glyph={<span className="palette-glyph" dangerouslySetInnerHTML={{ __html: paletteGlyphs.get(type) ?? '' }}/>}
                data-hint={canEdit ? t('addType', { name: domainDisplayName(t, type) }) : t('fixBeforeAdd')}
                onClick={(event) => insertType(type, event.shiftKey && active ? 'before' : effectiveInsert)}/>)}</div>
            </div>)}</div>
          </section>
          <div className="bottom-panel-tools" role="group" aria-label={t('canvasPanels')}>
            <button type="button" aria-label={t('sequencesDrawer')} aria-expanded={chainsOpen} aria-controls={`${panelId}-chains`}
              onClick={() => void toggleDrawer('sequences')}><Icon name="sequences"/>{t('sequencesDrawer')}</button>
            <button type="button" id={`${panelId}-palette-toggle`} aria-label={t('historyInsert')} aria-expanded={paletteOpen} aria-controls={`${panelId}-palette`}
              onClick={() => void toggleDrawer('palette')}><Icon name="addDomain"/>{t('historyInsert')}</button>
            <p role="status" aria-live={notice && notice === announcedNotice.current ? 'off' : undefined} title={status} data-tone={hasErrors ? 'error' : undefined}>{status}</p>
            <IconButton icon="help" label={t('editorHelp')} aria-haspopup="dialog"
              aria-controls={helpOpen ? `${panelId}-help` : undefined} onClick={() => setHelpOpen(true)}/>
          </div>
        </div>
      </section>

      {panels.inspector && <div className="sidebar-resize inspector-resize">{resizeHandle('inspectorWidth', t('resizeInspector'), 'vertical', -1)}</div>}
      <aside className="side inspector" aria-label={t('inspectorRegion')}>
        <header className="side-heading">
          {panels.inspector && <EditorTabs id={panelId} label={t('inspector')} tabs={INSPECTOR_TABS} names={inspectorLabels} active={inspectorTab} onSelect={setInspectorTab}/>}
          <IconButton icon="panelRight" label={panels.inspector ? t('hideInspector') : t('showInspector')} aria-expanded={panels.inspector}
            aria-controls={`${panelId}-inspector-content`} onClick={() => setPanels((value) => ({ ...value, inspector: !value.inspector }))}/>
        </header>
        <div className="side-content" id={`${panelId}-inspector-content`} hidden={!panels.inspector}>
            {active && chosen && <div className="selection">
              <header className="selection-head">
                <span className="domain-chip static" data-family={domainFamily(chosen.type)} aria-hidden="true">{chosen.type}</span>
                <div><h2>{domainDisplayName(t, chosen.type)}</h2><p>{t('chainNumber', { number: active.chain + 1 })}{t('chainPositionSuffix', { position: active.index + 1 })}{chosen.id === undefined ? '' : t('domainIdSuffix', { id: chosen.id })}{chosen.split === undefined ? '' : t('domainPartSuffix', { part: chosen.split })}</p></div>
              </header>
            </div>}
          <div className="inspector-body">
            <div role="tabpanel" id={`${panelId}-info-panel`} aria-labelledby={`${panelId}-info-tab`} hidden={inspectorTab !== 'info'}>
              {active && chosen ? <fieldset disabled={!canEdit}>
                <section className="panel-section">
                  <InspectorReference domain={chosen} binding={numberingBinding} euByDomain={euByDomain} t={t}/>
                  <div className="specificity-line">
                  {supportsDomainSpecificity(chosen.type) && <label className="field">{t('specificity')}<input aria-label={t('specificity')} placeholder="a, b…"
                    value={specificityDraft ?? chosen.specificity ?? ''} aria-invalid={invalidSpecificity}
                    aria-describedby={invalidSpecificity ? `${panelId}-specificity-error` : undefined} onChange={event => setSpecificityDraft(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Escape') { event.preventDefault(); setSpecificityDraft(undefined); }
                      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
                    }} onBlur={() => {
                      if (specificityDraft === undefined || invalidSpecificity) return;
                      const value = specificityDraft.trim().toLowerCase();
                      setSpecificityDraft(undefined);
                      if (value === (chosen.specificity ?? '')) return;
                      editSelected(({ specificity: _, ...domain }) => value ? { ...domain, specificity: value } : domain, true, 'historySpecificity');
                    }}/></label>}
                  {invalidSpecificity && <p className="field-error" id={`${panelId}-specificity-error`} role="alert">{t('specificityLetters')}</p>}
                  {selectedAntigen && supportsDomainSpecificity(chosen.type) &&
                    <AntigenField key={selectedAntigen.specificity} item={selectedAntigen} t={t} disabled={!canEdit}
                      onSave={value => edit(molecule => setSpecificityAntigen(molecule, selectedAntigen.specificity, value), true, false, 'historyAntigen')}/>}
                  </div>
                  {!batch && chosen.type === 'CL' && chosen.metadata?.libraryCL && chosen.split === undefined &&
                    chosen.metadata.lightType && current.molecule.sequences.some(r => r.kind === 'ASEQ' && r.id === chosen.id &&
                      r.value === LIGHT_REFERENCES[chosen.metadata!.lightType!].sequence) &&
                    <div className="stacked field"><SegmentedControl label={t('lightChainType')} value={chosen.metadata.lightType}
                      options={[{ value: 'kappa', label: 'κ · IGKC' }, { value: 'lambda', label: 'λ · IGLC2' }]}
                      disabled={refreshingDomain !== undefined} onChange={value => void setLightType(active.chain, active.index, value)}/>
                      <small>{t('chainNumber', { number: active.chain + 1 })} · {t('onlyCL')}</small>
                      {pairedVl && <button type="button" onClick={() => select(`c${pairedVl.chain}d${pairedVl.index}`)}>{t('goToPairedVl')}</button>}</div>}

                  {numberingTarget && (!numberingBinding || numberingBinding.stale.length > 0 || numberingBinding.status === 'unavailable') && <button type="button" disabled={refreshingDomain === numberingTarget.domain_id}
                    onClick={() => void refreshNumbering(active.chain, active.index)}>
                    {refreshingDomain === numberingTarget.domain_id ? t('annotating') : t('retryNumbering')}
                  </button>}
                </section>
                <Panel key={active.chain + '-' + active.index} title={t('notes')} help={panels.inspector && inspectorTab === 'info' && <dl className="notes-help">{NOTE_HELP.map(([key, label]) =>
                  <div key={key}><dt>{key}</dt><dd>{t(label)}</dd></div>)}</dl>}>
                  {(groups.length > 0) && <ul className="annotations">
                    {groups.map(group => {
                      const [first, ...paired] = group;
                      const { key, groupIndex, commentIndex } = first;

                      const indices = new Set(group.map(comment => comment.commentIndex));
                      return <li className="annotation" key={`${groupIndex}.${commentIndex}`}>
                        <div>{group.map(comment => <span key={comment.commentIndex}><b>{comment.key}</b>{comment.value} </span>)}</div>
                        <HintButton className="icon-button" aria-label={t('removeComment', { key })}
                          onClick={() => editSelected(domain => ({
                            ...domain, commentGroups: domain.commentGroups.map((entry, index) =>
                              index === groupIndex ? entry.filter((_, i) => !indices.has(i)) : entry).filter(entry => entry.length),
                          }), false, 'historyComment')}><Icon name="close"/></HintButton>
                      </li>;
                    })}
                  </ul>}
                  <form className="annotation-form" onSubmit={(event) => {
                    event.preventDefault();
                    if (!commentValue.trim()) return;
                    if (/@MultiAb:/i.test(commentValue)) { setCommentError(t('managedMetadata')); return; }
                    if (commentValue.includes(']')) { setCommentError(t('commentSeparator')); return; }
                    if (editSelected(domain => ({ ...domain, commentGroups: [...domain.commentGroups, [newAbmlComment('NOTE', commentValue)]] }), false, 'historyComment')) setCommentValue('');
                  }}>
                    <input aria-label={t('noteValue')} placeholder={t('noteValue')} value={commentValue} aria-invalid={Boolean(commentError)}
                      aria-describedby={commentError ? `${panelId}-comment-error` : undefined} onChange={event => {
                        setCommentValue(event.target.value);
                        setCommentError(undefined);
                      }}/>
                    <HintButton type="submit" disabled={!commentValue.trim()} data-hint={commentValue.trim() ? t('addCommentHint') : t('enterCommentHint')}>{t('add')}</HintButton>
                  </form>
                  {commentError && <p className="field-error" id={`${panelId}-comment-error`} role="alert">{commentError}</p>}
                </Panel>
              </fieldset> : <><Panel title={t('summary')}>
                <dl className="summary">
                  {subclasses.length > 0 && <div className="summary-reference"><dt>{t('referenceSubclass')}</dt><dd>{subclasses.join(' / ')}</dd></div>}
                  <div><dt>{t('chains')}</dt><dd>{summary.chainCount}</dd></div>
                  <div><dt>{t('domains')}</dt><dd>{summary.domainCount}</dd></div>
                  <div><dt>{summary.inferredBindingSiteCount ? t('inferredValency') : t('valency')}</dt><dd>{formatValency(summary) ?? t('unresolved')}</dd></div>
                  <div><dt>{t('disulfides')}</dt><dd>{summary.disulfideCount}</dd></div>
                </dl>
                {summary.inferredBindingSiteCount > 0 && <p className="hint">{t('sharedInferredSites', { count: summary.inferredBindingSiteCount })}</p>}
                {topologyOnly && <div className="bond-precision">
                  <strong>{t(summary.disulfideCount > 0 ? 'declaredTopologyBonds' : 'noTopologyBonds')}</strong>
                  <p className="hint">{t(summary.disulfideCount > 0 ? 'unverifiedCys' : 'topologyEvidenceHint')}</p>
                  <div className="row wrap">
                    <button type="button" onClick={() => setSequenceOpen(true)}>{t('importSequences')}</button>

                  </div>
                </div>}
                <p className="hint">{t('editDomainHint')}</p>
              </Panel>{antigens.length > 0 && <Panel title={t('specificityAntigens')}>
                <div className="antigen-list">{antigens.map(item => <AntigenField key={item.specificity} item={item} t={t} disabled={!canEdit}
                  onSave={value => edit(molecule => setSpecificityAntigen(molecule, item.specificity, value), true, false, 'historyAntigen')}/>)}</div>
                <p className="hint">{t('specificityAntigensHint')}</p>
              </Panel>}</>}
            </div>
            <div role="tabpanel" id={`${panelId}-modification-panel`} aria-labelledby={`${panelId}-modification-tab`} hidden={inspectorTab !== 'modification'}>
              {inspectorTab === 'modification' && <FcMutationPanel onLocate={({ chain, index }) => select(`c${chain}d${index}`)} molecule={displayModel} selection={active} euByDomain={euByDomain}
                annotations={annotations} bindings={bindings} onFrEdit={(next, structure) => {
                  commitText(serializeStructureAbml(next), true, false, structure ?? null, 'carry', { sequences: extractDomainSequences(next), domainMetadata: extractDomainMetadata(next) }, 'historyFr');
                  const previous = new Map(current.molecule.sequences.filter(record => record.kind === 'ASEQ').map(record => [record.id, record.value]));
                  const changed = new Set(next.sequences.filter(record => record.kind === 'ASEQ' && previous.get(record.id) !== record.value).map(record => record.id));
                  const targets = next.chains.flatMap(({ domains }, chain) => domains.flatMap(({ id }, index) =>
                    id !== undefined && changed.has(id) ? [{ chain, index }] : []));
                  if (targets.length) void autoNumberDomains(next, targets);
                }}
                canEdit={canEdit} onEdit={applyFcEdit}
                junctionAvailable={Boolean(junctionVisible)} disclosureOverrides={mutationDisclosure}
                onDisclosureChange={(section, open) => setMutationDisclosure(previous => ({ ...previous, [section]: open }))}
                junction={junctionVisible && junctionChain && junctionConstant && junctionNeighbor
                  ? <JunctionControls key={`${junctionChain.chainIndex}:${junctionConstant.domainIndex}:${JSON.stringify(getJunctionEdit(junctionConstant.domain))}`}
                    selectedIndex={active!.index} chain={junctionChain} constant={junctionConstant} neighbor={junctionNeighbor} linker={junctionLinker} molecule={displayModel} disabled={!canEdit}
                    save={value => void changeJunction(junctionChain.chainIndex, junctionConstant.domainIndex, value)}
                    selectNeighbor={() => select(`c${junctionChain.chainIndex}d${active?.index === junctionNeighbor.domainIndex ? junctionConstant.domainIndex : junctionNeighbor.domainIndex}`)}/>
                  : <p className="hint">{t('chooseJunction')}</p>}
                disulfide={(bondTargets.length > 0 || !active && frame.nodes.filter(node => node.domain.type !== 'L' && node.domain.split === undefined).length > 1) && <>
                  {(changes.length > 0 || bondNotes.length > 0) && <div className="domain-evidence">
                    {changes.length > 0 && <strong>{t('domainChanges')}</strong>}
                    {changes.map(change => <p key={change.id}>{[change.name, change.sites].filter(Boolean).join(' · ')}</p>)}
                    {bondNotes.length > 0 && <strong>{t('disulfides')}</strong>}
                    {bondNotes.map(note => <p key={note.id}>{'name' in note ? note.name + ' · ' : ''}{note.sites}</p>)}
                  </div>}
                  {bondTargets.length ? <fieldset disabled={!canEdit}>
                    <label className="field">{t('otherDomain')}<select value={bondTarget?.key ?? ''} onChange={(event) => { setPartner(event.target.value); setBondCount(undefined); }}>
                      <option value="">{t('differentDomain')}</option>
                      {bondTargets.map((node) => <option key={node.key} value={node.key}>{addressLabel(t, node)}</option>)}
                    </select></label>
                    {hingeBond && <label className="field">{t('hingeBondCount')}<input type="number" min={1} step={1}
                      value={countValue} aria-invalid={invalidCount} aria-describedby={invalidCount ? panelId + '-count' : undefined} onChange={event => setBondCount(event.target.value)}/></label>}
                    {hingeBond && invalidCount && <small role="alert" id={panelId + '-count'}>{t('hingePositiveBondCount')}</small>}
                    <div className="row end bond-action">
                      {bondStatus && <span className="hint" role="status">{bondStatus}</span>}
                      <HintButton type="button" className={bondStatus ? 'bond-toggle' : 'bond-toggle primary'} disabled={!bondTarget || (!bondStatus && hingeBond && invalidCount)}
                        data-hint={!bondTarget ? t('differentDomain') : bondStatus ? t('removeBondHint') : t('addBondHint')}
                        onClick={() => void changeDisulfide(!bondStatus)}>{bondStatus ? t('removeBond') : t('addBond')}</HintButton>
                      {hingeBond && declaredBond !== undefined && Number(countValue) !== declaredBond &&
                        <button type="button" disabled={invalidCount} onClick={() => void changeDisulfide(true)}>{t('updateCount')}</button>}
                    </div>
                  </fieldset> : <p className="hint">{!chosen ? t('selectBondDomain') : chosen.split !== undefined
                    ? t('selectUnsplitBondDomain') : t('addUnsplitBondDomain')}</p>}
                </>}
                crossMab={(!active || selectedArm !== undefined) && (fabTopology.length > 0 || arms.length > 0 || exchanges.length > 0) && <>
                  <CrossMabArmList molecule={displayModel} annotations={annotations} bindings={bindings} selectedArm={selectedArm}
                    arms={[...arms, ...exchanges.map(plan => plan.details)]} disabled={!canEdit} onExchange={details => void exchangeArm(details)}/>
                </>}/>}
            </div>
          </div>
        </div>
      </aside>
    </main>
    {helpOpen && <dialog className="help-dialog" onClose={() => setHelpOpen(false)} ref={helpDialog} id={`${panelId}-help`} aria-labelledby={`${panelId}-help-title`}
      onKeyDown={event => { if (event.key === '?') helpDialog.current?.close(); }}>
      <header className="help-dialog-head">
        <h2 id={`${panelId}-help-title`}>{t('editorHelp')}</h2>
        <IconButton icon="close" label={t('closeHelp')} onClick={() => helpDialog.current?.close()}/>
      </header>
      <div className="help-dialog-body">
        <section className="help-section">
          <h3>{t('keyboardShortcuts')}</h3>
          <dl className="shortcut-list">{SHORTCUTS.map(([keys, action]) => <div className="shortcut-row" key={action}>
            <dt><kbd>{keys === 'shortcutShiftClick' || keys === 'shortcutDoubleClick' ? t(keys) : keys}</kbd></dt>
            <dd>{t(action)}</dd>
          </div>)}</dl>
        </section>
        <section className="help-section">
          <h3>{t('helpLegendHeading')}</h3>
          <div className="legend-card">
            <div dangerouslySetInnerHTML={{ __html: legend }}/>
            <SequenceColorHelp/>
          </div>
        </section>
      </div>
    </dialog>}
  </div>;
}

type Note = ReturnType<typeof visibleAbmlComments>[number];

function groupNotes(comments: readonly Note[]): [Note, ...Note[]][] {
  const owners = new Map<Note, Note>();
  for (const note of comments.filter(({ key }) => key === 'NOTE')) {
    const mods = comments.filter(comment => comment.key === 'MOD'
      && comment.groupIndex === note.groupIndex && comment.managed === note.managed);
    if (mods.length === 1) owners.set(note, mods[0]!);
  }
  return comments.flatMap((comment): [Note, ...Note[]][] => owners.has(comment) ? []
    : [[comment, ...comments.filter(note => owners.get(note) === comment)]]);
}

function AntigenField({ item, t, disabled, onSave }: {
  item: SpecificityAntigen; t: ReturnType<typeof sequenceImportText>; disabled: boolean; onSave: (value: string) => boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string>();
  const invalid = draft !== undefined && /[\],]/.test(draft);
  function save(value: string) {
    if (value.includes(']') || value.includes(',')) return;
    if (onSave(value)) setDraft(undefined);
  }
  return <div>
    <label className="antigen-row">
      <span className="antigen-code" data-slot={item.slot}>.{item.specificity}</span>
      <input aria-label={t('antigenForSpecificity', { code: item.specificity })} disabled={disabled}
        value={draft ?? item.antigen ?? ''} placeholder={item.inferred ?? t('antigenPlaceholder')}
        aria-invalid={invalid || undefined} aria-describedby={invalid ? id : undefined}
        onChange={event => setDraft(event.currentTarget.value)}
        onBlur={event => { if (draft !== undefined || event.currentTarget.value !== (item.antigen ?? '')) save(event.currentTarget.value); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') {
            event.stopPropagation();
            setDraft(undefined);
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            if (draft !== undefined) save(event.currentTarget.value);
          }
        }}/>
    </label>
    {invalid && <p className="field-error" id={id} role="alert">{t('antigenSeparators')}</p>}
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
    {tabs.map((name) => <button type="button" key={name} role="tab" data-tab={name}
      id={`${id}-${name}-tab`} aria-controls={`${id}-${name}-panel`} aria-selected={active === name}
      tabIndex={active === name ? 0 : -1} onClick={() => onSelect(name)}>{names[name]}</button>)}
  </div>;
}

function addressLabel(t: ReturnType<typeof sequenceImportText>, node: DiagramNode): string {
  const { id, type } = node.domain;
  return t('chainAndDomain', { number: node.chain + 1, domain: id === undefined ? type : `${type} (${id})` })
    + t('chainPositionSuffix', { position: node.index + 1 });
}
