import { join } from 'node:path';
import { canonicalizeWith } from '../opencode/directory-canonicalization.js';
import type { createStartDirectoryResolver as Create, StartDirectoryResult } from '../../../contracts/lib/openchamber-sessions/worktree-start-directory.js';
export type { StartDirectoryResult } from '../../../contracts/lib/openchamber-sessions/worktree-start-directory.js';

export const createStartDirectoryResolver: typeof Create = ({
  resolveWorktreeTopLevel, validateWorktreeDirectory, getSessionDirectoryCanonicalizer,
  warn = (message, cause) => console.warn(message, cause instanceof Error ? cause.message : String(cause)),
}) => async ({ projectPath, worktreeRoot }) => {
  const start = async (directory: string, fallback: StartDirectoryResult['fallback']): Promise<StartDirectoryResult> =>
    ({ directory: await canonicalizeWith(getSessionDirectoryCanonicalizer?.(), directory), fallback });
  let prefix;
  try {
    prefix = (await resolveWorktreeTopLevel(projectPath)).prefix;
    if (prefix === undefined) throw new Error('git did not report the project folder');
  } catch (error) {
    warn(`Failed to read the folder of ${projectPath} inside its repository; the session starts in the worktree root:`, error);
    return start(worktreeRoot, 'unknown');
  }
  if (!prefix) return start(worktreeRoot, null);
  const candidate = join(worktreeRoot, prefix);
  try {
    const check = await validateWorktreeDirectory(candidate, worktreeRoot);
    return check.valid && check.insideWorktreeRoot ? start(candidate, null) : start(worktreeRoot, 'missing');
  } catch (error) {
    warn(`Failed to check ${candidate}; the session starts in the worktree root:`, error);
    return start(worktreeRoot, 'unverified');
  }
};
