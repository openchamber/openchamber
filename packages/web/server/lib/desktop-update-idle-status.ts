import type { SessionActivityProbe } from './opencode/session-activity.js';
import { readSessionActivity, workingSessionIds, type SessionStateReader, type DesktopUpdateIdle } from './desktop-update-idle.js';

type DesktopUpdateTerminal = { status: string; mode?: string | null };

const RECONCILE_RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

type LiveWork = {
  load: () => Promise<void>;
  hasLiveWork: () => boolean;
};

export const createDesktopUpdateActiveSessionReadiness = ({
  readStatuses,
  isConnected,
  adoptRunning,
  onReconciled,
}: {
  readStatuses: SessionActivityProbe['fetchActiveSessionStatuses'];
  isConnected: () => boolean;
  adoptRunning: (ids: string[], readAt: number) => void;
  onReconciled: () => void;
}) => {
  let generation = 0;
  let reconciled = false;
  let inFlight: Promise<void> | null = null;
  let failedReads = 0;
  let retry: ReturnType<typeof setTimeout> | null = null;

  const cancelRetry = () => {
    if (retry) clearTimeout(retry);
    retry = null;
  };

  const retryLater = (current: number) => {
    const delay = RECONCILE_RETRY_MS[Math.min(failedReads, RECONCILE_RETRY_MS.length - 1)];
    failedReads += 1;
    cancelRetry();
    retry = setTimeout(() => {
      retry = null;
      if (current === generation && isConnected() && !reconciled && !inFlight) void connect();
    }, delay);
    retry.unref?.();
  };

  const reconcile = async () => {
    const current = ++generation;
    reconciled = false;
    const readAt = Date.now();
    const statuses = await readStatuses();
    if (current !== generation || !isConnected()) return;
    if (!statuses) {
      retryLater(current);
      return;
    }
    failedReads = 0;
    adoptRunning(Object.keys(statuses), readAt);
    reconciled = true;
    onReconciled();
  };

  const connect = () => {
    if (inFlight) return inFlight;
    cancelRetry();
    const run = reconcile().finally(() => {
      if (inFlight === run) inFlight = null;
    });
    inFlight = run;
    return run;
  };

  return {
    disconnect: () => {
      generation += 1;
      reconciled = false;
      inFlight = null;
      failedReads = 0;
      cancelRetry();
    },
    connect,
    ensureReady: async () => {
      if (reconciled) return true;
      if (!isConnected()) return false;
      await (inFlight ?? connect());
      return reconciled;
    },
    isReady: () => reconciled,
  };
};

export type DesktopUpdateIdleParts = {
  canReadSessions: () => boolean | Promise<boolean>;
  sessionRuntime: SessionStateReader;
  readBackgroundJobs?: SessionActivityProbe['fetchAllRunningBackgroundJobs'];
  terminalRuntime: { listTerminals: () => readonly DesktopUpdateTerminal[] } | null;
  scheduledTasksRuntime: {
    getStatus: () => { runningScheduledTasksCount: number; queuedScheduledTasksCount: number };
  };
  workflowRuntime: { hasLiveRun: () => boolean };
  sessionGoalRuntime: { hasLiveWork: () => boolean };
  sessionAssistRuntime: { hasLiveWork: () => boolean };
  messageQueueRuntime: LiveWork;
  autoReviewRuntime: LiveWork;
};

export const collectDesktopUpdateIdle = async (parts: DesktopUpdateIdleParts): Promise<DesktopUpdateIdle> => {
  const unreadable: DesktopUpdateIdle = { state: 'unknown' };
  try {
    const catalogs = [parts.messageQueueRuntime, parts.autoReviewRuntime];
    await Promise.all(catalogs.map((owner) => owner.load()));
    if (!(await parts.canReadSessions())) return unreadable;
    const sessions = readSessionActivity(parts.sessionRuntime);
    if (parts.sessionAssistRuntime.hasLiveWork()) return { state: 'busy' };
    const scheduled = parts.scheduledTasksRuntime.getStatus();
    const terminals = parts.terminalRuntime?.listTerminals();
    const background = [
      parts.workflowRuntime.hasLiveRun(),
      parts.sessionGoalRuntime.hasLiveWork(),
      parts.messageQueueRuntime.hasLiveWork(),
      parts.autoReviewRuntime.hasLiveWork(),
    ];
    if (!terminals) return unreadable;
    if (sessions !== 'idle') return { state: sessions };
    const running = terminals.filter((terminal) => terminal.status === 'running');
    if (running.some(({ mode }) => mode && mode !== 'command' && mode !== 'interactive')) return unreadable;
    if (running.length) return { state: 'busy' };
    const counts = [scheduled.runningScheduledTasksCount, scheduled.queuedScheduledTasksCount];
    if (!counts.every(Number.isFinite)) return unreadable;
    if (counts.some((count) => count > 0) || background.some(Boolean)) return { state: 'busy' };
    if (parts.readBackgroundJobs) {
      const jobs = await parts.readBackgroundJobs();
      if (jobs === null) return unreadable;
      if (jobs && jobs.length > 0) return { state: 'busy' };
    }
    return { state: 'idle' };
  } catch {
    return unreadable;
  }
};

export const countDesktopWorkingSessions = async ({ canReadSessions, sessionRuntime, readBackgroundJobs }: Pick<DesktopUpdateIdleParts, 'canReadSessions' | 'sessionRuntime' | 'readBackgroundJobs'>): Promise<number | null> => {
  try {
    const sessionsNow = async () => (await canReadSessions() ? workingSessionIds(sessionRuntime) : null);
    const before = await sessionsNow();
    const jobs = readBackgroundJobs ? await readBackgroundJobs() : [];
    const after = await sessionsNow();
    if (before === null || jobs === null || after === null) return null;
    const working = new Set([...before, ...after, ...(jobs ?? []).map((job) => job.sessionID)]);
    return working.size;
  } catch {
    return null;
  }
};

export const createDesktopWorkReaders = (parts: DesktopUpdateIdleParts) => ({
  collectUpdateIdle: () => collectDesktopUpdateIdle(parts),
  countWorkingSessions: () => countDesktopWorkingSessions(parts),
});
