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
import type { ToastNotification } from './ui';
import { useWorkbenchText } from './sequence-import-language';
import { libraryProject } from './editor-state';
import { scheduleAnnotations } from './batch-design-annotate';
import {
  formatKey,
  generate,
  genes,
  info,
  newUnit,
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

const library = ABML_LIBRARY.filter(x => x.group !== 'blocks')
  .map(e => ({ id: e.id, abml: e.abml, origin: 'library' as const, ...libraryProject(e) }))
  .filter(f => info(f).valid);
const codes = (f: Format) => info(f).slots.map(s => s.code);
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
  return <img draggable={false} alt="" src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)} />;
});
function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = useWorkbenchText();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog className="bd-modal" ref={ref} onCancel={close} aria-label={title}>
      <div className="bd-bar">
        <h2>{title}</h2>
        <button aria-label={t('bdCancel')} onClick={close}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Sequences({ u }: { u: Unit }) {
  const t = useWorkbenchText();
  const [scheme, setScheme] = useState<'IMGT' | 'Kabat'>('IMGT');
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
      <div className="bd-bar">
        <small>{t('bdTrim')}</small>
        <select value={scheme} onChange={e => setScheme(e.target.value as typeof scheme)}>
          <option>IMGT</option>
          <option>Kabat</option>
        </select>
      </div>
      {chains.map((chain, i) => {
        const segment = chain.segments[0]!,
          projection = projectResidues(chain, scheme)[0]!;
        const wt = i ? u.vl : u.vh;
        return (
          <div
            key={i}
            className="cs-sequence"
            onMouseLeave={() => setHint('')}
            onMouseOver={e => {
              const index = Number((e.target as HTMLElement).dataset.residue);
              const site = projection.maps.get(scheme)?.residues.find(x => x.domainPosition === index + 1);
              if (Number.isFinite(index))
                setHint(
                  (site ? scheme + ' ' + site.position + site.insertion + ' · ' : '') +
                    (index + 1) +
                    ' ' +
                    segment.sequence?.[index]
                );
            }}
          >
            <b>
              {segment.domain.type} · {(i ? u.rawL : u.rawH).length} → {wt.length} aa
            </b>
            <code>
              <ResidueSpans chain={i} segment={segment} projection={projection} />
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
  value: Design;
  update: (fn: (d: Design) => Design) => void;
  add: (rows: BatchDisplayRow[]) => void;
  disabled: boolean;
  notify: (toast: ToastNotification) => void;
}
export function BatchDesign({ value: d, update, add, disabled, notify }: Props) {
  const t = useWorkbenchText();
  const { formats, units } = d;
  const [modal, setModal] = useState('');
  const [warning, setWarning] = useState('');
  const [selected, setSelected] = useState<Format[]>([]);
  const [size, setSize] = useState(2);
  const [edit, setEdit] = useState<Unit>();
  const [csv, setCsv] = useState<ReturnType<typeof parseUnits>>([]);
  const [target, setTarget] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [highlight, setHighlight] = useState('');
  const [swapId, setSwapId] = useState('');
  const running = useRef(new Map<Unit, AbortController>());
  const keys = useMemo(() => formats.map(formatKey), [formats]);
  const slots = useMemo(() => [...new Set(formats.flatMap(codes))].sort(), [formats]);
  function open(name = '') {
    setWarning('');
    setModal(name);
  }
  function replace(u: Unit, next: Unit) {
    update(s => ({ ...s, units: s.units.map(x => (x === u ? next : x)) }));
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
      update(s => ({ ...s, formats, bindings, antigens }));
      open();
    } catch {
      setWarning(t('bdMismatch'));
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
  function bind(code: string, id: string) {
    const u = units.find(x => x.id === id);
    if (!u) return;
    const match = formats.some(f => info(f).slots.some(s => s.code === code && s.kind === (u.vl ? 'fv' : 'vhh')));
    if (!match || u.state !== 'ready' || conflict(u)) {
      const message = t(!match ? 'bdKind' : conflict(u) ? 'bdConflict' : 'bdAssign');
      if (modal) setWarning(message);
      else notify({ tone: 'warning', message });
      return;
    }
    update(s => ({ ...s, bindings: { ...s.bindings, [code]: id } }));
    open();
  }
  function generateBatch(source?: string) {
    if (Object.values(d.antigens).some(v => /[,\]]/.test(v))) {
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
    update(s => ({ ...s, units: [...s.units, ...items] }));
    open();
  }
  function applyAll() {
    const valid = units.filter(u => !u.fr && supported(u));
    update(s => ({ ...s, units: s.units.map(u => (valid.includes(u) ? { ...u, fr: true } : u)) }));
    notify({ tone: 'success', message: t('bdApplied', { count: valid.length, skip: units.length - valid.length }) });
  }
  const unique = formats.filter((_, i) => keys.indexOf(keys[i]!) === i);
  const swapped = formats.find(f => f.id === swapId);
  return (
    <>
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
                setSize(formats.length ? codes(formats[0]!).length : 2);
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
                  title={f.moleculeName}
                  id={'format-' + f.id}
                  tabIndex={0}
                  data-highlight={highlight === f.id}
                  draggable
                  onKeyDown={e => {
                    if (e.altKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                      e.preventDefault();
                      move(i, i + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1));
                    }
                  }}
                  onDragStart={e => e.dataTransfer.setData('application/format', f.id)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={e => {
                    e.preventDefault();
                    move(
                      formats.findIndex(x => x.id === e.dataTransfer.getData('application/format')),
                      i
                    );
                  }}
                >
                  <button
                    className="bd-remove"
                    aria-label={t('bdDelete')}
                    onClick={() => changeFormats(formats.filter(x => x !== f))}
                  >
                    ×
                  </button>
                  <Picture f={f} />
                  <strong>{f.moleculeName || f.abml}</strong>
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
            {slots.map(code => (
              <div key={code}>
                <label>
                  .{code} · {t('bdAntigen')}
                  <input
                    value={d.antigens[code] ?? ''}
                    onChange={e => {
                      const name = e.target.value;
                      update(s => ({ ...s, antigens: { ...s.antigens, [code]: name } }));
                    }}
                  />
                </label>
                <button
                  className="bd-drop"
                  onDragOver={e => e.preventDefault()}
                  onDrop={e => {
                    e.preventDefault();
                    bind(code, e.dataTransfer.getData('application/unit'));
                  }}
                  onClick={() => {
                    setTarget(code);
                    open('bind');
                  }}
                >
                  {units.find(u => u.id === d.bindings[code])?.name || t('bdBind')}
                </button>
              </div>
            ))}
          </div>
          <details>
            <summary>{t('bdMutate')}</summary>
            <button onClick={applyAll}>{t('bdApply')}</button>
          </details>
          {units.some(u => u.state === 'failed') && (
            <button
              onClick={() =>
                update(s => ({ ...s, units: s.units.map(u => (u.state === 'failed' ? { ...u, state: 'pending' } : u)) }))
              }
            >
              {t('bdRetry')}
            </button>
          )}
          <div className="bd-units">
            {[...new Set(units.map(u => u.group))].map(group => (
              <div key={group}>
                <h3>{group || t('bdUngrouped')}</h3>
                {units
                  .filter(u => u.group === group)
                  .map(u => (
                    <details
                      key={u.id}
                      onToggle={e => {
                        if (e.target !== e.currentTarget) return;
                        const shown = e.currentTarget.open;
                        setExpanded(prior => {
                          const ids = new Set(prior);
                          if (shown) ids.add(u.id);
                          else ids.delete(u.id);
                          return ids;
                        });
                      }}
                    >
                      <summary>
                        <b draggable onDragStart={e => e.dataTransfer.setData('application/unit', u.id)}>
                          {u.name}
                        </b>
                        　{u.vl ? 'Fv' : <mark>VHH</mark>}　{u.lightType === 'lambda' ? 'λ' : u.lightType === 'kappa' ? 'κ' : ''}{' '}
                        {u.clOverride} {u.fr ? 'FR' : ''} ·{' '}
                        {t(
                          u.state === 'pending'
                            ? 'bdWaiting'
                            : u.state === 'review'
                              ? 'bdReview'
                              : u.state === 'failed'
                                ? 'bdFailed'
                                : 'bdReady'
                        )}
                        {conflict(u) && <span className="bd-alert">{t('bdConflict')}</span>}
                      </summary>
                      {expanded.has(u.id) && (
                        <>
                          <div className="bd-bar">
                            <button
                              onClick={() => {
                                setEdit(u);
                                open('edit');
                              }}
                            >
                              {t('bdEdit')}
                            </button>
                            {u.state === 'failed' && (
                              <button onClick={() => replace(u, { ...u, state: 'pending' })}>{t('retryAnnotation')}</button>
                            )}
                            {u.state === 'review' && u.heavy && (
                              <button
                                onClick={() => {
                                  const { classification_review, ...heavy } = u.heavy!;
                                  replace(u, { ...u, state: 'ready', heavy: { ...heavy, domain_type: u.vl ? 'VH' : 'VHH' } });
                                }}
                              >
                                {t('bdConfirm')} {u.vl ? 'VH' : 'VHH'}
                              </button>
                            )}
                            <button onClick={() => addUnits([{ ...u, id: crypto.randomUUID(), name: u.name + ' (2)' }])}>
                              {t('bdCopy')}
                            </button>
                            <button
                              onClick={() =>
                                update(s => ({
                                  ...s,
                                  units: s.units.filter(x => x !== u),
                                  bindings: Object.fromEntries(Object.entries(s.bindings).filter(([, v]) => v !== u.id)),
                                }))
                              }
                            >
                              {t('bdDelete')}
                            </button>
                          </div>
                          {u.notes && <p>{u.notes}</p>}
                          <Sequences u={u} />
                          <details>
                            <summary>{t('bdMutate')}</summary>
                            <label>
                              <input
                                type="checkbox"
                                checked={!!u.fr}
                                disabled={!u.fr && !supported(u)}
                                onChange={() => replace(u, { ...u, fr: !u.fr })}
                              />{' '}
                              H44C / L100C
                            </label>
                            {!supported(u) && <p>{t('bdNoFr')}</p>}
                          </details>
                        </>
                      )}
                    </details>
                  ))}
              </div>
            ))}
          </div>
        </section>
      </div>
      <button
        className="primary bd-generate"
        disabled={
          disabled ||
          !formats.length ||
          slots.some(k => !units.some(u => u.id === d.bindings[k] && u.state === 'ready' && !conflict(u)))
        }
        onClick={() => generateBatch()}
      >
        {t('bdGenerate')}
      </button>
      {modal && (
        <Modal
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
              <div className="bd-bar">
                <label>
                  {t('bdSlots')}{' '}
                  <select value={size} onChange={e => setSize(+e.target.value)}>
                    <option value={0}>{t('batchAll')}</option>
                    {[...new Set(library.map(f => codes(f).length))].sort().map(n => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <button
                  className="primary"
                  disabled={!selected.length}
                  onClick={() => changeFormats([...formats, ...selected.map(f => ({ ...f, id: crypto.randomUUID() }))])}
                >
                  {t('bdSelected')} · {selected.length}
                </button>
              </div>
              <div className="bd-cards">
                {library
                  .filter(f => !size || codes(f).length === size)
                  .map(f => (
                    <label key={f.id} className="bd-card">
                      <input
                        type="checkbox"
                        checked={selected.includes(f)}
                        onChange={() => setSelected(selected.includes(f) ? selected.filter(x => x !== f) : [...selected, f])}
                      />
                      <Picture f={f} />
                      {f.moleculeName}
                    </label>
                  ))}
              </div>
            </>
          )}
          {modal === 'swap' &&
            swapped &&
            pairs(codes(swapped)).map(pair => action(swapped, formats.indexOf(swapped), pair, true))}
          {modal === 'bind' &&
            units.map(u => (
              <button key={u.id} onClick={() => bind(target, u.id)}>
                {u.group} · {u.name} · {u.vl ? 'Fv' : 'VHH'}
              </button>
            ))}
          {modal === 'common' && (
            <>
              {slots
                .filter(c => formats.some(f => info(f).slots.some(s => s.code === c && s.usesCommonLight)))
                .map(code => (
                  <button key={code} onClick={() => generateBatch(code)}>
                    .{code} · {units.find(u => u.id === d.bindings[code])?.name}
                  </button>
                ))}
              <button onClick={() => generateBatch('-')}>{t('bdExclude')}</button>
            </>
          )}
          {modal === 'csv' && (
            <>
              <button
                onClick={() => downloadBlob(new Blob([template], { type: 'text/csv' }), 'multiab-specificity-template.csv')}
              >
                {t('bdTemplate')}
              </button>
              <input
                type="file"
                accept=".csv"
                onChange={async e => {
                  const file = e.target.files?.[0];
                  setWarning('');
                  setCsv([]);
                  if (file)
                    try {
                      if (file.size > 10_000_000) throw Error();
                      setCsv(parseUnits(await file.text()));
                    } catch {
                      setWarning(t('bdInvalid'));
                    }
                }}
              />
              {csv.map(({ unit: u, row }) => (
                <small key={row}>
                  #{row} · {u ? [u.group, u.name, u.vl ? 'Fv' : 'VHH', u.clOverride].join(' · ') : t('bdInvalid')}
                </small>
              ))}
              <button disabled={!csv.some(r => r.unit)} onClick={() => addUnits(csv.flatMap(r => (r.unit ? [r.unit] : [])))}>
                {t('bdImport')}
              </button>
            </>
          )}
          {modal === 'edit' && (
            <form
              onSubmit={e => {
                e.preventDefault();
                try {
                  const u = newUnit([...new FormData(e.currentTarget).values()].map(String));
                  if (edit) {
                    update(s => ({
                      ...s,
                      units: s.units.map(x => (x.id === edit.id ? { ...u, id: edit.id } : x)),
                      bindings:
                        !!u.vl === !!edit.vl
                          ? s.bindings
                          : Object.fromEntries(Object.entries(s.bindings).filter(([, id]) => id !== edit.id)),
                    }));
                    open();
                  } else addUnits([u]);
                } catch {
                  setWarning(t('bdInvalid'));
                }
              }}
            >
              <label>
                {t('bdGroup')}
                <input name="group" defaultValue={edit?.group} />
              </label>
              <label>
                {t('bdName')}
                <input required name="name" defaultValue={edit?.name} />
              </label>
              <label>
                VH / VHH
                <textarea required name="h" defaultValue={edit?.rawH} />
              </label>
              <label>
                VL
                <textarea name="l" defaultValue={edit?.rawL} />
              </label>
              <label>
                CL
                <select name="gene" defaultValue={edit?.clOverride}>
                  <option value="">{t('bdAuto')}</option>
                  {genes.map(g => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </label>
              <label>
                {t('bdNotes')}
                <input name="notes" defaultValue={edit?.notes} />
              </label>
              <button className="primary">{t('bdSave')}</button>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
