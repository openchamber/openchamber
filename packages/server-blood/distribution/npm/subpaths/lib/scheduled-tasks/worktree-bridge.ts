import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/scheduled-tasks/worktree-bridge.js';
export type { ScheduledWorktree, ScheduledWorktreeBridge, CreateScheduledWorktreeInput,
  RemoveScheduledWorktreeInput } from '../../../contracts/lib/scheduled-tasks/worktree-bridge.js';

type Create = NonNullable<Parameters<typeof API.fillScheduledWorktreeBridge>[1]['createWorktree']>;
const convert = binding<(tree: Awaited<ReturnType<Create>>) => API.ScheduledWorktree>('tasks.worktree');
export const createUnregisteredScheduledWorktreeBridge: typeof API.createUnregisteredScheduledWorktreeBridge = () => ({
  create: () => Promise.reject(new Error('worktree bridge not registered yet')),
  remove: () => Promise.reject(new Error('worktree bridge not registered yet')),
  isGitRepository: () => true,
});
export const fillScheduledWorktreeBridge: typeof API.fillScheduledWorktreeBridge = (bridge, deps) => {
  if (!(bridge instanceof Object)) return bridge;
  const { createWorktree, createWorktreeInstanceDisposer: disposer, removeWorktree, deleteBranch, isGitRepository,
    buildOpenCodeUrl, getOpenCodeAuthHeaders, bootstrapStore } = deps;
  bridge.create = createWorktree instanceof Function ? ({ projectDirectory, baseBranch }) =>
    createWorktree(projectDirectory, { mode: 'new', ...(baseBranch && { startRef: baseBranch }) }).then(convert) : null;
  bridge.remove = async ({ projectDirectory, worktreeDirectory, branch, deleteLocalBranch, removeDirectory = true }) => {
    if (removeDirectory) await removeWorktree(projectDirectory, {
      directory: worktreeDirectory, deleteLocalBranch: false,
      disposeInstance: disposer instanceof Function ? disposer({ buildOpenCodeUrl, getOpenCodeAuthHeaders }) : undefined,
    }, { bootstrapStore });
    if (branch && deleteLocalBranch !== false) await deleteBranch(projectDirectory, branch, { force: true, ifExists: true });
  };
  bridge.isGitRepository = dir => isGitRepository(dir, { strict: true });
  return bridge;
};
