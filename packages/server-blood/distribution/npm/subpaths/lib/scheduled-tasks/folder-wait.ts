import { binding } from '../../native.js';
import { directoryReachability, directoryUnreachableError } from '../directory-reachability/index.js';
import type { createFolderWait as Create, DueMs } from '../../../contracts/lib/scheduled-tasks/folder-wait.js';
import type { ScheduledTask, ScheduledTaskStatePatch } from '../../../contracts/lib/projects/contracts.js';

const pending = binding<(task: ScheduledTask, due: number | undefined, dueMsOf: DueMs, claimed: boolean) => number | null>('tasks.pending');
export const createFolderWait: typeof Create = ({
  store, dueMsOf, folderOf, isUnreachable = directoryReachability.isUnreachable, recheckMs = 15000,
}) => {
  const pendingFor = (task: ScheduledTask) => pending(task, task.state?.waitingForFolder, dueMsOf, true);
  return {
    recheckMs, pendingFor,
    async offlineFolder(project) {
      const dir = await folderOf(project);
      return dir && await isUnreachable(dir) ? dir : null;
    },
    async wait(project, task, due, { claimed = false } = {}) {
      const folder = await folderOf(project);
      const patch: ScheduledTaskStatePatch = {
        waitingForFolder: due, lastStatus: 'queued', lastError: directoryUnreachableError(folder ?? '').message,
        nextRunAt: undefined, ...(claimed ? { lastScheduledFor: undefined } : {}),
      };
      if (store.updateScheduledTaskStateIf) {
        return store.updateScheduledTaskStateIf(project, task.id, candidate => pending(candidate, due, dueMsOf, claimed) !== null, patch);
      }
      const result = await store.updateScheduledTaskState(project, task.id, patch);
      return { ...result, updated: !!result.task };
    },
    staleWaitPatch(task) {
      return task.state?.waitingForFolder !== undefined && pendingFor(task) === null
        ? { waitingForFolder: undefined, lastStatus: 'idle', lastError: undefined } : {};
    },
  };
};
