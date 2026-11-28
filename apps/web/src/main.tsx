import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Batch } from './batch';
import { Editor } from './editor';
import './workbench.css';
import './batch.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');

const THEME_KEY = 'multiab.theme.v1';

function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try { return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'; }
    catch { return 'light'; }
  });
  function onToggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* Storage can be unavailable. */ }
  }
  const [view, setView] = useState<'editor' | 'batch'>('editor');
  const [hasBatch, setHasBatch] = useState(false);
  return <>
    <div hidden={view !== 'editor'}><Editor theme={theme} onToggleTheme={onToggleTheme} onBatch={() => { setHasBatch(true); setView('batch'); }} /></div>
    {hasBatch && <div hidden={view !== 'batch'}><Batch theme={theme} onToggleTheme={onToggleTheme} onBack={() => setView('editor')} /></div>}
  </>;
}

createRoot(root).render(<App />);
