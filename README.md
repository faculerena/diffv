# diffv

Review your **local** git changes in the browser with the diffshub interface,
then hand your comments to Claude.

It's the [diffshub](https://diffshub.com) viewer (built on Pierre's open-source
[`@pierre/diffs`](https://diffs.com) and [`@pierre/trees`](https://trees.software))
with its input swapped. Instead of a GitHub patch it reads your working tree, and
comments go to disk instead of staying in the browser.

## Setup

```sh
cd ~/repos/diffv
npm install
npm run build     # builds the UI into dist/
ln -sf "$PWD/bin/diffv.js" ~/.local/bin/diffv   # puts `diffv` on your PATH
```

(`npm link` also works when your global npm prefix is user-writable. With the
system prefix `/usr` it needs root, so the symlink is simpler.)

## Use

From inside any git repo or worktree:

```sh
diffv                 # on a feature branch / worktree: the whole branch since it forked
                      #   from main, plus uncommitted + untracked work (like a PR)
                      # on main itself: uncommitted changes vs HEAD
diffv --base <ref>    # the branch against another ref (e.g. a stacked branch's parent)
diffv uncommitted     # only what isn't committed yet, vs HEAD
diffv staged          # index vs HEAD
diffv working         # working tree vs index
diffv HEAD~1          # one commit vs its parent
diffv main feature    # two revisions
diffv --port 5000 --no-open
```

Hover a line and click **+** to comment. Submit with the arrow button, ⇧↵ or ⌘↵.

## Handing comments to Claude

Comments are stored in `$(git rev-parse --git-dir)/diffv/review.json`. That's
inside `.git`, so review state never shows up in the diff you're reviewing. In
a worktree that path is the worktree's own git dir
(`<main>/.git/worktrees/<name>/`), so every worktree has its own review, and
`diffv comments` run inside it only shows that worktree's comments.

```sh
diffv comments          # open comments as markdown: id, file:line, quoted code, text
diffv comments --all    # include resolved
diffv comments --json
diffv resolve <id>      # mark one addressed
diffv reopen <id>
```

Tell Claude something like *"run `diffv comments` and address them, resolving
each with `diffv resolve <id>` when done"*. The browser tab refreshes by itself
as files change. Resolved comments drop out of the view, so what's left is what
still needs work.

## Issue draft

A review can carry one markdown document, such as the issue or PR description
an agent drafted for the change. The **Issue** button in the sidebar opens it in
a floating window over the diff. You can drag it by the title bar, resize it
from the corner, edit it (⌘/Ctrl+S saves), or copy it.

```sh
diffv issue draft.md         # attach (or replace) the draft
diffv issue - <<'EOF'        # …or pipe it in
# Title
…
EOF
diffv issue                  # print the current draft (picks up edits made in the UI)
diffv issue --clear
diffv --issue draft.md       # attach at launch
```

An open page updates live when the draft is replaced. If the window is closed,
the button gets a dot instead. The draft is stored per worktree in
`$GIT_DIR/diffv/issue.md`, next to the comments.

## Layout

```
bin/diffv.js                 CLI (serve / comments / resolve / reopen)
src/server/git.js            local git: targets, patch, file contents (config-proof flags)
src/server/review.js         comment store + markdown for agents
src/server/server.js         express API + SSE live refresh + serves dist/
src/web/localSource.ts       THE swapped input: local patch → CodeView items, loadDiffFiles
src/web/diffshub/            vendored diffshub viewer components (Apache-2.0), lightly adapted
src/web/App.tsx              shell: header, tree, viewer, persistence callbacks
```

`src/web/diffshub/` is vendored from
[pierrecomputer/pierre](https://github.com/pierrecomputer/pierre) `apps/diffshub`
(Apache-2.0). Each file's header notes what was changed.
