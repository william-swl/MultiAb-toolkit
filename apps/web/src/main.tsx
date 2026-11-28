import { ABML_SPEC_VERSION } from '@multiab/core';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');

createRoot(root).render(
  <main>
    <h1>MultiAb-toolkit</h1>
    <p>目标格式为 AbML V{ABML_SPEC_VERSION}</p>
  </main>,
);
