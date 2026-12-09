// The local input for the vendored diffshub viewer.
//
// diffshub builds its CodeView items from a GitHub patch (usePatchLoader) and
// loads full file contents from GitHub for context expansion
// (useGitHubDiffFileLoader). diffv swaps only that input: the patch and file
// contents come from the local diffv server, and saved comments from the
// on-disk review store are seeded back in as annotations.
import {
  parsePatchFiles,
  type CodeViewDiffItem,
  type DiffLineAnnotation,
  type FileDiffContentsLoader,
} from '@pierre/diffs';

import * as api from './api';
import type { CommentMetadata } from './diffshub/lib/types';
import type { Comment } from './types';

// parsePatchFiles derives highlight-cache keys from prefix + file position
// only, so the prefix must change whenever the patch does (diffshub uses the
// patch URL); otherwise an edited file reuses the previous diff's tokens.
function patchHash(patch: string): string {
  let h = 5381;
  for (let i = 0; i < patch.length; i++) h = ((h << 5) + h + patch.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}-${patch.length.toString(36)}`;
}

export function buildItems(patch: string, comments: Comment[]): CodeViewDiffItem<CommentMetadata>[] {
  const open = comments.filter((c) => c.status === 'open');
  const items: CodeViewDiffItem<CommentMetadata>[] = [];
  const seen = new Set<string>();
  for (const parsed of parsePatchFiles(patch, { cacheKeyPrefix: `diffv-${patchHash(patch)}` })) {
    for (const fileDiff of parsed.files) {
      // itemId === file path: matches the file-tree node and comment.path.
      let id = fileDiff.name;
      for (let n = 1; seen.has(id); n++) id = `${fileDiff.name}-${n}`;
      seen.add(id);
      const annotations: DiffLineAnnotation<CommentMetadata>[] = open
        .filter((c) => c.path === fileDiff.name)
        .map((c) => ({
          side: c.side,
          lineNumber: c.lineNumber,
          metadata: { kind: 'saved', key: c.id, author: c.author, message: c.body, range: c.range },
        }));
      items.push({ id, type: 'diff', fileDiff, annotations, version: 0 });
    }
  }
  return items;
}

// Full old/new contents so the viewer can expand unchanged regions.
export const loadDiffFiles: FileDiffContentsLoader = async (fileDiff) => {
  const file = await api.getFile(fileDiff.name, fileDiff.prevName);
  const newFile = file.new != null ? { name: fileDiff.name, contents: file.new } : null;
  const oldFile =
    file.old != null ? { name: fileDiff.prevName ?? fileDiff.name, contents: file.old } : null;
  // A pure rename (and a new file) must report oldFile:null; a deletion newFile:null.
  if (fileDiff.type === 'rename-pure' || fileDiff.type === 'new') return { oldFile: null, newFile } as any;
  if (fileDiff.type === 'deleted') return { oldFile, newFile: null } as any;
  return { oldFile, newFile } as any;
};
