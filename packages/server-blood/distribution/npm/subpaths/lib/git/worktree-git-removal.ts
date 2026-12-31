import { setTimeout as delay } from 'node:timers/promises';
import { createSubmoduleWorkReader } from './worktree-submodule-work.js';

type API = typeof import('../../../contracts/lib/git/worktree-git-removal.js');
export const WORKTREE_BUSY_RETRY_DELAYS_MS = [250, 500, 1000, 2000];
export const WORKTREE_BUSY_MESSAGE = 'The worktree folder is still in use by another process (a running session, terminal or editor). Stop it and try again.';
export const isWorktreeBusyError: API['isWorktreeBusyError'] = text => process.platform === 'win32' &&
  /Permission denied|EBUSY|EPERM|resource busy|being used by another process/i.test(String(text || ''));
export const createGitWorktreeRemoval: API['createGitWorktreeRemoval'] = ({ runGit, assertReachable, isRegistered }) => {
  const inspect = createSubmoduleWorkReader(runGit);
  const risk = (label: string, paths: string[]) => paths.length ? `${label} in ${paths.join(', ')} would be lost. ` : '';
  return async (primary, path, canonical, release, keep) => {
    let force = !keep;
    let attempt = 0;
    for (;;) {
      await assertReachable(primary, path);
      const result = await runGit(primary, ['-c', 'core.longpaths=true', 'worktree', 'remove', ...force ? ['--force'] : [], path]);
      if (result.success) return true;
      const busy = isWorktreeBusyError(result.message);
      const failure = new Error(result.message || 'Failed to remove git worktree');
      if (!busy && result.exitCode === 128) {
        if (force) throw failure;
        const work = await inspect(path);
        if (!work.present) throw failure;
        const danger = risk('Uncommitted changes', work.uncommitted) + risk('Unpushed commits', work.unpushed);
        if (danger) throw new Error(`${danger}The worktree was kept.`);
        const status = await runGit(path, ['--no-optional-locks', 'status', '--porcelain', '--ignore-submodules=none']);
        if (!status.success) throw new Error(status.message || 'Failed to read the worktree status');
        if (status.stdout.trim()) throw new Error('The worktree has uncommitted changes. Its files were kept.');
        force = true;
        continue;
      }
      if (!await isRegistered(primary, canonical)) {
        await release();
        return false;
      }
      if (!busy) throw failure;
      const wait = WORKTREE_BUSY_RETRY_DELAYS_MS[attempt++];
      if (wait === undefined) throw new Error(WORKTREE_BUSY_MESSAGE);
      await release();
      await delay(wait);
    }
  };
};
