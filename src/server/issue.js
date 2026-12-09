// Issue draft: one markdown document attached to the review (e.g. the issue or
// PR description an agent drafted for this change). Stored next to the
// comments in $GIT_DIR/diffv/, so each worktree has its own.

import { promises as fs } from 'node:fs';
import path from 'node:path';

export function issueDir(gitDir) {
  return path.join(gitDir, 'diffv');
}

function issuePath(gitDir) {
  return path.join(issueDir(gitDir), 'issue.md');
}

function metaPath(gitDir) {
  return path.join(issueDir(gitDir), 'issue.json');
}

/** { markdown, source, updatedAt } or null when there is no draft. */
export async function loadIssue(gitDir) {
  let markdown;
  try {
    markdown = await fs.readFile(issuePath(gitDir), 'utf8');
  } catch {
    return null;
  }
  let meta = {};
  try {
    meta = JSON.parse(await fs.readFile(metaPath(gitDir), 'utf8'));
  } catch { /* no metadata */ }
  const stat = await fs.stat(issuePath(gitDir)).catch(() => null);
  return {
    markdown,
    source: meta.source ?? null,
    updatedAt: stat ? stat.mtime.toISOString() : null,
  };
}

/** Save a draft. `source` records where it came from (a file path, 'stdin', 'ui'). */
export async function saveIssue(gitDir, markdown, source) {
  await fs.mkdir(issueDir(gitDir), { recursive: true });
  const tmp = issuePath(gitDir) + '.tmp';
  await fs.writeFile(tmp, markdown);
  await fs.rename(tmp, issuePath(gitDir));
  await fs.writeFile(metaPath(gitDir), JSON.stringify({ source: source ?? null }, null, 2));
  return loadIssue(gitDir);
}

export async function clearIssue(gitDir) {
  await fs.rm(issuePath(gitDir), { force: true });
  await fs.rm(metaPath(gitDir), { force: true });
}
