import path from 'node:path';
import { getWorktrees, resolveWorktreeTopLevel, validateWorktreeDirectory } from '../git/service.js';

type WorktreeListingEntry = {
  path?: string | null;
  prunable?: boolean;
  integrateCheckout?: true;
};

type WorktreeTopLevel = {
  root?: string | null;
  prefix?: string | null;
};

type WorktreeDirectoryCheck = {
  valid: boolean;
  insideWorktreeRoot: boolean;
  resolvedCwd?: string | null;
};

interface ProjectWorktreeDirectoryDependencies {
  listWorktrees: (directory: string) => Promise<readonly WorktreeListingEntry[]>;
  resolveWorktreeTopLevel: (directory: string) => Promise<WorktreeTopLevel>;
  validateWorktreeDirectory: (directory: string, worktreeRoot: string) => Promise<WorktreeDirectoryCheck>;
}

const pathKey = (value: string) => path.resolve(value);

export const createProjectWorktreeDirectoryLister = ({
  listWorktrees,
  resolveWorktreeTopLevel,
  validateWorktreeDirectory,
}: ProjectWorktreeDirectoryDependencies) => async (projectDirectory: string): Promise<string[]> => {
  const top = await resolveWorktreeTopLevel(projectDirectory).catch(() => null);
  if (!top) return [];
  const worktrees = await listWorktrees(projectDirectory).catch(() => []);
  if (worktrees.length === 0) return [];

  const ownRoot = pathKey(top.root || projectDirectory);
  const prefix = top.prefix || '';
  const seen = new Set<string>();
  const directories: string[] = [];
  for (const [index, worktree] of worktrees.entries()) {
    if (worktree.prunable || worktree.integrateCheckout === true || !worktree.path) continue;
    const worktreeRoot = worktree.path;
    const worktreeKey = pathKey(worktreeRoot);
    if (index === 0 || worktreeKey === ownRoot) continue;

    const candidate = prefix ? path.join(worktreeRoot, prefix) : worktreeRoot;
    const check = await validateWorktreeDirectory(candidate, worktreeRoot).catch(() => null);
    const directory = check?.valid && check.insideWorktreeRoot
      ? check.resolvedCwd || candidate
      : worktreeRoot;
    const key = pathKey(directory);
    if (seen.has(key)) continue;
    seen.add(key);
    directories.push(directory);
  }
  return directories;
};

export const listProjectWorktreeDirectories = createProjectWorktreeDirectoryLister({
  listWorktrees: getWorktrees,
  resolveWorktreeTopLevel,
  validateWorktreeDirectory,
});
