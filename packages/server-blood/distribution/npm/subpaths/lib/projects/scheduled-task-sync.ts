import { binding } from '../../native.js';
import { isRecord } from '../shared/object-guards.js';
import { isRunInProgress } from './loop-task-adoption.js';
import type { ScheduledTask } from './contracts.js';
import type * as API from '../../../contracts/lib/projects/scheduled-task-sync.js';

type Sync = ReturnType<typeof API.createScheduledTaskSync>;
type Methods = Sync['methods'];
type Policy = Parameters<Sync['mayBeSynced']>[0];
const check = binding<(local: Set<string>, task: Policy, operation: 'own' | 'sync' | 'claim') => boolean>('spaces.taskOwner');
const assign = binding<(local: Set<string>, task: ScheduledTask, previous: ScheduledTask | null | undefined,
  device: string | null, localState: boolean, consumed: boolean) => void>('spaces.assignOwner');
export const createScheduledTaskSync: typeof API.createScheduledTaskSync = deps => {
  const devices = new Set<string>();
  const listeners = new Set<Sync['notifyTasks']>();
  let device: string | null = null;
  const notifyTasks: Sync['notifyTasks'] = hint => { for (const listener of listeners) listener(hint); };
  const ownsScheduledTask: Methods['ownsScheduledTask'] = task => check(devices, task, 'own');
  const listSyncTasks: Methods['listSyncTasks'] = async project => {
    const id = device;
    const tasks = (await deps.read(project)).scheduledTasks;
    const eligible = (task: ScheduledTask) => task.runsOn !== id && check(devices, task, 'claim');
    if (!id || !tasks.some(eligible)) return tasks;
    return deps.withLock(project, async () => {
      const current = await deps.read(project);
      const changed = current.scheduledTasks.filter(eligible);
      for (const task of changed) {
        task.runsOn = id;
        task.syncEnabled = task.enabled || task.syncEnabled === true;
        const row = current.rawTasksByID.get(task.id);
        if (isRecord(row)) current.rawTasksByID.set(task.id, { ...row, runsOn: id, syncEnabled: task.syncEnabled });
      }
      if (changed.length) await deps.write(project, current, current.scheduledTasks, new Set());
      return current.scheduledTasks;
    });
  };
  const importScheduledTask: Methods['importScheduledTask'] = (project, id, definition, matches, canonical, valid) =>
    deps.withLock(project, async () => {
      if (!valid()) return 'unavailable';
      const current = await deps.read(project);
      const holder = current.scheduledTasks.find(item => item.id === id) ?? null;
      const loop = holder?.loopFile ? holder : null;
      const previous = loop ? null : holder;
      if (!matches(previous)) return 'changed';
      if (loop && definition && isRunInProgress(loop)) return 'unavailable';
      const next = current.scheduledTasks.flatMap(item => {
        if (item.id !== id) return [item];
        return loop ? [{ ...loop, id: deps.createId() }] : [];
      });
      if (definition) {
        const { runsOn, enabled, input } = definition;
        try {
          const task = deps.normalize({ ...input, id, enabled: false, state: previous?.state,
            targetSessionId: previous?.targetSessionId, runInWorktree: input.runInWorktree === true,
            baseBranch: input.baseBranch ?? null, cleanupWorktree: previous?.cleanupWorktree }, previous);
          if (runsOn) task.runsOn = runsOn;
          task.syncEnabled = enabled;
          const here = runsOn !== null && devices.has(runsOn);
          task.enabled = enabled && here && previous?.enabled === true;
          if (here && previous?.takenOver) task.takenOver = true;
          if (!canonical(task)) return 'invalid';
          next.push(task);
        } catch { return 'invalid'; }
      }
      if (previous || definition) {
        await deps.write(project, current, next, new Set([id]));
        notifyTasks();
      }
      return 'applied';
    });
  return {
    assignOwnership: (task, existing, { localRunState = false, consumedOnce = false } = {}) =>
      assign(devices, task, existing, device, localRunState, consumedOnce),
    notifyTasks,
    isForeignLoopBinding: task => Boolean(device && task.loopFile && !ownsScheduledTask(task)),
    mayBeSynced: task => check(devices, task, 'sync'),
    methods: {
      listSyncTasks, importScheduledTask, ownsScheduledTask,
      configureTaskSyncDevice(id, previous = []) {
        device = id;
        for (const old of previous) devices.add(old);
        if (id) devices.add(id);
      },
      subscribeTasks(listener) {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      },
    },
  };
};
