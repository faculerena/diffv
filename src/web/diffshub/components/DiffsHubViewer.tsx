// Vendored from pierrecomputer/pierre apps/diffshub/components/DiffsHubViewer.tsx (Apache-2.0).
// Adaptations for diffv (local review):
//   - draft keys are stable random ids (`c_xxxxxxxx`) so a saved comment's key
//     doubles as its id in the on-disk review store that `diffv comments` reads;
//   - the local git user is passed in as `author`;
//   - theme chrome styles come from CSS variables instead of the theme controller.
import {
  areSelectionsEqual,
  type CodeViewDiffItem,
  type CodeViewItem,
  type CodeViewLineSelection,
  type CodeViewOptions,
  type DiffIndicators,
  type DiffLineAnnotation,
  type FileContents,
  type FileDiffContentsLoader,
  type FileDiffMetadata,
  type LineAnnotation,
  type SelectedLineRange,
  type ThemeTypes,
} from '@pierre/diffs';
import { type CodeViewHandle, useStableCallback } from '@pierre/diffs/react';
import { memo, type RefObject, useMemo, useRef, useState } from 'react';

import { classifyCommentLineType } from '../lib/classifyCommentLineType';
import { cn } from '../lib/cn';
import { CODE_VIEW_CUSTOM_CSS, CODE_VIEW_LAYOUT } from '../lib/constants';
import { isDiffItem, isDraftAnnotation, isDraftMetadata, isSavedAnnotation } from '../lib/guards';
import type {
  CommentMetadata,
  DiffsHubDeletedCommentEvent,
  DiffsHubSavedCommentEvent,
} from '../lib/types';
import { DraftAnnotation } from './DraftAnnotation';
import { ExampleAnnotation } from './ExampleAnnotation';
import { IconChevronSm } from './icons';
import { ThemedCodeView } from './ThemedCodeView';

function newCommentKey(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return 'c_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function getNextItemVersion(item: CodeViewItem<CommentMetadata>): number {
  return typeof item.version === 'number' ? item.version + 1 : 1;
}

function updateViewerDiffItem(
  viewer: CodeViewHandle<CommentMetadata, undefined>,
  itemId: string,
  updateItem: (item: CodeViewDiffItem<CommentMetadata>) => boolean
): CodeViewDiffItem<CommentMetadata> | undefined {
  const item = viewer.getItem(itemId);
  if (item == null || !isDiffItem(item)) {
    return undefined;
  }
  if (!updateItem(item)) {
    return undefined;
  }
  item.version = getNextItemVersion(item);
  return viewer.updateItem(item) ? item : undefined;
}

interface ActiveDraftComment {
  itemId: string;
  key: string;
}

interface DiffsHubViewerProps {
  author: string;
  className?: string;
  diffStyle: 'split' | 'unified';
  onCommentDeleted(comment: DiffsHubDeletedCommentEvent): void;
  onCommentSaved(comment: DiffsHubSavedCommentEvent): void;
  overflow: 'wrap' | 'scroll';
  showBackgrounds: boolean;
  diffIndicators: DiffIndicators;
  lineNumbers: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  themeType: ThemeTypes;
  viewerRef: RefObject<CodeViewHandle<CommentMetadata, undefined> | null>;
  initialItems: CodeViewItem<CommentMetadata>[];
  loadDiffFiles?: FileDiffContentsLoader;
  onLineLinkChange?(selection: CodeViewLineSelection | null): void;
  onViewerReady?(): void;
}

export const DiffsHubViewer = memo(function DiffsHubViewer({
  author,
  className,
  diffStyle,
  onCommentDeleted,
  onCommentSaved,
  overflow,
  showBackgrounds,
  diffIndicators,
  lineNumbers,
  scrollRef,
  themeType,
  viewerRef,
  initialItems,
  loadDiffFiles,
  onLineLinkChange = () => {},
  onViewerReady = () => {},
}: DiffsHubViewerProps) {
  const activeDraftRef = useRef<ActiveDraftComment | null>(null);
  const [selectedLines, setSelectedLines] = useState<CodeViewLineSelection | null>(null);

  const handleSetSelection = useStableCallback((selection: CodeViewLineSelection | null) => {
    setSelectedLines(selection);
  });

  const handleToggleCommentSelection = useStableCallback((selection: CodeViewLineSelection) => {
    setSelectedLines((prev) =>
      prev?.id === selection.id && areSelectionsEqual(prev.range, selection.range) ? null : selection
    );
  });

  const handleLineSelectionEnd = useStableCallback(
    (range: SelectedLineRange | null, item: CodeViewItem<CommentMetadata>) => {
      if (range == null || item.type !== 'diff') {
        onLineLinkChange(null);
      } else {
        onLineLinkChange({ id: item.id, range });
      }
    }
  );

  const handleViewerRef = useStableCallback(
    (viewer: CodeViewHandle<CommentMetadata, undefined> | null) => {
      viewerRef.current = viewer;
      if (viewer != null) {
        onViewerReady();
      }
    }
  );

  const handleCreateDraftComment = useStableCallback((range: SelectedLineRange, itemId: string) => {
    const side = range.endSide ?? range.side;
    if (side == null) {
      return;
    }

    const lineNumber = range.end;
    const commentKey = newCommentKey();
    const { current: viewer } = viewerRef;
    if (viewer == null) {
      return;
    }

    const draftAnnotation: DiffLineAnnotation<CommentMetadata> = {
      side,
      lineNumber,
      metadata: { kind: 'draft', key: commentKey, message: '', range },
    };

    const { current: activeDraft } = activeDraftRef;
    if (activeDraft != null && activeDraft.itemId !== itemId) {
      updateViewerDiffItem(viewer, activeDraft.itemId, (item) => {
        if (item.annotations == null) {
          return false;
        }
        const nextAnnotations = item.annotations.filter(
          (annotation) => annotation.metadata.key !== activeDraft.key
        );
        if (nextAnnotations.length === item.annotations.length) {
          return false;
        }
        item.annotations = nextAnnotations;
        return true;
      });
    }

    const updatedItem = updateViewerDiffItem(viewer, itemId, (item) => {
      const nonDraftAnnotations = (item.annotations ?? []).filter(
        (annotation) => !isDraftMetadata(annotation.metadata)
      );
      item.annotations = [...nonDraftAnnotations, draftAnnotation];
      return true;
    });

    if (updatedItem != null) {
      activeDraftRef.current = { itemId, key: commentKey };
    }
  });

  const handleRemoveComment = useStableCallback((itemId: string, key: string) => {
    const { current: viewer } = viewerRef;
    if (viewer == null) {
      return;
    }
    const item = viewer.getItem(itemId);
    const removedAnnotation =
      item != null && isDiffItem(item)
        ? item.annotations?.find((annotation) => annotation.metadata.key === key)
        : undefined;

    updateViewerDiffItem(viewer, itemId, (item) => {
      if (item.annotations == null) {
        return false;
      }
      const nextAnnotations = item.annotations.filter((annotation) => annotation.metadata.key !== key);
      if (nextAnnotations.length === item.annotations.length) {
        return false;
      }
      item.annotations = nextAnnotations;
      return true;
    });

    const { current: activeDraft } = activeDraftRef;
    if (activeDraft?.itemId === itemId && activeDraft.key === key) {
      activeDraftRef.current = null;
    }

    setSelectedLines(null);
    onLineLinkChange(null);
    if (removedAnnotation != null && isSavedAnnotation(removedAnnotation)) {
      onCommentDeleted({ itemId, key });
    }
  });

  const handleSaveDraftComment = useStableCallback(
    (itemId: string, key: string, message: string, author: string) => {
      const trimmedMessage = message.trim();
      const { current: viewer } = viewerRef;
      if (trimmedMessage.length === 0 || viewer == null) {
        return;
      }

      const item = viewer.getItem(itemId);
      if (item == null || !isDiffItem(item)) {
        return;
      }

      const draftAnnotation = item?.annotations?.find((annotation) => annotation.metadata.key === key);
      if (draftAnnotation == null || !isDraftAnnotation(draftAnnotation)) {
        return;
      }

      const updatedItem = updateViewerDiffItem(viewer, itemId, (item) => {
        if (item.annotations == null) {
          return false;
        }
        const nextAnnotations: DiffLineAnnotation<CommentMetadata>[] = item.annotations.map(
          (annotation) => {
            if (annotation.metadata.key !== key || !isDraftAnnotation(annotation)) {
              return annotation;
            }
            return {
              ...annotation,
              metadata: {
                kind: 'saved',
                key,
                author,
                message: trimmedMessage,
                range: annotation.metadata.range,
              },
            };
          }
        );

        let didChange = false;
        for (let index = 0; index < nextAnnotations.length; index++) {
          if (nextAnnotations[index] !== item.annotations[index]) {
            didChange = true;
            break;
          }
        }
        if (!didChange) {
          return false;
        }
        item.annotations = nextAnnotations;
        return true;
      });

      if (updatedItem == null) {
        return;
      }

      const { current: activeDraft } = activeDraftRef;
      if (activeDraft?.itemId === itemId && activeDraft.key === key) {
        activeDraftRef.current = null;
      }

      setSelectedLines(null);
      onLineLinkChange(null);
      onCommentSaved({
        author,
        itemId,
        key,
        lineNumber: draftAnnotation.lineNumber,
        lineType: classifyCommentLineType(item.fileDiff, draftAnnotation.side, draftAnnotation.lineNumber),
        message: trimmedMessage,
        range: draftAnnotation.metadata.range,
        side: draftAnnotation.side,
      });
    }
  );

  const handleToggleItemCollapsed = useStableCallback((itemId: string) => {
    const { current: viewerHandle } = viewerRef;
    const viewer = viewerHandle?.getInstance();
    const item = viewerHandle?.getItem(itemId);
    if (viewerHandle == null || viewer == null || item == null) {
      return;
    }
    // If the top of the item is before the scrollTop, keep the collapsed file
    // in view and anchored on the next render.
    const itemTop = viewer.getTopForItem(itemId);
    item.collapsed = item.collapsed !== true;
    item.version = getNextItemVersion(item);
    if (!viewerHandle.updateItem(item)) {
      return;
    }
    if (itemTop != null && itemTop < viewer.getScrollTop()) {
      viewer.scrollTo({ type: 'item', id: item.id, align: 'start' });
    }
  });

  const renderCommentAnnotation = useStableCallback(
    (
      annotation: DiffLineAnnotation<CommentMetadata> | LineAnnotation<CommentMetadata>,
      _fileOrDiff: FileContents | FileDiffMetadata,
      item: CodeViewItem<CommentMetadata>
    ) => {
      if (!('side' in annotation) || item.type !== 'diff') {
        return null;
      }
      if (isDraftAnnotation(annotation)) {
        return (
          <DraftAnnotation
            annotation={annotation}
            author={author}
            itemId={item.id}
            onCancel={handleRemoveComment}
            onSave={handleSaveDraftComment}
          />
        );
      }
      if (!isSavedAnnotation(annotation)) {
        return null;
      }
      return (
        <ExampleAnnotation
          annotation={annotation}
          itemId={item.id}
          onDelete={handleRemoveComment}
          onToggleSelection={handleToggleCommentSelection}
        />
      );
    }
  );

  const renderHeaderPrefix = useStableCallback((item: CodeViewItem<CommentMetadata>) => {
    if (item.type !== 'diff') {
      return null;
    }
    return (
      <CollapseDiffButton
        disabled={item.fileDiff.splitLineCount === 0 && item.fileDiff.unifiedLineCount === 0}
        collapsed={item.collapsed}
        onToggle={() => handleToggleItemCollapsed(item.id)}
      />
    );
  });

  const options: CodeViewOptions<CommentMetadata, undefined> = useMemoOptions({
    themeType,
    diffStyle,
    diffIndicators,
    overflow,
    loadDiffFiles,
    showBackgrounds,
    lineNumbers,
    handleCreateDraftComment,
    handleLineSelectionEnd,
  });

  return (
    <ThemedCodeView<CommentMetadata>
      ref={handleViewerRef}
      containerRef={scrollRef}
      initialItems={initialItems}
      className={cn(
        className,
        'cv-scrollbar relative h-full min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-clip overscroll-contain w-full [contain:strict] [overflow-anchor:none] [will-change:scroll-position] [&_diffs-container]:overflow-clip [&_diffs-container]:[contain:layout_paint_style] [&_diffs-container]:shadow-[0_-1px_0_var(--diffshub-diff-separator,var(--color-border)),0_1px_0_var(--diffshub-diff-separator,var(--color-border))]'
      )}
      options={options}
      selectedLines={selectedLines}
      onSelectedLinesChange={handleSetSelection}
      renderAnnotation={renderCommentAnnotation}
      renderHeaderPrefix={renderHeaderPrefix}
    />
  );
});

// diffshub builds this inside a useMemo; pulled into a hook so the dependency
// list stays identical to theirs.
function useMemoOptions(p: {
  themeType: ThemeTypes;
  diffStyle: 'split' | 'unified';
  diffIndicators: DiffIndicators;
  overflow: 'wrap' | 'scroll';
  loadDiffFiles?: FileDiffContentsLoader;
  showBackgrounds: boolean;
  lineNumbers: boolean;
  handleCreateDraftComment: (range: SelectedLineRange, itemId: string) => void;
  handleLineSelectionEnd: (range: SelectedLineRange | null, item: CodeViewItem<CommentMetadata>) => void;
}): CodeViewOptions<CommentMetadata, undefined> {
  const {
    themeType, diffStyle, diffIndicators, overflow, loadDiffFiles,
    showBackgrounds, lineNumbers, handleCreateDraftComment, handleLineSelectionEnd,
  } = p;
  return useMemo(
    () =>
      ({
        layout: CODE_VIEW_LAYOUT,
        themeType,
        diffStyle,
        diffIndicators,
        overflow,
        loadDiffFiles,
        disableBackground: !showBackgrounds,
        disableLineNumbers: !lineNumbers,
        lineHoverHighlight: 'number',
        enableLineSelection: true,
        enableGutterUtility: true,
        stickyHeaders: true,
        unsafeCSS: CODE_VIEW_CUSTOM_CSS,
        onGutterUtilityClick(range, context) {
          if (context.item.type !== 'diff') {
            return;
          }
          handleCreateDraftComment(range, context.item.id);
        },
        onLineSelectionEnd(range, context) {
          handleLineSelectionEnd(range, context.item);
        },
      }) satisfies CodeViewOptions<CommentMetadata, undefined>,
    [
      diffIndicators, diffStyle, handleCreateDraftComment, handleLineSelectionEnd,
      lineNumbers, loadDiffFiles, overflow, showBackgrounds, themeType,
    ]
  );
}

interface CollapseDiffButtonProps {
  disabled?: boolean;
  collapsed?: boolean;
  onToggle(): void;
}

function CollapseDiffButton({ disabled = false, collapsed = false, onToggle }: CollapseDiffButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-expanded={!disabled && !collapsed}
      aria-hidden={disabled}
      aria-label={disabled ? undefined : collapsed ? 'Expand diff' : 'Collapse diff'}
      className="text-muted-foreground hover:bg-muted hover:text-foreground ml-[-8px] inline-flex size-6 cursor-pointer items-center justify-center rounded-md transition disabled:pointer-events-none disabled:opacity-50"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      }}
    >
      <IconChevronSm
        aria-hidden="true"
        className={cn('size-4 transition-transform', (disabled || collapsed) && '-rotate-90')}
      />
    </button>
  );
}
