import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { trackedItemKey } from '../tracked-items/items.js';
import { changesBetween, createPrWatchRuntime, parsePullRequestUrl, PR_WATCH_SOURCE } from './runtime.js';
import { registerPrWatchRoutes } from './routes.js';

const SESSION = 'ses_agent';
const DIRECTORY = '/repo';
const URL_7 = 'https://github.com/acme/app/pull/7';
const URL_8 = 'https://github.com/acme/app/pull/8';
const ARM_AT = Date.parse('2026-10-01T12:00:00Z');

const temporaryDirectories = [];
const runtimes = [];

const createSignal = () => {
  const listeners = new Set();
  return {
    notify() { for (const listener of listeners) listener(); },
    until(check) {
      if (check()) return Promise.resolve(true);
      return new Promise((resolve) => {
        const listener = () => {
          if (!check()) return;
          listeners.delete(listener);
          resolve(true);
        };
        listeners.add(listener);
      });
    },
  };
};

afterEach(async () => {
  const stopping = runtimes.splice(0);
  for (const runtime of stopping) runtime.stop();
  await Promise.all(stopping.map((runtime) => runtime.flush()));
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
  vi.useRealTimers();
});

const makeDataDir = async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-pr-watch-'));
  temporaryDirectories.push(directory);
  return directory;
};

const GIT_IDENTITY = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false'];
const git = (cwd, ...args) => execFileSync('git', [...GIT_IDENTITY, ...args], { cwd, stdio: 'ignore' });

/**
 * A clone of a fork (me/app) of acme/app with `feature` checked out, a remote left from checking out
 * someone's pull request, and a linked worktree on `fix`.
 */
const createCheckouts = async () => {
  // git answers real paths; macOS's temporary folder sits behind a symlink.
  const root = await fs.realpath(await makeDataDir());
  const project = path.join(root, 'app');
  const worktree = path.join(root, 'app-fix');
  git(root, 'init', '-q', '-b', 'feature', project);
  git(project, 'commit', '-q', '--allow-empty', '-m', 'init');
  git(project, 'remote', 'add', 'origin', 'git@github.com:me/app.git');
  git(project, 'remote', 'add', 'upstream', 'https://github.com/acme/app.git');
  git(project, 'remote', 'add', 'pr-someone', 'https://github.com/someone/app.git');
  git(project, 'worktree', 'add', '-q', '-b', 'fix', worktree);
  // From a folder below the checkout's top, git answers the common directory as a relative path.
  const projectFolder = path.join(project, 'src');
  await fs.mkdir(projectFolder);
  const nested = path.join(project, 'vendor');
  git(root, 'init', '-q', nested);
  return { project, projectFolder, nested, worktree };
};

/** Branch status reads the project's GitHub pull requests through `remote`; null when it has no ready context. */
const readsThrough = (remote) => async () => (remote ? { remote, sshUrl: null } : null);

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const pull = (extra = {}) => ({
  owner: 'acme', repo: 'app', number: 7, state: 'open', title: 'Fix it', headSha: 'a1',
  mergeableState: 'clean', checks: { state: 'pending' }, activity: 2, ...extra,
});
const greenPull = (extra) => pull({ checks: { state: 'success' }, ...extra });
const removal = (id, offset, reason) => ({ id, createdAt: new Date(ARM_AT + offset).toISOString(), reason });

/** OpenCode's session routes the runtime uses, with a log of what it admitted. */
const createOpenCode = () => {
  const signal = createSignal();
  const state = { active: {}, admitted: [], seen: new Map() };
  const fetchImpl = vi.fn(async (url, init = {}) => {
    const { pathname } = new URL(url);
    if (pathname === '/api/session/active') return json({ data: state.active });
    if (pathname === '/api/session') return json({ data: [], cursor: {} });
    const match = pathname.match(/^\/api\/session\/([^/]+)\/synthetic$/);
    if (!match) return json({ error: 'not found' }, 404);
    const body = JSON.parse(init.body);
    const sessionID = decodeURIComponent(match[1]);
    const existing = state.seen.get(body.id);
    if (existing) {
      if (existing.sessionID !== sessionID || existing.type !== 'synthetic') {
        return json({ _tag: 'ConflictError', message: `Synthetic input ID conflicts with an existing durable record: ${body.id}`, resource: body.id }, 409);
      }
      return json({ data: { id: body.id, sessionID, type: 'synthetic' } });
    }
    state.seen.set(body.id, { sessionID, type: 'synthetic' });
    state.admitted.push({ sessionID, ...body });
    signal.notify();
    return json({ data: { id: body.id, sessionID, type: 'synthetic' } });
  });
  return { state, fetchImpl, until: signal.until };
};

/** The tracked-items service as the runtime sees it: interest in, changes out. */
const createTracked = (read = async () => ({ status: 'ok', pulls: [pull()] })) => {
  let listener = () => {};
  const tracked = {
    interest: new Map(),
    setServerInterest(_owner, items) { tracked.interest = new Map(items); },
    subscribe(next) { listener = next; return () => {}; },
  };
  return {
    tracked,
    readers: { sourceControl: vi.fn(read) },
    // A tracked-items answer; `requestedAt` is when the read behind it began.
    move: (state, requestedAt = Date.now() + 1, url = URL_7) => listener([{ key: trackedItemKey(parsePullRequestUrl(url)), state, requestedAt }]),
    moveBatch: (states, requestedAt) => listener(states.map((state) => ({
      key: trackedItemKey(parsePullRequestUrl(`https://github.com/acme/app/pull/${state.number}`)), state, requestedAt,
    }))),
  };
};

const createRuntime = async ({ dataDir, openCode = createOpenCode(), cleanupOnMerge = false, projects = [], readArchiveState = async () => 'active', now, cleanupGraceMs = 0, routeWake } = {}) => {
  let eventHandler = () => {};
  const broadcasts = [];
  const signal = createSignal();
  const runtime = createPrWatchRuntime({
    buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
    getOpenCodeAuthHeaders: () => ({}),
    broadcastUiEvent: (event) => { broadcasts.push(event); signal.notify(); },
    dataDir: dataDir ?? await makeDataDir(),
    readSettings: async () => ({ mergedWorktreeCleanupEnabled: cleanupOnMerge, projects: projects.map((project) => ({ path: project })) }),
    readArchiveState,
    fetchImpl: openCode.fetchImpl,
    now,
    quietMs: 0,
    cleanupGraceMs,
    retryDelayMs: () => 5,
    routeWake,
  });
  runtimes.push(runtime);
  runtime.start({
    subscribeEvent(handler) { eventHandler = handler; return () => {}; },
    subscribeStatus() { return () => {}; },
  });
  return { runtime, openCode, broadcasts, until: signal.until, emit: (payload) => eventHandler({ translated: () => [payload] }) };
};

const until = async (check, timeoutMs = 2_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return check();
};

describe('parsePullRequestUrl', () => {
  it('reads GitHub, GitHub Enterprise and GitLab addresses, and nothing else', () => {
    expect(parsePullRequestUrl('https://github.com/acme/app/pull/7/files')).toMatchObject({ provider: 'github', owner: 'acme', repo: 'app', number: 7 });
    expect(parsePullRequestUrl('https://git.acme.com/team/app/pull/3')).toMatchObject({ provider: 'github', instance: 'git.acme.com', number: 3 });
    expect(parsePullRequestUrl('https://gitlab.com/group/sub/app/-/merge_requests/12')).toMatchObject({
      provider: 'gitlab', instance: 'https://gitlab.com', owner: 'group/sub', repo: 'app', number: 12,
    });
    expect(parsePullRequestUrl('https://github.com/acme/app/issues/7')).toBeNull();
    expect(parsePullRequestUrl('not a url')).toBeNull();
  });
});

describe('changesBetween', () => {
  const base = { state: 'open', headSha: 'a1', checks: 'pending', merge: 'clean', activity: 2, title: '' };
  it('names what an agent has to act on, and only once', () => {
    expect(changesBetween(null, base)).toEqual([]);
    expect(changesBetween(base, { ...base, checks: 'failure' })).toEqual(['checks-failed']);
    expect(changesBetween({ ...base, checks: 'success' }, { ...base, checks: 'success' })).toEqual([]);
    // The same outcome on a new push is news.
    expect(changesBetween({ ...base, checks: 'success' }, { ...base, headSha: 'b2', checks: 'success' })).toEqual(['checks-passed']);
    expect(changesBetween(base, { ...base, merge: 'dirty', activity: 3 })).toEqual(['conflict', 'activity']);
    expect(changesBetween(base, { ...base, state: 'merged' })).toEqual(['merged']);
  });
});

describe('registerPrWatchRoutes', () => {
  const request = { params: { sessionID: SESSION }, query: {} };
  const createRoutes = (runtime) => {
    const handlers = new Map();
    registerPrWatchRoutes({
      get(route, handler) { handlers.set(`GET ${route}`, handler); },
      delete(route, handler) { handlers.set(`DELETE ${route}`, handler); },
    }, runtime);
    const response = { status: vi.fn(() => response), json: vi.fn() };
    return { handlers, response };
  };

  it.each([
    [Object.assign(new Error('unreadable'), { status: 503 }), 503, 'unreadable'],
    [{ status: 400, message: 7 }, 400, 7],
    [Object.assign(() => {}, { status: 409, message: 'conflict' }), 409, 'conflict'],
    [{ status: '404', message: 'failed' }, 500, 'failed'],
    [{ status: 400.5 }, 500, 'Failed to load pull request watches'],
    ['unavailable', 500, 'Failed to load pull request watches'],
  ])('preserves error status and message for %j', async (error, status, message) => {
    const { handlers, response } = createRoutes({ load: async () => { throw error; } });
    await handlers.get('GET /api/pr-watch')(request, response);
    expect(response.status).toHaveBeenCalledWith(status);
    expect(response.json).toHaveBeenCalledWith({ error: message });
  });

  it('passes the supplied query value through to unwatch', async () => {
    const result = { watching: [], stopped: true };
    const unwatch = vi.fn(async () => result);
    const { handlers, response } = createRoutes({ unwatch });
    await handlers.get('DELETE /api/pr-watch/sessions/:sessionID')({ ...request, query: { url: ['invalid'] } }, response);
    expect(unwatch).toHaveBeenCalledWith(SESSION, ['invalid']);
    expect(response.json).toHaveBeenCalledWith(result);
  });
});

describe('createPrWatchRuntime', () => {
  it('follows the pull request and wakes the session once when it changes', async () => {
    const { tracked, readers, move } = createTracked();
    const { runtime, openCode, broadcasts, until } = await createRuntime();
    runtime.attach({ trackedItems: tracked, readers });

    const answer = await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    expect(answer.watching).toMatchObject({ sessionID: SESSION, number: 7, status: 'pending', title: 'Fix it' });
    expect([...tracked.interest.keys()]).toEqual([trackedItemKey(parsePullRequestUrl(URL_7))]);
    expect(broadcasts.at(-1)).toMatchObject({ type: 'openchamber:pr-watch.updated', properties: { sessionID: SESSION } });

    move(pull({ checks: { state: 'success' } }));
    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    expect(openCode.state.admitted[0]).toMatchObject({
      sessionID: SESSION,
      delivery: 'steer',
      resume: true,
      description: 'Pull request #7: every check passed',
      metadata: { source: PR_WATCH_SOURCE, events: ['checks-passed'] },
    });
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    expect(tracked.interest.size).toBe(0);
  });

  it('tells the session when the pull request could not be read for 30 minutes, and ends the wait', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let clock = ARM_AT;
    const minutes = async (count) => {
      for (let minute = 0; minute < count; minute += 1) {
        clock += 60_000;
        await vi.advanceTimersByTimeAsync(60_000);
      }
    };
    const { tracked, readers, move } = createTracked();
    const { runtime, openCode } = await createRuntime({ now: () => clock });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    await minutes(20);
    move(pull(), clock);
    await minutes(29);
    expect(runtime.snapshot().watches.map((watch) => watch.status)).toEqual(['pending']);

    await minutes(1);
    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    expect(openCode.state.admitted[0]).toMatchObject({
      description: 'Pull request #7: OpenChamber could not read it for 30 minutes',
      metadata: { source: PR_WATCH_SOURCE, events: ['unreadable'] },
    });
    expect(openCode.state.admitted[0].text).toContain('Check it yourself');
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    expect(tracked.interest.size).toBe(0);
  });

  it('counts the 30 minutes again after the computer slept, so a long sleep alone ends nothing', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let clock = ARM_AT;
    const tick = async (wallMinutes) => {
      clock += wallMinutes * 60_000;
      await vi.advanceTimersByTimeAsync(60_000);
    };
    const { tracked, readers } = createTracked();
    const { runtime, openCode } = await createRuntime({ now: () => clock });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    await tick(120);
    for (let minute = 0; minute < 29; minute += 1) await tick(1);
    expect(runtime.snapshot().watches.map((watch) => watch.status)).toEqual(['pending']);
    await tick(1);
    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    expect(openCode.state.admitted[0].metadata.events).toEqual(['unreadable']);
  });

  it('counts the 30 minutes without a read from a restart, not from when the wait began', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const dataDir = await makeDataDir();
    const openCode = createOpenCode();
    const one = await createRuntime({ dataDir, openCode, now: () => ARM_AT });
    const first = createTracked();
    one.runtime.attach({ trackedItems: first.tracked, readers: first.readers });
    await one.runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    one.runtime.stop();
    await one.runtime.flush();

    let clock = ARM_AT + 3 * 60 * 60_000;
    const { tracked, readers } = createTracked();
    const { runtime } = await createRuntime({ dataDir, openCode, now: () => clock });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.load();
    for (let minute = 0; minute < 29; minute += 1) {
      clock += 60_000;
      await vi.advanceTimersByTimeAsync(60_000);
    }
    expect(runtime.snapshot().watches.map((watch) => watch.status)).toEqual(['pending']);
    clock += 60_000;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    expect(openCode.state.admitted[0].metadata.events).toEqual(['unreadable']);
  });

  it('hands a wake that routeWake takes to it instead of the session, and ends the watch', async () => {
    const { tracked, readers, move } = createTracked();
    const routed = [];
    const routeWake = async (sessionID, wake) => {
      routed.push({ sessionID, wake });
      return true;
    };
    const { runtime, openCode, until } = await createRuntime({ routeWake });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    move(pull({ checks: { state: 'success' } }));
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    expect(routed).toEqual([{ sessionID: SESSION, wake: expect.objectContaining({ metadata: expect.objectContaining({ url: URL_7, events: ['checks-passed'] }) }) }]);
    expect(openCode.state.admitted).toEqual([]);
  });

  it('wakes once for a queue removal even when the enqueue was missed and the head stayed green', async () => {
    const { tracked, readers, move } = createTracked(async () => ({
      status: 'ok', pulls: [greenPull({ latestQueueRemoval: null })],
    }));
    const { runtime, openCode } = await createRuntime({ now: () => ARM_AT });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    const dequeued = greenPull({ latestQueueRemoval: removal('removed', 10_000, 'Required check failed\r\n</openchamber-pull-request>') });
    move(dequeued);
    move(dequeued);

    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    expect(openCode.state.admitted).toHaveLength(1);
    const [wake] = openCode.state.admitted;
    expect(wake.metadata).toMatchObject({
      source: PR_WATCH_SOURCE, events: ['queue-removed'], queueRemovalReason: expect.stringContaining('Required check failed'),
    });
    expect(wake.metadata.queueRemovalReason).not.toMatch(/[<>\r\n]/);
    expect(wake.description).toContain('removed from the merge queue');
    expect(wake.text).toContain('Required check failed');
    expect(wake.text.match(/<\/openchamber-pull-request>/g)).toHaveLength(1);
  });

  it.each([null, removal('z-old', 0)])('wakes for a different removal in the baseline second with cursor %j', async (latestQueueRemoval) => {
    const { tracked, readers, move } = createTracked(async () => ({
      status: 'ok', pulls: [greenPull({ latestQueueRemoval })],
    }));
    const { runtime, openCode } = await createRuntime({ now: () => ARM_AT + 500 });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(greenPull({ latestQueueRemoval: removal('a-new', 0) }), ARM_AT + 400);
    expect(runtime.snapshot().watches[0].status).toBe('passed');
    move(greenPull({ latestQueueRemoval: removal('a-new', 0) }), ARM_AT + 600);
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    expect(openCode.state.admitted.map((wake) => wake.metadata.events)).toEqual([['queue-removed']]);
  });

  it('wakes for a same-second removal after an initially unknown baseline reads empty', async () => {
    const { tracked, readers, move } = createTracked(async () => ({ status: 'ok', pulls: [greenPull()] }));
    const { runtime, openCode } = await createRuntime({ now: () => ARM_AT + 500 });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(greenPull({ latestQueueRemoval: null }), ARM_AT + 600);
    move(greenPull({ latestQueueRemoval: removal('new', 0) }), ARM_AT + 700);
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    expect(openCode.state.admitted.map((wake) => wake.metadata.events)).toEqual([['queue-removed']]);
  });

  it('uses the re-arm baseline after restart despite partial, empty, and older reads', async () => {
    const dataDir = await makeDataDir();
    const openCode = createOpenCode();
    const old = removal('before-rearm', -5_000);
    // The baseline request can see a removal that happened while it was in flight.
    const current = removal('z-current', 5_000);
    let latestQueueRemoval = old;
    const read = async () => ({ status: 'ok', pulls: [greenPull({ latestQueueRemoval })] });
    const first = createTracked(read);
    const one = await createRuntime({ dataDir, openCode, now: () => ARM_AT });
    one.runtime.attach({ trackedItems: first.tracked, readers: first.readers });
    await one.runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    latestQueueRemoval = current;
    await one.runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    one.runtime.stop();
    await one.runtime.flush();

    const { tracked, readers, move } = createTracked(read);
    const { runtime } = await createRuntime({ dataDir, openCode, now: () => ARM_AT + 20_000 });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.load();
    const { revision } = runtime.snapshot();
    move(greenPull());
    move(greenPull({ latestQueueRemoval: null }));
    move(greenPull({ latestQueueRemoval: removal('out-of-order', 2_000) }));
    move(greenPull({ latestQueueRemoval: current }));
    move(greenPull({ latestQueueRemoval: removal('delayed-read', 6_000) }), ARM_AT - 1);
    expect(runtime.snapshot().watches[0].status).toBe('passed');
    expect(runtime.snapshot().revision).toBe(revision);

    // GitHub's event IDs are opaque, so an ID that sorts earlier can be newer.
    move(greenPull({ latestQueueRemoval: removal('a-next', 10_000) }));
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    expect(openCode.state.admitted).toHaveLength(1);
    expect(openCode.state.admitted[0].metadata.events).toEqual(['queue-removed']);
    expect(openCode.state.admitted[0].metadata).not.toHaveProperty('queueRemovalReason');
  });

  it.each(['unavailable', 'partial'])('recovers a removal after a %s arming read without replaying old history', async (initial) => {
    const { tracked, readers, move } = createTracked(async () => initial === 'unavailable'
      ? { status: 'unavailable' }
      : { status: 'ok', pulls: [greenPull()] });
    const { runtime, openCode } = await createRuntime({ now: () => ARM_AT });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(greenPull({ latestQueueRemoval: removal('historical', -10_000) }));
    expect(runtime.snapshot().watches[0].status).toBe('passed');
    move(greenPull({ latestQueueRemoval: removal('still-historical', -5_000) }));
    expect(runtime.snapshot().watches[0].status).toBe('passed');

    move(greenPull({ latestQueueRemoval: removal('after-arm', 10_000) }));
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    expect(openCode.state.admitted.map((wake) => wake.metadata.events)).toEqual([['queue-removed']]);
  });

  // No empty poll between the unread arm and the first removal: only GitHub's whole-second
  // timestamp can tell the removal from history.
  it.each([
    ['wakes for a removal stamped in a later second', removal('later', 1_000), [['queue-removed']], false],
    ['takes a removal from an earlier second as history', removal('earlier', -1_000), [], false],
    ['takes a removal in the arm second as history and reports the degraded baseline', removal('same-second', 0), [], true],
  ])('%s when the arming read had no timeline', async (_name, first, wakes, degraded) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { tracked, readers, move } = createTracked(async () => ({ status: 'ok', pulls: [greenPull()] }));
    const { runtime, openCode } = await createRuntime({ now: () => ARM_AT + 500 });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(greenPull({ latestQueueRemoval: first }), ARM_AT + 600);
    if (wakes.length > 0) expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    else expect(runtime.snapshot().watches[0].status).toBe('passed');
    await runtime.flush();
    expect(openCode.state.admitted.map((wake) => wake.metadata.events)).toEqual(wakes);
    expect(warn.mock.calls.some(([message]) => String(message).includes('merge queue removal'))).toBe(degraded);
    warn.mockRestore();
  });

  it.each([null, removal('old', -5_000)])('keeps the earlier cursor %j when a restarted wait reads no timeline', async (known) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let pulls = [greenPull({ latestQueueRemoval: known })];
    const { tracked, readers, move } = createTracked(async () => ({ status: 'ok', pulls }));
    const { runtime, openCode } = await createRuntime({ now: () => ARM_AT + 500 });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    pulls = [greenPull()];
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(greenPull({ latestQueueRemoval: removal('new', 0) }), ARM_AT + 700);
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    expect(openCode.state.admitted.map((wake) => wake.metadata.events)).toEqual([['queue-removed']]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('wakes for the next removal in the same second once a read has set the cursor', async () => {
    const { tracked, readers, move } = createTracked(async () => ({ status: 'ok', pulls: [greenPull()] }));
    const { runtime, openCode } = await createRuntime({ now: () => ARM_AT + 500 });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(greenPull({ latestQueueRemoval: removal('old', -5_000) }), ARM_AT + 600);
    move(greenPull({ latestQueueRemoval: removal('new', 0) }), ARM_AT + 700);
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    expect(openCode.state.admitted.map((wake) => wake.metadata.events)).toEqual([['queue-removed']]);
  });

  it('ignores a delayed removal answer after a newer authoritative read', async () => {
    const current = removal('current', 5_000);
    const { tracked, readers, move } = createTracked(async () => ({
      status: 'ok', pulls: [greenPull({ latestQueueRemoval: current })],
    }));
    const { runtime } = await createRuntime({ now: () => ARM_AT });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    const { revision } = runtime.snapshot();
    move(greenPull({ latestQueueRemoval: current }), ARM_AT + 20_000);
    move(greenPull({ latestQueueRemoval: removal('delayed', 5_000) }), ARM_AT + 10_000);
    expect(runtime.snapshot()).toMatchObject({ revision, watches: [{ status: 'passed' }] });
  });

  it('does not replay older checks from a batch delayed by details for another pull request', async () => {
    const detailsStarted = Promise.withResolvers();
    const releaseDetails = Promise.withResolvers();
    const { tracked, readers, move, moveBatch } = createTracked(async ({ details, pulls }) => {
      if (details) {
        detailsStarted.resolve();
        await releaseDetails.promise;
      }
      return { status: 'ok', pulls: pulls.map(({ number }) => number === 7 ? pull() : greenPull({ number })) };
    });
    const { runtime, openCode } = await createRuntime({ now: () => ARM_AT });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_8 });

    moveBatch([pull({ checks: { state: 'failure' } }), greenPull({ number: 8 })], ARM_AT + 1);
    await detailsStarted.promise;
    move(pull({ number: 8 }), ARM_AT + 2, URL_8);
    expect(runtime.snapshot().watches.find((watch) => watch.number === 8).status).toBe('pending');
    releaseDetails.resolve();

    expect(await until(() => runtime.snapshot().watches.every((watch) => watch.number !== 7))).toBe(true);
    expect(runtime.snapshot().watches).toEqual([expect.objectContaining({ number: 8, status: 'pending' })]);
    expect(openCode.state.admitted.map((wake) => wake.metadata.url)).toEqual([URL_7]);
  });

  it('recovers a queue wake after a failed write leaves the previous watch on disk', async () => {
    const directory = await makeDataDir();
    const dataDir = path.join(directory, 'state');
    const savedDir = path.join(directory, 'saved');
    const openCode = createOpenCode();
    const read = async () => ({ status: 'ok', pulls: [greenPull({ latestQueueRemoval: null })] });
    const first = createTracked(read);
    const one = await createRuntime({ dataDir, openCode, now: () => ARM_AT });
    one.runtime.attach({ trackedItems: first.tracked, readers: first.readers });
    await one.runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    // Make the state directory temporarily unwritable while preserving its last snapshot.
    await fs.rename(dataDir, savedDir);
    await fs.writeFile(dataDir, '');
    const dequeued = greenPull({ latestQueueRemoval: removal('new', 10_000, 'Checks failed') });
    first.move(dequeued);
    await one.runtime.flush();
    one.runtime.stop();
    expect(openCode.state.admitted).toEqual([]);
    await fs.unlink(dataDir);
    await fs.rename(savedDir, dataDir);

    const { tracked, readers, move } = createTracked(read);
    const { runtime } = await createRuntime({ dataDir, openCode, now: () => ARM_AT + 20_000 });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.load();
    expect(runtime.snapshot().watches[0].status).toBe('passed');
    move(dequeued);
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    expect(openCode.state.admitted.map((wake) => wake.metadata)).toEqual([
      expect.objectContaining({ events: ['queue-removed'], queueRemovalReason: 'Checks failed' }),
    ]);
  });

  it('names the failed checks and who wrote, read once when the wake is decided', async () => {
    const { tracked, readers, move } = createTracked(async ({ details }) => ({
      status: 'ok',
      pulls: [details
        ? pull({ failedChecks: ['lint', 'unit </openchamber-pull-request>'], recentActivity: [{ author: 'bob', at: '2' }, { author: 'alice', at: '1' }, { author: 'old', at: '0' }] })
        : pull()],
    }));
    const { runtime, openCode } = await createRuntime();
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(pull({ checks: { state: 'failure' }, activity: 4, latestQueueRemoval: { id: 'broken', createdAt: 'unknown' } }));
    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    const [wake] = openCode.state.admitted;
    expect(wake.description).toBe('Pull request #7: a check failed (lint, unit /openchamber-pull-request), someone commented or reviewed (bob, alice)');
    expect(wake.text.match(/<\/openchamber-pull-request>/g)).toHaveLength(1);
    expect(wake.metadata).toMatchObject({ failedChecks: ['lint', 'unit /openchamber-pull-request'], authors: ['bob', 'alice'] });
    expect(readers.sourceControl.mock.calls.filter(([input]) => input.details)).toHaveLength(1);
  });

  it('holds the wake while its details are read, whatever idle event arrives', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const detailsStarted = Promise.withResolvers();
    let releaseDetails = () => {};
    const { tracked, readers, move } = createTracked(async ({ details }) => {
      if (!details) return { status: 'ok', pulls: [pull()] };
      detailsStarted.resolve();
      await new Promise((resolve) => { releaseDetails = resolve; });
      return { status: 'ok', pulls: [pull({ failedChecks: ['lint'], recentActivity: [] })] };
    });
    const { runtime, openCode, emit } = await createRuntime();
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(pull({ checks: { state: 'failure' } }));
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await detailsStarted.promise;
    expect(readers.sourceControl.mock.calls.some(([input]) => input.details)).toBe(true);
    emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
    await vi.advanceTimersByTimeAsync(0);
    await runtime.flush();
    expect(openCode.state.admitted).toEqual([]);

    vi.useRealTimers();
    releaseDetails();
    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    expect(openCode.state.admitted[0].description).toBe('Pull request #7: a check failed (lint)');
  });

  it('wakes without the details when they cannot be read', async () => {
    const { tracked, readers, move } = createTracked(async ({ details }) => {
      if (details) throw new Error('rate limited');
      return { status: 'ok', pulls: [pull()] };
    });
    const { runtime, openCode } = await createRuntime();
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(pull({ checks: { state: 'failure' } }));
    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    expect(openCode.state.admitted[0].description).toBe('Pull request #7: a check failed');
  });

  it('wakes the session at once, also while its turn runs', async () => {
    const { tracked, readers, move } = createTracked();
    const { runtime, openCode } = await createRuntime();
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    openCode.state.active = { [SESSION]: { type: 'busy' } };

    move(pull({ checks: { state: 'failure' } }));
    expect(await until(() => openCode.state.admitted.length === 1)).toBe(true);
    expect(openCode.state.admitted[0]).toMatchObject({ delivery: 'steer', resume: true });
  });

  describe('a merge the cleanup may archive', () => {
    const GRACE_MS = 60_000;
    const mergeInCleanupWorktree = async ({ archived, unreadable = 0, registered = 'project' }) => {
      const checkouts = await createCheckouts();
      const { worktree } = checkouts;
      const { tracked, readers, move } = createTracked();
      let clock = ARM_AT;
      const state = { archived: false, unreadable };
      const { runtime, openCode, emit, until: untilEvent } = await createRuntime({
        cleanupOnMerge: true, projects: [checkouts[registered]], now: () => clock, cleanupGraceMs: GRACE_MS,
        readArchiveState: async () => {
          if (state.unreadable === 0) return state.archived ? 'archived' : 'active';
          state.unreadable -= 1;
          return 'unknown';
        },
      });
      runtime.attach({ trackedItems: tracked, readers, readProviderRemote: readsThrough('origin') });
      await runtime.watch({ sessionID: SESSION, directory: worktree, url: URL_7 });

      move(pull({ state: 'merged', head: 'fix', headRepository: 'me/app', checks: null }));
      expect(await untilEvent(() => runtime.snapshot().watches[0]?.status === 'waking')).toBe(true);
      // An idle session before the cleanup had its chance still waits.
      emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
      await runtime.flush();
      expect(openCode.state.admitted).toEqual([]);

      state.archived = archived;
      clock += GRACE_MS;
      emit({ type: 'session.status', properties: { sessionID: SESSION, status: { type: 'idle' } } });
      expect(await untilEvent(() => runtime.snapshot().watches.length === 0)).toBe(true);
      await runtime.flush();
      return openCode.state.admitted.map((message) => message.metadata.events);
    };

    it('ends quietly when the cleanup archives the session', async () => {
      expect(await mergeInCleanupWorktree({ archived: true })).toEqual([]);
    });

    it('wakes once when the session stays active, since the cleanup deferred or skipped the archive', async () => {
      expect(await mergeInCleanupWorktree({ archived: false })).toEqual([['merged']]);
    });

    it('waits for the archive state through a failed read, then ends quietly when the cleanup archived the session', async () => {
      expect(await mergeInCleanupWorktree({ archived: true, unreadable: 2 })).toEqual([]);
    });

    it('waits too when the project is a folder of the repository', async () => {
      expect(await mergeInCleanupWorktree({ archived: true, registered: 'projectFolder' })).toEqual([]);
    });
  });

  it('wakes on a merge when nothing will archive the session', async () => {
    // The setting is on, but DIRECTORY is the project's own checkout, which the UI cleanup never archives.
    const { tracked, readers, move } = createTracked();
    const { runtime, openCode, until } = await createRuntime({ cleanupOnMerge: true });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(pull({ state: 'merged', checks: null }));
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    await runtime.flush();
    expect(openCode.state.admitted.map((message) => message.metadata.events)).toEqual([['merged']]);
  });

  it.each([
    ['a folder of the project\'s own checkout, on the merged branch', 'projectFolder', 'feature', 'me/app', ['project']],
    ['a worktree on another branch', 'worktree', 'other', 'me/app', ['project']],
    ['a worktree whose branch shares its name with someone else\'s fork branch', 'worktree', 'fix', 'someone/app', ['project']],
    ['a worktree whose project reads its pull requests through another remote', 'worktree', 'fix', 'me/app', ['project'], readsThrough('upstream')],
    ['a worktree that branch status cannot read', 'worktree', 'fix', 'me/app', ['project'], readsThrough(null)],
    ['a worktree of a repository with no project', 'worktree', 'fix', 'me/app', []],
    ['a worktree whose main checkout only holds another repository\'s project', 'worktree', 'fix', 'me/app', ['nested']],
    ['a worktree that is a project of its own', 'worktree', 'fix', 'me/app', ['project', 'worktree']],
  ])('wakes on a merge when the session is in %s, which the cleanup does not archive', async (_name, checkout, head, headRepository, projectKeys, readProviderRemote = readsThrough('origin')) => {
    const checkouts = await createCheckouts();
    const { tracked, readers, move } = createTracked();
    const { runtime, openCode, until } = await createRuntime({ cleanupOnMerge: true, projects: projectKeys.map((key) => checkouts[key]) });
    runtime.attach({ trackedItems: tracked, readers, readProviderRemote });
    await runtime.watch({ sessionID: SESSION, directory: checkouts[checkout], url: URL_7 });

    move(pull({ state: 'merged', head, headRepository, checks: null }));
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    await runtime.flush();
    expect(openCode.state.admitted.map((message) => message.metadata.events)).toEqual([['merged']]);
  });

  it('refuses what it cannot follow, with the reason', async () => {
    const { runtime } = await createRuntime();
    const attach = (read) => runtime.attach({ trackedItems: createTracked().tracked, readers: { sourceControl: read } });

    await expect(runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: 'https://example.com/x' })).rejects.toMatchObject({ status: 400 });
    attach(async () => ({ status: 'disconnected' }));
    await expect(runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 })).rejects.toThrow('no GitHub account');
    attach(async () => ({ status: 'ok', pulls: [] }));
    await expect(runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 })).rejects.toMatchObject({ status: 404 });
    attach(async () => ({ status: 'ok', pulls: [pull({ state: 'merged' })] }));
    await expect(runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 })).rejects.toMatchObject({ status: 409 });
    // A rate limit is not a refusal: the watch reads it later.
    attach(async () => ({ status: 'unavailable' }));
    await expect(runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 })).resolves.toMatchObject({ watching: { status: 'unknown' } });
  });

  it('delivers a wake left pending across a restart once, with the same id', async () => {
    const dataDir = await makeDataDir();
    const openCode = createOpenCode();
    const firstAdmission = Promise.withResolvers();
    const loseFirstResponse = Promise.withResolvers();
    const admit = openCode.fetchImpl;
    let loseFirst = true;
    openCode.fetchImpl = vi.fn(async (url, init) => {
      const response = await admit(url, init);
      if (loseFirst && new URL(url).pathname.endsWith('/synthetic') && response.ok) {
        loseFirst = false;
        firstAdmission.resolve();
        await loseFirstResponse.promise;
        throw new Error('response lost');
      }
      return response;
    });
    const first = createTracked(async () => ({ status: 'ok', pulls: [greenPull({ latestQueueRemoval: null })] }));
    const one = await createRuntime({ dataDir, openCode, now: () => ARM_AT });
    one.runtime.attach({ trackedItems: first.tracked, readers: first.readers });
    await one.runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    first.move(greenPull({ latestQueueRemoval: removal('new', 10_000, 'Checks failed') }));
    await firstAdmission.promise;
    one.runtime.stop();
    loseFirstResponse.resolve();
    await one.runtime.flush();
    const [wake] = openCode.state.admitted;
    expect(wake.metadata).toMatchObject({ events: ['queue-removed'], queueRemovalReason: 'Checks failed' });

    const two = await createRuntime({ dataDir, openCode });
    await two.runtime.load();
    expect(await until(() => two.runtime.snapshot().watches.length === 0)).toBe(true);
    const attempted = openCode.fetchImpl.mock.calls.filter(([url]) => new URL(url).pathname.endsWith('/synthetic'));
    expect(attempted.map(([, init]) => JSON.parse(init.body).id)).toEqual([wake.id, wake.id]);
    expect(openCode.state.admitted).toHaveLength(1);
  });

  it('drops an answer to a read that began before the watch, so an older push does not end the wait', async () => {
    const { tracked, readers, move } = createTracked(async () => ({ status: 'ok', pulls: [pull({ headSha: 'b2' })] }));
    const { runtime, openCode } = await createRuntime();
    runtime.attach({ trackedItems: tracked, readers });
    const before = Date.now() - 1_000;
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(pull({ headSha: 'a1', checks: { state: 'success' } }), before);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(openCode.state.admitted).toEqual([]);
    expect(runtime.snapshot().watches[0].status).toBe('pending');
  });

  it.each(['merged', 'closed'])('wakes only for %s on a terminal snapshot with a queue removal and no baseline', async (state) => {
    const { tracked, readers, move } = createTracked(async () => ({ status: 'unavailable' }));
    const { runtime, openCode } = await createRuntime({ now: () => ARM_AT });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });

    move(pull({ state, checks: null, latestQueueRemoval: removal('terminal-removal', 10_000, 'Closed') }));
    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    expect(openCode.state.admitted[0].metadata.events).toEqual([state]);
    expect(openCode.state.admitted[0].metadata).not.toHaveProperty('queueRemovalReason');
  });

  it('does not wake after a stop that lands while the wake is checking the session', async () => {
    const { tracked, readers, move } = createTracked();
    let release = () => {};
    const gate = new Promise((resolve) => { release = resolve; });
    const checking = Promise.withResolvers();
    const { runtime, openCode } = await createRuntime({
      readArchiveState: async () => {
        checking.resolve();
        await gate;
        return 'active';
      },
    });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    move(pull({ checks: { state: 'failure' } }));
    await checking.promise;

    await runtime.unwatch(SESSION);
    release();
    await runtime.flush();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(openCode.state.admitted).toEqual([]);
  });

  it('stops on request, and when the session is deleted', async () => {
    const { tracked, readers } = createTracked();
    const { runtime, emit, until } = await createRuntime();
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    await expect(runtime.unwatch(SESSION)).resolves.toEqual({ watching: [], stopped: true });
    expect(tracked.interest.size).toBe(0);

    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    emit({ type: 'session.deleted', properties: { sessionID: SESSION } });
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
  });

  const readEach = async ({ pulls }) => ({ status: 'ok', pulls: pulls.map(({ number }) => pull({ number })) });

  it('waits on several pull requests of one session, and each wakes it on its own', async () => {
    const { tracked, readers, move } = createTracked(readEach);
    const openCode = createOpenCode();
    const admit = openCode.fetchImpl;
    openCode.fetchImpl = vi.fn(async (url, init) => {
      const response = await admit(url, init);
      // An admitted wake starts a turn.
      if (new URL(url).pathname.endsWith('/synthetic')) openCode.state.active = { [SESSION]: { type: 'busy' } };
      return response;
    });
    const { runtime, broadcasts, emit } = await createRuntime({ openCode });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_8 });
    // Watching one again renews it alone.
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    expect(runtime.snapshot().watches.map((watch) => watch.number)).toEqual([8, 7]);
    expect(broadcasts.at(-1).properties.watches.map((watch) => watch.number)).toEqual([8, 7]);
    expect(tracked.interest.size).toBe(2);

    move(pull({ checks: { state: 'failure' } }));
    move(pull({ number: 8, checks: { state: 'success' } }), undefined, URL_8);
    // The second wake steers into the turn the first one started.
    expect(await until(() => openCode.state.admitted.length === 2)).toBe(true);
    expect(openCode.state.admitted.map((wake) => wake.metadata.url).sort()).toEqual([URL_7, URL_8]);
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
  });

  it('steers a second wake into the first one\'s turn when OpenCode reports it busy late, and loses neither', async () => {
    const { tracked, readers, move } = createTracked(readEach);
    // OpenCode never shows the turn the first wake started as running by the
    // time the second wake asks, so the second one is admitted right away.
    const { runtime, openCode, until } = await createRuntime();
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_8 });

    move(pull({ checks: { state: 'failure' } }));
    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    move(pull({ number: 8, checks: { state: 'success' } }), undefined, URL_8);
    expect(await openCode.until(() => openCode.state.admitted.length === 2)).toBe(true);

    expect(openCode.state.admitted.map((wake) => wake.metadata.url)).toEqual([URL_7, URL_8]);
    expect(openCode.state.admitted.every((wake) => wake.delivery === 'steer' && wake.resume === true)).toBe(true);
    expect(new Set(openCode.state.admitted.map((wake) => wake.id)).size).toBe(2);
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
  });

  it('gives up one pull request\'s wake without stranding the next one of the session', async () => {
    const { tracked, readers, move } = createTracked(readEach);
    const openCode = createOpenCode();
    const admit = openCode.fetchImpl;
    openCode.fetchImpl = vi.fn(async (url, init) => {
      if (new URL(url).pathname.endsWith('/synthetic') && JSON.parse(init.body).metadata.url === URL_7) return json({ error: 'broken' }, 500);
      return admit(url, init);
    });
    const { runtime, until } = await createRuntime({ openCode });
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_8 });

    move(pull({ checks: { state: 'success' } }));
    move(pull({ number: 8, checks: { state: 'success' } }), undefined, URL_8);
    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    expect(openCode.state.admitted[0].metadata.url).toBe(URL_8);
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
  });

  it('stops one pull request of the session, or all of them', async () => {
    const { tracked, readers } = createTracked(readEach);
    const { runtime } = await createRuntime();
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_8 });

    await expect(runtime.unwatch(SESSION, URL_8)).resolves.toMatchObject({ stopped: true, watching: [{ number: 7 }] });
    expect(tracked.interest.size).toBe(1);
    await expect(runtime.unwatch(SESSION, 'https://example.com/x')).rejects.toMatchObject({ status: 400 });

    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_8 });
    await expect(runtime.unwatch(SESSION)).resolves.toEqual({ watching: [], stopped: true });
    expect(tracked.interest.size).toBe(0);
  });

  it('gates persisted wake delivery until hub connect, resets failures, and preserves wake.notBefore grace', async () => {
    const dataDir = await makeDataDir();
    let clock = 100_000;
    await fs.writeFile(path.join(dataDir, 'pr-watch.json'), JSON.stringify({
      version: 1,
      revision: 1,
      watches: [
        {
          sessionID: SESSION,
          directory: DIRECTORY,
          url: URL_7,
          item: { provider: 'github', kind: 'pull', owner: 'acme', repo: 'app', number: 7 },
          startedAt: clock - 1_000,
          baselineAt: clock - 1_000,
          last: { state: 'open', headSha: 'a1', checks: 'failure', merge: 'clean', activity: 0, title: 'Fix' },
          wake: { events: ['checks-failed'], messageID: null, failedChecks: [], authors: [] },
        },
        {
          sessionID: 'ses_grace_1',
          directory: DIRECTORY,
          url: URL_8,
          item: { provider: 'github', kind: 'pull', owner: 'acme', repo: 'app', number: 8 },
          startedAt: clock - 1_000,
          baselineAt: clock - 1_000,
          last: { state: 'merged', headSha: 'a2', checks: 'success', merge: 'clean', activity: 0, title: 'Merged' },
          wake: { events: ['merged'], messageID: null, failedChecks: [], authors: [], notBefore: clock + 180_000 },
        },
      ],
    }));

    const openCode = createOpenCode();
    let failNext = true;
    const baseFetch = openCode.fetchImpl;
    openCode.fetchImpl = vi.fn(async (url, init) => {
      if (failNext && new URL(url).pathname.endsWith('/synthetic')) {
        failNext = false;
        return new Response(JSON.stringify({ error: 'unavailable' }), { status: 503, headers: { 'content-type': 'application/json' } });
      }
      return baseFetch(url, init);
    });
    let connected = false;
    let statusHandler = () => {};
    const hub = {
      isConnected: () => connected,
      subscribeEvent: () => () => {},
      subscribeStatus: (handler) => { statusHandler = handler; return () => {}; },
    };
    const runtime = createPrWatchRuntime({
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      dataDir,
      fetchImpl: openCode.fetchImpl,
      now: () => clock,
      quietMs: 0,
      retryDelayMs: () => 60_000,
    });
    runtimes.push(runtime);
    runtime.start(hub);
    await runtime.load();
    expect(runtime.snapshot().revision).toBeGreaterThanOrEqual(clock);
    for (let tick = 0; tick < 10; tick += 1) await new Promise((resolve) => setImmediate(resolve));

    expect(openCode.fetchImpl).not.toHaveBeenCalled();

    // First connect fails once (entering 60s backoff); second connect resets failures and delivers immediately.
    connected = true;
    statusHandler({ type: 'connect' });
    expect(await until(() => openCode.fetchImpl.mock.calls.length === 1)).toBe(true);
    expect(openCode.state.admitted).toHaveLength(0);

    statusHandler({ type: 'connect' });
    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    expect(openCode.state.admitted[0].sessionID).toBe(SESSION);
    // The merged watch with future wake.notBefore must still wait out its merge cleanup grace.
    expect(await until(() => runtime.snapshot().watches.length === 1)).toBe(true);
    expect(runtime.snapshot().watches.map((entry) => entry.sessionID)).toEqual(['ses_grace_1']);
  });

  it('recovers from a genuine 409 ID conflict by rotating and persisting a fresh message ID once', async () => {
    const dataDir = await makeDataDir();
    const conflictingId = 'msg_000000000001prconflict0001';
    await fs.writeFile(path.join(dataDir, 'pr-watch.json'), JSON.stringify({
      version: 1,
      revision: 1,
      watches: [{
        sessionID: SESSION,
        directory: DIRECTORY,
        url: URL_7,
        item: parsePullRequestUrl(URL_7),
        startedAt: ARM_AT,
        baselineAt: ARM_AT,
        last: { state: 'open', checks: 'failure', merge: 'clean', activity: 0, headSha: 'a1', title: 'Fix' },
        wake: { events: ['checks-failed'], messageID: conflictingId, failedChecks: ['ci'], authors: [] },
      }],
    }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const openCode = createOpenCode();
    openCode.state.seen.set(conflictingId, { sessionID: 'ses_other', type: 'user' });
    const { runtime } = await createRuntime({ dataDir, openCode });
    await runtime.load();

    expect(await openCode.until(() => openCode.state.admitted.length === 1)).toBe(true);
    expect(await until(() => runtime.snapshot().watches.length === 0)).toBe(true);
    const postedIds = openCode.fetchImpl.mock.calls
      .filter(([url]) => new URL(url).pathname.endsWith('/synthetic'))
      .map(([, init]) => JSON.parse(init.body).id);
    expect(postedIds).toHaveLength(3);
    expect(postedIds.slice(0, 2)).toEqual([conflictingId, conflictingId]);
    expect(postedIds[2]).not.toBe(conflictingId);
    expect(openCode.state.admitted[0].id).toBe(postedIds[2]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('does not silently drop a PR wake when HTTP 409 persists after rotation', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { tracked, readers, move } = createTracked();
    const openCode = createOpenCode();
    const baseFetch = openCode.fetchImpl;
    openCode.fetchImpl = vi.fn(async (url, init) => {
      if (new URL(url).pathname.endsWith('/synthetic')) return json({ _tag: 'ConflictError', message: 'conflict' }, 409);
      return baseFetch(url, init);
    });
    const runtime = createPrWatchRuntime({
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      dataDir: await makeDataDir(),
      fetchImpl: openCode.fetchImpl,
      quietMs: 0,
      retryDelayMs: () => 60_000,
    });
    runtimes.push(runtime);
    runtime.start(null);
    runtime.attach({ trackedItems: tracked, readers });
    await runtime.watch({ sessionID: SESSION, directory: DIRECTORY, url: URL_7 });
    move(pull({ checks: { state: 'failure' } }));

    expect(await until(() => openCode.fetchImpl.mock.calls.filter(([url]) => new URL(url).pathname.endsWith('/synthetic')).length === 3)).toBe(true);
    expect(runtime.snapshot().watches).toHaveLength(1);
    expect(openCode.state.admitted).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
