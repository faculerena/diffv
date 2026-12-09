import type { Comment, DiffResponse, MetaResponse } from './types';

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json() as Promise<T>;
}

export function getMeta(): Promise<MetaResponse> {
  return fetch('/api/meta').then((r) => json<MetaResponse>(r));
}

export function getDiff(): Promise<DiffResponse> {
  return fetch('/api/diff').then((r) => json<DiffResponse>(r));
}

export function getFile(
  path: string,
  oldPath?: string
): Promise<{ path: string; old: string | null; new: string | null }> {
  const qs = new URLSearchParams({ path });
  if (oldPath) qs.set('oldPath', oldPath);
  return fetch(`/api/file?${qs}`).then((r) => json(r));
}

export function listComments(): Promise<Comment[]> {
  return fetch('/api/comments')
    .then((r) => json<{ comments: Comment[] }>(r))
    .then((d) => d.comments);
}

export function createComment(input: Partial<Comment>): Promise<Comment> {
  return fetch('/api/comments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  }).then((r) => json<Comment>(r));
}

export function patchComment(
  id: string,
  patch: { body?: string; status?: 'open' | 'resolved' }
): Promise<Comment> {
  return fetch(`/api/comments/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  }).then((r) => json<Comment>(r));
}

export function deleteComment(id: string): Promise<void> {
  return fetch(`/api/comments/${id}`, { method: 'DELETE' }).then(() => undefined);
}

export interface IssueDraft {
  markdown: string;
  source: string | null;
  updatedAt: string | null;
}

export function getIssue(): Promise<IssueDraft | null> {
  return fetch('/api/issue')
    .then((r) => json<{ issue: IssueDraft | null }>(r))
    .then((d) => d.issue);
}

export function saveIssue(markdown: string): Promise<IssueDraft | null> {
  return fetch('/api/issue', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ markdown }),
  })
    .then((r) => json<{ issue: IssueDraft | null }>(r))
    .then((d) => d.issue);
}

// Subscribe to the live stream: `change` when the working tree moves, `issue`
// when the issue draft is replaced (e.g. an agent ran `diffv issue <file>`).
export function subscribeEvents(handlers: { change?: () => void; issue?: () => void }): () => void {
  const es = new EventSource('/api/events');
  if (handlers.change) es.addEventListener('change', handlers.change);
  if (handlers.issue) es.addEventListener('issue', handlers.issue);
  return () => es.close();
}
