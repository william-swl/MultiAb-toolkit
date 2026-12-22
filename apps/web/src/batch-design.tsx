import { emptyLibraryFilter, libraryCards, LibraryFilterBar, LibraryGroupHead, LibraryVariantSwitch, shownVariant } from './library-panel';
import type { LibraryCard } from './library-panel';
import { DiagramImage } from './structure-preview';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ABML_LIBRARY,
  assembleChains,
  bindDomainAnnotationsSync,
  parseAbml,
  renderAbmlSvg,
  withDomainMetadata,
  withDomainSequences,
} from '@multiab/core';
import { HintButton, Icon, IconButton, SegmentedControl, useConfirmDialog } from './ui';
import type { ToastNotification } from './ui';
import { useWorkbenchText } from './sequence-import-language';
import { libraryProject } from './editor-state';
import { loadAnnotationEndpoint, MAX_RESIDUES } from './sequence-request';
import { scheduleAnnotations } from './batch-design-annotate';
import {
  editUnit,
  conflictingSlots,
  formatKey,
  formatName,
  generate,
  genes,
  info,
  newUnit,
  undoDesign,
  pairs,
  parseUnits,
  preview,
  swap,
  template,
  withFormats,
} from './batch-design-state';
import type { Design, Format, Unit } from './batch-design-state';
import type { BatchDisplayRow } from './batch-worker';
import { downloadBlob } from './export';
import { ResidueSpans } from './chain-sequence-panel';
import { projectResidues } from './chain-sequence-report';

const library = ABML_LIBRARY.map((e) => ({
  id: e.id,
  abml: e.abml,
  origin: 'library' as const,
  ...libraryProject(e),
})).filter((f) => info(f).valid);
const codes = (f: Format) => info(f).slots.map((s) => s.code);
const conflict = (u: Unit) => !!u.clOverride && !!u.lightType && (u.lightType === 'lambda') === (u.clOverride === 'IGKC');
function supported(u: Unit) {
  if (u.state !== 'ready' || !u.vl || conflict(u)) return false;
  try {
    preview(u, true);
    return true;
  } catch {
    return false;
  }
}
const Picture = memo(function Picture({ f }: { f: Format }) {
  const m = withDomainMetadata(withDomainSequences(parseAbml(f.abml).molecule, f.sequences), f.domainMetadata);
  const svg = renderAbmlSvg(m, {
    labels: true,
    comments: false,
    ...(f.annotations ? { annotations: f.annotations } : {}),
    ...(f.domainAnnotations ? { domainAnnotations: f.domainAnnotations } : {}),
  });
  return <DiagramImage alt="" svg={svg} />;
});
function Modal({
  dirty,
  title,
  close,
  children,
  actions,
}: {
  dirty?: boolean;
  actions?: ReactNode;
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useWorkbenchText();
  const { confirm, confirmDialog } = useConfirmDialog();
  const baseline = useRef('');
  function values() {
    const form = ref.current?.querySelector('form');
    return form ? JSON.stringify([...new FormData(form)]) : '';
  }
  const backdrop = useRef(false);
  async function dismiss() {
    if (
      (!dirty && values() === baseline.current) ||
      (await confirm({ title: t('bdDiscard'), body: <p>{t('bdDirty')}</p>, danger: true }))
    )
      close();
  }
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    baseline.current = values();
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <>
      {confirmDialog}
      <dialog
        className="bd-modal"
        ref={ref}
        onCancel={(e) => {
          e.preventDefault();
          void dismiss();
        }}
        aria-label={title}
        onPointerDown={(e) => {
          backdrop.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          if (backdrop.current && e.target === e.currentTarget) void dismiss();
        }}
      >
        <div className="bd-inner">
          <div className="bd-bar">
            <h2>{title}</h2>
            <button aria-label={t('bdCancel')} onClick={dismiss}>
              ×
            </button>
          </div>
          <section className="bd-body">{children}</section>
          <footer className="row end">
            <button onClick={dismiss}>{t('bdCancel')}</button>
            {actions}
          </footer>
        </div>
      </dialog>
    </>
  );
}
const SCHEMES = ['IMGT', 'Kabat'] as const;
type NumberingScheme = (typeof SCHEMES)[number];
function Sequences({ u, scheme }: { u: Unit; scheme: NumberingScheme }) {
  const t = useWorkbenchText();
  const [hint, setHint] = useState('');
  let r;
  try {
    r = preview(u);
  } catch {
    return <p>{t(conflict(u) ? 'bdConflict' : 'bdNoFr')}</p>;
  }
  const m = withDomainMetadata(withDomainSequences(parseAbml(r.abml).molecule, r.sequences), r.domainMetadata);
  const chains = assembleChains(m, bindDomainAnnotationsSync(m, r.domainAnnotations));
  return (
    <div className="chain-sequence-panel">
      {chains.map((chain, i) => {
        const segment = chain.segments[0]!,
          projection = projectResidues(chain, scheme)[0]!;
        const wt = i ? u.vl : u.vh;
        const raw = i ? u.rawL : u.rawH;
        const trimmed = raw.length !== wt.length;
        const trimHint = `${raw.length} → ${wt.length} aa`;
        function describe(target: EventTarget) {
          const index = Number((target as HTMLElement).dataset.residue);
          if (!Number.isFinite(index)) return;
          const site = projection.maps.get(scheme)?.residues.find((x) => x.domainPosition === index + 1);
          setHint(
            (site ? scheme + ' ' + site.position + (site.insertion ?? '') + ' · ' : '') +
              (index + 1) +
              ' ' +
              segment.sequence?.[index]
          );
        }
        return (
          <div
            key={i}
            className="cs-sequence"
            onMouseLeave={() => setHint('')}
            onMouseOver={(e) => describe(e.target)}
            onClick={(e) => describe(e.target)}
            onFocus={(e) => describe(e.target)}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
              e.preventDefault();
              const el = e.target as HTMLElement;
              const next = e.key === 'ArrowLeft' ? el.previousElementSibling : el.nextElementSibling;
              if (next instanceof HTMLElement) next.focus();
            }}
          >
            <div className="bd-seq-head">
              <b>
                {segment.domain.type} · {wt.length} aa
              </b>
              {trimmed && (
                <span className="bd-pill bd-pill-trimmed" data-hint={trimHint} title={trimHint}>
                  {t('bdTrim')}
                </span>
              )}
            </div>
            <code>
              <ResidueSpans navigable chain={i} segment={segment} projection={projection} />
            </code>
            {u.fr &&
              [...wt].map((aa, j) =>
                aa !== segment.sequence?.[j] ? (
                  <strong key={j}>
                    {aa}
                    {j + 1} → {segment.sequence?.[j]}{' '}
                  </strong>
                ) : null
              )}
          </div>
        );
      })}
      <small>{hint || ' '}</small>
    </div>
  );
}
interface Props {
  restored?: boolean;
  value: Design;
  update: (fn: (d: Design) => Design) => void;
  add: (rows: BatchDisplayRow[]) => void;
  notify: (toast?: ToastNotification) => void;
}
function dragTarget(kind: 'format' | 'unit', drop: (id: string) => void) {
  const type = 'application/' + kind;
  return {
    onDragOver(e: React.DragEvent<HTMLElement>) {
      if (!e.dataTransfer.types.includes(type)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = kind === 'unit' ? 'copy' : 'move';
      e.currentTarget.dataset.dropping = 'true';
    },
    onDragLeave(e: React.DragEvent<HTMLElement>) { delete e.currentTarget.dataset.dropping; },
    onDrop(e: React.DragEvent<HTMLElement>) {
      delete e.currentTarget.dataset.dropping;
      if (!e.dataTransfer.types.includes(type)) return;
      e.preventDefault();
      const id = e.dataTransfer.getData(type);
      if (id) drop(id);
    },
  };
}

export function AssembleView({ value: d, update, add, notify, restored }: Props) {
  const { confirm, confirmDialog } = useConfirmDialog();
  const verifyService = useRef(restored || d.units.some(u => u.failure?.code === 'bdInterrupted'));
  async function retry(id?: string) {
    if (verifyService.current && !await confirm({ title: t('retryAnnotation'), body: t('bdService', { url: loadAnnotationEndpoint() }) })) return;
    verifyService.current = false;
    update(s => ({ ...s, units: s.units.map(u => {
      if (u.state !== 'failed' || (id && u.id !== id)) return u;
      const { failure, ...unit } = u;
      return { ...unit, state: 'pending' };
    }) }));
  }
  const t = useWorkbenchText();
  const { formats, units } = d;
  const latestDesign = useRef(d);
  latestDesign.current = d;
  const [invalidField, setInvalidField] = useState('');
  const [modal, setModal] = useState('');
  const [warning, setWarning] = useState('');
  const [selected, setSelected] = useState<Format[]>([]);
  const [filter, setFilter] = useState(emptyLibraryFilter);
  const [versions, setVersions] = useState<Record<string, string>>({});
  const base = formats[0] ?? selected[0];
  const mismatch = (f: Format) =>
    base && info(f).signature !== info(base).signature
      ? t('bdMismatch') + ' ' + info(base).signature + ' → ' + info(f).signature
      : '';
  const [edit, setEdit] = useState<Unit>();
  const csvRequest = useRef(0);
  const [csv, setCsv] = useState<ReturnType<typeof parseUnits>>([]);
  async function readCsv(files: FileList) {
    const file = files[0];
    if (!file) return;
    const request = ++csvRequest.current;
    setWarning('');
    setCsv([]);
    if (files.length !== 1 || !/\.csv$/i.test(file.name)) return setWarning(t('bdCsvSingle'));
    if (file.size > 10_000_000) return setWarning(t('bdFileLarge'));
    try {
      const text = await file.text();
      if (request !== csvRequest.current) return;
      try { setCsv(parseUnits(text)); } catch { setWarning(t('bdHeaders')); }
    } catch {
      if (request === csvRequest.current) setWarning(t('bdReadError'));
    }
  }

  const [target, setTarget] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [scheme, setScheme] = useState<NumberingScheme>('IMGT');
  const [highlight, setHighlight] = useState('');
  const [swapId, setSwapId] = useState('');
  const running = useRef(new Map<Unit, AbortController>());
  const keys = useMemo(() => formats.map(formatKey), [formats]);
  const slotInfo = useMemo(() => formats.flatMap((f) => info(f).slots), [formats]);
  const slots = useMemo(() => [...new Set(slotInfo.map((s) => s.code))].sort(), [slotInfo]);
  const previousFormats = useRef<readonly Format[]>([]);
  useEffect(() => {
    const last = formats.at(-1);
    if (last?.origin === 'editor' && !previousFormats.current.some((f) => f.id === last.id)) focus(last.id);
    previousFormats.current = formats;
  }, [formats]);
  function reversible(next: Design, message: string) {
    update(() => next);
    notify({
      tone: 'success',
      message,
      action: () => {
        if (!undoDesign(d, next, latestDesign.current)) {
          notify({ tone: 'warning', message: t('bdUndoConflict') });
          return;
        }
        update((current) => undoDesign(d, next, current) ?? current);
        notify();
      },
    });
  }
  function open(name = '') {
    setWarning('');
    setInvalidField('');
    csvRequest.current++;
    setModal(name);
  }
  function replace(u: Unit, next: Unit) {
    update((s) => ({ ...s, units: s.units.map((x) => (x === u ? next : x)) }));
  }
  useEffect(() => {
    scheduleAnnotations(units, running.current, replace);
  }, [units]);
  useEffect(
    () => () => {
      for (const c of running.current.values()) c.abort();
    },
    []
  );
  function changeFormats(next: Format[]) {
    try {
      const { formats, bindings, antigens } = withFormats(d, next);
      if (formats.length < d.formats.length)
        reversible({ ...d, formats, bindings, antigens }, t('bdRemoved', { count: d.formats.length - formats.length }));
      else update((s) => ({ ...s, formats, bindings, antigens }));
      open();
    } catch {
      setWarning(next.map(mismatch).find(Boolean)||t('bdMismatch'));
    }
  }
  function focus(id: string) {
    setHighlight(id);
    requestAnimationFrame(() => {
      const el = document.getElementById('format-' + id);
      el?.focus();
      el?.scrollIntoView({ block: 'nearest' });
    });
  }
  function move(i: number, j: number) {
    if (i < 0 || j < 0 || j >= formats.length || i === j) return;
    const next = [...formats];
    const [f] = next.splice(i, 1);
    next.splice(j, 0, f!);
    changeFormats(next);
    focus(f!.id);
  }
  function action(f: Format, i: number, [a, b]: readonly [string, string], multiple = false) {
    const next = swap(f, a, b, f.id),
      existing = formats[keys.indexOf(formatKey(next))];
    return (
      <button
        key={a + b}
        disabled={!!mismatch(next)}
        title={mismatch(next)}
        className={multiple ? '' : 'bd-swap'}
        onClick={() => {
          if (existing) {
            open();
            focus(existing.id);
            return;
          }
          const copy = { ...next, id: crypto.randomUUID() };
          changeFormats([...formats.slice(0, i + 1), copy, ...formats.slice(i + 1)]);
          focus(copy.id);
        }}
      >
        {multiple && '.' + a + ' ↔ .' + b + '　'}
        {existing ? '✓ ' + t('bdExists') : '＋ ' + t('bdSwap')}
      </button>
    );
  }
  function matches(code: string, u: Unit) {
    return slotInfo.some((s) => s.code === code && s.kind === (u.vl ? 'fv' : 'vhh'));
  }
  function bind(code: string, id: string) {
    const u = units.find((x) => x.id === id);
    if (!u) return;
    const match = matches(code, u);
    if (!match || u.state !== 'ready' || conflict(u)) {
      const message = !match ? t('bdKind') : conflict(u) ? t('bdConflict') : status(u);
      if (modal) setWarning(message);
      else notify({ tone: 'warning', message });
      return;
    }
    update((s) => ({ ...s, bindings: { ...s.bindings, [code]: id } }));
    open();
  }
  function generateBatch(source?: string) {
    if (Object.values(d.antigens).some((v) => /[,\]]/.test(v))) {
      notify({ tone: 'warning', message: t('bdAntigenInvalid') });
      return;
    }
    try {
      add(generate(d, source));
      open();
    } catch (e) {
      const reason = (e as Error).message;
      if (reason === 'COMMON_LIGHT_CONFLICT') open('common');
      else notify({ tone: 'warning', message: t(reason === 'CL_TYPE_MISMATCH' ? 'bdConflict' : 'bdAssign') });
    }
  }
  function addUnits(items: Unit[]) {
    update((s) => ({ ...s, units: [...s.units, ...items] }));
    open();
  }
  const valid = useMemo(() => units.filter((u) => !u.fr && supported(u)), [units]);
  function applyAll() {
    reversible(
      { ...d, units: units.map((u) => (valid.includes(u) ? { ...u, fr: true } : u)) },
      t('bdApplied', { count: valid.length, skip: units.length - valid.length })
    );
  }
  const status = (u: Unit) =>
    t(
      u.state === 'pending' ? 'bdWaiting' : u.state === 'failed' ? 'bdFailed' : u.state === 'review' ? 'bdReview' : 'bdReady'
    );
  const invalid = (v = '') => /[,\]]/.test(v);
  function blocked() {
    if (!formats.length) return t('bdEmpty');
    for (const code of slots) {
      const u = units.find((x) => x.id === d.bindings[code]);
      const reason = invalid(d.antigens[code])
        ? t('bdAntigenInvalid')
        : !u
          ? t('bdAssign')
          : u.state !== 'ready'
            ? status(u)
            : conflict(u)
              ? t('bdConflict')
              : !matches(code, u)
                ? t('bdKind')
                : '';
      if (reason) return '.' + code + ' · ' + reason;
    }
    return '';
  }
  const reason = blocked();
  const affected =
    modal === 'common' && !reason
      ? formats.map((f) => ({ f, codes: conflictingSlots(f, d) })).filter((x) => x.codes.length)
      : [];
  const cardGroups = modal === 'library' ? libraryCards(filter, { blocks: false }) : [];
  const cardCount = cardGroups.reduce((total, [, cards]) => total + cards.length, 0);
  const libraryFormat = (id: string) => library.find((x) => x.id === id);
  // A card holds at most one selected variant; switching the subclass moves the selection with it.
  function switchVariant(card: LibraryCard, id: string) {
    setVersions((values) => ({ ...values, [card.title]: id }));
    const next = libraryFormat(id);
    if (next) setSelected((list) => list.map((f) => (card.variants.some((v) => v.id === f.id) ? next : f)));
  }
  const validRows = csv.filter((r) => r.unit).length;
  const counts = t('bdCounts', { valid: validRows, skip: csv.length - validRows });
  const unique = formats.filter((_, i) => keys.indexOf(keys[i]!) === i);
  const swapped = formats.find((f) => f.id === swapId);
  return (
    <div className="app batch-app">
      {confirmDialog}
      <main className="batch-main">
        <div className="bd-grid">
          <section className="batch-step bd-panel">
            <div className="bd-bar">
              <h2>
                01　{t('bdFormats')} · {formats.length}
              </h2>
              <button disabled={unique.length === formats.length} onClick={() => changeFormats(unique)}>
                {t('bdClean')}
              </button>
              <button
                onClick={() => {
                  setFilter(emptyLibraryFilter);
                  setVersions({});
                  setSelected([]);
                  open('library');
                }}
              >
                ＋ {t('bdLibrary')}
              </button>
            </div>
            <p className="hint">{t(formats.length ? 'bdMove' : 'bdEmpty')}</p>
            <div className="bd-cards">
              {formats.map((f, i) => {
                const choices = pairs(codes(f));
                return (
                  <article
                    className="bd-card"
                    key={f.id}
                    title={formatName(f)}
                    id={'format-' + f.id}
                    tabIndex={0}
                    data-highlight={highlight === f.id}
                    draggable
                    onKeyDown={(e) => {
                      if (e.altKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                        e.preventDefault();
                        move(i, i + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1));
                      }
                    }}
                    onDragStart={(e) => e.dataTransfer.setData('application/format', f.id)}
                    {...dragTarget('format', id => { const from = formats.findIndex(x => x.id === id); if (from >= 0) move(from, i); })}
                  >
                    <button
                      className="bd-remove"
                      aria-label={t('bdDelete')}
                      onClick={() => changeFormats(formats.filter((x) => x !== f))}
                    >
                      ×
                    </button>
                    <div>
                      <small className="ia-tag">{info(f).composition}</small>
                    </div>
                    <Picture f={f} />
                    <strong>{formatName(f)}</strong>
                    {!unique.includes(f) && <small className="bd-alert">⚠ {t('bdDuplicate')}</small>}
                    <div className="bd-bar">
                      <small>{t(f.origin === 'editor' ? 'editor' : 'bdLibrary')}</small>
                      {choices.length === 1
                        ? action(f, i, choices[0]!)
                        : choices.length > 1 && (
                            <button
                              className="bd-swap"
                              onClick={() => {
                                setSwapId(f.id);
                                open('swap');
                              }}
                            >
                              ＋ {t('bdSwap')}
                            </button>
                          )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
          <section className="batch-step bd-panel">
            <div className="bd-bar">
              <h2>02　{t('bdDomains')}</h2>
              <SegmentedControl
                label={t('bdNumber')}
                value={scheme}
                onChange={setScheme}
                compact
                options={SCHEMES.map((value) => ({ value, label: value, hint: t('numberingSchemeHint', { scheme: value }) }))}
              />
              <button
                onClick={() => {
                  setCsv([]);
                  open('csv');
                }}
              >
                {t('bdImport')}
              </button>
              <button
                onClick={() => {
                  setEdit(undefined);
                  open('edit');
                }}
              >
                ＋ {t('bdNew')}
              </button>
            </div>
            <div className="bd-slots">
              {slots.map((code) => (
                <div key={code}>
                  <label>
                    .{code} · {t('bdAntigen')}
                    <input
                      aria-invalid={invalid(d.antigens[code])}
                      value={d.antigens[code] ?? ''}
                      onChange={(e) => {
                        const name = e.target.value;
                        update((s) => ({ ...s, antigens: { ...s.antigens, [code]: name } }));
                      }}
                    />
                  </label>
                  {invalid(d.antigens[code]) && (
                    <small role="alert" className="bd-alert">
                      {t('bdAntigenInvalid')}
                    </small>
                  )}
                  <button
                    className="bd-drop"
                    {...dragTarget('unit', id => { if (units.some(u => u.id === id)) bind(code, id); })}
                    onClick={() => {
                      setTarget(code);
                      open('bind');
                    }}
                  >
                    {units.find((u) => u.id === d.bindings[code])?.name || t('bdBind')}
                  </button>
                </div>
              ))}
            </div>
            <details className="bd-disclosure bd-mut">
              <summary>
                <Icon name="expand" size={14} />
                <span>{t('bdMutate')} · H44C / L100C · {valid.length} / {units.length}</span>
              </summary>
              <div className="bd-mut-actions">
                <HintButton hint={t('bdApplyHint')} disabled={!valid.length} onClick={applyAll}>
                  {t('bdApply')}
                  <Icon name="info" size={14} />
                </HintButton>
                <button
                  type="button"
                  disabled={!units.some((u) => u.fr)}
                  onClick={() =>
                    reversible({ ...d, units: units.map((u) => (u.fr ? { ...u, fr: false } : u)) }, t('bdClearedFr'))
                  }
                >
                  {t('bdClearFr')}
                </button>
              </div>
            </details>
            {units.some((u) => u.state === 'pending') && (
              <button
                onClick={() => {
                  running.current.forEach((c) => c.abort());
                  running.current.clear();
                  update((s) => ({
                    ...s,
                    units: s.units.map((u) =>
                      u.state === 'pending' ? { ...u, state: 'failed', failure: { code: 'annotationStopped' } } : u
                    ),
                  }));
                }}
              >
                {t('bdStopJobs')}
              </button>
            )}
            {units.some((u) => u.state === 'failed') && (
              <button
                onClick={() => void retry()}
              >
                {t('bdRetry')}
              </button>
            )}
            <div className="bd-units">
              {!units.length && (
                <p className="hint">
                  {t('bdNew')} / {t('bdImport')} · {t('bdDrag')}
                </p>
              )}
              {[...new Set(units.map((u) => u.group))].map((group) => (
                <div key={group}>
                  <h3>{group || t('bdUngrouped')}</h3>
                  {units
                    .filter((u) => u.group === group)
                    .map((u) => (
                      <details
                        key={u.id}
                        className="bd-disclosure bd-unit"
                        data-state={u.state}
                        onToggle={(e) => {
                          if (e.target !== e.currentTarget) return;
                          const shown = e.currentTarget.open;
                          setExpanded((prior) => {
                            const ids = new Set(prior);
                            if (shown) ids.add(u.id);
                            else ids.delete(u.id);
                            return ids;
                          });
                        }}
                      >
                        <summary className="bd-unit-summary">
                          <Icon name="expand" size={14} />
                          <button type="button" className="unit-handle" aria-label={t('bdDrag') + ' ' + u.name}
                            title={t('bdDrag')} onClick={e => { e.preventDefault(); e.stopPropagation(); }}
                            draggable
                            onDragStart={(e) => e.dataTransfer.setData('application/unit', u.id)}
                          >
                            ⠿
                          </button>
                          <b className="bd-unit-name">{u.name}</b>
                          {u.vl ? (
                            <span className="bd-pill bd-pill-type">
                              {u.lightType === 'lambda' ? 'λ' : u.lightType === 'kappa' ? 'κ' : 'Fv'}
                            </span>
                          ) : (
                            <span className="bd-pill bd-pill-vhh">VHH</span>
                          )}
                          {u.clOverride && <span className="bd-pill bd-pill-cl">{u.clOverride}</span>}
                          {u.fr && <span className="bd-pill bd-pill-dsfv">dsFv</span>}
                          {u.state !== 'ready' && (
                            <span className={`bd-pill bd-pill-${u.state}`}>
                              {t(u.state === 'pending' ? 'bdWaiting' : u.state === 'review' ? 'bdReview' : 'bdFailed')}
                            </span>
                          )}
                          {u.state === 'failed' && u.failure && (
                            <span className="bd-alert">{t(u.failure.code, u.failure.params)}</span>
                          )}
                          {conflict(u) && <span className="bd-alert">{t('bdConflict')}</span>}
                          <span className="bd-unit-actions">
                            <IconButton
                              icon="edit"
                              label={t('bdEdit')}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setEdit(u);
                                open('edit');
                              }}
                            />
                            <IconButton
                              icon="trash"
                              className="icon-button danger"
                              label={t('bdDelete')}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                reversible(
                                  {
                                    ...d,
                                    units: units.filter((x) => x !== u),
                                    bindings: Object.fromEntries(Object.entries(d.bindings).filter(([, v]) => v !== u.id)),
                                  },
                                  t('bdRemoved', { count: 1 })
                                );
                              }}
                            />
                          </span>
                        </summary>
                        {expanded.has(u.id) && (
                          <div className="bd-unit-body">
                            {(u.state === 'failed' || (u.state === 'review' && u.heavy)) && (
                              <div className="bd-bar">
                                {u.state === 'failed' && (
                                  <button type="button" onClick={() => void retry(u.id)}>
                                    {t('retryAnnotation')}
                                  </button>
                                )}
                                {u.state === 'review' && u.heavy && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const { classification_review, ...heavy } = u.heavy!;
                                      replace(u, {
                                        ...u,
                                        state: 'ready',
                                        heavy: { ...heavy, domain_type: u.vl ? 'VH' : 'VHH' },
                                      });
                                    }}
                                  >
                                    {t('bdConfirm')} {u.vl ? 'VH' : 'VHH'}
                                  </button>
                                )}
                              </div>
                            )}
                            {u.notes && <p className="hint">{u.notes}</p>}
                            <Sequences u={u} scheme={scheme} />
                          </div>
                        )}
                      </details>
                    ))}
                </div>
              ))}
            </div>
          </section>
        </div>
        <span
          className="bd-trigger"
          tabIndex={reason ? 0 : undefined}
          data-reason={reason || undefined}
          aria-describedby={reason ? 'bd-blocker' : undefined}
        >
          {reason && (
            <span id="bd-blocker" hidden>
              {reason}
            </span>
          )}
          <button
            aria-describedby={reason ? 'bd-blocker' : undefined}
            className="primary bd-generate"
            disabled={!!reason}
            onClick={() => generateBatch()}
          >
            {t('bdGenerate')} · {formats.length}
          </button>
        </span>
        {modal && (
          <Modal
            key={modal}
            dirty={modal === 'library' ? !!selected.length : modal === 'csv' && !!csv.length}
            actions={
              <>
                {modal === 'library' && (
                  <button
                    className="primary"
                    disabled={!selected.length}
                    onClick={() => changeFormats([...formats, ...selected.map((f) => ({ ...f, id: crypto.randomUUID() }))])}
                  >
                    {t('bdSelected')} · {selected.length}
                  </button>
                )}
                {modal === 'bind' && d.bindings[target] && (
                  <button
                    onClick={() => {
                      update((s) => {
                        const bindings = { ...s.bindings };
                        delete bindings[target];
                        return { ...s, bindings };
                      });
                      open();
                    }}
                  >
                    {t('bdUnbind')}
                  </button>
                )}
                {modal === 'common' && <button onClick={() => generateBatch('-')}>{t('bdExclude')}</button>}
                {modal === 'csv' && (
                  <button
                    className="primary"
                    disabled={!validRows}
                    onClick={() => {
                      addUnits(csv.flatMap((r) => (r.unit ? [r.unit] : [])));
                      notify({ tone: 'success', message: counts });
                    }}
                  >
                    {t('bdImport')} · {counts}
                  </button>
                )}
                {modal === 'edit' && (
                  <button form="bd-unit" className="primary">
                    {t('bdSave')}
                  </button>
                )}
              </>
            }
            close={() => open()}
            title={t(
              modal === 'library'
                ? 'bdLibrary'
                : modal === 'csv'
                  ? 'bdImport'
                  : modal === 'bind'
                    ? 'bdBind'
                    : modal === 'swap'
                      ? 'bdSwap'
                      : modal === 'edit'
                        ? edit
                          ? 'bdEdit'
                          : 'bdNew'
                        : 'bdCommon'
            )}
          >
            {warning && (
              <p role="alert" className="bd-alert">
                {warning}
              </p>
            )}
            {modal === 'library' && (
              <>
                {!!selected.length && <div className="bd-bar">{selected.map(f => <button key={f.id} onClick={() => setSelected(selected.filter(x => x !== f))}>{formatName(f)} ×</button>)}</div>}
                <LibraryFilterBar filter={filter} onChange={setFilter} t={t} count={cardCount} />
                {cardGroups.map(([group, cards]) => (
                  <section key={group} className="library-group">
                    <LibraryGroupHead group={group} count={cards.length} t={t} />
                    <div className="bd-cards">
                      {cards.map((card) => {
                        const entry = shownVariant(card, versions);
                        const f = libraryFormat(entry.id);
                        if (!f) return null;
                        const reason = mismatch(f);
                        return (
                          <div key={card.title} className="bd-card" data-incompatible={!!reason || undefined} title={reason}>
                            <label>
                              <small className="ia-tag">{info(f).composition}</small>
                              <input
                                type="checkbox"
                                aria-label={formatName(f)}
                                disabled={!!reason}
                                checked={selected.includes(f)}
                                onChange={() =>
                                  setSelected(selected.includes(f) ? selected.filter((x) => x !== f) : [...selected, f])
                                }
                              />
                              <Picture f={f} />
                              <span className="bd-card-name">{card.title}</span>
                            </label>
                            <LibraryVariantSwitch card={card} shown={entry} onSwitch={(v) => switchVariant(card, v.id)} />
                            {reason && <small className="bd-alert">{reason}</small>}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </>
            )}
            {modal === 'swap' &&
              swapped &&
              pairs(codes(swapped)).map((pair) => action(swapped, formats.indexOf(swapped), pair, true))}
            {modal === 'bind' && (
              <>
                {!units.length && (
                  <button
                    onClick={() => {
                      setEdit(undefined);
                      open('edit');
                    }}
                  >
                    {t('bdNew')}
                  </button>
                )}
                {units.map((u) => (
                  <button
                    key={u.id}
                    disabled={u.state !== 'ready' || !matches(target, u) || conflict(u)}
                    aria-pressed={d.bindings[target] === u.id}
                    onClick={() => bind(target, u.id)}
                  >
                    {d.bindings[target] === u.id ? '✓ ' : ''}
                    {[
                      u.group,
                      u.name,
                      u.vl ? 'Fv' : 'VHH',
                      status(u),
                      conflict(u) ? t('bdConflict') : !matches(target, u) ? t('bdKind') : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </button>
                ))}
              </>
            )}
            {modal === 'common' && (
              <>
                <p>
                  {t('bdAffected', { count: affected.length })} ·{' '}
                  {affected.map(({ f }) => f.moleculeName || f.id).join(', ')}
                </p>
                {[...new Set(affected.flatMap((x) => x.codes))].map((code) => {
                  const u = units.find((x) => x.id === d.bindings[code])!;
                  const gene = u.clOverride ?? (u.lightType === 'lambda' ? d.defaultLambda : 'IGKC');
                  return (
                    <button key={code} onClick={() => generateBatch(code)}>
                      .{code} · {u.name} · {gene === 'IGKC' ? 'κ' : 'λ'} · {gene}
                    </button>
                  );
                })}
              </>
            )}
            {modal === 'csv' && (
              <>
                <button
                  onClick={() =>
                    downloadBlob(new Blob([template], { type: 'text/csv' }), 'multiab-specificity-template.csv')
                  }
                >
                  {t('bdTemplate')}
                </button>
                <label className="dropzone"
                  onDragOver={e => {
                    if (!e.dataTransfer.types.includes('Files')) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                    e.currentTarget.dataset.dropping = 'true';
                  }}
                  onDragLeave={e => {
                    if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
                      delete e.currentTarget.dataset.dropping;
                  }}
                  onDrop={e => {
                    e.preventDefault();
                    delete e.currentTarget.dataset.dropping;
                    void readCsv(e.dataTransfer.files);
                  }}
                >
                  <input type="file" accept=".csv" onChange={e => {
                    if (e.currentTarget.files) void readCsv(e.currentTarget.files);
                    e.currentTarget.value = '';
                  }} />
                  <Icon name="upload" size={22} />
                  <span><strong>{t('bdCsvDrop')}</strong>.csv · ≤ 10 MB</span>
                </label>
                {csv.map(({ unit: u, row, error }) => (
                  <small key={row}>
                    #{row} ·{' '}
                    {u
                      ? [u.group, u.name, u.vl ? 'Fv' : 'VHH', u.clOverride].filter(Boolean).join(' · ')
                      : error +
                        ' · ' +
                        t(
                          error === 'columns'
                            ? 'bdColumns'
                            : error === 'name'
                              ? 'bdRequired'
                              : error === 'cl_override'
                                ? 'bdGene'
                                : 'bdLetters'
                        )}
                  </small>
                ))}
              </>
            )}
            {modal === 'edit' && (
              <form
                id="bd-unit"
                noValidate
                onInput={(event) => {
                  setInvalidField('');
                  const form = event.currentTarget;
                  const gene = form.elements.namedItem('gene') as HTMLSelectElement;
                  gene.disabled = !(form.elements.namedItem('l') as HTMLTextAreaElement).value.trim();
                  if (gene.disabled) gene.value = '';
                }}
                onSubmit={(e) => {
                  e.preventDefault();
                  try {
                    const form = new FormData(e.currentTarget);
                    const u = newUnit(
                      ['group', 'name', 'h', 'l', 'gene', 'notes'].map((key) => String(form.get(key) ?? ''))
                    );
                    if (edit) {
                      update((s) => ({
                        ...s,
                        units: s.units.map((x) => (x.id === edit.id ? editUnit(x, u) : x)),
                        bindings:
                          !!u.rawL === !!edit.rawL
                            ? s.bindings
                            : Object.fromEntries(Object.entries(s.bindings).filter(([, id]) => id !== edit.id)),
                      }));
                      open();
                    } else addUnits([u]);
                  } catch (error) {
                    const field = (error as Error).message;
                    setInvalidField(field);
                    const form = e.currentTarget;
                    requestAnimationFrame(() => {
                      form.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
                      form.closest('dialog')?.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' });
                    });
                    setWarning(
                      field === 'name'
                        ? t('bdRequiredName')
                        : field === 'cl_override'
                          ? t('bdGeneInvalid')
                          : t('requestResidues', { label: field === 'vl' ? 'VL' : 'VH / VHH', limit: MAX_RESIDUES })
                    );
                  }
                }}
              >
                <label>
                  {t('bdGroup')}
                  <input name="group" defaultValue={edit?.group} />
                </label>
                <label>
                  {t('bdName')}
                  <input required name="name" aria-invalid={invalidField === 'name'} defaultValue={edit?.name} />
                </label>
                <label>
                  VH / VHH
                  <textarea required name="h" aria-invalid={invalidField === 'vh_or_vhh'} defaultValue={edit?.rawH} />
                </label>
                <label>
                  VL
                  <textarea name="l" aria-invalid={invalidField === 'vl'} defaultValue={edit?.rawL} />
                </label>
                <label>
                  CL
                  <select
                    name="gene"
                    aria-invalid={invalidField === 'cl_override'}
                    ref={(el) => {
                      if (el) el.disabled = !(el.form?.elements.namedItem('l') as HTMLTextAreaElement | null)?.value.trim();
                    }}
                    defaultValue={edit?.clOverride}
                  >
                    <option value="">{t('bdAuto')}</option>
                    {genes.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('bdNotes')}
                  <input name="notes" defaultValue={edit?.notes} />
                </label>
              </form>
            )}
          </Modal>
        )}
      </main>
    </div>
  );
}
