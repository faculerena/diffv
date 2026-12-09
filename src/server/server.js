// The diffv HTTP server: serves the built UI and a small local-git API, and
// pushes a Server-Sent-Events "change" whenever the working tree moves so the
// browser can live-refresh the diff during a Claude-edit / re-review loop.

import express from 'express';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import chokidar from 'chokidar';

import {
  getPatch,
  getChangedFiles,
  getFileContents,
  getGitUserName,
  resolveTarget,
} from './git.js';
import {
  loadReview,
  addComment,
  updateComment,
  deleteComment,
  listComments,
} from './review.js';
import { clearIssue, issueDir, loadIssue, saveIssue } from './issue.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../../dist');

// git status letters the file tree understands (see @pierre/trees GitStatusEntry).
function treeStatus(file) {
  if (file.untracked) return 'untracked';
  switch (file.status) {
    case 'added': return 'added';
    case 'deleted': return 'deleted';
    case 'renamed':
    case 'copied': return 'renamed';
    default: return 'modified';
  }
}

export async function createServer({ repo, target, context = 3 }) {
  const app = express();
  const author = (await getGitUserName(repo.root)) || 'you';
  app.use(express.json({ limit: '4mb' }));

  // --- live refresh: watch the working tree, fan out SSE "change" events ---
  const clients = new Set();
  let watcher = null;
  if (target.head === 'WORKTREE' || target.head === 'INDEX') {
    watcher = chokidar.watch(repo.root, {
      ignoreInitial: true,
      ignored: (p) => /(^|[/\\])(\.git|node_modules)([/\\]|$)/.test(p),
      awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 },
    });
    let timer = null;
    const ping = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        for (const res of clients) res.write('event: change\ndata: {}\n\n');
      }, 250);
    };
    watcher.on('all', ping);
  }

  // The issue draft lives in the git dir (which the tree watcher ignores and,
  // for a worktree, isn't even under the root), so watch it on its own. This
  // fires when an agent runs `diffv issue <file>` while the UI is open.
  await fs.mkdir(issueDir(repo.gitDir), { recursive: true });
  const issueWatcher = chokidar.watch(issueDir(repo.gitDir), {
    ignoreInitial: true,
    depth: 0,
    awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 50 },
  });
  issueWatcher.on('all', (_event, p) => {
    if (path.basename(p) !== 'issue.md') return;
    for (const res of clients) res.write('event: issue\ndata: {}\n\n');
  });

  app.get('/api/events', (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.flushHeaders?.();
    res.write('event: hello\ndata: {}\n\n');
    clients.add(res);
    const keepAlive = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(keepAlive);
      clients.delete(res);
    });
  });

  app.get('/api/meta', async (_req, res) => {
    const review = await loadReview(repo.gitDir);
    res.json({
      repo: { root: repo.root, name: path.basename(repo.root) },
      author,
      target: { kind: target.kind, label: target.label, live: target.head === 'WORKTREE' || target.head === 'INDEX' },
      openComments: review.comments.filter((c) => c.status === 'open').length,
      totalComments: review.comments.length,
    });
  });

  app.get('/api/diff', async (_req, res) => {
    try {
      const [patch, files] = await Promise.all([
        getPatch(repo.root, target, { context }),
        getChangedFiles(repo.root, target),
      ]);
      const status = files.map((f) => ({ path: f.path, status: treeStatus(f) }));
      const stats = {
        fileCount: files.length,
        additions: files.reduce((n, f) => n + f.additions, 0),
        deletions: files.reduce((n, f) => n + f.deletions, 0),
      };
      res.json({ target: { kind: target.kind, label: target.label }, patch, files, status, stats });
    } catch (err) {
      res.status(500).json({ error: String(err?.message || err) });
    }
  });

  app.get('/api/file', async (req, res) => {
    const rel = String(req.query.path || '');
    const oldRel = req.query.oldPath ? String(req.query.oldPath) : undefined;
    if (!rel) return res.status(400).json({ error: 'path required' });
    try {
      const { old, new: next } = await getFileContents(repo.root, target, rel, oldRel);
      res.json({ path: rel, oldPath: oldRel, old, new: next });
    } catch (err) {
      res.status(500).json({ error: String(err?.message || err) });
    }
  });

  app.get('/api/issue', async (_req, res) => {
    res.json({ issue: await loadIssue(repo.gitDir) });
  });

  app.put('/api/issue', async (req, res) => {
    const markdown = req.body?.markdown;
    if (typeof markdown !== 'string') return res.status(400).json({ error: 'markdown required' });
    res.json({ issue: await saveIssue(repo.gitDir, markdown, 'edited in diffv') });
  });

  app.delete('/api/issue', async (_req, res) => {
    await clearIssue(repo.gitDir);
    res.json({ ok: true });
  });

  app.get('/api/comments', async (req, res) => {
    const status = req.query.status ? String(req.query.status) : undefined;
    res.json({ comments: await listComments(repo.gitDir, { status: status === 'all' ? undefined : status }) });
  });

  app.post('/api/comments', async (req, res) => {
    try {
      const input = req.body || {};
      // Quote the anchored source lines so the comment survives line drift
      // when the code is edited (Claude and the UI can re-find it).
      if (!Array.isArray(input.anchorLines) && input.path && input.range) {
        try {
          const { old, new: next } = await getFileContents(repo.root, target, input.path, input.oldPath);
          const source = input.side === 'deletions' ? old : next;
          if (source != null) {
            const lines = source.split('\n');
            const start = Math.max(1, Math.min(input.range.start, input.range.end));
            const end = Math.max(input.range.start, input.range.end);
            input.anchorLines = lines.slice(start - 1, end);
          }
        } catch { /* best effort */ }
      }
      res.json(await addComment(repo.gitDir, input));
    } catch (err) {
      res.status(500).json({ error: String(err?.message || err) });
    }
  });

  app.patch('/api/comments/:id', async (req, res) => {
    const c = await updateComment(repo.gitDir, req.params.id, req.body || {});
    if (!c) return res.status(404).json({ error: 'not found' });
    res.json(c);
  });

  app.delete('/api/comments/:id', async (req, res) => {
    const ok = await deleteComment(repo.gitDir, req.params.id);
    if (!ok) return res.status(404).json({ error: 'not found' });
    res.json({ ok: true });
  });

  // --- static UI (built by vite into dist/) ---
  const hasDist = await fs
    .access(path.join(DIST_DIR, 'index.html'))
    .then(() => true)
    .catch(() => false);
  if (hasDist) {
    app.use(express.static(DIST_DIR));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(DIST_DIR, 'index.html')));
  } else {
    app.get('/', (_req, res) =>
      res
        .status(503)
        .type('text/plain')
        .send('diffv UI is not built yet. Run `npm run build` in the diffv project.')
    );
  }

  return {
    app,
    async close() {
      await watcher?.close?.();
      await issueWatcher.close();
      for (const r of clients) r.end();
    },
  };
}

export { resolveTarget };
