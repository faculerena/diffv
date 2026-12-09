// Vendored from pierrecomputer/pierre apps/diffshub/lib/types.ts (Apache-2.0).
// Adapted: `author` is a plain string (diffshub uses random avatar personas).
import type { AnnotationSide, SelectedLineRange } from '@pierre/diffs';

export interface SavedCommentMetadata {
  kind: 'saved';
  key: string;
  author: string;
  message: string;
  range: SelectedLineRange;
}

export interface DraftCommentMetadata {
  kind: 'draft';
  key: string;
  message: string;
  range: SelectedLineRange;
}

export type CommentMetadata = SavedCommentMetadata | DraftCommentMetadata;

// Whether the line the comment is anchored to is a real addition/deletion or
// an unchanged context line shown in the diff.
export type CommentLineType = 'change' | 'context';

export interface DiffsHubSavedCommentEvent {
  author: string;
  itemId: string;
  key: string;
  lineNumber: number;
  lineType: CommentLineType;
  message: string;
  range: SelectedLineRange;
  side: AnnotationSide;
}

export interface DiffsHubDeletedCommentEvent {
  itemId: string;
  key: string;
}
