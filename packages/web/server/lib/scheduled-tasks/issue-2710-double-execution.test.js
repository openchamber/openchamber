import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

/**
 * Regression for https://github.com/openchamber/openchamber/issues/2710
 * "Scheduled daily task executes twice at the configured time"
 *
 * Root cause: each OpenChamber server process keeps its own timers. Two
 * instances that share the same on-disk project config (CLI serve on port 3000
 * + Electron on 57123, or a startup login service + desktop) each arm a timer
 * for the same occurrence and both dispatch.
 *
 * Fix: scheduled runs claim the occurrence in shared project config
 * (`lastScheduledFor` + advanced `nextRunAt`) under a cross-process write lock
 * before creating a session, so the second instance skips.
 */

import { createScheduledTasksRuntime } from './runtime.js';

const opencode = { sessionCreates: [] };

const jsonResponse = (body) => new Response(JSON.stringify(body), {
  status: 200,
  headers: { 'content-type': 'application/json' },
});

/**
 * Serves the few v2 routes a scheduled run touches so the test drives the real
 * @opencode/client over its own transport instead of replacing the module.
 * `gate` holds the prompt open the way a long-running dispatch would.
 */
const installOpenCodeFetch = (gate = null) => {
  globalThis.fetch = vi.fn(async (input) => {
    const { pathname } = new URL(input);
    if (pathname === '/api/session') {
      opencode.sessionCreates.push(Date.now());
      return jsonResponse({ data: { id: `sess-${opencode.sessionCreates.length}` } });
    }
    if (pathname === '/api/command') return jsonResponse({ data: [] });
    if (gate) await gate;
    return jsonResponse({ data: {} });
  });
};

const UTC = (y, mo, d, h, mi, s = 0) => Date.UTC(y, mo, d, h, mi, s);
const MINUTE = 60_000;
const HOUR = 3_600_000;

const makeTask = (schedule) => ({
  id: 'task-1',
  name: 'Daily Sync',
  enabled: true,
  schedule: { timezone: 'UTC', ...schedule },
  execution: { prompt: 'Summarize open issues', providerID: 'openai', modelID: 'gpt-4o' },
  state: { createdAt: UTC(2026, 0, 1, 0, 0, 0), updatedAt: UTC(2026, 0, 1, 0, 0, 0) },
});

/**
 * Shared on-disk store stand-in. Both runtimes must see the same task state so
 * occurrence claiming can serialize dispatches the way real project config does.
 */
const createSharedProjectConfigRuntime = (initialTask) => {
  let currentTask = structuredClone(initialTask);

  const applyPatch = (patch) => {
    const nextState = {
      ...(currentTask.state || {}),
      ...patch,
      updatedAt: Date.now(),
    };
    // Mirror normalizeState: explicit undefined clears optional numeric fields.
    for (const key of ['nextRunAt', 'lastRunAt', 'lastDurationMs', 'lastScheduledFor', 'lastError', 'lastSessionId', 'runningOwner']) {
      if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] === undefined) {
        delete nextState[key];
      }
    }
    currentTask = {
      ...currentTask,
      state: nextState,
    };
    if (currentTask.state.lastStatus !== 'running') delete currentTask.state.runningOwner;
    return currentTask;
  };

  return {
    getTask: () => structuredClone(currentTask),
    listScheduledTasks: vi.fn(async () => [structuredClone(currentTask)]),
    reconcileLoopTasks: vi.fn(async () => [structuredClone(currentTask)]),
    updateScheduledTaskState: vi.fn(async (_pid, _tid, patch, resolvePatch) => {
      const task = applyPatch(resolvePatch ? resolvePatch(currentTask) : patch);
      return { task: structuredClone(task), updated: true };
    }),
    updateScheduledTaskStateIf: vi.fn(async (_pid, _tid, predicate, patch, options) => {
      if (!predicate(currentTask)) {
        return { task: structuredClone(currentTask), updated: false };
      }
      const consumedOnce = currentTask.enabled && currentTask.schedule.kind === 'once' && options?.consumeOnce(currentTask);
      const task = applyPatch(patch);
      if (consumedOnce) {
        task.enabled = false;
        delete task.state.nextRunAt;
      }
      return { task: structuredClone(task), updated: true };
    }),
    upsertScheduledTask: vi.fn(async (_pid, input) => {
      currentTask = structuredClone(input);
      return { task: structuredClone(currentTask) };
    }),
  };
};

const createRuntimeDeps = (projectConfigRuntime) => ({
  isFolderUnreachable: async () => false,
  projectConfigRuntime,
  listProjects: vi.fn(async () => [{ id: 'p1', path: '/repo' }]),
  buildOpenCodeUrl: () => 'http://127.0.0.1:9999/',
  getOpenCodeAuthHeaders: () => ({}),
  waitForOpenCodeReady: async () => {},
  readProcessInstance: async (pid) => (pid === process.pid ? 'local-server' : null),
  emitTaskRunEvent: vi.fn(),
  setSessionAutoAccept: async () => {},
  logger: { info: () => {}, warn: () => {}, error: () => {} },
});

const startInstances = async (count, task) => {
  const projectConfigRuntime = createSharedProjectConfigRuntime(task);
  const runtimes = [];
  for (let i = 0; i < count; i += 1) {
    const runtime = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtime.start();
    runtimes.push(runtime);
  }
  return { runtimes, projectConfigRuntime };
};

describe('issue 2710: daily scheduled task double execution at the configured time', () => {
  it.each(['prompt', 'command'])('marks a manual task failed when its v2 %s returns an HTML app shell', async (operation) => {
    const task = makeTask({ kind: 'daily', times: ['23:59'] });
    if (operation === 'command') task.execution.prompt = '/review src';
    installOpenCodeFetch();
    const upstream = globalThis.fetch;
    const fetchMock = vi.fn(async (input, init) => {
      const { pathname } = new URL(input);
      if (operation === 'command' && pathname === '/api/command') return jsonResponse({ data: [{ name: 'review' }] });
      if (init?.method === 'POST' && pathname.endsWith(`/${operation}`)) {
        return new Response('<!doctype html><title>OpenChamber</title>', { status: 200, headers: { 'content-type': 'text/html' } });
      }
      return upstream(input, init);
    });
    globalThis.fetch = fetchMock;
    const projectConfigRuntime = createSharedProjectConfigRuntime(task);
    const runtime = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    try {
      await runtime.start();
      const result = await runtime.runNow('p1', 'task-1');
      expect(fetchMock.mock.calls.some(([url, init]) => init?.method === 'POST' && new URL(url).pathname.endsWith(`/${operation}`))).toBe(true);
      expect(result).toMatchObject({ ok: false, status: 'error' });
      const tasks = await projectConfigRuntime.listScheduledTasks('p1');
      expect(tasks[0].state.lastStatus).toBe('error');
    } finally {
      runtime.stop();
    }
  });

  beforeEach(() => {
    vi.useFakeTimers();
    opencode.sessionCreates.length = 0;
    installOpenCodeFetch();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    { kind: 'daily', times: ['15:01'] },
    { kind: 'cron', cron: '1 15 * * *' },
    { kind: 'once', date: '2026-01-01', time: '15:01' },
  ])('the old daily timer follows an edit to $kind when the editing server stops', async (schedule) => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 59, 30));
    const { runtimes, projectConfigRuntime } = await startInstances(2, makeTask({ kind: 'daily', times: ['15:00'] }));
    try {
      await projectConfigRuntime.upsertScheduledTask('p1', makeTask(schedule));
      await runtimes[1].syncProject('p1');
      runtimes[1].stop();
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(opencode.sessionCreates).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(opencode.sessionCreates).toHaveLength(1);
      expect(projectConfigRuntime.getTask().state.lastScheduledFor).toBe(UTC(2026, 0, 1, 15, 1));
    } finally {
      runtimes[0].stop();
    }
  });

  it('keeps a shared time when the editor adds another time and then stops', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 59, 30));
    const { runtimes, projectConfigRuntime } = await startInstances(2, makeTask({ kind: 'daily', times: ['15:00'] }));
    try {
      await projectConfigRuntime.upsertScheduledTask('p1', makeTask({ kind: 'daily', times: ['15:00', '15:01'] }));
      await runtimes[1].syncProject('p1');
      runtimes[1].stop();
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(opencode.sessionCreates).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(opencode.sessionCreates).toHaveLength(2);
    } finally {
      runtimes[0].stop();
    }
  });

  it('ONE instance fires a daily 15:00 task exactly once at 15:00', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const { runtimes } = await startInstances(1, makeTask({ kind: 'daily', times: ['15:00'] }));
    await vi.advanceTimersByTimeAsync(HOUR + 3_000);

    expect(opencode.sessionCreates.length).toBe(1);
    const firedAt = new Date(opencode.sessionCreates[0]);
    expect(firedAt.getUTCHours()).toBe(15);

    runtimes.forEach((runtime) => runtime.stop());
  });

  it('ONE instance firing daily 15:00 across 4 days never double-fires', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const { runtimes } = await startInstances(1, makeTask({ kind: 'daily', times: ['15:00'] }));
    await vi.advanceTimersByTimeAsync((4 * 24 * HOUR) + 3_000);

    expect(opencode.sessionCreates.length).toBe(4);
    const byHourBucket = new Map();
    for (const timestamp of opencode.sessionCreates) {
      const date = new Date(timestamp);
      expect(date.getUTCHours()).toBe(15);
      expect(date.getUTCMinutes()).toBe(0);
      const bucket = Math.floor(timestamp / HOUR);
      byHourBucket.set(bucket, (byHourBucket.get(bucket) || 0) + 1);
    }
    for (const count of byHourBucket.values()) {
      expect(count).toBe(1);
    }

    runtimes.forEach((runtime) => runtime.stop());
  });

  it('TWO instances fire a daily 15:00 task exactly ONCE (occurrence claim)', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const { runtimes, projectConfigRuntime } = await startInstances(
      2,
      makeTask({ kind: 'daily', times: ['15:00'] }),
    );
    await vi.advanceTimersByTimeAsync(HOUR + 3_000);

    expect(opencode.sessionCreates.length).toBe(1);
    const firedAt = new Date(opencode.sessionCreates[0]);
    expect(firedAt.getUTCHours()).toBe(15);
    expect(firedAt.getUTCMinutes()).toBe(0);
    expect(projectConfigRuntime.updateScheduledTaskStateIf).toHaveBeenCalled();

    runtimes.forEach((runtime) => runtime.stop());
  });

  it('TWO instances fire a weekly task exactly once', async () => {
    // 2026-01-04 is a Sunday. Weekly Mon/Wed/Fri 09:00.
    vi.setSystemTime(UTC(2026, 0, 4, 8, 0, 0));
    const { runtimes } = await startInstances(2, makeTask({
      kind: 'weekly',
      times: ['09:00'],
      weekdays: [1, 3, 5],
    }));
    await vi.advanceTimersByTimeAsync((25 * HOUR) + 3_000);

    expect(opencode.sessionCreates.length).toBe(1);

    runtimes.forEach((runtime) => runtime.stop());
  });

  it('TWO instances fire a cron task exactly once', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 3, 0));
    const { runtimes } = await startInstances(2, makeTask({ kind: 'cron', cron: '*/5 * * * *' }));
    await vi.advanceTimersByTimeAsync(3 * MINUTE);

    expect(opencode.sessionCreates.length).toBe(1);

    runtimes.forEach((runtime) => runtime.stop());
  });

  it('TWO instances fire a once task exactly once', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 8, 0, 0));
    const { runtimes } = await startInstances(2, makeTask({
      kind: 'once',
      date: '2026-01-01',
      time: '09:00',
    }));
    await vi.advanceTimersByTimeAsync(HOUR + 3_000);

    expect(opencode.sessionCreates.length).toBe(1);

    runtimes.forEach((runtime) => runtime.stop());
  });

  it('claim failure releases the running slot and does not reject unhandled', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const projectConfigRuntime = createSharedProjectConfigRuntime(
      makeTask({ kind: 'daily', times: ['15:00'] }),
    );
    projectConfigRuntime.updateScheduledTaskStateIf = vi.fn(async () => {
      throw new Error('timeout acquiring project config lock for p1');
    });
    const runtime = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtime.start();

    await vi.advanceTimersByTimeAsync(HOUR + 3_000);

    expect(opencode.sessionCreates.length).toBe(0);
    expect(runtime.getStatus().runningScheduledTasksCount).toBe(0);
    expect(runtime.getStatus().hasRunningScheduledTasks).toBe(false);

    // Manual runNow must not be stuck behind a permanently "running" claim failure.
    const manual = await runtime.runNow('p1', 'task-1');
    expect(manual.ok).toBe(true);
    expect(opencode.sessionCreates.length).toBe(1);

    runtime.stop();
  });

  it('completion state write failure releases the running slot', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const projectConfigRuntime = createSharedProjectConfigRuntime(
      makeTask({ kind: 'daily', times: ['15:00'] }),
    );
    const originalUpdate = projectConfigRuntime.updateScheduledTaskState;
    let completionWrites = 0;
    projectConfigRuntime.updateScheduledTaskState = vi.fn(async (pid, tid, patch) => {
      // syncTaskSchedule + claim path may write; fail the post-run completion write.
      if (patch?.lastStatus === 'sent' || patch?.lastStatus === 'error') {
        completionWrites += 1;
        throw new Error('timeout acquiring project config lock for p1');
      }
      return originalUpdate(pid, tid, patch);
    });

    const runtime = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtime.start();
    await vi.advanceTimersByTimeAsync(HOUR + 3_000);

    // Initial completion write + best-effort retry.
    expect(completionWrites).toBeGreaterThanOrEqual(2);
    expect(opencode.sessionCreates.length).toBe(1);
    expect(runtime.getStatus().runningScheduledTasksCount).toBe(0);

    const manual = await runtime.runNow('p1', 'task-1');
    expect(manual.ok).toBe(true);
    expect(manual.sessionID).toBeTruthy();
    expect(runtime.getStatus().runningScheduledTasksCount).toBe(0);

    runtime.stop();
  });

  it('manual run completion write failure returns session and clears running status', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const projectConfigRuntime = createSharedProjectConfigRuntime(
      makeTask({ kind: 'daily', times: ['15:00'] }),
    );
    const runtime = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtime.start();

    const originalUpdate = projectConfigRuntime.updateScheduledTaskState;
    projectConfigRuntime.updateScheduledTaskState = vi.fn(async (pid, tid, patch) => {
      if (patch?.lastStatus === 'sent' || patch?.lastStatus === 'error') {
        throw new Error('timeout acquiring project config lock for p1');
      }
      return originalUpdate(pid, tid, patch);
    });

    const manual = await runtime.runNow('p1', 'task-1');
    expect(manual.ok).toBe(true);
    expect(manual.sessionID).toBeTruthy();
    expect(manual.reason).toBe('completion-state-failed');
    expect(manual.persistError).toMatch(/timeout acquiring project config lock/);
    expect(manual.task?.state?.lastStatus).toBe('sent');
    expect(runtime.getStatus().runningScheduledTasksCount).toBe(0);

    runtime.stop();
  });

  it('manual start state write failure releases the running slot', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const projectConfigRuntime = createSharedProjectConfigRuntime(
      makeTask({ kind: 'daily', times: ['15:00'] }),
    );
    const runtime = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtime.start();

    projectConfigRuntime.updateScheduledTaskState = vi.fn(async () => {
      throw new Error('timeout acquiring project config lock for p1');
    });

    const manual = await runtime.runNow('p1', 'task-1');
    expect(manual.ok).toBe(false);
    expect(manual.reason).toBe('start-state-failed');
    expect(opencode.sessionCreates.length).toBe(0);
    expect(runtime.getStatus().runningScheduledTasksCount).toBe(0);

    runtime.stop();
  });

  it('armed instance still fires when another instance syncs inside the due-slack window', async () => {
    // Instance A arms for 15:00 outside the slack window. Instance B then starts
    // inside TASK_DUE_SLACK_MS and syncTaskSchedule advances disk nextRunAt to
    // tomorrow. A must still claim today's occurrence.
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const task = makeTask({ kind: 'daily', times: ['15:00'] });
    const projectConfigRuntime = createSharedProjectConfigRuntime(task);

    const runtimeA = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtimeA.start();

    // Enter the due-slack window (T-5s .. T) and sync a second instance.
    await vi.advanceTimersByTimeAsync(HOUR - 2_000);
    const runtimeB = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtimeB.start();

    await vi.advanceTimersByTimeAsync(5_000);

    expect(opencode.sessionCreates.length).toBe(1);

    runtimeA.stop();
    runtimeB.stop();
  });

  it('armed instance still fires on a later day when lastScheduledFor is already set', async () => {
    // After day 1 has claimed, lastScheduledFor is finite. On day 2 a second
    // instance syncing inside the due-slack window must not suppress the armed fire.
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const task = makeTask({ kind: 'daily', times: ['15:00'] });
    const projectConfigRuntime = createSharedProjectConfigRuntime(task);

    const runtimeA = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtimeA.start();
    await vi.advanceTimersByTimeAsync(HOUR + 3_000);
    expect(opencode.sessionCreates.length).toBe(1);

    // Advance to day-2 afternoon, still outside slack, so A re-arms for 15:00.
    await vi.advanceTimersByTimeAsync((23 * HOUR) - 3_000);
    // Enter day-2 due-slack window and sync instance B (advances nextRunAt).
    await vi.advanceTimersByTimeAsync(HOUR - 2_000);
    const runtimeB = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtimeB.start();

    await vi.advanceTimersByTimeAsync(5_000);

    expect(opencode.sessionCreates.length).toBe(2);

    runtimeA.stop();
    runtimeB.stop();
  });

  it('once-task loser does not spin-rearm a past nextRunAt while the winner runs', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 8, 0, 0));

    let releaseFetch;
    const fetchGate = new Promise((resolve) => {
      releaseFetch = resolve;
    });
    installOpenCodeFetch(fetchGate);

    const { runtimes, projectConfigRuntime } = await startInstances(2, makeTask({
      kind: 'once',
      date: '2026-01-01',
      time: '09:00',
    }));

    await vi.advanceTimersByTimeAsync(HOUR + 3_000);

    // Winner claimed and is blocked in the prompt dispatch; exactly one session.
    expect(opencode.sessionCreates.length).toBe(1);
    const claimsAfterFire = projectConfigRuntime.updateScheduledTaskStateIf.mock.calls.length;
    expect(claimsAfterFire).toBeGreaterThanOrEqual(1);

    // Advance through many jitter windows. Loser must not keep re-entering claim.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(projectConfigRuntime.updateScheduledTaskStateIf.mock.calls.length).toBe(claimsAfterFire);
    expect(opencode.sessionCreates.length).toBe(1);

    releaseFetch();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(opencode.sessionCreates.length).toBe(1);
    expect(runtimes.every((runtime) => runtime.getStatus().runningScheduledTasksCount === 0)).toBe(true);

    runtimes.forEach((runtime) => runtime.stop());
  });

  it('claim-failed re-arms the next occurrence, not an immediate retry of the past slot', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const projectConfigRuntime = createSharedProjectConfigRuntime(
      makeTask({ kind: 'daily', times: ['15:00'] }),
    );

    let claimAttempts = 0;
    const originalClaim = projectConfigRuntime.updateScheduledTaskStateIf;
    projectConfigRuntime.updateScheduledTaskStateIf = vi.fn(async (pid, tid, predicate, patch) => {
      // Claim patches set lastScheduledFor; failure-recording patches set lastStatus error.
      if (Object.prototype.hasOwnProperty.call(patch || {}, 'lastScheduledFor')) {
        claimAttempts += 1;
        throw new Error('timeout acquiring project config lock for p1');
      }
      return originalClaim(pid, tid, predicate, patch);
    });

    const runtime = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtime.start();

    await vi.advanceTimersByTimeAsync(HOUR + 3_000);
    expect(claimAttempts).toBe(1);

    // Must not immediately retry the same past occurrence on a ~jitter cadence.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(claimAttempts).toBe(1);

    // Next calendar occurrence (tomorrow 15:00) may attempt once more.
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(claimAttempts).toBe(2);

    runtime.stop();
  });

  it('once claim failure records an error status instead of leaving the task silently inert', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 8, 0, 0));
    const projectConfigRuntime = createSharedProjectConfigRuntime(makeTask({
      kind: 'once',
      date: '2026-01-01',
      time: '09:00',
    }));

    const originalClaim = projectConfigRuntime.updateScheduledTaskStateIf;
    projectConfigRuntime.updateScheduledTaskStateIf = vi.fn(async (pid, tid, predicate, patch) => {
      if (Object.prototype.hasOwnProperty.call(patch || {}, 'lastScheduledFor')) {
        throw new Error('timeout acquiring project config lock for p1');
      }
      return originalClaim(pid, tid, predicate, patch);
    });

    const runtime = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtime.start();
    await vi.advanceTimersByTimeAsync(HOUR + 3_000);

    expect(opencode.sessionCreates.length).toBe(0);
    const tasks = await projectConfigRuntime.listScheduledTasks('p1');
    expect(tasks[0].state.lastStatus).toBe('error');
    expect(tasks[0].state.lastError).toMatch(/Scheduled claim failed/);
    expect(tasks[0].enabled).toBe(true);

    // No silent delay-0 spin after the failed once claim.
    const errorWrites = projectConfigRuntime.updateScheduledTaskStateIf.mock.calls
      .filter(([, , , patch]) => patch?.lastStatus === 'error')
      .length;
    await vi.advanceTimersByTimeAsync(30_000);
    const errorWritesAfter = projectConfigRuntime.updateScheduledTaskStateIf.mock.calls
      .filter(([, , , patch]) => patch?.lastStatus === 'error')
      .length;
    expect(errorWritesAfter).toBe(errorWrites);

    runtime.stop();
  });

  it('manual runNow runs a paused task but does not schedule future runs', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const task = { ...makeTask({ kind: 'daily', times: ['15:00'] }), enabled: false };
    const projectConfigRuntime = createSharedProjectConfigRuntime(task);

    const runtime = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtime.start();

    // The scheduler must not fire a disabled task on its own.
    await vi.advanceTimersByTimeAsync(HOUR + 3_000);
    expect(opencode.sessionCreates.length).toBe(0);

    const manual = await runtime.runNow('p1', 'task-1');
    expect(manual.ok).toBe(true);
    expect(manual.sessionID).toBeTruthy();
    expect(opencode.sessionCreates.length).toBe(1);
    expect(runtime.getStatus().runningScheduledTasksCount).toBe(0);

    // Completion records state but leaves the task paused with no next run.
    const tasks = await projectConfigRuntime.listScheduledTasks('p1');
    expect(tasks[0].enabled).toBe(false);
    expect(tasks[0].state.lastStatus).toBe('sent');
    expect(tasks[0].state.lastSessionId).toBe('sess-1');
    expect(tasks[0].state.nextRunAt).toBeUndefined();

    runtime.stop();
  });
});

// https://github.com/openchamber/openchamber/issues/8196: Node timers stop
// counting while the machine sleeps, so the wall clock jumps ahead of them.
describe('issue 8196: a task armed before the machine slept runs on time after waking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    opencode.sessionCreates.length = 0;
    installOpenCodeFetch();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    ['once', { kind: 'once', date: '2026-01-02', time: '10:00' }],
    ['daily', { kind: 'daily', times: ['10:00'] }],
  ])('runs a %s 10:00 task at 10:00 after sleeping from 18:46 to 09:42', async (_kind, schedule) => {
    vi.setSystemTime(UTC(2026, 0, 1, 18, 45, 0));
    const { runtimes } = await startInstances(1, makeTask(schedule));
    await vi.advanceTimersByTimeAsync(MINUTE);

    vi.setSystemTime(UTC(2026, 0, 2, 9, 42, 0));
    await vi.advanceTimersByTimeAsync(18 * MINUTE + 3_000);

    expect(opencode.sessionCreates).toHaveLength(1);
    expect(opencode.sessionCreates[0]).toBeGreaterThanOrEqual(UTC(2026, 0, 2, 10, 0, 0));
    expect(opencode.sessionCreates[0]).toBeLessThanOrEqual(UTC(2026, 0, 2, 10, 0, 3));

    runtimes.forEach((runtime) => runtime.stop());
  });
});

describe('issue 8602: cold-start slack preservation and interrupted running task reconciliation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    opencode.sessionCreates.length = 0;
    installOpenCodeFetch();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    ['once (with persisted nextRunAt)', { kind: 'once', date: '2026-01-01', time: '15:00' }, UTC(2026, 0, 1, 15, 0, 0)],
    ['once (without persisted nextRunAt)', { kind: 'once', date: '2026-01-01', time: '15:00' }, undefined],
    ['daily', { kind: 'daily', times: ['15:00'] }, UTC(2026, 0, 1, 15, 0, 0)],
    ['weekly', { kind: 'weekly', times: ['15:00'], weekdays: [4] }, UTC(2026, 0, 1, 15, 0, 0)],
  ])('preserves an imminent future %s task inside the 5s slack window on cold startup', async (_label, schedule, persistedNext) => {
    // 2026-01-01 is Thursday (weekday 4). Cold start at 14:59:58 (2s before 15:00:00).
    vi.setSystemTime(UTC(2026, 0, 1, 14, 59, 58));
    const task = makeTask(schedule);
    if (persistedNext !== undefined) task.state.nextRunAt = persistedNext;
    const projectConfigRuntime = createSharedProjectConfigRuntime(task);

    const runtime = createScheduledTasksRuntime(createRuntimeDeps(projectConfigRuntime));
    await runtime.start();

    expect(projectConfigRuntime.getTask().state.nextRunAt).toBe(UTC(2026, 0, 1, 15, 0, 0));

    await vi.advanceTimersByTimeAsync(5_000);
    expect(opencode.sessionCreates).toHaveLength(1);
    runtime.stop();
  });

  it.each([0, 2])('does not catch up a once or daily slot at +%ss on cold start', async (lateSeconds) => {
    vi.setSystemTime(UTC(2026, 0, 1, 15, 0, lateSeconds));
    const onceTask = makeTask({ kind: 'once', date: '2026-01-01', time: '15:00' });
    onceTask.state.nextRunAt = UTC(2026, 0, 1, 15, 0, 0);
    const onceStore = createSharedProjectConfigRuntime(onceTask);
    const onceRuntime = createScheduledTasksRuntime(createRuntimeDeps(onceStore));
    await onceRuntime.start();
    expect(onceStore.getTask().state.nextRunAt).toBeUndefined();

    const dailyTask = makeTask({ kind: 'daily', times: ['15:00'] });
    dailyTask.state.nextRunAt = UTC(2026, 0, 1, 15, 0, 0);
    const dailyStore = createSharedProjectConfigRuntime(dailyTask);
    const dailyRuntime = createScheduledTasksRuntime(createRuntimeDeps(dailyStore));
    await dailyRuntime.start();
    expect(dailyStore.getTask().state.nextRunAt).toBe(UTC(2026, 0, 2, 15, 0, 0));

    await vi.advanceTimersByTimeAsync(10_000);
    expect(opencode.sessionCreates).toHaveLength(0);

    onceRuntime.stop();
    dailyRuntime.stop();
  });

  it('does not mistake a persisted slot for an armed timer when the task list loads during startup', async () => {
    const due = UTC(2026, 0, 1, 15, 0, 0);
    vi.setSystemTime(due + 2_000);
    const task = makeTask({ kind: 'once', date: '2026-01-01', time: '15:00' });
    task.state.nextRunAt = due;
    const store = createSharedProjectConfigRuntime(task);
    const write = store.updateScheduledTaskState.getMockImplementation();
    const enteredWrite = Promise.withResolvers();
    const finishWrite = Promise.withResolvers();
    store.updateScheduledTaskState.mockImplementationOnce(async (...args) => {
      enteredWrite.resolve();
      await finishWrite.promise;
      return write(...args);
    });
    const runtime = createScheduledTasksRuntime(createRuntimeDeps(store));
    const startup = runtime.start();
    try {
      await enteredWrite.promise;
      const [listed] = await runtime.syncProject('p1');
      expect(listed.state.nextRunAt).toBeUndefined();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(opencode.sessionCreates).toHaveLength(0);
    } finally {
      finishWrite.resolve();
      await startup;
      runtime.stop();
    }
  });

  it.each([-2, 0])('uses the snapshot clock at %s seconds from due while an earlier task waits for owner inspection', async (offset) => {
    const due = UTC(2026, 0, 1, 15, 0);
    vi.setSystemTime(due + offset * 1_000);
    const pending = makeTask({ kind: 'once', date: '2026-01-01', time: '15:00' });
    const interrupted = { ...makeTask({ kind: 'daily', time: '14:00' }), id: 'interrupted' };
    interrupted.state = { ...interrupted.state, lastStatus: 'running', runningOwner: { pid: 77777, instance: 'old' } };
    const pendingStore = createSharedProjectConfigRuntime(pending);
    const interruptedStore = createSharedProjectConfigRuntime(interrupted);
    const storeFor = (id) => id === interrupted.id ? interruptedStore : pendingStore;
    const list = async () => [interruptedStore.getTask(), pendingStore.getTask()];
    const runtime = createScheduledTasksRuntime({
      ...createRuntimeDeps({
        listScheduledTasks: list, reconcileLoopTasks: list,
        updateScheduledTaskState: (pid, id, patch) => storeFor(id).updateScheduledTaskState(pid, id, patch),
        updateScheduledTaskStateIf: (pid, id, ...args) => storeFor(id).updateScheduledTaskStateIf(pid, id, ...args),
        upsertScheduledTask: (pid, task) => storeFor(task.id).upsertScheduledTask(pid, task),
      }),
      readProcessInstance: async (pid) => {
        if (pid === process.pid) return 'local-server';
        vi.setSystemTime(due + 2_000);
        return null;
      },
    });
    try {
      await runtime.start();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(opencode.sessionCreates).toHaveLength(offset < 0 ? 1 : 0);
    } finally {
      runtime.stop();
    }
  });

  it.each(['unchanged', 'retargeted', 'retargeted and rescheduled'])('reconciles an interrupted new-session once task (%s) after PID reuse', async (edit) => {
    vi.setSystemTime(UTC(2026, 0, 1, 15, 1, 0));
    const due = UTC(2026, 0, 1, 15, 0, 0);
    const task = makeTask({ kind: 'once', date: '2026-01-01', time: '15:00' });
    task.state = {
      ...task.state,
      lastStatus: 'running',
      lastRunAt: due,
      lastScheduledFor: due,
      runningOwner: { pid: 77777, instance: 'linux:boot:old-start' },
    };
    if (edit === 'retargeted') task.targetSessionId = 'ses_new_target';
    const projectConfigRuntime = createSharedProjectConfigRuntime(task);

    // PID 77777 is now reused by a different process instance.
    const runtime = createScheduledTasksRuntime({
      ...createRuntimeDeps(projectConfigRuntime),
      readProcessInstance: async () => {
        if (edit === 'retargeted and rescheduled') {
          await projectConfigRuntime.upsertScheduledTask('p1', {
            ...task, targetSessionId: 'ses_new_target', schedule: { ...task.schedule, time: '16:00' },
          });
        }
        return 'linux:boot:reused-start';
      },
    });
    await runtime.start();

    const reconciled = projectConfigRuntime.getTask();
    const rescheduled = edit === 'retargeted and rescheduled';
    expect(reconciled.enabled).toBe(rescheduled);
    expect(reconciled.targetSessionId).toBe(edit === 'unchanged' ? undefined : 'ses_new_target');
    expect(reconciled.state.lastStatus).toBe('error');
    expect(reconciled.state.lastError).toMatch(/interrupted/i);
    expect(reconciled.state.runningOwner).toBeUndefined();
    expect(reconciled.state.nextRunAt).toBe(rescheduled ? UTC(2026, 0, 1, 16, 0) : undefined);
    expect(projectConfigRuntime.upsertScheduledTask).toHaveBeenCalledTimes(rescheduled ? 1 : 0);
    expect(runtime.getStatus().runningScheduledTasksCount).toBe(0);
    runtime.stop();
  });

  it('reconciles an interrupted recurring task and keeps it enabled for its next cycle', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 15, 1, 0));
    const due = UTC(2026, 0, 1, 15, 0, 0);
    const task = makeTask({ kind: 'daily', times: ['15:00'] });
    task.state = {
      ...task.state,
      lastStatus: 'running',
      lastRunAt: due,
      lastScheduledFor: due,
      runningOwner: { pid: 77777, instance: 'linux:boot:dead' },
    };
    const projectConfigRuntime = createSharedProjectConfigRuntime(task);

    const runtime = createScheduledTasksRuntime({
      ...createRuntimeDeps(projectConfigRuntime),
      readProcessInstance: async () => null,
    });
    await runtime.start();

    const reconciled = projectConfigRuntime.getTask();
    expect(reconciled.enabled).toBe(true);
    expect(reconciled.state.lastStatus).toBe('error');
    expect(reconciled.state.lastError).toMatch(/interrupted/i);
    expect(reconciled.state.runningOwner).toBeUndefined();
    expect(reconciled.state.nextRunAt).toBe(UTC(2026, 0, 2, 15, 0, 0));
    runtime.stop();
  });

  it.each(['linux:boot:live-peer', undefined])('preserves a live owner with fingerprint %s and skips unreadable owners', async (instance) => {
    vi.setSystemTime(UTC(2026, 0, 1, 16, 0, 0));
    const due = UTC(2026, 0, 1, 15, 0, 0);
    const baseState = {
      createdAt: UTC(2026, 0, 1, 0, 0, 0),
      updatedAt: due,
      lastStatus: 'running',
      lastRunAt: due,
      lastScheduledFor: due,
      runningOwner: { pid: 55555, instance },
    };

    const liveStore = createSharedProjectConfigRuntime({ ...makeTask({ kind: 'once', date: '2026-01-01', time: '15:00' }), state: { ...baseState } });
    const liveRuntime = createScheduledTasksRuntime({
      ...createRuntimeDeps(liveStore),
      readProcessInstance: async (pid) => (pid === 55555 ? 'linux:boot:live-peer' : null),
    });
    await liveRuntime.start();
    expect(liveStore.getTask().enabled).toBe(true);
    expect(liveStore.getTask().state.lastStatus).toBe('running');
    expect(liveStore.getTask().state.runningOwner).toEqual({ pid: 55555, instance });
    liveRuntime.stop();

    const warn = vi.fn();
    const unreadableStore = createSharedProjectConfigRuntime({ ...makeTask({ kind: 'once', date: '2026-01-01', time: '15:00' }), state: { ...baseState } });
    const unreadableRuntime = createScheduledTasksRuntime({
      ...createRuntimeDeps(unreadableStore),
      logger: { warn, info: vi.fn() },
      readProcessInstance: async () => { throw new Error('EPERM'); },
    });
    await unreadableRuntime.start();
    expect(unreadableStore.getTask().enabled).toBe(true);
    expect(unreadableStore.getTask().state.lastStatus).toBe('running');
    expect(warn).toHaveBeenCalled();
    unreadableRuntime.stop();
  });

  it('uses maxRunDurationMs fallback for legacy running state without runningOwner', async () => {
    const due = UTC(2026, 0, 1, 15, 0, 0);
    const makeLegacyTask = () => ({
      ...makeTask({ kind: 'once', date: '2026-01-01', time: '15:00' }),
      state: {
        createdAt: UTC(2026, 0, 1, 0, 0, 0),
        updatedAt: due,
        lastStatus: 'running',
        lastRunAt: due,
        lastScheduledFor: due,
      },
    });

    // Within maxRunDurationMs (10 min < 30 min): leave untouched so an older live build is not clobbered.
    vi.setSystemTime(due + 10 * MINUTE);
    const freshStore = createSharedProjectConfigRuntime(makeLegacyTask());
    const freshRuntime = createScheduledTasksRuntime(createRuntimeDeps(freshStore));
    await freshRuntime.start();
    expect(freshStore.getTask().state.lastStatus).toBe('running');
    expect(freshStore.getTask().enabled).toBe(true);
    freshRuntime.stop();

    // Past maxRunDurationMs (31 min > 30 min): reconcile and consume.
    vi.setSystemTime(due + 31 * MINUTE);
    const staleStore = createSharedProjectConfigRuntime(makeLegacyTask());
    const staleRuntime = createScheduledTasksRuntime(createRuntimeDeps(staleStore));
    await staleRuntime.start();
    expect(staleStore.getTask().state.lastStatus).toBe('error');
    expect(staleStore.getTask().enabled).toBe(false);
    staleRuntime.stop();
  });

  it('does not consume a future once task when only a manual run was interrupted', async () => {
    vi.setSystemTime(UTC(2026, 0, 1, 14, 0, 0));
    const task = makeTask({ kind: 'once', date: '2026-01-01', time: '15:00' });
    task.state = {
      ...task.state,
      lastStatus: 'running',
      lastRunAt: UTC(2026, 0, 1, 13, 59, 0),
      runningOwner: { pid: 77777, instance: 'linux:boot:dead' },
    };
    const projectConfigRuntime = createSharedProjectConfigRuntime(task);

    const runtime = createScheduledTasksRuntime({
      ...createRuntimeDeps(projectConfigRuntime),
      readProcessInstance: async () => null,
    });
    await runtime.start();

    const reconciled = projectConfigRuntime.getTask();
    expect(reconciled.enabled).toBe(true);
    expect(reconciled.state.lastStatus).toBe('error');
    expect(reconciled.state.nextRunAt).toBe(UTC(2026, 0, 1, 15, 0, 0));
    runtime.stop();
  });
});
