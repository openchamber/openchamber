import fs from 'fs';
import path from 'path';
import type { GitCommandResult, WorktreeEntry } from './service-contracts.js';

type RunGit = (cwd: string, args: string[]) => Promise<GitCommandResult>;

const BRANCH_REF_PREFIX = 'refs/heads/';
const COMMIT_ID = /^[0-9a-f]{40,64}$/;
const NO_MATCHING_CONFIG_KEY_EXIT_CODE = 1;

const BRANCH_RETURNED_TO_FILES = [
  { file: 'rebase-merge/head-name', acceptsShortName: false },
  { file: 'rebase-apply/head-name', acceptsShortName: false },
  { file: 'BISECT_START', acceptsShortName: true },
];

export const readBranchAfterRebaseOrBisect = async (worktree: string, runGit: RunGit) => {
  const gitDirectory = await runGit(worktree, ['rev-parse', '--absolute-git-dir']);
  if (!gitDirectory.success) return '';
  for (const { file, acceptsShortName } of BRANCH_RETURNED_TO_FILES) {
    const text = (await fs.promises.readFile(path.join(gitDirectory.stdout.trim(), file), 'utf8').catch(() => '')).trim();
    const isFullRef = text.startsWith(BRANCH_REF_PREFIX);
    if (!acceptsShortName && !isFullRef) continue;
    const branch = isFullRef ? text.slice(BRANCH_REF_PREFIX.length) : text;
    if (branch && !COMMIT_ID.test(branch)) return branch;
  }
  return '';
};

export const readWorktreeOwnBranches = (entries: readonly WorktreeEntry[], runGit: RunGit) => Promise.all(entries.map(async (entry) => (
  entry.branch || (entry.prunable ? '' : await readBranchAfterRebaseOrBisect(entry.worktree, runGit))
)));

export const readBranchSettings = async (repositoryDirectory: string, runGit: RunGit) => {
  const result = await runGit(repositoryDirectory, ['config', '-z', '--get-regexp', '^branch\\..*\\.(description|openchamberpinned)$']);
  if (result.exitCode === NO_MATCHING_CONFIG_KEY_EXIT_CODE) return new Map<string, string>();
  if (!result.success) throw new Error(result.message || 'Failed to read branch settings');
  return new Map(result.stdout.split('\0').map((record): [string, string] => {
    const [key = '', ...value] = record.split('\n');
    return [key, value.join('\n')];
  }));
};
