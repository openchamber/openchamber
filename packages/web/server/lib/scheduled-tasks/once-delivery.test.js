import { afterEach, describe, expect, it, vi } from 'vitest';
import fsPromises, { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createTasksSyncAdapter } from '../account-sync/adapters/tasks.js';
import { knowledgePair, taskInput } from '../account-sync/test-support/knowledge.js';
import { createProjectConfigRuntime } from '../projects/project-config.js';
import { createMessageQueueRuntime } from '../message-queue/runtime.js';
import { createScheduledTasksRuntime } from './runtime.js';

const PAST = { kind: 'once', date: '2026-01-02', time: '03:04', timezone: 'UTC' };
const DUE = Date.UTC(2026, 0, 2, 3, 4);
const SESSION = 'ses_target';
const cleanups = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

// The real task store, queue and scheduler against a fake OpenCode. The task's first attempt has
// already failed, so the scheduler picks the wait up at start, as it does after a restart.
const setUp = async ({ down = true, retry = { maxAttempts: 4, delayMs: () => 20 }, synced = null, sessionArchive = undefined } = {}) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oc-send-retry-'));
  cleanups.push(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  const store = synced?.store ?? createProjectConfigRuntime({ fsPromises, path, projectsDirPath: root });
  const projectID = synced?.project ?? 'proj';
  const { task } = await store.upsertScheduledTask(projectID, {
    id: synced?.id, name: 'Report', enabled: true, schedule: PAST, targetSessionId: SESSION, execution: { prompt: 'Write it', useDefaults: true },
  });
  await store.updateScheduledTaskState(projectID, task.id, { sendRetry: { due: DUE, attempts: 1 }, lastStatus: 'queued', lastError: 'offline. Trying again.' });
  const state = { down, busy: false, lookups: 0, prompts: [] };
  const networkFetch = globalThis.fetch;
  const openCode = vi.fn(async (input, init = {}) => {
    if (!String(input instanceof Request ? input.url : input).startsWith('http://opencode.test')) return networkFetch(input, init);
    if (state.down) throw new TypeError('fetch failed');
    const { pathname } = new URL(input instanceof Request ? input.url : String(input));
    const method = input instanceof Request ? input.method : init.method ?? 'GET';
    const answer = (data) => Response.json({ location: { directory: root }, data });
    if (pathname === `/api/session/${SESSION}`) {
      state.lookups += 1;
      return answer({ id: SESSION, location: { directory: root } });
    }
    if (pathname === '/api/session/active') return Response.json({ data: state.busy ? { [SESSION]: { type: 'running' } } : {} });
    if (pathname.endsWith('/message')) return Response.json({ data: [], cursor: {} });
    if (pathname === '/api/plugin') return answer([{ source: { type: 'builtin' }, features: {}, state: { status: 'active' } }]);
    if (method === 'POST' && pathname.endsWith('/prompt')) {
      state.prompts.push(JSON.parse(input instanceof Request ? await input.text() : init.body).text.split('\n\n').at(-1));
      return answer({ id: `msg_${state.prompts.length}` });
    }
    return answer([]);
  });
  vi.stubGlobal('fetch', openCode);
  const scheduler = { current: null };
  const queue = createMessageQueueRuntime({
    globalEventHub: { subscribeEvent: () => () => {}, subscribeStatus: () => () => {} },
    buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    dataDir: root,
    fetchImpl: openCode,
    dispatchQuietMs: 0,
    retryDelayMs: () => 10,
    scheduledMaxAttempts: 3,
    beforeScheduledTaskSend: (...args) => scheduler.current.beforeScheduledTaskSend(...args),
    validateScheduledTaskTarget: (...args) => scheduler.current.validateTarget(...args),
    onScheduledTaskResult: (...args) => scheduler.current.onScheduledTaskResult(...args),
  });
  scheduler.current = createScheduledTasksRuntime({
    projectConfigRuntime: store,
    messageQueueRuntime: queue,
    sessionArchive,
    listProjects: async () => [{ id: projectID, path: root }],
    buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    isFolderUnreachable: async () => false,
    sendRetry: retry,
    logger: { info: () => {}, warn: () => {} },
  });
  cleanups.push(async () => {
    scheduler.current.stop();
    queue.stop();
    await queue.flush();
  });
  const stored = async () => (await store.listScheduledTasks(projectID)).find((entry) => entry.id === task.id);
  // A second waiting task: once its prompt is in the session, the scheduler and the queue have
  // been through a full round after whatever the test did before.
  const witnessSent = async () => {
    const { task: second } = await store.upsertScheduledTask('proj', {
      name: 'Witness', enabled: true, schedule: PAST, targetSessionId: SESSION, execution: { prompt: 'Witness', useDefaults: true },
    });
    await store.updateScheduledTaskState('proj', second.id, { sendRetry: { due: DUE, attempts: 1 }, lastStatus: 'queued' });
    await scheduler.current.syncProject('proj');
    await expect.poll(() => state.prompts).toContain('Witness');
  };
  return { store, queue, scheduler: scheduler.current, state, task, stored, witnessSent };
};

it('hands a synced once task delivered before account sync knows this device to this device, through another restart', async () => {
  const pair = await knowledgePair((machine) => [createTasksSyncAdapter(machine)]);
  cleanups.push(pair.stop);
  const { a, b } = pair;
  const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, schedule: PAST });
  await a.engine.syncAll();
  await b.engine.syncAll();
  const restarted = () => createProjectConfigRuntime({ fsPromises, path, projectsDirPath: path.join(b.homeDir, 'projects'), storageIdOf: b.projectIdentityRuntime.storageIdOf });
  const { scheduler, state, stored } = await setUp({ down: false, synced: { store: restarted(), project: b.project, id: task.id } });
  await scheduler.start();
  await expect.poll(async () => (await stored()).enabled).toBe(false);
  expect(state.prompts).toEqual(['Write it']);
  scheduler.stop();
  await restarted().updateScheduledTaskState(b.project, task.id, { nextRunAt: undefined });
  await b.engine.syncAll();
  await a.engine.syncAll();
  for (const machine of [a, b]) {
    expect(await machine.projectConfigRuntime.listScheduledTasks(machine.project)).toMatchObject([{ id: task.id, enabled: false, runsOn: b.deviceId, syncEnabled: false }]);
  }
});

describe('a once task whose session does not answer', () => {
  it('sends the prompt once when the session answers again, then turns off', async () => {
    // Slower retries than the other cases: the loop must still be waiting when the
    // assertions read it, even on a busy machine.
    const { scheduler, state, stored, witnessSent } = await setUp({ retry: { maxAttempts: 6, delayMs: () => 100 } });
    await scheduler.start();
    // Every attempt rewrites the task, and the last one turns it off. Wait for a
    // stored queue state that carries the failed attempt's note, then read it as one
    // snapshot instead of sampling each field while the loop runs.
    const queuedTask = async () => {
      const task = await stored();
      return task.state.lastStatus === 'queued' && /fetch failed\. Trying again\.$/.test(task.state.lastError ?? '') ? task : null;
    };
    await expect.poll(async () => (await queuedTask()) !== null, { timeout: 5_000 }).toBe(true);
    const waiting = await queuedTask();
    expect(waiting).not.toBeNull();
    expect(waiting).toMatchObject({ enabled: true, state: { lastStatus: 'queued' } });
    expect(waiting?.state.sendRetry?.attempts).toBeGreaterThanOrEqual(2);
    expect(waiting?.state.lastError).toMatch(/fetch failed\. Trying again\.$/);
    expect(waiting?.state.nextRunAt).toBeGreaterThan(Date.now() - 1_000);
    state.down = false;
    await expect.poll(async () => (await stored()).enabled).toBe(false);
    expect(await stored()).toMatchObject({ state: { lastStatus: 'sent', lastSessionId: SESSION } });
    expect((await stored()).state.sendRetry).toBeUndefined();
    expect((await stored()).state.nextRunAt).toBeUndefined();
    expect((await stored()).state.lastError).toBeUndefined();
    await witnessSent();
    expect(state.prompts).toEqual(['Write it', 'Witness']);
  });

  it('fails with the reason and turns off when the session never answers', async () => {
    const { scheduler, state, stored } = await setUp();
    await scheduler.start();
    await expect.poll(async () => (await stored()).enabled).toBe(false);
    expect((await stored()).state.lastStatus).toBe('failed');
    expect((await stored()).state.lastError).toMatch(/fetch failed$/);
    expect((await stored()).state.sendRetry).toBeUndefined();
    expect((await stored()).state.nextRunAt).toBeUndefined();
    expect(state.prompts).toEqual([]);
  });

  it('fails and turns off when OpenCode stops answering after the prompt was queued', async () => {
    const { scheduler, queue, state, stored, witnessSent } = await setUp({ down: false });
    state.busy = true;
    await scheduler.start();
    await expect.poll(async () => (await stored()).state.lastSessionId).toBe(SESSION);
    expect(queue.sessionSnapshot(SESSION).items).toHaveLength(1);
    expect(await stored()).toMatchObject({ enabled: true, state: { lastStatus: 'queued' } });
    state.down = true;
    queue.release(SESSION);
    await expect.poll(async () => (await stored()).enabled).toBe(false);
    expect((await stored()).state.lastStatus).toBe('failed');
    expect((await stored()).state.lastError).toMatch(/fetch failed$/);
    Object.assign(state, { down: false, busy: false });
    await witnessSent();
    expect(state.prompts).toEqual(['Witness']);
  });

  it('does not retry a delivery another scheduler finished after the recovery timer was armed', async () => {
    const { store, scheduler, state, task, stored } = await setUp({ down: false });
    await store.updateScheduledTaskState('proj', task.id, { lastScheduledFor: DUE, nextRunAt: Date.now() - 1 });
    const update = store.updateScheduledTaskStateIf;
    let recovery;
    store.updateScheduledTaskStateIf = async (...args) => {
      if (args[3].sendRetry && args[3].lastStatus === 'queued') {
        await store.updateScheduledTaskState('proj', task.id, {
          sendRetry: undefined, nextRunAt: undefined, lastStatus: 'queued', lastSessionId: SESSION,
        });
        recovery = await update(...args);
        return recovery;
      }
      return update(...args);
    };
    await scheduler.start();
    await expect.poll(() => recovery?.updated).toBe(false);
    expect((await stored()).state.sendRetry).toBeUndefined();
    expect(state.prompts).toEqual([]);
  });

  it('never sends after the task was deleted', async () => {
    const { store, scheduler, state, task, witnessSent } = await setUp();
    await scheduler.start();
    await store.deleteScheduledTask('proj', task.id);
    await scheduler.cancelWaitingPrompt('proj', task.id);
    await scheduler.syncProject('proj');
    state.down = false;
    await witnessSent();
    expect(state.prompts).toEqual(['Witness']);
  });

  it('keeps the wait out of a save from the app', async () => {
    const { store, scheduler, state, task, stored, witnessSent } = await setUp({ down: false });
    await scheduler.start();
    await expect.poll(async () => (await stored()).enabled).toBe(false);
    await store.upsertScheduledTask('proj', { ...(await stored()), enabled: true, state: { ...task.state, sendRetry: { due: DUE, attempts: 1 } } });
    expect((await stored()).state.sendRetry).toBeUndefined();
    await witnessSent();
    expect(state.prompts).toEqual(['Write it', 'Witness']);
  });
});

describe('a waiting once task whose session is archived', () => {
  const archive = () => {
    const held = new Set([SESSION]);
    const unarchive = vi.fn(async (ids) => {
      for (const id of ids) held.delete(id);
      return { failedIds: [] };
    });
    return { isArchived: (id) => held.has(id), archiveState: async (id) => (held.has(id) ? 'archived' : 'active'), unarchive,
      unarchiveIf: async (id, mayRestore) => {
        if (!await mayRestore()) return 'refused';
        return (await unarchive([id])).failedIds.length > 0 ? 'failed' : 'restored';
      } };
  };

  it.each(['sendRetry', 'waitingForFolder'])('Run now restores the session, sends the %s occurrence once and turns the task off', async (wait) => {
    const sessionArchive = archive();
    const { store, scheduler, state, task, stored, witnessSent } = await setUp({ down: false, sessionArchive });
    if (wait === 'waitingForFolder') await store.updateScheduledTaskState('proj', task.id, { sendRetry: undefined, waitingForFolder: DUE });
    // Not started yet, so no timer competes with the button.
    await scheduler.syncProject('proj');
    expect(await scheduler.runNow('proj', task.id, undefined, true)).toMatchObject({ ok: true, sessionID: SESSION });
    await expect.poll(async () => (await stored()).enabled).toBe(false);
    expect((await stored()).state).toMatchObject({ lastStatus: 'sent', lastScheduledFor: DUE });
    expect((await stored()).state.sendRetry).toBeUndefined();
    expect(sessionArchive.unarchive).toHaveBeenCalledExactlyOnceWith([SESSION]);
    await scheduler.start();
    await witnessSent();
    expect(state.prompts).toEqual(['Write it', 'Witness']);
  });

  it('timer attempts never restore it', async () => {
    const sessionArchive = archive();
    const { scheduler, state, stored } = await setUp({ down: false, sessionArchive });
    await scheduler.start();
    await expect.poll(async () => (await stored()).enabled).toBe(false);
    expect((await stored()).state).toMatchObject({ lastStatus: 'failed', lastError: 'Scheduled target is archived' });
    expect(sessionArchive.unarchive).not.toHaveBeenCalled();
    expect(state.prompts).toEqual([]);
  });

  it('a button attempt that fails to restore leaves the retries to the timer, which do not restore', async () => {
    const sessionArchive = archive();
    sessionArchive.unarchive.mockResolvedValue({ failedIds: [SESSION] });
    const { scheduler, state, task, stored } = await setUp({ down: false, sessionArchive });
    await scheduler.syncProject('proj');
    expect(await scheduler.runNow('proj', task.id, undefined, true)).toMatchObject({ ok: false, statusCode: 409 });
    expect(await stored()).toMatchObject({ enabled: true, state: { lastStatus: 'queued', sendRetry: { due: DUE, attempts: 2 } } });
    await scheduler.start();
    await expect.poll(async () => (await stored()).enabled).toBe(false);
    expect(sessionArchive.unarchive).toHaveBeenCalledOnce();
    expect(state.prompts).toEqual([]);
  });
});
