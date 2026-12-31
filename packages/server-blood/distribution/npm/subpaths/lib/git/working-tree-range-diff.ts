import { copyFile, lstat, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { CheckedOutBranchChangedError, pinCheckedOutBranch } from './checked-out-branch.js';
import type { SimpleGit } from 'simple-git';

type Factory = typeof import('../../../contracts/lib/git/working-tree-range-diff.js').createWorkingTreeRangeDiff;
class MissingDuringDiff extends Error {}
export const createWorkingTreeRangeDiff = (create: Parameters<Factory>[0]) => async (
  { repoRoot, git }: { repoRoot: string; git: SimpleGit }, base: string, head: string, args: string[], paths: string[] = [],
) => {
  for (let attempt = 1; ; attempt++) {
    try {
      const pin = await pinCheckedOutBranch(git, head);
      const mergeBase = (await git.raw(['merge-base', base, pin.headCommit])).trim();
      const untracked = await git.raw(['--literal-pathspecs', 'ls-files', '--others', '--exclude-standard', '-z', '--', ...paths]);
      const compare = async (client: { raw(args: string[]): Promise<string> }) => {
        const output = await client.raw([...args, mergeBase, '--', ...paths]);
        await pin.assertUnchanged();
        return { output, mergeBase };
      };
      if (!untracked) return await compare(git);
      const dir = await mkdtemp(join(os.tmpdir(), 'openchamber-branch-diff-'));
      try {
        const index = join(dir, 'index');
        const list = join(dir, 'paths');
        const original = (await git.raw(['rev-parse', '--git-path', 'index'])).trim();
        await copyFile(resolve(repoRoot, original), index);
        await writeFile(list, untracked);
        const client = await create(repoRoot, { extraEnv: { GIT_INDEX_FILE: index, GIT_LITERAL_PATHSPECS: '1' } });
        try { await client.raw(['add', '--intent-to-add', `--pathspec-from-file=${list}`, '--pathspec-file-nul']); }
        catch (cause) {
          for (const name of untracked.split('\0').filter(Boolean)) {
            if (!await lstat(join(repoRoot, name)).catch(() => null)) {
              throw new MissingDuringDiff('An untracked file disappeared during comparison. Refresh and try again.', { cause });
            }
          }
          throw cause;
        }
        return await compare(client);
      } finally { await rm(dir, { recursive: true, force: true }); }
    } catch (error) {
      if (attempt >= 4 || !(error instanceof MissingDuringDiff || error instanceof CheckedOutBranchChangedError)) throw error;
    }
  }
};
