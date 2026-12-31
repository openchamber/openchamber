import { binding } from '../native.js';
import { readSessionActivity, workingSessionIds } from './desktop-update-idle.js';
import type * as API from '../../contracts/lib/desktop-update-idle-status.js';
import type { DesktopUpdateIdle } from '../../contracts/lib/desktop-update-idle.js';
export type { DesktopUpdateIdleParts } from '../../contracts/lib/desktop-update-idle-status.js';

type State = DesktopUpdateIdle['state'];
type Parts = API.DesktopUpdateIdleParts;
type Terminals = ReturnType<NonNullable<Parts['terminalRuntime']>['listTerminals']>;
const judge = binding<(sessions: State, terminals: Terminals | undefined, scheduled: ReturnType<Parts['scheduledTasksRuntime']['getStatus']>,
  background: boolean[]) => State | undefined>('desktopWork.idle');
const delays = [1000, 2000, 5000, 10000, 30000];
export const createDesktopUpdateActiveSessionReadiness: typeof API.createDesktopUpdateActiveSessionReadiness = ({
  readStatuses, isConnected, adoptRunning, onReconciled,
}) => {
  let generation = 0;
  let failures = 0;
  let ready = false;
  let running: Promise<void> | undefined;
  let retry: NodeJS.Timeout | undefined;
  function retryLater(current: number) {
    clearTimeout(retry);
    retry = setTimeout(() => {
      if (current === generation && isConnected() && !ready && !running) void connect();
    }, delays[Math.min(failures++, delays.length - 1)]);
    retry.unref?.();
  }
  async function reconcile() {
    const current = ++generation;
    ready = false;
    const readAt = Date.now();
    const statuses = await readStatuses();
    if (current !== generation || !isConnected()) return;
    if (!statuses) return retryLater(current);
    failures = 0;
    adoptRunning(Object.keys(statuses), readAt);
    ready = true;
    onReconciled();
  }
  function connect() {
    if (running) return running;
    clearTimeout(retry);
    const run = reconcile().finally(() => { if (running === run) running = undefined; });
    running = run;
    return run;
  }
  return {
    connect, isReady: () => ready,
    async ensureReady() {
      if (ready) return true;
      if (!isConnected()) return false;
      await connect();
      return ready;
    },
    disconnect() {
      generation++;
      failures = 0;
      ready = false;
      running = undefined;
      clearTimeout(retry);
    },
  };
};
async function idleState(parts: Parts): Promise<State> {
  await Promise.all([parts.messageQueueRuntime.load(), parts.autoReviewRuntime.load()]);
  if (!await parts.canReadSessions()) return 'unknown';
  const sessions = readSessionActivity(parts.sessionRuntime);
  if (parts.sessionAssistRuntime.hasLiveWork()) return 'busy';
  const scheduled = parts.scheduledTasksRuntime.getStatus();
  const terminals = parts.terminalRuntime?.listTerminals();
  const background = [parts.workflowRuntime.hasLiveRun(), parts.sessionGoalRuntime.hasLiveWork(),
    parts.messageQueueRuntime.hasLiveWork(), parts.autoReviewRuntime.hasLiveWork()];
  const state = judge(sessions, terminals, scheduled, background);
  if (state || !parts.readBackgroundJobs) return state ?? 'idle';
  const jobs = await parts.readBackgroundJobs();
  return jobs === null ? 'unknown' : jobs?.length ? 'busy' : 'idle';
}
export const collectDesktopUpdateIdle: typeof API.collectDesktopUpdateIdle = async parts => ({ state: await idleState(parts).catch(() => 'unknown') });
export const countDesktopWorkingSessions: typeof API.countDesktopWorkingSessions = async ({ canReadSessions, sessionRuntime, readBackgroundJobs }) => {
  try {
    const read = async () => await canReadSessions() ? workingSessionIds(sessionRuntime) : null;
    const before = await read();
    const jobs = readBackgroundJobs ? await readBackgroundJobs() : [];
    const after = await read();
    if (!before || !after || jobs === null) return null;
    return new Set([...before, ...after, ...(jobs ?? []).map(job => job.sessionID)]).size;
  } catch { return null; }
};
export const createDesktopWorkReaders: typeof API.createDesktopWorkReaders = parts => ({
  collectUpdateIdle: () => collectDesktopUpdateIdle(parts), countWorkingSessions: () => countDesktopWorkingSessions(parts),
});
