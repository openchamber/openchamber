import type { GitCommandResult } from './service-contracts.js';
import { readBranchConfigRecords } from './worktree-branch.js';

type RunGit = (cwd: string, args: string[]) => Promise<GitCommandResult>;

const TASK_TITLE_MAX_LENGTH = 120;

export const toTaskTitle = (description: string | undefined) => {
  const firstLine = String(description || '').split(/\r?\n/).find((line) => line.trim()) || '';
  return firstLine.trim().slice(0, TASK_TITLE_MAX_LENGTH);
};

export const parseBranchPin = (value: string) => {
  const [at, list] = String(value || '').trim().split(/\s+/, 2);
  const pinnedAt = Number(at);
  if (!Number.isFinite(pinnedAt) || pinnedAt <= 0) return null;
  return { pinnedAt, list: list || undefined };
};

const BRANCH_SETTING_KEY_PATTERN = '^branch\\..*\\.(description|openchamberpinned)$';

export const readBranchSettings = async (repositoryDirectory: string, runGit: RunGit) => {
  const titles = new Map<string, string>();
  const pins = new Map<string, NonNullable<ReturnType<typeof parseBranchPin>>>();
  for (const record of await readBranchConfigRecords(repositoryDirectory, BRANCH_SETTING_KEY_PATTERN, runGit)) {
    const newline = record.indexOf('\n');
    if (newline <= 0) continue;
    const key = record.slice(0, newline);
    const branch = key.slice('branch.'.length, key.lastIndexOf('.'));
    if (!branch) continue;
    const value = record.slice(newline + 1);
    if (key.endsWith('.description')) {
      const title = toTaskTitle(value);
      if (title) titles.set(branch, title);
    } else {
      const pin = parseBranchPin(value);
      if (pin) pins.set(branch, pin);
    }
  }
  return { titles, pins };
};
