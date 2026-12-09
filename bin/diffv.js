#!/usr/bin/env node
// diffv CLI.
//   diffv [target...]     launch the local review UI for your git changes
//   diffv comments        print open review comments as markdown (for Claude)
//   diffv resolve <id>    mark a comment resolved
//   diffv reopen <id>     reopen a resolved comment
//
// Run it from inside the git repository you want to review.

import { Command } from 'commander';
import open from 'open';

import { resolveRepo, resolveTarget } from '../src/server/git.js';
import { createServer } from '../src/server/server.js';
import {
  listComments,
  updateComment,
  formatCommentsMarkdown,
} from '../src/server/review.js';
import { clearIssue, loadIssue, saveIssue } from '../src/server/issue.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';

// Read a markdown draft from a file path, or from stdin when the path is "-".
async function readDraft(file) {
  if (file === '-') {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return { markdown: Buffer.concat(chunks).toString('utf8'), source: 'stdin' };
  }
  const abs = path.resolve(file);
  return { markdown: await fs.readFile(abs, 'utf8'), source: abs };
}

const program = new Command();

async function mustResolveRepo() {
  const repo = await resolveRepo(process.cwd());
  if (!repo) {
    console.error('diffv: not inside a git repository (run it from your project).');
    process.exit(1);
  }
  return repo;
}

function listenWithFallback(app, host, port, tries = 20) {
  return new Promise((resolve, reject) => {
    const attempt = (p, left) => {
      const server = app.listen(p, host);
      server.once('listening', () => resolve({ server, port: p }));
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && left > 0) attempt(p + 1, left - 1);
        else reject(err);
      });
    };
    attempt(port, tries);
  });
}

program
  .name('diffv')
  .description('Review your local git changes in the browser, then let Claude act on your comments.')
  .version('0.1.0');

program
  .command('serve', { isDefault: true })
  .description('launch the review UI (default)')
  .argument(
    '[target...]',
    'what to diff: nothing (feature branch/worktree: whole branch vs main + uncommitted; on main: uncommitted), "uncommitted", "staged", "working", a commit, or two revs'
  )
  .option('-b, --base <ref>', 'show the branch against this ref instead of the default branch')
  .option('-p, --port <number>', 'preferred port', (v) => parseInt(v, 10), 4747)
  .option('-H, --host <host>', 'host to bind', '127.0.0.1')
  .option('--context <lines>', 'diff context lines', (v) => parseInt(v, 10), 3)
  .option('--no-open', 'do not open the browser')
  .option('-i, --issue <file.md>', 'attach an issue draft (markdown) to the review')
  .action(async (targets, opts) => {
    const repo = await mustResolveRepo();
    const target = await resolveTarget(repo.root, targets, opts);
    if (opts.issue) {
      const { markdown, source } = await readDraft(opts.issue);
      await saveIssue(repo.gitDir, markdown, source);
    }
    const { app } = await createServer({ repo, target, context: opts.context });
    const { port } = await listenWithFallback(app, opts.host, opts.port);
    const url = `http://${opts.host}:${port}`;
    console.log(`\n  diffv  ${repo.root}`);
    console.log(`  diff:  ${target.label}`);
    console.log(`  url:   ${url}`);
    console.log(`\n  Leave comments in the browser, then run \`diffv comments\` (or ask Claude to).\n`);
    if (opts.open) open(url).catch(() => {});
  });

program
  .command('comments')
  .description('print review comments as markdown')
  .option('--all', 'include resolved comments')
  .option('--json', 'output raw JSON instead of markdown')
  .action(async (opts) => {
    const repo = await mustResolveRepo();
    const comments = await listComments(repo.gitDir, {});
    if (opts.json) {
      console.log(JSON.stringify(comments, null, 2));
      return;
    }
    let label;
    try {
      label = (await resolveTarget(repo.root, [])).label;
    } catch { /* ignore */ }
    process.stdout.write(
      formatCommentsMarkdown(comments, { target: label, status: opts.all ? 'all' : 'open' })
    );
  });

program
  .command('issue [file]')
  .description('attach an issue draft (markdown file, or - for stdin); with no file, print the current one')
  .option('--clear', 'remove the issue draft')
  .action(async (file, opts) => {
    const repo = await mustResolveRepo();
    if (opts.clear) {
      await clearIssue(repo.gitDir);
      console.log('issue draft cleared');
      return;
    }
    if (!file) {
      const issue = await loadIssue(repo.gitDir);
      if (!issue) {
        console.error('No issue draft. Attach one with `diffv issue <file.md>`.');
        process.exit(1);
      }
      process.stdout.write(issue.markdown.endsWith('\n') ? issue.markdown : issue.markdown + '\n');
      return;
    }
    const { markdown, source } = await readDraft(file);
    if (!markdown.trim()) {
      console.error('diffv: the draft is empty');
      process.exit(1);
    }
    await saveIssue(repo.gitDir, markdown, source);
    console.log(`issue draft attached (${markdown.split('\n').length} lines) — open it from the sidebar in diffv`);
  });

program
  .command('resolve <id>')
  .description('mark a comment resolved')
  .action(async (id) => {
    const repo = await mustResolveRepo();
    const c = await updateComment(repo.gitDir, id, { status: 'resolved' });
    if (!c) { console.error(`diffv: no comment ${id}`); process.exit(1); }
    console.log(`resolved ${id}`);
  });

program
  .command('reopen <id>')
  .description('reopen a resolved comment')
  .action(async (id) => {
    const repo = await mustResolveRepo();
    const c = await updateComment(repo.gitDir, id, { status: 'open' });
    if (!c) { console.error(`diffv: no comment ${id}`); process.exit(1); }
    console.log(`reopened ${id}`);
  });

program.parseAsync().catch((err) => {
  console.error('diffv:', err?.message || err);
  process.exit(1);
});
