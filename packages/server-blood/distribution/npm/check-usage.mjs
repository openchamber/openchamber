import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setImmediate as tick } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

const load = name => import(pathToFileURL(path.resolve(process.argv[2], `lib/${name}.js`)));
const [history, move, keys, routes, usage, policy, limit, owner, wiring] = await Promise.all([
  'usage-history/history', 'usage-history/move', 'usage-history/project-key', 'usage-history/routes', 'usage-history/runtime',
  'limit-failover/policy', 'limit-failover/runtime', 'limit-failover/owner-notice', 'limit-failover/wiring',
].map(load));
const dir = await fs.mkdtemp(path.join(tmpdir(), 'usage-node-'));
const original = globalThis.fetch;
const digest = createHash('sha256');
const record = value => digest.update(JSON.stringify(value));
const at = Date.UTC(2026, 2, 8, 14);
const date = '2026-03-08';
const signal = new AbortController().signal;
const tokens = { input: 5, output: 1, reasoning: 2, cache: { read: 1, write: 0 } };
const model = { providerID: 'local', id: 'alpha' };
const project = { id: 'prj_a', canonical: '/work/a', name: 'A', time: { created: 0, updated: 0, active: 0 }, sandboxes: [] };
const session = { id: 'ses_a', projectID: project.id, time: { created: at - 1000 } };
try {
  const data = history.emptyHistory('UTC');
  data.projects.prj_a = { canonical: '/work/a', name: 'App', cursor: at };
  data.projects.prj_b = { canonical: '/work/b', name: 'B', cursor: at };
  assert.equal(keys.usageProjectKey(project, ['/work']), 'chats');
  assert.equal(keys.usageProjectKey({ id: 'global' }, []), 'global');
  assert.equal(move.dayBounds(date, 'America/New_York').to - move.dayBounds(date, 'America/New_York').from, 23 * 3600000);
  assert.equal(move.dayKey(move.dayStart(at, 'America/New_York'), 'America/New_York'), date);
  const day = history.emptyProjectDay();
  assert.equal(history.isEmptyProjectDay(day), true);
  assert.equal(history.hasProjectDayUsage(day), false);
  assert.equal(history.nonnegativeCount(Infinity), 0);
  assert.strictEqual(history.accumulateProjectDay(undefined, undefined, day), day);
  const row = { providerID: 'local', modelID: 'alpha', variant: null, steps: 1, cost: 0.1, tokens: move.statsTokens(tokens) };
  assert.equal(history.tokenTotal(row.tokens), 9);
  Object.assign(day, { prompts: 1, sessions: 1, steps: 1, models: [row] });
  assert.strictEqual(history.addProjectDays(day, history.emptyProjectDay()).models[0], row);
  assert.deepEqual(history.subtractProjectDay(day, day), history.emptyProjectDay());
  assert.deepEqual(history.accumulateProjectDay(day, history.emptyProjectDay(), day), history.addProjectDays(day, day));
  data.days[date] = { prj_a: day, prj_b: day };
  data.baselines.prj_a = { [date]: day };
  data.sessionProjects = { ses_a: 'prj_a', missing: 'prj_a', broken: 'prj_a' };
  data.sessionBounds = { ses_a: { from: at }, missing: { through: at } };
  const ids = [];
  const merged = history.readHistoryRange(data, { from: date, to: date }, [], id => { ids.push(id); return 'merged'; });
  assert.equal(merged.days[0].steps, 2);
  assert.equal(ids.length, 2);
  record([ids, merged]);
  const failure = new Error('offline');
  const moved = { ...session, projectID: 'prj_b' };
  const client = {
    session: { async get({ sessionID }, options) {
      assert.strictEqual(options.signal, signal);
      if (sessionID === 'missing') throw { reason: 'UnexpectedStatus', cause: { status: 404 } };
      if (sessionID === 'broken') throw failure;
      return moved;
    } },
    message: { async list(input, options) {
      assert.strictEqual(options.signal, signal);
      assert.equal(input.limit, 200);
      const message = input.cursor ? { type: 'assistant', model, tokens, cost: 0.1 } : { type: 'user' };
      return { data: [{ ...message, time: session.time }], cursor: { next: 'same' } };
    } },
    experimental: { session: { async *log(input, options) {
      assert.strictEqual(options.signal, signal);
      yield { type: 'session.created', created: session.time.created, data: session };
      yield { type: 'session.moved', created: at, data: moved };
      yield { type: 'session.usage.recorded', created: at + 50, data: { source: 'compaction', tokens, cost: 0.2 } };
    } } },
  };
  const resolved = await move.resolveOwners(client, data, new Map([['prj_a', [session]], ['prj_b', [moved]]]), new Set(['prj_a', 'prj_b']), signal);
  assert.strictEqual(resolved.moves[0].session, moved);
  assert.strictEqual(resolved.failures[0], failure);
  assert.deepEqual([...resolved.blocked], ['prj_a']);
  assert.ok(!('missing' in resolved.owners) && !('missing' in resolved.bounds));
  const entries = await move.readSessionUsage(client, session, signal);
  assert.equal(entries.entries.length, 3);
  move.transferSession(data, 'ses_a', 'prj_a', 'prj_b', entries, at + 100);
  assert.equal(data.days[date].prj_b.steps, 2);
  assert.equal(data.days[date].prj_a, undefined);
  assert.equal(data.sessionBounds.ses_a.from, session.time.created);
  assert.equal(data.days[date].prj_b.unattributed.cost, 0.2);
  assert.equal(data.sessionProjects.ses_a, 'prj_b');
  record([resolved, entries, history.historyFileSchema.parse(data)]);

  const requests = [];
  let input = 5;
  globalThis.fetch = async (request, init) => {
    const url = new URL(request.url ?? request);
    assert.equal(url.origin, 'http://fixture.invalid');
    requests.push(url.pathname + url.search);
    if (url.pathname === '/api/project') return Response.json([project]);
    if (url.pathname === '/api/session') return Response.json({ data: [session], cursor: {} });
    assert.equal(url.pathname, '/api/experimental/session/stats');
    const to = Number(url.searchParams.get('to'));
    const active = to > session.time.created ? 1 : 0;
    const total = { ...tokens, input };
    return Response.json({ data: {
      range: { from: Number(url.searchParams.get('from')), to }, sessions: active, subagents: 0, prompts: active, steps: active,
      tokens: total, cost: 0.1, tools: { mode: 'none' }, activeDays: active, streak: 0,
      activity: active ? [{ date, steps: 1 }] : [], models: active ? [{ model, steps: 1, tokens: total, cost: 0.1 }] : [],
    } });
  };
  const options = { dataDir: dir, timeZone: () => 'UTC', now: () => at, buildOpenCodeUrl: () => 'http://fixture.invalid/', getOpenCodeAuthHeaders: () => ({}) };
  const runtime = usage.createUsageHistoryRuntime(options);
  const work = runtime.sync();
  assert.strictEqual(runtime.sync(), work);
  assert.equal(runtime.status().syncing, true);
  await work;
  assert.equal(runtime.status().error, null);
  const saved = runtime.read({});
  assert.equal(saved.days[0].models[0].tokens.input, 5);
  const count = requests.length;
  await runtime.syncIfStale();
  assert.equal(requests.length, count);
  await runtime.stop();
  const file = path.join(dir, 'usage-history.json');
  const fresh = usage.createUsageHistoryRuntime(options);
  assert.deepEqual(fresh.read({}).days, saved.days);
  input = 7;
  await fresh.sync();
  assert.equal(fresh.read({}).days[0].models[0].tokens.input, 7);
  record([requests, fresh.read({}), JSON.parse(await fs.readFile(file, 'utf8'))]);
  const handlers = new Map();
  const app = { get: (name, action) => handlers.set(name, action), post: (name, ...actions) => handlers.set(name, actions.at(-1)) };
  const response = { status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
  routes.registerUsageHistoryRoutes(app, { usageHistoryRuntime: fresh });
  assert.strictEqual(handlers.get('/api/usage-history')({ query: { from: 'bad' } }, response), response);
  assert.equal(response.code, 400);
  await handlers.get('/api/usage-history/sync')({}, response);
  assert.deepEqual(response.body, fresh.status());
  await fresh.stop();
  await fs.writeFile(file, '{');
  const heal = usage.createUsageHistoryRuntime(options);
  assert.deepEqual(heal.read({}).days, []);
  await heal.sync();
  assert.equal(await fs.readFile(`${file}.unreadable-${at}`, 'utf8'), '{');
  await heal.stop();

  const report = policy.reportSchema.parse({ sessionID: session.id, providerID: 'local', modelID: 'alpha', error: { type: 'provider.quota' }, credentials: [{ id: 'one' }, { id: 'two' }], activeCredentialID: 'one' });
  assert.equal(policy.parseLimitResetAt({ body: '{"response":{"error":{"retry_after":"20"}}}' }, at), at + 20000);
  assert.equal(policy.classifyLimitFailure({ ...report, error: { type: 'provider.rate-limit', retryAfterMs: 2000 } }, at), null);
  assert.equal(policy.isLimitFailoverConfigured({ fallbackModel: 'b/m' }), true);
  assert.deepEqual(policy.parseModelSetting(' b/m/n ', ' fast '), { providerID: 'b', id: 'm/n', variant: 'fast' });
  record([policy.DEFAULT_EXHAUSTION_MS, [...policy.LIMIT_ERROR_TYPES], report]);
  const events = [];
  const deps = { fsPromises: fs, path, instanceDir: dir, readSettings: async () => ({ accountSwitchProviders: ['local'] }), authorizeRequest: req => req.allowed, broadcastUiEvent: e => events.push(e), now: () => at };
  const failover = limit.createLimitFailoverRuntime(deps);
  const pathName = await failover.materializePlugin();
  assert.equal(pathName, failover.pluginDirectory);
  const helpers = limit.LIMIT_FAILOVER_PLUGIN_HELPERS;
  const setup = limit.createLimitFailoverSetupCode({ callbackExpr: 'fixture()' });
  record([helpers, setup, await fs.readFile(path.join(pathName, 'package.json'), 'utf8'), await fs.readFile(path.join(pathName, 'index.js'), 'utf8')]);
  assert.ok(runInNewContext(`${helpers}\nLIMIT_ERROR_TYPES.has('provider.quota')`));
  const hooks = new Map();
  await runInNewContext(`${helpers};\n(async ctx => {${setup}})`, { fixture: () => null })({
    session: { hook: (key, handler) => hooks.set(key, handler) },
  });
  const unchanged = { retry: false };
  const attempt = { error: report.error, decision: unchanged };
  await hooks.get('retry')(attempt);
  assert.strictEqual(attempt.decision, unchanged);
  const decision = await failover.decide(report);
  assert.equal(decision.credentialID, 'two');
  let written = false;
  const write = failover.withAccountWrite(async () => { written = true; return session; });
  await tick();
  assert.equal(written, false);
  assert.equal(failover.settle(decision.ticket, true, true), true);
  assert.equal(failover.settle(decision.ticket, true), false);
  assert.strictEqual(await write, session);
  assert.equal(events[0].properties.borrowed, true);
  failover.noteAccountSwitch('one');
  assert.deepEqual(await failover.decide({ ...report, sessionID: 'different' }), { action: 'retry' });
  failover.registerRoutes(app, { json: () => () => {} });
  const post = handlers.get('/api/openchamber/limit-failover');
  await post({ allowed: false }, response);
  assert.equal(response.code, 401);
  await post({ allowed: true, body: {} }, response);
  assert.equal(response.code, 400);
  const notices = [];
  const openCodeClient = () => ({ session: {
    async get() { return { title: 'Port', metadata: { openchamber: { kind: 'operator-child', parentID: 'lead' } } }; },
    async synthetic(value) { notices.push(value); },
  } });
  const wired = wiring.createLimitFailover({ ...deps, openCodeClient, readSettings: async () => ({ fallbackModel: 'other/beta' }) });
  const change = await wired.decide(report);
  assert.equal(change.action, 'switch-model');
  wired.settle(change.ticket, true);
  await tick();
  assert.equal(notices[0].sessionID, 'lead');
  assert.equal(notices[0].metadata.source, owner.MODEL_SWITCH_NOTICE_SOURCE);
  assert.equal(await owner.createModelSwitchOwnerNotice(openCodeClient)(events[0].properties), false);
  record([notices, events]);
  console.log(digest.digest('hex'));
} finally {
  globalThis.fetch = original;
  await fs.rm(dir, { recursive: true, force: true });
}
