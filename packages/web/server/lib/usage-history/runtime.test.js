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
const fakeOpenCode = ({ steps, projects = PROJECTS, failProject = null, hangProject = null, hangFrom = Infinity, sessionCreated = {}, compactions = [], overrideStats = null }) => {
  const requests = [];
  const stats = (query) => {
    const from = query.get('from') ? Number(query.get('from')) : Math.min(...steps.map((step) => step.time));
    const to = Number(query.get('to'));
    const rows = steps.filter((step) => step.project === query.get('project') && step.time >= from && step.time < to);
    const models = new Map();
    const activity = new Map();
    for (const row of rows) {
      activity.set(key(row.time), (activity.get(key(row.time)) ?? 0) + 1);
      const model = models.get(row.model) ?? {
        model: { providerID: row.provider, id: row.model },
        steps: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        cost: 0,
      };
      model.steps += 1;
      model.tokens.input += row.input;
      model.tokens.output += row.output;
      model.cost += row.cost;
      models.set(row.model, model);
    }
    const compacted = compactions.filter((entry) => entry.project === query.get('project') && entry.time >= from && entry.time < to);
    return {
      range: { from, to },
      sessions: new Set(rows.map((row) => row.session)).size,
      subagents: 0,
      prompts: rows.length,
      steps: rows.length,
      tokens: {
        input: [...rows, ...compacted].reduce((sum, row) => sum + row.input, 0),
        output: rows.reduce((sum, row) => sum + row.output, 0),
        reasoning: 0,
        cache: { read: 0, write: 0 },
      },
      cost: [...rows, ...compacted].reduce((sum, row) => sum + row.cost, 0),
      tools: { mode: 'none' },
      activeDays: activity.size,
      streak: 0,
      activity: [...activity].sort().map(([date, count]) => ({ date, steps: count })),
      models: [...models.values()],
    };
  };
  vi.stubGlobal('fetch', vi.fn(async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    requests.push(url);
    let body;
    // The project list is served bare; stats come in a `data` envelope.
    if (url.pathname === '/api/project') body = projects;
    else if (url.pathname === '/api/session') {
      const created = new Map();
      for (const row of steps.filter((entry) => entry.project === url.searchParams.get('project'))) {
        created.set(row.session, Math.min(created.get(row.session) ?? Infinity, row.time));
      }
      body = { data: [...created].map(([id, time]) => ({ id, time: { created: sessionCreated[id] ?? time } })), cursor: {} };
    }
    else if (url.pathname === '/api/experimental/session/stats') {
      if (url.searchParams.get('project') === failProject) return new Response('{}', { status: 500 });
      if (url.searchParams.get('project') === hangProject || Number(url.searchParams.get('from') ?? -1) >= hangFrom) {
        // Never answers, like an OpenCode busy with a read longer than the deadline.
        const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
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
    const steps = [step('prj_app', at(3, 10)), step('global', at(3, 11))];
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
});
