import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Batch } from './batch';
import { Editor } from './editor';
import { loadSequenceImportLanguage, rememberSequenceImportLanguage, WorkbenchLanguage } from './sequence-import-language';
import type { SequenceImportLanguage } from './sequence-import-language';
import { Toast, TopBar } from './ui';
import type { ToastNotification, WorkspaceMode } from './ui';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');

const THEME_KEY = 'multiab.theme.v1';

function App() {
  const [language, setLanguage] = useState(loadSequenceImportLanguage);
  function onLanguageChange(next: SequenceImportLanguage) {
    setLanguage(next);
    rememberSequenceImportLanguage(next);
  }
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; }
    catch { return 'light'; }
  });
  function onToggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch { console.warn('Could not save the theme preference.'); }
  }

  const [view, setView] = useState<WorkspaceMode>('editor');
  const [hasBatch, setHasBatch] = useState(false);
  const [batchEditing, setBatchEditing] = useState(false);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [toast, setToast] = useState<(ToastNotification & { id: number })>();
  const toastId = useRef(0);
  const notify = useCallback((next?: ToastNotification) => {
    setToast(next ? { ...next, id: ++toastId.current } : undefined);
  }, []);

  function onMode(next: WorkspaceMode) {
    if (next === 'editor' && batchEditing) return;
    if (next === 'batch') {
      setHasBatch(true);
      setBatchEditing(false);
    }
    if (next !== view || batchEditing) setToast(current => current?.action ? undefined : current);
    setView(next);
  }

  function onBatchEditing(editing: boolean) {
    setBatchEditing(editing);
    if (!editing) setToast(current => current?.action ? undefined : current);
  }

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.lang = language;
  }, [theme, language]);

  const preferences = { theme, language, toolbar, notify };
  const editorActive = view === 'editor';
  return <WorkbenchLanguage.Provider value={language}><div className="app application" data-theme={theme}>
    <TopBar mode={batchEditing ? 'editor' : view} theme={theme} language={language}
      onToggleTheme={onToggleTheme} onLanguageChange={onLanguageChange} onMode={onMode} actionsRef={setToolbar}/>
    <div className="workspace-stage">
      <div className="workspace-view" data-active={editorActive} inert={!editorActive}>
        <Editor {...preferences} active={editorActive}/>
      </div>
      {hasBatch && <div className="workspace-view" data-active={!editorActive} inert={editorActive}>
        <Batch {...preferences} active={!editorActive} editingActive={batchEditing} onEditingChange={onBatchEditing}/>
      </div>}
    </div>
    <div className="toast-layer">
      {toast && <Toast key={toast.id} {...toast} language={language} onDismiss={notify}/>}
    </div>
  </div></WorkbenchLanguage.Provider>;
}

createRoot(root).render(<App />);
