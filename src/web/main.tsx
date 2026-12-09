import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { WorkerPoolContext } from '@pierre/diffs/react';

import { App } from './App';
import { createWorkerPool } from './worker-pool';
import './styles.css';

const pool = createWorkerPool();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WorkerPoolContext.Provider value={pool}>
      <App />
    </WorkerPoolContext.Provider>
  </StrictMode>
);
