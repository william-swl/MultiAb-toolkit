import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Batch } from './batch';
import { Editor } from './editor';
import './workbench.css';
import './batch.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');

function App() {
  const [view, setView] = useState<'editor' | 'batch'>('editor');
  const [hasBatch, setHasBatch] = useState(false);
  return <>
    <div hidden={view !== 'editor'}><Editor onBatch={() => { setHasBatch(true); setView('batch'); }} /></div>
    {hasBatch && <div hidden={view !== 'batch'}><Batch onBack={() => setView('editor')} /></div>}
  </>;
}

createRoot(root).render(<App />);
