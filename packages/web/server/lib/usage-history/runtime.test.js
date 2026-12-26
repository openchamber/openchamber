import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUsageHistoryRuntime } from './runtime.js';
import { createProjectIdFromPath } from '../projects/project-id.js';

const HOUR = 60 * 60 * 1000;
const at = (day, hour) => new Date(2026, 10, day, hour).getTime();
const key = (time) => {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const tempDirs = [];
const makeDataDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-usage-history-'));
  tempDirs.push(dir);
  return dir;
};

afterEach(() => {
  vi.unstubAllGlobals();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const PROJECTS = [
  { id: 'prj_app', canonical: '/work/app', name: 'App', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] },
  { id: 'global', canonical: '/', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] },
];

/**
 * A fake OpenCode holding agent steps; its stats route aggregates them the way
 * OpenCode does: by project and window, days in local time.
 */
const fakeOpenCode = ({ steps, projects = PROJECTS, failProject = null, hangProject = null, hangFrom = Infinity, sessionCreated = {}, sessionMeta = {}, compactions = [], overrideStats = null, failMessageSession = null, hangMessageSession = null, hangListProject = null, failSessionGet = null, logs = {}, hideFromList = [], messagePageLimit = 200 }) => {
  const requests = [];
  const inStatsWindow = (row, from, to) => {
    if (row.time < from || row.time >= to) return false;
    const meta = sessionMeta[row.session];
    if (meta?.fork && row.time < (sessionCreated[row.session] ?? 0)) return false;
    return true;
  };
  const stats = (query) => {
    const from = query.get('from') ? Number(query.get('from')) : Math.min(...steps.map((step) => step.time));
    const to = Number(query.get('to'));
    const project = query.get('project');
    const rows = steps.filter((step) => step.project === project && inStatsWindow(step, from, to));
    const models = new Map();
    const activity = new Map();
    const rootSessions = new Set();
    const subagentSessions = new Set();
    let prompts = 0;
    for (const row of rows) {
      const isSubagent = Boolean(sessionMeta[row.session]?.parentID);
      if (isSubagent) subagentSessions.add(row.session);
      else {
        rootSessions.add(row.session);
        prompts += 1;
      }
      activity.set(key(row.time), (activity.get(key(row.time)) ?? 0) + 1);
      const modelKey = `${row.provider}/${row.model}#${row.variant ?? ''}`;
      let model = models.get(modelKey);
      if (!model) {
        const ref = { providerID: row.provider, id: row.model };
        if (row.variant) ref.variant = row.variant;
        model = {
          model: ref,
          steps: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          cost: 0,
        };
      }
      model.steps += 1;
      model.tokens.input += row.input;
      model.tokens.output += row.output;
      model.tokens.reasoning += row.reasoning ?? 0;
      model.tokens.cache.read += row.cacheRead ?? 0;
      model.tokens.cache.write += row.cacheWrite ?? 0;
      model.cost += row.cost;
      models.set(modelKey, model);
    }
    const compacted = compactions.filter((entry) => entry.project === project && (entry.billedAt ?? entry.time) >= from && (entry.billedAt ?? entry.time) < to);
    return {
      range: { from, to },
      sessions: rootSessions.size,
      subagents: subagentSessions.size,
      prompts,
      steps: rows.length,
      tokens: {
        input: [...rows, ...compacted].reduce((sum, row) => sum + (row.input ?? 0), 0),
        output: [...rows, ...compacted].reduce((sum, row) => sum + (row.output ?? 0), 0),
        reasoning: rows.reduce((sum, row) => sum + (row.reasoning ?? 0), 0),
        cache: {
          read: rows.reduce((sum, row) => sum + (row.cacheRead ?? 0), 0),
          write: rows.reduce((sum, row) => sum + (row.cacheWrite ?? 0), 0),
        },
      },
      cost: [...rows, ...compacted].reduce((sum, row) => sum + (row.cost ?? 0), 0),
      tools: { mode: 'none' },
      activeDays: activity.size,
      streak: 0,
      activity: [...activity].sort().map(([date, count]) => ({ date, steps: count })),
      models: [...models.values()],
    };
  };
  const sessionMessages = (sessionID) => {
    const messages = [];
    let idx = 0;
    for (const row of steps) {
      if (row.session !== sessionID) continue;
      messages.push({ id: `msg_u_${idx}`, type: 'user', time: { created: row.time }, text: '' });
      const modelRef = { providerID: row.provider, id: row.model };
      if (row.variant) modelRef.variant = row.variant;
      messages.push({
        id: `msg_a_${idx}`,
        type: 'assistant',
        agent: 'default',
        content: [],
        time: { created: row.time, completed: row.completed ?? row.time },
        model: modelRef,
        tokens: {
          input: row.input,
          output: row.output,
          reasoning: row.reasoning ?? 0,
          cache: { read: row.cacheRead ?? 0, write: row.cacheWrite ?? 0 },
        },
        cost: row.cost,
      });
      idx += 1;
    }
    for (const entry of compactions) {
      if (entry.session !== sessionID) continue;
      messages.push({
        id: `msg_c_${idx}`,
        type: 'compaction',
        status: 'completed',
        reason: 'auto',
        summary: '',
        time: { created: entry.time },
        tokens: { input: entry.input ?? 0, output: entry.output ?? 0, reasoning: 0, cache: { read: 0, write: 0 } },
        cost: entry.cost ?? 0,
      });
      idx += 1;
    }
    return messages.sort((a, b) => a.time.created - b.time.created || a.id.localeCompare(b.id));
  };
  const sessionLog = (sessionID) => [
    ...(logs[sessionID] ?? []),
    ...compactions.filter((entry) => entry.session === sessionID).map((entry) => ({
      type: 'session.usage.recorded',
      created: entry.billedAt ?? entry.time,
      data: { sessionID, source: 'compaction', cost: entry.cost ?? 0, tokens: { input: entry.input ?? 0, output: entry.output ?? 0, reasoning: 0, cache: { read: 0, write: 0 } } },
    })),
    { type: 'log.synced', aggregateID: sessionID },
  ];
  vi.stubGlobal('fetch', vi.fn(async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    requests.push(url);
    let body;
    // Never answers, like an OpenCode busy with a read longer than the deadline.
    const hang = () => {
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
    };
    const logMatch = url.pathname.match(/^\/api\/experimental\/session\/([^/]+)\/log$/);
    if (logMatch) {
      const events = sessionLog(logMatch[1]).map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');
      return new Response(events, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    const sessionMatch = url.pathname.match(/^\/api\/session\/([^/]+)$/);
    if (sessionMatch) {
      const row = steps.find((entry) => entry.session === sessionMatch[1]);
      if (failSessionGet === sessionMatch[1]) return new Response('{}', { status: 500 });
      if (!row) return new Response(JSON.stringify({ _tag: 'SessionNotFoundError', sessionID: sessionMatch[1] }), { status: 404, headers: { 'content-type': 'application/json' } });
      const session = { id: row.session, projectID: row.project, time: { created: sessionCreated[row.session] ?? row.time } };
      return new Response(JSON.stringify({ data: session }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    const messageMatch = url.pathname.match(/^\/api\/session\/([^/]+)\/message$/);
    // The project list is served bare; stats come in a `data` envelope.
    if (url.pathname === '/api/project') body = projects;
    else if (url.pathname === '/api/session') {
      if (url.searchParams.get('project') === hangListProject) return hang();
      const created = new Map();
      for (const row of steps.filter((entry) => entry.project === url.searchParams.get('project') && !hideFromList.includes(entry.session))) {
        created.set(row.session, Math.min(created.get(row.session) ?? Infinity, row.time));
      }
      body = {
        data: [...created].map(([id, time]) => {
          const entry = { id, time: { created: sessionCreated[id] ?? time } };
          if (sessionMeta[id]?.parentID) entry.parentID = sessionMeta[id].parentID;
          if (sessionMeta[id]?.fork) entry.fork = sessionMeta[id].fork;
          return entry;
        }),
        cursor: {},
      };
    }
    else if (messageMatch) {
      const sessionID = decodeURIComponent(messageMatch[1]);
      // OpenCode refuses pages over 200 messages and an order next to a cursor.
      if (Number(url.searchParams.get('limit') ?? 0) > 200 || (url.searchParams.has('cursor') && url.searchParams.has('order'))) {
        return new Response(JSON.stringify({ _tag: 'InvalidRequestError', message: 'Invalid page' }), { status: 400, headers: { 'content-type': 'application/json' } });
      }
      if (sessionID === hangMessageSession) return hang();
      if (sessionID === failMessageSession) {
        return new Response(JSON.stringify({ message: 'failed' }), { status: 500, headers: { 'content-type': 'application/json' } });
      }
      if (!steps.some((entry) => entry.session === sessionID) && !compactions.some((entry) => entry.session === sessionID)) {
        return new Response(JSON.stringify({ _tag: 'SessionNotFoundError', sessionID }), { status: 404, headers: { 'content-type': 'application/json' } });
      }
      const all = sessionMessages(sessionID);
      const limit = Math.min(Number(url.searchParams.get('limit') || messagePageLimit), messagePageLimit);
      const offset = url.searchParams.get('cursor') ? Number(url.searchParams.get('cursor')) : 0;
      const slice = all.slice(offset, offset + limit);
      const next = offset + limit < all.length ? String(offset + limit) : undefined;
      body = { data: slice, cursor: next ? { next } : {} };
    }
    else if (url.pathname === '/api/experimental/session/stats') {
      if (url.searchParams.get('project') === failProject) return new Response('{}', { status: 500 });
      if (url.searchParams.get('project') === hangProject || Number(url.searchParams.get('from') ?? -1) >= hangFrom) {
        return hang();
      }
      const payload = stats(url.searchParams);
      body = { data: overrideStats ? overrideStats(payload, url.searchParams) : payload };
    } else throw new Error(`unexpected ${url.pathname}`);
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  return requests;
};

const step = (project, time, extra = {}) => ({
  project, time, session: 'ses_1', provider: 'anthropic', model: 'claude-sonnet', input: 100, output: 10, cost: 0.5, ...extra,
});

const makeRuntime = (dataDir, now, extra = {}) => createUsageHistoryRuntime({
  dataDir,
  buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
  getOpenCodeAuthHeaders: () => ({}),
  now: () => now.value,
  timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  ...extra,
});

const APP_KEY = createProjectIdFromPath('/work/app');

const summary = (result) => result.days.map((day) => ({
  date: day.date,
  project: day.project,
  prompts: day.prompts,
  tokens: day.models.reduce((sum, model) => sum + model.tokens.input, 0),
}));

describe('usage history', () => {
  it('backfills every day per project and keeps it across restarts', async () => {
    const dataDir = makeDataDir();
    fakeOpenCode({
      steps: [
        step('prj_app', at(3, 10)),
        step('prj_app', at(3, 11)),
        step('prj_app', at(5, 9)),
        step('global', at(5, 12), { provider: 'openai', model: 'gpt-5', cost: 0 }),
      ],
    });
    const now = { value: at(5, 18) };
    await makeRuntime(dataDir, now).sync();

    const restarted = makeRuntime(dataDir, now).read({});
    expect(summary(restarted)).toEqual([
      { date: '2026-11-03', project: APP_KEY, prompts: 2, tokens: 200 },
      { date: '2026-11-05', project: APP_KEY, prompts: 1, tokens: 100 },
      { date: '2026-11-05', project: 'global', prompts: 1, tokens: 100 },
    ]);
    expect(restarted.projects).toEqual([
      { key: APP_KEY, path: '/work/app', name: 'App', opencodeProjectIDs: ['prj_app'] },
      { key: 'global', path: '/', name: null, opencodeProjectIDs: ['global'] },
    ]);
    const chatsView = makeRuntime(dataDir, now, { chatRoots: ['/work'] }).read({});
    expect(chatsView.projects.map((project) => project.key)).toEqual(['chats', 'global']);
    expect(summary(makeRuntime(dataDir, now).read({ from: '2026-11-04', to: '2026-11-05' })).map((day) => day.date))
      .toEqual(['2026-11-05', '2026-11-05']);
  });

  it('counts two checkouts of one repository as one project, days already stored included', async () => {
    const dataDir = makeDataDir();
    const copy = { id: 'prj_copy', canonical: '/elsewhere/app-copy', name: 'App copy', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] };
    fakeOpenCode({ projects: [...PROJECTS, copy], steps: [step('prj_app', at(3, 10)), step('prj_copy', at(3, 11)), step('prj_copy', at(4, 9))] });
    const now = { value: at(5, 18) };
    await makeRuntime(dataDir, now).sync();
    const repository = 'git_0123456789abcdef0123456789abcdef';
    const identities = new Map([[APP_KEY, repository], [createProjectIdFromPath('/elsewhere/app-copy'), repository]]);

    const view = makeRuntime(dataDir, now, { storageIdOf: (projectId) => identities.get(projectId) ?? projectId }).read({});

    expect(summary(view)).toEqual([
      { date: '2026-11-03', project: repository, prompts: 2, tokens: 200 },
      { date: '2026-11-04', project: repository, prompts: 1, tokens: 100 },
    ]);
    expect(view.projects.map((project) => [project.key, project.opencodeProjectIDs])).toEqual([[repository, ['prj_app', 'prj_copy']]]);
  });

  it('keeps usage of deleted sessions and counts new work on the same day', async () => {
    const dataDir = makeDataDir();
    const steps = [step('prj_app', at(3, 10)), step('prj_app', at(4, 9), { session: 'ses_2' })];
    const requests = fakeOpenCode({ steps });
    const subscribers = [];
    const globalEventHub = { subscribeEvent: (subscriber) => { subscribers.push(subscriber); return () => undefined; } };
    const now = { value: at(4, 12) };
    const runtime = makeRuntime(dataDir, now, { globalEventHub, eventSyncDelayMs: 1, startDelayMs: 60_000 });
    runtime.start();
    await runtime.sync();

    // Both sessions are deleted; the deletion triggers a read of the open day.
    steps.splice(0, steps.length);
    subscribers.forEach((subscriber) => subscriber({ payload: { type: 'session.deleted', data: { sessionID: 'ses_2' } } }));
    await vi.waitFor(() => expect(requests.filter((url) => url.pathname === '/api/project')).toHaveLength(2));
    await runtime.sync();

    // Later work happens the same day and the next.
    steps.push(step('prj_app', at(4, 15), { session: 'ses_3' }), step('prj_app', at(5, 9), { session: 'ses_3' }));
    now.value = at(5, 10);
    await runtime.sync();
    await runtime.stop();

    expect(summary(runtime.read({}))).toEqual([
      { date: '2026-11-03', project: APP_KEY, prompts: 1, tokens: 100 },
      { date: '2026-11-04', project: APP_KEY, prompts: 2, tokens: 200 },
      { date: '2026-11-05', project: APP_KEY, prompts: 1, tokens: 100 },
    ]);
  });

  it('saves a finished turn before its session can be deleted', async () => {
    const dataDir = makeDataDir();
    const steps = [];
    const requests = fakeOpenCode({ steps });
    const subscribers = [];
    const globalEventHub = { subscribeEvent: (subscriber) => { subscribers.push(subscriber); return () => undefined; } };
    const now = { value: at(4, 12) };
    const runtime = makeRuntime(dataDir, now, { globalEventHub, eventSyncDelayMs: 1, startDelayMs: 60_000 });
    runtime.start();
    await runtime.sync();

    steps.push(step('prj_app', at(4, 12) + 1000));
    now.value = at(4, 12) + 2000;
    subscribers.forEach((subscriber) => subscriber({ payload: { type: 'session.execution.succeeded', data: { sessionID: 'ses_1' } } }));
    await vi.waitFor(() => expect(requests.filter((url) => url.pathname === '/api/project')).toHaveLength(2));
    await runtime.sync();
    steps.splice(0, steps.length);
    subscribers.forEach((subscriber) => subscriber({ payload: { type: 'session.deleted', data: { sessionID: 'ses_1' } } }));
    await vi.waitFor(() => expect(requests.filter((url) => url.pathname === '/api/project')).toHaveLength(3));
    await runtime.sync();
    await runtime.stop();

    expect(summary(runtime.read({}))).toEqual([{ date: '2026-11-04', project: APP_KEY, prompts: 1, tokens: 100 }]);
  });

  describe('after a finished turn', () => {
    const statsOf = (requests) => requests.filter((url) => url.pathname === '/api/experimental/session/stats').map((url) => url.searchParams.get('project'));
    const setup = async (options = {}) => {
      const steps = [step('prj_app', at(4, 9)), step('global', at(4, 9), { session: 'ses_2' })];
      const requests = fakeOpenCode({ steps, ...options });
      const subscribers = [];
      const statuses = [];
      const globalEventHub = {
        subscribeEvent: (subscriber) => { subscribers.push(subscriber); return () => undefined; },
        subscribeStatus: (subscriber) => { statuses.push(subscriber); return () => undefined; },
      };
      const now = { value: at(4, 12) };
      const runtime = makeRuntime(makeDataDir(), now, { globalEventHub, eventSyncDelayMs: 1, startDelayMs: 60_000 });
      runtime.start();
      await runtime.sync();
      requests.splice(0);
      const finish = (sessionID) => subscribers.forEach((notify) => notify({ payload: { type: 'session.execution.succeeded', data: { sessionID } } }));
      const tokens = () => runtime.read({}).days.reduce((sum, day) => sum + summary({ days: [day] })[0].tokens, 0);
      return { steps, requests, now, runtime, finish, tokens, status: (type) => statuses.forEach((notify) => notify({ type })) };
    };

    it('reads only the project the session belongs to, a new session included', async () => {
      const { steps, requests, now, runtime, finish, tokens } = await setup();
      steps.push(step('prj_app', now.value + 1000));
      now.value += 2000;
      finish('ses_1');
      await vi.waitFor(() => expect(tokens()).toBe(300));
      await vi.waitFor(() => expect(runtime.status().syncing).toBe(false));
      expect(new Set(statsOf(requests))).toEqual(new Set(['prj_app']));

      requests.splice(0);
      steps.push(step('global', now.value + 1000, { session: 'ses_new' }));
      now.value += 2000;
      finish('ses_new');
      await vi.waitFor(() => expect(tokens()).toBe(400));
      await vi.waitFor(() => expect(runtime.status().syncing).toBe(false));
      expect(new Set(statsOf(requests))).toEqual(new Set(['global']));
      await runtime.stop();
    });

    it('reads a project whose read failed again after the next turn anywhere', async () => {
      const options = { failProject: null };
      const { steps, requests, now, runtime, finish, tokens } = await setup({ overrideStats: (payload, query) => {
        if (query.get('project') === options.failProject) throw new Error('busy');
        return payload;
      } });
      steps.push(step('prj_app', now.value + 1000));
      now.value += 2000;
      options.failProject = 'prj_app';
      finish('ses_1');
      await vi.waitFor(() => expect(runtime.status().error).toContain('/work/app'));
      await vi.waitFor(() => expect(runtime.status().syncing).toBe(false));
      options.failProject = null;
      requests.splice(0);
      finish('ses_2');
      await vi.waitFor(() => expect(tokens()).toBe(300));
      await vi.waitFor(() => expect(runtime.status()).toMatchObject({ syncing: false, error: null }));
      expect(new Set(statsOf(requests))).toEqual(new Set(['prj_app', 'global']));
      await runtime.stop();
    });

    it('reads a project again after the next turn when its usage could not be saved', async () => {
      const { steps, now, runtime, finish, tokens } = await setup();
      steps.push(step('prj_app', now.value + 1000));
      now.value += 2000;
      const rename = vi.spyOn(fs, 'renameSync').mockImplementation(() => { throw new Error('disk full'); });
      try {
        finish('ses_1');
        await vi.waitFor(() => expect(runtime.status()).toMatchObject({ syncing: false, error: expect.stringContaining('disk full') }));
      } finally {
        rename.mockRestore();
      }
      finish('ses_2');
      await vi.waitFor(() => expect(tokens()).toBe(300));
      await runtime.stop();
    });

    it('moves the usage of a session that changed projects', async () => {
      const { steps, now, runtime, finish } = await setup();
      steps[0].project = 'global';
      now.value += 2000;
      finish('ses_1');
      await vi.waitFor(() => expect(summary(runtime.read({}))).toEqual([{ date: '2026-11-04', project: 'global', prompts: 2, tokens: 200 }]));
      await runtime.sync();
      expect(summary(runtime.read({}))).toEqual([{ date: '2026-11-04', project: 'global', prompts: 2, tokens: 200 }]);
      await runtime.stop();
    });

    it('still reads every project for the page and after events were missed', async () => {
      const { requests, now, runtime, finish, status } = await setup();
      now.value += 2000;
      finish('ses_1');
      await vi.waitFor(() => expect(requests.some((url) => url.pathname === '/api/project')).toBe(true));
      await runtime.sync();
      expect(new Set(statsOf(requests))).toEqual(new Set(['prj_app', 'global']));
      requests.splice(0);
      status('disconnect');
      status('connect');
      await vi.waitFor(() => expect(new Set(statsOf(requests))).toEqual(new Set(['prj_app', 'global'])));
      await runtime.stop();
    });
  });

  it('reads the previous day again during the first hour after midnight', async () => {
    const dataDir = makeDataDir();
    const steps = [step('prj_app', at(4, 23) + 59 * 60 * 1000, { input: 0, cost: 0 })];
    fakeOpenCode({ steps });
    const now = { value: at(5, 0) + 60 * 1000 };
    const runtime = makeRuntime(dataDir, now);
    await runtime.sync();

    // The step that started before midnight finishes and records its usage.
    steps[0].input = 100;
    now.value = at(5, 0) + 30 * 60 * 1000;
    await runtime.sync();
    expect(summary(runtime.read({}))).toEqual([{ date: '2026-11-04', project: APP_KEY, prompts: 1, tokens: 100 }]);
  });

  it('counts today once when the previous day is sealed after midnight', async () => {
    const dataDir = makeDataDir();
    fakeOpenCode({ steps: [step('prj_app', at(4, 23)), step('prj_app', at(5, 0) + 10 * 60 * 1000)] });
    const now = { value: at(5, 0) + 30 * 60 * 1000 };
    const runtime = makeRuntime(dataDir, now);
    await runtime.sync();
    now.value = at(5, 10);
    await runtime.sync();
    expect(summary(runtime.read({}))).toEqual([
      { date: '2026-11-04', project: APP_KEY, prompts: 1, tokens: 100 },
      { date: '2026-11-05', project: APP_KEY, prompts: 1, tokens: 100 },
    ]);
  });

  it('reads each day up to the next date\'s start when a zone skips midnight', async () => {
    const dataDir = makeDataDir();
    const zone = 'America/Sao_Paulo';
    const time = (day, hour) => Date.parse(`2018-11-0${day}T${String(hour).padStart(2, '0')}:30:00-02:00`);
    const requests = fakeOpenCode({ steps: [step('prj_app', time(4, 12)), step('prj_app', time(5, 0))] });
    await makeRuntime(dataDir, { value: time(6, 12) }, { timeZone: () => zone }).sync();
    const windows = requests
      .filter((url) => url.pathname.endsWith('/stats') && url.searchParams.get('from') && url.searchParams.get('project') === 'prj_app')
      .map((url) => [Number(url.searchParams.get('from')), Number(url.searchParams.get('to'))])
      .filter(([from, to]) => to - from <= 25 * HOUR);
    expect(windows.length).toBeGreaterThanOrEqual(2);
    for (let index = 1; index < windows.length; index += 1) expect(windows[index][0]).toBeGreaterThanOrEqual(windows[index - 1][1]);
  });

  it('keeps usage that belongs to no model, such as compaction', async () => {
    const dataDir = makeDataDir();
    fakeOpenCode({
      steps: [step('prj_app', at(3, 10))],
      compactions: [{ project: 'prj_app', time: at(3, 11), input: 40, cost: 0.25 }],
    });
    const runtime = makeRuntime(dataDir, { value: at(4, 12) });
    await runtime.sync();
    const [row] = runtime.read({}).days;
    expect(row.unattributed).toEqual({ tokens: { input: 40, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 }, cost: 0.25 });
    expect(row.models[0].cost).toBe(0.5);
  });

  it('keeps the time zone the history started in', async () => {
    const dataDir = makeDataDir();
    fakeOpenCode({ steps: [step('prj_app', at(3, 10))] });
    const now = { value: at(4, 12) };
    await makeRuntime(dataDir, now, { timeZone: () => 'Pacific/Kiritimati' }).sync();
    const requests = fakeOpenCode({ steps: [step('prj_app', at(3, 10))] });
    const restarted = makeRuntime(dataDir, now, { timeZone: () => 'America/Los_Angeles' });
    now.value = at(4, 18);
    await restarted.sync();
    expect(restarted.read({}).timeZone).toBe('Pacific/Kiritimati');
    expect(requests.filter((url) => url.pathname.endsWith('/stats')).every((url) => url.searchParams.get('timezone') === 'Pacific/Kiritimati')).toBe(true);
  });

  it('leaves the sync to a server that already holds the history', async () => {
    const dataDir = makeDataDir();
    fs.writeFileSync(path.join(dataDir, 'usage-history.lock'), String(process.ppid));
    const requests = fakeOpenCode({ steps: [step('prj_app', at(3, 10))] });
    const runtime = makeRuntime(dataDir, { value: at(4, 12) });
    await runtime.sync();
    expect(requests).toHaveLength(0);
    expect(runtime.status().error).toBeNull();
  });

  it('reads only the open day once a project is caught up', async () => {
    const dataDir = makeDataDir();
    const requests = fakeOpenCode({ steps: [step('prj_app', at(3, 10)), step('prj_app', at(5, 9))] });
    const now = { value: at(5, 12) };
    const runtime = makeRuntime(dataDir, now);
    await runtime.sync();

    requests.length = 0;
    now.value = at(5, 12) + HOUR;
    await runtime.sync();
    const statsReads = requests.filter((url) => url.pathname.endsWith('/stats'));
    expect(statsReads.map((url) => [url.searchParams.get('project'), Number(url.searchParams.get('from'))])).toEqual([
      ['prj_app', at(5, 0)],
      ['global', at(5, 0)],
    ]);
  });

  it('waits an hour before reading a project again after its read ran out of time', async () => {
    const dataDir = makeDataDir();
    const steps = [step('prj_app', at(3, 10)), step('global', at(3, 11), { session: 'ses_global' })];
    const now = { value: at(4, 12) };
    const runtime = makeRuntime(dataDir, now, { statsTimeoutMs: 20 });
    const appReads = (requests) => requests.filter((url) => url.searchParams.get('project') === 'prj_app').length;

    // The slow read ends the pass; the page opening right after it does not start it again.
    fakeOpenCode({ steps, hangProject: 'prj_app' });
    await runtime.sync();
    expect(runtime.status().error).toContain('/work/app');
    let requests = fakeOpenCode({ steps, hangProject: 'prj_app' });
    now.value += 2 * 60 * 1000;
    await runtime.syncIfStale();
    expect(appReads(requests)).toBe(0);
    expect(summary(runtime.read({})).map((day) => day.project)).toEqual(['global']);
    expect(runtime.status().error).toContain('/work/app');

    requests = fakeOpenCode({ steps });
    now.value = at(4, 13);
    await runtime.syncIfStale();
    expect(appReads(requests)).toBeGreaterThan(0);
    expect(runtime.status().error).toBeNull();
    expect(summary(runtime.read({})).map((day) => day.project).sort()).toEqual(['global', APP_KEY]);
  });

  it('backfills a long history a week at a time and keeps the weeks it finished', async () => {
    const dataDir = makeDataDir();
    const projects = [PROJECTS[0]];
    // Both sessions say they started on the 5th; one holds an older message, as a moved session can.
    const sessionCreated = { ses_1: at(5, 9) };
    const steps = [step('prj_app', at(3, 10)), step('prj_app', at(5, 10), { session: 'ses_2' }), step('prj_app', at(12, 10), { session: 'ses_2' }), step('prj_app', at(20, 10), { session: 'ses_2' }), step('prj_app', at(27, 10), { session: 'ses_2' })];
    const now = { value: at(29, 18) };
    const runtime = makeRuntime(dataDir, now, { statsTimeoutMs: 20 });

    // The read of the last week never answers; the weeks before it are kept.
    let requests = fakeOpenCode({ steps, projects, sessionCreated, hangFrom: at(24, 0) });
    await runtime.sync();
    expect(runtime.status().error).toContain('/work/app');
    expect(summary(runtime.read({})).map((day) => day.date)).toEqual(['2026-11-03', '2026-11-05', '2026-11-12', '2026-11-20']);
    const stats = requests.filter((url) => url.pathname.endsWith('/stats'));
    expect(stats[0].searchParams.get('from')).toBeNull();
    expect(Number(stats[0].searchParams.get('to'))).toBe(at(5, 0));
    for (const url of stats.slice(1)) {
      expect(Number(url.searchParams.get('to')) - Number(url.searchParams.get('from'))).toBeLessThanOrEqual(7 * 24 * HOUR + HOUR);
    }

    requests = fakeOpenCode({ steps, projects, sessionCreated });
    now.value += 2 * HOUR;
    await runtime.syncIfStale();
    expect(runtime.status().error).toBeNull();
    expect(requests.filter((url) => url.pathname.endsWith('/stats')).every((url) => Number(url.searchParams.get('from')) >= at(24, 0))).toBe(true);
    expect(summary(makeRuntime(dataDir, now).read({}))).toEqual([
      { date: '2026-11-03', project: APP_KEY, prompts: 1, tokens: 100 },
      { date: '2026-11-05', project: APP_KEY, prompts: 1, tokens: 100 },
      { date: '2026-11-12', project: APP_KEY, prompts: 1, tokens: 100 },
      { date: '2026-11-20', project: APP_KEY, prompts: 1, tokens: 100 },
      { date: '2026-11-27', project: APP_KEY, prompts: 1, tokens: 100 },
    ]);
  });

  it('reads a caught-up project again on the next sync after a timeout', async () => {
    const dataDir = makeDataDir();
    const steps = [step('prj_app', at(3, 10))];
    const now = { value: at(4, 12) };
    const runtime = makeRuntime(dataDir, now, { statsTimeoutMs: 20 });
    fakeOpenCode({ steps });
    await runtime.sync();

    fakeOpenCode({ steps, hangProject: 'prj_app' });
    now.value += 10 * 60 * 1000;
    await runtime.sync();
    expect(runtime.status().error).toContain('/work/app');

    const requests = fakeOpenCode({ steps });
    now.value += 2 * 60 * 1000;
    await runtime.syncIfStale();
    expect(requests.filter((url) => url.searchParams.get('project') === 'prj_app').length).toBeGreaterThan(0);
    expect(runtime.status().error).toBeNull();
  });

  it('retries a project whose read failed and keeps the others', async () => {
    const dataDir = makeDataDir();
    fakeOpenCode({ steps: [step('prj_app', at(3, 10)), step('global', at(3, 11))], failProject: 'prj_app' });
    const now = { value: at(4, 12) };
    const runtime = makeRuntime(dataDir, now);
    await runtime.sync();
    expect(runtime.status().error).toContain('/work/app');
    expect(summary(runtime.read({})).map((day) => day.project)).toEqual(['global']);

    fakeOpenCode({ steps: [step('prj_app', at(3, 10)), step('global', at(3, 11))] });
    await runtime.syncIfStale();
    expect(runtime.status().error).toBeNull();
    expect(summary(runtime.read({})).map((day) => day.project).sort()).toEqual(['global', APP_KEY]);
  });

  it('sets an unreadable history file aside instead of overwriting it', async () => {
    const dataDir = makeDataDir();
    fs.writeFileSync(path.join(dataDir, 'usage-history.json'), '{"version": 99}');
    fakeOpenCode({ steps: [step('prj_app', at(3, 10))] });
    const now = { value: at(4, 12) };
    const runtime = makeRuntime(dataDir, now);
    await runtime.sync();

    const asides = fs.readdirSync(dataDir).filter((name) => name.startsWith('usage-history.json.unreadable-'));
    expect(asides).toHaveLength(1);
    expect(fs.readFileSync(path.join(dataDir, asides[0]), 'utf8')).toBe('{"version": 99}');
    expect(summary(runtime.read({}))).toHaveLength(1);
  });

  it('reports a sync that cannot reach OpenCode as a failure', async () => {
    const dataDir = makeDataDir();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    const runtime = makeRuntime(dataDir, { value: at(4, 12) });
    await expect(runtime.sync()).rejects.toThrow();
    expect(runtime.status().error).toBeTruthy();
    expect(runtime.read({}).days).toEqual([]);
  });

  it('clamps negative model counters from session.stats without triggering unreadable rebuild loops', async () => {
    const dataDir = makeDataDir();
    const steps = [
      step('prj_app', at(3, 10), { provider: 'google', model: 'gemini-3.1-pro-preview', input: 100, output: -1, cost: 0.5 }),
      step('prj_app', at(5, 9), { provider: 'google', model: 'gemini-3.1-pro-preview', input: 50, output: -2, cost: 0.2 }),
      step('global', at(3, 12), { provider: 'openai', model: 'gpt-5', input: 80, output: 15, cost: 0.1 }),
    ];
    fakeOpenCode({ steps });
    const now = { value: at(5, 18) };
    await makeRuntime(dataDir, now).sync();

    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'usage-history.json'), 'utf8'));
    expect(saved.days['2026-11-03'].prj_app.models[0].tokens.output).toBe(0);
    expect(saved.days['2026-11-03'].prj_app.unattributed.tokens.output).toBe(0);
    expect(saved.days['2026-11-05'].prj_app.models[0].tokens.output).toBe(0);
    expect(saved.baselines.prj_app['2026-11-05'].models[0].tokens.output).toBe(0);
    expect(saved.projects.prj_app.cursor).toBe(at(5, 0));

    const requests = fakeOpenCode({ steps });
    now.value = at(5, 19);
    const restarted = makeRuntime(dataDir, now);
    await restarted.sync();

    const asides = fs.readdirSync(dataDir).filter((name) => name.startsWith('usage-history.json.unreadable-'));
    expect(asides).toHaveLength(0);
    expect(
      requests
        .filter((url) => url.pathname.endsWith('/stats') && url.searchParams.get('project') === 'prj_app')
        .map((url) => Number(url.searchParams.get('from'))),
    ).toEqual([at(5, 0)]);
    const view = restarted.read({});
    expect(summary(view)).toEqual([
      { date: '2026-11-03', project: APP_KEY, prompts: 1, tokens: 100 },
      { date: '2026-11-03', project: 'global', prompts: 1, tokens: 80 },
      { date: '2026-11-05', project: APP_KEY, prompts: 1, tokens: 50 },
    ]);
    const day3App = view.days.find((day) => day.date === '2026-11-03' && day.project === APP_KEY);
    expect(day3App?.models[0].tokens.output).toBe(0);
  });

  it('clamps negative day-level and model-level counters from session.stats', async () => {
    const dataDir = makeDataDir();
    const steps = [
      step('prj_app', at(3, 10), { provider: 'google', model: 'gemini-3.1-pro-preview' }),
      step('global', at(3, 12), { provider: 'openai', model: 'gpt-5', input: 60, output: 10, cost: 0.2 }),
    ];
    const overrideStats = (payload, query) => (query.get('project') === 'prj_app'
      ? {
          ...payload,
          sessions: -2,
          subagents: -1,
          prompts: 1,
          steps: 1,
          tokens: { input: -10, output: -1, reasoning: -5, cache: { read: -2, write: -3 } },
          cost: -0.5,
          models: [
            {
              model: { providerID: 'google', id: 'gemini-3.1-pro-preview' },
              steps: -1,
              tokens: { input: 100, output: -1, reasoning: -2, cache: { read: -1, write: -4 } },
              cost: -0.2,
            },
          ],
        }
      : payload);
    fakeOpenCode({ steps, overrideStats });
    const now = { value: at(5, 18) };
    await makeRuntime(dataDir, now).sync();

    fakeOpenCode({ steps, overrideStats });
    now.value = at(5, 19);
    const restarted = makeRuntime(dataDir, now);
    await restarted.sync();

    const asides = fs.readdirSync(dataDir).filter((name) => name.startsWith('usage-history.json.unreadable-'));
    expect(asides).toHaveLength(0);
    const view = restarted.read({});
    const appDay = view.days.find((day) => day.project === APP_KEY);
    expect(appDay).toMatchObject({
      sessions: 0,
      subagents: 0,
      prompts: 1,
      steps: 1,
      unattributed: {
        tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        cost: 0,
      },
    });
    expect(appDay?.models[0]).toMatchObject({
      steps: 0,
      tokens: { input: 100, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
      cost: 0,
    });
    expect(view.days.find((day) => day.project === 'global')?.models[0].tokens.output).toBe(10);
  });

  it('keeps and heals an existing history file whose saved rows contain negative counters', async () => {
    const dataDir = makeDataDir();
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const negativeDay = {
      sessions: 1,
      subagents: 0,
      prompts: 1,
      steps: 1,
      models: [
        {
          providerID: 'google',
          modelID: 'gemini-3.1-pro-preview',
          variant: null,
          steps: 1,
          tokens: { input: 100, output: -1, reasoning: 2, cacheRead: 0, cacheWrite: 0 },
          cost: 0.5,
        },
      ],
      unattributed: {
        tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        cost: 0,
      },
    };
    const deletedDay = {
      sessions: 1,
      subagents: 0,
      prompts: 2,
      steps: 2,
      models: [
        {
          providerID: 'anthropic',
          modelID: 'claude-sonnet',
          variant: null,
          steps: 2,
          tokens: { input: 200, output: 20, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
          cost: 1.0,
        },
      ],
      unattributed: {
        tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
        cost: 0,
      },
    };
    fs.writeFileSync(path.join(dataDir, 'usage-history.json'), JSON.stringify({
      version: 1,
      timeZone,
      projects: {
        prj_app: { canonical: '/work/app', name: 'App', cursor: at(5, 0) },
        global: { canonical: '/', name: null, cursor: at(5, 0) },
      },
      days: {
        '2026-11-01': { prj_app: deletedDay },
        '2026-11-03': { prj_app: negativeDay },
        '2026-11-05': { prj_app: negativeDay },
      },
      baselines: {
        prj_app: { '2026-11-05': negativeDay },
      },
    }));

    const now = { value: at(5, 18) };
    const initialView = makeRuntime(dataDir, now).read({});
    expect(summary(initialView)).toEqual([
      { date: '2026-11-01', project: APP_KEY, prompts: 2, tokens: 200 },
      { date: '2026-11-03', project: APP_KEY, prompts: 1, tokens: 100 },
      { date: '2026-11-05', project: APP_KEY, prompts: 1, tokens: 100 },
    ]);
    expect(initialView.days.find((day) => day.date === '2026-11-03')?.models[0].tokens.output).toBe(0);

    fakeOpenCode({ projects: [], steps: [] });
    await makeRuntime(dataDir, now).sync();

    const asides = fs.readdirSync(dataDir).filter((name) => name.startsWith('usage-history.json.unreadable-'));
    expect(asides).toHaveLength(0);
    const healed = JSON.parse(fs.readFileSync(path.join(dataDir, 'usage-history.json'), 'utf8'));
    expect(healed.days['2026-11-01'].prj_app.prompts).toBe(2);
    expect(healed.days['2026-11-03'].prj_app.models[0].tokens.output).toBe(0);
    expect(healed.days['2026-11-05'].prj_app.models[0].tokens.output).toBe(0);
    expect(healed.baselines.prj_app['2026-11-05'].models[0].tokens.output).toBe(0);
    expect(healed.projects.prj_app.cursor).toBe(at(5, 0));
  });

  it('still sets aside a history file with non-numeric counter values', async () => {
    const dataDir = makeDataDir();
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const corrupt = JSON.stringify({
      version: 1,
      timeZone,
      projects: { prj_app: { canonical: '/work/app', name: 'App', cursor: at(5, 0) } },
      days: {
        '2026-11-03': {
          prj_app: {
            sessions: 1,
            subagents: 0,
            prompts: 1,
            steps: 1,
            models: [],
            unattributed: {
              tokens: { input: 10, output: 'bad', reasoning: 0, cacheRead: 0, cacheWrite: 0 },
              cost: 0,
            },
          },
        },
      },
      baselines: {},
    });
    fs.writeFileSync(path.join(dataDir, 'usage-history.json'), corrupt);
    fakeOpenCode({ steps: [step('prj_app', at(3, 10))] });
    const runtime = makeRuntime(dataDir, { value: at(4, 12) });
    await runtime.sync();

    const asides = fs.readdirSync(dataDir).filter((name) => name.startsWith('usage-history.json.unreadable-'));
    expect(asides).toHaveLength(1);
    expect(fs.readFileSync(path.join(dataDir, asides[0]), 'utf8')).toBe(corrupt);
    expect(summary(runtime.read({}))).toHaveLength(1);
  });

  it('reconciles historical and open days on both source and destination after moving sessions', async () => {
    const dataDir = makeDataDir();
    const dest = { id: 'prj_dest', canonical: '/work/dest', name: 'Dest', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] };
    const destKey = createProjectIdFromPath('/work/dest');
    const projects = [PROJECTS[0], dest];
    const initialSteps = [
      step('prj_app', at(2, 10), { session: 'ses_move', input: 100, output: 10, cost: 0.5 }),
      step('prj_app', at(3, 10), { session: 'ses_move', input: 200, output: 20, cost: 1.0 }),
      step('prj_app', at(5, 9), { session: 'ses_move', input: 50, output: 5, cost: 0.25 }),
      step('prj_app', at(2, 12), { session: 'ses_stay_a', input: 300, output: 30, cost: 1.5 }),
      step('prj_dest', at(5, 11), { session: 'ses_stay_b', input: 400, output: 40, cost: 2.0 }),
    ];
    fakeOpenCode({ projects, steps: initialSteps });
    const now = { value: at(5, 18) };
    const runtime = makeRuntime(dataDir, now);
    await runtime.sync();

    const movedSteps = initialSteps.map((row) => (row.session === 'ses_move' ? { ...row, project: 'prj_dest' } : row));
    fakeOpenCode({ projects, steps: movedSteps });
    now.value = at(5, 19);
    await runtime.sync();

    expect(summary(runtime.read({}))).toEqual([
      { date: '2026-11-02', project: APP_KEY, prompts: 1, tokens: 300 },
      { date: '2026-11-02', project: destKey, prompts: 1, tokens: 100 },
      { date: '2026-11-03', project: destKey, prompts: 1, tokens: 200 },
      { date: '2026-11-05', project: destKey, prompts: 2, tokens: 450 },
    ]);
  });

  it('preserves deleted sessions in both projects while transferring moved session usage', async () => {
    const dataDir = makeDataDir();
    const dest = { id: 'prj_dest', canonical: '/work/dest', name: 'Dest', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] };
    const destKey = createProjectIdFromPath('/work/dest');
    const projects = [PROJECTS[0], dest];
    const day2And5Steps = [
      step('prj_app', at(2, 10), { session: 'ses_move', input: 100, output: 10, cost: 0.5 }),
      step('prj_app', at(5, 9), { session: 'ses_move', input: 50, output: 5, cost: 0.25 }),
      step('prj_app', at(2, 11), { session: 'ses_del_a', input: 70, output: 7, cost: 0.35 }),
      step('prj_dest', at(2, 12), { session: 'ses_del_b_closed', input: 90, output: 9, cost: 0.45 }),
      step('prj_dest', at(5, 10), { session: 'ses_del_b_open', input: 80, output: 8, cost: 0.4 }),
      step('prj_dest', at(5, 11), { session: 'ses_keep_b', input: 120, output: 12, cost: 0.6 }),
    ];
    fakeOpenCode({ projects, steps: day2And5Steps });
    const now = { value: at(5, 18) };
    const runtime = makeRuntime(dataDir, now);
    await runtime.sync();

    const afterDeletes = day2And5Steps.filter((row) => row.session !== 'ses_del_a' && row.session !== 'ses_del_b_closed');
    fakeOpenCode({ projects, steps: afterDeletes });
    now.value = at(5, 19);
    await runtime.sync();

    const afterMoveAndOpenDelete = afterDeletes
      .filter((row) => row.session !== 'ses_del_b_open')
      .map((row) => (row.session === 'ses_move'
        ? { ...row, project: 'prj_dest' }
        : row));
    afterMoveAndOpenDelete.push(step('prj_dest', at(5, 19) + HOUR / 2, { session: 'ses_move', input: 40, output: 4, cost: 0.2 }));
    fakeOpenCode({ projects, steps: afterMoveAndOpenDelete });
    now.value = at(5, 20);
    await runtime.sync();

    expect(summary(runtime.read({}))).toEqual([
      { date: '2026-11-02', project: APP_KEY, prompts: 1, tokens: 70 },
      { date: '2026-11-02', project: destKey, prompts: 2, tokens: 190 },
      { date: '2026-11-05', project: destKey, prompts: 4, tokens: 290 },
    ]);
  });

  it('does not double-count when sessions move into a newly discovered project (git init)', async () => {
    const dataDir = makeDataDir();
    const initProject = { id: 'prj_init', canonical: '/work/init', name: 'Init', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] };
    const initKey = createProjectIdFromPath('/work/init');
    const initialSteps = [
      step('global', at(2, 10), { session: 'ses_init', input: 150, output: 15, cost: 0.75 }),
      step('global', at(2, 14), { session: 'ses_global_only', input: 250, output: 25, cost: 1.25 }),
      step('global', at(5, 10), { session: 'ses_init', input: 60, output: 6, cost: 0.3 }),
    ];
    fakeOpenCode({ projects: [PROJECTS[1]], steps: initialSteps });
    const now = { value: at(5, 18) };
    const runtime = makeRuntime(dataDir, now);
    await runtime.sync();

    const afterGitInit = initialSteps.map((row) => (row.session === 'ses_init' ? { ...row, project: 'prj_init' } : row));
    fakeOpenCode({ projects: [PROJECTS[1], initProject], steps: afterGitInit });
    now.value = at(5, 19);
    await runtime.sync();

    expect(summary(runtime.read({}))).toEqual([
      { date: '2026-11-02', project: 'global', prompts: 1, tokens: 250 },
      { date: '2026-11-02', project: initKey, prompts: 1, tokens: 150 },
      { date: '2026-11-05', project: initKey, prompts: 1, tokens: 60 },
    ]);
  });

  it('syncs on session.moved events, handles subagents/forks/compactions/pagination, and retries failed move reads', async () => {
    const dataDir = makeDataDir();
    const dest = { id: 'prj_dest', canonical: '/work/dest', name: 'Dest', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] };
    const destKey = createProjectIdFromPath('/work/dest');
    const projects = [PROJECTS[0], dest];
    const listeners = new Set();
    const hub = {
      subscribeEvent(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const sessionCreated = { ses_fork: at(3, 8) };
    const sessionMeta = {
      ses_child: { parentID: 'ses_root' },
      ses_fork: { fork: { sessionID: 'ses_parent', boundary: { type: 'through', messageID: 'm0' } } },
    };
    const initialSteps = [
      step('prj_app', at(2, 10), { session: 'ses_root', input: 100, output: 10, cost: 0.5 }),
      step('prj_app', at(2, 11), { session: 'ses_child', input: 40, output: 4, cost: 0.2 }),
      step('prj_app', at(1, 10), { session: 'ses_parent', input: 999, output: 99, cost: 5.0 }),
      step('prj_app', at(3, 12), { session: 'ses_fork', input: 120, output: 12, cost: 0.6 }),
      step('prj_dest', at(5, 9), { session: 'ses_dest', input: 80, output: 8, cost: 0.4 }),
    ];
    const compactions = [
      { project: 'prj_app', session: 'ses_root', time: at(2, 12), input: 25, output: 0, cost: 0.1 },
    ];
    fakeOpenCode({ projects, steps: initialSteps, sessionCreated, sessionMeta, compactions });
    const now = { value: at(5, 18) };
    const runtime = makeRuntime(dataDir, now, { globalEventHub: hub, eventSyncDelayMs: 5, startDelayMs: 100_000, syncIntervalMs: 100_000 });
    await runtime.sync();

    const movedSteps = initialSteps.map((row) => (['ses_root', 'ses_child', 'ses_fork'].includes(row.session) ? { ...row, project: 'prj_dest' } : row));
    const movedStepsWithInheritedForkMsg = [
      ...movedSteps,
      { ...step('prj_dest', at(1, 10), { session: 'ses_fork', input: 999, output: 99, cost: 5.0 }), time: at(1, 10) },
    ];
    const movedCompactions = compactions.map((entry) => ({ ...entry, project: 'prj_dest' }));

    // Simulate transient message.list failure on first retry; should defer cleanly and succeed on next sync.
    fakeOpenCode({
      projects,
      steps: movedStepsWithInheritedForkMsg,
      sessionCreated,
      sessionMeta,
      compactions: movedCompactions,
      failMessageSession: 'ses_root',
    });
    now.value = at(5, 19);
    await runtime.sync();
    expect(runtime.status().error).toBeTruthy();

    const requests = fakeOpenCode({
      projects,
      steps: movedStepsWithInheritedForkMsg,
      sessionCreated,
      sessionMeta,
      compactions: movedCompactions,
      messagePageLimit: 1,
    });
    now.value = at(5, 20);
    runtime.start();
    try {
      for (const listener of listeners) listener({ payload: { type: 'session.moved', data: { sessionID: 'ses_root' } } });
      await vi.waitFor(() => expect(runtime.status().error).toBeNull());
      await vi.waitFor(() => expect(requests.some((url) => url.pathname === '/api/session/ses_root/message')).toBe(true));
    } finally {
      await runtime.stop();
    }

    const view = runtime.read({});
    const day2Dest = view.days.find((day) => day.date === '2026-11-02' && day.project === destKey);
    expect(day2Dest?.sessions).toBe(1);
    expect(day2Dest?.subagents).toBe(1);
    expect(day2Dest?.prompts).toBe(1);
    expect(day2Dest?.steps).toBe(2);
    expect(day2Dest?.unattributed.tokens.input).toBe(25);
    expect(day2Dest?.models.reduce((sum, model) => sum + model.tokens.input, 0)).toBe(140);
    expect(view.days.find((day) => day.date === '2026-11-01' && day.project === destKey)).toBeUndefined();
    expect(view.days.find((day) => day.date === '2026-11-03' && day.project === destKey)?.prompts).toBe(1);
    expect(view.days.find((day) => day.date === '2026-11-03' && day.project === APP_KEY)).toBeUndefined();
    expect(view.days.find((day) => day.date === '2026-11-02' && day.project === APP_KEY)).toBeUndefined();
    expect(view.days.find((day) => day.date === '2026-11-01' && day.project === APP_KEY)?.prompts).toBe(1);
  });

  it('leaves unsynced growth out of the deduction, handles 404/move-back/legacy files, and skips message reads when idle', async () => {
    const dataDir = makeDataDir();
    const dest = { id: 'prj_dest', canonical: '/work/dest', name: 'Dest', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] };
    const destKey = createProjectIdFromPath('/work/dest');
    const projects = [PROJECTS[0], dest];
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const dayModel = (tokens) => [{ providerID: 'anthropic', modelID: 'claude-sonnet', variant: null, steps: 1, tokens: { input: tokens, output: 10, reasoning: 0, cacheRead: 0, cacheWrite: 0 }, cost: 0.5 }];
    const legacyDay = (tokens) => ({
      sessions: 1,
      subagents: 0,
      prompts: 1,
      steps: 1,
      models: dayModel(tokens),
      unattributed: { tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 }, cost: 0 },
    });

    // Legacy v1 history file without sessionProjects must load cleanly and record ownership on first sync.
    fs.writeFileSync(path.join(dataDir, 'usage-history.json'), JSON.stringify({
      version: 1,
      timeZone,
      projects: {
        prj_app: { canonical: '/work/app', name: 'App', cursor: at(5, 0) },
        prj_dest: { canonical: '/work/dest', name: 'Dest', cursor: at(5, 0) },
      },
      days: {
        '2026-11-05': { prj_app: { ...legacyDay(150), prompts: 2 } },
      },
      baselines: {
        prj_app: { '2026-11-05': legacyDay(50) },
      },
    }));

    // Warm sync with no moves: populates sessionProjects and makes zero /message calls.
    const stepBase = [
      step('prj_app', at(5, 9), { session: 'ses_grow_and_move', input: 50, output: 10, cost: 0.5 }),
      step('prj_app', at(5, 10), { session: 'ses_bounce', input: 30, output: 3, cost: 0.15 }),
      step('prj_dest', at(5, 11), { session: 'ses_keep_b', input: 80, output: 8, cost: 0.4 }),
    ];
    let requests = fakeOpenCode({ projects, steps: stepBase });
    const now = { value: at(5, 18) };
    const runtime = makeRuntime(dataDir, now);
    await runtime.sync();
    expect(fs.readdirSync(dataDir).filter((name) => name.startsWith('usage-history.json.unreadable-'))).toHaveLength(0);
    expect(requests.some((url) => url.pathname.endsWith('/message'))).toBe(false);

    // Grow ses_grow_and_move on open day BEFORE moving (unsynced in prj_app), move ses_bounce A->B,
    // and verify prj_app retains its earlier deleted 100 tokens while prj_dest receives full 250 + 30 tokens.
    const afterGrowAndMove = [
      step('prj_dest', at(5, 9), { session: 'ses_grow_and_move', input: 50, output: 10, cost: 0.5 }),
      step('prj_dest', at(5, 18) + HOUR / 2, { session: 'ses_grow_and_move', input: 200, output: 20, cost: 1.0 }),
      step('prj_dest', at(5, 10), { session: 'ses_bounce', input: 30, output: 3, cost: 0.15 }),
      step('prj_dest', at(5, 11), { session: 'ses_keep_b', input: 80, output: 8, cost: 0.4 }),
    ];
    requests = fakeOpenCode({ projects, steps: afterGrowAndMove });
    now.value = at(5, 19);
    await runtime.sync();
    expect(requests.filter((url) => url.pathname.endsWith('/message')).map((url) => url.pathname).sort()).toEqual([
      '/api/session/ses_bounce/message',
      '/api/session/ses_grow_and_move/message',
    ]);
    expect(summary(runtime.read({}))).toEqual([
      { date: '2026-11-05', project: APP_KEY, prompts: 1, tokens: 100 },
      { date: '2026-11-05', project: destKey, prompts: 4, tokens: 360 },
    ]);

    // Bounce ses_bounce back B->A and verify totals reconcile cleanly back to A.
    const afterBounceBack = afterGrowAndMove.map((row) => (row.session === 'ses_bounce' ? { ...row, project: 'prj_app' } : row));
    requests = fakeOpenCode({ projects, steps: afterBounceBack });
    now.value = at(5, 19) + 60_000;
    await runtime.sync();
    expect(requests.filter((url) => url.pathname.endsWith('/message')).map((url) => url.pathname)).toEqual([
      '/api/session/ses_bounce/message',
    ]);
    expect(summary(runtime.read({}))).toEqual([
      { date: '2026-11-05', project: APP_KEY, prompts: 2, tokens: 130 },
      { date: '2026-11-05', project: destKey, prompts: 3, tokens: 330 },
    ]);

    // Warm sync again with no moves makes zero /message calls.
    requests = fakeOpenCode({ projects, steps: afterBounceBack });
    now.value = at(5, 20);
    await runtime.sync();
    expect(requests.some((url) => url.pathname.endsWith('/message'))).toBe(false);

    // Deleted-during-move 404 race: session moved to prj_dest then vanished before /message -> no crash or false deduction.
    const raceSteps = [
      ...afterBounceBack.filter((row) => row.session !== 'ses_bounce'),
      step('prj_dest', at(5, 13), { session: 'ses_ghost', input: 99, output: 9, cost: 0.5 }),
    ];
    vi.stubGlobal('fetch', vi.fn(async (input) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      if (url.pathname === '/api/project') return new Response(JSON.stringify(projects), { status: 200, headers: { 'content-type': 'application/json' } });
      if (url.pathname === '/api/session') {
        const project = url.searchParams.get('project');
        if (project === 'prj_app') return new Response(JSON.stringify({ data: [], cursor: {} }), { status: 200, headers: { 'content-type': 'application/json' } });
        return new Response(JSON.stringify({
          data: [
            { id: 'ses_grow_and_move', time: { created: at(5, 9) } },
            { id: 'ses_keep_b', time: { created: at(5, 11) } },
            { id: 'ses_bounce', time: { created: at(5, 10) } },
          ],
          cursor: {},
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.pathname === '/api/session/ses_bounce/message') {
        return new Response(JSON.stringify({ _tag: 'SessionNotFoundError', sessionID: 'ses_bounce' }), { status: 404, headers: { 'content-type': 'application/json' } });
      }
      if (url.pathname === '/api/experimental/session/stats') {
        const project = url.searchParams.get('project');
        const rows = raceSteps.filter((row) => row.project === project && row.session !== 'ses_ghost');
        return new Response(JSON.stringify({
          data: {
            range: { from: at(5, 0), to: at(5, 21) },
            sessions: new Set(rows.map((row) => row.session)).size,
            subagents: 0,
            prompts: rows.length,
            steps: rows.length,
            tokens: { input: rows.reduce((sum, r) => sum + r.input, 0), output: rows.reduce((sum, r) => sum + r.output, 0), reasoning: 0, cache: { read: 0, write: 0 } },
            cost: rows.reduce((sum, r) => sum + r.cost, 0),
            tools: { mode: 'none' },
            activeDays: rows.length > 0 ? 1 : 0,
            streak: 0,
            activity: rows.length > 0 ? [{ date: '2026-11-05', steps: rows.length }] : [],
            models: rows.length > 0 ? [{ model: { providerID: 'anthropic', id: 'claude-sonnet' }, steps: rows.length, tokens: { input: rows.reduce((sum, r) => sum + r.input, 0), output: rows.reduce((sum, r) => sum + r.output, 0), reasoning: 0, cache: { read: 0, write: 0 } }, cost: rows.reduce((sum, r) => sum + r.cost, 0) }] : [],
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      throw new Error(`unexpected ${url.pathname}`);
    }));
    now.value = at(5, 21);
    await runtime.sync();
    expect(runtime.status().error).toBeNull();
    expect(summary(runtime.read({}))).toEqual([
      { date: '2026-11-05', project: APP_KEY, prompts: 2, tokens: 130 },
      { date: '2026-11-05', project: destKey, prompts: 3, tokens: 330 },
    ]);
  });

  it('persists ownership updates atomically with route checkpoints so an abort mid-transfer does not double-count', async () => {
    const dataDir = makeDataDir();
    const destB = { id: 'prj_b', canonical: '/work/b', name: 'B', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] };
    const destC = { id: 'prj_c', canonical: '/work/c', name: 'C', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] };
    const keyB = createProjectIdFromPath('/work/b');
    const keyC = createProjectIdFromPath('/work/c');
    const projects = [PROJECTS[0], destB, destC];
    const initialSteps = [
      step('prj_app', at(2, 10), { session: 'ses_1', input: 100, output: 10, cost: 0.5 }),
      step('prj_app', at(2, 11), { session: 'ses_2', input: 200, output: 20, cost: 1.0 }),
      step('prj_b', at(5, 9), { session: 'ses_b_stay', input: 50, output: 5, cost: 0.25 }),
      step('prj_c', at(5, 10), { session: 'ses_c_stay', input: 60, output: 6, cost: 0.3 }),
    ];
    fakeOpenCode({ projects, steps: initialSteps });
    const now = { value: at(5, 18) };
    const runtime1 = makeRuntime(dataDir, now);
    await runtime1.sync();

    const movedSteps = initialSteps.map((row) => {
      if (row.session === 'ses_1') return { ...row, project: 'prj_b' };
      if (row.session === 'ses_2') return { ...row, project: 'prj_c' };
      return row;
    });

    // Advance Date.now past PERSIST_EVERY_MS during route 1 so checkpoint(true) flushes to disk,
    // then abort the sync while route 2 is reading messages.
    let wallNow = Date.now();
    const dateNowSpy = vi.spyOn(Date, 'now').mockImplementation(() => wallNow);
    try {
      fakeOpenCode({ projects, steps: movedSteps });
      const baseFetch = globalThis.fetch;
      let stopPromise = null;
      vi.stubGlobal('fetch', vi.fn(async (input, init) => {
        const url = new URL(String(input instanceof Request ? input.url : input));
        if (url.pathname === '/api/session/ses_1/message') {
          wallNow += 15_000;
        }
        if (url.pathname === '/api/session/ses_2/message') {
          return new Promise((_, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
            stopPromise = runtime1.stop();
          });
        }
        return baseFetch(input, init);
      }));

      now.value = at(5, 19);
      await runtime1.sync();
      if (stopPromise) await stopPromise;
    } finally {
      dateNowSpy.mockRestore();
    }

    const persisted = JSON.parse(fs.readFileSync(path.join(dataDir, 'usage-history.json'), 'utf8'));
    expect(persisted.days['2026-11-02']?.prj_b?.models?.[0]?.tokens?.input).toBe(100);
    expect(persisted.sessionProjects?.ses_1).toBe('prj_b');
    expect(persisted.sessionProjects?.ses_2).toBe('prj_app');

    // Restart runtime and finish sync: route 1 must NOT replay/double-count, route 2 must complete cleanly.
    const requests = fakeOpenCode({ projects, steps: movedSteps });
    const runtime2 = makeRuntime(dataDir, { value: at(5, 20) });
    await runtime2.sync();

    expect(requests.filter((url) => url.pathname.endsWith('/message')).map((url) => url.pathname)).toEqual([
      '/api/session/ses_2/message',
    ]);
    expect(summary(runtime2.read({}))).toEqual([
      { date: '2026-11-02', project: keyB, prompts: 1, tokens: 100 },
      { date: '2026-11-02', project: keyC, prompts: 1, tokens: 200 },
      { date: '2026-11-05', project: keyB, prompts: 1, tokens: 50 },
      { date: '2026-11-05', project: keyC, prompts: 1, tokens: 60 },
    ]);
  });

  describe('moved sessions', () => {
    const dest = { id: 'prj_dest', canonical: '/work/dest', name: 'Dest', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] };
    const DEST_KEY = createProjectIdFromPath('/work/dest');
    const projects = [PROJECTS[0], dest];
    const moveTo = (steps, session, project) => steps.map((row) => (row.session === session ? { ...row, project } : row));
    const saved = (dataDir) => JSON.parse(fs.readFileSync(path.join(dataDir, 'usage-history.json'), 'utf8'));
    const created = (project, time) => ({ type: 'session.created', created: time, data: { projectID: project } });
    const moved = (project, time) => ({ type: 'session.moved', created: time, data: { projectID: project } });
    const messageReads = (requests) => requests.filter((url) => url.pathname.endsWith('/message')).map((url) => url.pathname);

    /** A history an earlier version wrote: rows and cursors, and nothing about sessions. */
    const syncAsEarlierVersion = async (dataDir, now, steps) => {
      fakeOpenCode({ projects, steps });
      await makeRuntime(dataDir, now).sync();
      const { sessionProjects: _owners, sessionBounds: _bounds, ...history } = saved(dataDir);
      for (const project of Object.values(history.projects)) delete project.read;
      fs.writeFileSync(path.join(dataDir, 'usage-history.json'), JSON.stringify(history));
    };

    it('keeps the rows of an earlier history whose session had already moved, and later moves only what was recorded since', async () => {
      const dataDir = makeDataDir();
      const now = { value: at(5, 18) };
      const other = { id: 'prj_c', canonical: '/work/c', name: 'C', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] };
      const keyC = createProjectIdFromPath('/work/c');
      const before = [
        step('prj_app', at(2, 10), { session: 'ses_move', input: 100 }),
        step('prj_dest', at(2, 11), { session: 'ses_stay', input: 70 }),
      ];
      await syncAsEarlierVersion(dataDir, now, before);

      const logs = { ses_move: [created('prj_app', at(2, 10)), moved('prj_dest', at(5, 18) + 1)] };
      const steps = moveTo(before, 'ses_move', 'prj_dest');
      const requests = fakeOpenCode({ projects, steps, logs });
      now.value = at(5, 19);
      await makeRuntime(dataDir, now).sync();
      const untouched = [
        { date: '2026-11-02', project: APP_KEY, prompts: 1, tokens: 100 },
        { date: '2026-11-02', project: DEST_KEY, prompts: 1, tokens: 70 },
      ];
      expect(summary(makeRuntime(dataDir, now).read({}))).toEqual(untouched);
      expect(messageReads(requests)).toEqual([]);

      // The destination never recorded day 2 of it, so a second move must not take that from ses_stay.
      steps.push(step('prj_dest', at(5, 19) + 1000, { session: 'ses_move', input: 30 }));
      fakeOpenCode({ projects: [...projects, other], steps, logs });
      now.value = at(5, 20);
      await makeRuntime(dataDir, now).sync();
      logs.ses_move.push(moved('prj_c', at(5, 20) + 1));
      fakeOpenCode({ projects: [...projects, other], steps: moveTo(steps, 'ses_move', 'prj_c'), logs });
      now.value = at(5, 21);
      await makeRuntime(dataDir, now).sync();
      expect(summary(makeRuntime(dataDir, now).read({}))).toEqual([...untouched, { date: '2026-11-05', project: keyC, prompts: 1, tokens: 30 }]);
    });

    it('moves the closed days of an earlier history when the log shows the session never left the project', async () => {
      const dataDir = makeDataDir();
      const now = { value: at(5, 18) };
      const steps = [
        step('prj_app', at(2, 10), { session: 'ses_move', input: 100 }),
        step('prj_app', at(2, 11), { session: 'ses_unlogged', input: 40 }),
      ];
      await syncAsEarlierVersion(dataDir, now, steps);
      fakeOpenCode({ projects, steps });
      await makeRuntime(dataDir, now).sync();

      const logs = { ses_move: [created('prj_app', at(2, 10)), moved('prj_dest', at(5, 18) + 1)] };
      fakeOpenCode({ projects, steps: steps.map((row) => ({ ...row, project: 'prj_dest' })), logs });
      now.value = at(5, 19);
      await makeRuntime(dataDir, now).sync();
      expect(summary(makeRuntime(dataDir, now).read({}))).toEqual([
        { date: '2026-11-02', project: APP_KEY, prompts: 1, tokens: 40 },
        { date: '2026-11-02', project: DEST_KEY, prompts: 1, tokens: 100 },
      ]);
    });

    it('moves the closed days of an earlier history when the first read of its project failed before the move', async () => {
      const dataDir = makeDataDir();
      const now = { value: at(5, 18) };
      const steps = [step('prj_app', at(2, 10), { session: 'ses_move', input: 100 })];
      await syncAsEarlierVersion(dataDir, now, steps);
      fakeOpenCode({ projects, steps, failProject: 'prj_app' });
      await makeRuntime(dataDir, now).sync();
      expect(saved(dataDir).sessionProjects.ses_move).toBe('prj_app');
      expect(saved(dataDir).projects.prj_app.read).toBeUndefined();

      const logs = { ses_move: [created('prj_app', at(2, 10)), moved('prj_dest', at(5, 18) + 1)] };
      fakeOpenCode({ projects, steps: moveTo(steps, 'ses_move', 'prj_dest'), logs });
      now.value = at(5, 19);
      await makeRuntime(dataDir, now).sync();
      expect(summary(makeRuntime(dataDir, now).read({}))).toEqual([{ date: '2026-11-02', project: DEST_KEY, prompts: 1, tokens: 100 }]);
    });

    it('does not take tokens recorded after their day was read, while a later day still was', async () => {
      const dataDir = makeDataDir();
      const minute = 60 * 1000;
      const now = { value: at(5, 0) + 30 * minute };
      const steps = [
        step('prj_app', at(4, 22), { session: 'ses_deleted', input: 300 }),
        step('prj_app', at(4, 23), { session: 'ses_move', input: 0, output: 0, cost: 0 }),
        step('prj_app', at(5, 0) + minute, { session: 'ses_stay', input: 10 }),
      ];
      const overrideStats = (payload, query) => {
        if (query.get('project') === 'prj_app' && Number(query.get('from')) === at(5, 0)) now.value = at(5, 0) + 35 * minute;
        return payload;
      };
      fakeOpenCode({ projects, steps, overrideStats });
      const runtime = makeRuntime(dataDir, now);
      await runtime.sync();
      expect(now.value).toBe(at(5, 0) + 35 * minute);

      const later = moveTo(steps.filter((row) => row.session !== 'ses_deleted'), 'ses_move', 'prj_dest');
      Object.assign(later[0], { input: 80, output: 8, cost: 0.4, completed: at(5, 0) + 32 * minute });
      fakeOpenCode({ projects, steps: later });
      now.value = at(5, 0) + 40 * minute;
      await runtime.sync();
      expect(summary(runtime.read({}))).toEqual([
        { date: '2026-11-04', project: APP_KEY, prompts: 1, tokens: 300 },
        { date: '2026-11-04', project: DEST_KEY, prompts: 1, tokens: 80 },
        { date: '2026-11-05', project: APP_KEY, prompts: 1, tokens: 10 },
      ]);
    });

    it('takes only what the moved session had recorded, not a same-model neighbour or a deleted session', async () => {
      const dataDir = makeDataDir();
      const now = { value: at(5, 12) };
      const steps = [
        step('prj_app', at(5, 9), { session: 'ses_move', input: 100 }),
        step('prj_app', at(5, 10), { session: 'ses_stay', input: 300 }),
        step('prj_app', at(5, 11), { session: 'ses_deleted', input: 50 }),
        // Still running at the first sync: counted as a step, its tokens not recorded yet.
        step('prj_app', at(5, 12) - 1000, { session: 'ses_move', input: 0, output: 0, cost: 0 }),
      ];
      fakeOpenCode({ projects, steps });
      const runtime = makeRuntime(dataDir, now);
      await runtime.sync();

      const kept = steps.filter((row) => row.session !== 'ses_deleted');
      fakeOpenCode({ projects, steps: kept });
      now.value += 500;
      await runtime.sync();

      const later = moveTo(kept, 'ses_move', 'prj_dest');
      Object.assign(later.at(-1), { input: 80, output: 8, cost: 0.4, completed: at(5, 12) + 1000 });
      later.push(
        step('prj_dest', at(5, 12) + 2000, { session: 'ses_move', input: 200 }),
        step('prj_app', at(5, 12) + 3000, { session: 'ses_stay', input: 20 }),
      );
      fakeOpenCode({ projects, steps: later });
      now.value = at(5, 13);
      await runtime.sync();
      expect(summary(runtime.read({}))).toEqual([
        { date: '2026-11-05', project: APP_KEY, prompts: 3, tokens: 370 },
        { date: '2026-11-05', project: DEST_KEY, prompts: 3, tokens: 380 },
      ]);
    });

    it('keeps the credit of a session deleted before its new project is read for the first time', async () => {
      const dataDir = makeDataDir();
      const now = { value: at(5, 18) };
      const steps = [
        step('prj_app', at(2, 10), { session: 'ses_move', input: 100 }),
        step('prj_app', at(5, 10), { session: 'ses_move', input: 50 }),
        step('prj_app', at(2, 11), { session: 'ses_stay', input: 300 }),
      ];
      fakeOpenCode({ projects: [PROJECTS[0]], steps });
      await makeRuntime(dataDir, now).sync();

      // The move is saved, then the server stops while the new project's backfill waits for an answer.
      const afterMove = moveTo(steps, 'ses_move', 'prj_dest');
      fakeOpenCode({ projects, steps: afterMove, hangProject: 'prj_dest' });
      now.value = at(5, 19);
      const interrupted = makeRuntime(dataDir, now);
      const pass = interrupted.sync();
      await vi.waitFor(() => expect(saved(dataDir).sessionProjects.ses_move).toBe('prj_dest'));
      await interrupted.stop();
      await pass;
      expect(saved(dataDir).projects.prj_dest.cursor).toBeNull();

      const afterDeletion = afterMove.filter((row) => row.session !== 'ses_move');
      fakeOpenCode({ projects, steps: afterDeletion });
      now.value = at(5, 20);
      await makeRuntime(dataDir, now).sync();
      fakeOpenCode({ projects, steps: [...afterDeletion, step('prj_dest', at(5, 20) + 1000, { session: 'ses_new', input: 7 })] });
      now.value = at(5, 21);
      await makeRuntime(dataDir, now).sync();
      expect(summary(makeRuntime(dataDir, now).read({}))).toEqual([
        { date: '2026-11-02', project: APP_KEY, prompts: 1, tokens: 300 },
        { date: '2026-11-02', project: DEST_KEY, prompts: 1, tokens: 100 },
        { date: '2026-11-05', project: DEST_KEY, prompts: 2, tokens: 57 },
      ]);
    });

    it('moves a compaction on the day it was billed, not the day of its message', async () => {
      const dataDir = makeDataDir();
      const now = { value: at(5, 18) };
      const steps = [2, 3].flatMap((day) => [
        step('prj_app', at(day, 10), { session: 'ses_move' }),
        step('prj_app', at(day, 11), { session: 'ses_stay' }),
      ]);
      const compaction = { project: 'prj_app', session: 'ses_move', time: at(2, 23), billedAt: at(3, 0) + 1000, input: 40, cost: 0.25 };
      fakeOpenCode({ projects, steps, compactions: [compaction] });
      const runtime = makeRuntime(dataDir, now);
      await runtime.sync();
      fakeOpenCode({ projects, steps: moveTo(steps, 'ses_move', 'prj_dest'), compactions: [{ ...compaction, project: 'prj_dest' }] });
      now.value = at(5, 19);
      await runtime.sync();
      expect(runtime.read({}).days.map((day) => [day.date, day.project, day.unattributed.tokens.input, day.unattributed.cost])).toEqual([
        ['2026-11-02', APP_KEY, 0, 0],
        ['2026-11-02', DEST_KEY, 0, 0],
        ['2026-11-03', APP_KEY, 0, 0],
        ['2026-11-03', DEST_KEY, 40, 0.25],
      ]);
    });

    it('keeps the last owner and reads nothing of its project while a missing session is unaccounted for', async () => {
      const dataDir = makeDataDir();
      const now = { value: at(5, 12) };
      const steps = [step('prj_app', at(5, 9), { session: 'ses_move', input: 100 }), step('prj_dest', at(5, 10), { session: 'ses_stay', input: 70 })];
      fakeOpenCode({ projects, steps });
      const runtime = makeRuntime(dataDir, now);
      await runtime.sync();
      const before = saved(dataDir);

      const afterMove = moveTo(steps, 'ses_move', 'prj_dest');
      fakeOpenCode({ projects, steps: afterMove, hideFromList: ['ses_move'], failSessionGet: 'ses_move' });
      now.value = at(5, 13);
      await runtime.sync();
      expect(runtime.status().error).toBeTruthy();
      expect(saved(dataDir).sessionProjects.ses_move).toBe('prj_app');
      expect(saved(dataDir).baselines.prj_app).toEqual(before.baselines.prj_app);
    });

    it('records other projects while one project\'s sessions or one moved session cannot be read in time', async () => {
      const dataDir = makeDataDir();
      const all = [PROJECTS[0], dest, PROJECTS[1]];
      const now = { value: at(5, 12) };
      const steps = [step('prj_app', at(5, 9), { session: 'ses_move', input: 100 }), step('global', at(5, 9), { session: 'ses_global', input: 10 })];
      const runtime = makeRuntime(dataDir, now, { statsTimeoutMs: 20 });
      fakeOpenCode({ projects: all, steps });
      await runtime.sync();
      const tokensOf = (project) => summary(runtime.read({})).find((day) => day.project === project)?.tokens;

      steps.push(step('global', at(5, 12) + 1000, { session: 'ses_global', input: 5 }));
      fakeOpenCode({ projects: all, steps, hangListProject: 'prj_app' });
      now.value = at(5, 13);
      await runtime.sync();
      expect(runtime.status().error).toContain('/work/app');
      expect(tokensOf('global')).toBe(15);

      const afterMove = moveTo(steps, 'ses_move', 'prj_dest');
      afterMove.push(step('global', at(5, 14) + 1000, { session: 'ses_global', input: 5 }));
      fakeOpenCode({ projects: all, steps: afterMove, hangMessageSession: 'ses_move' });
      now.value = at(5, 15);
      await runtime.sync();
      expect(runtime.status().error).toContain('/work/dest');
      expect([tokensOf('global'), tokensOf(APP_KEY), tokensOf(DEST_KEY)]).toEqual([20, 100, undefined]);

      fakeOpenCode({ projects: all, steps: afterMove });
      now.value = at(5, 17);
      await runtime.sync();
      expect(runtime.status().error).toBeNull();
      expect([tokensOf(APP_KEY), tokensOf(DEST_KEY)]).toEqual([undefined, 100]);
    });

    it('starts over when a session moves while projects are being read', async () => {
      const dataDir = makeDataDir();
      const now = { value: at(5, 12) };
      const listeners = [];
      const globalEventHub = { subscribeEvent: (listener) => { listeners.push(listener); return () => undefined; } };
      const steps = [step('prj_app', at(5, 9), { session: 'ses_move', input: 100 }), step('prj_dest', at(5, 10), { session: 'ses_stay', input: 70 })];
      const runtime = makeRuntime(dataDir, now, { globalEventHub, eventSyncDelayMs: 60_000, startDelayMs: 60_000 });
      runtime.start();
      fakeOpenCode({ projects, steps });
      await runtime.sync();

      const overrideStats = (payload, query) => {
        if (query.get('project') !== 'prj_app') return payload;
        // Moved after the sessions were listed, before the destination is read.
        steps[0].project = 'prj_dest';
        listeners.forEach((listener) => listener({ payload: { type: 'session.moved', data: { sessionID: 'ses_move' } } }));
        return payload;
      };
      fakeOpenCode({ projects, steps, overrideStats });
      now.value = at(5, 13);
      await runtime.sync();
      fakeOpenCode({ projects, steps });
      now.value = at(5, 14);
      await runtime.sync();
      await runtime.stop();
      expect(summary(runtime.read({}))).toEqual([{ date: '2026-11-05', project: DEST_KEY, prompts: 2, tokens: 170 }]);
    });
  });
});
