import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildDispatchResultMessage,
  createDispatchResultsRuntime,
} from './runtime.js';
import { ARCHIVED_NOTICE } from './result-text.js';
import { readDispatchOutcome } from './turns.js';
import { createSessionReport } from '../openchamber-control/session-report.js';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';
import { createWatchRuntime } from '../watch/runtime.js';

const temporaryDirectories = [];
const runtimes = [];

afterEach(async () => {
  // Stop first and drain writes, so no timer or write outlives its directory.
  const stopping = runtimes.splice(0);
  for (const runtime of stopping) runtime.stop();
  await Promise.all(stopping.map((runtime) => runtime.flush()));
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
  vi.useRealTimers();
});

const makeDataDir = async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-dispatch-results-'));
  temporaryDirectories.push(directory);
  return directory;
};

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const assistant = (text, created, extra = {}) => ({
  type: 'assistant',
  id: `msg_a${created}`,
  content: [{ type: 'text', text }],
  time: { created, completed: created + 1 },
  ...extra,
});
const idle = (outcome, created) => ({ type: 'idle', id: `msg_i${created}`, outcome, time: { created } });
const user = (created) => ({ type: 'user', id: `msg_u${created}`, text: 'go', time: { created } });
const compaction = (created) => ({ type: 'compaction', id: `msg_c${created}`, status: 'completed', reason: 'manual', time: { created } });

/**
 * A stand-in for the OpenCode routes the runtime reads and writes. Records
 * are kept oldest first and served newest first, as `order: desc` does.
 */
const createOpenCode = () => {
  const state = {
    active: {},
    jobs: [],
    sessions: { ses_child: { id: 'ses_child', title: 'Fix the toolbar' } },
    records: { ses_child: [] },
    synthetic: [],
    syntheticStatus: [],
    seenIds: new Map(),
    // A session another agent runs reports done in every turn, unless a test
    // names it here or gives it a report of its own.
    unreported: new Set(),
    reportClock: 1_000_000,
    failPatch: new Set(),
    // Pending inbox items per session (null: the route fails), and shells by id for the shell route: an info, 'gone' (OpenCode no longer
    // knows it) or null (the route fails).
    inbox: {},
    shells: {},
  };
  const withReport = (id, stored) => {
    const namespace = stored.metadata?.openchamber;
    // A child made with the report tool has its allow rule, unless a test gives it rules of its own.
    const session = namespace?.kind === 'operator-child' && !stored.permissions
      ? { ...stored, permissions: [{ action: 'openchamber_report', resource: '*', effect: 'allow' }] }
      : stored;
    if (namespace?.kind !== 'operator-child' || namespace.report || state.unreported.has(id)) return session;
    state.reportClock += 1;
    return { ...session, metadata: { openchamber: { ...namespace, report: { state: 'done', summary: 'Reported', at: state.reportClock } } } };
  };
  const fetchImpl = vi.fn(async (url, init = {}) => {
    const { pathname } = new URL(url);
    if (pathname === '/api/model') return state.catalog(init);
    if (pathname === '/api/experimental/job') {
      return state.jobs === null ? json({ error: 'down' }, 503) : json({ data: state.jobs });
    }
    if (pathname === '/api/session/active') return state.activeFails ? json({ error: 'down' }, 503) : json({ data: state.active });
    const inbox = pathname.match(/^\/api\/session\/([^/]+)\/inbox$/);
    if (inbox) {
      const items = state.inbox[decodeURIComponent(inbox[1])];
      return items === null ? json({ error: 'down' }, 503) : json({ data: items ?? [] });
    }
    const shell = pathname.match(/^\/api\/shell\/([^/]+)$/);
    if (shell) {
      const info = state.shells[decodeURIComponent(shell[1])];
      if (info === 'gone') return json({ _tag: 'ShellNotFoundError', message: 'Shell command not found' }, 404);
      return info ? json({ location: { directory: '/repo' }, data: info }) : json({ error: 'down' }, 503);
    }
    const synthetic = pathname.match(/^\/api\/session\/([^/]+)\/synthetic$/);
    if (synthetic && init.method === 'POST') {
      const status = state.syntheticStatus.shift();
      if (status) return json({ error: 'nope' }, status);
      const body = JSON.parse(init.body);
      const sessionID = decodeURIComponent(synthetic[1]);
      const existing = state.seenIds.get(body.id);
      if (existing) {
        if (existing.sessionID !== sessionID || existing.type !== 'synthetic') {
          return json({ _tag: 'ConflictError', message: `Synthetic input ID conflicts with an existing durable record: ${body.id}`, resource: body.id }, 409);
        }
        return json({ data: { id: body.id, sessionID, type: 'synthetic' } });
      }
      state.seenIds.set(body.id, { sessionID, type: 'synthetic' });
      state.synthetic.push({ sessionID, ...body });
      const afterSynthetic = state.afterSynthetic;
      state.afterSynthetic = undefined;
      afterSynthetic?.();
      return json({ data: { id: body.id, sessionID, type: 'synthetic' } });
    }
    const messages = pathname.match(/^\/api\/session\/([^/]+)\/message$/);
    if (messages) {
      const id = decodeURIComponent(messages[1]);
      // What the session does between a tick's reads, run once as the page is read.
      const between = state.beforePage;
      state.beforePage = undefined;
      between?.();
      if (!state.sessions[id]) return json({ error: 'not found' }, 404);
      if (state.records[id] === null) return json({ error: 'down' }, 503);
      const query = new URL(url).searchParams;
      const type = query.get('type');
      if (type === 'compaction' && state.compactionsDown) return json({ error: 'down' }, 503);
      const rows = [...(state.records[id] ?? [])].reverse().filter(row => !type || row.type === type);
      const from = Number(query.get('cursor') ?? 0);
      const data = rows.slice(from, from + Number(query.get('limit') ?? 50));
      return json({ data, cursor: data.length ? { previous: 'previous', next: String(from + data.length) } : { previous: null, next: null } });
    }
    const session = pathname.match(/^\/api\/session\/([^/]+)$/);
    if (session && init.method === 'PATCH') {
      const id = decodeURIComponent(session[1]);
      if (state.failPatch.delete(id)) return json({ error: 'down' }, 500);
      state.sessions[id] = { ...state.sessions[id], ...JSON.parse(init.body) };
      const afterPatch = state.afterPatch;
      state.afterPatch = undefined;
      afterPatch?.();
      return new Response(null, { status: 204 });
    }
    if (session) {
      const id = decodeURIComponent(session[1]);
      return state.sessions[id] ? json(withReport(id, state.sessions[id])) : json({ error: 'not found' }, 404);
    }
    return json({ error: `unexpected ${pathname}` }, 500);
  });
  return { state, fetchImpl };
};

const createRuntime = async ({ dataDir, openCode = createOpenCode(), ...overrides } = {}) => {
  const directory = dataDir ?? await makeDataDir();
  const listeners = { event: [], status: [] };
  const globalEventHub = {
    subscribeEvent: (listener) => { listeners.event.push(listener); return () => {}; },
    subscribeStatus: (listener) => { listeners.status.push(listener); return () => {}; },
  };
  const runtime = createDispatchResultsRuntime({
    globalEventHub,
    buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
    getOpenCodeAuthHeaders: () => ({}),
    dataDir: directory,
    fetchImpl: openCode.fetchImpl,
    quietMs: 0,
    retryDelayMs: () => 10,
    settleRecheckMs: 10,
    ...overrides,
  });
  runtimes.push(runtime);
  const emit = (payload) => runtime.processPayload(payload);

  // Runs the timers the runtime armed at its 0 ms quiet delay, then waits out
  // the requests and writes they started, until a pass starts nothing new.
  const drain = async () => {
    let calls;
    do {
      calls = openCode.fetchImpl.mock.calls.length;
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
      else await new Promise((resolve) => setTimeout(resolve, 0));
      await runtime.flush();
    } while (openCode.fetchImpl.mock.calls.length !== calls);
  };

  // Completion barrier for the exactly-once cases: once nothing is pending,
  // replay the triggers that start a delivery (an idle status and, when
  // started, a reconnect) and wait for that processing. A duplicate then
  // shows in the exact assertions that follow instead of arriving after them.
  const replayAfterDelivery = async (sessionId = 'ses_child') => {
    await vi.waitFor(() => expect(runtime.pending()).toEqual([]));
    await drain();
    emit({ type: 'session.status', properties: { sessionID: sessionId, status: { type: 'idle' } } });
    for (const listener of listeners.status) listener({ type: 'connect' });
    await drain();
  };

  return { runtime, openCode, dataDir: directory, emit, listeners, drain, replayAfterDelivery };
};

/** A data directory whose follower of ses_child already ended two turns without a status, so it is held the way a session without the report tool is. */
const seedUnreported = async (entry = {}) => {
  const dataDir = await makeDataDir();
  await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [{
    id: 'dispatch-seeded', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null, follow: true, unreported: true, ...entry,
  }] }));
  return dataDir;
};

/** Every result POST, landed or reconciled: the fake returns 200 without duplicating on a repeated same-session synthetic id, so `synthetic` alone hides a duplicate POST. */
const syntheticPosts = (openCode) => openCode.fetchImpl.mock.calls
  .filter(([url, init]) => String(url).endsWith('/synthetic') && init?.method === 'POST')
  .map(([, init]) => JSON.parse(init.body));

/** Own-work sources whose waits, pull request waits, workflow runs and the session asking for an answer a test sets on `state`. */
const sourcesOf = (state) => () => ({
  extensionWaits: { load: async () => {}, snapshot: () => ({ waits: state.waits ?? [] }) },
  prWatch: { listWaits: async () => state.pulls ?? [] },
  workflows: { list: async () => state.runs ?? [] },
  waitsOnAnswer: (id) => id === state.asking,
});

const settle = async () => {
  for (let round = 0; round < 20; round += 1) await new Promise((resolve) => setTimeout(resolve, 5));
};

describe('readDispatchOutcome', () => {
  it('reads the answer of the turn that ended after the dispatch', () => {
    // Newest first, as the message route serves them.
    const records = [idle('succeeded', 30), assistant('Done: toolbar fixed', 20), user(15), idle('succeeded', 5), assistant('older', 4)];
    expect(readDispatchOutcome(records, 10)).toEqual({ state: 'completed', text: 'Done: toolbar fixed', errorMessage: '' });
  });

  it('is not done while the newest run ended before the dispatch', () => {
    expect(readDispatchOutcome([idle('succeeded', 5), assistant('older', 4)], 10)).toBeNull();
    expect(readDispatchOutcome([user(12)], 10)).toBeNull();
  });

  it('matches the turn by record order when the baseline is known, whatever the clocks say', () => {
    // OpenCode's clock lags OpenChamber's: every record looks older than the
    // dispatch at 1000, yet a newer idle record than the baseline ended the turn.
    const records = [idle('succeeded', 30), assistant('Done on the remote', 20), user(15), idle('succeeded', 5), assistant('older', 4)];
    expect(readDispatchOutcome(records, 1000, 'msg_i5')).toEqual({ state: 'completed', text: 'Done on the remote', errorMessage: '' });
    // The baseline is still the newest idle record: the turn has not ended.
    expect(readDispatchOutcome([idle('succeeded', 5), assistant('older', 4)], 1000, 'msg_i5')).toBeNull();
    // A session with no run before the dispatch: its first idle record ends the turn.
    expect(readDispatchOutcome([idle('succeeded', 30), assistant('first', 20), user(15)], 1000, null))
      .toEqual({ state: 'completed', text: 'first', errorMessage: '' });
    // A reply from before the baseline is never this turn's answer.
    expect(readDispatchOutcome([idle('succeeded', 30), user(15), idle('succeeded', 5), assistant('older', 4)], 1000, 'msg_i5'))
      .toEqual({ state: 'completed', text: '', errorMessage: '' });
  });

  it('reports a failed and a stopped turn as their states', () => {
    expect(readDispatchOutcome([idle('failed', 30), assistant('', 20, { error: { type: 'APIError', message: 'rate limited' } })], 10))
      .toEqual({ state: 'error', text: '', errorMessage: 'rate limited' });
    expect(readDispatchOutcome([idle('interrupted', 30), assistant('half', 20)], 10)?.state).toBe('cancelled');
  });

  it.each([['the baseline', 1_000, 'msg_i5'], ['the time of the dispatch', 10, undefined]])('looks past a compaction of the idle session, matching by %s', (_by, dispatchedAt, baseline) => {
    const before = [idle('succeeded', 5), assistant('older', 4), idle('succeeded', 3)];
    expect(readDispatchOutcome([idle('succeeded', 15), compaction(14), ...before], dispatchedAt, baseline)).toBeNull();
    expect(readDispatchOutcome([idle('succeeded', 41), compaction(40), idle('succeeded', 30), assistant('Done', 20), user(16), ...before], dispatchedAt, baseline))
      .toEqual({ state: 'completed', text: 'Done', errorMessage: '' });
  });

  it('stops at a baseline that is itself the end of a compaction', () => {
    const records = [idle('succeeded', 21), compaction(20), idle('succeeded', 15), compaction(14), idle('succeeded', 5), assistant('older', 4)];
    expect(readDispatchOutcome(records, 10, 'msg_i15')).toBeNull();
    expect(readDispatchOutcome(records, 10, 'msg_i21')).toBeNull();
  });

  it('never hands back a reply from before the dispatch', () => {
    expect(readDispatchOutcome([idle('succeeded', 30), assistant('older', 4)], 10)).toEqual({ state: 'completed', text: '', errorMessage: '' });
  });
});

describe('buildDispatchResultMessage', () => {
  it('wraps the answer in an envelope the UI and the agent can read', () => {
    const message = buildDispatchResultMessage({
      sessionId: 'ses_child',
      title: 'Say "hi" <now>',
      outcome: { state: 'completed', text: 'Hello', errorMessage: '' },
    });
    expect(message.text).toBe('<openchamber-session sessionID="ses_child" state="completed" title="Say &quot;hi&quot; &lt;now&gt;">\nHello\n</openchamber-session>');
    expect(message.metadata).toEqual({ source: 'openchamber-session', sessionID: 'ses_child', state: 'completed', title: 'Say "hi" <now>' });
    expect(message.description).toBe('Say "hi" <now>');
  });

  it('states a failure and a stop instead of an empty answer', () => {
    expect(buildDispatchResultMessage({ sessionId: 'ses_c', title: '', outcome: { state: 'error', text: '', errorMessage: 'boom' } }).text)
      .toContain('The session failed: boom');
    expect(buildDispatchResultMessage({ sessionId: 'ses_c', title: '', outcome: { state: 'cancelled', text: 'partial', errorMessage: '' } }).text)
      .toContain('The session was stopped before it finished.\n\nIts last reply:\npartial');
    expect(buildDispatchResultMessage({ sessionId: 'ses_c', title: '', outcome: { state: 'completed', text: '', errorMessage: '' } }).text)
      .toContain('without a text reply');
  });
});

describe('a lead whose reports are batched', () => {
  const start = async (overrides = {}, watchOverrides = {}) => {
    const dataDir = await makeDataDir();
    const openCode = createOpenCode();
    const sent = [];
    let run;
    const watch = createWatchRuntime({
      now: () => 1_000, readTeam: (id) => run.runtime.readTeam(id),
      dataDir, lead: { known: (id) => id === 'ses_parent', check: async (id) => id === 'ses_parent' },
      send: async (batch) => { sent.push(batch); }, archiveState: async () => 'active', recordReport: () => {}, readUsage: async () => undefined, ...watchOverrides,
    });
    runtimes.push({ stop: watch.stop, flush: async () => {} });
    run = await createRuntime({ dataDir, openCode, watchReports: watch.reports, now: () => 1_000, waitCheckMs: 10, waitGraceMs: 0, ...overrides });
    const child = async (id, report) => {
      openCode.state.sessions[id] = { id, metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent', ...(report && { report: { ...report, at: 100, afterIdleId: '' } }) } } };
      openCode.state.records[id] = [];
      await run.runtime.register({ parentSessionId: 'ses_parent', sessionId: id, dispatchedAt: 10, afterIdleId: null });
    };
    const end = (id) => {
      delete openCode.state.active[id];
      openCode.state.records[id].push(assistant(`Answer of ${id}`, 20), idle('succeeded', 21));
      run.emit({ type: 'session.status', properties: { sessionID: id, status: { type: 'idle' } } });
    };
    const reported = (count) => vi.waitFor(() => expect(watch.read('ses_parent', {}).events).toHaveLength(count));
    return { ...run, openCode, sent, watch, child, end, reported };
  };

  it.each([
    [49, 2, false, ' · 2 compactions', 0],
    [50, 1, false, ' · 1 compaction', 1],
    [51, 0, false, ' · 0 compactions', 1],
    [53, 50, false, '', 1],
    [54, 51, false, '', 1],
    [100, 2, true, '', 1],
  ])('counts only complete compaction pages for %i records and %i compactions', async (size, count, down, suffix, reads) => {
    const { openCode, child, end, reported, watch } = await start();
    await child('ses_one');
    openCode.state.sessions.ses_one.location = { directory: '/repo' };
    openCode.state.compactionsDown = down;
    openCode.state.records.ses_one.push(
      ...Array.from({ length: count }, (_, i) => ({ type: 'compaction', id: `c${i}`, status: 'completed' })),
      ...Array.from({ length: size - count - 3 }, (_, i) => assistant('old', i + 30)),
      assistant('step', 19, { tokens: { total: 42000 } }),
    );
    end('ses_one');
    await reported(1);
    expect(watch.read('ses_parent', {}).events[0].text.split('\n')).toContain(`Context: 42k${suffix}`);
    expect(openCode.fetchImpl.mock.calls.filter(([url]) => new URL(url).searchParams.get('type') === 'compaction')).toHaveLength(reads);
  });

  it('gets the batch at once when the last session it runs stopped, and not while one still works', async () => {
    const { openCode, sent, child, end, reported, watch } = await start();
    openCode.state.active.ses_two = { type: 'running' };
    await child('ses_one');
    await child('ses_two');
    const model = { providerID: 'fixture', id: 'chat' };
    openCode.state.sessions.ses_one.location = { directory: '/my repo' };
    openCode.state.catalog = vi.fn(() => json({ data: [
      { ...model, providerID: 'other', limit: { context: 900000 } }, { ...model, limit: { context: 200000 } },
    ] }));
    openCode.state.records.ses_one.push(
      ...['completed', 'failed', 'running', 'completed'].map((status, i) => ({ type: 'compaction', id: `c${i}`, status })),
      ...Array.from({ length: 120 }, (_, i) => assistant('old', i + 30, { model, tokens: { total: 90000 } })),
      assistant('step', 19, { model, tokens: { input: 10000, output: 1000, reasoning: 500, cache: { read: 130000, write: 500 } } }),
    );
    end('ses_one');
    await reported(1);
    await settle();
    expect(sent).toEqual([]);
    end('ses_two');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].text).toMatch(/^Every agent this session runs has stopped\.\n/);
    expect(sent[0].metadata.count).toBe(2);
    const line = 'Context: 142k/200k (71%) · 2 compactions';
    expect(sent[0].text).toContain(line);
    expect(watch.read('ses_parent', {}).events[0].text).toContain(line);
    expect(openCode.state.catalog).toHaveBeenCalledOnce();
    expect(new Headers(openCode.state.catalog.mock.calls[0][0].headers).get('x-opencode-directory')).toBe('%2Fmy%20repo');
    expect(openCode.fetchImpl.mock.calls.filter(([url]) => new URL(url).searchParams.get('type') === 'compaction')).toHaveLength(1);
    expect(openCode.state.synthetic).toEqual([]);
  });

  it('gets the batch at once when the only session that has not stopped waits, and names who waits for what', async () => {
    const { openCode, sent, child, end, reported } = await start();
    openCode.state.jobs = [{ id: 'sh_build', kind: 'shell', sessionID: 'ses_two', status: 'running', command: 'make', time: { started: 1 } }];
    await child('ses_one');
    await child('ses_two', { state: 'waiting', summary: 'Building', waitingFor: 'make', minutes: 20 });
    openCode.state.active.ses_two = { type: 'running' };
    end('ses_one');
    end('ses_two');
    await reported(2);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].metadata.count).toBe(1);
    expect(sent[0].text).not.toContain('has stopped');
    expect(sent[0].text.split('\n')[0]).toBe('No agent this session runs is working. Stopped: ses_one. Waiting: ses_two for make (0 min so far, first estimate 20 min).');
  });

  it('counts a session as waiting from its report, while its turn is still open', async () => {
    const { openCode, sent, emit, child, end, reported } = await start();
    openCode.state.active.ses_two = { type: 'running' };
    await child('ses_one');
    await child('ses_two');
    openCode.state.unreported.add('ses_two');
    end('ses_one');
    await reported(1);
    await settle();
    expect(sent).toEqual([]);
    const { metadata } = openCode.state.sessions.ses_two;
    metadata.openchamber.report = { state: 'waiting', summary: 'Polling', waitingFor: 'the queue', minutes: 5, at: 900, afterIdleId: '' };
    emit({ type: 'session.metadata.updated', properties: { sessionID: 'ses_two', metadata } });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].text).toContain('Waiting: ses_two for the queue');
  });

  it('does not count a waiting report made before the newest prompt to that session', async () => {
    const { openCode, sent, runtime, child, end, reported } = await start();
    openCode.state.active.ses_two = { type: 'running' };
    await child('ses_one');
    await child('ses_two', { state: 'waiting', summary: 'Polling', waitingFor: 'the queue', minutes: 5 });
    await vi.waitFor(() => expect(runtime.pending().find((entry) => entry.sessionId === 'ses_two').episode).toBeDefined());
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_two', dispatchedAt: 200 });
    end('ses_one');
    await reported(1);
    await settle();
    expect(sent).toEqual([]);
  });

  it('gets the answer to its own message at once, past the batch, while the child goes on waiting', async () => {
    const { openCode, sent, runtime, child, end, reported } = await start();
    openCode.state.jobs = [{ id: 'sh_build', kind: 'shell', sessionID: 'ses_two', status: 'running', command: 'make', time: { started: 1 } }];
    openCode.state.active.ses_one = { type: 'running' };
    await child('ses_one');
    await child('ses_two', { state: 'waiting', summary: 'Building', waitingFor: 'make', minutes: 20 });
    end('ses_two');
    await reported(1);
    expect(openCode.state.synthetic).toEqual([]);
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_two', dispatchedAt: 200, prompt: { id: 'msg_question1' } });
    openCode.state.records.ses_two.push({ ...user(22), id: 'msg_question1' }, assistant('It builds the menu too', 23), idle('succeeded', 24));
    await reported(2);
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    expect(openCode.state.synthetic[0]).toMatchObject({ sessionID: 'ses_parent', resume: true });
    expect(openCode.state.synthetic[0].text).toContain('It builds the menu too');

    // An answer that comes with done does not join the batch either.
    openCode.state.sessions.ses_two.metadata.openchamber.report = { state: 'done', summary: 'Built', at: 900, afterIdleId: 'msg_i24' };
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_two', dispatchedAt: 300, prompt: { id: 'msg_question2' } });
    openCode.state.records.ses_two.push({ ...user(25), id: 'msg_question2' }, assistant('Fixed as you said', 26), idle('succeeded', 27));
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(2));
    expect(openCode.state.synthetic[1].text).toContain('Fixed as you said');
    expect(sent).toEqual([]);
  });

  it('keeps the batch while a prompt lies in the inbox of a session that looks stopped', async () => {
    const { openCode, sent, runtime, child, end, reported } = await start();
    openCode.state.inbox.ses_one = [{ id: 'msg_next', type: 'user', payload: { text: 'And now this' }, delivery: 'queue' }];
    await child('ses_one');
    end('ses_one');
    await reported(1);
    await settle();
    expect(sent).toEqual([]);
    openCode.state.inbox.ses_one = [];
    await runtime.flushWhenNobodyWorks('ses_parent');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
  });

  it('gets the batch at once when the only other session was handed over while idle', async () => {
    const { openCode, sent, runtime, child, end, reported } = await start();
    openCode.state.sessions.ses_idle = { id: 'ses_idle', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } } };
    openCode.state.records.ses_idle = [user(1), assistant('Earlier answer', 2), idle('succeeded', 5)];
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_idle', dispatchedAt: 10, afterIdleId: 'msg_i5', handedIdle: true });
    await child('ses_one');
    end('ses_one');
    await reported(1);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].text).toMatch(/^Every agent this session runs has stopped\.\n/);
    expect(await runtime.readTeam('ses_parent')).toContainEqual({ sessionId: 'ses_idle', state: 'stopped' });
  });

  it('says who works at the moment the batch is delivered, not when it was released', async () => {
    const gate = Promise.withResolvers();
    const { openCode, sent, child, end, reported } = await start({}, { archiveState: () => gate.promise });
    await child('ses_one');
    await child('ses_two');
    end('ses_one');
    end('ses_two');
    await reported(2);
    await settle();
    openCode.state.active.ses_two = { type: 'running' };
    gate.resolve('active');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].text.split('\n')[0]).toBe('Still working: ses_two. Stopped: ses_one.');
  });

  it('keeps a watch the lead set itself until every session stopped', async () => {
    const { sent, watch, child, end, reported } = await start();
    await watch.execute('ses_parent', 'watch.start', { mode: 'batch', minutes: 60 });
    await child('ses_one');
    await child('ses_two', { state: 'waiting', summary: 'Building', waitingFor: 'make', minutes: 20 });
    end('ses_two');
    end('ses_one');
    await reported(2);
    await settle();
    expect(sent).toEqual([]);
  });

  it.each([
    ['OpenCode cannot say what runs', (openCode) => { openCode.state.activeFails = true; }, async () => []],
    ['a session on another machine still works', () => {}, async () => [{ sessionId: 'ses_far', machine: 'Linux', state: 'working' }]],
    ['the sessions on other machines cannot be read', () => {}, async () => null],
  ])('keeps the batch when %s', async (_, arrange, readRemoteTeam) => {
    const { openCode, sent, runtime, watch, child, end, reported } = await start({ readRemoteTeam: (id) => readRemoteTeam(id) });
    const accept = watch.reports.accept;
    watch.reports.accept = async (...args) => {
      const result = await accept(...args);
      arrange(openCode);
      return result;
    };
    await child('ses_one');
    end('ses_one');
    await reported(1);
    await settle();
    await runtime.flushWhenNobodyWorks('ses_parent');
    expect(sent).toEqual([]);
    openCode.state.activeFails = false;
    readRemoteTeam = async () => [];
    await runtime.flushWhenNobodyWorks('ses_parent');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
  });
});

describe('dispatch results runtime', () => {
  it('delivers the answer to the parent and wakes it once the turn ends', async () => {
    const { runtime, openCode, emit, dataDir, replayAfterDelivery } = await createRuntime();
    openCode.state.active.ses_child = { type: 'running' };
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    await settle();
    // Running: nothing is delivered and nothing polls it.
    expect(openCode.state.synthetic).toEqual([]);

    delete openCode.state.active.ses_child;
    openCode.state.sessions.ses_child.location = { directory: '/repo' };
    openCode.state.catalog = () => new Promise(() => {});
    openCode.state.records.ses_child.push(user(11), assistant('Toolbar fixed', 20, {
      model: { providerID: 'fixture', id: 'chat' }, tokens: { total: 12345, input: 10, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    }), idle('succeeded', 30));
    emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.synthetic).toEqual([expect.objectContaining({
        sessionID: 'ses_parent',
        id: expect.stringMatching(/^msg_[0-9a-f]{12}[A-Za-z0-9]{14}$/),
        text: expect.stringContaining('Context: 12.3k · 0 compactions\nToolbar fixed'),
        description: 'Fix the toolbar',
        metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'completed', title: 'Fix the toolbar', assignment: { id: 'msg_u11', started: 11, ended: 30, tokens: 10, cacheReadTokens: 0 } },
        delivery: 'steer',
        resume: true,
      })]);
      expect(runtime.pending()).toEqual([]);
    });
    await replayAfterDelivery();
    expect(syntheticPosts(openCode)).toHaveLength(1);
    expect(openCode.state.synthetic).toHaveLength(1);
    await runtime.flush();
    const stored = JSON.parse(await fs.readFile(path.join(dataDir, 'dispatch-results.json'), 'utf8'));
    expect(stored.entries).toEqual([]);
  });

  it('delivers a turn that ended before the entry existed', async () => {
    const { runtime, openCode, replayAfterDelivery } = await createRuntime();
    openCode.state.records.ses_child.push(user(11), assistant('Quick answer', 12), idle('succeeded', 13));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    await replayAfterDelivery();
    expect(syntheticPosts(openCode)).toEqual([expect.objectContaining({ text: expect.stringContaining('Quick answer') })]);
  });

  it('delivers the answer of an idle session while its subagents, workflow agents and ownWork sessions still run', async () => {
    const { runtime, openCode } = await createRuntime();
    openCode.state.sessions.ses_sub = { id: 'ses_sub', parentID: 'ses_child' };
    openCode.state.sessions.ses_agent = { id: 'ses_agent', metadata: { openchamber: { kind: 'workflow-agent', parentID: 'ses_child' } } };
    openCode.state.sessions.ses_worker = { id: 'ses_worker', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_child' } } };
    openCode.state.active.ses_sub = { type: 'running' };
    openCode.state.active.ses_agent = { type: 'running' };
    openCode.state.active.ses_worker = { type: 'running' };
    openCode.state.records.ses_child.push(user(11), assistant('Answer while the run goes on', 12), idle('succeeded', 13));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    await vi.waitFor(() => expect(openCode.state.synthetic).toEqual([expect.objectContaining({ text: expect.stringContaining('Answer while the run goes on') })]));
  });

  it('keeps sending every later answer of a session the parent runs with ownWork, whatever started its turn', async () => {
    const { runtime, openCode, emit } = await createRuntime();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    const idleEvent = () => emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
    openCode.state.records.ses_child.push(user(11), assistant('Started two reviews, waiting on them', 12), idle('succeeded', 13));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    expect(runtime.pending()).toEqual([expect.objectContaining({ follow: true, afterIdleId: 'msg_i13' })]);

    // A subagent report woke it; nobody sent it a prompt.
    openCode.state.records.ses_child.push(assistant('Both reviews are in: ship it', 20), idle('succeeded', 21));
    idleEvent();
    await vi.waitFor(() => expect(openCode.state.synthetic.map((message) => message.text)).toEqual([
      expect.stringContaining('waiting on them'),
      expect.stringContaining('ship it'),
    ]));
    expect(new Set(openCode.state.synthetic.map((message) => message.id)).size).toBe(2);

    // A new send into it reuses the same follower instead of adding a second one.
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 30, afterIdleId: 'msg_i21' });
    expect(runtime.pending()).toHaveLength(1);
  });

  it('stops following a session the user took over, without sending its next answer', async () => {
    const { runtime, openCode, emit } = await createRuntime();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    openCode.state.records.ses_child.push(user(11), assistant('First answer', 12), idle('succeeded', 13));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));

    delete openCode.state.sessions.ses_child.metadata;
    openCode.state.records.ses_child.push(user(20), assistant('Talking to the user now', 21), idle('succeeded', 22));
    emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
    await vi.waitFor(() => expect(runtime.pending()).toEqual([]));
    await settle();
    expect(openCode.state.synthetic).toHaveLength(1);
  });

  it('frees the slot of a followed session as soon as it is archived, without waiting for another turn', async () => {
    const { runtime, openCode, dataDir, emit } = await createRuntime();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    openCode.state.records.ses_child.push(user(11), assistant('First answer', 12), idle('succeeded', 13));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    await settle();
    expect(runtime.pending()).toHaveLength(1);

    openCode.state.sessions.ses_child.time = { archived: 500 };
    emit({ type: 'session.archived', properties: { sessionID: 'ses_child' } });
    await vi.waitFor(() => expect(runtime.pending()).toEqual([]));
    await runtime.flush();
    expect(JSON.parse(await fs.readFile(path.join(dataDir, 'dispatch-results.json'), 'utf8')).entries).toEqual([]);
    expect(openCode.state.synthetic).toHaveLength(1);
  });

  const idleStatus = { type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } };
  const toParent = (text) => expect.objectContaining({ sessionID: 'ses_parent', resume: true, text: expect.stringContaining(text) });

  /** The archived sentence as the last thing a message says. */
  const closing = `${ARCHIVED_NOTICE}\n</openchamber-session>`;

  /** A followed session, without a status unless given one, archived while its first turn runs. */
  const archiveWhileRunning = async ({ report, ...options } = {}) => {
    const run = await createRuntime(options);
    const { state } = run.openCode;
    state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent', ...(report && { report }) } };
    state.unreported.add('ses_child');
    state.active.ses_child = { type: 'running' };
    state.records.ses_child.push(user(11));
    await run.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
    await run.drain();
    state.sessions.ses_child.time = { archived: 500 };
    run.emit({ type: 'session.archived', properties: { sessionID: 'ses_child' } });
    await run.drain();
    return run;
  };

  const endTurn = ({ openCode, emit }, outcome = 'succeeded') => {
    delete openCode.state.active.ses_child;
    openCode.state.records.ses_child.push(assistant('Toolbar fixed', 20), idle(outcome, 30));
    emit(idleStatus);
  };

  it.each([
    ['no status', 'succeeded', undefined, 'completed'],
    ['a waiting status', 'succeeded', { state: 'waiting', summary: 'Building', waitingFor: 'make', minutes: 20, at: 900, afterIdleId: '' }, 'completed'],
    ['a failed turn', 'failed', undefined, 'error'],
    ['a failed turn that had reported done', 'failed', { state: 'done', summary: 'Built', at: 900, afterIdleId: '' }, 'error'],
  ])('sends the answer of the turn that ran at archiving in full, once, with %s', async (_, outcome, report, state) => {
    const run = await archiveWhileRunning({ report, now: () => 1_000 });
    expect(run.openCode.state.synthetic).toEqual([]);
    expect(run.runtime.pending()).toHaveLength(1);

    endTurn(run, outcome);
    await run.replayAfterDelivery();
    expect(run.openCode.state.synthetic).toEqual([toParent('Toolbar fixed')]);
    expect(run.openCode.state.synthetic[0].metadata.state).toBe(state);
    expect(run.openCode.state.synthetic[0].text).toContain(closing);
    expect(run.openCode.state.synthetic[0].text).not.toContain('Status:');
    expect(syntheticPosts(run.openCode)).toHaveLength(1);
  });

  it.each([
    ['done', {}, []],
    ['failed', {}, []],
    ['needs-decision', { question: 'Which menu?' }, ['Question: Which menu?']],
  ])('carries the %s status the archived session reported, and posts nothing into it', async (status, extra, lines) => {
    const run = await archiveWhileRunning();
    run.openCode.state.sessions.ses_child.metadata.openchamber.report = { state: status, summary: 'Where it stands', at: 900, afterIdleId: '', ...extra };

    endTurn(run);
    await run.replayAfterDelivery();
    expect(run.openCode.state.synthetic).toEqual([toParent(`Status: ${status}\nWhere it stands`)]);
    const [{ text, metadata }] = run.openCode.state.synthetic;
    for (const line of [...lines, 'Toolbar fixed', closing]) expect(text).toContain(line);
    expect(metadata.status).toBe(status);
    expect(syntheticPosts(run.openCode)).toHaveLength(1);
  });

  it.each([
    ["answers the parent's own message", [{ ...user(15), id: 'msg_question1' }], true],
    ['answers no later message', [], undefined],
  ])('wakes a lead at once with a done status only when the turn that ran at archiving %s', async (_, landed, wakesLead) => {
    const run = await createRuntime();
    const { state } = run.openCode;
    state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    state.records.ses_child.push(user(11), assistant('First answer', 12), idle('succeeded', 13));
    await run.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
    await vi.waitFor(() => expect(state.synthetic).toEqual([toParent('First answer')]));
    await run.drain();

    state.active.ses_child = { type: 'running' };
    state.records.ses_child.push(...landed);
    for (const { id } of landed) {
      await run.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 14, prompt: { id } });
    }
    await run.drain();
    state.sessions.ses_child.time = { archived: 500 };
    run.emit({ type: 'session.archived', properties: { sessionID: 'ses_child' } });
    await run.drain();
    expect(state.synthetic).toHaveLength(1);

    endTurn(run);
    await run.replayAfterDelivery();
    expect(state.synthetic).toEqual([toParent('First answer'), toParent('Status: done')]);
    expect(state.synthetic[1].text).toContain('Toolbar fixed');
    expect(state.synthetic[1].text).toContain(closing);
    expect(state.synthetic[1].metadata.status).toBe('done');
    expect(state.synthetic[1].metadata.wakesLead).toBe(wakesLead);
    expect(syntheticPosts(run.openCode)).toHaveLength(2);
  });

  it.each([
    ['kept', ['Quick answer']],
    ['only pointed to', undefined],
  ])('sends a quiet answer that was %s once with the last status when its message is noted after archiving', async (_, passed) => {
    const seeded = await seedFollower({ afterIdleId: 'msg_i13', quiet: ['msg_i13'], passed, waiting: openWait, asked: [{ id: 'msg_question1' }] });
    seeded.openCode.state.unreported.delete('ses_child');
    seeded.openCode.state.records.ses_child.push({ ...user(11), id: 'msg_question1' }, assistant('Quick answer', 12), idle('succeeded', 13));
    const run = await createRuntime(seeded);
    endTurn(run);
    run.runtime.start();
    await run.runtime.load();
    await run.replayAfterDelivery();
    expect(syntheticPosts(run.openCode)).toHaveLength(1);
    const [{ text, metadata }] = run.openCode.state.synthetic;
    expect(metadata).toMatchObject({ status: 'done', wakesLead: true });
    for (const part of ['Quick answer', 'Toolbar fixed', ARCHIVED_NOTICE]) expect(text.split(part)).toHaveLength(2);
  });

  it.each([
    ['the answer', undefined, 'Toolbar fixed'],
    ['a reported status', { state: 'done', summary: 'Built', at: 900, afterIdleId: '' }, 'Status: done'],
  ])('carries the context line with %s of an archived session', async (_, report, line) => {
    const run = await archiveWhileRunning();
    if (report) run.openCode.state.sessions.ses_child.metadata.openchamber.report = report;

    delete run.openCode.state.active.ses_child;
    run.openCode.state.records.ses_child.push(assistant('Toolbar fixed', 20, { tokens: { total: 12345 } }), idle('succeeded', 30));
    run.emit(idleStatus);
    await run.replayAfterDelivery();
    expect(run.openCode.state.synthetic).toEqual([toParent('Context: 12.3k · 0 compactions')]);
    expect(run.openCode.state.synthetic[0].text).toContain(line);
  });

  it.each([
    ['the last one', 'msg_i16', 'done'],
    ['an earlier one', 'msg_i13', undefined],
  ])('sends one message for several turns, with the status only when the report is %s', async (_, afterIdleId, status) => {
    const run = await archiveWhileRunning();
    run.openCode.state.sessions.ses_child.metadata.openchamber.report = { state: 'done', summary: 'Built', at: 900, afterIdleId };
    run.openCode.state.records.ses_child.push(assistant('Read the code', 12), idle('succeeded', 13), assistant('Built the toolbar', 15), idle('succeeded', 16));

    endTurn(run);
    await run.replayAfterDelivery();
    expect(run.openCode.state.synthetic).toEqual([toParent('Toolbar fixed')]);
    const [{ text, metadata }] = run.openCode.state.synthetic;
    for (const line of ['Read the code', 'Built the toolbar', closing]) expect(text).toContain(line);
    expect(text.includes('Status: done')).toBe(status === 'done');
    expect(metadata.status).toBe(status);
    expect(syntheticPosts(run.openCode)).toHaveLength(1);
  });

  const seedFollower = async (entry) => {
    const dataDir = await makeDataDir();
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [{
      id: 'dispatch-seeded', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, follow: true, statusNote: true, ...entry,
    }] }));
    const openCode = createOpenCode();
    openCode.state.sessions.ses_child = { ...openCode.state.sessions.ses_child, time: { archived: 500 }, metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } } };
    openCode.state.unreported.add('ses_child');
    return { dataDir, openCode };
  };

  it('sends nothing while the turn of an archived session runs, then the kept answers with it, once each', async () => {
    const seeded = await seedFollower({
      afterIdleId: 'msg_i5', held: { since: 0, bodies: ['Held answer'] }, passed: ['Passed answer'],
      waiting: { since: 0, at: 0, minutes: 1, waitingFor: 'make', summary: 'Building', checkIns: 0 },
    });
    seeded.openCode.state.active.ses_child = { type: 'running' };
    seeded.openCode.state.jobs = [{ id: 'sh_build', kind: 'shell', sessionID: 'ses_child', status: 'running', command: 'make', time: { started: 1 } }];
    seeded.openCode.state.records.ses_child.push(idle('succeeded', 5), user(11));
    const run = await createRuntime(seeded);
    run.runtime.start();
    await run.runtime.load();
    await run.drain();
    expect(syntheticPosts(run.openCode)).toEqual([]);

    endTurn(run);
    await run.replayAfterDelivery();
    expect(run.openCode.state.synthetic).toEqual([toParent('Toolbar fixed')]);
    const { text } = run.openCode.state.synthetic[0];
    for (const answer of ['Held answer', 'Passed answer', 'Toolbar fixed', ARCHIVED_NOTICE]) expect(text.split(answer)).toHaveLength(2);
  });

  it('sends no saved reminder into an archived session, only the answer it was kept for', async () => {
    const seeded = await seedFollower({
      afterIdleId: 'msg_i13', reminded: true, held: { since: 0, bodies: ['First try'] },
      checkIn: { messageId: 'msg_reminder01', reason: 'no-status', text: 'Report your status' },
    });
    seeded.openCode.state.records.ses_child.push(user(11), assistant('First try', 12), idle('succeeded', 13));
    const run = await createRuntime(seeded);
    run.runtime.start();
    await run.runtime.load();
    await run.replayAfterDelivery();
    expect(syntheticPosts(run.openCode)).toEqual([expect.objectContaining({ resume: true, text: expect.stringContaining('First try') })]);
    expect(run.openCode.state.synthetic).toEqual([toParent('First try')]);
    expect(run.openCode.state.synthetic[0].text).toContain(closing);
  });

  it.each([
    ['nothing kept', undefined],
    ['a kept answer', ['Passed answer']],
  ])('tells the parent once when a session is archived in an open wait, with %s', async (_, passed) => {
    const seeded = await seedFollower({
      afterIdleId: 'msg_i13', passed,
      waiting: { since: 0, at: 0, minutes: 1, waitingFor: 'make', summary: 'Building', checkIns: 0 },
    });
    seeded.openCode.state.records.ses_child.push(user(11), assistant('Started the build', 12, { tokens: { total: 12345 } }), idle('succeeded', 13));
    const run = await createRuntime(seeded);
    run.runtime.start();
    await run.runtime.load();
    await run.replayAfterDelivery();
    expect(syntheticPosts(run.openCode)).toHaveLength(1);
    expect(run.openCode.state.synthetic).toEqual([toParent(closing)]);
    expect(run.openCode.state.synthetic[0].text).toContain(`It was waiting for: make.\n${closing}`);
    for (const answer of passed ?? []) expect(run.openCode.state.synthetic[0].text).toContain(answer);
    expect(run.openCode.state.synthetic[0].text).toContain('Context: 12.3k · 0 compactions');
  });

  const openWait = { since: 0, at: 0, minutes: 1, waitingFor: 'make', summary: 'Building', checkIns: 0 };

  it.each([
    ['a kept answer', { held: { since: 0, bodies: ['Held answer'] } }, 'Held answer'],
    ['an open wait', { waiting: openWait }, 'It was waiting for: make.'],
  ])('sends nothing while the last turn has no end, then one message with %s', async (_, entry, line) => {
    const seeded = await seedFollower({ afterIdleId: 'msg_i13', ...entry });
    seeded.openCode.state.records.ses_child.push(user(11), assistant('Started', 12), idle('succeeded', 13), assistant('Toolbar fixed', 20));
    const run = await createRuntime(seeded);
    run.runtime.start();
    await run.runtime.load();
    await run.drain();
    expect(syntheticPosts(run.openCode)).toEqual([]);

    run.openCode.state.records.ses_child.push(idle('succeeded', 30));
    run.emit(idleStatus);
    await run.replayAfterDelivery();
    expect(run.openCode.state.synthetic).toEqual([toParent(closing)]);
    for (const part of [line, 'Toolbar fixed']) expect(run.openCode.state.synthetic[0].text).toContain(part);
  });

  /** A follower of an archived session whose last turn has no end record, on a clock and timers the test moves. */
  const startUnended = async (entry = {}, last = assistant('Half way', 20), options = {}) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const seeded = await seedFollower({ afterIdleId: 'msg_i13', ...entry });
    seeded.openCode.state.records.ses_child.push(user(11), assistant('Started', 12), idle('succeeded', 13), ...[last].flat());
    let clock = 1_000;
    const run = await createRuntime({ ...seeded, now: () => clock, ...options });
    run.runtime.start();
    await run.runtime.load();
    const pass = async (ms) => {
      clock += ms;
      await vi.advanceTimersByTimeAsync(ms);
      await run.drain();
    };
    // Past the quick rechecks, so only the limit is left.
    for (let recheck = 0; recheck < 5; recheck += 1) await pass(10);
    return { ...run, pass };
  };

  const stopped = 'The session was stopped before it finished.';
  const halfWay = `${stopped}\n\nIts last reply:\nHalf way`;

  it.each([
    ['a reply and nothing else owed', {}, assistant('Half way', 20), [`${halfWay}\n\n${closing}`]],
    ['a prompt with no reply yet', {}, user(20), [`${stopped}\n\n${closing}`]],
    ['an empty reply after its text', {}, [assistant('Half way', 20), assistant('', 21)], [`${halfWay}\n\n${closing}`]],
    ['an open wait', { waiting: openWait }, assistant('Half way', 20), [`${halfWay}\n\nIt was waiting for: make.\n${closing}`]],
    ['a kept answer', { held: { since: 0, bodies: ['Held answer'] } }, assistant('Half way', 20), [`Held answer\n\n${halfWay}\n\n${closing}`]],
  ])('gives up after five minutes on a turn that never ends, after a restart, with %s', async (_, entry, last, lines) => {
    const run = await startUnended(entry, last);
    await run.pass(299_000);
    expect(syntheticPosts(run.openCode)).toEqual([]);

    await run.pass(1_000);
    await vi.waitFor(() => expect(run.runtime.pending()).toEqual([]));
    expect(syntheticPosts(run.openCode)).toHaveLength(1);
    expect(run.openCode.state.synthetic).toEqual([toParent(closing)]);
    expect(run.openCode.state.synthetic[0].metadata).toMatchObject({ state: 'cancelled' });
    for (const line of lines) expect(run.openCode.state.synthetic[0].text).toContain(line);
  });

  it.each([
    ['with a busy event', true],
    ['seen only as running', false],
  ])('delivers the answer of a turn that OpenCode resumes within the limit, %s, and counts the limit anew', async (_, busy) => {
    const run = await startUnended();
    // OpenChamber continues an interrupted turn a minute after it restarted OpenCode.
    await run.pass(60_000);
    run.openCode.state.active.ses_child = { type: 'running' };
    if (busy) run.emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'busy' } } });
    // Without the event, the timer of the old limit is what finds it running.
    await run.pass(600_000);
    expect(syntheticPosts(run.openCode)).toEqual([]);

    // It is interrupted again: the five minutes start over.
    delete run.openCode.state.active.ses_child;
    run.emit(idleStatus);
    await run.pass(10);
    await run.pass(299_000);
    expect(syntheticPosts(run.openCode)).toEqual([]);

    run.openCode.state.records.ses_child.push(assistant('Toolbar fixed', 30), idle('succeeded', 31));
    run.emit(idleStatus);
    await run.pass(10);
    await vi.waitFor(() => expect(run.runtime.pending()).toEqual([]));
    expect(run.openCode.state.synthetic).toEqual([toParent('Toolbar fixed')]);
    expect(syntheticPosts(run.openCode)).toHaveLength(1);
  });

  it('sends the notice for a turn that never ends once when its first delivery fails', async () => {
    const run = await startUnended();
    run.openCode.state.syntheticStatus = [500];
    await run.pass(300_000);
    for (let retry = 0; retry < 5; retry += 1) await run.pass(10);
    await run.pass(600_000);
    expect(run.openCode.state.synthetic).toEqual([toParent(closing)]);
    expect(run.runtime.pending()).toEqual([]);
  });

  it('gives a prompt sent while the last message is still unposted its own entry, and delivers that answer too', async () => {
    const run = await startUnended();
    const { state } = run.openCode;
    state.syntheticStatus = Array(20).fill(500);
    await run.pass(300_000);
    expect(state.synthetic).toEqual([]);

    delete state.sessions.ses_child.time;
    state.unreported.delete('ses_child');
    state.active.ses_child = { type: 'running' };
    await run.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 40, afterIdleId: 'msg_i13' });
    state.syntheticStatus = [];
    for (let retry = 0; retry < 5; retry += 1) await run.pass(10);
    delete state.active.ses_child;
    state.records.ses_child.push(user(41), assistant('Second answer', 42), idle('succeeded', 43));
    run.emit(idleStatus);
    for (let retry = 0; retry < 5; retry += 1) await run.pass(10);
    await vi.waitFor(() => expect(state.synthetic).toEqual([toParent(closing), toParent('Second answer')]));
  });

  it('keeps the refused last message until it is accepted, under one new id, while a new prompt has its own entry and answer', async () => {
    const run = await startUnended();
    const { state, fetchImpl } = run.openCode;
    const passes = async () => { for (let retry = 0; retry < 5; retry += 1) await run.pass(10); };
    const answer = fetchImpl.getMockImplementation();
    let refusing = true;
    fetchImpl.mockImplementation((url, init) => (refusing && init?.body?.includes(ARCHIVED_NOTICE)
      ? Promise.resolve(new Response('{}', { status: 409 })) : answer(url, init)));
    await run.pass(300_000);
    await passes();
    await vi.waitFor(() => expect(run.runtime.pending()).toEqual([expect.objectContaining({ lastMessage: true, reportId: expect.any(String) })]));

    delete state.sessions.ses_child.time;
    state.unreported.delete('ses_child');
    state.active.ses_child = { type: 'running' };
    await run.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 40, afterIdleId: 'msg_i13' });
    await passes();
    delete state.active.ses_child;
    state.records.ses_child.push(user(41), assistant('Second answer', 42), idle('succeeded', 43));
    run.emit(idleStatus);
    await passes();
    await vi.waitFor(() => expect(state.synthetic).toEqual([toParent('Second answer')]));

    refusing = false;
    await passes();
    await vi.waitFor(() => expect(state.synthetic).toEqual([toParent('Second answer'), toParent(closing)]));
    expect(run.runtime.pending()).toEqual([expect.not.objectContaining({ lastMessage: true })]);
    const ids = new Set(syntheticPosts(run.openCode).filter(({ text }) => text.includes(ARCHIVED_NOTICE)).map(({ id }) => id));
    expect(ids.size).toBe(2);
  });

  it('marks the new follower, not the refused last message, when the parent sends a plain message', async () => {
    const run = await startUnended();
    const { state, fetchImpl } = run.openCode;
    const passes = async () => { for (let retry = 0; retry < 5; retry += 1) await run.pass(10); };
    const answer = fetchImpl.getMockImplementation();
    fetchImpl.mockImplementation((url, init) => (init?.body?.includes(ARCHIVED_NOTICE)
      ? Promise.resolve(new Response('{}', { status: 409 })) : answer(url, init)));
    await run.pass(300_000);
    await passes();
    await vi.waitFor(() => expect(run.runtime.pending()).toEqual([expect.objectContaining({ lastMessage: true })]));

    delete state.sessions.ses_child.time;
    state.unreported.delete('ses_child');
    state.active.ses_child = { type: 'running' };
    await run.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 40, afterIdleId: 'msg_i13' });
    await passes();
    delete state.active.ses_child;
    state.records.ses_child.push(user(41), assistant('Second answer', 42), idle('succeeded', 43));
    run.emit(idleStatus);
    await passes();
    await vi.waitFor(() => expect(state.synthetic).toEqual([toParent('Second answer')]));

    // Only a turn that answers the parent wakes it while the session reports a wait.
    state.records.ses_child.push({ ...user(51), id: 'msg_question1' });
    await run.runtime.noteParentMessage({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 50, prompt: { id: 'msg_question1' } });
    state.sessions.ses_child.metadata.openchamber.report = { state: 'waiting', summary: 'Verifying', waitingFor: 'make', minutes: 20, at: 2_000_000, afterIdleId: 'msg_i43' };
    state.records.ses_child.push(assistant('Third answer', 52), idle('succeeded', 53));
    run.emit(idleStatus);
    await passes();
    await vi.waitFor(() => expect(state.synthetic).toEqual([toParent('Second answer'), toParent('Third answer')]));
  });

  it('keeps the five-minute hold while another parent of the session refuses its result', async () => {
    const run = await startUnended({}, assistant('Half way', 20), { retryDelayMs: () => 200_000 });
    const answer = run.openCode.fetchImpl.getMockImplementation();
    run.openCode.fetchImpl.mockImplementation((url, init) => (String(url).includes('/ses_other/synthetic')
      ? Promise.resolve(new Response('{}', { status: 409 })) : answer(url, init)));
    await run.runtime.register({ parentSessionId: 'ses_other', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
    // The refused post and the two repeats of the conflict recovery end the tick; only then is its retry armed.
    await run.pass(10);
    await vi.waitFor(() => expect(syntheticPosts(run.openCode)).toHaveLength(3));
    await run.drain();
    await run.pass(200_000);
    await run.pass(99_000);
    expect(run.openCode.state.synthetic).toEqual([]);

    await run.pass(1_000);
    await vi.waitFor(() => expect(run.openCode.state.synthetic).toEqual([toParent(closing)]));
    expect(run.runtime.pending()).toEqual([expect.objectContaining({ parentSessionId: 'ses_other' })]);
  });

  it('keeps no reminder or advice for a session unarchived after its first delivery failed', async () => {
    const seeded = await seedFollower({
      afterIdleId: 'msg_i13', reminded: true, held: { since: 0, bodies: ['First try'] },
      checkIn: { messageId: 'msg_reminder01', reason: 'no-status', text: 'Report your status' },
    });
    seeded.openCode.state.records.ses_child.push(user(11), assistant('First try', 12), idle('succeeded', 13));
    seeded.openCode.state.syntheticStatus = [500];
    const run = await createRuntime({ ...seeded, retryDelayMs: () => 60_000 });
    run.runtime.start();
    await run.runtime.load();
    await vi.waitFor(() => expect(syntheticPosts(run.openCode)).toHaveLength(1));
    await run.drain();

    delete run.openCode.state.sessions.ses_child.time;
    run.emit(idleStatus);
    await vi.waitFor(() => expect(run.openCode.state.synthetic).toHaveLength(1));
    await run.drain();
    expect(run.openCode.state.synthetic).toEqual([toParent('First try')]);
    expect(run.openCode.state.synthetic[0].text).not.toContain('returnResult');
  });

  it.each([
    ['the answer it still owes, with its status and line', 'msg_i5', 1],
    ['nothing when nothing is owed', 'msg_i30', 0],
  ])('tells the parent %s for a session compacted while idle and then archived', async (_, afterIdleId, messages) => {
    const seeded = await seedFollower({ afterIdleId });
    seeded.openCode.state.sessions.ses_child.metadata.openchamber.report = { state: 'done', summary: 'Built', at: 900, afterIdleId: 'msg_i15' };
    seeded.openCode.state.records.ses_child.push(idle('succeeded', 5), compaction(14), idle('succeeded', 15),
      user(16), assistant('Toolbar fixed', 20), idle('succeeded', 30), compaction(40), idle('succeeded', 41));
    const run = await createRuntime({ ...seeded, now: () => 1_000 });
    run.runtime.start();
    await run.runtime.load();
    await vi.waitFor(() => expect(run.runtime.pending()).toEqual([]));
    await run.drain();
    expect(syntheticPosts(run.openCode)).toHaveLength(messages);
    for (const { text } of run.openCode.state.synthetic) {
      expect(text).toContain('Status: done\nBuilt\n\nToolbar fixed');
      expect(text).toContain(closing);
    }
  });

  it('follows as before when the session leaves the archive before its turn ends', async () => {
    const run = await archiveWhileRunning();
    delete run.openCode.state.sessions.ses_child.time;
    run.openCode.state.unreported.delete('ses_child');

    endTurn(run);
    await vi.waitFor(() => expect(run.openCode.state.synthetic).toEqual([toParent('Status: done')]));
    await run.drain();
    expect(run.openCode.state.synthetic[0].text).not.toContain(ARCHIVED_NOTICE);
    expect(run.runtime.pending()).toEqual([expect.objectContaining({ follow: true, afterIdleId: 'msg_i30' })]);
  });

  it('waits for the record that ends the turn when it trails the reply', async () => {
    const run = await archiveWhileRunning();
    delete run.openCode.state.active.ses_child;
    run.openCode.state.records.ses_child.push(assistant('Toolbar fixed', 20));
    run.emit(idleStatus);
    await run.drain();
    expect(run.runtime.pending()).toHaveLength(1);

    run.openCode.state.records.ses_child.push(idle('succeeded', 30));
    run.emit(idleStatus);
    await run.replayAfterDelivery();
    expect(run.openCode.state.synthetic).toEqual([toParent('Toolbar fixed')]);
  });

  it('sends the answer after a server restart between archiving and the end of the turn', async () => {
    const before = await archiveWhileRunning();
    before.runtime.stop();
    await before.runtime.flush();

    const run = await createRuntime({ dataDir: before.dataDir, openCode: before.openCode });
    delete run.openCode.state.active.ses_child;
    run.openCode.state.records.ses_child.push(assistant('Toolbar fixed', 20), idle('succeeded', 30));
    run.runtime.start();
    await run.runtime.load();
    await run.replayAfterDelivery();
    expect(run.openCode.state.synthetic).toEqual([toParent('Toolbar fixed')]);
  });

  it('keeps the one answer owed by a session archived before that turn produced anything', async () => {
    const run = await createRuntime();
    run.openCode.state.sessions.ses_child = { id: 'ses_child', time: { archived: 500 }, metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } } };
    await run.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
    await run.drain();

    endTurn(run);
    await run.replayAfterDelivery();
    expect(run.openCode.state.synthetic).toEqual([toParent('Toolbar fixed')]);
    expect(run.openCode.state.synthetic[0].text).not.toContain(ARCHIVED_NOTICE);
  });

  it('sends both answers when two turns of a followed session end before it is read', async () => {
    const { runtime, openCode } = await createRuntime();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    openCode.state.records.ses_child.push(idle('succeeded', 5), assistant('Report from review one', 12), idle('succeeded', 13), assistant('Report from review two', 20), idle('succeeded', 21));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: 'msg_i5' });
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    expect(openCode.state.synthetic[0].text).toContain('Report from review one');
    expect(openCode.state.synthetic[0].text).toContain('Report from review two');
    expect(runtime.pending()).toEqual([expect.objectContaining({ follow: true, afterIdleId: 'msg_i21' })]);
  });

  it('keeps a failed turn in the report when a later one succeeded before the read', async () => {
    const { runtime, openCode } = await createRuntime();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    openCode.state.records.ses_child.push(idle('succeeded', 5), assistant('', 12, { error: { message: 'timed out' } }), idle('failed', 13), assistant('Recovered', 20), idle('succeeded', 21));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: 'msg_i5' });
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    expect(openCode.state.synthetic[0].text).toContain('The session failed: timed out');
    expect(openCode.state.synthetic[0].text).toContain('Recovered');
  });

  const answeredFollowers = (count, parentSessionId = 'ses_lead') => Array.from({ length: count }, (_, index) => ({
    id: `dispatch-${index}`, parentSessionId, sessionId: `ses_worker${index}`, dispatchedAt: 100 + index, afterIdleId: `msg_i${String(index).padStart(3, '0')}`, follow: true,
  }));
  const storedIds = async (dataDir) => JSON.parse(await fs.readFile(path.join(dataDir, 'dispatch-results.json'), 'utf8')).entries.map((entry) => entry.id);

  it('at the limit the oldest session that answered and is idle gives its place, and the new answer arrives', async () => {
    const dataDir = await makeDataDir();
    const followers = answeredFollowers(200);
    followers[1].awaitingTurn = true;
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: followers }));
    const { runtime, openCode, emit } = await createRuntime({ dataDir });
    openCode.state.active = { ses_worker0: { type: 'busy' } };
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    openCode.state.records.ses_child.push(idle('succeeded', 5), user(11));

    const registered = await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 700, afterIdleId: 'msg_i5' });

    const kept = await storedIds(dataDir);
    expect(kept).toHaveLength(200);
    expect(kept).toEqual(expect.arrayContaining(['dispatch-0', 'dispatch-1', 'dispatch-3']));
    expect(kept).not.toContain('dispatch-2');
    expect(runtime.pending().map((entry) => entry.sessionId)).not.toContain('ses_worker2');

    openCode.state.records.ses_child.push(assistant('Child answer', 12), idle('succeeded', 13));
    emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.synthetic).toEqual([expect.objectContaining({ sessionID: 'ses_parent', text: expect.stringContaining('Child answer') })]));
    // Once its answer went out, the new session could give its place in turn; a new prompt to it takes that back.
    const childEntry = () => runtime.pending().find((entry) => entry.sessionId === 'ses_child');
    await vi.waitFor(() => expect(childEntry()).toMatchObject({ follow: true, afterIdleId: 'msg_i13' }));
    expect(childEntry().awaitingTurn).toBeUndefined();
    expect(await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 800, afterIdleId: 'msg_i13' })).toEqual(registered);
    expect(childEntry().awaitingTurn).toBe(true);
    const stored = JSON.parse(await fs.readFile(path.join(dataDir, 'dispatch-results.json'), 'utf8')).entries;
    expect(stored.find((entry) => entry.id === registered.id).awaitingTurn).toBe(true);
  });

  it.each([
    ['with an earlier answer', [assistant('Earlier answer', 4), idle('succeeded', 5)], 'msg_i5'],
    ['that is still empty', [], null],
  ])('counts a session handed over while idle, %s, as stopped until it gets a prompt, also when it is handed over again', async (_name, records, afterIdleId) => {
    const { runtime, openCode, dataDir } = await createRuntime();
    openCode.state.sessions.ses_old = { id: 'ses_old', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } } };
    openCode.state.records.ses_old = records;
    openCode.state.unreported.add('ses_old');
    const handOver = (dispatchedAt) => runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_old', dispatchedAt, afterIdleId, handedIdle: true });
    const stopped = () => vi.waitFor(async () => expect(await runtime.readTeam('ses_parent')).toEqual([{ sessionId: 'ses_old', state: 'stopped' }]));
    const first = await handOver(10);
    await stopped();
    expect(await handOver(20)).toEqual(first);
    await stopped();
    await runtime.flush();
    const [stored] = JSON.parse(await fs.readFile(path.join(dataDir, 'dispatch-results.json'), 'utf8')).entries;
    expect(stored).toMatchObject({ id: first.id, follow: true, afterIdleId, handedIdle: true });
    expect(stored.promptedAt).toBeUndefined();
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_old', dispatchedAt: 30, afterIdleId });
    expect(await runtime.readTeam('ses_parent')).toEqual([{ sessionId: 'ses_old', state: 'working' }]);
  });

  it('counts a session handed over while running as working until its turn reaches the lead', async () => {
    const { runtime, openCode, emit } = await createRuntime();
    openCode.state.sessions.ses_old = { id: 'ses_old', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } } };
    openCode.state.active.ses_old = { type: 'running' };
    openCode.state.records.ses_old = [user(5), assistant('Old answer', 6), idle('succeeded', 7)];
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_old', dispatchedAt: 10, afterIdleId: 'msg_i7' });
    await settle();
    expect(await runtime.readTeam('ses_parent')).toEqual([{ sessionId: 'ses_old', state: 'working' }]);
    delete openCode.state.active.ses_old;
    openCode.state.records.ses_old.push(user(11), assistant('Finished the old work', 12), idle('succeeded', 13));
    emit({ type: 'session.status', properties: { sessionID: 'ses_old', status: { type: 'idle' } } });
    await vi.waitFor(async () => expect(await runtime.readTeam('ses_parent')).toEqual([{ sessionId: 'ses_old', state: 'stopped' }]));
    expect(openCode.state.synthetic).toEqual([expect.objectContaining({ sessionID: 'ses_parent', text: expect.stringContaining('Finished the old work') })]);
  });

  it('counts a stored session without the mark as stopped once nothing can be on its way, and none that may still owe an answer', async () => {
    const recent = Date.now();
    const answered = [user(3), assistant('Earlier answer', 4), idle('succeeded', 5)];
    const prompt = { id: 'msg_next', type: 'user', payload: { text: 'go' }, delivery: 'queue' };
    const note = { id: 'msg_note', type: 'synthetic', payload: { text: 'Another session runs you now' }, delivery: 'steer' };
    const quiet = {
      ses_handed: { records: answered },
      ses_empty: { afterIdleId: null, records: [], inbox: [note] },
      ses_twice: { promptedAt: 8, records: answered },
      ses_emptytwice: { afterIdleId: null, promptedAt: 8, records: [] },
    };
    const owing = {
      ses_created: { afterIdleId: null, dispatchedAt: recent, records: [] },
      ses_prompted: { promptedAt: recent, records: answered },
      ses_queued: { records: answered, inbox: [prompt] },
      ses_started: { records: [...answered, user(9)] },
      ses_noidle: { afterIdleId: null, records: [user(3), assistant('No idle record yet', 4)] },
      ses_noinbox: { records: answered, inbox: null },
      ses_nohistory: { records: null },
    };
    const openCode = createOpenCode();
    const entries = Object.entries({ ...quiet, ...owing }).map(([sessionId, { records, inbox, ...extra }]) => {
      openCode.state.sessions[sessionId] = { id: sessionId, metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } } };
      openCode.state.records[sessionId] = records;
      openCode.state.inbox[sessionId] = inbox;
      openCode.state.unreported.add(sessionId);
      return { id: `dispatch-${sessionId}`, parentSessionId: 'ses_parent', sessionId, dispatchedAt: 7, afterIdleId: 'msg_i5', follow: true, awaitingTurn: true, ...extra };
    });
    const dataDir = await makeDataDir();
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries }));
    const { runtime } = await createRuntime({ dataDir, openCode });
    runtime.start();
    const marked = () => runtime.pending().filter((entry) => entry.handedIdle).map((entry) => entry.sessionId).sort();
    await vi.waitFor(() => expect(marked()).toEqual(Object.keys(quiet).sort()));
    await settle();
    expect(marked()).toEqual(Object.keys(quiet).sort());
    await vi.waitFor(async () => {
      const team = await runtime.readTeam('ses_parent');
      expect(team.filter(({ state }) => state === 'stopped').map(({ sessionId }) => sessionId).sort()).toEqual(Object.keys(quiet).sort());
    });
    expect(openCode.state.synthetic).toEqual([]);
  });

  it.each([
    ['handed over 10 seconds ago', 20_000, { dispatchedAt: 990_000 }],
    ['with a prompt that is then taken back', 30_000, { inbox: [{ id: 'msg_next', type: 'user', payload: { text: 'go' }, delivery: 'queue' }] }],
    ['whose OpenCode version wrote no idle record', 300_000, { records: [user(3), assistant('Done', 4, { finish: 'stop' })] }],
    ['stopped there', 300_000, { records: [user(3), assistant('Half w', 4, { error: { type: 'aborted', message: 'aborted' } })] }],
    ['cut off before a reply', 300_000, { records: [user(3)] }],
    ['cut off in a reply after the hand-over', 300_000, { records: [user(3), assistant('Half way', 9)] }],
    ['whose turn began after the hand-over', 300_000, { records: [user(9)], state: 'working' }],
  ])('looks again at a stored session %s', async (_, wait, { dispatchedAt = 7, inbox = [], records = [], state = 'stopped' }) => {
    vi.useFakeTimers({ now: 1_000_000 });
    const dataDir = await makeDataDir();
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [
      { id: 'dispatch-old', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt, afterIdleId: null, follow: true, awaitingTurn: true },
    ] }));
    const openCode = createOpenCode();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    openCode.state.unreported.add('ses_child');
    openCode.state.records.ses_child = records;
    openCode.state.inbox.ses_child = inbox;
    const { runtime } = await createRuntime({ dataDir, openCode });
    runtime.start();
    const inboxReads = () => openCode.fetchImpl.mock.calls.filter(([url]) => String(url).endsWith('/inbox')).length;
    // The first look and the three that follow an ended session.
    await vi.waitFor(() => expect(inboxReads()).toBe(4));
    openCode.state.inbox.ses_child = [];
    await vi.advanceTimersByTimeAsync(wait - 5_000);
    expect(await runtime.readTeam('ses_parent')).toEqual([{ sessionId: 'ses_child', state: 'working' }]);
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(async () => expect(await runtime.readTeam('ses_parent')).toEqual([{ sessionId: 'ses_child', state }]));
    expect(runtime.pending().map((entry) => entry.handedIdle)).toEqual([state === 'stopped' ? true : undefined]);
  });

  it.each([
    ['with an earlier answer', 'msg_i000', 'none'],
    ['that is still empty', null, 'none'],
    ['for the second time', 'msg_i000', 'this server'],
    ['for the second time, first by another server', 'msg_i000', 'another server'],
  ])('at the limit keeps the place of a session handed over while idle, %s, until its next answer went out', async (_name, afterIdleId, follower) => {
    const dataDir = await makeDataDir();
    const others = answeredFollowers(200).slice(1);
    const answered = { id: 'dispatch-old', parentSessionId: 'ses_parent', sessionId: 'ses_old', dispatchedAt: 1, afterIdleId, follow: true };
    const store = (entries) => fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries }));
    await store(follower === 'this server' ? [answered, ...others] : others);
    const { runtime, openCode, emit } = await createRuntime({ dataDir });
    openCode.state.sessions.ses_old = { id: 'ses_old', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } } };
    openCode.state.records.ses_old = afterIdleId ? [{ ...idle('succeeded', 5), id: afterIdleId }] : [];
    await runtime.load();
    if (follower === 'another server') await store([answered, ...others]);
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_old', dispatchedAt: 10, afterIdleId, handedIdle: true });
    await vi.waitFor(async () => expect(await runtime.readTeam('ses_parent')).toEqual([{ sessionId: 'ses_old', state: 'stopped' }]));
    await settle();

    await runtime.register({ parentSessionId: 'ses_other', sessionId: 'ses_child', dispatchedAt: 700, afterIdleId: null });

    expect(await storedIds(dataDir)).not.toContain('dispatch-1');
    openCode.state.records.ses_old.push(user(11), assistant('Next answer', 12), idle('succeeded', 13));
    emit({ type: 'session.status', properties: { sessionID: 'ses_old', status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.synthetic).toContainEqual(expect.objectContaining({ sessionID: 'ses_parent', text: expect.stringContaining('Next answer') })));
  });

  it('at the limit frees the session idle longest, skipping one this server is about to check and one another server changed', async () => {
    const dataDir = await makeDataDir();
    const followers = answeredFollowers(200);
    followers[2].afterIdleId = 'msg_i999';
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: followers }));
    const { runtime, emit } = await createRuntime({ dataDir, quietMs: 60_000 });
    await runtime.load();
    emit({ type: 'session.status', properties: { sessionID: 'ses_worker0', status: { type: 'idle' } } });
    const changedElsewhere = followers.map((entry) => (entry.id === 'dispatch-1' ? { ...entry, afterIdleId: 'msg_i001b' } : entry));
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: changedElsewhere }));

    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 700 });

    const kept = await storedIds(dataDir);
    expect(kept).toEqual(expect.arrayContaining(['dispatch-0', 'dispatch-1', 'dispatch-2']));
    expect(kept).not.toContain('dispatch-3');
  });

  it('at the limit refuses the new entry while every session there still works or owes an answer', async () => {
    const dataDir = await makeDataDir();
    const followers = answeredFollowers(199, 'ses_parent').map((entry, index) => (index % 2 === 0 ? { ...entry, awaitingTurn: true } : entry));
    const waiting = { id: 'dispatch-waiting', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: 'msg_i5' };
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [waiting, ...followers] }));
    const { runtime, openCode, emit } = await createRuntime({ dataDir });
    openCode.state.active = Object.fromEntries(followers.filter((entry) => !entry.awaitingTurn).map((entry) => [entry.sessionId, { type: 'busy' }]));
    openCode.state.records.ses_child.push(idle('succeeded', 5), user(11));

    await expect(runtime.register({ parentSessionId: 'ses_other', sessionId: 'ses_new', dispatchedAt: 500 })).rejects.toThrow('too many saved result subscriptions (limit: 200 across all parent sessions). OpenChamber could not find an idle session that had answered and could give up its place');
    expect(await storedIds(dataDir)).toHaveLength(200);

    openCode.state.records.ses_child.push(assistant('Child answer', 12), idle('succeeded', 13));
    emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.synthetic).toEqual([expect.objectContaining({ sessionID: 'ses_parent', text: expect.stringContaining('Child answer') })]));
  });

  it('at the limit refuses the new entry when it cannot read what runs', async () => {
    const dataDir = await makeDataDir();
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: answeredFollowers(200) }));
    const openCode = createOpenCode();
    const serve = openCode.fetchImpl.getMockImplementation();
    openCode.fetchImpl.mockImplementation((url, init) => (new URL(url).pathname === '/api/session/active' ? json({ error: 'down' }, 503) : serve(url, init)));
    const { runtime } = await createRuntime({ dataDir, openCode });

    await expect(runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 500 })).rejects.toThrow('limit: 200 across all parent sessions). OpenChamber could not find an idle session that had answered and could give up its place, or could not read which sessions were active');
    expect(await storedIds(dataDir)).toHaveLength(200);
  });

  it('keeps following after settling an entry stored before targets existed', async () => {
    const dataDir = await makeDataDir();
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [{
      id: 'dispatch-1', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: 'msg_i5', messageId: 'msg_000000000001AAAAAAAAAAAAAA',
    }] }));
    const openCode = createOpenCode();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    openCode.state.records.ses_child.push(idle('succeeded', 5), assistant('Answer', 12), idle('succeeded', 13));
    const { runtime } = await createRuntime({ dataDir, openCode });
    runtime.start();
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    await vi.waitFor(() => expect(runtime.pending()).toEqual([expect.objectContaining({ follow: true, afterIdleId: 'msg_i13' })]));
  });

  it('after a restart resends only the turn it had minted an id for, then the newer turn under its own id', async () => {
    const dataDir = await makeDataDir();
    // The parent got turn A, then the server stopped before it saved the cursor; turn B ended meanwhile.
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [{
      id: 'dispatch-1', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: 'msg_i5',
      follow: true, messageId: 'msg_000000000001AAAAAAAAAAAAAA', targetIdleId: 'msg_i13',
    }] }));
    const openCode = createOpenCode();
    openCode.state.seenIds.set('msg_000000000001AAAAAAAAAAAAAA', { sessionID: 'ses_parent', type: 'synthetic' });
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    openCode.state.records.ses_child.push(idle('succeeded', 5), assistant('Turn A', 12), idle('succeeded', 13), assistant('Turn B', 20), idle('succeeded', 21));
    const { runtime } = await createRuntime({ dataDir, openCode });
    runtime.start();
    await vi.waitFor(() => expect(openCode.state.synthetic).toEqual([expect.objectContaining({ text: expect.stringContaining('Turn B') })]));
    expect(syntheticPosts(openCode).map((post) => post.text.includes('Turn B') ? 'B' : 'A')).toEqual(['A', 'B']);
    expect(openCode.state.synthetic[0].text).not.toContain('Turn A');
  });

  it('does not deliver the same followed result again after another server saves an older snapshot', async () => {
    const { runtime, openCode, dataDir } = await createRuntime();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    openCode.state.active.ses_child = { type: 'running' };
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
    await vi.waitFor(() => expect(runtime.pending()).toEqual([expect.objectContaining({ follow: true })]));
    await runtime.flush();
    const other = await createRuntime({ openCode, dataDir });
    await other.runtime.load();

    delete openCode.state.active.ses_child;
    openCode.state.records.ses_child.push(assistant('First delivery', 12), idle('succeeded', 13));
    runtime.processPayload({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    await runtime.flush();
    runtime.stop();
    openCode.state.sessions.ses_another = { id: 'ses_another', title: 'Other session' };
    openCode.state.active.ses_another = { type: 'running' };
    await other.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_another', dispatchedAt: 14, afterIdleId: null });
    other.runtime.stop();

    const restarted = await createRuntime({ openCode, dataDir });
    restarted.runtime.start();
    await vi.waitFor(() => expect(restarted.runtime.pending()).toContainEqual(expect.objectContaining({ sessionId: 'ses_child', afterIdleId: 'msg_i13' })));
    expect(openCode.state.synthetic).toHaveLength(1);

    openCode.state.records.ses_child.push(assistant('Undelivered before restart', 15), idle('succeeded', 16));
    await restarted.runtime.flush();
    restarted.runtime.stop();
    const next = await createRuntime({ openCode, dataDir });
    next.runtime.start();
    await vi.waitFor(() => expect(next.runtime.pending()).toContainEqual(expect.objectContaining({ sessionId: 'ses_child', afterIdleId: 'msg_i16' })));
    expect(openCode.state.synthetic.map((message) => message.text)).toEqual([
      expect.stringContaining('First delivery'),
      expect.stringContaining('Undelivered before restart'),
    ]);
    expect(syntheticPosts(openCode)).toHaveLength(2);
  });

  it('sends one result when two servers start watching the same child before it ends', async () => {
    const { runtime, openCode, dataDir } = await createRuntime({ quietMs: 60_000 });
    const other = await createRuntime({ openCode, dataDir });
    await other.runtime.load();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    const dispatch = { parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null };
    const first = await runtime.register(dispatch);
    const stale = await createRuntime({ openCode, dataDir });
    await stale.runtime.load();
    openCode.state.records.ses_child.push(assistant('Earlier answer', 12), idle('succeeded', 13));
    await other.runtime.register({ ...dispatch, dispatchedAt: 14, afterIdleId: 'msg_i13' });
    openCode.state.records.ses_child.push(assistant('Later answer', 15), idle('succeeded', 16));
    const idleEvent = { type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } };
    other.emit(idleEvent);
    await vi.waitFor(() => expect(other.runtime.pending()).toEqual([expect.objectContaining({ id: first.id, afterIdleId: 'msg_i16' })]));
    await other.runtime.flush();
    // Reuse the existing follower even though this server loaded before it was registered.
    expect(await runtime.register(dispatch)).toEqual(first);
    stale.emit(idleEvent);
    await vi.waitFor(() => expect(stale.runtime.pending()).toEqual([
      expect.objectContaining({ follow: true, afterIdleId: 'msg_i16' }),
    ]));
    await stale.runtime.flush();
    expect(syntheticPosts(openCode)).toHaveLength(1);
    expect(openCode.state.synthetic[0].text).toContain('Earlier answer');
    expect(openCode.state.synthetic[0].text).toContain('Later answer');
  });

  it('never sends a followed session\'s answer to a parent that lost it before its first turn ended', async () => {
    const { runtime, openCode, emit } = await createRuntime();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    openCode.state.active.ses_child = { type: 'running' };
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
    await vi.waitFor(() => expect(runtime.pending()).toEqual([expect.objectContaining({ follow: true })]));
    delete openCode.state.sessions.ses_child.metadata;
    delete openCode.state.active.ses_child;
    openCode.state.records.ses_child.push(user(11), assistant('For the user now', 12), idle('succeeded', 13));
    emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
    await vi.waitFor(() => expect(runtime.pending()).toEqual([]));
    await settle();
    expect(openCode.state.synthetic).toEqual([]);
  });

  it('keeps following when the session record does not parse, and sends one answer for two entries of one pair', async () => {
    const { runtime, openCode } = await createRuntime();
    openCode.state.sessions.ses_child = { id: 'ses_child', title: 42 };
    openCode.state.records.ses_child.push(idle('succeeded', 5), assistant('One answer', 12), idle('succeeded', 13));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: 'msg_i5' });
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 11, afterIdleId: 'msg_i5' });
    await settle();
    expect(openCode.state.synthetic).toEqual([]);
    expect(runtime.pending()).toHaveLength(2);
    openCode.state.sessions.ses_child = { id: 'ses_child', title: 'Fix', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } } };
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    await settle();
    expect(syntheticPosts(openCode)).toHaveLength(1);
    expect(runtime.pending()).toEqual([expect.objectContaining({ follow: true, afterIdleId: 'msg_i13' })]);
  });

  describe('a child whose own background work still runs', () => {
    const job = { id: 'sh_verify', kind: 'shell', sessionID: 'ses_child', status: 'running', command: 'bun run verify', time: { started: 1 } };
    const start = async (overrides = {}) => {
      let clock = 1_000;
      const openCode = createOpenCode();
      openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
      openCode.state.unreported.add('ses_child');
      openCode.state.jobs = [job];
      const run = await createRuntime({ openCode, dataDir: await seedUnreported(), now: () => clock, waitCheckMs: 10, waitGraceMs: 0, ...overrides });
      openCode.state.records.ses_child.push(user(11), assistant('The verify run is on', 12), idle('succeeded', 13));
      await run.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
      const held = () => vi.waitFor(() => expect(run.runtime.pending()[0].held?.since).toBe(1_000));
      const end = (...records) => {
        openCode.state.records.ses_child.push(...records);
        run.emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'busy' } } });
        run.emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
      };
      const sent = (count) => vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(count));
      return { ...run, openCode, end, sent, held, pass: (ms) => { clock += ms; } };
    };

    it('does not wake the parent while it waits, and delivers the held answers with the later one', async () => {
      const { openCode, end, sent, held, runtime } = await start();
      await held();
      end(assistant('A second run is on', 20), idle('succeeded', 21));
      await vi.waitFor(() => expect(runtime.pending()[0].afterIdleId).toBe('msg_i21'));
      expect(openCode.state.synthetic).toEqual([]);
      openCode.state.jobs = [];
      end(assistant('Net green, 3 commits', 30), idle('succeeded', 31));
      await sent(1);
      const [{ text }] = openCode.state.synthetic;
      expect(text).toContain('The verify run is on\n\nA second run is on\n\nNet green, 3 commits');
      expect(text).not.toContain('without waking');
      await vi.waitFor(() => expect(runtime.pending()).toEqual([expect.not.objectContaining({ held: expect.anything() })]));
    });

    it('delivers a failure at once, with the answer it held', async () => {
      const { openCode, end, sent, held } = await start();
      await held();
      end(assistant('', 20, { error: { message: 'SIGKILL' } }), idle('failed', 21));
      await sent(1);
      expect(openCode.state.synthetic[0]).toMatchObject({ metadata: { state: 'error' }, text: expect.stringContaining('The verify run is on\n\nThe session failed: SIGKILL') });
    });

    it('delivers at once when the child, its subagent or its workflow waits on an answer', async () => {
      const subagent = { ...job, id: 'job_sub', kind: 'subagent', childSessionID: 'ses_sub' };
      for (const [jobs, state] of [[[job], { asking: 'ses_child' }], [[subagent], { asking: 'ses_sub' }], [[job], { runs: [{ name: 'audit', state: 'awaiting-approval' }] }]]) {
        const { openCode, sent } = await start({ ownWorkSources: sourcesOf(state) });
        openCode.state.jobs = jobs;
        await sent(1);
        expect(openCode.state.synthetic[0].metadata.wakesLead).toBe(true);
      }
    });

    it('tells the parent when the work ended and nothing woke the child, after a moment for the wake to start a turn', async () => {
      const { openCode, sent, held, pass } = await start({ waitGraceMs: 30 });
      await held();
      openCode.state.jobs = [];
      await settle();
      expect(openCode.state.synthetic).toEqual([]);
      pass(30);
      await sent(1);
      expect(openCode.state.synthetic[0].text).toContain('The verify run is on\n\nIts background work ended without waking it');
    });

    it('tells the parent once what the child waits on after 30 minutes, also after a restart', async () => {
      const { openCode, runtime, dataDir, held } = await start();
      await held();
      runtime.stop();
      await runtime.flush();
      const restarted = await createRuntime({ openCode, dataDir, now: () => 1_000 + 30 * 60_000, waitCheckMs: 10 });
      restarted.runtime.start();
      await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
      expect(openCode.state.synthetic[0].text).toContain('still runs:\n- shell: bun run verify');
      await settle();
      expect(openCode.state.synthetic).toHaveLength(1);
    });

    it('keeps a held answer whose records are gone from the newest page, and when the child is deleted', async () => {
      const paged = await start();
      await paged.held();
      paged.openCode.state.jobs = [];
      paged.openCode.state.records.ses_child.length = 0;
      paged.end(assistant('Done', 20), idle('succeeded', 21));
      await paged.sent(1);
      expect(paged.openCode.state.synthetic[0].text).toContain('The verify run is on\n\nDone');

      const deleted = await start();
      await deleted.held();
      delete deleted.openCode.state.sessions.ses_child;
      deleted.emit({ type: 'session.deleted', properties: { sessionID: 'ses_child' } });
      await deleted.sent(1);
      expect(deleted.openCode.state.synthetic[0]).toMatchObject({ metadata: { state: 'cancelled' }, text: expect.stringContaining('The verify run is on\n\nThe session was stopped') });
    });

    it('sends what it held to the parent when the user takes the child over', async () => {
      const { openCode, end, sent, held, runtime } = await start();
      await held();
      delete openCode.state.sessions.ses_child.metadata;
      end(assistant('For the user now', 20), idle('succeeded', 21));
      await sent(1);
      expect(openCode.state.synthetic[0].text).toContain('The verify run is on');
      expect(openCode.state.synthetic[0].text).not.toContain('For the user now');
      await vi.waitFor(() => expect(runtime.pending()).toEqual([]));
    });

    it('sends what it held after 30 minutes, or once it waits on an answer, while a later turn still runs', async () => {
      const late = await start();
      await late.held();
      late.openCode.state.active.ses_child = { type: 'running' };
      late.emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'busy' } } });
      await settle();
      expect(late.openCode.state.synthetic).toEqual([]);
      late.pass(30 * 60_000);
      await late.sent(1);
      expect(late.openCode.state.synthetic[0].text).toContain('working on its next turn');
      delete late.openCode.state.active.ses_child;
      late.openCode.state.jobs = [];
      late.end(assistant('Done', 20), idle('succeeded', 21));
      await late.sent(2);
      expect(late.openCode.state.synthetic[1].text).not.toContain('The verify run is on');

      const state = {};
      const asking = await start({ ownWorkSources: sourcesOf(state) });
      await asking.held();
      asking.openCode.state.active.ses_child = { type: 'running' };
      state.asking = 'ses_child';
      await asking.sent(1);
      expect(asking.openCode.state.synthetic[0].metadata.wakesLead).toBe(true);
    });

    it('keeps watching after the 30-minute note, also after a restart, and says once when the work ended without waking the child', async () => {
      const { openCode, runtime, dataDir, held, pass, sent } = await start();
      await held();
      pass(30 * 60_000);
      await sent(1);
      await vi.waitFor(() => expect(runtime.pending()[0]).toMatchObject({ watching: true, afterIdleId: 'msg_i13' }));
      runtime.stop();
      await runtime.flush();
      const restarted = await createRuntime({ openCode, dataDir, now: () => 9_000_000, waitCheckMs: 10, waitGraceMs: 0 });
      restarted.runtime.start();
      await settle();
      openCode.state.jobs = null;
      await settle();
      expect(openCode.state.synthetic).toHaveLength(1);
      openCode.state.jobs = [];
      await sent(2);
      const { text } = openCode.state.synthetic[1];
      expect(text).toContain('ended without waking it');
      expect(text).not.toContain('The verify run is on');
      await settle();
      expect(openCode.state.synthetic).toHaveLength(2);
    });

    it('sends no such note when the watched work wakes the child', async () => {
      const { openCode, end, held, pass, sent } = await start();
      await held();
      pass(30 * 60_000);
      await sent(1);
      openCode.state.active.ses_child = { type: 'running' };
      openCode.state.jobs = [];
      end();
      await settle();
      delete openCode.state.active.ses_child;
      end(assistant('Done', 20), idle('succeeded', 21));
      await sent(2);
      expect(openCode.state.synthetic[1].text).toContain('\nDone\n');
      await settle();
      expect(openCode.state.synthetic).toHaveLength(2);
    });

    it('retries a refused delivery with the same text, the list of running work included', async () => {
      const { openCode, pass, sent, held } = await start();
      await held();
      openCode.state.syntheticStatus.push(503);
      pass(30 * 60_000);
      await sent(1);
      const posts = syntheticPosts(openCode);
      expect(posts).toHaveLength(2);
      expect(posts[1]).toEqual(posts[0]);
      expect(posts[0].text).toContain('- shell: bun run verify');
    });

    it('replays a refused batch unchanged when the child is taken over or deleted, or its records move on', async () => {
      const refuse = async () => {
        const run = await start({ retryDelayMs: () => 200 });
        await run.held();
        run.openCode.state.syntheticStatus.push(503);
        run.openCode.state.jobs = [];
        run.end(assistant('Net green', 20), idle('succeeded', 21));
        await vi.waitFor(() => expect(syntheticPosts(run.openCode)).toHaveLength(1));
        return run;
      };
      const taken = await refuse();
      delete taken.openCode.state.sessions.ses_child.metadata;
      await taken.sent(1);
      const moved = await refuse();
      moved.openCode.state.records.ses_child.length = 0;
      moved.openCode.state.records.ses_child.push(assistant('Newer', 30), idle('succeeded', 31));
      await moved.sent(2);
      const deleted = await refuse();
      delete deleted.openCode.state.sessions.ses_child;
      await deleted.sent(2);
      for (const { openCode } of [taken, moved, deleted]) {
        const [first, replay] = syntheticPosts(openCode);
        expect(replay).toEqual(first);
        expect(replay.text).toContain('The verify run is on\n\nNet green');
      }
      expect(moved.openCode.state.synthetic[1].text).toContain('Newer');
      expect(moved.openCode.state.synthetic[1].text).not.toContain('Net green');
      expect(deleted.openCode.state.synthetic[1].text).not.toContain('Net green');
    });

    it('sends a saved message even when the child can no longer be read', async () => {
      const { openCode, held, pass, sent } = await start();
      await held();
      openCode.state.syntheticStatus.push(503);
      const served = openCode.fetchImpl.getMockImplementation();
      openCode.fetchImpl.mockImplementation(async (url, init) => {
        const { pathname } = new URL(url);
        if (pathname === '/api/session/ses_child/message' && syntheticPosts(openCode).length > 0) return json({ error: 'down' }, 500);
        return served(url, init);
      });
      pass(30 * 60_000);
      await sent(1);
    });

    it('stays within the limit and shows the last failure however many answers are sent together', async () => {
      const dataDir = await makeDataDir();
      const openCode = createOpenCode();
      openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
      openCode.state.records.ses_child.push(idle('succeeded', 5), assistant('', 12, { error: { message: 'SIGKILL' } }), idle('failed', 13));
      await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [{
        id: 'dispatch-1', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 1, afterIdleId: 'msg_i5', follow: true,
        held: { since: 1_000, bodies: Array.from({ length: 260 }, () => 'x'.repeat(400)) },
      }] }));
      const { runtime } = await createRuntime({ dataDir, openCode });
      runtime.start();
      await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
      expect(openCode.state.synthetic[0].text.length).toBeLessThan(50_300);
      expect(openCode.state.synthetic[0].text).toContain('The session failed: SIGKILL');
      expect(openCode.state.synthetic[0].text).toContain('earlier answers are left out');
    });

    it('keeps the 30 minutes when the child gets busy right before they end', async () => {
      const { openCode, emit, sent, held, pass } = await start({ waitCheckMs: 60_000 });
      await held();
      pass(30 * 60_000 - 20);
      openCode.state.active.ses_child = { type: 'running' };
      emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'busy' } } });
      pass(20);
      await sent(1);
    });

    it('keeps a later failure visible when the answers sent together are too long for one message', async () => {
      const { openCode, end, sent, held } = await start();
      await held();
      end(assistant('x'.repeat(49_000), 20), idle('succeeded', 21));
      await settle();
      end(assistant('', 30, { error: { message: 'SIGKILL' } }), idle('failed', 31));
      await sent(1);
      end(assistant('y'.repeat(60_000), 40), idle('succeeded', 41));
      await settle();
      end(assistant('', 50, { error: { message: 'SECOND' } }), idle('failed', 51));
      await sent(2);
      expect(openCode.state.synthetic[1].text.length).toBeLessThan(50_300);
      expect(openCode.state.synthetic[1].text).toContain('The session failed: SECOND');
    });

    it('counts waits, running workflows and the sessions the child runs as its own work', async () => {
      for (const state of [{ waits: [{ sessionID: 'ses_child', source: 'timer' }] }, { pulls: [{ title: 'PR' }] }, { runs: [{ name: 'audit', state: 'running' }] }]) {
        const { openCode, held } = await start({ ownWorkSources: sourcesOf(state) });
        openCode.state.jobs = [];
        await held();
        await settle();
        expect(openCode.state.synthetic).toEqual([]);
      }
      const other = await start({ ownWorkSources: sourcesOf({ waits: [{ sessionID: 'ses_other', source: 'timer' }] }) });
      other.openCode.state.jobs = [];
      await other.sent(1);

      const nestedState = {};
      const nested = await createRuntime({ dataDir: await seedUnreported(), waitCheckMs: 10, ownWorkSources: sourcesOf(nestedState) });
      nested.openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
      nested.openCode.state.unreported.add('ses_child');
      nested.openCode.state.sessions.ses_grand = { id: 'ses_grand', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_child' } } };
      nested.openCode.state.active.ses_grand = { type: 'running' };
      nested.openCode.state.records.ses_child.push(assistant('Delegated', 12), idle('succeeded', 13));
      await nested.runtime.register({ parentSessionId: 'ses_child', sessionId: 'ses_grand', dispatchedAt: 10, afterIdleId: null });
      await nested.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
      await vi.waitFor(() => expect(nested.runtime.pending().find((entry) => entry.sessionId === 'ses_child').held).toBeDefined());
      expect(nested.openCode.state.synthetic).toEqual([]);
      nestedState.asking = 'ses_grand';
      await vi.waitFor(() => expect(nested.openCode.state.synthetic.map(({ sessionID }) => sessionID)).toEqual(['ses_parent']));
    });

    it('wakes the parent when what still runs cannot be read', async () => {
      const openCode = createOpenCode();
      openCode.state.jobs = null;
      openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
      openCode.state.records.ses_child.push(assistant('On it', 12), idle('succeeded', 13));
      openCode.state.unreported.add('ses_child');
      const { runtime } = await createRuntime({ openCode, dataDir: await seedUnreported() });
      await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
      await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    });

    it('answers at once to a parent that only sent a prompt to a session the user talks to', async () => {
      const openCode = createOpenCode();
      openCode.state.jobs = [job];
      openCode.state.records.ses_child.push(assistant('On it', 12), idle('succeeded', 13));
      const { runtime } = await createRuntime({ openCode });
      await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
      await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    });
  });

  describe('a child that states its status', () => {
    const job = { id: 'sh_dev', kind: 'shell', sessionID: 'ses_child', status: 'running', command: 'bun run dev', time: { started: 1 } };
    const waitingOnVerify = { state: 'waiting', summary: 'Verify is running', waitingFor: 'bun run verify', minutes: 20 };
    const start = async ({ jobs = [job], openCode = createOpenCode(), ...overrides } = {}) => {
      let clock = 1_000;
      const child = openCode.state.sessions.ses_child;
      child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
      openCode.state.unreported.add('ses_child');
      openCode.state.jobs = jobs;
      const run = await createRuntime({ openCode, now: () => clock, waitCheckMs: 10, waitGraceMs: 0, ...overrides });
      await run.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
      // The report the tool writes: tied to the newest idle record, '' before the first.
      const reportNow = (report) => {
        clock += 1;
        const newestIdle = openCode.state.records.ses_child.filter((record) => record.type === 'idle').at(-1)?.id ?? '';
        child.metadata.openchamber.report = { ...report, at: clock, afterIdleId: newestIdle };
      };
      // One turn of the child: the report it made, if any, then the records the turn left.
      const end = (report, text) => {
        if (report) reportNow(report);
        clock += 1;
        openCode.state.records.ses_child.push(assistant(text, clock), idle('succeeded', clock));
        run.emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'busy' } } });
        run.emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
      };
      const sentTo = (sessionID) => openCode.state.synthetic.filter((message) => message.sessionID === sessionID);
      const reaches = (sessionID, count) => vi.waitFor(() => expect(sentTo(sessionID)).toHaveLength(count));
      // The report tool itself, called inside a turn, with the event OpenCode sends for the metadata it writes.
      const tool = createSessionReport({
        now: () => clock,
        readSession: async () => child,
        readLastIdleId: async () => openCode.state.records.ses_child.filter((record) => record.type === 'idle').at(-1)?.id ?? null,
        updateSessionMetadata: async (_id, update) => {
          child.metadata = mergeMetadataPatch(child.metadata, update(child.metadata));
          return { changed: true };
        },
      });
      const say = async (report) => {
        await tool.report(report, 'ses_child');
        run.emit({ type: 'session.metadata.updated', properties: { sessionID: 'ses_child', metadata: child.metadata } });
      };
      const open = () => {
        openCode.state.active.ses_child = { type: 'running' };
        run.emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'busy' } } });
      };
      const close = (text, outcome = 'succeeded') => {
        delete openCode.state.active.ses_child;
        clock += 1;
        openCode.state.records.ses_child.push(assistant(text, clock), idle(outcome, clock));
        run.emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
      };
      return { ...run, openCode, end, reportNow, say, open, close, sentTo, reaches, pass: (ms) => { clock += ms; } };
    };

    describe('a wait that goes on', () => {
      const MINUTE = 60_000;
      const stuck = (minutes) => ({ state: 'waiting', summary: 'The request is still out', waitingFor: 'the stuck request', minutes });
      const asks = { state: 'needs-decision', summary: 'It does not answer', question: 'Keep waiting?' };

      it('tells the parent and the child at twice the first estimate while the turn that reported it is still open', async () => {
        const { open, say, close, pass, sentTo, reaches, emit, runtime } = await start();
        open();
        await say(stuck(3));
        await settle();
        pass(3 * MINUTE);
        await say(stuck(5));
        // Steps of the open turn do not put the check off.
        for (let step = 0; step < 5; step += 1) emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'busy' } } });
        pass(2 * MINUTE);
        await settle();
        expect(sentTo('ses_parent')).toEqual([]);
        pass(MINUTE);
        await reaches('ses_parent', 1);
        await reaches('ses_child', 1);
        expect(sentTo('ses_parent')[0]).toMatchObject({ resume: true, metadata: { status: 'waiting', wakesLead: true, wait: { first: 3, reports: 2, minutes: 5 } } });
        expect(sentTo('ses_parent')[0].text).toContain('Waiting 6 min so far over 2 waiting reports; its first estimate was 3 min.');
        expect(sentTo('ses_child')[0]).toMatchObject({ resume: true, delivery: 'steer', metadata: { source: 'openchamber-check-in', reason: 'overdue' } });
        expect(sentTo('ses_child')[0].text).toContain('You first estimated 3 minutes for this wait (the stuck request); 6 minutes have passed over 2 waiting reports. Stop polling.');

        // The turn itself still reaches the parent once it ends, as a quiet note, and nobody is told twice.
        close('Still nothing');
        await reaches('ses_parent', 2);
        expect(sentTo('ses_parent')[1]).toMatchObject({ resume: false, metadata: { status: 'waiting' } });
        await settle();
        expect(sentTo('ses_child')).toHaveLength(1);
        expect(sentTo('ses_parent')).toHaveLength(2);
        expect(runtime.pending()).toHaveLength(1);
      });

      it('keeps its first report and first estimate across a question to the parent and the answer', async () => {
        const { open, say, close, pass, sentTo, reaches } = await start();
        open();
        await say(stuck(3));
        pass(5 * MINUTE);
        await say(asks);
        close('Asked');
        await reaches('ses_parent', 1);
        open();
        pass(64 * MINUTE);
        await settle();
        expect(sentTo('ses_parent')).toHaveLength(1);
        await say(stuck(12));
        await reaches('ses_parent', 2);
        expect(sentTo('ses_parent')[1]).toMatchObject({ resume: true, metadata: { wakesLead: true, wait: { first: 3 } } });
        expect(sentTo('ses_parent')[1].text).toContain('Waiting 69 min so far over 2 waiting reports; its first estimate was 3 min.');
        await reaches('ses_child', 1);

        await say(asks);
        close('Asked again');
        await reaches('ses_parent', 3);
        open();
        await say(stuck(12));
        close('Waiting again');
        await reaches('ses_parent', 4);
        expect(sentTo('ses_parent')[3].resume).toBe(false);
        expect(sentTo('ses_parent')[3].text).toContain('over 3 waiting reports; its first estimate was 3 min.');
        await settle();
        expect(sentTo('ses_child')).toHaveLength(1);
        expect(sentTo('ses_parent')).toHaveLength(4);
      });

      it('goes on after a turn that failed under it', async () => {
        const { open, say, close, pass, sentTo, reaches } = await start();
        open();
        await say(stuck(3));
        close('', 'failed');
        await reaches('ses_parent', 1);
        pass(10 * MINUTE);
        open();
        await say(stuck(3));
        await reaches('ses_parent', 2);
        expect(sentTo('ses_parent')[1].text).toContain('Waiting 10 min so far over 2 waiting reports; its first estimate was 3 min.');
      });

      it.each([
        ['reports done', (say) => say({ state: 'done', summary: 'It answered' }), {}],
        ['reports failed', (say) => say({ state: 'failed', summary: 'It refused' }), {}],
        ['says with its next report that the wait is over', async () => {}, { waitOver: true }],
      ])('ends once the child %s, and the next wait is measured on its own', async (_, finish, extra) => {
        const { open, say, pass, sentTo, reaches } = await start();
        open();
        await say(stuck(3));
        pass(5 * MINUTE);
        await finish(say);
        await say({ ...stuck(4), waitingFor: 'the build', ...extra });
        pass(7 * MINUTE);
        await settle();
        expect(sentTo('ses_parent')).toEqual([]);
        pass(MINUTE);
        await reaches('ses_parent', 1);
        expect(sentTo('ses_parent')[0].text).toContain('Waiting 8 min so far over 1 waiting report; its first estimate was 4 min.');
      });

      it('is told of in a later open turn only while what it waits on still runs', async () => {
        const build = { kind: 'shell', id: 'sh_dev', label: 'bun run dev' };
        const { openCode, end, open, pass, sentTo, reaches } = await start();
        end({ ...waitingOnVerify, waitingOn: [build] }, 'Started it');
        await reaches('ses_parent', 1);
        open();
        openCode.state.jobs = [];
        pass(60 * MINUTE);
        await settle();
        expect(sentTo('ses_parent')).toHaveLength(1);
        expect(sentTo('ses_child')).toEqual([]);
        openCode.state.jobs = [job];
        await reaches('ses_parent', 2);
        await reaches('ses_child', 1);
      });

      it('is not told of in a later open turn when a wait bound to nothing has nothing left running', async () => {
        const { openCode, end, open, pass, sentTo, reaches } = await start();
        end(waitingOnVerify, 'Started it');
        await reaches('ses_parent', 1);
        open();
        openCode.state.jobs = [];
        pass(60 * MINUTE);
        await settle();
        expect(sentTo('ses_parent')).toHaveLength(1);
        expect(sentTo('ses_child')).toEqual([]);
        openCode.state.jobs = [job];
        await reaches('ses_parent', 2);
      });

      it('is told of once across a restart and a refused delivery', async () => {
        const { openCode, dataDir, runtime, open, say, pass, sentTo, reaches } = await start();
        open();
        await say(stuck(3));
        await vi.waitFor(() => expect(runtime.pending()[0].episode).toBeDefined());
        runtime.stop();
        await runtime.flush();
        pass(6 * MINUTE);
        openCode.state.syntheticStatus = [500, undefined, 500];
        const next = await createRuntime({ openCode, dataDir, now: () => 1_000 + 6 * MINUTE, waitCheckMs: 10, waitGraceMs: 0 });
        next.runtime.start();
        await reaches('ses_parent', 1);
        await reaches('ses_child', 1);
        await settle();
        expect(sentTo('ses_parent')).toHaveLength(1);
        expect(sentTo('ses_child')).toHaveLength(1);
      });
    });

    describe('an answer to a message the parent sent', () => {
      const MINUTE = 60_000;
      const asksBack = { openchamber: { promptedBy: { sessionID: 'ses_parent', title: 'Lead' } } };
      // session.send with returnResult: the prompt lands in the child, then the registration names it.
      const ask = async ({ openCode, runtime }, id = 'msg_question1', { landed = true, metadata = asksBack, owner = {}, prompt = { id } } = {}) => {
        if (landed) openCode.state.records.ses_child.push({ ...user(1), id, metadata });
        await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 2_000, follow: true, prompt, ...owner });
      };
      const waitingChild = async (overrides) => {
        const run = await start(overrides);
        run.end(waitingOnVerify, 'Started verify');
        await run.reaches('ses_parent', 1);
        return run;
      };
      const times = (run, text) => run.sentTo('ses_parent').filter((message) => message.text.includes(text)).length;

      it.each([
        ['reports waiting again', { ...waitingOnVerify, minutes: 60 }],
        ['ends the turn without a status', null],
      ])('reaches the parent at once when the waiting child %s, and the wait goes on as it was', async (_, report) => {
        const run = await waitingChild();
        run.pass(15 * MINUTE);
        await ask(run);
        run.end(report, 'Yes, the menu test is in that run');
        await run.reaches('ses_parent', 2);
        const answer = run.sentTo('ses_parent')[1];
        expect(answer).toMatchObject({ resume: true, metadata: { status: 'waiting', wakesLead: true, wait: { first: 20 } } });
        expect(answer.text).toContain('Yes, the menu test is in that run');
        expect(run.runtime.pending()[0].waiting).toMatchObject({ since: answer.metadata.wait.since, first: 20 });
        await settle();
        expect(run.sentTo('ses_child')).toEqual([]);
        expect(run.sentTo('ses_parent')).toHaveLength(2);

        // A turn nobody asked for is quiet again, and twice the first estimate still comes at its time.
        run.end(report, 'A background note');
        await settle();
        expect(run.sentTo('ses_parent').filter((message) => message.resume)).toHaveLength(1);
        run.pass(26 * MINUTE);
        await vi.waitFor(() => expect(run.sentTo('ses_parent').filter((message) => message.resume)).toHaveLength(2));
        expect(run.sentTo('ses_parent').at(-1).text).toContain('its first estimate was 20 min. It is being told to stop polling');

        run.end({ state: 'done', summary: 'Verify is green' }, 'All green');
        await vi.waitFor(() => expect(times(run, 'All green')).toBe(1));
        expect(times(run, 'Yes, the menu test is in that run')).toBe(1);
      });

      it('reaches the parent when the message landed in a turn something else started', async () => {
        const run = await waitingChild();
        run.open();
        run.openCode.state.records.ses_child.push({ type: 'synthetic', id: 'msg_wake', text: 'A subagent is done', time: { created: 1 } }, assistant('Looking', 1));
        await ask(run);
        run.close('Answered on the way');
        await run.reaches('ses_parent', 2);
        expect(run.sentTo('ses_parent')[1]).toMatchObject({ resume: true });
        expect(run.sentTo('ses_parent')[1].text).toContain('Answered on the way');
      });

      it('waits for the turn that took the message in: the one before it stays quiet', async () => {
        const run = await waitingChild();
        run.openCode.state.inbox.ses_child = [{ id: 'msg_question1', type: 'user', payload: { text: 'go' }, delivery: 'steer' }];
        await ask(run, 'msg_question1', { landed: false });
        run.end(null, 'Background note');
        await settle();
        expect(run.sentTo('ses_parent')).toHaveLength(1);
        run.openCode.state.inbox.ses_child = [];
        run.openCode.state.records.ses_child.push({ ...user(1), id: 'msg_question1', metadata: asksBack });
        run.end(null, 'The real answer');
        await run.reaches('ses_parent', 2);
        expect(run.sentTo('ses_parent')[1].text).toContain('The real answer');
        expect(run.sentTo('ses_parent')[1].text).not.toContain('Background note');
      });

      it('sends only the turn that answers when quiet turns ended around it before the read', async () => {
        const run = await waitingChild();
        const { records } = run.openCode.state;
        await ask(run, 'msg_question1', { landed: false });
        records.ses_child.push(
          assistant('Before', 5_000), idle('succeeded', 5_001),
          { ...user(1), id: 'msg_question1', metadata: asksBack }, assistant('The answer', 5_002), idle('succeeded', 5_003),
          assistant('After', 5_004), idle('succeeded', 5_005),
        );
        await run.reaches('ses_parent', 2);
        await settle();
        expect(run.sentTo('ses_parent')).toHaveLength(2);
        expect(run.sentTo('ses_parent')[1].text).toContain('The answer');
        expect(run.sentTo('ses_parent')[1].text).not.toMatch(/Before|After/);
        run.end({ state: 'done', summary: 'Green' }, 'All green');
        await run.reaches('ses_parent', 3);
        expect(run.sentTo('ses_parent')[2].text).toMatch(/Before[\s\S]*After[\s\S]*All green/);
        expect(times(run, 'The answer')).toBe(1);
      });

      it('finds a long turn whose first records left the newest page', async () => {
        const run = await waitingChild();
        await ask(run, 'msg_question1', { landed: false });
        run.openCode.state.records.ses_child = [];
        run.end(null, 'After sixty steps');
        await run.reaches('ses_parent', 2);
        expect(run.sentTo('ses_parent')[1].text).toContain('After sixty steps');
        run.end(null, 'A background note');
        await settle();
        expect(run.sentTo('ses_parent')).toHaveLength(2);
      });

      it('is the answer to its own command and not to those a sibling sent just before', async () => {
        const run = await waitingChild();
        const { records } = run.openCode.state;
        // One of the sibling's was already in the history when the position was read, the other still in the inbox.
        records.ses_child.push({ ...user(1), id: 'msg_sibling1' });
        await ask(run, '', { landed: false, prompt: { after: 'msg_sibling1', pending: ['msg_sibling2'] } });
        run.end(waitingOnVerify, 'For the sibling');
        await run.reaches('ses_parent', 2);
        records.ses_child.push({ ...user(1), id: 'msg_sibling2' });
        run.end(waitingOnVerify, 'For the sibling again');
        await run.reaches('ses_parent', 3);
        records.ses_child.push({ ...user(1), id: 'msg_own' });
        run.end(waitingOnVerify, 'For the parent');
        await vi.waitFor(() => expect(times(run, 'For the parent')).toBe(1));
        await settle();
        expect(times(run, 'For the parent')).toBe(1);
        expect(times(run, 'For the sibling')).toBe(0);
        expect(run.sentTo('ses_parent').filter((message) => message.resume)).toHaveLength(1);
      });

      it.each([
        ['a waiting report', waitingOnVerify],
        ['no status', null],
      ])('ties each of two commands to its own turn when the first ended with %s before it was noted', async (_, report) => {
        const run = await waitingChild();
        const prompt = { after: run.openCode.state.records.ses_child.at(-1).id, pending: [] };
        run.openCode.state.records.ses_child.push({ ...user(1), id: 'msg_command1' });
        run.end(report, 'First reviewed');
        await settle();
        await ask(run, '', { landed: false, prompt });
        await vi.waitFor(() => expect(times(run, 'First reviewed')).toBe(1));
        await settle();
        await ask(run, '', { landed: false, prompt });
        run.openCode.state.records.ses_child.push({ ...user(1), id: 'msg_command2' });
        run.end(waitingOnVerify, 'Second reviewed');
        await vi.waitFor(() => expect(times(run, 'Second reviewed')).toBe(1));
        run.openCode.state.records.ses_child.push({ ...user(1), id: 'msg_unrelated' });
        run.end(waitingOnVerify, 'Something else');
        await settle();
        expect(times(run, 'Something else')).toBe(0);
        expect(times(run, 'First reviewed')).toBe(1);
      });

      it.each([
        ['a waiting report', waitingOnVerify, 2],
        ['no status', null, 1],
        ['done', { state: 'done', summary: 'Green' }, 2],
      ])('reaches the parent once when the turn ended with %s before the message was noted', async (_, report, sentBefore) => {
        const run = await waitingChild();
        run.openCode.state.records.ses_child.push({ ...user(1), id: 'msg_question1', metadata: asksBack });
        run.end(report, 'The quick answer');
        await settle();
        await run.reaches('ses_parent', sentBefore);
        await ask(run, 'msg_question1', { landed: false });
        await vi.waitFor(() => expect(times(run, 'The quick answer')).toBe(1));
        await settle();
        expect(run.sentTo('ses_parent').filter((message) => message.resume)).toHaveLength(1);
        run.end({ state: 'done', summary: 'All done' }, 'All green');
        await vi.waitFor(() => expect(times(run, 'All green')).toBe(1));
        expect(times(run, 'The quick answer')).toBe(1);
      });

      it('is noted through a server that loaded before another one registered the child', async () => {
        const dataDir = await makeDataDir();
        const openCode = createOpenCode();
        const early = await createRuntime({ dataDir, openCode, now: () => 1_500, waitCheckMs: 10, waitGraceMs: 0 });
        await early.runtime.load();
        const run = await waitingChild({ dataDir, openCode });
        const note = (sessionId) => early.runtime.noteParentMessage({ parentSessionId: 'ses_parent', sessionId, dispatchedAt: 2_000, prompt: { id: 'msg_question1' } });
        await note('ses_unknown');
        expect(early.runtime.pending()).toEqual([]);
        await note('ses_child');
        openCode.state.records.ses_child.push({ ...user(1), id: 'msg_question1', metadata: asksBack });
        run.end(waitingOnVerify, 'The answer');
        await vi.waitFor(() => expect(times(run, 'The answer')).toBe(1));
        await settle();
        expect(times(run, 'The answer')).toBe(1);
        expect(run.sentTo('ses_parent')).toHaveLength(2);
      });

      it('is kept when another server moved the entry on since this one read it', async () => {
        const run = await waitingChild();
        const other = await createRuntime({ openCode: run.openCode, dataDir: run.dataDir, now: () => 1_500, waitCheckMs: 10, waitGraceMs: 0 });
        await other.runtime.load();
        run.end(waitingOnVerify, 'Still running');
        await run.reaches('ses_parent', 2);
        await settle();
        run.runtime.stop();
        await run.runtime.flush();
        await other.runtime.noteParentMessage({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 2_000, prompt: { id: 'msg_question1' } });
        expect(other.runtime.pending()[0].asked).toEqual([{ id: 'msg_question1' }]);
      });

      it('reaches the parent once across a refused delivery and a restart', async () => {
        const run = await waitingChild();
        await ask(run);
        run.openCode.state.syntheticStatus = [500];
        run.end(null, 'The answer');
        await vi.waitFor(() => expect(run.openCode.state.syntheticStatus).toEqual([]));
        run.runtime.stop();
        await run.runtime.flush();
        const next = await createRuntime({ openCode: run.openCode, dataDir: run.dataDir, now: () => 5_000, waitCheckMs: 10, waitGraceMs: 0 });
        next.runtime.start();
        await run.reaches('ses_parent', 2);
        await settle();
        expect(times(run, 'The answer')).toBe(1);
        expect(next.runtime.pending()[0].waiting).toBeDefined();
      });

      it('is not held for the work still running when the child gives no status after its reminder', async () => {
        const run = await start();
        run.end({ state: 'done', summary: 'Built' }, 'Built');
        await run.reaches('ses_parent', 1);
        await ask(run);
        run.end(null, 'The answer');
        await run.reaches('ses_child', 1);
        run.end(null, 'Nothing to add');
        await run.reaches('ses_parent', 2);
        expect(run.sentTo('ses_parent')[1].text).toContain('The answer\n\nNothing to add');

        // From here the child is known to give no status.
        await ask(run, 'msg_question2');
        run.end(null, 'The second answer');
        await run.reaches('ses_parent', 3);
        expect(run.sentTo('ses_parent')[2].text).toContain('The second answer');
      });

      it('is one turn per message, with no result asked for: the creating prompt and a later wake stay quiet', async () => {
        const run = await start();
        run.openCode.state.records.ses_child.push({ ...user(1), id: 'msg_create1', metadata: asksBack });
        run.end(waitingOnVerify, 'Started verify');
        await run.reaches('ses_parent', 1);
        expect(run.sentTo('ses_parent')[0]).toMatchObject({ resume: false });

        run.openCode.state.records.ses_child.push({ ...user(1), id: 'msg_question1', metadata: asksBack });
        await run.runtime.noteParentMessage({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 2_000, prompt: { id: 'msg_question1' } });
        run.end(waitingOnVerify, 'The answer');
        await run.reaches('ses_parent', 2);
        expect(run.sentTo('ses_parent')[1]).toMatchObject({ resume: true });
        expect(times(run, 'The answer')).toBe(1);

        run.end(waitingOnVerify, 'Woken by a timer');
        await run.reaches('ses_parent', 3);
        expect(run.sentTo('ses_parent')[2]).toMatchObject({ resume: false });
        expect(times(run, 'Woken by a timer')).toBe(0);
      });

      it('stays quiet when a session that is not the parent wrote', async () => {
        const run = await waitingChild();
        run.openCode.state.records.ses_child.push({ ...user(1), id: 'msg_other1' });
        await run.runtime.noteParentMessage({ parentSessionId: 'ses_other', sessionId: 'ses_child', dispatchedAt: 2_000, prompt: { id: 'msg_other1' } });
        run.end(null, 'For someone else');
        await settle();
        expect(run.sentTo('ses_parent')).toHaveLength(1);
      });

      it('wakes a parent on another machine', async () => {
        const written = [];
        const hub = { hub: 'hub-server-id-0123456789', hubLabel: 'Laptop' };
        const openCode = createOpenCode();
        openCode.state.jobs = [job];
        openCode.state.unreported.add('ses_child');
        openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', remoteOwner: { ...hub, sessionId: 'ses_parent' }, report: { ...waitingOnVerify, at: 100, afterIdleId: '' } } };
        const run = await createRuntime({ openCode, now: () => 1_000, waitCheckMs: 10, outbox: () => ({ write: async (entry) => { written.push(entry); } }) });
        openCode.state.records.ses_child.push(assistant('Started', 101, { tokens: { total: 9200 } }), idle('succeeded', 102));
        await run.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null, follow: true, remoteOwner: hub });
        await vi.waitFor(() => expect(written).toHaveLength(1));
        expect(written[0].wake).toBe(false);
        expect(written[0].text).toContain('Context: 9.2k · 0 compactions');
        await ask(run, 'msg_question1', { landed: false, owner: { remoteOwner: hub } });
        openCode.state.records.ses_child.push({ ...user(103), id: 'msg_question1' }, assistant('The answer', 104, { tokens: { total: 17000 } }), idle('succeeded', 105));
        await vi.waitFor(() => expect(written).toHaveLength(2));
        expect(written[1]).toMatchObject({ wake: true, metadata: { wakesLead: true } });
        expect(written[1].text).toContain('The answer');
        expect(written[1].text).toContain('Context: 17k · 0 compactions');
      });
    });

    it('delivers done and a question at once and wakes the parent, whatever the child still runs', async () => {
      const { end, sentTo, reaches } = await start();
      end({ state: 'done', summary: 'Toolbar fixed, checks pass' }, 'The long final answer');
      await reaches('ses_parent', 1);
      expect(sentTo('ses_parent')[0]).toMatchObject({
        resume: true,
        delivery: 'steer',
        metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'completed', status: 'done', title: 'Fix the toolbar' },
      });
      expect(sentTo('ses_parent')[0].text).toContain('state="completed" status="done"');
      expect(sentTo('ses_parent')[0].text).toContain('Status: done\nToolbar fixed, checks pass\n\nThe long final answer');

      end({ state: 'needs-decision', summary: 'Two ways to fix the menu', question: 'Keep the old shortcut?' }, 'Details of both');
      await reaches('ses_parent', 2);
      expect(sentTo('ses_parent')[1]).toMatchObject({ resume: true, metadata: { status: 'needs-decision' } });
      expect(sentTo('ses_parent')[1].text).toContain('Status: needs-decision\nTwo ways to fix the menu\nQuestion: Keep the old shortcut?\n\nDetails of both');
      expect(sentTo('ses_child')).toEqual([]);
    });

    it('records a waiting note in the parent without waking it, and leaves the child alone while its work runs', async () => {
      const { end, sentTo, reaches, pass } = await start();
      end(waitingOnVerify, 'Started verify, a long answer');
      await reaches('ses_parent', 1);
      expect(sentTo('ses_parent')[0]).toMatchObject({ resume: false, metadata: { state: 'completed', status: 'waiting' } });
      expect(sentTo('ses_parent')[0].metadata.wakesLead).toBeUndefined();
      expect(sentTo('ses_parent')[0].text).toContain('Status: waiting\nVerify is running\nWaiting for: bun run verify (about 20 min)');
      expect(sentTo('ses_parent')[0].text).toContain('session.messages for ses_child');
      expect(sentTo('ses_parent')[0].text).not.toContain('a long answer');
      pass(29 * 60_000);
      await settle();
      expect(sentTo('ses_child')).toEqual([]);
      expect(sentTo('ses_parent')).toHaveLength(1);
    });

    it('holds a waiting note while the parent runs, so landing in its run cannot start another turn', async () => {
      const { end, sentTo, reaches, openCode } = await start();
      openCode.state.active = { ses_parent: { type: 'busy' } };
      end(waitingOnVerify, 'Started verify');
      await settle();
      expect(sentTo('ses_parent')).toEqual([]);
      openCode.state.active = {};
      await reaches('ses_parent', 1);
      expect(sentTo('ses_parent')[0]).toMatchObject({ resume: false, metadata: { status: 'waiting' } });
    });

    it('checks in with the child, and not the parent, when the wait runs past its estimate', async () => {
      const { end, sentTo, reaches, pass } = await start();
      end(waitingOnVerify, 'Started verify');
      await reaches('ses_parent', 1);
      pass(30 * 60_000);
      await reaches('ses_child', 1);
      expect(sentTo('ses_child')[0]).toMatchObject({
        id: expect.stringMatching(/^msg_/),
        resume: true,
        delivery: 'steer',
        metadata: { source: 'openchamber-check-in', reason: 'overdue', parentSessionID: 'ses_parent' },
      });
      expect(sentTo('ses_child')[0].text).toContain('You reported waiting for: bun run verify, expected about 20 minutes; 30 minutes have passed. If that is still how it should be, report waiting again');
      await settle();
      expect(sentTo('ses_child')).toHaveLength(1);
      expect(sentTo('ses_parent')).toHaveLength(1);
    });

    it('wakes the parent once and tells the child to stop polling at twice its first estimate, however often it reported waiting again', async () => {
      const { end, sentTo, reaches, pass } = await start();
      end(waitingOnVerify, 'Started verify');
      await reaches('ses_parent', 1);
      pass(15 * 60_000);
      end({ ...waitingOnVerify, minutes: 60 }, 'Still building');
      await reaches('ses_parent', 2);
      expect(sentTo('ses_parent')[1]).toMatchObject({ resume: false });
      expect(sentTo('ses_parent')[1].text).toContain('Waiting 15 min so far over 2 waiting reports; its first estimate was 20 min.');
      expect(sentTo('ses_parent')[1].metadata.wait).toMatchObject({ minutes: 60, first: 20, reports: 2, waitingFor: 'bun run verify' });
      pass(26 * 60_000);
      await reaches('ses_parent', 3);
      await reaches('ses_child', 1);
      expect(sentTo('ses_parent')[2]).toMatchObject({ resume: true, metadata: { status: 'waiting', wakesLead: true } });
      expect(sentTo('ses_parent')[2].text).toContain('Waiting 41 min so far over 2 waiting reports; its first estimate was 20 min. It is being told to stop polling and report the cause.');
      expect(sentTo('ses_child')[0]).toMatchObject({ resume: true, metadata: { source: 'openchamber-check-in' } });
      expect(sentTo('ses_child')[0].text).toContain('You first estimated 20 minutes for this wait (bun run verify); 41 minutes have passed over 2 waiting reports. Stop polling.');

      end({ ...waitingOnVerify, minutes: 60 }, 'Found the cause, it ends with the queue');
      await reaches('ses_parent', 4);
      expect(sentTo('ses_parent')[3]).toMatchObject({ resume: false });
      await settle();
      expect(sentTo('ses_child')).toHaveLength(1);
      expect(sentTo('ses_parent')).toHaveLength(4);
    });

    it('lets a turn without a status pass in silence while the wait it reported still runs', async () => {
      const { end, sentTo, reaches } = await start();
      end(waitingOnVerify, 'Started verify');
      await reaches('ses_parent', 1);
      end(null, 'A subagent sent an interim note, nothing new');
      await settle();
      expect(sentTo('ses_child')).toEqual([]);
      expect(sentTo('ses_parent')).toHaveLength(1);

      end(waitingOnVerify, 'Still running');
      await reaches('ses_parent', 2);
      end({ state: 'done', summary: 'Verify is green' }, 'All green');
      await reaches('ses_parent', 3);
      // The silent turn's answer is kept: a child that finished there and forgot its status loses nothing.
      expect(sentTo('ses_parent')[2].text).toContain('Status: done\nVerify is green\n\nA subagent sent an interim note, nothing new\n\nAll green');
    });

    it('records one quiet note when a waiting child ended a turn without a status and then reported waiting again', async () => {
      const { openCode, end, reportNow, sentTo, reaches, emit, pass } = await start();
      end(waitingOnVerify, 'Started verify');
      await reaches('ses_parent', 1);
      pass(1);
      openCode.state.records.ses_child.push(assistant('Looked at the queue', 5_000), idle('succeeded', 5_001));
      reportNow(waitingOnVerify);
      openCode.state.records.ses_child.push(assistant('Still waiting', 6_000), idle('succeeded', 6_001));
      emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
      await reaches('ses_parent', 2);
      await settle();
      expect(sentTo('ses_parent')).toHaveLength(2);
      expect(sentTo('ses_parent')[1]).toMatchObject({ resume: false, metadata: { status: 'waiting' } });
      // The answer of the turn without a status is kept for the report that ends the wait.
      end({ state: 'done', summary: 'Verify is green' }, 'All green');
      await reaches('ses_parent', 3);
      expect(sentTo('ses_parent')[2].text).toContain('Looked at the queue');
    });

    it('checks in once nothing the child started is left to wake it, after a moment for a wake to start a turn', async () => {
      const { end, sentTo, reaches, pass } = await start({ jobs: [], waitGraceMs: 30 });
      end(waitingOnVerify, 'Started verify');
      await reaches('ses_parent', 1);
      await settle();
      expect(sentTo('ses_child')).toEqual([]);
      pass(30);
      await reaches('ses_child', 1);
      expect(sentTo('ses_child')[0]).toMatchObject({ resume: true, metadata: { reason: 'nothing-runs' } });
      expect(sentTo('ses_child')[0].text).toContain('You reported waiting for: bun run verify, but nothing you started is running now');
    });

    describe('a wait bound to what it waits on', () => {
      const build = { kind: 'shell', id: 'sh_build', label: 'bun run build', file: '/data/shell/sh_build.out', directory: '/repo' };
      const buildJob = { id: 'sh_build', kind: 'shell', sessionID: 'ses_child', status: 'running', command: 'bun run build', time: { started: 1 } };
      const bound = (...waitingOn) => ({ state: 'waiting', summary: 'Build running', waitingFor: 'the build', minutes: 20, waitingOn });
      const startBound = async (report, overrides = {}) => {
        const run = await start({ jobs: [buildJob], waitGraceMs: 30, ...overrides });
        run.runtime.start();
        run.openCode.state.shells.sh_build = { id: 'sh_build', status: 'running', file: build.file };
        run.end(report, 'Started the build');
        await run.reaches('ses_parent', 1);
        await settle();
        return run;
      };

      it('wakes the child once when its work ended without waking it, with the notice OpenCode left in its inbox', async () => {
        const { openCode, sentTo, reaches, pass } = await startBound(bound(build));
        openCode.state.jobs = [];
        openCode.state.inbox.ses_child = [{ id: 'msg_notice', type: 'synthetic', payload: { text: 'BUILD-OK', metadata: { source: 'shell', jobID: 'sh_build', state: 'completed' } } }];
        await settle();
        expect(sentTo('ses_child')).toEqual([]);
        pass(30);
        await reaches('ses_child', 1);
        expect(sentTo('ses_child')[0]).toMatchObject({ resume: true, metadata: { source: 'openchamber-check-in', reason: 'ended' } });
        expect(sentTo('ses_child')[0].text).toBe([
          'You reported waiting for: the build. Since then:',
          "- shell sh_build (bun run build) ended (completed); OpenCode's notice with its result arrives with this message.",
          'Take what you need from it and report where things stand.',
        ].join('\n'));
        pass(60_000);
        await settle();
        expect(sentTo('ses_child')).toHaveLength(1);
        expect(sentTo('ses_parent')).toHaveLength(1);
      });

      it('tells the child a shell is gone when OpenCode still lists it running but no longer knows it, as after a restart', async () => {
        const { openCode, sentTo, reaches, pass, listeners } = await startBound(bound(build));
        openCode.state.shells.sh_build = 'gone';
        for (const listener of listeners.status) listener({ type: 'connect' });
        await settle();
        pass(30);
        await reaches('ses_child', 1);
        expect(sentTo('ses_child')[0].text).toContain('- shell sh_build (bun run build) is gone: OpenCode no longer knows it and recorded no result. Its output file, if it survived: /data/shell/sh_build.out');
      });

      it('keeps waiting, and tells the child nothing, while what the wait is bound to cannot be read', async () => {
        const { openCode, sentTo, pass, listeners } = await startBound(bound(build));
        openCode.state.jobs = null;
        openCode.state.shells.sh_build = null;
        for (const listener of listeners.status) listener({ type: 'connect' });
        for (let step = 0; step < 5; step += 1) {
          pass(60_000);
          await settle();
        }
        expect(sentTo('ses_child')).toEqual([]);
        openCode.state.jobs = [buildJob];
        openCode.state.shells.sh_build = { id: 'sh_build', status: 'running', file: build.file };
        pass(60_000);
        await settle();
        expect(sentTo('ses_child')).toEqual([]);
      });

      it('wakes the child when a subagent it waits on stopped without reporting, and not while the subagent works', async () => {
        const subagent = { kind: 'subagent', id: 'ses_sub', label: 'review' };
        const subagentJob = { id: 'job_sub', kind: 'subagent', sessionID: 'ses_child', status: 'running', childSessionID: 'ses_sub', title: 'review', time: { started: 1 } };
        const { openCode, sentTo, reaches, pass } = await startBound(bound(subagent), { jobs: [subagentJob] });
        openCode.state.active = { ses_sub: { type: 'busy' } };
        pass(60_000);
        await settle();
        expect(sentTo('ses_child')).toEqual([]);
        // Stopped mid-task: OpenCode still lists its job as running, but the subagent is idle and nothing of it runs.
        openCode.state.active = {};
        await settle();
        pass(30);
        await reaches('ses_child', 1);
        expect(sentTo('ses_child')[0].text).toContain('- subagent ses_sub (review) stopped without reporting: it is idle and nothing of it runs. Read its last reply with session.messages for ses_sub');
      });

      it('waits on for a subagent whose own work runs after its interim report, when OpenCode no longer lists the subagent itself', async () => {
        const subagent = { kind: 'subagent', id: 'ses_sub', label: 'review' };
        const { openCode, runtime, sentTo, reaches, pass } = await startBound(bound(subagent), {
          jobs: [{ kind: 'subagent', id: 'ses_sub', sessionID: 'ses_child', status: 'running', title: 'review', time: { started: 1 }, childSessionID: 'ses_sub', agent: 'General', description: 'review' }],
        });
        openCode.state.sessions.ses_sub = { id: 'ses_sub', parentID: 'ses_child', title: 'review' };
        openCode.state.sessions.ses_deep = { id: 'ses_deep', parentID: 'ses_sub', title: 'nested' };
        openCode.state.sessions.ses_other = { id: 'ses_other', title: 'Unrelated' };
        openCode.state.inbox.ses_child = [{ id: 'msg_interim', type: 'synthetic', payload: { text: 'Interim note', metadata: { source: 'subagent', childID: 'ses_sub', agent: 'General', state: 'completed' } } }];
        const shellOf = (sessionID) => ({ kind: 'shell', id: 'sh_1', sessionID, status: 'running', title: 'sleep 90', time: { started: 2 }, shellID: 'sh_1', command: 'sleep 90' });
        // Its command runs, then the command's end wakes it, then a subagent of its own does the same.
        for (const [jobs, active] of [[[shellOf('ses_sub')], {}], [[], { ses_sub: { type: 'running' } }], [[shellOf('ses_deep')], {}]]) {
          openCode.state.jobs = jobs;
          openCode.state.active = { ...active, ses_other: { type: 'running' } };
          await settle();
          pass(60_000);
          await settle();
          expect(sentTo('ses_child')).toEqual([]);
          expect(await runtime.readWork('ses_child', '/repo')).toEqual([expect.objectContaining(subagent)]);
        }
        openCode.state.jobs = [];
        openCode.state.active = { ses_other: { type: 'running' } };
        await settle();
        pass(30);
        await reaches('ses_child', 1);
      });

      it('wakes the child when an OpenCode restart lost the command its subagent waited on, though OpenCode still lists it running', async () => {
        const subagent = { kind: 'subagent', id: 'ses_sub', label: 'review' };
        const shell = { kind: 'shell', id: 'sh_1', sessionID: 'ses_sub', status: 'running', time: { started: 2 }, command: 'sleep 90' };
        const { openCode, sentTo, reaches, pass } = await startBound(bound(subagent), { jobs: [shell] });
        openCode.state.sessions.ses_sub = { id: 'ses_sub', parentID: 'ses_child', title: 'review', location: { directory: '/repo' } };
        openCode.state.shells.sh_1 = { id: 'sh_1', status: 'running', file: '/data/shell/sh_1.out' };
        pass(60_000);
        await settle();
        expect(sentTo('ses_child')).toEqual([]);
        openCode.state.shells.sh_1 = 'gone';
        pass(60_000);
        await settle();
        pass(30);
        await reaches('ses_child', 1);
        expect(sentTo('ses_child')[0].text).toContain('- subagent ses_sub (review) stopped: its background command sh_1 is gone, as after an OpenCode restart, and will not wake it.');
      });

      it('wakes the child when an OpenCode restart ended the subagent its own subagent waited on', async () => {
        const subagent = { kind: 'subagent', id: 'ses_sub', label: 'review' };
        const nested = { kind: 'subagent', id: 'ses_deep', sessionID: 'ses_sub', status: 'running', time: { started: 2 }, childSessionID: 'ses_deep', title: 'nested' };
        const { openCode, sentTo, reaches, pass } = await startBound(bound(subagent), { jobs: [nested], active: { ses_deep: { type: 'running' } } });
        openCode.state.sessions.ses_sub = { id: 'ses_sub', parentID: 'ses_child', title: 'review', location: { directory: '/repo' } };
        openCode.state.sessions.ses_deep = { id: 'ses_deep', parentID: 'ses_sub', title: 'nested', location: { directory: '/repo' } };
        openCode.state.active = { ses_deep: { type: 'running' } };
        pass(60_000);
        await settle();
        expect(sentTo('ses_child')).toEqual([]);
        openCode.state.active = {};
        pass(60_000);
        await settle();
        pass(30);
        await reaches('ses_child', 1);
        expect(sentTo('ses_child')[0].text).toContain('- subagent ses_sub (review) stopped: its subagent ses_deep is gone, as after an OpenCode restart, and will not wake it.');
      });
    });

    it('wakes the parent instead of a third check-in on one wait, then goes on following', async () => {
      const { end, sentTo, reaches, runtime } = await start({ jobs: [] });
      end(waitingOnVerify, 'Started verify');
      await reaches('ses_child', 1);
      end(waitingOnVerify, 'Still waiting');
      await reaches('ses_child', 2);
      end(waitingOnVerify, 'Still waiting, again');
      await reaches('ses_parent', 4);
      expect(sentTo('ses_parent').map((message) => message.resume)).toEqual([false, false, false, true]);
      expect(sentTo('ses_parent')[3].text).toContain('Status: waiting\nVerify is running\nWaiting for: bun run verify (about 20 min)\n\nIt has been waiting for 0 minutes on: bun run verify. 2 check-ins with it did not end the wait');
      expect(sentTo('ses_parent')[3].metadata.wakesLead).toBe(true);
      await settle();
      expect(sentTo('ses_child')).toHaveLength(2);
      expect(sentTo('ses_parent')).toHaveLength(4);

      end({ state: 'done', summary: 'Verify is green' }, 'All green');
      await reaches('ses_parent', 5);
      expect(sentTo('ses_parent')[4]).toMatchObject({ resume: true, metadata: { status: 'done' } });
      expect(runtime.pending()).toEqual([expect.not.objectContaining({ waiting: expect.anything() })]);
    });

    it('reminds a child that ended a turn without a status once, then delivers as for a session without the tool', async () => {
      const { end, sentTo, reaches, runtime } = await start({ jobs: [], waitGraceMs: 60_000 });
      end(null, 'First answer');
      await reaches('ses_child', 1);
      expect(sentTo('ses_child')[0]).toMatchObject({ resume: true, metadata: { source: 'openchamber-check-in', reason: 'no-status' } });
      expect(sentTo('ses_child')[0].text).toContain('You ended your turn without a status. Call openchamber_report');
      expect(sentTo('ses_parent')).toEqual([]);

      end(null, 'Second answer');
      await reaches('ses_parent', 1);
      expect(sentTo('ses_parent')[0]).toMatchObject({ resume: true, metadata: expect.not.objectContaining({ status: expect.anything() }) });
      expect(sentTo('ses_parent')[0].text).toContain('First answer\n\nSecond answer');
      expect(runtime.pending()).toEqual([expect.objectContaining({ unreported: true })]);

      end(null, 'Third answer');
      await reaches('ses_parent', 2);
      expect(sentTo('ses_child')).toHaveLength(1);

      end({ state: 'done', summary: 'Now with a status' }, 'Fourth answer');
      await reaches('ses_parent', 3);
      expect(sentTo('ses_parent')[2].text).toContain('Status: done\nNow with a status\n\nFourth answer');
      expect(runtime.pending()).toEqual([expect.not.objectContaining({ unreported: true })]);
    });

    describe('a compaction OpenCode runs on the idle child', () => {
      const compactIdle = (openCode, emit, ...records) => {
        openCode.state.records.ses_child.push(compaction(7_000), ...records, idle('succeeded', 7_001));
        emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
      };

      it('is no turn of the child: nothing reaches the parent and the child is not reminded', async () => {
        const { openCode, end, sentTo, reaches, emit } = await start({ waitGraceMs: 60_000 });
        end({ state: 'done', summary: 'Answered' }, 'The answer');
        await reaches('ses_parent', 1);
        compactIdle(openCode, emit);
        await settle();
        expect(sentTo('ses_parent')).toHaveLength(1);
        expect(sentTo('ses_child')).toEqual([]);
      });

      it('is a turn when it also started an answer', async () => {
        const { openCode, end, reportNow, sentTo, reaches, emit } = await start({ waitGraceMs: 60_000 });
        end({ state: 'done', summary: 'Answered' }, 'The answer');
        await reaches('ses_parent', 1);
        reportNow({ state: 'done', summary: 'Answered after the compaction' });
        compactIdle(openCode, emit, assistant('Answer started by the compaction', 7_000));
        await reaches('ses_parent', 2);
        expect(sentTo('ses_parent')[1].text).toContain('Status: done\nAnswered after the compaction\n\nAnswer started by the compaction');
        expect(sentTo('ses_child')).toEqual([]);
      });

      it('leaves the next real turn to deliver once, with its own answer only', async () => {
        const { openCode, end, sentTo, reaches, emit } = await start({ waitGraceMs: 60_000 });
        end({ state: 'done', summary: 'Answered' }, 'The answer');
        await reaches('ses_parent', 1);
        compactIdle(openCode, emit);
        await settle();
        end({ state: 'done', summary: 'Answered again' }, 'The second answer');
        await reaches('ses_parent', 2);
        await settle();
        expect(sentTo('ses_parent')).toHaveLength(2);
        expect(sentTo('ses_parent')[1].text).toContain('Status: done\nAnswered again\n\nThe second answer');
        expect(sentTo('ses_parent')[1].text).not.toContain('The answer\n');
        expect(sentTo('ses_child')).toEqual([]);
      });

      it('places a report the child made while the turn after it runs on that turn, and delivers it with its text', async () => {
        const { openCode, end, open, say, close, sentTo, reaches, emit } = await start({ waitGraceMs: 60_000 });
        end({ state: 'done', summary: 'Answered' }, 'The answer');
        await reaches('ses_parent', 1);
        compactIdle(openCode, emit);
        await settle();
        open();
        await say({ state: 'done', summary: 'Reported mid-turn' });
        await settle();
        expect(sentTo('ses_parent')).toHaveLength(1);
        close('The second answer');
        await reaches('ses_parent', 2);
        expect(sentTo('ses_parent')[1].text).toContain('Status: done\nReported mid-turn\n\nThe second answer');
        expect(sentTo('ses_child')).toEqual([]);
      });

      it.each([
        ['completed', false],
        ['failed', true],
      ])('shows the context reading of a turn after a later compaction that %s: %s', async (status, shown) => {
        const openCode = createOpenCode();
        openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent', report: { state: 'done', summary: 'Answered', at: 900, afterIdleId: '' } } };
        openCode.state.records.ses_child.push(assistant('The answer', 12, { tokens: { total: 42000 } }), idle('succeeded', 13), { ...compaction(14), status }, idle('succeeded', 15));
        const dataDir = await seedUnreported({ unreported: undefined, afterIdleId: null });
        const { runtime } = await createRuntime({ openCode, dataDir, now: () => 1_000, waitCheckMs: 10 });
        runtime.start();
        await vi.waitFor(() => expect(syntheticPosts(openCode)).toHaveLength(1));
        expect(syntheticPosts(openCode)[0].text).toContain('The answer');
        expect(syntheticPosts(openCode)[0].text.includes('Context: 42k')).toBe(shown);
      });

      it('does not drop a check-in saved for a waiting child', async () => {
        const checkIn = { messageId: 'msg_000000000002AAAAAAAAAAAAAA', reason: 'overdue', text: 'You reported waiting for: bun run verify' };
        const waiting = { since: 900, at: 1_000, minutes: 20, waitingFor: 'bun run verify', summary: 'Verify is running', checkIns: 1 };
        const openCode = createOpenCode();
        openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent', report: { ...waitingOnVerify, at: 900 } } };
        openCode.state.jobs = [job];
        openCode.state.records.ses_child.push(assistant('Started verify', 12), idle('succeeded', 13), compaction(14), idle('succeeded', 15));
        const dataDir = await seedUnreported({ unreported: undefined, afterIdleId: 'msg_i13', reportAt: 900, waiting, checkIn });
        const { runtime } = await createRuntime({ openCode, dataDir, now: () => 1_000, waitCheckMs: 10 });
        runtime.start();
        await vi.waitFor(() => expect(runtime.pending()).toEqual([expect.not.objectContaining({ checkIn: expect.anything() })]));
        await settle();
        expect(syntheticPosts(openCode).map((post) => post.id)).toEqual([checkIn.messageId]);
        expect(openCode.state.synthetic).toEqual([expect.objectContaining({ sessionID: 'ses_child' })]);
      });

      it('delivers a reported turn to a follower registered with a compaction idle record as its cursor', async () => {
        const openCode = createOpenCode();
        openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent', report: { state: 'done', summary: 'Reported', at: 1_100, afterIdleId: 'msg_i15' } } };
        openCode.state.records.ses_child.push(assistant('Older answer', 12), idle('succeeded', 13), compaction(14), idle('succeeded', 15), assistant('The real answer', 20), idle('succeeded', 21));
        const dataDir = await seedUnreported({ unreported: undefined, afterIdleId: 'msg_i15', reportAt: 900 });
        const { runtime } = await createRuntime({ openCode, dataDir, now: () => 1_200, waitCheckMs: 10 });
        runtime.start();
        await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
        await settle();
        expect(openCode.state.synthetic).toEqual([expect.objectContaining({ sessionID: 'ses_parent' })]);
        expect(openCode.state.synthetic[0].text).toContain('Status: done\nReported\n\nThe real answer');
      });

      it('sends a saved check-in of a waiting child whose cursor is a compaction idle record', async () => {
        const checkIn = { messageId: 'msg_000000000002AAAAAAAAAAAAAA', reason: 'overdue', text: 'You reported waiting for: bun run verify' };
        const waiting = { since: 900, at: 1_000, minutes: 20, waitingFor: 'bun run verify', summary: 'Verify is running', checkIns: 1 };
        const openCode = createOpenCode();
        openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent', report: { ...waitingOnVerify, at: 900 } } };
        openCode.state.jobs = [job];
        openCode.state.records.ses_child.push(assistant('Started verify', 12), idle('succeeded', 13), compaction(14), idle('succeeded', 15));
        const dataDir = await seedUnreported({ unreported: undefined, afterIdleId: 'msg_i15', reportAt: 900, waiting, checkIn });
        const { runtime } = await createRuntime({ openCode, dataDir, now: () => 1_000, waitCheckMs: 10 });
        runtime.start();
        await vi.waitFor(() => expect(runtime.pending()).toEqual([expect.not.objectContaining({ checkIn: expect.anything() })]));
        await settle();
        expect(syntheticPosts(openCode).map((post) => post.id)).toEqual([checkIn.messageId]);
      });

      it('stays quiet and keeps the wait of a waiting child watched when a standalone compaction is interrupted', async () => {
        const { openCode, end, sentTo, reaches, emit, runtime } = await start();
        end(waitingOnVerify, 'Started verify');
        await reaches('ses_parent', 1);
        const waiting = runtime.pending()[0].waiting;
        expect(waiting).toMatchObject({ waitingFor: 'bun run verify' });
        openCode.state.records.ses_child.push(compaction(7_000), idle('interrupted', 7_001));
        emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
        await settle();
        expect(sentTo('ses_parent')).toHaveLength(1);
        expect(sentTo('ses_child')).toEqual([]);
        expect(runtime.pending()).toEqual([expect.objectContaining({ waiting })]);
      });

      it.each([['with', 'msg_i5'], ['without', undefined]])('does not use up a one-answer result %s a baseline, before or after the answer', async (_with, afterIdleId) => {
        const { runtime, openCode, emit, replayAfterDelivery } = await createRuntime();
        const { records } = openCode.state;
        records.ses_child.push(assistant('Older answer', 4), idle('succeeded', 5), compaction(11), idle('succeeded', 12));
        await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId });
        await settle();
        expect(openCode.state.synthetic).toEqual([]);
        expect(runtime.pending()).toHaveLength(1);

        records.ses_child.push(user(20), assistant('The real answer', 21), idle('succeeded', 22), compaction(30), idle('succeeded', 31));
        emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
        await replayAfterDelivery();
        expect(syntheticPosts(openCode)).toHaveLength(1);
        expect(openCode.state.synthetic[0].text).toContain('The real answer');
        expect(openCode.state.synthetic[0].metadata.assignment).toMatchObject({ id: 'msg_u20', ended: 22 });
      });

      it('leaves a follower stored without a baseline waiting for the answer, and moves its cursor to that answer', async () => {
        const openCode = createOpenCode();
        openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
        openCode.state.records.ses_child.push(assistant('Older answer', 4), idle('succeeded', 5), compaction(11), idle('succeeded', 12));
        const dataDir = await seedUnreported({ unreported: undefined, afterIdleId: undefined });
        const { runtime, emit } = await createRuntime({ openCode, dataDir });
        runtime.start();
        await settle();
        expect(openCode.state.synthetic).toEqual([]);

        openCode.state.records.ses_child.push(user(20), assistant('The real answer', 21), idle('succeeded', 22), compaction(30), idle('succeeded', 31));
        emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
        await vi.waitFor(() => expect(runtime.pending()).toEqual([expect.objectContaining({ afterIdleId: 'msg_i22' })]));
        await settle();
        expect(openCode.state.synthetic).toEqual([expect.objectContaining({ text: expect.stringContaining('The real answer') })]);
      });

      describe('at the end of the 50 newest records', () => {
        const older = [assistant('Older answer', 4), idle('succeeded', 5)];
        const steps = (count) => Array.from({ length: count }, (_, step) => assistant(`Step ${step}`, 100 + step));
        const switches = Array.from({ length: 48 }, (_, index) => ({ type: 'agent-switched', id: `msg_s${100 + index}`, time: { created: 100 + index } }));
        const deliver = async (records, afterIdleId = 'msg_i5') => {
          const openCode = createOpenCode();
          openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
          openCode.state.records.ses_child.push(...records);
          const { runtime } = await createRuntime({ openCode, dataDir: await seedUnreported({ afterIdleId }) });
          runtime.start();
          await settle();
          const olderReads = openCode.fetchImpl.mock.calls.filter(([url]) => new URL(url).searchParams.has('cursor'));
          return { texts: openCode.state.synthetic.map(({ text }) => text), olderReads: olderReads.length };
        };

        it.each([
          ['the compaction is the first record out of view', [...older, compaction(11), idle('succeeded', 12), ...steps(48), idle('succeeded', 200)]],
          ['the turn before the compaction is out of view', [...older, compaction(11), idle('succeeded', 12), ...steps(47), idle('succeeded', 200)]],
        ])('delivers only the real turn when %s', async (_case, records) => {
          const { texts, olderReads } = await deliver(records);
          expect(texts).toHaveLength(1);
          expect(texts[0]).toContain('Step 4');
          expect(texts[0]).not.toContain('without a text reply');
          expect(olderReads).toBeGreaterThan(0);
        });

        it('delivers an answer that is out of view behind the compaction', async () => {
          const { texts } = await deliver([...older, user(7), assistant('The real answer', 8), idle('succeeded', 9), compaction(11), ...switches, idle('succeeded', 200)]);
          expect(texts).toEqual([expect.stringContaining('The real answer')]);
          expect(texts[0]).not.toContain('without a text reply');
        });

        it.each([
          ['the page shows a turn at its end', [...older, ...steps(60), idle('succeeded', 200)], 'msg_i5', 1],
          ['the page shows the cursor', [...older, compaction(11), idle('succeeded', 12), ...steps(48), idle('succeeded', 200)], 'msg_i12', 1],
          ['nothing is new', [...older, compaction(11), ...switches, idle('succeeded', 200)], 'msg_i200', 0],
        ])('reads no further when %s', async (_case, records, afterIdleId, sent) => {
          const { texts, olderReads } = await deliver(records, afterIdleId);
          expect(texts).toHaveLength(sent);
          expect(olderReads).toBe(0);
        });
      });

      it.each([
        ['an admitted prompt', user(7_000)],
        ['an admitted note', { type: 'synthetic', id: 'msg_s7000', time: { created: 7_000 } }],
      ])('still reports a turn stopped after the compaction took in %s', async (_input, input) => {
        const { openCode, end, sentTo, reaches, emit } = await start({ waitGraceMs: 60_000 });
        end({ state: 'done', summary: 'Answered' }, 'The answer');
        await reaches('ses_parent', 1);
        openCode.state.records.ses_child.push(compaction(7_000), input, idle('interrupted', 7_001));
        emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
        await reaches('ses_parent', 2);
        expect(sentTo('ses_parent')[1].metadata).toMatchObject({ state: 'cancelled' });
        expect(sentTo('ses_child')).toEqual([]);
      });
    });

    it('sends the turn that had no status along when the reminded child reports', async () => {
      const { end, sentTo, reaches } = await start({ waitGraceMs: 60_000 });
      end(null, 'The real result');
      await reaches('ses_child', 1);
      end({ state: 'done', summary: 'Result is above' }, 'Reported');
      await reaches('ses_parent', 1);
      expect(sentTo('ses_parent')[0].text).toContain('Status: done\nResult is above\n\nThe real result\n\nReported');
      expect(sentTo('ses_child')).toHaveLength(1);
    });

    it('delivers a failed turn at once and ends the wait it was in', async () => {
      const { end, sentTo, reaches, openCode, emit, runtime } = await start();
      end(waitingOnVerify, 'Started verify');
      await reaches('ses_parent', 1);
      openCode.state.records.ses_child.push(assistant('', 5_000, { error: { message: 'SIGKILL' } }), idle('failed', 5_001));
      emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
      await reaches('ses_parent', 2);
      expect(sentTo('ses_parent')[1]).toMatchObject({ resume: true, metadata: { state: 'error' }, text: expect.stringContaining('The session failed: SIGKILL') });
      expect(runtime.pending()).toEqual([expect.not.objectContaining({ waiting: expect.anything() })]);
    });

    it('delivers a turn by the report the child made in it, also when the turn ended while the server was reading', async () => {
      const { openCode, reportNow, sentTo, reaches } = await start();
      // Between the server's read of what runs and of the records, the child reports and its turn ends.
      openCode.state.beforePage = () => {
        reportNow({ state: 'done', summary: 'Fixed between the reads' });
        openCode.state.records.ses_child.push(assistant('The answer', 5_000), idle('succeeded', 5_001));
      };
      await reaches('ses_parent', 1);
      expect(sentTo('ses_parent')[0]).toMatchObject({ resume: true, metadata: { status: 'done' } });
      expect(sentTo('ses_parent')[0].text).toContain('Status: done\nFixed between the reads\n\nThe answer');
      await settle();
      expect(sentTo('ses_child')).toEqual([]);
    });

    it('keeps the report of a running turn off the turn before it, and sends both with it once it ends', async () => {
      const { openCode, reportNow, sentTo, reaches, emit } = await start();
      // A turn ended without a report; the next one reported before the server read the record.
      openCode.state.records.ses_child.push(assistant('Answer of the first turn', 5_000), idle('succeeded', 5_001));
      openCode.state.beforePage = () => reportNow({ state: 'done', summary: 'Both turns done' });
      await vi.waitFor(() => expect(openCode.state.beforePage).toBeUndefined());
      await settle();
      expect(sentTo('ses_parent')).toEqual([]);
      expect(sentTo('ses_child')).toEqual([]);

      openCode.state.records.ses_child.push(assistant('Answer of the second turn', 6_000), idle('succeeded', 6_001));
      emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
      await reaches('ses_parent', 1);
      expect(sentTo('ses_parent')[0].text).toContain('Status: done\nBoth turns done\n\nAnswer of the first turn\n\nAnswer of the second turn');
      expect(sentTo('ses_child')).toEqual([]);
    });

    it('delivers a report for a turn it already passed by its status, with the answer it kept', async () => {
      const { openCode, end, sentTo, reaches, emit } = await start({ waitGraceMs: 60_000 });
      end(null, 'The real result');
      await reaches('ses_child', 1);
      // The report of that turn turns up only after the reminder moved past it.
      openCode.state.sessions.ses_child.metadata.openchamber.report = { state: 'done', summary: 'Result is above', at: 9_000, afterIdleId: '' };
      emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
      await reaches('ses_parent', 1);
      expect(sentTo('ses_parent')[0]).toMatchObject({ resume: true, metadata: { status: 'done' } });
      expect(sentTo('ses_parent')[0].text).toContain('Status: done\nResult is above\n\nThe real result');
    });

    it('wakes the parent once when something a waiting child runs starts waiting on an answer, and again for a later one', async () => {
      const sources = {};
      const { end, sentTo, reaches } = await start({ ownWorkSources: sourcesOf(sources) });
      end(waitingOnVerify, 'Started verify');
      await reaches('ses_parent', 1);
      expect(sentTo('ses_parent')[0].resume).toBe(false);

      sources.asking = 'ses_child';
      await reaches('ses_parent', 2);
      expect(sentTo('ses_parent')[1]).toMatchObject({ resume: true, metadata: { status: 'waiting', wakesLead: true } });
      expect(sentTo('ses_parent')[1].text).toContain('Status: waiting\nVerify is running\nWaiting for: bun run verify (about 20 min)\n\nSomething it runs waits on an answer or an approval right now.');
      await settle();
      expect(sentTo('ses_parent')).toHaveLength(2);

      sources.asking = undefined;
      await settle();
      sources.asking = 'ses_child';
      await reaches('ses_parent', 3);
      expect(sentTo('ses_child')).toEqual([]);
    });

    it('drops a check-in saved before a stop when the child reported on its own since', async () => {
      const checkIn = { messageId: 'msg_000000000002AAAAAAAAAAAAAA', reason: 'overdue', text: 'You reported waiting for: bun run verify' };
      const waiting = { since: 900, at: 1_000, minutes: 20, waitingFor: 'bun run verify', summary: 'Verify is running', checkIns: 1 };
      const openCode = createOpenCode();
      openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent', report: { state: 'done', summary: 'Verify is green', at: 1_100, afterIdleId: 'msg_i13' } } };
      openCode.state.jobs = [];
      openCode.state.records.ses_child.push(assistant('Started verify', 12), idle('succeeded', 13), assistant('All green', 20), idle('succeeded', 21));
      const dataDir = await seedUnreported({ unreported: undefined, afterIdleId: 'msg_i13', reportAt: 900, waiting, checkIn });
      const { runtime } = await createRuntime({ openCode, dataDir, now: () => 1_200, waitCheckMs: 10 });
      runtime.start();
      await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
      await settle();
      expect(openCode.state.synthetic).toEqual([expect.objectContaining({ sessionID: 'ses_parent', metadata: expect.objectContaining({ status: 'done' }) })]);
      expect(syntheticPosts(openCode).map((post) => post.id)).not.toContain(checkIn.messageId);
      expect(runtime.pending()).toEqual([expect.not.objectContaining({ checkIn: expect.anything() })]);
    });

    it('never gives the report tool back to a child the user took over during the upgrade', async () => {
      const deny = { action: 'question', resource: '*', effect: 'deny' };
      const link = () => ({ openchamber: { kind: 'operator-child', parentID: 'ses_parent' } });
      const takeOver = (id) => () => { Object.assign(openCode.state.sessions[id], { metadata: { openchamber: {} }, permissions: [] }); };
      const openCode = createOpenCode();
      openCode.state.unreported.add('ses_child');
      Object.assign(openCode.state.sessions.ses_child, { metadata: link(), permissions: [deny] });
      const dataDir = await makeDataDir();
      await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [{ id: 'dispatch-a', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null, follow: true }] }));
      openCode.state.afterSynthetic = takeOver('ses_child');
      const first = await createRuntime({ openCode, dataDir });
      first.runtime.start();
      await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
      await settle();
      expect(openCode.state.sessions.ses_child.permissions).toEqual([]);

      openCode.state.sessions.ses_other = { id: 'ses_other', title: 'Other', metadata: link(), permissions: [deny] };
      openCode.state.records.ses_other = [];
      openCode.state.unreported.add('ses_other');
      const otherDir = await makeDataDir();
      await fs.writeFile(path.join(otherDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [{ id: 'dispatch-b', parentSessionId: 'ses_parent', sessionId: 'ses_other', dispatchedAt: 10, afterIdleId: null, follow: true }] }));
      openCode.state.afterPatch = () => { openCode.state.sessions.ses_other.metadata = { openchamber: {} }; };
      const second = await createRuntime({ openCode, dataDir: otherDir });
      second.runtime.start();
      await vi.waitFor(() => expect(openCode.fetchImpl.mock.calls.filter(([url, init]) => url.endsWith('/ses_other') && init?.method === 'PATCH')).toHaveLength(2));
      await settle();
      expect(openCode.state.sessions.ses_other.permissions).toEqual([deny]);
    });

    it('gives the report tool to a child whose row becomes a follower after the start', async () => {
      const deny = { action: 'question', resource: '*', effect: 'deny' };
      const openCode = createOpenCode();
      openCode.state.unreported.add('ses_child');
      Object.assign(openCode.state.sessions.ses_child, { metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } }, permissions: [deny] });
      const dataDir = await makeDataDir();
      await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [{ id: 'dispatch-a', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null }] }));
      const { runtime } = await createRuntime({ openCode, dataDir });
      runtime.start();
      await vi.waitFor(() => expect(openCode.state.sessions.ses_child.permissions).toEqual([deny, { action: 'openchamber_report', resource: '*', effect: 'allow' }]));
      await vi.waitFor(() => expect(runtime.pending()).toEqual([expect.objectContaining({ follow: true, statusNote: true })]));
      expect(openCode.state.synthetic).toEqual([expect.objectContaining({ sessionID: 'ses_child', resume: false })]);
    });

    it('gives each child made before the report tool its rule and the status note once, without waking it, retrying a failed one on the next start', async () => {
      const deny = { action: 'question', resource: '*', effect: 'deny' };
      const allow = { action: 'openchamber_report', resource: '*', effect: 'allow' };
      const link = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
      const openCode = createOpenCode();
      openCode.state.unreported.add('ses_child');
      Object.assign(openCode.state.sessions.ses_child, { metadata: link, permissions: [deny] });
      openCode.state.sessions.ses_other = { id: 'ses_other', title: 'Other', metadata: link, permissions: [] };
      openCode.state.records.ses_other = [];
      openCode.state.failPatch.add('ses_child');
      const dataDir = await makeDataDir();
      const follower = (sessionId) => ({ id: `dispatch-${sessionId}`, parentSessionId: 'ses_parent', sessionId, dispatchedAt: 10, afterIdleId: null, follow: true });
      await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [follower('ses_child'), follower('ses_other')] }));
      const notes = (sessionID) => openCode.state.synthetic.filter((message) => message.sessionID === sessionID);
      const startOnce = async () => {
        const { runtime } = await createRuntime({ openCode, dataDir });
        runtime.start();
        return runtime;
      };

      const first = await startOnce();
      await vi.waitFor(() => expect(openCode.state.sessions.ses_other.permissions).toEqual([allow]));
      await vi.waitFor(() => expect(first.pending().map((entry) => entry.statusNote)).toEqual([expect.stringMatching(/^msg_/), true]));
      expect(openCode.state.sessions.ses_child.permissions).toEqual([deny]);
      for (const sessionID of ['ses_child', 'ses_other']) {
        expect(notes(sessionID)).toEqual([expect.objectContaining({ resume: false, metadata: { source: 'openchamber-operator-child', parentSessionID: 'ses_parent' }, text: expect.stringContaining('End every turn by calling openchamber_report') })]);
      }
      first.stop();
      await first.flush();

      const second = await startOnce();
      await vi.waitFor(() => expect(openCode.state.sessions.ses_child.permissions).toEqual([deny, allow]));
      await vi.waitFor(() => expect(second.pending().map((entry) => entry.statusNote)).toEqual([true, true]));
      second.stop();
      await second.flush();
      const third = await startOnce();
      await settle();
      expect(syntheticPosts(openCode)).toHaveLength(3);
      expect(notes('ses_child')).toHaveLength(1);
      expect(third.pending()).toHaveLength(2);
    });

    it('sends the answer of a turn whose report a later waiting report replaced, in full and waking the parent, before the waiting note', async () => {
      const { openCode, reportNow, sentTo, reaches, emit, pass } = await start();
      reportNow({ state: 'done', summary: 'Toolbar fixed' });
      pass(1);
      openCode.state.records.ses_child.push(assistant('The toolbar answer', 5_000), idle('succeeded', 5_001));
      reportNow(waitingOnVerify);
      openCode.state.records.ses_child.push(assistant('Started verify', 6_000), idle('succeeded', 6_001));
      emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
      await reaches('ses_parent', 2);
      const [first, second] = sentTo('ses_parent');
      expect(first).toMatchObject({ resume: true, metadata: expect.not.objectContaining({ status: expect.anything() }) });
      expect(first.text).toContain('The toolbar answer');
      expect(first.text).not.toContain('Started verify');
      expect(second).toMatchObject({ resume: false, metadata: { status: 'waiting' } });
      expect(second.text).not.toContain('The toolbar answer');
    });

    it('counts a check-in only once OpenCode admitted it, and a dropped one moves nothing', async () => {
      const { openCode, end, sentTo, reaches, pass, runtime } = await start();
      end(waitingOnVerify, 'Started verify');
      await reaches('ses_parent', 1);
      openCode.state.syntheticStatus = Array.from({ length: 10_000 }, () => 500);
      pass(30 * 60_000);
      await vi.waitFor(() => expect(runtime.pending()[0].checkIn).toBeDefined());
      openCode.state.syntheticStatus = [];
      end(waitingOnVerify, 'Still waiting');
      await reaches('ses_parent', 2);
      expect(sentTo('ses_child')).toEqual([]);
      await vi.waitFor(() => expect(runtime.pending()).toEqual([expect.objectContaining({ waiting: expect.objectContaining({ checkIns: 0 }) })]));
      expect(runtime.pending()[0]).not.toHaveProperty('checkIn');
    });

    it('sends a check-in once when the server stops between saving its id and hearing it landed', async () => {
      const checkIn = { messageId: 'msg_000000000002AAAAAAAAAAAAAA', reason: 'overdue', text: 'You reported waiting for: bun run verify' };
      const waiting = { since: 900, at: 1_000, minutes: 20, waitingFor: 'bun run verify', summary: 'Verify is running', checkIns: 1 };
      for (const landed of [true, false]) {
        const openCode = createOpenCode();
        openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent', report: { ...waitingOnVerify, at: 900 } } };
        openCode.state.jobs = [job];
        openCode.state.records.ses_child.push(assistant('Started verify', 12), idle('succeeded', 13));
        if (landed) openCode.state.seenIds.set(checkIn.messageId, { sessionID: 'ses_child', type: 'synthetic' });
        const dataDir = await seedUnreported({ unreported: undefined, afterIdleId: 'msg_i13', reportAt: 900, waiting, checkIn });
        const { runtime } = await createRuntime({ openCode, dataDir, now: () => 1_000, waitCheckMs: 10 });
        runtime.start();
        await vi.waitFor(() => expect(runtime.pending()).toEqual([expect.not.objectContaining({ checkIn: expect.anything() })]));
        await settle();
        expect(syntheticPosts(openCode).map((post) => post.id)).toEqual([checkIn.messageId]);
        expect(openCode.state.synthetic).toHaveLength(landed ? 0 : 1);
        expect(runtime.pending()).toEqual([expect.objectContaining({ waiting })]);
      }
    });
  });

  it('says a failed turn failed, also when a later turn it is sent with succeeded', async () => {
    const { runtime, openCode } = await createRuntime();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } };
    openCode.state.records.ses_child.push(assistant('', 12, { error: { message: 'SIGKILL' } }), idle('failed', 13), assistant('The net runs alone', 20), idle('succeeded', 21));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null });
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    const [note] = openCode.state.synthetic;
    expect(note.metadata.state).toBe('error');
    expect(note.text).toContain('state="error"');
    expect(note.text).toContain('The session failed: SIGKILL\n\nThe net runs alone');
  });

  it('records the answer in an archived parent without waking it', async () => {
    // Async like the real archive store.
    const { runtime, openCode } = await createRuntime({ isSessionArchived: async (id) => id === 'ses_parent' });
    openCode.state.records.ses_child.push(user(11), assistant('Done', 12), idle('succeeded', 13));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    await vi.waitFor(() => expect(openCode.state.synthetic).toEqual([expect.objectContaining({ resume: false })]));
  });

  it('wakes a parent the async archive store reports as not archived', async () => {
    // Seen live: the store's Promise was read as "archived", and no parent woke.
    const { runtime, openCode } = await createRuntime({ isSessionArchived: async () => false });
    openCode.state.records.ses_child.push(user(11), assistant('Done', 12), idle('succeeded', 13));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    await vi.waitFor(() => expect(openCode.state.synthetic).toEqual([expect.objectContaining({ resume: true })]));
  });

  it('wakes the parent when the archive lookup fails', async () => {
    const { runtime, openCode } = await createRuntime({ isSessionArchived: async () => { throw new Error('store down'); } });
    openCode.state.records.ses_child.push(user(11), assistant('Done', 12), idle('succeeded', 13));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    await vi.waitFor(() => expect(openCode.state.synthetic).toEqual([expect.objectContaining({ resume: true })]));
  });

  it('retries a failed delivery with the same message id, so it lands once', async () => {
    const { runtime, openCode, replayAfterDelivery } = await createRuntime();
    openCode.state.records.ses_child.push(user(11), assistant('Done', 12), idle('succeeded', 13));
    openCode.state.syntheticStatus.push(500);
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    await replayAfterDelivery();

    const posts = syntheticPosts(openCode).map(({ id }) => id);
    expect(posts).toHaveLength(2);
    expect(posts[0]).toBe(posts[1]);
    expect(openCode.state.synthetic).toHaveLength(1);
    expect(runtime.pending()).toEqual([]);
  });

  it('forgets results owed to a parent that was deleted', async () => {
    const { runtime, openCode, emit, dataDir } = await createRuntime();
    openCode.state.active.ses_child = { type: 'running' };
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    emit({ type: 'session.deleted', properties: { sessionID: 'ses_parent', info: { id: 'ses_parent' } } });
    expect(runtime.pending()).toEqual([]);
    await runtime.flush();
    const stored = JSON.parse(await fs.readFile(path.join(dataDir, 'dispatch-results.json'), 'utf8'));
    expect(stored.entries).toEqual([]);
  });

  it('reports a dispatched session deleted before it finished as stopped', async () => {
    const { runtime, openCode, emit } = await createRuntime();
    openCode.state.active.ses_child = { type: 'running' };
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    delete openCode.state.active.ses_child;
    delete openCode.state.sessions.ses_child;
    emit({ type: 'session.deleted', properties: { sessionID: 'ses_child', info: { id: 'ses_child' } } });
    await vi.waitFor(() => expect(openCode.state.synthetic).toEqual([expect.objectContaining({
      metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'cancelled' },
      text: expect.stringContaining('stopped before it finished'),
    })]));
  });

  it('retries when OpenCode cannot be asked, never guessing the turn is over', async () => {
    const openCode = createOpenCode();
    const original = openCode.fetchImpl.getMockImplementation();
    let failing = true;
    openCode.fetchImpl.mockImplementation(async (url, init) => {
      if (failing && url.includes('/api/session/active')) return json({ error: 'down' }, 503);
      return original(url, init);
    });
    const { runtime, replayAfterDelivery } = await createRuntime({ openCode });
    openCode.state.records.ses_child.push(user(11), assistant('Done', 12), idle('succeeded', 13));
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    await settle();
    expect(openCode.state.synthetic).toEqual([]);

    failing = false;
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    await replayAfterDelivery();
    expect(syntheticPosts(openCode)).toHaveLength(1);
  });

  it('reports one result to a parent that sent several prompts into one run', async () => {
    const { runtime, openCode, emit, replayAfterDelivery } = await createRuntime();
    openCode.state.active.ses_child = { type: 'running' };
    openCode.state.records.ses_child.push(user(1), assistant('Earlier run', 2), idle('succeeded', 3));
    // Seen live: eight sends steered into the running turn, eight identical results.
    for (let index = 0; index < 8; index += 1) {
      await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 + index, afterIdleId: 'msg_i3' });
    }
    await runtime.register({ parentSessionId: 'ses_other', sessionId: 'ses_child', dispatchedAt: 20, afterIdleId: 'msg_i3' });
    // The first delivery fails, so the retry must reuse the one shared id.
    openCode.state.syntheticStatus.push(500);

    delete openCode.state.active.ses_child;
    openCode.state.records.ses_child.push(user(11), assistant('Toolbar fixed', 20), idle('succeeded', 30));
    emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
    emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.synthetic.map(({ sessionID }) => sessionID).sort()).toEqual(['ses_other', 'ses_parent']);
      expect(openCode.state.synthetic.every(({ text }) => text.includes('Toolbar fixed'))).toBe(true);
      expect(runtime.pending()).toEqual([]);
    });
    await replayAfterDelivery();
    expect(openCode.state.synthetic.map(({ sessionID }) => sessionID).sort()).toEqual(['ses_other', 'ses_parent']);
    // The failed first attempt is retried under the same id; nothing else is posted.
    const posts = syntheticPosts(openCode);
    expect(posts).toHaveLength(3);
    expect(new Set(posts.map(({ id }) => id)).size).toBe(2);
    expect(runtime.pending()).toEqual([]);
  });

  it('keeps the answer when one of the shared entries has no baseline', async () => {
    const { runtime, openCode, emit, replayAfterDelivery } = await createRuntime();
    openCode.state.active.ses_child = { type: 'running' };
    openCode.state.records.ses_child.push(user(1), assistant('Earlier run', 2), idle('succeeded', 3));
    // Its baseline read failed: it compares clocks and misses the reply that began before it.
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 25 });
    await runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 26, afterIdleId: 'msg_i3' });

    delete openCode.state.active.ses_child;
    openCode.state.records.ses_child.push(user(11), assistant('Toolbar fixed', 20), idle('succeeded', 30));
    emit({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
    await vi.waitFor(() => {
      expect(openCode.state.synthetic).toEqual([expect.objectContaining({ text: expect.stringContaining('Toolbar fixed') })]);
      expect(runtime.pending()).toEqual([]);
    });
    await replayAfterDelivery();
    expect(syntheticPosts(openCode)).toEqual([expect.objectContaining({ text: expect.stringContaining('Toolbar fixed') })]);
  });

  it('still reports a newer run next to an entry whose earlier attempt landed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const dataDir = await makeDataDir();
    const landed = 'msg_000000000001aaaaaaaaaaaaaa';
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({
      version: 1,
      entries: [
        { id: 'dispatch-a', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null, messageId: landed },
        { id: 'dispatch-b', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 20, afterIdleId: 'msg_i13' },
      ],
    }));
    const openCode = createOpenCode();
    // The first run's result landed, but its response was lost before the entry was dropped.
    openCode.state.seenIds.set(landed, { sessionID: 'ses_parent', type: 'synthetic' });
    openCode.state.records.ses_child.push(user(11), assistant('First', 12), idle('succeeded', 13), user(21), assistant('Second', 22), idle('succeeded', 23));
    const { runtime, replayAfterDelivery } = await createRuntime({ dataDir, openCode });
    runtime.start();
    await vi.waitFor(() => {
      expect(openCode.state.synthetic).toEqual([expect.objectContaining({ text: expect.stringContaining('Second') })]);
      expect(runtime.pending()).toEqual([]);
    });
    await replayAfterDelivery();
    // The landed id is retried once and answered as already admitted; the newer run posts once.
    expect(syntheticPosts(openCode).map(({ id }) => id).filter((id) => id !== landed)).toHaveLength(1);
    expect(openCode.state.synthetic).toHaveLength(1);
  });

  it('delivers after a restart from what was persisted', async () => {
    const dataDir = await makeDataDir();
    const first = await createRuntime({ dataDir });
    first.openCode.state.active.ses_child = { type: 'running' };
    await first.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    first.runtime.stop();

    const openCode = createOpenCode();
    openCode.state.records.ses_child.push(user(11), assistant('After restart', 12), idle('succeeded', 13));
    const second = await createRuntime({ dataDir, openCode });
    second.runtime.start();
    await vi.waitFor(() => expect(openCode.state.synthetic).toEqual([expect.objectContaining({ sessionID: 'ses_parent', text: expect.stringContaining('After restart') })]));
    await second.replayAfterDelivery();
    expect(syntheticPosts(openCode)).toEqual([expect.objectContaining({ text: expect.stringContaining('After restart') })]);
    expect(second.runtime.pending()).toEqual([]);
  });

  it.each([['not JSON', '{ not json'], ['JSON of another shape', '{"version":1}']])('keeps a file that is %s aside instead of overwriting it', async (_label, content) => {
    const dataDir = await makeDataDir();
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), content);
    const { runtime } = await createRuntime({ dataDir });
    await runtime.load();
    const files = await fs.readdir(dataDir);
    expect(files.some((name) => name.startsWith('dispatch-results.json.corrupt-'))).toBe(true);
    expect(runtime.pending()).toEqual([]);
  });

  it('fails a registration that did not reach the disk and forgets the entry', async () => {
    const dataDir = await makeDataDir();
    const { runtime, openCode } = await createRuntime({ dataDir });
    openCode.state.active.ses_child = { type: 'running' };
    await runtime.load();
    // A directory where the file goes makes the atomic rename fail.
    await fs.mkdir(path.join(dataDir, 'dispatch-results.json'));
    await expect(runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 })).rejects.toThrow();
    expect(runtime.pending()).toEqual([]);
  });

  it('refuses an entry that would report a session to itself', async () => {
    const { runtime } = await createRuntime();
    await expect(runtime.register({ parentSessionId: 'ses_same', sessionId: 'ses_same', dispatchedAt: 1 })).rejects.toThrow('itself');
  });

  it('gates startup reconcile until hub connect, resets retry backoff on connect, and preserves intentional holdMs timers', async () => {
    const dataDir = await makeDataDir();
    const seed = await createRuntime({ dataDir });
    seed.openCode.state.active.ses_child = { type: 'running' };
    await seed.runtime.register({ parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10 });
    seed.runtime.stop();
    await seed.runtime.flush();

    const openCode = createOpenCode();
    openCode.state.records.ses_child.push(user(11), assistant('Recovered', 12), idle('succeeded', 13));
    let connected = false;
    const statusListeners = [];
    const hub = {
      isConnected: () => connected,
      subscribeEvent: () => () => {},
      subscribeStatus: (listener) => { statusListeners.push(listener); return () => {}; },
    };

    const failFirst = openCode.fetchImpl;
    let failCount = 1;
    const wrappedFetch = vi.fn(async (url, init) => {
      if (failCount > 0 && String(url).includes('/api/session/active')) {
        failCount -= 1;
        return new Response('unavailable', { status: 503 });
      }
      return failFirst(url, init);
    });

    const runtime = createDispatchResultsRuntime({
      globalEventHub: hub,
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      dataDir,
      fetchImpl: wrappedFetch,
      quietMs: 0,
      retryDelayMs: () => 60_000,
      settleRecheckMs: 10,
    });
    runtimes.push(runtime);
    runtime.start();
    await runtime.load();
    for (let tick = 0; tick < 10; tick += 1) await new Promise((resolve) => setImmediate(resolve));

    expect(wrappedFetch).not.toHaveBeenCalled();

    // First connect hits the 503 and enters a 60s retry backoff.
    connected = true;
    for (const listener of statusListeners) listener({ type: 'connect' });
    await vi.waitFor(() => expect(wrappedFetch).toHaveBeenCalledTimes(1));
    expect(openCode.state.synthetic).toEqual([]);

    // Second connect clears the 60s retry backoff timer and delivers immediately.
    for (const listener of statusListeners) listener({ type: 'connect' });
    await vi.waitFor(() => expect(openCode.state.synthetic).toHaveLength(1));
    expect(openCode.state.synthetic[0].text).toContain('Recovered');

    // Intentional holdMs wait timer (no failure) must NOT be clobbered on reconnect.
    const holdDir = await seedUnreported({ sessionId: 'ses_held' });
    const holdOpenCode = createOpenCode();
    holdOpenCode.state.unreported.add('ses_held');
    holdOpenCode.state.jobs = [{ id: 'sh_verify', kind: 'shell', sessionID: 'ses_held', status: 'running', command: 'bun run verify', time: { started: 1 } }];
    holdOpenCode.state.sessions.ses_held = {
      title: 'Held',
      metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } },
      permissions: [{ action: 'openchamber_report', resource: '*', effect: 'allow' }],
    };
    holdOpenCode.state.records.ses_held = [user(1), assistant('Working', 2), idle('succeeded', 3)];
    const holdStatusListeners = [];
    const holdHub = {
      isConnected: () => true,
      subscribeEvent: () => () => {},
      subscribeStatus: (listener) => { holdStatusListeners.push(listener); return () => {}; },
    };
    const holdRuntime = createDispatchResultsRuntime({
      globalEventHub: holdHub,
      buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
      getOpenCodeAuthHeaders: () => ({}),
      dataDir: holdDir,
      fetchImpl: holdOpenCode.fetchImpl,
      quietMs: 0,
      waitCheckMs: 60_000,
    });
    runtimes.push(holdRuntime);
    holdRuntime.start();
    await vi.waitFor(() => expect(holdRuntime.pending()[0]?.held?.bodies).toEqual(['Working']));
    await holdRuntime.flush();
    const callsBeforeReconnect = holdOpenCode.fetchImpl.mock.calls.length;

    for (const listener of holdStatusListeners) listener({ type: 'connect' });
    for (let tick = 0; tick < 10; tick += 1) await new Promise((resolve) => setImmediate(resolve));
    // Reconnect must not immediately re-tick the held session whose 60s holdMs timer is active.
    expect(holdOpenCode.fetchImpl.mock.calls.length).toBe(callsBeforeReconnect);
  });

  it('recovers from a genuine 409 ID conflict on parent result delivery by rotating and persisting a fresh message ID once', async () => {
    const dataDir = await makeDataDir();
    const conflictingId = 'msg_000000000001dispatchconf01';
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({
      version: 1,
      entries: [{
        id: 'dispatch-conflict',
        parentSessionId: 'ses_parent',
        sessionId: 'ses_child',
        dispatchedAt: 10,
        afterIdleId: null,
        messageId: conflictingId,
      }],
    }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const openCode = createOpenCode();
    openCode.state.seenIds.set(conflictingId, { sessionID: 'ses_other', type: 'user' });
    openCode.state.records.ses_child.push(user(11), assistant('Done after conflict', 12), idle('succeeded', 13));
    const { runtime } = await createRuntime({ dataDir, openCode });
    runtime.start();

    await vi.waitFor(() => {
      expect(openCode.state.synthetic).toHaveLength(1);
      expect(runtime.pending()).toEqual([]);
    });
    const postedIds = syntheticPosts(openCode).map((post) => post.id);
    expect(postedIds).toHaveLength(3);
    expect(postedIds.slice(0, 2)).toEqual([conflictingId, conflictingId]);
    expect(postedIds[2]).not.toBe(conflictingId);
    expect(openCode.state.synthetic[0].id).toBe(postedIds[2]);
    expect(openCode.state.synthetic[0].text).toContain('Done after conflict');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('recovers from a genuine 409 ID conflict on a saved check-in by rotating the check-in message ID once', async () => {
    const conflictingId = 'msg_000000000002checkinconf001';
    const checkIn = { messageId: conflictingId, reason: 'overdue', text: 'You reported waiting for: bun run verify' };
    const waiting = { since: 900, at: 1_000, minutes: 20, waitingFor: 'bun run verify', summary: 'Verify is running', checkIns: 1 };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const openCode = createOpenCode();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent', report: { state: 'waiting', summary: 'Verify is running', waitingFor: 'bun run verify', minutes: 20, at: 900 } } };
    openCode.state.records.ses_child.push(assistant('Started verify', 12), idle('succeeded', 13));
    openCode.state.seenIds.set(conflictingId, { sessionID: 'ses_other', type: 'user' });
    const dataDir = await seedUnreported({ unreported: undefined, afterIdleId: 'msg_i13', reportAt: 900, waiting, checkIn });
    const { runtime } = await createRuntime({ openCode, dataDir, now: () => 1_000, waitCheckMs: 10 });
    runtime.start();

    await vi.waitFor(() => expect(runtime.pending()).toEqual([expect.not.objectContaining({ checkIn: expect.anything() })]));
    const postedIds = syntheticPosts(openCode).map((post) => post.id);
    expect(postedIds).toHaveLength(3);
    expect(postedIds.slice(0, 2)).toEqual([conflictingId, conflictingId]);
    expect(postedIds[2]).not.toBe(conflictingId);
    expect(openCode.state.synthetic).toHaveLength(1);
    expect(openCode.state.synthetic[0].id).toBe(postedIds[2]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('still delivers to another live parent when one parent is deleted mid-409 conflict', async () => {
    const dataDir = await makeDataDir();
    const conflictingId = 'msg_000000000001parentdel00001';
    const secondId = 'msg_000000000002parentlive0001';
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({
      version: 1,
      entries: [
        { id: 'dispatch-gone', parentSessionId: 'ses_parent_gone', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null, messageId: conflictingId },
        { id: 'dispatch-live', parentSessionId: 'ses_parent_live', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null, messageId: secondId },
      ],
    }));
    const openCode = createOpenCode();
    openCode.state.sessions.ses_parent_gone = { title: 'Gone' };
    openCode.state.sessions.ses_parent_live = { title: 'Live' };
    openCode.state.records.ses_child.push(user(11), assistant('Shared result', 12), idle('succeeded', 13));
    const baseFetch = openCode.fetchImpl;
    let runtime;
    openCode.fetchImpl = vi.fn(async (url, init) => {
      if (String(url).includes('/ses_parent_gone/synthetic')) {
        runtime.processPayload({ type: 'session.deleted', properties: { sessionID: 'ses_parent_gone' } });
        return json({ _tag: 'ConflictError', message: 'conflict' }, 409);
      }
      return baseFetch(url, init);
    });
    const harness = await createRuntime({ dataDir, openCode });
    runtime = harness.runtime;
    runtime.start();

    await vi.waitFor(() => {
      expect(openCode.state.synthetic).toEqual([expect.objectContaining({ sessionID: 'ses_parent_live', id: secondId })]);
      expect(runtime.pending()).toEqual([]);
    });
    const gonePosts = openCode.fetchImpl.mock.calls.filter(([url]) => String(url).includes('/ses_parent_gone/synthetic'));
    expect(gonePosts).toHaveLength(1);
  });

  it('aborts check-in conflict recovery without posting an unpersisted wake when the parent is deleted mid-409', async () => {
    const conflictingId = 'msg_000000000003checkindel0001';
    const checkIn = { messageId: conflictingId, reason: 'overdue', text: 'You reported waiting for: bun run verify' };
    const waiting = { since: 900, at: 1_000, minutes: 20, waitingFor: 'bun run verify', summary: 'Verify is running', checkIns: 1 };
    const openCode = createOpenCode();
    openCode.state.sessions.ses_child.metadata = { openchamber: { kind: 'operator-child', parentID: 'ses_parent', report: { state: 'waiting', summary: 'Verify is running', waitingFor: 'bun run verify', minutes: 20, at: 900 } } };
    openCode.state.records.ses_child.push(assistant('Started verify', 12), idle('succeeded', 13));
    const baseFetch = openCode.fetchImpl;
    let runtime;
    openCode.fetchImpl = vi.fn(async (url, init) => {
      if (String(url).includes('/ses_child/synthetic')) {
        runtime.processPayload({ type: 'session.deleted', properties: { sessionID: 'ses_parent' } });
        return json({ _tag: 'ConflictError', message: 'conflict' }, 409);
      }
      return baseFetch(url, init);
    });
    const dataDir = await seedUnreported({ unreported: undefined, afterIdleId: 'msg_i13', reportAt: 900, waiting, checkIn });
    const harness = await createRuntime({ openCode, dataDir, now: () => 1_000, waitCheckMs: 10 });
    runtime = harness.runtime;
    runtime.start();
    await runtime.load();

    await vi.waitFor(() => expect(openCode.fetchImpl.mock.calls.filter(([url]) => String(url).includes('/ses_child/synthetic'))).toHaveLength(1));
    await vi.waitFor(() => expect(runtime.pending()).toEqual([]));
    await runtime.flush();
    const childPosts = openCode.fetchImpl.mock.calls.filter(([url]) => String(url).includes('/ses_child/synthetic'));
    expect(childPosts).toHaveLength(1);
    expect(openCode.state.synthetic).toEqual([]);
  });

  it('keeps one watch report and one admission when the server restarts after a rotated delivery got a 503', async () => {
    const dataDir = await makeDataDir();
    const conflictingId = 'msg_000000000004watchrot000001';
    const file = path.join(dataDir, 'dispatch-results.json');
    await fs.writeFile(file, JSON.stringify({
      version: 1,
      entries: [{ id: 'dispatch-watch-rot', parentSessionId: 'ses_parent', sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null, messageId: conflictingId }],
    }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const startWatch = () => {
      const watch = createWatchRuntime({
        dataDir, now: () => 1_000, lead: { known: () => false, check: async () => false }, send: async () => {},
        archiveState: async () => 'active', recordReport: () => {}, readUsage: async () => undefined,
      });
      runtimes.push({ stop: watch.stop, flush: async () => {} });
      return watch;
    };
    const openCode = createOpenCode();
    openCode.state.seenIds.set(conflictingId, { sessionID: 'ses_other', type: 'user' });
    openCode.state.records.ses_child.push(user(11), assistant('Urgent answer', 12), idle('succeeded', 13));
    const baseFetch = openCode.fetchImpl;
    let down = true;
    openCode.fetchImpl = vi.fn(async (url, init) => {
      if (down && init?.method === 'POST' && String(url).endsWith('/synthetic') && JSON.parse(init.body).id !== conflictingId) return json({ error: 'temporary' }, 503);
      return baseFetch(url, init);
    });

    const firstWatch = startWatch();
    await firstWatch.execute('ses_parent', 'watch.start', { mode: 'immediate' });
    const first = await createRuntime({ dataDir, openCode, watchReports: firstWatch.reports, retryDelayMs: () => 60_000 });
    first.runtime.start();
    await vi.waitFor(() => expect(syntheticPosts(openCode)).toHaveLength(3));
    const replacementId = syntheticPosts(openCode)[2].id;
    first.runtime.stop();
    await first.runtime.flush();
    firstWatch.stop();
    expect(JSON.parse(await fs.readFile(file, 'utf8')).entries).toMatchObject([{ messageId: replacementId, reportId: conflictingId }]);

    down = false;
    const secondWatch = startWatch();
    const second = await createRuntime({ dataDir, openCode, watchReports: secondWatch.reports });
    await second.runtime.load();
    second.runtime.start();
    await second.replayAfterDelivery();
    expect(openCode.state.synthetic.map(({ id }) => id)).toEqual([replacementId]);
    expect(secondWatch.read('ses_parent', {}).events.map(({ id }) => id)).toEqual([conflictingId]);
    warn.mockRestore();
  });

  it('delivers to a healthy parent and retries only the entries of a parent that keeps answering 409', async () => {
    const dataDir = await makeDataDir();
    const entry = (id, parentSessionId, messageId) => ({ id, parentSessionId, sessionId: 'ses_child', dispatchedAt: 10, afterIdleId: null, messageId });
    await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [
      entry('dispatch-stuck-a', 'ses_stuck', 'msg_000000000005stuckparent01'),
      entry('dispatch-stuck-b', 'ses_stuck', 'msg_000000000005stuckparent01'),
      entry('dispatch-healthy', 'ses_healthy', 'msg_000000000006healthyone001'),
    ] }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const openCode = createOpenCode();
    openCode.state.records.ses_child.push(user(11), assistant('Shared result', 12), idle('succeeded', 13));
    const baseFetch = openCode.fetchImpl;
    let refuse = true;
    openCode.fetchImpl = vi.fn(async (url, init) => (refuse && String(url).includes('/ses_stuck/synthetic')
      ? json({ _tag: 'ConflictError', message: 'conflict' }, 409) : baseFetch(url, init)));
    const { runtime, replayAfterDelivery } = await createRuntime({ dataDir, openCode });
    runtime.start();

    const stuckPosts = () => openCode.fetchImpl.mock.calls.filter(([url]) => String(url).includes('/ses_stuck/synthetic'));
    // Three posts in the first tick, two in the next: the refused entries retry on their own.
    await vi.waitFor(() => expect(stuckPosts().length).toBeGreaterThanOrEqual(5));
    expect(openCode.state.synthetic).toEqual([expect.objectContaining({ sessionID: 'ses_healthy' })]);
    expect(runtime.pending().map(({ id }) => id)).toEqual(['dispatch-stuck-a', 'dispatch-stuck-b']);

    refuse = false;
    await replayAfterDelivery();
    expect(openCode.state.synthetic.map(({ sessionID }) => sessionID)).toEqual(['ses_healthy', 'ses_stuck']);
    warn.mockRestore();
  });

  it('keeps the held answer of a session the user took over while its parent answers 409', async () => {
    const openCode = createOpenCode();
    openCode.state.records.ses_child.push(assistant('Held', 12), idle('succeeded', 13));
    const baseFetch = openCode.fetchImpl;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let refuse = true;
    let refused = 0;
    openCode.fetchImpl = vi.fn(async (url, init) => {
      if (!refuse || !String(url).includes('/ses_parent/synthetic')) return baseFetch(url, init);
      refused += 1;
      return json({ _tag: 'ConflictError', message: 'conflict' }, 409);
    });
    const dataDir = await seedUnreported({ afterIdleId: 'msg_i13', held: { since: 900, bodies: ['Held answer'] } });
    const { runtime, replayAfterDelivery } = await createRuntime({ dataDir, openCode, now: () => 1_000 });
    runtime.start();
    await vi.waitFor(() => expect(refused).toBeGreaterThanOrEqual(5));
    expect(runtime.pending()).toMatchObject([{ id: 'dispatch-seeded', held: { bodies: ['Held answer'] } }]);

    refuse = false;
    await replayAfterDelivery();
    expect(openCode.state.synthetic).toEqual([expect.objectContaining({ sessionID: 'ses_parent', text: expect.stringContaining('Held answer') })]);
    warn.mockRestore();
  });
});
