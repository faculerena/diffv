// Review store: the comments a human leaves in the browser, persisted so the
// CLI (`diffv comments`) and Claude can read and act on them.
//
// Stored at $GIT_DIR/diffv/review.json — inside the git dir, NOT the working
// tree, so review state never shows up as an untracked file in the very diff
// being reviewed.

import { promises as fs } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

const VERSION = 1;

function storeDir(gitDir) {
  return path.join(gitDir, 'diffv');
}
function storePath(gitDir) {
  return path.join(storeDir(gitDir), 'review.json');
}

export async function loadReview(gitDir) {
  try {
    const raw = await fs.readFile(storePath(gitDir), 'utf8');
    const data = JSON.parse(raw);
    if (!Array.isArray(data.comments)) data.comments = [];
    return data;
  } catch {
    return { version: VERSION, comments: [] };
  }
}

async function saveReview(gitDir, review) {
  review.version = VERSION;
  await fs.mkdir(storeDir(gitDir), { recursive: true });
  const tmp = storePath(gitDir) + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(review, null, 2));
  await fs.rename(tmp, storePath(gitDir));
}

function newId() {
  return 'c_' + randomBytes(4).toString('hex');
}

/**
 * Add a comment. `input` carries the anchor the UI knows about:
 *   path, side ('additions'|'deletions'), lineNumber, lineType, range,
 *   body, author, anchorLines (the quoted source text for drift re-location).
 */
export async function addComment(gitDir, input) {
  const review = await loadReview(gitDir);
  const now = new Date().toISOString();
  // The UI mints the id (it's the annotation key); accept it if well-formed.
  const id = typeof input.id === 'string' && /^c_[a-z0-9]{4,32}$/.test(input.id) ? input.id : newId();
  review.comments = review.comments.filter((c) => c.id !== id);
  const comment = {
    id,
    path: input.path,
    oldPath: input.oldPath,
    side: input.side ?? 'additions',
    lineNumber: input.lineNumber ?? input.range?.end ?? 0,
    lineType: input.lineType ?? 'change',
    range: input.range,
    anchorLines: input.anchorLines ?? [],
    body: String(input.body ?? '').trim(),
    author: input.author || 'reviewer',
    status: 'open',
    createdAt: now,
    updatedAt: now,
  };
  review.comments.push(comment);
  await saveReview(gitDir, review);
  return comment;
}

export async function updateComment(gitDir, id, patch) {
  const review = await loadReview(gitDir);
  const c = review.comments.find((x) => x.id === id);
  if (!c) return null;
  if (typeof patch.body === 'string') c.body = patch.body.trim();
  if (patch.status === 'open' || patch.status === 'resolved') c.status = patch.status;
  c.updatedAt = new Date().toISOString();
  await saveReview(gitDir, review);
  return c;
}

export async function deleteComment(gitDir, id) {
  const review = await loadReview(gitDir);
  const before = review.comments.length;
  review.comments = review.comments.filter((x) => x.id !== id);
  if (review.comments.length === before) return false;
  await saveReview(gitDir, review);
  return true;
}

export async function listComments(gitDir, { status } = {}) {
  const review = await loadReview(gitDir);
  let comments = review.comments;
  if (status) comments = comments.filter((c) => c.status === status);
  return comments;
}

function sigil(side) {
  return side === 'deletions' ? '-' : '+';
}

/** Render comments as the markdown an agent reads: grouped by file, in order. */
export function formatCommentsMarkdown(comments, { target, status = 'open' } = {}) {
  const shown = comments.filter((c) => (status === 'all' ? true : c.status === status));
  if (shown.length === 0) {
    return `No ${status === 'all' ? '' : status + ' '}diffv comments${target ? ` (target: ${target})` : ''}.\n`;
  }
  const byFile = new Map();
  for (const c of shown) {
    if (!byFile.has(c.path)) byFile.set(c.path, []);
    byFile.get(c.path).push(c);
  }
  const out = [];
  out.push(`# diffv review — ${shown.length} ${status === 'all' ? '' : status + ' '}comment${shown.length === 1 ? '' : 's'}`);
  if (target) out.push(`Target: ${target}`);
  out.push('');
  out.push('Each comment is anchored to a file and line. Address it in the code, then run `diffv resolve <id>` (or resolve it in the UI).');
  out.push('');
  for (const [file, list] of byFile) {
    list.sort((a, b) => (a.lineNumber || 0) - (b.lineNumber || 0));
    out.push(`## ${file}`);
    for (const c of list) {
      const loc = c.lineType === 'context' ? `line ${c.lineNumber}` : `line ${c.lineNumber} (${sigil(c.side)})`;
      out.push('');
      out.push(`### \`${c.id}\` — ${loc}${c.status === 'resolved' ? ' _(resolved)_' : ''}`);
      if (c.anchorLines?.length) {
        out.push('');
        out.push('```');
        for (const line of c.anchorLines) out.push(line);
        out.push('```');
      }
      out.push('');
      out.push(c.body || '_(no text)_');
    }
    out.push('');
  }
  return out.join('\n');
}
