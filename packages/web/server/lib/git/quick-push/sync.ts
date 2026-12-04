import { runGitCommand, withGitIndexMutationQueue } from '../service.js';
import {
  readQuickPushConflictFiles,
  readQuickPushOperation,
  type QuickPushOperationSnapshot,
} from './conflicts.js';
import { QuickPushSyncError, type QuickPushPublishAuthority } from './types.js';
import type { QuickPushPublishTerminal } from './publish.js';

export interface QuickPushFetchRequest {
  operation: 'fetch';
  fetchScope: 'ref';
  directory: string;
  repositoryId: string;
  bindingRevision: number;
  configRevision: string;
  remote: {
    name: string;
    endpoint: {
      displayUrl: string;
      fingerprint: string;
    };
  };
  sourceRef: string;
  destinationRef: string;
  transportMode: QuickPushPublishAuthority['transportMode'];
}

export interface QuickPushSyncPlan {
  operationId: string;
}

export interface QuickPushMergeResult {
  success: boolean;
  exitCode: number | null;
  message: string;
}

export interface QuickPushSyncDeps {
  plan: (request: QuickPushFetchRequest) => Promise<QuickPushSyncPlan>;
  execute: (operationId: string) => Promise<QuickPushPublishTerminal>;
  mergeRef?: (directory: string, ref: string) => Promise<QuickPushMergeResult>;
  readConflictFiles?: (directory: string) => Promise<string[]>;
  readOperation?: (directory: string) => Promise<QuickPushOperationSnapshot>;
}

export interface QuickPushSyncInput {
  directory: string;
  localBranch: string;
  remoteBranch: string;
  authority: QuickPushPublishAuthority;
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

const defaultMergeRef = async (directory: string, ref: string): Promise<QuickPushMergeResult> => (
  withGitIndexMutationQueue(directory, async () => {
    const result = await runGitCommand(directory, ['merge', '--no-edit', ref]);
    return {
      success: result.success,
      exitCode: result.exitCode,
      message: result.message || result.stderr || '',
    };
  })
);

const buildFetchRequest = (
  input: QuickPushSyncInput,
  sourceRef: string,
  destinationRef: string,
): QuickPushFetchRequest => ({
  operation: 'fetch',
  fetchScope: 'ref',
  directory: input.directory,
  repositoryId: input.authority.repositoryId,
  bindingRevision: input.authority.bindingRevision,
  configRevision: input.authority.configRevision,
  remote: {
    name: input.authority.remote.name,
    endpoint: {
      displayUrl: input.authority.remote.endpoint.displayUrl,
      fingerprint: input.authority.remote.endpoint.fingerprint,
    },
  },
  sourceRef,
  destinationRef,
  transportMode: input.authority.transportMode,
});

const terminalError = (terminal: QuickPushPublishTerminal): { code: string; message: string } | undefined => (
  terminal.error ? { code: terminal.error.code ?? '', message: terminal.error.message ?? '' } : undefined
);

const isReconcileState = (state: string): state is 'partial' | 'outcome-unknown' => (
  state === 'partial' || state === 'outcome-unknown'
);

export const runQuickPushSync = async (
  input: QuickPushSyncInput,
  deps: QuickPushSyncDeps,
): Promise<QuickPushSyncResult> => {
  const localBranch = input.localBranch.trim();
  const remoteBranch = input.remoteBranch.trim();
  if (!localBranch || localBranch === 'HEAD' || !remoteBranch) {
    throw new QuickPushSyncError('INVALID_REQUEST', 'A local branch and a remote branch are required');
  }

  const remoteName = input.authority.remote.name;
  const sourceRef = `refs/heads/${remoteBranch}`;
  const destinationRef = `refs/remotes/${remoteName}/${remoteBranch}`;
  const request = buildFetchRequest(input, sourceRef, destinationRef);

  let plan: QuickPushSyncPlan;
  try {
    plan = await deps.plan(request);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new QuickPushSyncError('PLAN_FAILED', `Quick push sync planning failed: ${detail}`, { cause: error });
  }

  let terminal: QuickPushPublishTerminal;
  try {
    terminal = await deps.execute(plan.operationId);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new QuickPushSyncError('EXECUTE_FAILED', `Quick push sync execution failed: ${detail}`, { cause: error });
  }

  if (isReconcileState(terminal.state)) {
    const error = terminalError(terminal);
    return error
      ? { kind: 'reconcile', state: terminal.state, operationId: plan.operationId, error }
      : { kind: 'reconcile', state: terminal.state, operationId: plan.operationId };
  }

  if (terminal.state !== 'succeeded') {
    return {
      kind: 'failed',
      operationId: plan.operationId,
      message: (terminal.error?.message ?? '').trim() || `Fetch ended in state ${terminal.state}`,
    };
  }

  const mergeRef = deps.mergeRef ?? defaultMergeRef;
  const readConflictFiles = deps.readConflictFiles ?? readQuickPushConflictFiles;
  const readOperation = deps.readOperation ?? readQuickPushOperation;

  let merged: QuickPushMergeResult;
  try {
    merged = await mergeRef(input.directory, destinationRef);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new QuickPushSyncError('MERGE_FAILED', `Quick push merge failed: ${detail}`, { cause: error });
  }

  if (merged.success) {
    return { kind: 'merged', operationId: plan.operationId };
  }

  let conflictFiles: string[];
  try {
    conflictFiles = await readConflictFiles(input.directory);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new QuickPushSyncError('CONFLICT_CHECK_FAILED', `Failed to check conflicts after the merge: ${detail}`, { cause: error });
  }

  if (conflictFiles.length > 0) {
    const operation = await readOperation(input.directory);
    return {
      kind: 'conflict',
      operationId: plan.operationId,
      conflictFiles,
      headInfo: operation.headInfo,
    };
  }

  return {
    kind: 'failed',
    operationId: plan.operationId,
    message: merged.message.trim() || 'Git merge failed',
  };
};
