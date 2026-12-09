// Vendored verbatim from pierrecomputer/pierre apps/diffshub/lib/classifyCommentLineType.ts (Apache-2.0).
import type { AnnotationSide, FileDiffMetadata } from '@pierre/diffs';

import type { CommentLineType } from './types';

// Classifies a 1-based line number on a given diff side as either an actual
// addition/deletion or an unchanged context line.
export function classifyCommentLineType(
  fileDiff: FileDiffMetadata,
  side: AnnotationSide,
  lineNumber: number
): CommentLineType {
  for (const hunk of fileDiff.hunks) {
    let currentLineNumber = side === 'additions' ? hunk.additionStart : hunk.deletionStart;
    const hunkCount = side === 'additions' ? hunk.additionCount : hunk.deletionCount;
    if (lineNumber < currentLineNumber || lineNumber >= currentLineNumber + hunkCount) {
      continue;
    }
    for (const content of hunk.hunkContent) {
      const blockLength =
        content.type === 'context'
          ? content.lines
          : side === 'additions'
            ? content.additions
            : content.deletions;
      if (blockLength === 0) {
        continue;
      }
      if (lineNumber < currentLineNumber + blockLength) {
        return content.type === 'context' ? 'context' : 'change';
      }
      currentLineNumber += blockLength;
    }
  }
  return 'change';
}
