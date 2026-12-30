import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { SimpleGit } from 'simple-git';
import { CheckedOutBranchChangedError, pinCheckedOutBranch } from './checked-out-branch.js';
import type { GitOptions, RepositoryGitContext } from './service-contracts.js';

const fsp = fs.promises;
const WORKING_TREE_RANGE_READS = 4;

class WorkingTreeMovedError extends Error {}

export function createWorkingTreeRangeDiff(createGit: (directory: string, options?: GitOptions) => Promise<SimpleGit>) {
  async function readWorkingTreeRangeDiff(context: RepositoryGitContext, baseRef: string, headRef: string, args: string[], paths: string[]) {
    const { git, repoRoot } = context;
    const { headCommit, assertUnchanged } = await pinCheckedOutBranch(git, headRef);
    const mergeBase = (await git.raw(['merge-base', baseRef, headCommit])).trim();
    const readDiff = async (comparisonGit: SimpleGit) => {
      const output = await comparisonGit.raw([...args, mergeBase, '--', ...paths]);
      await assertUnchanged();
      return { output, mergeBase };
    };
    const untracked = await git.raw(['--literal-pathspecs', 'ls-files', '--others', '--exclude-standard', '-z', '--', ...paths]);
    if (!untracked) return readDiff(git);

    const temporaryDirectory = await fsp.mkdtemp(path.join(os.tmpdir(), 'openchamber-branch-diff-'));
    try {
      const indexPath = (await git.raw(['rev-parse', '--git-path', 'index'])).trim();
      const temporaryIndex = path.join(temporaryDirectory, 'index');
      await fsp.copyFile(path.resolve(repoRoot, indexPath), temporaryIndex);
      const pathspecFile = path.join(temporaryDirectory, 'paths');
      await fsp.writeFile(pathspecFile, untracked);
      const comparisonGit = await createGit(repoRoot, {
        extraEnv: { GIT_INDEX_FILE: temporaryIndex, GIT_LITERAL_PATHSPECS: '1' },
      });
      await comparisonGit.raw(['add', '--intent-to-add', '--pathspec-from-file=' + pathspecFile, '--pathspec-file-nul']).catch(async (error) => {
        const listed = untracked.split('\0').filter(Boolean);
        const present = await Promise.all(listed.map((file) => fsp.lstat(path.join(repoRoot, file)).then(() => true, () => false)));
        if (present.every(Boolean)) throw error;
        throw new WorkingTreeMovedError('An untracked file disappeared during comparison. Refresh and try again.', { cause: error });
      });
      return await readDiff(comparisonGit);
    } finally {
      await fsp.rm(temporaryDirectory, { recursive: true, force: true });
    }
  }

  return async function runWorkingTreeRangeDiff(context: RepositoryGitContext, baseRef: string, headRef: string, args: string[], paths: string[] = []) {
    for (let read = 1; ; read += 1) {
      try {
        return await readWorkingTreeRangeDiff(context, baseRef, headRef, args, paths);
      } catch (error) {
        const moved = error instanceof WorkingTreeMovedError || error instanceof CheckedOutBranchChangedError;
        if (!moved || read >= WORKING_TREE_RANGE_READS) throw error;
      }
    }
  };
}
