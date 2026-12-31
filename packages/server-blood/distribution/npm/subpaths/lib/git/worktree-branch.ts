import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { binding } from '../../native.js';
import type { GitCommandResult, WorktreeEntry } from './service-contracts.js';

type Run = (directory: string, args: string[]) => Promise<GitCommandResult>;
const branch = binding<(ref: string, short: boolean) => string>('git.returnBranch');
export async function readBranchAfterRebaseOrBisect(worktree: string, run: Run) {
  const result = await run(worktree, ['rev-parse', '--absolute-git-dir']);
  if (!result.success) return '';
  for (const file of ['rebase-merge/head-name', 'rebase-apply/head-name', 'BISECT_START']) {
    const ref = await readFile(join(result.stdout.trim(), file), 'utf8').catch(() => '');
    const name = branch(ref.trim(), file === 'BISECT_START');
    if (name) return name;
  }
  return '';
}
export function readWorktreeOwnBranches(entries: readonly WorktreeEntry[], run: Run) {
  return Promise.all(entries.map(entry => entry.branch || (entry.prunable ? '' : readBranchAfterRebaseOrBisect(entry.worktree, run))));
}
export async function readBranchConfigRecords(directory: string, pattern: string, run: Run) {
  const result = await run(directory, ['config', '-z', '--get-regexp', pattern]);
  if (result.exitCode === 1) return [];
  if (!result.success) throw new Error(result.message || 'Failed to read branch settings');
  return String(result.stdout || '').split('\0');
}
