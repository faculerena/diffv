import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useEffect, useMemo, useRef, useState } from 'react';

import { cn } from './diffshub/lib/cn';
import { IconX } from './diffshub/components/icons';
import type { IssueDraft } from './api';

interface Props {
  issue: IssueDraft | null;
  onClose(): void;
  onSave(markdown: string): Promise<void>;
}

const MIN_W = 360;
const MIN_H = 220;

function timeAgo(iso: string | null): string {
  if (!iso) return '';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

// A floating, draggable, resizable window that shows the review's issue draft
// as rendered markdown, with edit + copy. It floats over the diff so you can
// read the issue while reviewing the code it describes.
export function IssueDraftWindow({ issue, onClose, onSave }: Props) {
  const [pos, setPos] = useState(() => ({
    x: 336,
    y: 64,
    w: Math.min(640, window.innerWidth - 360),
    h: Math.min(Math.round(window.innerHeight * 0.72), window.innerHeight - 96),
  }));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(issue?.markdown ?? '');
  const [staleWhileEditing, setStaleWhileEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const lastSeen = useRef(issue?.markdown ?? '');

  // An agent replaced the draft on disk. Follow it unless the user has
  // unsaved edits, in which case offer to load it instead of clobbering them.
  useEffect(() => {
    const incoming = issue?.markdown ?? '';
    if (incoming === lastSeen.current) return;
    lastSeen.current = incoming;
    if (editing && draft !== incoming) setStaleWhileEditing(true);
    else setDraft(incoming);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issue?.markdown]);

  const html = useMemo(
    () => DOMPurify.sanitize(marked.parse(issue?.markdown ?? '', { gfm: true, async: false }) as string),
    [issue?.markdown]
  );

  const startDrag = (e: React.PointerEvent, mode: 'move' | 'resize') => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = { mx: e.clientX, my: e.clientY, ...pos };
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.mx;
      const dy = ev.clientY - start.my;
      setPos((p) =>
        mode === 'move'
          ? {
              ...p,
              x: Math.min(Math.max(0, start.x + dx), window.innerWidth - 120),
              y: Math.min(Math.max(0, start.y + dy), window.innerHeight - 48),
            }
          : { ...p, w: Math.max(MIN_W, start.w + dx), h: Math.max(MIN_H, start.h + dy) }
      );
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const copy = async () => {
    await navigator.clipboard.writeText(issue?.markdown ?? '');
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const save = async () => {
    lastSeen.current = draft;
    await onSave(draft);
    setEditing(false);
    setStaleWhileEditing(false);
  };

  const toolbarBtn =
    'rounded-md px-2 py-1 text-[12px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50';

  return (
    <div
      role="dialog"
      aria-label="Issue draft"
      className="fixed z-50 flex flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-[0_8px_24px_rgb(0_0_0_/_0.18),0_2px_6px_rgb(0_0_0_/_0.12)]"
      style={{ left: pos.x, top: pos.y, width: pos.w, height: pos.h }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !editing) onClose();
      }}
    >
      <div
        className="flex flex-none cursor-move items-center gap-2 border-b border-border px-3 py-2 select-none"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          startDrag(e, 'move');
        }}
      >
        <span className="text-[13px] font-semibold">Issue draft</span>
        {issue && (
          <span className="truncate text-[11.5px] text-muted-foreground" title={issue.source ?? undefined}>
            {issue.source ? `${issue.source.split('/').pop()} · ` : ''}
            {timeAgo(issue.updatedAt)}
          </span>
        )}
        <span className="flex-1" />
        {issue && !editing && (
          <>
            <button className={toolbarBtn} onClick={copy}>
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              className={toolbarBtn}
              onClick={() => {
                setDraft(issue.markdown);
                setEditing(true);
              }}
            >
              Edit
            </button>
          </>
        )}
        {editing && (
          <>
            <button
              className={toolbarBtn}
              onClick={() => {
                setEditing(false);
                setStaleWhileEditing(false);
                setDraft(issue?.markdown ?? '');
              }}
            >
              Cancel
            </button>
            <button
              className="rounded-md bg-blue-500 px-2.5 py-1 text-[12px] font-medium text-white hover:bg-blue-600"
              onClick={save}
            >
              Save
            </button>
          </>
        )}
        <button
          aria-label="Close issue draft"
          className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={onClose}
        >
          <IconX size={12} />
        </button>
      </div>

      {staleWhileEditing && (
        <div className="flex flex-none items-center gap-2 border-b border-border bg-amber-500/10 px-3 py-1.5 text-[12px]">
          <span>The draft was updated on disk while you were editing.</span>
          <button
            className="font-medium underline"
            onClick={() => {
              setDraft(issue?.markdown ?? '');
              setStaleWhileEditing(false);
            }}
          >
            Load new version
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        {editing ? (
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 's' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                save();
              } else if (e.key === 'Escape') {
                e.stopPropagation();
              }
            }}
            className="block h-full w-full resize-none bg-transparent p-4 font-mono text-[13px] leading-relaxed text-inherit focus:outline-none"
          />
        ) : issue ? (
          <article className="dv-md px-5 py-4" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <div className="p-5 text-[13px] text-muted-foreground">
            <p className="m-0">No issue draft attached to this review yet.</p>
            <p className="mt-3 mb-1">Attach one from the repo or worktree:</p>
            <pre className="m-0 rounded-md bg-muted p-2.5 font-mono text-[12px] text-foreground">
              diffv issue draft.md
            </pre>
            <button
              className={cn(toolbarBtn, 'mt-3 border border-border')}
              onClick={() => {
                setDraft('# ');
                setEditing(true);
              }}
            >
              Write one here
            </button>
          </div>
        )}
      </div>

      <div
        aria-hidden
        className="absolute right-0 bottom-0 size-4 cursor-nwse-resize"
        onPointerDown={(e) => startDrag(e, 'resize')}
        style={{
          background:
            'linear-gradient(135deg, transparent 50%, var(--color-muted-foreground) 50%, var(--color-muted-foreground) 58%, transparent 58%, transparent 70%, var(--color-muted-foreground) 70%, var(--color-muted-foreground) 78%, transparent 78%)',
          opacity: 0.5,
        }}
      />
    </div>
  );
}
