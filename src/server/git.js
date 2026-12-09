// Local git access for diffv.
//
// Everything shells out to the `git` binary with explicit, config-proof flags
// so a user's personal git config (external diff drivers, color, custom
// prefixes, pager) can't corrupt the patch text the frontend parses.
//
// A "target" describes what we are diffing:
//   base  -> the "old" side (a ref, or null for an empty tree)
//   head  -> the "new" side: a ref, or the sentinel 'WORKTREE' / 'INDEX'
// The working-tree target also surfaces untracked files as additions.

import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const MAX_BUFFER = 256 * 1024 * 1024; // 256MB; big diffs happen

// Flags forced on every diff so output is stable regardless of user config.
const DIFF_HARDENING = [
  '-c', 'core.quotepath=false',
  '-c', 'diff.noprefix=false',
  '-c', 'diff.mnemonicprefix=false',
  '-c', 'diff.external=',
  '-c', 'core.pager=cat',
];

const WORKTREE = 'WORKTREE';
const INDEX = 'INDEX';

/** Run git, resolving with { stdout, stderr, code }. Never rejects on non-zero. */
function git(repoRoot, args, { encoding = 'utf8' } = {}) {
  return new Promise((resolve) => {
    execFile(
      'git',
      args,
      { cwd: repoRoot, maxBuffer: MAX_BUFFER, encoding, windowsHide: true },
      (err, stdout, stderr) => {
        resolve({
          stdout: stdout ?? (encoding === 'buffer' ? Buffer.alloc(0) : ''),
          stderr: stderr ?? '',
          code: err?.code ?? 0,
          failed: Boolean(err) && typeof err.code !== 'number',
        });
      }
    );
  });
}

/** Run git and throw on failure (for commands that must succeed). */
async function gitOrThrow(repoRoot, args, opts) {
  const res = await git(repoRoot, args, opts);
  if (res.code !== 0 && res.code !== 1) {
    // git diff uses exit code 1 to mean "differences found" — not an error.
    throw new Error(`git ${args.join(' ')} failed (code ${res.code}): ${res.stderr.trim()}`);
  }
  return res;
}

/** Locate the repo containing `cwd`. Returns { root, gitDir } or null. */
export async function resolveRepo(cwd) {
  const res = await git(cwd, ['rev-parse', '--show-toplevel', '--absolute-git-dir']);
  if (res.code !== 0) return null;
  const lines = res.stdout.split('\n').filter(Boolean);
  if (lines.length < 2) return null;
  return { root: lines[0], gitDir: lines[1] };
}

/** True if `ref` resolves to something. */
async function refExists(root, ref) {
  const res = await git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  return res.code === 0;
}

async function hasHead(root) {
  return refExists(root, 'HEAD');
}

async function currentBranch(root) {
  const res = await git(root, ['branch', '--show-current']);
  return res.code === 0 ? res.stdout.trim() : '';
}

/**
 * The repo's default branch, as a ref usable for merge-base. Prefers the local
 * branch (worktrees share refs with the main checkout, and branches are usually
 * cut from local main), falling back to the remote-tracking one.
 */
export async function defaultBranch(root) {
  const candidates = [];
  const sym = await git(root, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']);
  if (sym.code === 0 && sym.stdout.trim()) {
    const remoteRef = sym.stdout.trim(); // e.g. origin/main
    candidates.push(remoteRef.replace(/^[^/]+\//, ''), remoteRef);
  }
  candidates.push('main', 'master', 'trunk', 'develop', 'origin/main', 'origin/master');
  for (const ref of candidates) {
    if (await refExists(root, ref)) return ref;
  }
  return null;
}

async function mergeBase(root, a, b) {
  const res = await git(root, ['merge-base', a, b]);
  return res.code === 0 ? res.stdout.trim() : null;
}

/**
 * Pin a target's base to a concrete commit. Branch targets store the ref they
 * fork from (`forkOf`) and resolve the merge-base on every call, so the view
 * stays right after a rebase or a merge from main.
 */
async function concrete(root, target) {
  if (!target.forkOf) return target;
  const base = await mergeBase(root, target.forkOf, 'HEAD');
  return { ...target, base: base ?? target.forkOf };
}

/**
 * Resolve CLI positionals into a diff target.
 *   (none)            -> on a feature branch / worktree: everything since it
 *                        forked from the default branch, incl. uncommitted and
 *                        untracked work (like a PR). On the default branch:
 *                        uncommitted changes vs HEAD.             [default]
 *   uncommitted       -> working tree vs HEAD  (incl. untracked)
 *   working / unstaged-> working tree vs index (incl. untracked)
 *   staged / cached   -> index vs HEAD
 *   <commit>          -> <commit> vs <commit>^
 *   <a> <b>           -> b vs a
 *   <a>..<b>          -> b vs a
 * opts.base forces the branch view against a specific ref.
 */
export async function resolveTarget(root, positionals = [], opts = {}) {
  const head = await hasHead(root);
  const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // git empty tree

  const two = (a, b, label) => ({ kind: 'range', base: a, head: b, label, includeUntracked: false });
  const uncommitted = () => ({
    kind: 'all',
    base: head ? 'HEAD' : emptyTree,
    head: WORKTREE,
    label: head ? 'uncommitted changes (working tree vs HEAD)' : 'all files (no commits yet)',
    includeUntracked: true,
  });
  const branchView = async (forkOf) => {
    const branch = (await currentBranch(root)) || 'HEAD (detached)';
    const base = await mergeBase(root, forkOf, 'HEAD');
    return {
      kind: 'branch',
      forkOf,
      base: base ?? forkOf,
      head: WORKTREE,
      label: `${branch} vs ${forkOf} (incl. uncommitted)`,
      includeUntracked: true,
    };
  };

  if (opts.base) {
    if (!(await refExists(root, opts.base))) throw new Error(`unknown base ref: ${opts.base}`);
    return branchView(opts.base);
  }

  if (positionals.length >= 2) {
    const [a, b] = positionals;
    return two(a, b, `${a} → ${b}`);
  }
  if (positionals.length === 1) {
    const arg = positionals[0];
    if (arg === 'uncommitted') return uncommitted();
    if (arg === 'staged' || arg === 'cached') {
      return { kind: 'staged', base: head ? 'HEAD' : emptyTree, head: INDEX, label: 'staged vs HEAD', includeUntracked: false };
    }
    if (arg === 'working' || arg === 'unstaged') {
      return { kind: 'working', base: INDEX, head: WORKTREE, label: 'working tree vs index', includeUntracked: true };
    }
    if (arg.includes('..')) {
      const [a, b] = arg.split(/\.{2,3}/);
      return two(a || 'HEAD', b || 'HEAD', arg);
    }
    // A single commit/branch/tag: diff it against its first parent.
    const parent = `${arg}^`;
    const base = (await refExists(root, parent)) ? parent : emptyTree;
    return { kind: 'commit', base, head: arg, label: `${arg}`, includeUntracked: false };
  }
  // Default: on a feature branch (the worktree case), show the whole branch;
  // on the default branch itself, show what's uncommitted.
  if (head) {
    const def = await defaultBranch(root);
    const branch = await currentBranch(root);
    const defName = def?.replace(/^[^/]+\//, '');
    if (def && branch !== defName) return branchView(def);
  }
  return uncommitted();
}

// Translate a target's base/head into the ref arguments `git diff` expects.
function diffRevArgs(target) {
  const { base, head } = target;
  if (head === WORKTREE) {
    // worktree vs base. `git diff <base>` already compares worktree to base.
    return [base];
  }
  if (head === INDEX) {
    // index vs base.
    return ['--cached', base];
  }
  // ref vs ref
  return [`${base}`, `${head}`];
}

/** List untracked, non-ignored files relative to repo root. */
async function listUntracked(root) {
  const res = await git(root, ['ls-files', '--others', '--exclude-standard', '-z']);
  return res.stdout.split('\0').filter(Boolean);
}

// Build a synthetic "new file" patch for an untracked file by diffing it
// against /dev/null. Uses --no-index (exit code 1 is normal).
async function untrackedPatch(root, relPath) {
  const res = await git(root, [
    ...DIFF_HARDENING, 'diff', '--no-color', '--no-ext-diff', '--no-index',
    '--src-prefix=a/', '--dst-prefix=b/', '--', '/dev/null', relPath,
  ]);
  // --no-index emits "a//dev/null" / "b/<path>"; normalize the header so the
  // parser sees a clean new-file patch rooted at the repo-relative path.
  return res.stdout
    .replace(/^diff --git a\/\/dev\/null b\/.*$/m, `diff --git a/${relPath} b/${relPath}`)
    .replace(/^--- a\/\/dev\/null$/m, '--- /dev/null')
    .replace(/^\+\+\+ b\/.*$/m, `+++ b/${relPath}`);
}

/** The full unified diff patch for a target (incl. untracked when applicable). */
export async function getPatch(root, target, { context = 3 } = {}) {
  target = await concrete(root, target);
  const res = await gitOrThrow(root, [
    ...DIFF_HARDENING, 'diff', '--no-color', '--no-ext-diff',
    '--src-prefix=a/', '--dst-prefix=b/', '-M', `--unified=${context}`,
    ...diffRevArgs(target),
  ]);
  let patch = res.stdout;
  if (target.includeUntracked) {
    const untracked = await listUntracked(root);
    for (const rel of untracked) {
      patch += await untrackedPatch(root, rel);
    }
  }
  return patch;
}

/** Structured per-file summary for the tree + stats, from --numstat/--name-status. */
export async function getChangedFiles(root, target) {
  target = await concrete(root, target);
  const revs = diffRevArgs(target);
  const nameStatus = await gitOrThrow(root, [
    ...DIFF_HARDENING, 'diff', '--no-color', '--no-ext-diff', '-M',
    '--name-status', '-z', ...revs,
  ]);
  const numstat = await gitOrThrow(root, [
    ...DIFF_HARDENING, 'diff', '--no-color', '--no-ext-diff', '-M',
    '--numstat', '-z', ...revs,
  ]);

  const files = [];
  const byPath = new Map();

  // --name-status -z: records are NUL-separated; a rename/copy is
  // <status>\0<old>\0<new>, everything else is <status>\0<path>.
  const ns = nameStatus.stdout.split('\0');
  for (let i = 0; i < ns.length; ) {
    const code = ns[i];
    if (!code) { i++; continue; }
    const letter = code[0];
    if (letter === 'R' || letter === 'C') {
      const oldPath = ns[i + 1];
      const newPath = ns[i + 2];
      const f = { path: newPath, oldPath, status: letter === 'R' ? 'renamed' : 'copied', additions: 0, deletions: 0, binary: false };
      files.push(f); byPath.set(newPath, f);
      i += 3;
    } else {
      const p = ns[i + 1];
      const status = { A: 'added', M: 'modified', D: 'deleted', T: 'typechange' }[letter] || 'modified';
      const f = { path: p, oldPath: letter === 'D' ? p : undefined, status, additions: 0, deletions: 0, binary: false };
      files.push(f); byPath.set(p, f);
      i += 2;
    }
  }

  // --numstat -z: "<adds>\t<dels>\t<path>\0", but a rename is
  // "<adds>\t<dels>\0<old>\0<new>\0" (the path field is empty, old+new follow).
  const nm = numstat.stdout.split('\0');
  for (let i = 0; i < nm.length; ) {
    const rec = nm[i];
    if (!rec) { i++; continue; }
    const tab = rec.split('\t');
    const adds = tab[0];
    const dels = tab[1];
    let p = tab[2];
    let consumed = 1;
    if (p === '' || p === undefined) {
      // rename form: next two NUL fields are old, new
      p = nm[i + 2];
      consumed = 3;
    }
    const f = byPath.get(p);
    if (f) {
      f.binary = adds === '-' && dels === '-';
      f.additions = f.binary ? 0 : Number(adds) || 0;
      f.deletions = f.binary ? 0 : Number(dels) || 0;
    }
    i += consumed;
  }

  if (target.includeUntracked) {
    for (const rel of await listUntracked(root)) {
      if (byPath.has(rel)) continue;
      let additions = 0;
      let binary = false;
      try {
        const buf = await fs.readFile(path.join(root, rel));
        binary = buf.includes(0);
        additions = binary ? 0 : buf.toString('utf8').split('\n').length;
      } catch { /* unreadable; leave zeros */ }
      const f = { path: rel, status: 'added', additions, deletions: 0, binary, untracked: true };
      files.push(f); byPath.set(rel, f);
    }
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  return files;
}

/**
 * Full old/new contents of one file for the diff component's lazy context
 * expansion (FileDiffContentsLoader). Returns { old, new } where each is a
 * string or null (null = the file does not exist on that side).
 */
export async function getFileContents(root, target, relPath, oldRelPath) {
  target = await concrete(root, target);
  const old = await readSide(root, target.base, oldRelPath || relPath, { worktree: false });
  let next;
  if (target.head === WORKTREE) {
    next = await readWorktree(root, relPath);
  } else if (target.head === INDEX) {
    next = await readSide(root, ':0', relPath, { worktree: false, pathspecRef: true });
  } else {
    next = await readSide(root, target.head, relPath, { worktree: false });
  }
  return { old, new: next };
}

async function readSide(root, ref, relPath, { pathspecRef = false } = {}) {
  if (!ref) return null;
  const spec = pathspecRef ? `${ref}:${relPath}` : `${ref}:${relPath}`;
  const res = await git(root, ['show', spec], { encoding: 'buffer' });
  if (res.code !== 0) return null;
  const buf = res.stdout;
  if (buf.includes(0)) return null; // binary
  return buf.toString('utf8');
}

async function readWorktree(root, relPath) {
  try {
    const buf = await fs.readFile(path.join(root, relPath));
    if (buf.includes(0)) return null;
    return buf.toString('utf8');
  } catch {
    return null;
  }
}

/** The local git user's name, used as the comment author. */
export async function getGitUserName(root) {
  const res = await git(root, ['config', 'user.name']);
  return res.code === 0 ? res.stdout.trim() : '';
}

export { WORKTREE, INDEX };
