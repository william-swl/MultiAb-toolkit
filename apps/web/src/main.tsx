import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Batch } from './batch';
import { Editor } from './editor';
import { loadSequenceImportLanguage, rememberSequenceImportLanguage } from './sequence-import-language';
import type { SequenceImportLanguage } from './sequence-import-language';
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
  const [view, setView] = useState<'editor' | 'batch'>('editor');
  const [hasBatch, setHasBatch] = useState(false);
  function onMode(next: 'editor' | 'batch') {
    if (next === 'batch') setHasBatch(true);
    setView(next);
  }
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return <>
    <div hidden={view !== 'editor'}><Editor theme={theme} onToggleTheme={onToggleTheme} onMode={onMode} language={language} onLanguageChange={onLanguageChange} /></div>
    {hasBatch && <div hidden={view !== 'batch'}><Batch theme={theme} onToggleTheme={onToggleTheme} onMode={onMode} language={language} onLanguageChange={onLanguageChange} /></div>}
  </>;
}

createRoot(root).render(<App />);
