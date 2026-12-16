import { afterEach, expect, test, vi } from 'vitest';
import { createDesktopWork } from './work.js';
import { createSessionRuntime, type OpenCodeRequests } from '../opencode/session-runtime.js';

afterEach(() => { vi.useRealTimers(); });

const job = { id: 'task', sessionID: 'session', kind: 'shell', startedAt: 1, command: 'build' };

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error('Deferred promise was not initialized'); };
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('a confirmed running shell keeps the work signal active when session reads fail after reconnect', async () => {
  vi.useFakeTimers();
  const sessions = vi.fn().mockResolvedValueOnce(new Set()).mockResolvedValue(null);
  const jobs = vi.fn().mockResolvedValueOnce([job]).mockResolvedValueOnce([job]).mockResolvedValue([]);
  const work = createDesktopWork({
    connected: () => true, reconcileSessions: sessions, hasRunnableSession: () => false, hasRunnableWorkflow: () => false,
    readJobs: jobs,
  });
  const seen: (boolean | null)[] = [];
  const unsubscribe = work.subscribe((value) => seen.push(value));
  try {
    await vi.advanceTimersByTimeAsync(0);
    work.disconnect();
    work.reconnect();
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual([null, true, null, true]);
    await work.refreshJobs();
    expect(seen).toEqual([null, true, null, true, null]);
  } finally {
    unsubscribe();
  }
});

test('a window joining an idle server learns the job state and ignores reads from a lost connection', async () => {
  const stale = deferred<(typeof job)[]>();
  const readJobs = vi.fn().mockResolvedValueOnce([job]).mockReturnValueOnce(stale.promise).mockResolvedValue([]);
  const work = createDesktopWork({
    connected: () => true, reconcileSessions: async () => new Set(), hasRunnableSession: () => false, hasRunnableWorkflow: () => false,
    readJobs,
  });
  const seen: (boolean | null)[] = [];
  const unsubscribe = work.subscribe((value) => seen.push(value));
  await vi.waitFor(() => expect(seen).toEqual([null, true]));
  const refreshing = work.refreshJobs();
  work.disconnect();
  work.reconnect();
  await vi.waitFor(() => expect(seen).toEqual([null, true, null, false]));
  stale.resolve([job]);
  await refreshing;
  expect(seen).toEqual([null, true, null, false]);
  unsubscribe();
});

test('job events coalesce, and a missed completion only polls while a job is known or unknown', async () => {
  vi.useFakeTimers();
  const stale = deferred<(typeof job)[]>();
  const fresh = deferred<(typeof job)[]>();
  const readJobs = vi.fn().mockResolvedValueOnce([])
    .mockReturnValueOnce(stale.promise).mockReturnValueOnce(fresh.promise)
    .mockResolvedValueOnce([]).mockResolvedValueOnce([job]).mockResolvedValue([]);
  let jobChanged = () => {};
  const work = createDesktopWork({
    connected: () => true, reconcileSessions: async () => new Set(), hasRunnableSession: () => false, hasRunnableWorkflow: () => false,
    readJobs,
    watchJobs: (changed) => {
      jobChanged = changed;
      return () => { jobChanged = () => {}; };
    },
  });
  const seen: (boolean | null)[] = [];
  const unsubscribe = work.subscribe((value) => seen.push(value));
  await vi.advanceTimersByTimeAsync(30_000);
  expect(readJobs).toHaveBeenCalledTimes(1);
  expect(seen).toEqual([null, false]);

  const refreshing = work.refreshJobs();
  void work.refreshJobs();
  void work.refreshJobs();
  expect(readJobs).toHaveBeenCalledTimes(2);
  stale.resolve([job]);
  await refreshing;
  expect(readJobs).toHaveBeenCalledTimes(3);
  expect(seen).toEqual([null, false]);

  fresh.resolve([job]);
  await vi.advanceTimersByTimeAsync(0);
  expect(seen).toEqual([null, false, true]);

  jobChanged();
  await vi.advanceTimersByTimeAsync(0);
  expect(seen).toEqual([null, false, true, false]);
  await work.refreshJobs(); // Another job starts, but we miss its completion event.
  await vi.advanceTimersByTimeAsync(14_999);
  expect(seen).toEqual([null, false, true, false, true]);
  await vi.advanceTimersByTimeAsync(1);
  expect(seen).toEqual([null, false, true, false, true, false]);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(seen).toEqual([null, false, true, false, true, false]);
  expect(readJobs).toHaveBeenCalledTimes(6);
  unsubscribe();
});

test('reconnect keeps work unknown until pending requests reconcile, and a blocked parent does not hide its child or job', async () => {
  const sessionID = 'ses_parent';
  let notify = () => {};
  const sessions = createSessionRuntime({ writeSseEvent() {}, getNotificationClients: () => [], onWorkChanged: () => notify() });
  const pending = deferred<ReadonlyMap<string, OpenCodeRequests>>();
  const work = createDesktopWork({
    connected: () => true,
    reconcileSessions: (signal) => sessions.reconcileLocalPendingRequests(() => pending.promise, signal),
    hasRunnableSession: sessions.hasRunnableSession,
    hasRunnableWorkflow: () => false,
    readJobs: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([job]).mockResolvedValue([]),
  });
  notify = work.changed;
  sessions.adoptRunningSessions([sessionID], Date.now());
  const seen: (boolean | null)[] = [];
  const unsubscribe = work.subscribe((value) => seen.push(value));
  try {
    expect(seen).toEqual([null]);
    pending.resolve(new Map([[sessionID, { permissions: [{ id: 'permission', sessionID }], forms: [] }]]));
    await vi.waitFor(() => expect(seen).toEqual([null, false]));
    sessions.processOpenCodeSsePayload({ type: 'session.status', properties: { sessionID: 'child', status: { type: 'busy' } } });
    expect(seen.at(-1)).toBe(true);
    await work.refreshJobs();
    sessions.processOpenCodeSsePayload({ type: 'session.deleted', properties: { sessionID: 'child' } });
    expect(seen.at(-1)).toBe(true);
    await work.refreshJobs();
    expect(seen).toEqual([null, false, true, false]);
  } finally {
    unsubscribe();
    sessions.dispose();
  }
});
