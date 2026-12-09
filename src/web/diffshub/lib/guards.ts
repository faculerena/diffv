// Vendored from pierrecomputer/pierre apps/diffshub/lib/{isDiffItem,isDraftMetadata,
// isDraftAnnotation,isSavedAnnotation}.ts (Apache-2.0), merged into one module.
import type { CodeViewDiffItem, CodeViewItem, DiffLineAnnotation } from '@pierre/diffs';

import type { CommentMetadata, DraftCommentMetadata, SavedCommentMetadata } from './types';

export function isDiffItem(
  item: CodeViewItem<CommentMetadata>
): item is CodeViewDiffItem<CommentMetadata> {
  return item.type === 'diff';
}

export function isDraftMetadata(metadata: CommentMetadata): metadata is DraftCommentMetadata {
  return metadata.kind === 'draft';
}

export function isDraftAnnotation(
  annotation: DiffLineAnnotation<CommentMetadata>
): annotation is DiffLineAnnotation<DraftCommentMetadata> {
  return isDraftMetadata(annotation.metadata);
}

export function isSavedAnnotation(
  annotation: DiffLineAnnotation<CommentMetadata>
): annotation is DiffLineAnnotation<SavedCommentMetadata> {
  return annotation.metadata.kind === 'saved';
}
