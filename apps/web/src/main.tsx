import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CollectionView } from './batch';
import { AssembleView } from './batch-design';
import { Editor } from './editor';
import { loadSequenceImportLanguage, rememberSequenceImportLanguage, WorkbenchLanguage } from './sequence-import-language';
import type { SequenceImportLanguage } from './sequence-import-language';
import { Toast, TopBar } from './ui';
import type { ToastNotification, WorkspaceMode } from './ui';
import './styles.css';
import { useConfirmDialog } from './ui';
import { domainNumberingMessages, sequenceImportText } from './sequence-import-language';
import { emptyWorkspace, readSession, writeSession, validateDesign } from './app-session';
import type { Workspace } from './app-session';
import { designKey, info, withFormats, uniqueId } from './batch-design-state';
import { downloadBlob, moleculeFilename } from './export';
import { EditorSessionError, MAX_SESSION_BYTES } from './editor-state';
import type { EditorSnapshot } from './editor-state';

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');

function App() {
  const [language, setLanguage] = useState(loadSequenceImportLanguage);
  return (
    <WorkbenchLanguage.Provider value={language}>
      <Workbench language={language} setLanguage={setLanguage} />
    </WorkbenchLanguage.Provider>
  );
}
function Workbench({
  language,
  setLanguage,
}: {
  language: SequenceImportLanguage;
  setLanguage: (v: SequenceImportLanguage) => void;
}) {
  function onLanguageChange(next: SequenceImportLanguage) {
    setLanguage(next);
    rememberSequenceImportLanguage(next);
  }
  const restoreFailed = useRef(false);
  const [state, setState] = useState(() => {
    const s = emptyWorkspace();
    try {
      const saved = localStorage.getItem(designKey);
      if (saved) s.design = validateDesign(JSON.parse(saved));
    } catch {
      restoreFailed.current = true;
    }
    return s;
  });
  const view = state.activeView;
  const visited = useRef(new Set<WorkspaceMode>());
  visited.current.add(view);
  const input = useRef<HTMLInputElement>(null);
  const snapshot = useRef<EditorSnapshot | null>(null);
  const [initial, setInitial] = useState<EditorSnapshot>();
  const [epoch, setEpoch] = useState(0);

  const { confirm, confirmDialog } = useConfirmDialog();
  const t = sequenceImportText(language);
  const [batchEditing, setBatchEditing] = useState(false);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [toast, setToast] = useState<ToastNotification & { id: number }>();
  useEffect(() => {
    if (!toast) return;
    function escape(e: KeyboardEvent) {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        document.querySelector('dialog[open], :popover-open, details.bd-export[open], .mutation-scope [aria-expanded=true]')
      )
        return;
      e.preventDefault();
      setToast(undefined);
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [toast]);
  const toastId = useRef(0);
  const notify = useCallback((next?: ToastNotification) => {
    setToast(next ? { ...next, id: ++toastId.current } : undefined);
  }, []);

  useEffect(() => {
    if (restoreFailed.current) {
      restoreFailed.current = false;
      notify({ tone: 'warning', message: t('sessionInvalid') });
      return;
    }
    try {
      localStorage.setItem(designKey, JSON.stringify(state.design));
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
      notify({
        tone: 'warning',
        message: t('projectSaveFailed'),
        actionLabel: 'exportSession',
        action: () => exportRef.current(),
      });
    }
  }, [state.design]);
  const [saveFailed, setSaveFailed] = useState(false);
  const protect = saveFailed || !!state.groups.length;
  useEffect(() => {
    if (!protect) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [protect]);
  function onMode(next: WorkspaceMode) {
    setBatchEditing(false);
    setState((s) => ({ ...s, activeView: next }));
    setToast((current) => (current?.action ? undefined : current));
  }
  function onExport() {
    if (!snapshot.current) return;
    try {
      const content = writeSession(snapshot.current, state);
      const filename = moleculeFilename(snapshot.current?.moleculeName, 'multiab', '-session.json');
      downloadBlob(new Blob([content], { type: 'application/json' }), filename);
      notify({ tone: 'success', message: t('sessionExported', { filename }) });
    } catch (e) {
      notify({ tone: 'error', message: t((e as Error).message === 'sessionLimit' ? 'sessionLimit' : 'exportFailed') });
    }
  }
  const exportRef = useRef(onExport);
  exportRef.current = onExport;
  async function onImport(file: File) {
    try {
      if (file.size > MAX_SESSION_BYTES) throw Error('sessionLimit');
      const { editor, workspace: w } = readSession(await file.text());
      if (
        !(await confirm({
          title: t('importSession'),
          danger: true,
          confirmLabel: t('bdConfirm'),
          body: (
            <p>
              {w
                ? t('iaConfirm', {
                    groups: w.groups.length,
                    formats: w.design.formats.length,
                    units: w.design.units.length,
                  })
                : t('bdImportV1')}
            </p>
          ),
        }))
      )
        return;
      if (w) {
        setState(w);
        setEpoch((x) => x + 1);
      } else setState((s) => ({ ...s, activeView: 'editor' }));
      setBatchEditing(false);
      setInitial(editor);
      const issues = domainNumberingMessages(language, editor.domainNumberingIssues);
      notify({
        tone: issues.length ? 'warning' : 'success',
        message: issues.length ? issues.join(' ') : t('loadedStructure', { name: file.name }),
      });
    } catch (e) {
      notify({
        tone: 'error',
        message:
          e instanceof EditorSessionError && e.kind === 'version'
            ? t('sessionVersionError', { version: String(e.detail), expected: 3 })
            : e instanceof EditorSessionError && e.kind === 'field'
              ? t('sessionFieldError', { field: String(e.detail) })
              : t((e as Error).message === 'sessionLimit' ? 'sessionLimit' : 'sessionInvalid'),
      });
    }
  }
  async function onCollect(snapshot: EditorSnapshot) {
    const { text, validText, ...project } = structuredClone(snapshot);
    const previous = state.groups.find((g) => g.origin === 'editor');
    const group = previous ?? {
      origin: 'editor' as const,
      id: crypto.randomUUID(),
      filename: '',
      name: t('editor'),
      created: new Date().toISOString(),
      rows: [],
    };
    const name = project.moleculeName || 'Molecule';
    const existing = group.rows.find(r => r.id === name);
    let overwrite = false;
    if (existing) {
      if (!await confirm({ title: t('iaDuplicate', { name }), confirmLabel: t('iaSaveCopy'),
        body: t('iaChooseCopy'), alternative: { label: t('iaUpdate') + '…', choose: () => { overwrite = true; } } })) return;
      if (overwrite && !await confirm({ title: t('iaUpdate'), body: t('iaOverwrite', { name }), confirmLabel: t('iaUpdate'), danger: true })) return;
    }
    const id = overwrite ? name : uniqueId(new Set(group.rows.map((r) => r.id)), name);
    const row = {
      ...project,
      id,
      index: overwrite ? existing!.index : group.rows.length,
      source: validText,
      original: validText,
      status: 'pass' as const,
      messages: [],
      warnings: [],
      classificationReviews: [],
      statusReasons: [],
    };
    setState(s => ({ ...s, groups: previous ? s.groups.map(g => g.id !== group.id ? g : {
      ...g, rows: overwrite ? g.rows.map(r => r.id === id ? row : r) : [...g.rows, row]
    }) : [{ ...group, rows: [row] }, ...s.groups] }));
    notify({
      tone: 'success',
      message: t('iaSaved'),
      actionLabel: 'iaVisit',
      action: () => {
        setState((s) => ({ ...s, activeView: 'collection', activeGroup: group.id }));
        setBatchEditing(false);
      },
    });
  }
  function onAdd({ validText, text, ...project }: EditorSnapshot) {
    try {
      const first = state.design.formats[0];
      const next = info({ ...project, id: '', origin: 'editor', abml: validText });
      if (!next.valid || (first && info(first).signature !== next.signature)) {
        notify({
          tone: 'warning',
          message: t('bdMismatch') + (first ? ' ' + info(first).signature + ' → ' + next.signature : ''),
        });
        return;
      }
      const design = withFormats(state.design, [
        ...state.design.formats,
        { ...project, id: crypto.randomUUID(), abml: validText, origin: 'editor' },
      ]);
      setState((s) => ({ ...s, design, activeView: 'assemble' }));
      notify({ tone: 'success', message: t('bdAdded') });
      setBatchEditing(false);
    } catch {
      notify({ tone: 'warning', message: t('bdMismatch') });
    }
  }
  function update(fn: (s: Workspace) => Workspace) {
    setState((s) => fn(s));
  }
  function onBatchEditing(editing: boolean) {
    setBatchEditing(editing);
    if (!editing) setToast((current) => (current?.action ? undefined : current));
  }

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const preferences = { language, toolbar, notify, onAdd, onImport, onExport };
  const editorActive = view === 'editor';
  return (
    <div className="app application">
      <TopBar
        mode={view}
        language={language}
        onLanguageChange={onLanguageChange}
        onMode={onMode}
        actionsRef={setToolbar}
        sessions={
          <div className="row session-actions">
            <input
              hidden
              type="file"
              ref={input}
              accept=".json,application/json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void onImport(file);
              }}
            />
            <button onClick={() => input.current?.click()}>{t('importSession')}</button>
            <button onClick={onExport}>{t('exportSession')}</button>
          </div>
        }
      />
      {confirmDialog}
      <div className="workspace-stage">
        <div className="workspace-view" data-active={editorActive} inert={!editorActive}>
          <Editor
            resetEpoch={epoch}
            initial={initial}
            onCollect={onCollect}
            onSnapshot={(s) => (snapshot.current = s)}
            {...preferences}
            active={editorActive}
          />
        </div>
        {(['collection', 'assemble'] as const)
          .filter((mode) => visited.current.has(mode))
          .map((mode) => (
            <div key={epoch + mode} className="workspace-view" data-active={view === mode} inert={view !== mode}>
              {mode === 'assemble' ? (
                <AssembleView
                  restored={epoch > 0}
                  value={state.design}
                  update={(fn) => update((s) => ({ ...s, design: fn(s.design) }))}
                  notify={notify}
                  add={(rows) => {
                    const id = crypto.randomUUID();
                    update((s) => {
                      const used = new Set(s.groups.map(g => g.name));
                      let index = 1;
                      while (used.has(t('bdDesign') + ' ' + index)) index++;
                      const name = t('bdDesign') + ' ' + index;
                      return {
                        ...s,
                        activeView: 'collection',
                        activeGroup: id,
                        groups: [
                          { id, name, filename: name, created: new Date().toISOString(), origin: 'assembled', rows },
                          ...s.groups,
                        ],
                      };
                    });
                  }}
                />
              ) : (
                <CollectionView
                  {...preferences}
                  state={state}
                  update={update}

                  active={view === mode}
                  editingActive={view === mode && batchEditing}
                  onEditingChange={onBatchEditing}
                />
              )}
            </div>
          ))}
      </div>
      <div className="toast-layer">
        {toast && <Toast key={toast.id} {...toast} language={language} onDismiss={notify} />}
      </div>
    </div>
  );
}

createRoot(root).render(<App />);
