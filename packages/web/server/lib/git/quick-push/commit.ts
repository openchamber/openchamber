import { commit as commitGit, runGitCommand } from '../service.js';
import {
  QuickPushCommitError,
  type QuickPushCommitResult,
  type QuickPushCommitSummary,
} from './types.js';

export interface QuickPushCommitInput {
  directory: string;
  subject: string;
  files: string[];
  expectedHead?: string | null;
}

export interface QuickPushCommitDeps {
  readHead: (directory: string) => Promise<string | null>;
  commit: (
    directory: string,
    subject: string,
    options: { files: string[]; stageFiles: string[] },
  ) => Promise<{ commit: string; branch: string; summary: QuickPushCommitSummary }>;
}

const readHead = async (directory: string): Promise<string | null> => {
  const result = await runGitCommand(directory, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  if (result.success) {
    const sha = result.stdout.trim();
    return sha || null;
  }
  if (result.exitCode === 1) return null;
  throw new Error(result.message || 'Failed to read HEAD');
};

const defaultDeps: QuickPushCommitDeps = {
  readHead,
  commit: (directory, subject, options) => commitGit(directory, subject, options),
};

export const runQuickPushCommit = async (
  input: QuickPushCommitInput,
  overrides: Partial<QuickPushCommitDeps> = {},
): Promise<QuickPushCommitResult> => {
  const files = Array.from(new Set(input.files.filter((path) => path.trim().length > 0)));
  const subject = input.subject.trim();
  if (files.length === 0) {
    throw new QuickPushCommitError('NO_FILES', 'No files were selected for the quick push commit');
  }
  if (!subject) {
    throw new QuickPushCommitError('SUBJECT_REQUIRED', 'A commit subject is required for the quick push commit');
  }

  const deps: QuickPushCommitDeps = { ...defaultDeps, ...overrides };

  if (input.expectedHead !== undefined) {
    let head: string | null;
    try {
      head = await deps.readHead(input.directory);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new QuickPushCommitError('HEAD_READ_FAILED', `Failed to read HEAD before committing: ${detail}`, { cause: error });
    }
    if (head !== input.expectedHead) {
      throw new QuickPushCommitError(
        'STALE_HEAD',
        'HEAD changed since the quick push preflight; refresh Git status and try again',
      );
    }
  }

  let result: QuickPushCommitResult;
  try {
    result = await deps.commit(input.directory, subject, { files, stageFiles: files });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new QuickPushCommitError('COMMIT_FAILED', `Quick push commit failed: ${detail}`, { cause: error });
  }

  return result;
};
