import { setTimeout as wait } from 'node:timers/promises';

import { createSubmoduleWorkReader, type RunGit } from './worktree-submodule-work.js';

export const WORKTREE_BUSY_RETRY_DELAYS_MS = [250, 500, 1000, 2000];
export const WORKTREE_BUSY_MESSAGE = 'The worktree folder is still in use by another process (a running session, terminal or editor). Stop it and try again.';

export const isWorktreeBusyError = <Text>(text: Text) => process.platform === 'win32'
  && /Permission denied|EBUSY|EPERM|resource busy|being used by another process/i.test(String(text || ''));

interface Dependencies {
  runGit: RunGit;
  assertReachable: (primaryWorktree: string, worktreePath: string) => Promise<void>;
  isRegistered: (primaryWorktree: string, targetCanonical: string) => Promise<boolean>;
}

const lostIn = (work: string, submodules: string[]) => (submodules.length > 0 ? `${work} in ${submodules.join(', ')} would be lost. ` : '');

export const createGitWorktreeRemoval = ({ runGit, assertReachable, isRegistered }: Dependencies) => {
  const readSubmoduleWork = createSubmoduleWorkReader(runGit);

  const onlySubmodulesBlockRemoval = async (worktreePath: string) => {
    const work = await readSubmoduleWork(worktreePath);
    if (!work.present) return false;
    const atRisk = `${lostIn('Uncommitted changes', work.uncommitted)}${lostIn('Unpushed commits', work.unpushed)}`;
    if (atRisk) throw new Error(`${atRisk}The worktree was kept.`);
    const status = await runGit(worktreePath, ['--no-optional-locks', 'status', '--porcelain', '--ignore-submodules=none']);
    if (!status.success) throw new Error(status.message || 'Failed to read the worktree status');
    if (status.stdout.trim()) throw new Error('The worktree has uncommitted changes. Its files were kept.');
    return true;
  };

  return async (primaryWorktree: string, worktreePath: string, targetCanonical: string, releaseInstance: () => Promise<void>, keepUncommittedChanges: boolean | undefined) => {
    let force = !keepUncommittedChanges;
    for (let attempt = 0; ;) {
      await assertReachable(primaryWorktree, worktreePath);
      const result = await runGit(primaryWorktree, ['-c', 'core.longpaths=true', 'worktree', 'remove', ...(force ? ['--force'] : []), worktreePath]);
      if (result.success) return true;
      const busy = isWorktreeBusyError(result.message);
      if (!busy && result.exitCode === 128) {
        if (force || !await onlySubmodulesBlockRemoval(worktreePath)) throw new Error(result.message || 'Failed to remove git worktree');
        force = true;
        continue;
      }
      if (!await isRegistered(primaryWorktree, targetCanonical)) {
        await releaseInstance();
        return false;
      }
      if (!busy) {
        throw new Error(result.message || 'Failed to remove git worktree');
      }
      const delay = WORKTREE_BUSY_RETRY_DELAYS_MS[attempt];
      if (delay === undefined) throw new Error(WORKTREE_BUSY_MESSAGE);
      attempt += 1;
      await releaseInstance();
      await wait(delay);
    }
  };
};
