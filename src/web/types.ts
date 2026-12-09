import type { SelectedLineRange, AnnotationSide } from '@pierre/diffs';

export type GitStatus =
  | 'added'
  | 'deleted'
  | 'ignored'
  | 'modified'
  | 'renamed'
  | 'untracked';

export interface DiffFile {
  path: string;
  oldPath?: string;
  status: string;
  additions: number;
  deletions: number;
  binary: boolean;
  untracked?: boolean;
}

export interface MetaResponse {
  repo: { root: string; name: string };
  author: string;
  target: { kind: string; label: string; live: boolean };
  openComments: number;
  totalComments: number;
}

export interface DiffResponse {
  target: { kind: string; label: string };
  patch: string;
  files: DiffFile[];
  status: { path: string; status: GitStatus }[];
  stats: { fileCount: number; additions: number; deletions: number };
}

export interface Comment {
  id: string;
  path: string;
  oldPath?: string;
  side: AnnotationSide;
  lineNumber: number;
  lineType: 'change' | 'context';
  range: SelectedLineRange;
  anchorLines: string[];
  body: string;
  author: string;
  status: 'open' | 'resolved';
  createdAt: string;
  updatedAt: string;
}
