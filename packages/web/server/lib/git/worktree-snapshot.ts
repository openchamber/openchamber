import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { GitCommandOptions, GitCommandResult } from './service-contracts.js';

type RunGit = (cwd: string, args: string[], options?: GitCommandOptions) => Promise<GitCommandResult>;

interface Dependencies {
  runGit: RunGit;
  gitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
  commitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
}

export type WorktreeState = { head: string; tree: string; staged?: string };

const READ_FAILED = 'Failed to read the worktree state';
const COMMIT_FAILED = 'Failed to write snapshot commit';

export const createWorktreeSnapshots = ({ runGit, gitEnv, commitEnv }: Dependencies) => {
  const git = async (directory: string, args: string[], failure: string, options?: GitCommandOptions) => {
    const result = await runGit(directory, args, options);
    if (!result.success) throw new Error(result.message || failure);
    return result.stdout.trim();
  };

  const readStagedTree = async (directory: string, head: string, temporaryIndex: string, env: NodeJS.ProcessEnv) => {
    const headTree = await git(directory, ['rev-parse', `${head}^{tree}`], READ_FAILED);
    const gitDirectory = await git(directory, ['rev-parse', '--absolute-git-dir'], READ_FAILED);
    await fsp.copyFile(path.join(gitDirectory, 'index'), temporaryIndex).catch((error) => {
      if (error?.code !== 'ENOENT') throw error;
    });
    const indexTree = await runGit(directory, ['write-tree'], { env });
    await fsp.rm(temporaryIndex, { force: true });
    return indexTree.success && indexTree.stdout.trim() !== headTree ? indexTree.stdout.trim() : '';
  };

  const fillWithHeadAndStaged = async (directory: string, env: NodeJS.ProcessEnv, head: string, staged: string) => {
    const emptyTree = await git(directory, ['hash-object', '-t', 'tree', '--stdin'], READ_FAILED, { input: '' });
    await git(directory, ['read-tree', '-m', '-i', '--aggressive', emptyTree, head, staged], READ_FAILED, { env });
    const stagedSides = new Map<string, string>();
    for (const entry of (await git(directory, ['ls-files', '-s', '-z', '--unmerged'], READ_FAILED, { env })).split('\0').filter(Boolean)) {
      const tab = entry.indexOf('\t');
      const [mode = '', oid = '', stage] = entry.slice(0, tab).split(' ');
      const entryPath = entry.slice(tab + 1);
      if (stage === '3') stagedSides.set(entryPath, `${mode} ${oid}`);
      else if (!stagedSides.has(entryPath)) stagedSides.set(entryPath, `0 ${'0'.repeat(oid.length)}`);
    }
    if (stagedSides.size > 0) await git(directory, ['update-index', '-z', '--index-info'], READ_FAILED, { env, input: [...stagedSides].map(([entryPath, side]) => `${side}\t${entryPath}\0`).join('') });
  };

  const readState = async (directory: string, { withStaged = true } = {}): Promise<WorktreeState> => {
    const head = await git(directory, ['rev-parse', '--verify', 'HEAD'], 'Worktree has no HEAD commit');
    const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'openchamber-snapshot-'));
    const temporaryIndex = path.join(tempDir, 'index');
    const env = { ...(await gitEnv(directory)), GIT_INDEX_FILE: temporaryIndex };
    try {
      const staged = withStaged ? await readStagedTree(directory, head, temporaryIndex, env) : '';
      if (staged) await fillWithHeadAndStaged(directory, env, head, staged);
      else await git(directory, ['read-tree', head], READ_FAILED, { env });
      await git(directory, ['add', '-A'], READ_FAILED, { env });
      return { head, tree: await git(directory, ['write-tree'], READ_FAILED, { env }), staged };
    } finally {
      await fsp.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  };

  const commit = async (directory: string, { head, tree, staged }: WorktreeState, message: string) => {
    const env = await commitEnv(directory);
    const stagedParent = staged ? ['-p', await git(directory, ['commit-tree', staged, '-p', head, '-m', 'OpenChamber staged changes'], COMMIT_FAILED, { env })] : [];
    return git(directory, ['commit-tree', tree, '-p', head, ...stagedParent, '-m', message], COMMIT_FAILED, { env });
  };

  return { readState, commit };
};
