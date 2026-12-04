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

export type QuickPushPreflightErrorCode =
  | 'DIRECTORY_REQUIRED'
  | 'STATUS_READ_FAILED'
  | 'CONFLICT_CHECK_FAILED'
  | 'OPERATION_CHECK_FAILED'
  | 'REMOTE_READ_FAILED'
  | 'HEAD_READ_FAILED';

export class QuickPushPreflightError extends Error {
  readonly code: QuickPushPreflightErrorCode;

  constructor(code: QuickPushPreflightErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'QuickPushPreflightError';
    this.code = code;
  }
}

export interface QuickPushCommitPlan {
  files: string[];
  subject: string;
}

export interface QuickPushPushTarget {
  remote: string;
  branch: string;
}

export type QuickPushPlannerErrorCode =
  | 'DIFF_READ_FAILED'
  | 'AI_COMMIT_PLAN_FAILED'
  | 'AI_PUSH_TARGET_FAILED'
  | 'INVALID_PUSH_TARGET'
  | 'UNKNOWN_REMOTE'
  | 'UNSAFE_TRUNK_TARGET';

export class QuickPushPlannerError extends Error {
  readonly code: QuickPushPlannerErrorCode;

  constructor(code: QuickPushPlannerErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'QuickPushPlannerError';
    this.code = code;
  }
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

export type QuickPushCommitErrorCode =
  | 'NO_FILES'
  | 'SUBJECT_REQUIRED'
  | 'HEAD_READ_FAILED'
  | 'STALE_HEAD'
  | 'COMMIT_FAILED';

export class QuickPushCommitError extends Error {
  readonly code: QuickPushCommitErrorCode;

  constructor(code: QuickPushCommitErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'QuickPushCommitError';
    this.code = code;
  }
}

export type QuickPushTransportMode = 'managed' | 'system' | 'anonymous';

export interface QuickPushRemoteEndpoint {
  displayUrl: string;
  fingerprint: string;
}

export interface QuickPushPublishAuthority {
  repositoryId: string;
  bindingRevision: number;
  configRevision: string;
  remote: {
    name: string;
    endpoint: QuickPushRemoteEndpoint;
  };
  transportMode: QuickPushTransportMode;
}

export interface QuickPushPublishRequest {
  operation: 'push';
  directory: string;
  repositoryId: string;
  bindingRevision: number;
  configRevision: string;
  remote: {
    name: string;
    endpoint: QuickPushRemoteEndpoint;
  };
  sourceRef: string;
  destinationRef: string;
  transportMode: QuickPushTransportMode;
  configureUpstream: true;
}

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

export type QuickPushPublishErrorCode =
  | 'INVALID_REQUEST'
  | 'STALE_HEAD'
  | 'INVALID_PLAN'
  | 'PLAN_FAILED'
  | 'EXECUTE_FAILED';

export class QuickPushPublishError extends Error {
  readonly code: QuickPushPublishErrorCode;

  constructor(code: QuickPushPublishErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'QuickPushPublishError';
    this.code = code;
  }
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

export interface QuickPushConflictResolution {
  side: QuickPushConflictResolutionSide;
  content?: string;
}

export type QuickPushConflictErrorCode =
  | 'INVALID_PATH'
  | 'CONTENT_TOO_LARGE'
  | 'CONFLICT_MARKERS'
  | 'NOT_CONFLICTED'
  | 'READ_FAILED'
  | 'WRITE_FAILED'
  | 'REVERT_FAILED';

export class QuickPushConflictError extends Error {
  readonly code: QuickPushConflictErrorCode;

  constructor(code: QuickPushConflictErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'QuickPushConflictError';
    this.code = code;
  }
}

export type QuickPushSyncErrorCode =
  | 'INVALID_REQUEST'
  | 'PLAN_FAILED'
  | 'EXECUTE_FAILED'
  | 'MERGE_FAILED'
  | 'CONFLICT_CHECK_FAILED';

export class QuickPushSyncError extends Error {
  readonly code: QuickPushSyncErrorCode;

  constructor(code: QuickPushSyncErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'QuickPushSyncError';
    this.code = code;
  }
}
