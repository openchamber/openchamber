import { getRemotes, getStatus, runGitCommand } from '../service.js';
import {
  readQuickPushConflictFiles,
  readQuickPushOperation,
  type QuickPushOperationSnapshot,
} from './conflicts.js';
import {
  QuickPushPreflightError,
  type QuickPushChangedFile,
  type QuickPushPreflightErrorCode,
  type QuickPushPreflightReadySnapshot,
  type QuickPushPreflightResult,
  type QuickPushPreflightSnapshot,
} from './types.js';

export type { QuickPushOperationSnapshot } from './conflicts.js';

export interface QuickPushStatusSnapshot {
  branch: string;
  tracking: string | null;
  ahead: number;
  behind: number;
  unborn: boolean;
  files: QuickPushChangedFile[];
}

export interface QuickPushPreflightDeps {
  readStatus: (directory: string) => Promise<QuickPushStatusSnapshot>;
  readConflictFiles: (directory: string) => Promise<string[]>;
  readOperation: (directory: string) => Promise<QuickPushOperationSnapshot>;
  readRemotes: (directory: string) => Promise<string[]>;
  readHead: (directory: string) => Promise<string | null>;
}

const isMissingRefExit = (exitCode: number | null): boolean => exitCode === 1;

const withCode = async <T>(
  code: QuickPushPreflightErrorCode,
  message: string,
  run: () => Promise<T>,
): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    if (error instanceof QuickPushPreflightError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new QuickPushPreflightError(code, `${message}: ${detail}`, { cause: error });
  }
};

const readStatusSnapshot = async (directory: string): Promise<QuickPushStatusSnapshot> => {
  const status = await getStatus(directory, { mode: 'light' });
  return {
    branch: status.current ?? '',
    tracking: status.tracking ?? null,
    ahead: status.ahead ?? 0,
    behind: status.behind ?? 0,
    unborn: Boolean(status.unborn),
    files: status.files.map((file) => {
      const mapped: QuickPushChangedFile = {
        path: file.path,
        index: file.index ?? '',
        workingDir: file.working_dir ?? '',
      };
      if (file.previousPath) mapped.previousPath = file.previousPath;
      return mapped;
    }),
  };
};

const readRemoteNames = async (directory: string): Promise<string[]> => {
  const remotes = await getRemotes(directory);
  return remotes.map((remote) => remote.name).sort((left, right) => left.localeCompare(right));
};

const readHead = async (directory: string): Promise<string | null> => {
  const result = await runGitCommand(directory, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  if (result.success) {
    const sha = result.stdout.trim();
    return sha || null;
  }
  if (isMissingRefExit(result.exitCode)) return null;
  throw new Error(result.message || 'Failed to read HEAD');
};

const defaultDeps: QuickPushPreflightDeps = {
  readStatus: readStatusSnapshot,
  readConflictFiles: readQuickPushConflictFiles,
  readOperation: readQuickPushOperation,
  readRemotes: readRemoteNames,
  readHead,
};

export const runQuickPushPreflight = async (
  directory: string,
  overrides: Partial<QuickPushPreflightDeps> = {},
): Promise<QuickPushPreflightResult> => {
  const normalizedDirectory = String(directory || '').trim();
  if (!normalizedDirectory) {
    throw new QuickPushPreflightError('DIRECTORY_REQUIRED', 'directory is required for quick push preflight');
  }

  const deps: QuickPushPreflightDeps = { ...defaultDeps, ...overrides };

  const status = await withCode('STATUS_READ_FAILED', 'Failed to read Git status', () => deps.readStatus(normalizedDirectory));
  const conflictFiles = await withCode('CONFLICT_CHECK_FAILED', 'Failed to check conflicts', () => deps.readConflictFiles(normalizedDirectory));
  const operation = await withCode('OPERATION_CHECK_FAILED', 'Failed to check the in-progress Git operation', () => deps.readOperation(normalizedDirectory));

  const snapshot: QuickPushPreflightSnapshot = {
    directory: normalizedDirectory,
    branch: status.branch,
    tracking: status.tracking,
    ahead: status.ahead,
    behind: status.behind,
    unborn: status.unborn,
    files: status.files,
    operation: operation.operation,
    headInfo: operation.headInfo,
    conflictFiles,
  };

  if (conflictFiles.length > 0) {
    return { kind: 'conflict', snapshot };
  }

  if (operation.operation === 'merge') {
    return { kind: 'merge-pending', snapshot };
  }

  if (operation.operation) {
    return { kind: 'blocked', snapshot };
  }

  const remotes = await withCode('REMOTE_READ_FAILED', 'Failed to read remotes', () => deps.readRemotes(normalizedDirectory));
  const expectedHead = await withCode('HEAD_READ_FAILED', 'Failed to read HEAD', () => deps.readHead(normalizedDirectory));

  const readySnapshot: QuickPushPreflightReadySnapshot = {
    ...snapshot,
    remotes,
    expectedHead,
  };

  return { kind: 'ready', snapshot: readySnapshot };
};
