import type { JsonValue } from '../shared/json-values.js';
import { isRecord } from '../shared/object-guards.js';
import { isRunInProgress } from './loop-task-adoption.js';
import type { ScheduledTask, ScheduledTaskInput, ScheduledTaskWriteOptions } from './contracts.js';

type TaskSnapshot = { scheduledTasks: ScheduledTask[]; rawTasksByID: Map<string, JsonValue> };
type ImportDefinition = { input: ScheduledTaskInput; runsOn: string | null; enabled: boolean };
type Dependencies<Snapshot extends TaskSnapshot> = {
  withLock<T>(project: string, run: () => Promise<T>): Promise<T>;
  read(project: string): Promise<Snapshot>;
  write(project: string, snapshot: Snapshot, tasks: ScheduledTask[], replacedIDs: Set<string>): Promise<void>;
  createId(): string;
  normalize(input: ScheduledTaskInput, existing: ScheduledTask | null): ScheduledTask;
};

export const createScheduledTaskSync = <Snapshot extends TaskSnapshot>(deps: Dependencies<Snapshot>) => {
  let device: string | null = null;
  const listeners = new Set<(hint?: { origin: 'user' }) => void>();
  const subscribeTasks = (listener: (hint?: { origin: 'user' }) => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const notifyTasks = (hint?: { origin: 'user' }) => {
    for (const listener of listeners) listener(hint);
  };
  const localDevices = new Set<string>();
  const configureTaskSyncDevice = (id: string | null, previousIds: string[] = []) => {
    device = id;
    for (const known of id ? [...previousIds, id] : previousIds) localDevices.add(known);
  };
  const belongsHere = (task: ScheduledTask) => !task.loopFile && (task.enabled || task.takenOver === true
    || (task.runsOn ? localDevices.has(task.runsOn) : task.syncEnabled !== false));
  const listSyncTasks = async (project: string) => {
    const id = device;
    const unclaimed = (task: ScheduledTask) => task.runsOn !== id && belongsHere(task);
    const { scheduledTasks } = await deps.read(project);
    if (!id || !scheduledTasks.some(unclaimed)) return scheduledTasks;
    return deps.withLock(project, async () => {
      const current = await deps.read(project);
      const claimed = current.scheduledTasks.filter(unclaimed);
      for (const task of claimed) {
        task.runsOn = id;
        task.syncEnabled = task.enabled || task.syncEnabled === true;
        const stored = current.rawTasksByID.get(task.id);
        if (isRecord(stored)) current.rawTasksByID.set(task.id, { ...stored, runsOn: id, syncEnabled: task.syncEnabled });
      }
      if (claimed.length) await deps.write(project, current, current.scheduledTasks, new Set());
      return current.scheduledTasks;
    });
  };

  const toggleWithoutDevice = (task: ScheduledTask, existing: ScheduledTask | null | undefined, consumedOnce: boolean) => {
    if (existing?.runsOn) task.runsOn = existing.runsOn;
    const cameFromSync = existing && (existing.runsOn || existing.takenOver || existing.syncEnabled !== undefined);
    if (!cameFromSync) return;
    if (task.enabled || consumedOnce) task.takenOver = true;
    else if (existing.syncEnabled === undefined) delete task.takenOver;
    if (!task.enabled) task.syncEnabled = false;
  };

  const assignOwnership = (task: ScheduledTask, existing: ScheduledTask | null | undefined, { localRunState = false, consumedOnce = false }: ScheduledTaskWriteOptions = {}) => {
    delete task.runsOn;
    delete task.syncEnabled;
    delete task.takenOver;
    if (existing?.takenOver) task.takenOver = true;
    if (!device && !task.loopFile && !localRunState && task.enabled !== existing?.enabled) {
      toggleWithoutDevice(task, existing, consumedOnce);
      return;
    }
    if (!device || task.loopFile || localRunState) {
      if (existing?.runsOn) task.runsOn = existing.runsOn;
      const enabled = existing?.syncEnabled ?? (localRunState && device ? existing?.enabled : undefined);
      if (enabled !== undefined) task.syncEnabled = enabled;
      if (localRunState && existing?.enabled) {
        if (device) task.runsOn = device;
        else if (existing.runsOn) task.takenOver = true;
      }
      return;
    }
    const tookOwnership = !existing || (task.enabled && !existing.enabled);
    const runsOn = tookOwnership || belongsHere(existing) ? device : existing.runsOn;
    if (runsOn) task.runsOn = runsOn;
    task.syncEnabled = runsOn === device ? task.enabled : (existing?.syncEnabled ?? false);
  };

  const importScheduledTask = (project: string, id: string, definition: ImportDefinition | null,
    matches: (task: ScheduledTask | null) => boolean, canonical: (task: ScheduledTask) => boolean, targetStillMatches: () => boolean) => deps.withLock(project, async () => {
    if (!targetStillMatches()) return 'unavailable';
    const current = await deps.read(project);
    const holder = current.scheduledTasks.find((task) => task.id === id) ?? null;
    const loop = holder?.loopFile ? holder : null;
    const existing = loop ? null : holder;
    if (!matches(existing)) return 'changed';
    if (loop && definition && isRunInProgress(loop)) return 'unavailable';
    const next = current.scheduledTasks.flatMap((task) => {
      if (task.id !== id) return [task];
      return loop ? [{ ...loop, id: deps.createId() }] : [];
    });
    if (definition) {
      try {
        const { runsOn, enabled, input } = definition;
        const task = deps.normalize({
          ...input, id, enabled: false, state: existing?.state, targetSessionId: existing?.targetSessionId,
          runInWorktree: input.runInWorktree === true, baseBranch: input.baseBranch ?? null, cleanupWorktree: existing?.cleanupWorktree,
        }, existing);
        if (runsOn) task.runsOn = runsOn;
        task.syncEnabled = enabled;
        const runsHere = runsOn !== null && localDevices.has(runsOn);
        task.enabled = enabled && runsHere && existing?.enabled === true;
        if (runsHere && existing?.takenOver) task.takenOver = true;
        if (!canonical(task)) return 'invalid';
        next.push(task);
      } catch {
        return 'invalid';
      }
    }
    if (existing || definition) {
      await deps.write(project, current, next, new Set([id]));
      notifyTasks();
    }
    return 'applied';
  });
  const ownsScheduledTask = (task: ScheduledTask) => !task.runsOn || localDevices.has(task.runsOn)
    || (!task.loopFile && (task.enabled || task.takenOver === true));
  const mayBeSynced = (task: Pick<ScheduledTask, 'runsOn' | 'syncEnabled' | 'takenOver'>) => localDevices.size > 0
    || Boolean(task.runsOn) || task.syncEnabled !== undefined || task.takenOver === true;
  const isForeignLoopBinding = (task: ScheduledTask) => Boolean(device && task.loopFile && !ownsScheduledTask(task));
  return { assignOwnership, notifyTasks, isForeignLoopBinding, mayBeSynced, methods: { configureTaskSyncDevice, ownsScheduledTask, listSyncTasks, importScheduledTask, subscribeTasks } };
};
