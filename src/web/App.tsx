import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CodeViewHandle } from '@pierre/diffs/react';

import { DiffsHubViewer } from './diffshub/components/DiffsHubViewer';
import type {
  CommentMetadata,
  DiffsHubDeletedCommentEvent,
  DiffsHubSavedCommentEvent,
} from './diffshub/lib/types';
import { FileTreeSidebar } from './FileTreeSidebar';
import { IssueDraftWindow } from './IssueDraftWindow';
import { buildItems, loadDiffFiles } from './localSource';
import * as api from './api';
import type { Comment, DiffResponse, MetaResponse } from './types';

type Handle = CodeViewHandle<CommentMetadata, undefined>;

function initialTheme(): 'light' | 'dark' {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function App() {
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [diff, setDiff] = useState<DiffResponse | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [diffStyle, setDiffStyle] = useState<'split' | 'unified'>('split');
  const [themeType, setThemeType] = useState<'light' | 'dark'>(initialTheme);
  const [viewerKey, setViewerKey] = useState(0);
  const [issue, setIssue] = useState<api.IssueDraft | null>(null);
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueUnseen, setIssueUnseen] = useState(false);
  const issueOpenRef = useRef(false);
  issueOpenRef.current = issueOpen;

  const viewerRef = useRef<Handle | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const patchRef = useRef<string | null>(null);
  // Comments as they were when the viewer last mounted; the viewer owns
  // annotation state after mount, so later comment changes must not rebuild it.
  const [seedComments, setSeedComments] = useState<Comment[]>([]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', themeType === 'dark');
    document.documentElement.style.colorScheme = themeType;
  }, [themeType]);

  const refreshMeta = useCallback(async () => {
    const [c, m] = await Promise.all([api.listComments(), api.getMeta()]);
    setComments(c);
    setMeta(m);
  }, []);

  const load = useCallback(async () => {
    try {
      const [m, d, c] = await Promise.all([api.getMeta(), api.getDiff(), api.listComments()]);
      setMeta(m);
      setComments(c);
      setDiff(d);
      if (d.patch !== patchRef.current) {
        // Only remount the viewer when the diff itself changed (e.g. Claude
        // edited a file) so drafts and scroll survive idle refreshes.
        patchRef.current = d.patch;
        setSeedComments(c);
        setViewerKey((k) => k + 1);
      }
      setError(null);
    } catch (err) {
      setError(String((err as Error)?.message || err));
    }
  }, []);

  const loadIssue = useCallback(async (fromEvent: boolean) => {
    try {
      const next = await api.getIssue();
      setIssue((prev) => {
        // A fresh draft arriving while the window is closed gets a dot.
        if (fromEvent && next && next.markdown !== prev?.markdown && !issueOpenRef.current) {
          setIssueUnseen(true);
        }
        return next;
      });
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    load();
    loadIssue(false);
    return api.subscribeEvents({ change: () => load(), issue: () => loadIssue(true) });
  }, [load, loadIssue]);

  const toggleIssue = useCallback(() => {
    setIssueOpen((open) => !open);
    setIssueUnseen(false);
  }, []);

  const saveIssue = useCallback(async (markdown: string) => {
    setIssue(await api.saveIssue(markdown));
  }, []);

  const initialItems = useMemo(
    () => (diff ? buildItems(diff.patch, seedComments) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewerKey]
  );

  const handleCommentSaved = useCallback(
    async (event: DiffsHubSavedCommentEvent) => {
      await api.createComment({
        id: event.key,
        path: event.itemId,
        side: event.side,
        lineNumber: event.lineNumber,
        lineType: event.lineType,
        range: event.range,
        body: event.message,
        author: event.author,
      });
      refreshMeta();
    },
    [refreshMeta]
  );

  const handleCommentDeleted = useCallback(
    async (event: DiffsHubDeletedCommentEvent) => {
      await api.deleteComment(event.key);
      refreshMeta();
    },
    [refreshMeta]
  );

  const handleSelectItem = useCallback((path: string) => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const item = viewer.getItem(path);
    if (item?.collapsed) {
      item.collapsed = false;
      item.version = typeof item.version === 'number' ? item.version + 1 : 1;
      viewer.updateItem(item);
    }
    viewer.scrollTo({ type: 'item', id: path, align: 'start', behavior: 'smooth' });
  }, []);

  const openCount = comments.filter((c) => c.status === 'open').length;

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex h-13 flex-none items-center justify-between gap-4 border-b border-border px-4">
        <div className="flex min-w-0 items-baseline gap-3">
          <span className="text-[16px] font-bold tracking-tight">diffv</span>
          {meta && <span className="font-semibold">{meta.repo.name}</span>}
          {diff && (
            <span className="truncate text-[12.5px] text-muted-foreground">{diff.target.label}</span>
          )}
        </div>
        <div className="flex flex-none items-center gap-3">
          <div className="inline-flex overflow-hidden rounded-md border border-border text-[12.5px]">
            {(['split', 'unified'] as const).map((s) => (
              <button
                key={s}
                className={
                  diffStyle === s
                    ? 'bg-primary px-3 py-1 text-primary-foreground'
                    : 'px-3 py-1 text-muted-foreground hover:text-foreground'
                }
                onClick={() => setDiffStyle(s)}
              >
                {s === 'split' ? 'Split' : 'Unified'}
              </button>
            ))}
          </div>
          <button
            className="rounded-md border border-border px-2.5 py-1 text-[12.5px] text-muted-foreground hover:text-foreground"
            title="Toggle theme"
            onClick={() => setThemeType((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            {themeType === 'dark' ? 'Dark' : 'Light'}
          </button>
          <span
            className="rounded-full border border-border px-2.5 py-1 text-[12.5px] text-muted-foreground"
            title="Run `diffv comments` (or ask Claude) to act on these"
          >
            {openCount} open comment{openCount === 1 ? '' : 's'}
          </span>
        </div>
      </header>

      {error && <div className="p-8 text-center text-red-500">Error: {error}</div>}

      {diff && diff.files.length > 0 ? (
        <div className="flex min-h-0 flex-1">
          <FileTreeSidebar
            key={`tree-${viewerKey}`}
            diff={diff}
            onSelectItem={handleSelectItem}
            issue={{ exists: issue != null, unseen: issueUnseen, open: issueOpen, onToggle: toggleIssue }}
          />
          <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
            <DiffsHubViewer
              key={`viewer-${viewerKey}`}
              author={meta?.author ?? 'you'}
              diffStyle={diffStyle}
              overflow="scroll"
              showBackgrounds
              diffIndicators="bars"
              lineNumbers
              themeType={themeType}
              scrollRef={scrollRef}
              viewerRef={viewerRef}
              initialItems={initialItems}
              loadDiffFiles={loadDiffFiles}
              onCommentSaved={handleCommentSaved}
              onCommentDeleted={handleCommentDeleted}
            />
          </main>
        </div>
      ) : (
        <div className="p-8 text-center text-muted-foreground">
          {diff ? 'No changes to review.' : 'Loading…'}
        </div>
      )}

      {issueOpen && (
        <IssueDraftWindow issue={issue} onClose={() => setIssueOpen(false)} onSave={saveIssue} />
      )}
    </div>
  );
}
