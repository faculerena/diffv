import { DEFAULT_THEMES } from '@pierre/diffs';
import { getOrCreateWorkerPoolSingleton } from '@pierre/diffs/worker';

// The diffs worker pool drives virtualized syntax highlighting off the main
// thread. We use the shiki-js backend (no WASM) to keep the MVP dependency-light.
export function createWorkerPool() {
  if (typeof window === 'undefined') return undefined;
  return getOrCreateWorkerPoolSingleton({
    poolOptions: {
      poolSize: Math.min(Math.max(1, (navigator.hardwareConcurrency ?? 2) - 1), 3),
      totalASTLRUCacheSize: 100,
      workerFactory: () =>
        new Worker(new URL('@pierre/diffs/worker/worker.js', import.meta.url), {
          type: 'module',
        }),
    },
    highlighterOptions: {
      theme: DEFAULT_THEMES,
      langs: [
        'tsx', 'typescript', 'javascript', 'jsx', 'json', 'css', 'html',
        'markdown', 'python', 'rust', 'go', 'sh', 'yaml', 'toml', 'sql', 'c',
        'cpp', 'java', 'ruby', 'php',
      ],
      preferredHighlighter: 'shiki-js',
    },
  });
}
