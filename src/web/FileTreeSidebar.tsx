import { useState } from 'react';
import { FileTree, useFileTree } from '@pierre/trees/react';

import { BASE_FILE_TREE_OPTIONS } from './diffshub/lib/constants';
import type { DiffResponse } from './types';

interface Props {
  diff: DiffResponse;
  onSelectItem: (path: string) => void;
  issue: { exists: boolean; unseen: boolean; open: boolean; onToggle(): void };
}

// Mirrors diffshub's sidebar tree: same shared FileTree options (search,
// sticky folders, flattened empty dirs), fed local paths + git status.
export function FileTreeSidebar({ diff, onSelectItem, issue }: Props) {
  // Captured once per mount (diffshub does the same); the parent remounts on diff change.
  const [paths] = useState(() => diff.files.map((f) => f.path));
  const [gitStatus] = useState(() => diff.status);

  const { model } = useFileTree({
    ...BASE_FILE_TREE_OPTIONS,
    paths,
    gitStatus,
    onSelectionChange(selected) {
      if (selected.length === 1) onSelectItem(selected[0]);
    },
  });

  return (
    <aside className="flex w-[320px] flex-none flex-col border-r border-border">
      <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5 text-[12.5px] text-muted-foreground">
        <span>
          {diff.stats.fileCount} file{diff.stats.fileCount === 1 ? '' : 's'}
        </span>
        <span className="tabular-nums text-green-600 dark:text-green-400">+{diff.stats.additions}</span>
        <span className="tabular-nums text-red-600 dark:text-red-400">−{diff.stats.deletions}</span>
        <span className="flex-1" />
        <button
          onClick={issue.onToggle}
          aria-pressed={issue.open}
          title={issue.exists ? 'Show the issue draft' : 'No issue draft yet — attach one with `diffv issue <file.md>`'}
          className={
            'relative inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[12px] transition-colors ' +
            (issue.open
              ? 'border-border bg-muted text-foreground'
              : issue.exists
                ? 'border-border text-foreground hover:bg-muted'
                : 'border-transparent text-muted-foreground hover:border-border hover:text-foreground')
          }
        >
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
            <path d="M4 1.75h5.5L13 5.25v8.5a.5.5 0 0 1-.5.5h-8.5a.5.5 0 0 1-.5-.5V2.25a.5.5 0 0 1 .5-.5Z" />
            <path d="M9.25 1.75v3.75H13M5.75 8.5h4.5M5.75 11h3" />
          </svg>
          Issue
          {issue.unseen && !issue.open && (
            <span className="absolute -top-1 -right-1 size-2 rounded-full bg-blue-500" aria-label="updated" />
          )}
        </button>
      </div>
      <FileTree model={model} className="min-h-0 flex-1 px-2 pt-2" />
    </aside>
  );
}
