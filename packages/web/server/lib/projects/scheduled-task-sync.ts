import type { ScheduledTask, ScheduledTaskInput } from './contracts.js';

type ImportDefinition = { input: ScheduledTaskInput; runsOn: string | null; enabled: boolean };
type Dependencies<Snapshot extends { scheduledTasks: ScheduledTask[] }> = {
  withLock<T>(project: string, run: () => Promise<T>): Promise<T>;
  read(project: string): Promise<Snapshot>;
  write(project: string, snapshot: Snapshot, tasks: ScheduledTask[], changedId: string): Promise<void>;
  normalize(input: ScheduledTaskInput, existing: ScheduledTask | null): ScheduledTask;
};

export const createScheduledTaskSync = <Snapshot extends { scheduledTasks: ScheduledTask[] }>(deps: Dependencies<Snapshot>) => {
  let device: string | null = null;
  const listeners = new Set<(hint?: { origin: 'user' }) => void>();
  const subscribeTasks = (listener: (hint?: { origin: 'user' }) => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const notifyTasks = (hint?: { origin: 'user' }) => {
    for (const listener of listeners) listener(hint);
  };
  const configureTaskSyncDevice = (id: string) => { device = id; };
  const listSyncTasks = async (project: string) => (await deps.read(project)).scheduledTasks;

  const assignOwnership = (task: ScheduledTask, existing: ScheduledTask | null | undefined, localRunState: boolean | undefined) => {
    delete task.runsOn;
    delete task.syncEnabled;
    if (!device || task.loopFile || localRunState) {
      if (existing?.runsOn) task.runsOn = existing.runsOn;
      const enabled = existing?.syncEnabled ?? (localRunState ? existing?.enabled : undefined);
      if (enabled !== undefined) task.syncEnabled = enabled;
      if (device && localRunState && existing?.enabled && !task.runsOn) task.runsOn = device;
      return;
    }
    const tookOwnership = !existing || (task.enabled && (!existing.enabled || !existing.runsOn));
    const runsOn = tookOwnership ? device : existing?.runsOn;
    if (runsOn) task.runsOn = runsOn;
    task.syncEnabled = runsOn === device ? task.enabled : (existing?.syncEnabled ?? false);
  };

  const importScheduledTask = (project: string, id: string, definition: ImportDefinition | null,
    matches: (task: ScheduledTask | null) => boolean, canonical: (task: ScheduledTask) => boolean, targetStillMatches: () => boolean) => deps.withLock(project, async () => {
    if (!targetStillMatches()) return 'unavailable';
    const current = await deps.read(project);
    const existing = current.scheduledTasks.find((task) => task.id === id) ?? null;
    if (existing?.loopFile) return 'unavailable';
    if (!matches(existing)) return 'changed';
    const next = current.scheduledTasks.filter((task) => task.id !== id);
    if (definition) {
      try {
        const { runsOn, enabled, input } = definition;
        const task = deps.normalize({
          ...input, id, enabled: false, state: existing?.state, targetSessionId: existing?.targetSessionId,
          runInWorktree: input.runInWorktree === true, baseBranch: input.baseBranch ?? null, cleanupWorktree: existing?.cleanupWorktree,
        }, existing);
        if (runsOn) task.runsOn = runsOn;
        task.syncEnabled = enabled;
        task.enabled = enabled && runsOn !== null && runsOn === device && existing?.enabled === true;
        if (!canonical(task)) return 'invalid';
        next.push(task);
      } catch {
        return 'invalid';
      }
    }
    if (existing || definition) {
      await deps.write(project, current, next, id);
      notifyTasks();
    }
    return 'applied';
  });
  const ownsScheduledTask = (task: ScheduledTask) => !task.runsOn || task.runsOn === device;
  return { assignOwnership, notifyTasks, methods: { configureTaskSyncDevice, ownsScheduledTask, listSyncTasks, importScheduledTask, subscribeTasks } };
};
