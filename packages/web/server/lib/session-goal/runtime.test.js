import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSessionGoalRuntime, normalizeMaxAutoTurns } from './runtime.js';
import { readAuditTimeoutMs } from './audit-timeout.js';
import { createDispatchResultsRuntime } from '../dispatch-results/runtime.js';
import { createExtensionWaitsRuntime } from '../extension-waits/runtime.js';

/**
 * The goal record — status, turns, token accounting — lives in
 * OpenChamber's own session metadata store, because OpenCode 2.x accepts
 * session metadata only when a session is created. `readSessionMetadata` and
 * `persistSessionGoal` are the seams.
 *
 * What is pinned here is the wiring: the runtime stays inert and costs nothing
 * when no store is given, it reads the goal from the store rather than from the
 * OpenCode record, and a goal that starts or resumes arms the loop through
 * `notifyGoalChanged` instead of through an OpenCode `session.updated` event
 * (which no longer carries our metadata).
 *
 * The previous suite drove the whole audit loop against a fake v1 OpenCode; it
 * is gone rather than rewritten because every route and shape it asserted on
 * belongs to v1. Active subagents are identified by their session parentID.
 */

const SESSION_ID = 'ses_parent';
const runtimes = [];

const activeGoal = (extra = {}) => ({
  id: 'goal_1',
  objective: 'Finish the task',
  status: 'active',
  turnsUsed: 0,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const makeRuntime = (overrides = {}) => {
  const buildOpenCodeUrl = vi.fn((fetchPath) => `http://opencode.test${fetchPath}`);
  const getSmallModelService = vi.fn(async () => {
    throw new Error('the small model must not be consulted in this test');
  });
  const emitGoalNotification = vi.fn();
  const runtime = createSessionGoalRuntime({
    buildOpenCodeUrl,
    getOpenCodeAuthHeaders: () => ({}),
    getSmallModelService,
    emitGoalNotification,
    isEnabled: () => true,
    // Never the user's settings file: the classifier stays chosen, and with
    // no endpoint injected the small model checks, as on a fresh install.
    getChecker: () => 'classifier',
    getAuditTimeoutMs: () => undefined,
    idleQuietMs: 1,
    kickoffQuietMs: 1,
    recheckMs: 1,
    ...overrides,
  });
  runtimes.push(runtime);
  return { runtime, buildOpenCodeUrl, getSmallModelService, emitGoalNotification };
};

const wired = (metadata = {}) => ({
  readSessionMetadata: vi.fn(async () => metadata),
  persistSessionGoal: vi.fn(async () => undefined),
});

const idle = (sessionID = SESSION_ID) => ({
  type: 'session.status',
  properties: { sessionID, status: { type: 'idle' } },
});

afterEach(() => {
  while (runtimes.length > 0) runtimes.pop().stop?.();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/**
 * A fake v2 OpenCode over the global fetch: flat message records (`type`,
 * `content[]`, `model`, `finish`, `tokens`), `{ location, data }` envelopes,
 * `/api/session/active` for busy state, and the three continuation calls.
 */
// Without `jobs` it is an OpenCode before 2.2.6, which has no job list.
const v2OpenCode = ({ messages, active = {}, childPages = [[]], childrenStatus = 200, shells = [], shellStatus = 200, jobs, sessionRead = async () => {}, messageRead = async () => {}, sessionRecord = {} }) => {
  const calls = [];
  const json = (data, status = 200) => new Response(JSON.stringify({ location: { directory: '/repo' }, data }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
  const fetchMock = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });
    // Real shape: `{ data }` without a `location`, unlike directory-scoped routes.
    if (url.pathname === '/api/session/active') return Response.json({ data: typeof active === 'function' ? await active() : active });
    if (url.pathname === '/api/session') {
      // Children of the parent, cursor paged: the first page is selected by
      // `parentID`, later ones by the cursor alone.
      const index = url.searchParams.has('cursor') ? Number(url.searchParams.get('cursor').replace('page-', '')) : 0;
      if (index === 0 && url.searchParams.get('parentID') !== SESSION_ID) return json({ data: [], cursor: {} });
      const data = childPages[index] ?? [];
      const next = index + 1 < childPages.length ? { next: `page-${index + 1}` } : {};
      return json({ data, cursor: next }, childrenStatus);
    }
    if (url.pathname === '/api/shell') return json(shells, shellStatus);
    if (url.pathname === '/api/experimental/job') {
      if (jobs === undefined) return new Response(null, { status: 404 });
      return Response.json({ data: typeof jobs === 'function' ? jobs() : jobs });
    }
    if (url.pathname.endsWith('/message')) {
      await messageRead();
      return json({ data: [...messages].reverse(), cursor: null });
    }
    if (url.pathname === `/api/session/${SESSION_ID}`) {
      await sessionRead();
      return json({ id: SESSION_ID, location: { directory: '/repo' }, ...sessionRecord });
    }
    if (url.pathname.startsWith('/api/session/')) {
      const id = decodeURIComponent(url.pathname.slice('/api/session/'.length));
      const record = childPages.flat().find((item) => item.id === id);
      return json(record ?? {}, record ? childrenStatus : 404);
    }
    return json({});
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls };
};

const assistantRecord = (overrides = {}) => ({
  id: 'msg_a1',
  sessionID: SESSION_ID,
  type: 'assistant',
  agent: 'build',
  model: { providerID: 'anthropic', id: 'claude-sonnet-5' },
  content: [{ type: 'text', text: 'Done with step one.' }],
  finish: 'stop',
  tokens: { input: 100, output: 50, reasoning: 0, cache: { read: 20, write: 0 } },
  time: { created: 10, completed: 20 },
  ...overrides,
});

const smallModelSays = (answers) => JSON.stringify({ all_done: false, remaining: false, needs_user: false, ...answers });
const jevSays = (scores) => ({
  answers: Object.fromEntries(Object.entries({ all_done: 0.05, remaining: 0.05, needs_user: 0.05, ...scores }).map(([id, noul]) => [id, { noul }])),
  ms: 5,
});
const JEV_ENDPOINT = { url: 'https://jev.test', model: 'jev-1.13-free', headers: {} };

const quiet = () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
};

const runTick = async (runtime) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  await runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: activeGoal() } });
  // idleQuietMs / kickoffQuietMs are 1 ms; the tick itself is async.
  for (let i = 0; i < 20; i += 1) await vi.advanceTimersByTimeAsync(5);
};

describe('session goal session-read recovery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    quiet();
  });

  afterEach(() => vi.useRealTimers());

  const setup = (sessionRead = vi.fn(async () => { throw new Error('fetch failed'); }), serverOptions = {}) => {
    const server = v2OpenCode({ messages: [assistantRecord()], sessionRead, ...serverOptions });
    const metadata = { openchamber: { goal: activeGoal() } };
    const seam = wired(metadata);
    seam.persistSessionGoal.mockImplementation(async (_sessionId, _directory, goal) => {
      const next = goal.update ? goal.update(metadata) : goal;
      if (!next) return false;
      metadata.openchamber.goal = next;
      return true;
    });
    const generate = vi.fn(async () => ({ text: smallModelSays({ remaining: true }) }));
    const runtime = makeRuntime({
      ...seam,
      idleQuietMs: 15_000,
      recheckMs: 15_000,
      getSmallModelService: async () => ({ generateSmallModelText: generate }),
    });
    const start = async () => {
      await runtime.runtime.notifyGoalChanged(SESSION_ID, '/repo', metadata);
      await vi.advanceTimersByTimeAsync(1);
    };
    return { ...runtime, ...seam, ...server, metadata, sessionRead, generate, start };
  };

  it('retries a rejected initial read after the quiet window, then audits and continues', async () => {
    const sessionRead = vi.fn().mockRejectedValueOnce(new Error('fetch failed')).mockResolvedValue(undefined);
    const test = setup(sessionRead);
    await test.start();
    expect(sessionRead).toHaveBeenCalledTimes(1);
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.persistSessionGoal).not.toHaveBeenCalled();
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);

    await vi.advanceTimersByTimeAsync(14_999);
    expect(sessionRead).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(sessionRead).toHaveBeenCalledTimes(2);
    expect(test.generate).toHaveBeenCalledTimes(1);
    expect(test.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'active', turnsUsed: 1 });
    expect(test.emitGoalNotification).not.toHaveBeenCalled();
  });

  it('backs off for 3 retries, then blocks once with a reason and a settlement notification', async () => {
    const test = setup();
    await test.start();
    for (const [index, delay] of [15_000, 30_000, 60_000].entries()) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(test.sessionRead).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(test.sessionRead).toHaveBeenCalledTimes(index + 2);
    }

    expect(test.persistSessionGoal).toHaveBeenCalledTimes(1);
    expect(test.metadata.openchamber.goal).toMatchObject({
      status: 'blocked',
      statusReason: 'Session could not be read after repeated attempts. Resume to try again.',
      turnsUsed: 0,
    });
    expect(test.emitGoalNotification).toHaveBeenCalledTimes(1);
    expect(test.emitGoalNotification.mock.calls[0][0]).toMatchObject({ status: 'blocked' });
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(test.sessionRead).toHaveBeenCalledTimes(4);
    expect(test.persistSessionGoal).toHaveBeenCalledTimes(1);
    expect(test.emitGoalNotification).toHaveBeenCalledTimes(1);
    test.runtime.processPayload(idle());
    await vi.advanceTimersByTimeAsync(120_000);
    expect(test.persistSessionGoal).toHaveBeenCalledTimes(1);
    expect(test.emitGoalNotification).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['statuses', { active: null }],
    ['active session', { active: { ses_missing: { status: 'running' } } }],
    ['background jobs', { jobs: null }],
    ['shells', { shellStatus: 503 }],
    ['messages', { messageRead: async () => { throw new Error('fetch failed'); } }],
  ])('blocks after repeated unknown %s without auditing or continuing', async (_name, options) => {
    const test = setup(vi.fn(async () => {}), options);
    await test.start();
    await vi.advanceTimersByTimeAsync(105_000);
    expect(test.metadata.openchamber.goal).toMatchObject({
      status: 'blocked',
      statusReason: 'Session activity could not be read after repeated attempts. Resume to try again.',
      turnsUsed: 0,
    });
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
    expect(test.emitGoalNotification).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(test.sessionRead).toHaveBeenCalledTimes(4);
  });

  it('recovers after an unknown active session disappears', async () => {
    const active = { ses_missing: { status: 'running' } };
    const test = setup(vi.fn(async () => {}), { active });
    await test.start();
    expect(test.generate).not.toHaveBeenCalled();
    delete active.ses_missing;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(test.generate).toHaveBeenCalledTimes(1);
    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'active', turnsUsed: 1 });
  });

  it('preserves a paused goal while the final activity read is pending', async () => {
    const gate = Promise.withResolvers();
    const active = vi.fn().mockResolvedValue(null);
    const test = setup(vi.fn(async () => {}), { active });
    await test.start();
    await vi.advanceTimersByTimeAsync(45_000);
    active.mockImplementationOnce(() => gate.promise);
    await vi.advanceTimersByTimeAsync(60_000);
    test.metadata.openchamber.goal.status = 'paused';
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', test.metadata);
    gate.resolve(null);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(test.metadata.openchamber.goal.status).toBe('paused');
    expect(test.persistSessionGoal).not.toHaveBeenCalled();
    expect(test.emitGoalNotification).not.toHaveBeenCalled();
  });

  it('resets the failure count after a successful read', async () => {
    const sessionRead = vi.fn().mockRejectedValueOnce(new Error('fetch failed')).mockResolvedValue(undefined);
    const test = setup(sessionRead, { active: { ses_child: { status: 'running' } }, childPages: [[{ id: 'ses_child', parentID: SESSION_ID }]], childrenStatus: 500 });
    await test.start();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(sessionRead).toHaveBeenCalledTimes(2);
    // The failed active-child read arms another quiet window without a new session event.
    sessionRead.mockRejectedValue(new Error('fetch failed'));
    await vi.advanceTimersByTimeAsync(15_000);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(sessionRead).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(sessionRead).toHaveBeenCalledTimes(4);
    expect(test.emitGoalNotification).not.toHaveBeenCalled();
  });

  for (const status of ['paused', 'complete', null]) {
    it(`preserves a ${status ?? 'cleared'} goal while the final read fails`, async () => {
      const gate = Promise.withResolvers();
      const sessionRead = vi.fn()
        .mockRejectedValueOnce(new Error('fetch failed'))
        .mockRejectedValueOnce(new Error('fetch failed'))
        .mockRejectedValueOnce(new Error('fetch failed'))
        .mockImplementationOnce(() => gate.promise);
      const test = setup(sessionRead);
      await test.start();
      await vi.advanceTimersByTimeAsync(105_000);
      expect(sessionRead).toHaveBeenCalledTimes(4);
      test.metadata.openchamber.goal = status ? activeGoal({ status }) : null;
      gate.reject(new Error('fetch failed'));
      await vi.advanceTimersByTimeAsync(0);

      expect(test.persistSessionGoal).not.toHaveBeenCalled();
      expect(test.emitGoalNotification).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(sessionRead).toHaveBeenCalledTimes(4);
    });
  }

  it('lets a tick reading the session survive a mid-goal edit', async () => {
    const gate = Promise.withResolvers();
    const sessionRead = vi.fn().mockImplementationOnce(() => gate.promise).mockResolvedValue(undefined);
    const test = setup(sessionRead);
    await test.start();
    expect(sessionRead).toHaveBeenCalledTimes(1);
    // The user edits the objective while the tick waits on the session read.
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: activeGoal({ turnsUsed: 1 }) } });
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(test.generate).toHaveBeenCalledTimes(1);
    expect(test.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it.each([
    { type: 'aborted', message: 'Step interrupted' },
    { name: 'MessageAbortedError', data: {} },
  ])('pauses a goal whose user aborts while the tick reads the session: %j', async (error) => {
    const gate = Promise.withResolvers();
    const sessionRead = vi.fn().mockImplementationOnce(() => gate.promise).mockResolvedValue(undefined);
    const test = setup(sessionRead, {
      messages: [assistantRecord({ finish: undefined, error })],
    });
    await test.start();
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'paused' });
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it.each([
    { stop: 'before Resume', newExecution: false, status: 'active', posts: 1 },
    { stop: 'after Resume', newExecution: true, status: 'paused', posts: 0 },
  ])('orders a Stop requested $stop against a resumed tick', async ({ newExecution, status, posts }) => {
    const gate = Promise.withResolvers();
    const test = setup(vi.fn().mockImplementationOnce(() => gate.promise).mockResolvedValue(undefined), {
      messages: [assistantRecord({ finish: undefined, error: { type: 'aborted', message: 'Step interrupted' } })],
    });
    test.runtime.processPayload({ type: 'session.status', properties: { sessionID: SESSION_ID, status: { type: 'busy' } } });
    test.metadata.openchamber.goal = activeGoal({ status: 'paused', statusReason: '' });
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', test.metadata);
    test.metadata.openchamber.goal = activeGoal({ statusReason: 'resumed' });
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', test.metadata);
    await vi.advanceTimersByTimeAsync(250);
    expect(test.sessionRead).toHaveBeenCalledTimes(1);
    if (newExecution) {
      test.runtime.processPayload({ type: 'session.status', properties: { sessionID: SESSION_ID, status: { type: 'busy' } } });
    }
    test.runtime.processPayload(idle());
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    gate.resolve();
    await vi.advanceTimersByTimeAsync(15_000);

    expect(test.metadata.openchamber.goal.status).toBe(status);
    expect(test.calls.filter((call) => call.method === 'POST')).toHaveLength(posts);
  });

  it('pauses the goal of a session archived after its turn, without a continuation', async () => {
    const test = setup(vi.fn(async () => {}));
    test.runtime.processPayload(idle());
    test.runtime.processPayload({ type: 'session.archived', properties: { sessionID: SESSION_ID, directory: '/repo' } });
    await vi.advanceTimersByTimeAsync(60_000);

    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'paused', statusReason: 'paused after archive' });
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('pauses instead of continuing when the tick finds the session archived', async () => {
    const test = setup(vi.fn(async () => {}), { sessionRecord: { time: { created: 1, archived: 2 } } });
    await test.start();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'paused', statusReason: 'paused after archive' });
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('continues a goal the user resumes on an archived session', async () => {
    const test = setup(vi.fn(async () => {}), { sessionRecord: { time: { created: 1, archived: 2 } } });
    test.metadata.openchamber.goal = activeGoal({ statusReason: 'resumed' });
    await test.start();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(test.metadata.openchamber.goal.status).toBe('active');
    expect(test.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('honors an abort while a resumed goal reads the session', async () => {
    const gate = Promise.withResolvers();
    const test = setup(vi.fn().mockImplementationOnce(() => gate.promise).mockResolvedValue(undefined), {
      messages: [assistantRecord({ finish: undefined, error: { type: 'aborted', message: 'Step interrupted' } })],
    });
    test.metadata.openchamber.goal = activeGoal({ statusReason: 'resumed' });
    await test.start();
    await vi.advanceTimersByTimeAsync(250);
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(test.metadata.openchamber.goal.status).toBe('paused');
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('does not start another tick while an abort pause is waiting to write', async () => {
    const sessionGate = Promise.withResolvers();
    const pauseGate = Promise.withResolvers();
    const test = setup(vi.fn().mockImplementationOnce(() => sessionGate.promise).mockResolvedValue(undefined));
    await test.start();
    test.persistSessionGoal.mockImplementationOnce(async (_sessionId, _directory, { update }) => {
      await pauseGate.promise;
      const goal = update(test.metadata);
      if (!goal) return false;
      test.metadata.openchamber.goal = goal;
      return true;
    });
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    sessionGate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    test.runtime.processPayload(idle());
    await vi.advanceTimersByTimeAsync(15_000);
    expect(test.sessionRead).toHaveBeenCalledTimes(1);
    pauseGate.resolve();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(test.metadata.openchamber.goal.status).toBe('paused');
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('retries a failed abort pause without continuing the goal', async () => {
    const test = setup(vi.fn(async () => {}));
    test.persistSessionGoal.mockRejectedValueOnce(new Error('metadata unavailable'));
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(test.metadata.openchamber.goal.status).toBe('paused');
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('stops retrying an abort pause once the session is gone', async () => {
    const test = setup(vi.fn(async () => {}));
    test.persistSessionGoal.mockRejectedValueOnce(Object.assign(new Error('session ses_1 was not found'), { _tag: 'SessionNotFoundError' }));
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    await vi.advanceTimersByTimeAsync(45_000);
    expect(test.persistSessionGoal).toHaveBeenCalledTimes(1);
  });

  it('cancels an abort retry when the user resumes', async () => {
    const test = setup(vi.fn(async () => {}));
    test.persistSessionGoal.mockRejectedValueOnce(new Error('metadata unavailable'));
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    await vi.advanceTimersByTimeAsync(0);
    test.metadata.openchamber.goal = activeGoal({ statusReason: 'resumed' });
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', test.metadata);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(test.metadata.openchamber.goal.status).toBe('active');
    expect(test.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('does not count a continuation paused during the final message read', async () => {
    const gate = Promise.withResolvers();
    const messageRead = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => gate.promise);
    const test = setup(vi.fn(async () => {}), { messageRead });
    await test.start();
    expect(messageRead).toHaveBeenCalledTimes(2);
    // The goal row's Pause on an idle session: OpenCode has nothing to
    // interrupt, so only the paused goal reaches the runtime.
    test.metadata.openchamber.goal = { ...test.metadata.openchamber.goal, status: 'paused', statusReason: '' };
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', test.metadata);
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'paused', turnsUsed: 0 });
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('reconciles a stop while the continuation accounting write is in flight', async () => {
    const gate = Promise.withResolvers();
    const test = setup(vi.fn(async () => {}));
    test.persistSessionGoal.mockImplementationOnce(async (_sessionId, _directory, goal, canWrite) => {
      expect(canWrite(test.metadata)).toBe(true);
      test.metadata.openchamber.goal = goal;
      await gate.promise;
      return true;
    });
    await test.start();
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    await vi.advanceTimersByTimeAsync(0);
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'paused', turnsUsed: 0 });
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('does not retry a failed rollback after runtime shutdown', async () => {
    const gate = Promise.withResolvers();
    const messageRead = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => gate.promise);
    const test = setup(vi.fn(async () => {}), { messageRead });
    await test.start();
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    await vi.advanceTimersByTimeAsync(0);
    test.runtime.stop();
    test.persistSessionGoal.mockRejectedValueOnce(new Error('metadata unavailable'));
    gate.resolve();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(test.persistSessionGoal).toHaveBeenCalledTimes(3);
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('keeps a continuation charged when the message tail changes without a stop', async () => {
    const gate = Promise.withResolvers();
    const messages = [assistantRecord()];
    const messageRead = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => gate.promise);
    const test = setup(vi.fn(async () => {}), { messages, messageRead });
    await test.start();
    messages.push({ id: 'msg_new', type: 'user', content: [] });
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(test.metadata.openchamber.goal.turnsUsed).toBe(1);
    expect(test.persistSessionGoal).toHaveBeenCalledTimes(1);
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('retries failed continuation accounting rollback before the next tick', async () => {
    const gate = Promise.withResolvers();
    const messageRead = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => gate.promise);
    const test = setup(vi.fn(async () => {}), { messageRead });
    await test.start();
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    await vi.advanceTimersByTimeAsync(0);
    test.persistSessionGoal.mockRejectedValueOnce(new Error('metadata unavailable'));
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'paused', turnsUsed: 0 });
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('retries a pending rollback immediately on resume', async () => {
    const gate = Promise.withResolvers();
    const messageRead = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => gate.promise);
    const test = setup(vi.fn(async () => {}), { messageRead });
    await test.start();
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    await vi.advanceTimersByTimeAsync(0);
    test.persistSessionGoal.mockRejectedValueOnce(new Error('metadata unavailable'));
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    test.metadata.openchamber.goal = { ...test.metadata.openchamber.goal, status: 'active', statusReason: 'resumed' };
    await test.runtime.notifyGoalChanged(SESSION_ID, '/project', test.metadata);
    await vi.advanceTimersByTimeAsync(0);
    expect(test.metadata.openchamber.goal.turnsUsed).toBe(0);
  });

  it('discards a queued rollback when Resume resets the turn count', async () => {
    const gate = Promise.withResolvers();
    const messageRead = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => gate.promise);
    const test = setup(vi.fn(async () => {}), { messageRead });
    await test.start();
    test.runtime.processPayload({
      type: 'session.idle',
      properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
    });
    await vi.advanceTimersByTimeAsync(0);
    test.persistSessionGoal.mockRejectedValueOnce(new Error('metadata unavailable'));
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    const writesBeforeResume = test.persistSessionGoal.mock.calls.length;
    test.metadata.openchamber.goal = { ...test.metadata.openchamber.goal, status: 'active', statusReason: 'resumed', turnsUsed: 0 };
    await test.runtime.notifyGoalChanged(SESSION_ID, '/project', test.metadata);
    await vi.advanceTimersByTimeAsync(15_000);
    const laterWrites = test.persistSessionGoal.mock.calls.slice(writesBeforeResume);
    expect(laterWrites.some((call) => 'update' in call[2])).toBe(false);
    expect(test.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'active', turnsUsed: 1 });
  });

  it('does not lock a replacement goal behind an old continuation rollback', async () => {
    const gate = Promise.withResolvers();
    const messageRead = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => gate.promise);
    const test = setup(vi.fn(async () => {}), { messageRead });
    await test.start();
    test.metadata.openchamber.goal = activeGoal({ id: 'replacement' });
    await test.runtime.notifyGoalChanged(SESSION_ID, '/project', test.metadata);
    test.persistSessionGoal.mockRejectedValueOnce(new Error('metadata unavailable'));
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(test.persistSessionGoal).toHaveBeenCalledTimes(1);
    expect(test.metadata.openchamber.goal.id).toBe('replacement');
  });

  it('does not lock a reset resume behind an old continuation rollback', async () => {
    const gate = Promise.withResolvers();
    const messageRead = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(() => gate.promise);
    const test = setup(vi.fn(async () => {}), { messageRead });
    await test.start();
    test.metadata.openchamber.goal = activeGoal({ statusReason: 'resumed' });
    await test.runtime.notifyGoalChanged(SESSION_ID, '/project', test.metadata);
    test.persistSessionGoal.mockRejectedValueOnce(new Error('metadata unavailable'));
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(test.persistSessionGoal).toHaveBeenCalledTimes(1);
  });

  it('keeps a continuation charged after a failed final message read without a stop', async () => {
    const messageRead = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('unavailable'));
    const test = setup(vi.fn(async () => {}), { messageRead });
    await test.start();
    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'active', turnsUsed: 1 });
    expect(test.persistSessionGoal).toHaveBeenCalledTimes(1);
    expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('logs the abort pause only when the guarded write lands', async () => {
    const test = setup(vi.fn(async () => {}), {
      messages: [assistantRecord({ finish: undefined, error: { type: 'aborted', message: 'Step interrupted' } })],
    });
    test.persistSessionGoal.mockResolvedValueOnce(false);
    await test.start();
    expect(test.persistSessionGoal).toHaveBeenCalledTimes(1);
    expect(console.log).not.toHaveBeenCalledWith(expect.stringContaining('paused after user abort'));
  });

  it('rechecks active status at the settlement write', async () => {
    const test = setup();
    await test.start();
    await vi.advanceTimersByTimeAsync(45_000);
    // The goal changes between the exhaustion check and settlement write read.
    test.readSessionMetadata
      .mockResolvedValueOnce(test.metadata)
      .mockResolvedValueOnce({ openchamber: { goal: activeGoal({ status: 'complete' }) } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(test.sessionRead).toHaveBeenCalledTimes(4);
    expect(test.persistSessionGoal).not.toHaveBeenCalled();
    expect(test.emitGoalNotification).not.toHaveBeenCalled();
  });

  for (const failure of ['readSessionMetadata', 'persistSessionGoal']) {
    it(`logs and stops if ${failure} fails at exhaustion`, async () => {
      const test = setup();
      test[failure].mockRejectedValue(new Error('metadata unavailable'));
      await test.start();
      await vi.advanceTimersByTimeAsync(225_000);
      expect(test.sessionRead).toHaveBeenCalledTimes(4);
      expect(test.metadata.openchamber.goal.status).toBe('active');
      expect(test.emitGoalNotification).not.toHaveBeenCalled();
      expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
      expect(console.warn).toHaveBeenCalledWith('[session-goal] tick failed:', 'metadata unavailable');
    });
  }

  for (const goal of [activeGoal({ status: 'paused' }), activeGoal({ status: 'complete' }), null, activeGoal({ id: 'goal_2' })]) {
    it(`rejects settlement if the metadata write queue sees ${goal?.status ?? 'no goal'} ${goal?.id ?? ''}`, async () => {
      const test = setup();
      test.persistSessionGoal.mockImplementationOnce(async (_sessionId, _directory, _next, canWrite) => {
        test.metadata.openchamber.goal = goal;
        return canWrite(test.metadata);
      });
      await test.start();
      await vi.advanceTimersByTimeAsync(105_000);
      expect(test.persistSessionGoal).toHaveBeenCalledTimes(1);
      expect(test.metadata.openchamber.goal).toEqual(goal);
      expect(test.emitGoalNotification).not.toHaveBeenCalled();
    });
  }

  it('keeps a later idle wakeup without running a second tick during the read', async () => {
    const gate = Promise.withResolvers();
    const sessionRead = vi.fn().mockImplementationOnce(() => gate.promise).mockResolvedValue(undefined);
    const test = setup(sessionRead);
    await test.start();
    test.runtime.processPayload(idle());
    await vi.advanceTimersByTimeAsync(15_000);
    expect(sessionRead).toHaveBeenCalledTimes(1);
    gate.reject(new Error('fetch failed'));
    await vi.advanceTimersByTimeAsync(0);
    expect(sessionRead).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(sessionRead).toHaveBeenCalledTimes(2);
    expect(test.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('honors pause and resume while a read is in flight with a fresh retry window', async () => {
    const gate = Promise.withResolvers();
    const sessionRead = vi.fn().mockRejectedValue(new Error('fetch failed'));
    const test = setup(sessionRead);
    await test.start();
    await vi.advanceTimersByTimeAsync(45_000);
    sessionRead.mockImplementationOnce(() => gate.promise);
    await vi.advanceTimersByTimeAsync(60_000);

    test.metadata.openchamber.goal = activeGoal({ status: 'paused' });
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', test.metadata);
    test.metadata.openchamber.goal = activeGoal({ statusReason: 'resumed' });
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', test.metadata);
    await vi.advanceTimersByTimeAsync(250);
    expect(sessionRead).toHaveBeenCalledTimes(4);
    gate.reject(new Error('fetch failed'));
    await vi.advanceTimersByTimeAsync(250);
    expect(sessionRead).toHaveBeenCalledTimes(5);
    expect(test.persistSessionGoal).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(sessionRead).toHaveBeenCalledTimes(6);
    expect(test.persistSessionGoal).not.toHaveBeenCalled();
  });

  for (const event of ['busy', 'pause', 'stop']) {
    it(`cancels recovery on ${event} during an in-flight read`, async () => {
      const gate = Promise.withResolvers();
      const test = setup(vi.fn(() => gate.promise));
      await test.start();
      if (event === 'stop') test.runtime.stop();
      if (event === 'pause') {
        test.metadata.openchamber.goal = activeGoal({ status: 'paused' });
        await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', test.metadata);
      }
      if (event === 'busy') {
        test.runtime.processPayload({ type: 'session.status', properties: { sessionID: SESSION_ID, status: { type: 'busy' } } });
      }
      gate.reject(new Error('fetch failed'));
      await vi.advanceTimersByTimeAsync(120_000);
      expect(test.sessionRead).toHaveBeenCalledTimes(1);
      expect(test.persistSessionGoal).not.toHaveBeenCalled();
      expect(test.emitGoalNotification).not.toHaveBeenCalled();
      expect(test.calls.some((call) => call.method === 'POST')).toBe(false);
    });
  }
});

describe('session goal tick on v2 messages', () => {
  it('blocks a goal after a non-abort assistant error', async () => {
    quiet();
    const { calls } = v2OpenCode({
      messages: [assistantRecord({ finish: 'error', error: { type: 'unknown', message: 'Provider failed' } })],
    });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const { runtime } = makeRuntime(seam);

    await runTick(runtime);

    expect(seam.persistSessionGoal.mock.calls.at(-1)?.[2]).toMatchObject({ status: 'blocked', statusReason: 'unknown' });
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('continues a resumed goal after an interrupted v2 turn', async () => {
    quiet();
    const { calls } = v2OpenCode({
      messages: [
        { id: 'msg_u1', sessionID: SESSION_ID, type: 'user', text: 'Finish the task', time: { created: 1 } },
        assistantRecord({ finish: 'error', error: { type: 'aborted', message: 'Step interrupted' } }),
      ],
    });
    const goal = activeGoal({ statusReason: 'resumed' });
    const seam = wired({ openchamber: { goal } });
    const generate = vi.fn(async () => ({ text: smallModelSays({ remaining: true }) }));
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }) });

    await runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal } });
    await vi.waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.path.endsWith('/prompt'))).toBe(true));
    expect(seam.persistSessionGoal.mock.calls.some((call) => call[2].status === 'blocked')).toBe(false);
  });

  it('reads the flat v2 assistant record, audits it, and continues on the same model and agent', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { calls } = v2OpenCode({
      messages: [
        { id: 'msg_u1', sessionID: SESSION_ID, type: 'user', text: 'Finish the task', time: { created: 1 } },
        assistantRecord(),
      ],
    });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn(async () => ({ text: smallModelSays({ remaining: true }), providerID: 'anthropic', modelID: 'claude-haiku-5' }));
    const { runtime } = makeRuntime({
      ...seam,
      getSmallModelService: async () => ({ generateSmallModelText: generate }),
    });

    await runTick(runtime);

    // The check saw the assistant's text and ran within the session's provider.
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][0]).toMatchObject({ preferredProviderID: 'anthropic', preferredModelID: 'claude-sonnet-5' });
    expect(generate.mock.calls[0][0].prompt).toContain('Done with step one.');
    // Tokens were accounted from the v2 record: input + cache.read + output.
    const written = seam.persistSessionGoal.mock.calls.at(-1)[2];
    expect(written).toMatchObject({ turnsUsed: 1, tokensUsed: 170, evaluationProviderID: 'anthropic', evaluationModelID: 'claude-haiku-5' });
    // The continuation is one plain prompt: the session keeps its own model
    // and agent, nothing is re-selected.
    const continuation = calls.filter((call) => call.method === 'POST').map((call) => [call.path, call.body]);
    expect(continuation).toEqual([
      [`/api/session/${SESSION_ID}/prompt`, { text: expect.stringContaining('Finish the task') }],
    ]);
    runtime.stop();
  });

  it.each([
    ['continues in a session an agent runs for its own work', { kind: 'operator-child', parentID: 'ses_operator' }, 1],
    ['leaves a workflow agent to its run', { kind: 'workflow-agent', parentID: 'ses_run' }, 0],
  ])('%s', async (_label, link, continuations) => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { calls } = v2OpenCode({
      messages: [
        { id: 'msg_u1', sessionID: SESSION_ID, type: 'user', text: 'Finish the task', time: { created: 1 } },
        assistantRecord(),
      ],
      sessionRecord: { metadata: { openchamber: link } },
    });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn(async () => ({ text: smallModelSays({ remaining: true }), providerID: 'anthropic', modelID: 'claude-haiku-5' }));
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }) });

    await runTick(runtime);

    expect(calls.filter((call) => call.method === 'POST' && call.path.endsWith('/prompt'))).toHaveLength(continuations);
    runtime.stop();
  });

  it('sends the mission without the turn count, which invites rationing runs', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { calls } = v2OpenCode({
      messages: [
        { id: 'msg_u1', sessionID: SESSION_ID, type: 'user', text: 'Finish the task', time: { created: 1 } },
        assistantRecord(),
      ],
    });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn(async () => ({ text: smallModelSays({ remaining: true }) }));
    const { runtime } = makeRuntime({
      ...seam,
      getSmallModelService: async () => ({ generateSmallModelText: generate }),
      getMaxAutoTurns: () => 7,
    });

    await runTick(runtime);

    const prompt = calls.find((call) => call.method === 'POST')?.body.text;
    expect(prompt).toContain('Work autonomously through the entire objective in this one run.');
    expect(prompt).not.toContain('Auto-continuations');
    runtime.stop();
  });

  it('blocks the goal once it has used the turns Settings allows', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { calls } = v2OpenCode({ messages: [assistantRecord()] });
    const seam = wired({ openchamber: { goal: activeGoal({ turnsUsed: 3 }) } });
    const generate = vi.fn(async () => ({ text: smallModelSays({ remaining: true }) }));
    const { runtime } = makeRuntime({
      ...seam,
      getSmallModelService: async () => ({ generateSmallModelText: generate }),
      getMaxAutoTurns: () => 3,
    });

    await runTick(runtime);

    expect(seam.persistSessionGoal.mock.calls.at(-1)[2]).toMatchObject({ status: 'blocked', statusReason: 'auto-continuation limit reached' });
    expect(calls.filter((call) => call.method === 'POST')).toEqual([]);
    runtime.stop();
  });

  it('falls back to 20 turns for a missing or out-of-range setting', () => {
    expect([undefined, 0, -5, 2.5, '50', 201].map(normalizeMaxAutoTurns)).toEqual([20, 20, 20, 20, 20, 20]);
    expect([1, 50, 200].map(normalizeMaxAutoTurns)).toEqual([1, 50, 200]);
  });

  it('settles the goal as complete when the report says all is done, without a continuation', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { calls } = v2OpenCode({ messages: [assistantRecord()] });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const { runtime, emitGoalNotification } = makeRuntime({
      ...seam,
      getSmallModelService: async () => ({
        generateSmallModelText: async () => ({ text: smallModelSays({ all_done: true }) }),
      }),
    });

    await runTick(runtime);

    expect(seam.persistSessionGoal.mock.calls.at(-1)[2]).toMatchObject({ status: 'complete' });
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    expect(emitGoalNotification).toHaveBeenCalledTimes(1);
    runtime.stop();
  });

  it('treats a finished compaction as a summary turn: no audit, continuation sent', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { calls } = v2OpenCode({
      messages: [
        assistantRecord(),
        { id: 'msg_c1', sessionID: SESSION_ID, type: 'compaction', status: 'completed', summary: 'Summary so far', time: { created: 30 } },
      ],
    });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn();
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }) });

    await runTick(runtime);

    expect(generate).not.toHaveBeenCalled();
    expect(calls.some((call) => call.path.endsWith('/prompt') && call.method === 'POST')).toBe(true);
    runtime.stop();
  });

  it('a compaction closes the token segment, so the goal keeps counting what came before it', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    v2OpenCode({
      messages: [
        assistantRecord(),
        { id: 'msg_c1', sessionID: SESSION_ID, type: 'compaction', status: 'completed', summary: 'Summary so far', time: { created: 30 } },
        assistantRecord({ id: 'msg_d1', tokens: { input: 30, output: 20, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 40, completed: 50 } }),
      ],
    });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const { runtime } = makeRuntime(seam);

    await runTick(runtime);

    // 170 from the turn before the compaction, 50 from the one after it.
    expect(seam.persistSessionGoal.mock.calls.at(-1)[2]).toMatchObject({ tokensUsed: 220 });
    runtime.stop();
  });

  it('waits when the session is still running or the user just sent a message', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const generate = vi.fn();
    const busy = v2OpenCode({ messages: [assistantRecord()], active: { [SESSION_ID]: { status: 'running' } } });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }) });
    await runTick(runtime);
    expect(busy.calls.some((call) => call.method === 'POST')).toBe(false);
    runtime.stop();

    const trailing = v2OpenCode({
      messages: [assistantRecord(), { id: 'msg_u2', sessionID: SESSION_ID, type: 'user', text: 'wait', time: { created: 50 } }],
    });
    const { runtime: second } = makeRuntime({ ...wired({ openchamber: { goal: activeGoal() } }), getSmallModelService: async () => ({ generateSmallModelText: generate }) });
    await runTick(second);
    expect(trailing.calls.some((call) => call.method === 'POST')).toBe(false);
    expect(generate).not.toHaveBeenCalled();
    second.stop();
  });
});

describe('session goal tick and subagents', () => {
  const child = (id) => ({ id, parentID: SESSION_ID, time: { updated: 1 } });

  it('audits with 450 historical subagents and no active sessions', async () => {
    vi.useFakeTimers();
    quiet();
    try {
      const childPages = Array.from({ length: 9 }, (_, page) =>
        Array.from({ length: 50 }, (_, index) => child(`ses_old_${page}_${index}`)));
      const server = v2OpenCode({ messages: [assistantRecord()], childPages });
      const generate = vi.fn(async () => ({ text: smallModelSays({ all_done: true }) }));
      const seam = wired({ openchamber: { goal: activeGoal() } });
      const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }) });
      await runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: activeGoal() } });
      await vi.advanceTimersByTimeAsync(1);
      expect(generate).toHaveBeenCalledTimes(1);
      expect(seam.persistSessionGoal.mock.calls.at(-1)?.[2]).toMatchObject({ status: 'complete' });
      expect(server.calls.filter((call) => call.path === '/api/session')).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits while a subagent among 450 historical children is still working', async () => {
    quiet();
    const generate = vi.fn();
    const server = v2OpenCode({
      messages: [assistantRecord()],
      active: { ses_old_8_49: { status: 'running' } },
      childPages: Array.from({ length: 9 }, (_, page) =>
        Array.from({ length: 50 }, (_, index) => child(`ses_old_${page}_${index}`))),
    });
    const { runtime } = makeRuntime({
      ...wired({ openchamber: { goal: activeGoal() } }),
      getSmallModelService: async () => ({ generateSmallModelText: generate }),
      recheckMs: 1_000,
    });
    await runTick(runtime);
    expect(server.calls.some((call) => call.path === '/api/session/ses_old_8_49')).toBe(true);
    expect(server.calls.some((call) => call.path === '/api/session')).toBe(false);
    expect(server.calls.some((call) => call.method === 'POST')).toBe(false);
    expect(generate).not.toHaveBeenCalled();
  });

  it('rechecks a working subagent and audits after it finishes without another parent event', async () => {
    quiet();
    const active = { ses_child_1: { status: 'running' } };
    const server = v2OpenCode({
      messages: [assistantRecord()],
      active,
      childPages: [[child('ses_child_1')]],
    });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn(async () => ({ text: smallModelSays({ all_done: true }) }));
    const { runtime } = makeRuntime({
      ...seam,
      getSmallModelService: async () => ({ generateSmallModelText: generate }),
      recheckMs: 5,
    });

    await runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: activeGoal() } });
    await vi.waitFor(() => {
      expect(server.calls.some((call) => call.path === '/api/session/ses_child_1')).toBe(true);
    });
    expect(generate).not.toHaveBeenCalled();

    delete active.ses_child_1;
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    // The verdict is persisted after the audit resolves, a tick later.
    await vi.waitFor(() => {
      expect(seam.persistSessionGoal.mock.calls.at(-1)?.[2]).toMatchObject({ status: 'complete' });
    });
  });

  it('does not treat an unreadable active session as "no subagents"', async () => {
    quiet();
    const generate = vi.fn();
    const server = v2OpenCode({ messages: [assistantRecord()], active: { ses_child: { status: 'running' } }, childPages: [[child('ses_child')]], childrenStatus: 500 });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const { runtime } = makeRuntime({
      ...seam,
      getSmallModelService: async () => ({ generateSmallModelText: generate }),
      recheckMs: 1_000,
    });
    await runTick(runtime);
    expect(server.calls.some((call) => call.path === '/api/session/ses_child')).toBe(true);
    expect(server.calls.some((call) => call.path.endsWith('/message'))).toBe(false);
    expect(server.calls.some((call) => call.method === 'POST')).toBe(false);
    expect(generate).not.toHaveBeenCalled();
    expect(seam.persistSessionGoal).not.toHaveBeenCalled();
  });
});

describe('session goal and background commands', () => {
  const userRecord = { id: 'msg_u1', sessionID: SESSION_ID, type: 'user', text: 'Run the tests', time: { created: 5 } };
  const shell = (startedAt, command = 'bun test') => ({
    id: `sh_${startedAt}`, status: 'running', command, cwd: '/repo', shell: 'zsh', file: '/tmp/out',
    metadata: { sessionID: SESSION_ID }, time: { started: startedAt },
  });

  it('waits for a command started this round and audits once it is gone', async () => {
    quiet();
    const shells = [shell(7)];
    const server = v2OpenCode({ messages: [userRecord, assistantRecord()], shells });
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn(async () => ({ text: smallModelSays({ all_done: true }) }));
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }), recheckMs: 5 });

    await runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: activeGoal() } });
    await vi.waitFor(() => expect(server.calls.filter((call) => call.path === '/api/shell').length).toBeGreaterThan(1));
    expect(generate).not.toHaveBeenCalled();

    shells.length = 0;
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
  });

  it('does not wait for a command from an earlier round, such as a dev server', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    try {
      quiet();
      v2OpenCode({ messages: [userRecord, assistantRecord()], shells: [shell(2, 'bun run dev'), { ...shell(8), metadata: { sessionID: 'ses_other' } }] });
      const seam = wired({ openchamber: { goal: activeGoal() } });
      const generate = vi.fn(async () => ({ text: smallModelSays({ all_done: true }) }));
      const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }) });

      await runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: activeGoal() } });
      await vi.advanceTimersByTimeAsync(1);
      expect(generate).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('audits the turn as it stands once the command has run for 30 minutes', async () => {
    quiet();
    v2OpenCode({ messages: [userRecord, assistantRecord()], shells: [shell(7, 'bun run dev')] });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn(async () => ({ text: smallModelSays({ all_done: true }) }));
    vi.spyOn(Date, 'now').mockReturnValue(7 + 30 * 60 * 1000);
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }) });

    await runTick(runtime);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(seam.persistSessionGoal.mock.calls.at(-1)?.[2]).toMatchObject({ status: 'complete' });
  });

  it('does not wait after an explicit Resume', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    try {
      quiet();
      v2OpenCode({ messages: [userRecord, assistantRecord()], shells: [shell(7)] });
      const goal = activeGoal({ turnsUsed: 1, statusReason: 'resumed' });
      const seam = wired({ openchamber: { goal } });
      const generate = vi.fn(async () => ({ text: smallModelSays({ remaining: true }) }));
      const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }) });

      await runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal } });
      await vi.advanceTimersByTimeAsync(250);
      expect(generate).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not treat an unreadable command list as "nothing running"', async () => {
    quiet();
    v2OpenCode({ messages: [userRecord, assistantRecord()], shellStatus: 500 });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn();
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }), recheckMs: 1_000 });

    await runTick(runtime);
    expect(generate).not.toHaveBeenCalled();
    expect(seam.persistSessionGoal).not.toHaveBeenCalled();
  });
});

describe('session goal and the job list of OpenCode 2.2.6+', () => {
  const userRecord = { id: 'msg_u1', sessionID: SESSION_ID, type: 'user', text: 'Run the tests', time: { created: 5 } };
  const job = (kind, startedAt, sessionID = SESSION_ID) => ({
    id: `job_${kind}_${startedAt}`, kind, sessionID, status: 'running', time: { started: startedAt }, command: 'bun test',
    childSessionID: kind === 'subagent' ? 'ses_sub' : undefined,
  });
  // A subagent two levels down: its job is listed for the whole tree, and it is no direct child.
  const liveSubagent = {
    active: { ses_sub: { type: 'running' } },
    childPages: [[{ id: 'ses_sub', parentID: 'ses_mid' }, { id: 'ses_mid', parentID: SESSION_ID }]],
  };

  it('waits for a command a subagent started this round, which the folder list missed', async () => {
    quiet();
    let jobs = [job('shell', 7, 'ses_child')];
    const server = v2OpenCode({ messages: [userRecord, assistantRecord()], jobs: () => jobs });
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn(async () => ({ text: smallModelSays({ all_done: true }) }));
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }), recheckMs: 5 });

    await runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: activeGoal() } });
    await vi.waitFor(() => expect(server.calls.filter((call) => call.path === '/api/experimental/job').length).toBeGreaterThan(1));
    expect(generate).not.toHaveBeenCalled();
    expect(server.calls.find((call) => call.path === '/api/experimental/job')?.query).toEqual({
      sessionID: SESSION_ID, descendants: 'true', status: 'running',
    });

    jobs = [];
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    expect(server.calls.some((call) => call.path === '/api/shell')).toBe(false);
  });

  it.each(['shell', 'subagent', 'image'])('reads the jobs again after the messages, so a %s of the turn just read is covered', async (kind) => {
    quiet();
    let reads = 0;
    // Empty when the tick starts; the job shows up by the time the reply is read.
    const jobs = () => (reads++ === 0 ? [] : [job(kind, 7)]);
    v2OpenCode({ messages: [userRecord, assistantRecord()], jobs, ...liveSubagent });
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn();
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }), recheckMs: 1_000 });

    await runTick(runtime);
    expect(generate).not.toHaveBeenCalled();
  });

  it('still waits for a running child session that is no OpenCode job, such as a workflow agent', async () => {
    quiet();
    v2OpenCode({
      messages: [userRecord, assistantRecord()],
      jobs: [],
      active: { ses_workflow: { type: 'running' } },
      childPages: [[{ id: 'ses_workflow', parentID: SESSION_ID }]],
    });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn();
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }), recheckMs: 1_000 });

    await runTick(runtime);
    expect(generate).not.toHaveBeenCalled();
  });

  it.each(['subagent', 'image'])('waits while a background %s runs', async (kind) => {
    quiet();
    v2OpenCode({ messages: [userRecord, assistantRecord()], jobs: [job(kind, Date.now())], ...liveSubagent });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn();
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }), recheckMs: 1_000 });

    await runTick(runtime);
    expect(generate).not.toHaveBeenCalled();
  });

  it('does not wait for a subagent OpenCode still lists as running after its session stopped', async () => {
    quiet();
    v2OpenCode({ messages: [userRecord, assistantRecord()], jobs: [job('subagent', 7)] });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn(async () => ({ text: smallModelSays({ all_done: true }) }));
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }), recheckMs: 1_000 });

    await runTick(runtime);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('does not wait for a command from an earlier round', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    try {
      quiet();
      v2OpenCode({ messages: [userRecord, assistantRecord()], jobs: [job('shell', 2)] });
      const seam = wired({ openchamber: { goal: activeGoal() } });
      const generate = vi.fn(async () => ({ text: smallModelSays({ all_done: true }) }));
      const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }) });

      await runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: activeGoal() } });
      await vi.advanceTimersByTimeAsync(1);
      expect(generate).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('session goal and work that will wake the session', () => {
  const userRecord = { id: 'msg_u1', sessionID: SESSION_ID, type: 'user', text: 'Wait for it', time: { created: 5 } };
  const directories = [];
  const stoppable = [];

  afterEach(async () => {
    for (const runtime of stoppable.splice(0)) runtime.stop();
    await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
  });

  const scriptWait = (sessionID = SESSION_ID) => ({
    id: 'wait_script0001', sessionID, directory: '/repo', guestId: null, extensionName: null, type: 'script', title: 'Script',
    label: 'every 5 minutes', args: { code: 'return null', minutes: 5, hours: 1 }, state: { automationID: 'aut_1' },
    startedAt: 1_000, nextCheckAt: 10_000_000, failingSince: null, wake: null,
  });
  const pull = (sessionID = SESSION_ID) => ({ sessionID, waitId: 'pr_1', title: 'Pull request #1' });
  const run = (parentSessionId = SESSION_ID, state = 'running') => ({ parentSessionId, id: `run_${parentSessionId}_${state}`, name: 'audit', state });
  const startTimer = (test) => test.extensionWaits.startWait({ sessionID: SESSION_ID, directory: '/repo', source: 'timer', args: { minutes: 1 } });

  // The goal asks the real result follower, which reads the real wait runtime and its own `ownWork` children.
  const setup = async ({ waits = [], pulls = [], runs = [], followers = [], goal = activeGoal(), readArchiveState, server = {} } = {}) => {
    vi.useFakeTimers({ now: 1_000 });
    quiet();
    const messages = [userRecord, assistantRecord()];
    const jobs = [];
    v2OpenCode({ messages, jobs: () => jobs, ...server });
    const openCode = globalThis.fetch;
    const posts = [];
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      const kind = /\/(synthetic|prompt)$/.exec(new URL(String(input)).pathname)?.[1];
      if (!kind) return openCode(input, init);
      posts.push(kind);
      return Response.json({ data: {} });
    }));
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-goal-waits-'));
    directories.push(dataDir);
    await fs.writeFile(path.join(dataDir, 'extension-waits.json'), JSON.stringify({ version: 1, waits }));
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({
      version: 1,
      entries: followers.map((follower, index) => ({ id: `dispatch-${index}`, parentSessionId: SESSION_ID, dispatchedAt: 1, follow: true, ...follower })),
    }));
    const connection = { buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`, getOpenCodeAuthHeaders: () => ({}) };
    const extensionWaits = createExtensionWaitsRuntime({
      ...connection, dataDir, persistPath: path.join(dataDir, 'extensions.json'), listGuests: async () => [], proxyServiceRequest: vi.fn(), readArchiveState,
    });
    const dispatch = createDispatchResultsRuntime({
      ...connection, dataDir,
      globalEventHub: { subscribeEvent: () => () => {}, subscribeStatus: () => () => {} },
      ownWorkSources: () => ({
        extensionWaits,
        prWatch: { listWaits: async (sessionID) => pulls.filter((entry) => entry.sessionID === sessionID) },
        workflows: { list: async ({ sessionId }) => runs.filter((entry) => entry.parentSessionId === sessionId) },
        waitsOnAnswer: () => false,
      }),
    });
    stoppable.push(extensionWaits, dispatch);
    await Promise.all([extensionWaits.load(), dispatch.load()]);
    const metadata = { openchamber: { goal } };
    const seam = wired(metadata);
    seam.persistSessionGoal.mockImplementation(async (_sessionId, _directory, next) => {
      metadata.openchamber.goal = next;
      return true;
    });
    const generate = vi.fn(async () => ({ text: smallModelSays({ remaining: true }) }));
    const { runtime } = makeRuntime({
      ...seam,
      idleQuietMs: 1_000,
      kickoffQuietMs: 1_000,
      recheckMs: 1_000,
      awaitsWake: (sessionId, active) => dispatch.awaitsWake(sessionId, active),
      getSmallModelService: async () => ({ generateSmallModelText: generate }),
    });
    await runtime.notifyGoalChanged(SESSION_ID, '/repo', metadata);
    const pass = async (ms) => {
      for (let left = ms; left > 0; left -= 500) await vi.advanceTimersByTimeAsync(500);
    };
    return { runtime, messages, jobs, extensionWaits, dispatch, pulls, runs, posts, generate, metadata, pass };
  };

  it.each([
    ['its own timer', {}, startTimer, (test) => test.extensionWaits.stopWaits(SESSION_ID)],
    ['a script wait', { waits: [scriptWait()] }, null, (test) => test.extensionWaits.stopWaits(SESSION_ID)],
    ['a pull request wait', { pulls: [pull()] }, null, (test) => test.pulls.splice(0)],
    ['a running workflow', { runs: [run()] }, null, (test) => test.runs.splice(0)],
    ['an ownWork child that has not answered', { followers: [{ sessionId: 'ses_child', awaitingTurn: true }] }, null,
      (test) => test.dispatch.unregister('dispatch-0')],
    ['an ownWork child whose answer is held while its command runs', { followers: [{ sessionId: 'ses_child', held: { since: 1, bodies: ['Running the tests'] } }] }, null,
      (test) => test.dispatch.unregister('dispatch-0')],
    ['an ownWork child that reported waiting', { followers: [{ sessionId: 'ses_child', waiting: { since: 1, at: 1, minutes: 5, waitingFor: 'the tests', summary: 'Running', checkIns: 0 } }] }, null,
      (test) => test.dispatch.unregister('dispatch-0')],
  ])('holds for %s and goes on once that has ended', async (_name, options, start, end) => {
    const test = await setup(options);
    await start?.(test);

    await test.pass(5_000);
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.posts).toEqual([]);

    await end(test);
    await test.pass(3_000);
    expect(test.posts).toEqual(['prompt']);
  });

  it('holds while a fired timer has not woken the session yet, and goes on after the wake', async () => {
    const archive = Promise.withResolvers();
    const test = await setup({ readArchiveState: () => archive.promise });
    await startTimer(test);

    await test.pass(65_000);
    expect(test.extensionWaits.snapshot().waits).toEqual([expect.objectContaining({ status: 'waking' })]);
    expect(test.posts).toEqual([]);

    archive.resolve('active');
    await vi.waitFor(() => expect(test.extensionWaits.snapshot().waits).toEqual([]));
    await test.pass(3_000);
    expect(test.posts).toEqual(['synthetic', 'prompt']);
  });

  it('goes on once, six hours after a turn whose wait never ends, and holds again after the next turn', async () => {
    const sixHours = 6 * 60 * 60 * 1000;
    const test = await setup({ pulls: [pull()] });
    const turnEndedAt = test.messages[1].time.completed;

    vi.setSystemTime(turnEndedAt + sixHours - 10_000);
    await test.pass(3_000);
    expect(test.posts).toEqual([]);

    vi.setSystemTime(turnEndedAt + sixHours);
    await test.pass(1_000);
    expect(test.posts).toEqual(['prompt']);

    const answeredAt = Date.now();
    test.messages.push(
      { ...userRecord, id: 'msg_u2', time: { created: answeredAt } },
      assistantRecord({ id: 'msg_a2', time: { created: answeredAt, completed: answeredAt } }),
    );
    test.runtime.processPayload(idle());
    await test.pass(5_000);
    expect(test.posts).toEqual(['prompt']);
    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'active', turnsUsed: 1 });

    vi.setSystemTime(answeredAt + sixHours - 10_000);
    await test.pass(3_000);
    expect(test.posts).toEqual(['prompt']);

    vi.setSystemTime(answeredAt + sixHours);
    await test.pass(1_000);
    expect(test.posts).toEqual(['prompt', 'prompt']);
    await test.pass(3_000);
    expect(test.posts).toEqual(['prompt', 'prompt']);
  });

  it('checks once more when a workflow has ended without its message, then judges', async () => {
    const test = await setup({ runs: [run()] });
    await test.pass(3_000);
    test.runs.splice(0);

    await test.pass(1_000);
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.posts).toEqual([]);

    await test.pass(1_000);
    expect(test.posts).toEqual(['prompt']);
  });

  it('checks once more when the workflow ends right after a check that held for its busy agent', async () => {
    const active = { ses_agent: { type: 'running' } };
    const childPages = [[{ id: 'ses_agent', metadata: { openchamber: { kind: 'workflow-agent', parentID: SESSION_ID } } }]];
    const test = await setup({ runs: [run()], server: { active: () => active, childPages } });
    await test.pass(3_000);
    expect(test.posts).toEqual([]);
    test.runs.splice(0);
    await test.pass(1_000);
    delete active.ses_agent;

    await test.pass(1_000);
    expect(test.posts).toEqual([]);
    await test.pass(1_000);
    expect(test.posts).toEqual(['prompt']);
  });

  it('judges at once when a shell that took over from a wait ends', async () => {
    const test = await setup({ runs: [run()] });
    await test.pass(3_000);
    test.jobs.push({ id: 'job_1', kind: 'shell', sessionID: SESSION_ID, status: 'running', time: { started: 1_000 }, command: 'bun test' });
    test.runs.splice(0);
    await test.pass(3_000);
    expect(test.posts).toEqual([]);

    test.jobs.splice(0);
    await test.pass(1_000);
    expect(test.posts).toEqual(['prompt']);
  });

  it('does not hold for what will not wake this session', async () => {
    const test = await setup({
      waits: [scriptWait('ses_other')],
      pulls: [pull('ses_other')],
      runs: [run('ses_other'), run(SESSION_ID, 'completed'), run(SESSION_ID, 'awaiting-approval')],
      followers: [
        { parentSessionId: 'ses_other', sessionId: 'ses_theirs', awaitingTurn: true },
        { sessionId: 'ses_answered' },
        // Its answer went out after 30 minutes with the list of what still runs, such as a dev server.
        { sessionId: 'ses_watched', watching: true },
        // Two check-ins did not end its wait: the parent was told and nothing watches it any more.
        { sessionId: 'ses_overdue', waiting: { since: 1, at: 1, minutes: 5, waitingFor: 'the build', summary: 'Building', checkIns: 2, escalated: true } },
      ],
    });

    await test.pass(3_000);
    expect(test.posts).toEqual(['prompt']);
  });

  it('sends nothing while the waits cannot be read, and blocks after the retries', async () => {
    const test = await setup({ pulls: null });

    await test.pass(12_000);
    expect(test.posts).toEqual([]);
    expect(test.metadata.openchamber.goal).toMatchObject({ status: 'blocked', statusReason: 'Session activity could not be read after repeated attempts. Resume to try again.' });
  });

  it('goes on at once after an explicit Resume, whatever it waits for', async () => {
    const test = await setup({ goal: activeGoal({ turnsUsed: 1, statusReason: 'resumed' }), pulls: [pull()] });

    await test.pass(1_000);
    expect(test.posts).toEqual(['prompt']);
  });
});

describe('session goal recovery after connecting', () => {
  it('ticks the active goals among the newest root sessions', async () => {
    quiet();
    const server = v2OpenCode({ messages: [assistantRecord()] });
    const fetchMock = globalThis.fetch;
    const listed = [
      { id: SESSION_ID, location: { directory: '/repo' }, metadata: { openchamber: { goal: activeGoal({ turnsUsed: 3 }) } } },
      { id: 'ses_paused', location: { directory: '/repo' }, metadata: { openchamber: { goal: activeGoal({ status: 'paused' }) } } },
      { id: 'ses_plain', location: { directory: '/repo' } },
    ];
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/session' && url.searchParams.get('parentID') === 'null') {
        server.calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: 'GET', body: null });
        return Response.json({ data: listed, cursor: {} });
      }
      return fetchMock(input, init);
    }));
    const seam = wired({ openchamber: { goal: activeGoal({ turnsUsed: 3 }) } });
    const generate = vi.fn(async () => ({ text: smallModelSays({ all_done: true }) }));
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }) });

    await runtime.recoverActiveGoals();
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    const list = server.calls.find((call) => call.query.parentID === 'null');
    expect(list.query).toMatchObject({ archived: 'false', order: 'desc', limit: '50' });
    const sessionReads = server.calls.filter((call) => call.path.startsWith('/api/session/ses_'));
    expect(sessionReads.every((call) => call.path.startsWith(`/api/session/${SESSION_ID}`))).toBe(true);
  });
});

describe('session goal progress check', () => {
  it('uses built-in check limits until Custom is selected and starts Custom at 60 seconds', () => {
    expect(readAuditTimeoutMs({})).toBeUndefined();
    expect(readAuditTimeoutMs({ sessionGoalAuditTimeout: 'default', sessionGoalAuditTimeoutSeconds: 360 })).toBeUndefined();
    expect(readAuditTimeoutMs({ sessionGoalAuditTimeout: 'custom' })).toBe(60_000);
    expect(readAuditTimeoutMs({ sessionGoalAuditTimeout: 'custom', sessionGoalAuditTimeoutSeconds: 360 })).toBe(360_000);
    expect(readAuditTimeoutMs({ sessionGoalAuditTimeout: 'custom', sessionGoalAuditTimeoutSeconds: 3601 })).toBeUndefined();
  });

  it('asks Jev when it is the checker and a provider answers, and settles on its word', async () => {
    quiet();
    const { calls } = v2OpenCode({ messages: [assistantRecord()] });
    const seam = wired({ openchamber: { goal: activeGoal({ evaluationProviderID: 'anthropic', evaluationModelID: 'claude-haiku-5' }) } });
    const jev = { ask: vi.fn(async () => jevSays({ all_done: 0.9 })) };
    const { runtime, getSmallModelService } = makeRuntime({ ...seam, jev, classifierEndpoint: async () => JEV_ENDPOINT });

    await runTick(runtime);

    const [request, endpoint, options] = jev.ask.mock.calls[0];
    expect(endpoint).toBe(JEV_ENDPOINT);
    expect(options.timeoutMs).toBeUndefined();
    expect(request.state).toEqual({ objective: 'Finish the task', answer: 'Done with step one.' });
    expect(Object.keys(request.questions)).toEqual(['all_done', 'remaining', 'needs_user']);
    expect(getSmallModelService).not.toHaveBeenCalled();
    // Jev has no provider: a leftover small-model provider must not be paired with Jev's model.
    expect(seam.persistSessionGoal.mock.calls.at(-1)[2]).toMatchObject({ status: 'complete', evaluationProviderID: '', evaluationModelID: 'jev-1.13-free' });
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('keeps going while the report names work the agent still has to do', async () => {
    quiet();
    const { calls } = v2OpenCode({ messages: [assistantRecord()] });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const jev = { ask: vi.fn(async () => jevSays({ all_done: 0.9, remaining: 0.8 })) };
    const { runtime } = makeRuntime({ ...seam, jev, classifierEndpoint: async () => JEV_ENDPOINT });

    await runTick(runtime);

    expect(seam.persistSessionGoal.mock.calls.at(-1)[2]).toMatchObject({ status: 'active', turnsUsed: 1 });
    expect(calls.some((call) => call.path.endsWith('/prompt') && call.method === 'POST')).toBe(true);
  });

  it('settles as blocked on the first turn that waits for the user, without a continuation', async () => {
    quiet();
    const { calls } = v2OpenCode({ messages: [assistantRecord()] });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const jev = { ask: vi.fn(async () => jevSays({ all_done: 0.9, needs_user: 0.9 })) };
    const { runtime, emitGoalNotification } = makeRuntime({ ...seam, jev, classifierEndpoint: async () => JEV_ENDPOINT });

    await runTick(runtime);

    expect(seam.persistSessionGoal.mock.calls.at(-1)[2]).toMatchObject({ status: 'blocked', statusReason: 'waiting for user input' });
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    expect(emitGoalNotification).toHaveBeenCalledTimes(1);
  });

  it('checks with the small model when Jev fails this time', async () => {
    quiet();
    v2OpenCode({ messages: [assistantRecord()] });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const jev = { ask: vi.fn(async () => { throw new Error('Jev responded 503'); }) };
    const generate = vi.fn(async () => ({ text: smallModelSays({ all_done: true }), providerID: 'anthropic', modelID: 'claude-haiku-5' }));
    const { runtime } = makeRuntime({
      ...seam,
      jev,
      classifierEndpoint: async () => JEV_ENDPOINT,
      getSmallModelService: async () => ({ generateSmallModelText: generate }),
    });

    await runTick(runtime);

    expect(jev.ask).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(seam.persistSessionGoal.mock.calls.at(-1)[2]).toMatchObject({ status: 'complete', evaluationModelID: 'claude-haiku-5' });
  });

  it('never asks Jev when the user picked the small model', async () => {
    quiet();
    v2OpenCode({ messages: [assistantRecord()] });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const jev = { ask: vi.fn() };
    const generate = vi.fn(async () => ({ text: smallModelSays({ remaining: true }), providerID: 'anthropic', modelID: 'claude-haiku-5' }));
    const { runtime } = makeRuntime({
      ...seam,
      jev,
      classifierEndpoint: async () => JEV_ENDPOINT,
      getChecker: () => 'small-model',
      getSmallModelService: async () => ({ generateSmallModelText: generate }),
    });

    await runTick(runtime);

    expect(jev.ask).not.toHaveBeenCalled();
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('counts a small-model reply that is not the asked-for JSON as no check', async () => {
    quiet();
    const { calls } = v2OpenCode({ messages: [assistantRecord()] });
    const seam = wired({ openchamber: { goal: activeGoal() } });
    const generate = vi.fn(async () => ({ text: '{"verdict":"complete"}' }));
    const { runtime } = makeRuntime({ ...seam, getSmallModelService: async () => ({ generateSmallModelText: generate }) });

    await runTick(runtime);

    // One unchecked continuation is tolerated; the goal is not settled on a guess.
    expect(seam.persistSessionGoal.mock.calls.at(-1)[2]).toMatchObject({ status: 'active', auditFailStreak: 1 });
    expect(calls.some((call) => call.path.endsWith('/prompt') && call.method === 'POST')).toBe(true);
  });

  it('makes the second failed progress check on its own and settles, without another session event', async () => {
    vi.useFakeTimers();
    try {
      quiet();
      v2OpenCode({ messages: [assistantRecord()] });
      const upstreamFetch = globalThis.fetch;
      vi.stubGlobal('fetch', vi.fn(async (input, init) => {
        if (new URL(String(input)).pathname.endsWith('/prompt')) {
          return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return upstreamFetch(input, init);
      }));

      let stored = activeGoal();
      const seam = {
        readSessionMetadata: vi.fn(async () => ({ openchamber: { goal: stored } })),
        persistSessionGoal: vi.fn(async (_sessionId, _directory, goal) => { stored = goal; }),
      };
      const generate = vi.fn(async () => ({ text: '{"verdict":"complete"}' }));
      const { runtime } = makeRuntime({
        ...seam,
        getSmallModelService: async () => ({ generateSmallModelText: generate }),
      });

      await runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: stored } });
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(1);

      expect(generate).toHaveBeenCalledTimes(2);
      expect(stored).toMatchObject({
        status: 'blocked',
        statusReason: 'progress audit unavailable',
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('session goal recovery after an unchecked continuation', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
    quiet();
  });

  afterEach(() => vi.useRealTimers());

  // A checker that never answers, an OpenCode whose /prompt answers as
  // `onPrompt` says, and a goal store the runtime really writes to.
  const setup = ({ messages, active = {}, auditTimeoutMs, ask, classifierEndpoint = () => ask ? JEV_ENDPOINT : null, goal = activeGoal(), onPrompt = () => Response.json({}), listed = null, onMessages = () => null, sessionRead }) => {
    const server = v2OpenCode({ messages, active: () => active.value ?? {}, sessionRead });
    const upstream = globalThis.fetch;
    const prompts = [];
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/prompt')) {
        prompts.push(url.pathname);
        return onPrompt();
      }
      if (url.pathname.endsWith('/message')) {
        const replaced = onMessages();
        if (replaced) return replaced;
      }
      if (listed && url.pathname === '/api/session' && url.searchParams.get('parentID') === 'null') {
        return Response.json({ data: listed(), cursor: {} });
      }
      return upstream(input, init);
    }));
    const store = { goal };
    const seam = {
      readSessionMetadata: vi.fn(async () => ({ openchamber: { goal: store.goal } })),
      persistSessionGoal: vi.fn(async (_sessionId, _directory, next) => {
        if (next.update) {
          const updated = next.update({ openchamber: { goal: store.goal } });
          if (updated) store.goal = updated;
        } else {
          store.goal = next;
        }
      }),
    };
    const generate = vi.fn(async () => ({ text: 'not the asked-for JSON' }));
    const { runtime } = makeRuntime({
      ...seam,
      getAuditTimeoutMs: () => auditTimeoutMs,
      classifierEndpoint,
      jev: ask ? { ask } : null,
      getSmallModelService: async () => ({ generateSmallModelText: generate }),
    });
    return { ...server, runtime, store, prompts, generate };
  };

  it.each([undefined, 90_000])('hands the configured audit deadline %s to the evaluator request', async (auditTimeoutMs) => {
    const test = setup({ messages: [assistantRecord()], auditTimeoutMs });
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: test.store.goal } });
    await vi.advanceTimersByTimeAsync(1);
    expect(test.generate).toHaveBeenCalledTimes(1);
    const [options] = test.generate.mock.calls[0];
    expect(options).not.toHaveProperty('noDeadline');
    expect(options.timeoutMs).toBe(auditTimeoutMs);
  });

  it.each(['Jev', 'small model'])('accepts the %s audit at 330 seconds with a 360-second budget', async (checker) => {
    const reply = Promise.withResolvers();
    const ask = checker === 'Jev' ? vi.fn(() => reply.promise) : undefined;
    const test = setup({ messages: [assistantRecord()], auditTimeoutMs: 360_000, ask });
    test.generate.mockImplementation(() => reply.promise);

    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: test.store.goal } });
    await vi.advanceTimersByTimeAsync(330_001);
    reply.resolve(ask ? jevSays({ all_done: 0.99 }) : { text: smallModelSays({ all_done: true }) });
    await vi.advanceTimersByTimeAsync(0);

    expect(test.store.goal.status).toBe('complete');
    if (ask) expect(ask).toHaveBeenCalledTimes(1);
    expect(test.generate).toHaveBeenCalledTimes(ask ? 0 : 1);
    expect(test.prompts).toHaveLength(0);
  });

  it('gives fallback only the time left after an early classifier failure', async () => {
    const classifier = Promise.withResolvers();
    const ask = vi.fn(() => classifier.promise);
    const test = setup({ messages: [assistantRecord()], auditTimeoutMs: 360_000, ask });
    test.generate.mockImplementation(({ signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: test.store.goal } });
    await vi.advanceTimersByTimeAsync(330_001);
    classifier.reject(new Error('upstream closed'));
    await vi.advanceTimersByTimeAsync(0);

    expect(test.generate).toHaveBeenCalledTimes(1);
    const [{ signal, timeoutMs }] = test.generate.mock.calls[0];
    expect(timeoutMs).toBe(30_000);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(signal.aborted).toBe(true);
    expect(test.store.goal.auditFailStreak).toBe(1);
  });

  it('counts a classifier that spends the whole budget without starting fallback', async () => {
    const ask = vi.fn((_request, _endpoint, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    const test = setup({ messages: [assistantRecord()], auditTimeoutMs: 360_000, ask });
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: test.store.goal } });
    await vi.advanceTimersByTimeAsync(360_001);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.store.goal.auditFailStreak).toBe(1);
  });

  it('expires a stalled classifier endpoint lookup without starting either evaluator', async () => {
    const lookup = Promise.withResolvers();
    const classifierEndpoint = vi.fn(() => lookup.promise);
    const ask = vi.fn();
    const test = setup({ messages: [assistantRecord()], auditTimeoutMs: 1_000, ask, classifierEndpoint });
    test.runtime.processPayload(idle());
    await vi.advanceTimersByTimeAsync(1);
    expect(classifierEndpoint).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(test.store.goal.auditFailStreak).toBe(1);
    lookup.resolve(JEV_ENDPOINT);
    await vi.advanceTimersByTimeAsync(0);
    expect(ask).not.toHaveBeenCalled();
    expect(test.generate).not.toHaveBeenCalled();
  });

  it('checks an edited goal while its earlier endpoint lookup is still pending', async () => {
    const lookup = Promise.withResolvers();
    const classifierEndpoint = vi.fn().mockReturnValueOnce(lookup.promise).mockResolvedValue(JEV_ENDPOINT);
    const ask = vi.fn(async () => jevSays({ all_done: 0.99 }));
    const test = setup({ messages: [assistantRecord()], auditTimeoutMs: 1_000, ask, classifierEndpoint });
    test.runtime.processPayload(idle());
    await vi.advanceTimersByTimeAsync(1);
    expect(classifierEndpoint).toHaveBeenCalledTimes(1);

    test.store.goal = { ...test.store.goal, objective: 'Revised objective', statusReason: 'resumed' };
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: test.store.goal } });
    await vi.advanceTimersByTimeAsync(250);
    expect(test.store.goal).toMatchObject({ status: 'complete', auditFailStreak: 0 });
    expect(ask.mock.calls[0][0].state.objective).toBe('Revised objective');

    lookup.resolve(JEV_ENDPOINT);
    await vi.advanceTimersByTimeAsync(0);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(test.generate).not.toHaveBeenCalled();
  });

  it.each(['pause', 'stop', 'clear', 'edit'])('cancels a live classifier audit on %s before accepting it or falling back', async (action) => {
    const pending = Promise.withResolvers();
    const ask = vi.fn(() => pending.promise);
    const test = setup({ messages: [assistantRecord()], auditTimeoutMs: 360_000, ask, goal: activeGoal({ turnsUsed: 1, auditFailStreak: 1 }) });
    test.runtime.processPayload(idle());
    await vi.advanceTimersByTimeAsync(1);
    const [, , { signal }] = ask.mock.calls[0];
    if (action === 'stop') {
      test.runtime.processPayload({
        type: 'session.idle',
        properties: { sessionID: SESSION_ID, aborted: true, reason: 'user' },
      });
    } else {
      test.store.goal = action === 'clear' ? null : {
        ...test.store.goal,
        ...(action === 'pause' ? { status: 'paused' } : { objective: 'Revised objective', statusReason: 'resumed' }),
      };
      await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: test.store.goal } });
    }
    expect(signal.aborted).toBe(true);
    // Even an upstream that returns a late result after cancellation cannot
    // complete the edited goal or trigger fallback for the abandoned audit.
    if (action === 'edit') pending.resolve(jevSays({ all_done: 0.99 }));
    else pending.reject(new Error('cancelled'));
    await vi.advanceTimersByTimeAsync(0);
    expect(test.generate).not.toHaveBeenCalled();
    expect(test.prompts).toHaveLength(0);
    if (action === 'clear') expect(test.store.goal).toBeNull();
    else expect(test.store.goal.auditFailStreak).toBe(1);
    if (action === 'stop') expect(test.store.goal.status).toBe('paused');
    expect(test.store.goal?.status).not.toBe('complete');
  });

  it('cancels small-model fallback on shutdown without counting it as unavailable', async () => {
    const test = setup({ messages: [assistantRecord()], auditTimeoutMs: 360_000 });
    test.generate.mockImplementation(({ signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }));
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: test.store.goal } });
    await vi.advanceTimersByTimeAsync(1);
    const [{ signal }] = test.generate.mock.calls[0];
    test.runtime.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(signal.aborted).toBe(true);
    expect(test.generate).toHaveBeenCalledTimes(1);
    expect(test.store.goal.auditFailStreak ?? 0).toBe(0);
    expect(test.store.goal).toMatchObject({ status: 'active' });
  });

  it('rechecks after a rejected continuation and settles without sending it again', async () => {
    const test = setup({
      messages: [assistantRecord()],
      onPrompt: () => new Response('upstream down', { status: 502 }),
    });

    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: test.store.goal } });
    await vi.advanceTimersByTimeAsync(50);

    expect(test.generate).toHaveBeenCalledTimes(2);
    expect(test.prompts).toHaveLength(1);
    expect(test.store.goal).toMatchObject({ status: 'blocked', statusReason: 'progress audit unavailable', turnsUsed: 1 });
  });

  it('keeps rechecking through a busy turn that ends without an idle event, then audits its reply', async () => {
    const messages = [assistantRecord()];
    const active = { value: {} };
    const test = setup({
      messages,
      active,
      onPrompt: () => {
        messages.push({ id: 'msg_u2', sessionID: SESSION_ID, type: 'user', text: 'Continue', time: { created: 30 } });
        active.value = { [SESSION_ID]: { type: 'busy' } };
        return Response.json({});
      },
    });

    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: test.store.goal } });
    await vi.advanceTimersByTimeAsync(1);
    expect(test.prompts).toHaveLength(1);
    test.runtime.processPayload({ type: 'session.status', properties: { sessionID: SESSION_ID, status: { type: 'busy' } } });
    await vi.advanceTimersByTimeAsync(50);
    expect(test.generate).toHaveBeenCalledTimes(1);
    expect(test.store.goal).toMatchObject({ status: 'active', auditFailStreak: 1 });

    messages.push(assistantRecord({ id: 'msg_a2', time: { created: 31, completed: 40 } }));
    active.value = {};
    await vi.advanceTimersByTimeAsync(50);

    expect(test.generate).toHaveBeenCalledTimes(2);
    expect(test.prompts).toHaveLength(1);
    expect(test.store.goal).toMatchObject({ status: 'blocked', statusReason: 'progress audit unavailable' });
  });

  it('after a restart, waits a bounded time for the reply to a pending continuation, then blocks without resending', async () => {
    const goal = activeGoal({ turnsUsed: 1, auditFailStreak: 1, lastAccountedMessageID: 'msg_a1' });
    const messages = [
      assistantRecord(),
      { id: 'msg_u2', sessionID: SESSION_ID, type: 'user', text: 'Continue', time: { created: 30 } },
    ];
    const test = setup({
      messages,
      goal,
      listed: () => [{ id: SESSION_ID, location: { directory: '/repo' }, metadata: { openchamber: { goal } } }],
    });

    await test.runtime.recoverActiveGoals();
    await vi.advanceTimersByTimeAsync(1);
    expect(test.store.goal).toMatchObject({ status: 'active' });
    await vi.advanceTimersByTimeAsync(50);

    expect(test.generate).not.toHaveBeenCalled();
    expect(test.prompts).toHaveLength(0);
    expect(test.store.goal).toMatchObject({
      status: 'blocked',
      statusReason: 'The last turn left no reply to check. Send a message, or Resume to check again.',
      turnsUsed: 1,
      auditFailStreak: 0,
    });

    // Resume with the same stuck tail checks again instead of sitting on Evaluating.
    test.store.goal = { ...test.store.goal, status: 'active', statusReason: 'resumed' };
    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: test.store.goal } });
    await vi.advanceTimersByTimeAsync(400);

    expect(test.prompts).toHaveLength(0);
    expect(test.store.goal).toMatchObject({
      status: 'blocked',
      statusReason: 'The last turn left no reply to check. Send a message, or Resume to check again.',
    });
  });

  it.each([
    ['a prompt nobody answered', { id: 'msg_u2', sessionID: SESSION_ID, type: 'user', text: 'Go on', time: { created: 30 } }],
    ['a reply that never finished', assistantRecord({ id: 'msg_a2', finish: undefined, time: { created: 30 } })],
  ])('blocks with a reason when a turn that died left %s, though no continuation was pending', async (_name, tail) => {
    const goal = activeGoal({ turnsUsed: 1, lastAccountedMessageID: 'msg_a1' });
    const test = setup({
      messages: [assistantRecord(), tail],
      goal,
      listed: () => [{ id: SESSION_ID, location: { directory: '/repo' }, metadata: { openchamber: { goal } } }],
    });

    await test.runtime.recoverActiveGoals();
    await vi.advanceTimersByTimeAsync(1);
    expect(test.store.goal).toMatchObject({ status: 'active' });
    await vi.advanceTimersByTimeAsync(50);

    expect(test.generate).not.toHaveBeenCalled();
    expect(test.prompts).toHaveLength(0);
    expect(test.store.goal).toMatchObject({
      status: 'blocked',
      statusReason: 'The last turn left no reply to check. Send a message, or Resume to check again.',
      turnsUsed: 1,
    });
  });

  it('leaves the goal active when the tail is a note that woke nobody', async () => {
    const goal = activeGoal({ turnsUsed: 1, lastAccountedMessageID: 'msg_a1' });
    const test = setup({
      messages: [assistantRecord(), { id: 'msg_s2', sessionID: SESSION_ID, type: 'synthetic', text: 'The child waits on its timer.', time: { created: 30 } }],
      goal,
      listed: () => [{ id: SESSION_ID, location: { directory: '/repo' }, metadata: { openchamber: { goal } } }],
    });

    await test.runtime.recoverActiveGoals();
    await vi.advanceTimersByTimeAsync(400);

    expect(test.generate).not.toHaveBeenCalled();
    expect(test.prompts).toHaveLength(0);
    expect(test.store.goal).toMatchObject({ status: 'active', turnsUsed: 1 });
  });

  it('rechecks when the tail cannot be read before the continuation, without sending it', async () => {
    let messageReads = 0;
    const test = setup({
      messages: [assistantRecord()],
      onMessages: () => {
        messageReads += 1;
        return messageReads === 2 ? new Response('unavailable', { status: 503 }) : null;
      },
    });

    await test.runtime.notifyGoalChanged(SESSION_ID, '/repo', { openchamber: { goal: test.store.goal } });
    await vi.advanceTimersByTimeAsync(50);

    expect(test.generate).toHaveBeenCalledTimes(2);
    expect(test.prompts).toHaveLength(0);
    expect(test.store.goal).toMatchObject({ status: 'blocked', statusReason: 'progress audit unavailable' });
  });

  it('keeps rechecking when a busy event arrives while a recovery tick reads the session', async () => {
    const goal = activeGoal({ turnsUsed: 1, auditFailStreak: 1, lastAccountedMessageID: 'msg_a1' });
    const messages = [
      assistantRecord(),
      { id: 'msg_u2', sessionID: SESSION_ID, type: 'user', text: 'Continue', time: { created: 30 } },
    ];
    let release = () => {};
    let gated = true;
    const test = setup({
      messages,
      goal,
      listed: () => [{ id: SESSION_ID, location: { directory: '/repo' }, metadata: { openchamber: { goal } } }],
      sessionRead: () => (gated ? new Promise((resolve) => { release = resolve; }) : Promise.resolve()),
    });

    await test.runtime.recoverActiveGoals();
    await vi.advanceTimersByTimeAsync(1);
    test.runtime.processPayload({ type: 'session.status', properties: { sessionID: SESSION_ID, status: { type: 'busy' } } });
    await vi.advanceTimersByTimeAsync(0);
    gated = false;
    release();
    messages.push(assistantRecord({ id: 'msg_a2', time: { created: 31, completed: 40 } }));
    await vi.advanceTimersByTimeAsync(50);

    expect(test.generate).toHaveBeenCalledTimes(1);
    expect(test.prompts).toHaveLength(0);
    expect(test.store.goal).toMatchObject({ status: 'blocked', statusReason: 'progress audit unavailable' });
  });
});

describe('session goal runtime', () => {
  it('looks the directory up when a UI patch does not name one', async () => {
    const seam = wired();
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ location: { directory: '/resolved' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);
    const { runtime } = makeRuntime(seam);

    await runtime.notifyGoalChanged('ses_1', '', { openchamber: { goal: activeGoal() } });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/session/ses_1');
    runtime.stop();
  });

  it('does not arm for a goal that is not active or already under way', async () => {
    const seam = wired();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { runtime } = makeRuntime(seam);

    await runtime.notifyGoalChanged('ses_1', '', { openchamber: { goal: activeGoal({ status: 'paused' }) } });
    await runtime.notifyGoalChanged('ses_1', '', { openchamber: { goal: activeGoal({ turnsUsed: 3 }) } });
    await runtime.notifyGoalChanged('ses_1', '', {});

    expect(fetchMock).not.toHaveBeenCalled();
    runtime.stop();
  });

  it('does no work and reaches no service while no goal store is injected', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { runtime, buildOpenCodeUrl, getSmallModelService, emitGoalNotification } = makeRuntime();

    runtime.processPayload(idle());
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(buildOpenCodeUrl).not.toHaveBeenCalled();
    expect(getSmallModelService).not.toHaveBeenCalled();
    expect(emitGoalNotification).not.toHaveBeenCalled();
  });

  it('explains itself once, not on every event', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { runtime } = makeRuntime();

    runtime.processPayload(idle('ses_1'));
    runtime.processPayload(idle('ses_2'));
    runtime.processPayload({ type: 'session.updated', properties: { info: { id: 'ses_3' } } });

    const notices = log.mock.calls.filter(([line]) => String(line).includes('[session-goal] parked'));
    expect(notices).toHaveLength(1);
  });

  it('ignores everything after stop', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { runtime } = makeRuntime();

    runtime.stop();
    runtime.processPayload(idle());

    expect(log).not.toHaveBeenCalled();
  });

  it('rejects an HTML continuation response on the v2 prompt route', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    v2OpenCode({ messages: [assistantRecord({ finish: 'length' })] });
    const upstream = globalThis.fetch;
    const fetchMock = vi.fn(async (input, init) => {
      if (new URL(input).pathname.endsWith('/prompt')) {
        return new Response('<!doctype html><title>OpenChamber</title>', { status: 200, headers: { 'content-type': 'text/html' } });
      }
      return upstream(input, init);
    });
    vi.stubGlobal('fetch', fetchMock);
    const { runtime } = makeRuntime(wired({ openchamber: { goal: activeGoal() } }));
    await runTick(runtime);
    expect(fetchMock.mock.calls.some(([url]) => new URL(url).pathname.endsWith('/prompt'))).toBe(true);
    expect(warning).toHaveBeenCalledWith(
      '[session-goal] tick failed:',
      expect.stringContaining('runtime returned HTML instead of an API response'),
    );
    runtime.stop();
    warning.mockRestore();
  });

  describe('recoverActiveGoals transient failure retries', () => {
    it('retries transient session-list failures with exponential backoff and arms goals once recovered', async () => {
      vi.useFakeTimers();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const goal = activeGoal();
      const seam = wired({ openchamber: { goal } });
      let listAttempts = 0;
      const fetchMock = vi.fn(async (input) => {
        const url = new URL(input);
        if (url.pathname === '/api/session') {
          listAttempts += 1;
          if (listAttempts === 1) return new Response('booting', { status: 503 });
          if (listAttempts === 2) return Response.json({ unexpected: true });
          return Response.json({
            data: [{ id: 'ses_1', location: { directory: '/repo' }, metadata: { openchamber: { goal } } }],
            cursor: {},
          });
        }
        return Response.json({ data: {} });
      });
      vi.stubGlobal('fetch', fetchMock);
      const { runtime } = makeRuntime({
        ...seam,
        kickoffQuietMs: 500,
      });

      await runtime.recoverActiveGoals();
      expect(listAttempts).toBe(1);
      expect(runtime.hasLiveWork()).toBe(false);

      await vi.advanceTimersByTimeAsync(1_000);
      expect(listAttempts).toBe(2);
      expect(runtime.hasLiveWork()).toBe(false);

      await vi.advanceTimersByTimeAsync(1_999);
      expect(listAttempts).toBe(2);

      await vi.advanceTimersByTimeAsync(1);
      expect(listAttempts).toBe(3);
      expect(runtime.hasLiveWork()).toBe(true);

      runtime.stop();
      warn.mockRestore();
    });

    it('does not retry on an authoritative empty session list and stops retrying after max retries', async () => {
      vi.useFakeTimers();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const seam = wired();

      let emptyCalls = 0;
      vi.stubGlobal('fetch', vi.fn(async () => {
        emptyCalls += 1;
        return Response.json({ data: [], cursor: {} });
      }));
      const emptyRuntime = makeRuntime(seam).runtime;
      await emptyRuntime.recoverActiveGoals();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(emptyCalls).toBe(1);
      emptyRuntime.stop();

      let failCalls = 0;
      vi.stubGlobal('fetch', vi.fn(async () => {
        failCalls += 1;
        return new Response('unavailable', { status: 503 });
      }));
      const boundedRuntime = makeRuntime(seam).runtime;
      await boundedRuntime.recoverActiveGoals();
      await vi.advanceTimersByTimeAsync(120_000);
      expect(failCalls).toBe(7);
      boundedRuntime.stop();
      warn.mockRestore();
    });

    it('discards an in-flight list on reconnect and cancels pending retries on disconnect and stop', async () => {
      vi.useFakeTimers();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const seam = wired();
      const signals = [];
      let calls = 0;
      const firstResponse = Promise.withResolvers();
      vi.stubGlobal('fetch', vi.fn(async (_input, init) => {
        calls += 1;
        signals.push(init.signal);
        if (calls === 1) return firstResponse.promise;
        return new Response('unavailable', { status: 503 });
      }));
      const { runtime } = makeRuntime(seam);

      const firstRecovery = runtime.recoverActiveGoals();
      expect(calls).toBe(1);

      await runtime.recoverActiveGoals();
      expect(calls).toBe(2);
      expect(signals[0].aborted).toBe(true);
      firstResponse.resolve(Response.json({
        data: [{ id: 'ses_1', location: { directory: '/repo' }, metadata: { openchamber: { goal: activeGoal() } } }],
      }));
      await firstRecovery;
      expect(runtime.hasLiveWork()).toBe(false);

      // Disconnect cancels pending retry cleanly.
      runtime.cancelRecovery();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(calls).toBe(2);

      // Stop also cancels pending retry.
      await runtime.recoverActiveGoals();
      expect(calls).toBe(3);
      runtime.stop();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(calls).toBe(3);
      warn.mockRestore();
    });
  });
});
