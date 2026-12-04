export type QuickPushGitOperation = 'merge' | 'rebase' | 'cherry-pick' | 'revert';

export interface QuickPushChangedFile {
  path: string;
  index: string;
  workingDir: string;
  previousPath?: string;
}

export interface QuickPushPreflightSnapshot {
  directory: string;
  branch: string;
  tracking: string | null;
  ahead: number;
  behind: number;
  unborn: boolean;
  files: QuickPushChangedFile[];
  operation: QuickPushGitOperation | null;
  headInfo: string;
  conflictFiles: string[];
}

export interface QuickPushPreflightReadySnapshot extends QuickPushPreflightSnapshot {
  remotes: string[];
  expectedHead: string | null;
}

export type QuickPushPreflightResult =
  | { kind: 'ready'; snapshot: QuickPushPreflightReadySnapshot }
  | { kind: 'conflict'; snapshot: QuickPushPreflightSnapshot }
  | { kind: 'blocked'; snapshot: QuickPushPreflightSnapshot }
  | { kind: 'merge-pending'; snapshot: QuickPushPreflightSnapshot };

export interface QuickPushCommitPlan {
  files: string[];
  subject: string;
}

export interface QuickPushPushTarget {
  remote: string;
  branch: string;
}

export interface QuickPushCommitSummary {
  changes: number;
  insertions: number;
  deletions: number;
}

export interface QuickPushCommitResult {
  commit: string;
  branch: string;
  summary: QuickPushCommitSummary;
}

export type QuickPushSyncResult =
  | { kind: 'merged'; operationId: string }
  | {
      kind: 'conflict';
      operationId: string;
      conflictFiles: string[];
      headInfo: string;
    }
  | {
      kind: 'reconcile';
      state: 'partial' | 'outcome-unknown';
      operationId: string;
      error?: { code: string; message: string };
    }
  | {
      kind: 'failed';
      operationId: string | null;
      message: string;
    };

export type QuickPushPublishState =
  | 'succeeded'
  | 'failed'
  | 'partial'
  | 'conflicted'
  | 'cancelled'
  | 'outcome-unknown';

export interface QuickPushPublishOutcome {
  state: QuickPushPublishState;
  operationId: string;
  error?: {
    code: string;
    message: string;
  };
}

export type QuickPushConflictChangeKind = 'modified' | 'added' | 'deleted';

export interface QuickPushConflictFileEntry {
  path: string;
  local: QuickPushConflictChangeKind;
  remote: QuickPushConflictChangeKind;
  isBinary: boolean;
  resolved: boolean;
}

export interface QuickPushConflictState {
  operation: QuickPushGitOperation | null;
  sourceBranch: string;
  targetBranch: string;
  headInfo: string;
  files: QuickPushConflictFileEntry[];
}

export interface QuickPushConflictBlock {
  startLine: number;
  endLine: number;
  oursText: string;
  baseText: string;
  theirsText: string;
  oursStartLine: number;
  baseStartLine: number;
  theirsStartLine: number;
}

export interface QuickPushConflictFileDetail {
  path: string;
  isBinary: boolean;
  resultText: string;
  previewText: string;
  baseText: string;
  oursText: string;
  theirsText: string;
  baseExists: boolean;
  oursExists: boolean;
  theirsExists: boolean;
  hasUnmergedStages: boolean;
  blocks: QuickPushConflictBlock[];
}

export type QuickPushConflictResolutionSide = 'ours' | 'theirs' | 'delete' | 'result';

export interface QuickPushSyncInput {
  directory: string;
  localBranch: string;
  remoteBranch: string;
  remoteName: string;
}

export interface QuickPushPublishInput {
  directory: string;
  localBranch: string;
  expectedHead: string;
  target: QuickPushPushTarget;
}

export interface QuickPushCommitInput {
  directory: string;
  subject: string;
  files: string[];
  expectedHead?: string | null;
}

export interface QuickPushCommitPlanInput {
  directory: string;
  changedFiles: string[];
  preferredProviderID?: string;
  preferredModelID?: string;
}

export interface QuickPushPushTargetInput {
  directory: string;
  branch: string;
  tracking: string;
  remotes: string[];
  preferredProviderID?: string;
  preferredModelID?: string;
}

export interface QuickPushAPI {
  preflight(directory: string): Promise<QuickPushPreflightResult>;
  planCommit(input: QuickPushCommitPlanInput): Promise<QuickPushCommitPlan>;
  planPushTarget(input: QuickPushPushTargetInput): Promise<QuickPushPushTarget>;
  commit(input: QuickPushCommitInput): Promise<QuickPushCommitResult>;
  sync(input: QuickPushSyncInput): Promise<QuickPushSyncResult>;
  publish(input: QuickPushPublishInput): Promise<QuickPushPublishOutcome>;
  getConflictState(directory: string): Promise<QuickPushConflictState>;
  getConflictFile(directory: string, path: string): Promise<QuickPushConflictFileDetail>;
  resolveConflict(directory: string, path: string, resolution: { side: QuickPushConflictResolutionSide; content?: string }): Promise<void>;
  revertConflict(directory: string, path: string): Promise<void>;
}
