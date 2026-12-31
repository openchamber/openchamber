import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { mock } from 'node:test';
import { pathToFileURL } from 'node:url';
import { inspect } from 'node:util';

const load = root => import(pathToFileURL(resolve(root, 'build/server/lib/opencode/session-runtime.js')));
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(done => setImmediate(done)); };
const status = (sessionID, type, extra) => ({ type: 'session.status', properties: { sessionID, status: { type }, ...extra } });
const module = await load(process.argv[2]);

function createClock(record = () => {}) {
  const real = { setTimeout, setInterval, clearTimeout, clearInterval, now: Date.now };
  const live = new Map();
  let now = 1e12;
  let last = 0;
  const add = kind => (run, ms) => { live.set(++last, { run, ms, at: now + ms, repeat: kind === 'interval' }); record(kind, ms); return last; };
  const clear = id => { if (live.delete(id)) record('clear'); };
  Object.assign(globalThis, { setTimeout: add('timer'), setInterval: add('interval'), clearTimeout: clear, clearInterval: clear });
  Date.now = () => now;
  return {
    live,
    tick(ms) {
      const end = now + ms;
      for (;;) {
        const [id, timer] = [...live].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0] ?? [];
        if (!timer || timer.at > end) break;
        now = timer.at;
        if (timer.repeat) timer.at += timer.ms; else live.delete(id);
        timer.run();
      }
      now = end;
    },
    restore() {
      const { now: read, ...timers } = real;
      Object.assign(globalThis, timers);
      Date.now = read;
    },
  };
}

{
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
    res.writeHead(requests.length === 1 ? 409 : 200).end('{}');
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const clock = createClock();
  const warn = mock.method(console, 'warn', () => {});
  const runtime = module.createSessionRuntime({
    buildOpenCodeUrl: route => `http://127.0.0.1:${server.address().port}${route}`,
    getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer test' }),
  });
  try {
    runtime.processOpenCodeSsePayload(status('ses/a', 'busy'));
    runtime.processOpenCodeSsePayload(status('remote', 'busy'), { spaceId: 'machine' });
    assert.deepEqual(runtime.interruptBusySessionsAfterRestart(), { sessionIds: ['ses/a', 'remote'], autoResumeSessionIds: ['ses/a'] });
    clock.tick(module.RESTART_RESUME_GRACE_MS - 1);
    await settle();
    assert.equal(requests.length, 0);
    clock.tick(1);
    clock.restore();
    for (let i = 0; i < 500 && requests.length < 2; i++) await new Promise(done => setTimeout(done, 10));
    assert.deepEqual(requests.map(({ body, ...rest }) => [rest, body.id === requests[0].body.id, body.delivery]),
      Array(2).fill([{ method: 'POST', url: '/api/session/ses%2Fa/synthetic', auth: 'Bearer test' }, true, 'steer']));
  } finally {
    runtime.dispose();
    clock.restore();
    warn.mock.restore();
    server.closeAllConnections();
    server.close();
  }
}

{
  const before = process.getActiveResourcesInfo().filter(name => name === 'Timeout').length;
  const runtime = module.createSessionRuntime({ buildOpenCodeUrl: String, getOpenCodeAuthHeaders: () => ({}) });
  runtime.processOpenCodeSsePayload(status('a', 'busy'));
  runtime.interruptBusySessionsAfterRestart();
  runtime.processOpenCodeSsePayload(status('b', 'busy'));
  runtime.processOpenCodeSsePayload(status('b', 'idle'));
  assert.equal(process.getActiveResourcesInfo().filter(name => name === 'Timeout').length, before + 3);
  runtime.dispose();
  assert.equal(process.getActiveResourcesInfo().filter(name => name === 'Timeout').length, before);
}

function random(seed) {
  const next = () => {
    seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  return { chance: p => next() < p, pick: list => list[Math.floor(next() * list.length)], int: n => Math.floor(next() * n) };
}

const sessions = ['a', 'b', ' c ', 'd', 'é\ud800', '7'];
const odd = [undefined, null, '', '  ', 4, true, [], {}];
const requestIds = ['r1', 'r2', ' r3 ', 'r4'];
const spaces = [undefined, undefined, undefined, null, '', 'machine', 'other'];

function script(seed) {
  const { chance, pick, int } = random(seed);
  const session = () => chance(0.04) ? pick(odd) : pick(sessions);
  const request = () => chance(0.05) ? pick(odd) : pick(requestIds);
  const owned = () => ({ id: request(), sessionID: session(), n: int(3) });
  const both = () => ({ permissions: Array.from({ length: int(3) }, owned), forms: Array.from({ length: int(3) }, owned) });
  const time = () => ({ back: int(4) ? int(9000) : -int(3) });
  const tokens = () => pick([undefined, null, 5, { total: int(3) * 100 }, { input: int(50), output: 2, reasoning: NaN, cache: { read: 7, write: -1 } }, { input: 3, cache: 2 }]);
  const events = [
    () => ({ type: 'session.status', properties: {
      sessionID: session(),
      status: chance(0.05) ? pick(odd) : { type: pick(['busy', 'busy', 'busy', 'retry', 'idle', 'idle', ' idle ', 'error', '', 3]), attempt: pick([undefined, 1, '2']), message: pick([undefined, 'wait', 5]), next: pick([undefined, 99, null]) },
      info: pick([undefined, { type: 'busy', attempt: 8, message: 'info', next: 1 }]),
      turnStartedAt: pick([undefined, undefined, 500, NaN, '5', null]),
    } }),
    () => ({ type: 'permission.asked', properties: owned() }),
    () => ({ type: 'form.created', properties: { sessionID: session(), form: chance(0.1) ? pick(odd) : owned() } }),
    () => ({ type: 'permission.replied', properties: { sessionID: session(), requestID: request() } }),
    () => ({ type: 'form.settled', properties: { sessionID: session(), formID: request() } }),
    () => ({ type: 'session.deleted', properties: pick([{ sessionID: session() }, { info: { id: session() } }]) }),
    () => ({ type: 'session.compacted', properties: { sessionID: session() } }),
    () => ({ type: 'message.updated', properties: { info: { id: pick(['m1', 'm2', ' m1 ', 3]), role: pick(['user', 'assistant', 'other']), sessionID: session(), tokens: tokens() } } }),
    () => pick([undefined, null, 7, 'text', [], {}, { type: 5 }, { type: 'session.status' }, { type: 'session.status', properties: null }, { type: 'permission.asked', properties: 'x' }, { type: 'session.deleted', properties: [] }]),
  ];
  const event = () => ['event', chance(0.45) ? events[0]() : pick(events)(), pick(spaces)];
  const steps = [];
  for (let i = 0; i < 70; i++) {
    const repeated = steps.length && chance(0.12) ? structuredClone(pick(steps)) : undefined;
    steps.push(repeated ?? pick([
      event, event, event, event, event, event,
      () => ['tick', pick([1, 1999, 2000, 4999, 5001, 15000, 60000, 60000, 3600000, 90000000])],
      () => ['adopt', Array.from({ length: int(4) }, () => pick([...sessions, ''])), time()],
      () => ['remote', pick(['machine', 'other']), Object.fromEntries(Array.from({ length: int(3) }, () => [pick(sessions), both()])), time()],
      () => ['confirm', pick(['machine', 'other']), session(), pick(['busy', 'idle']), time(), pick([undefined, false, true])],
      () => ['page', chance(0.1) ? pick([null, undefined, {}]) : { type: pick(['waiting', 'waiting', 'settled', 'else']), sessionId: session(), callId: request(), title: pick(['Page', undefined, 5]) }],
      () => ['read', chance(0.1)],
      () => ['answer', pick(['map', 'map', 'map', 'reject']), Object.fromEntries(sessions.filter(() => chance(0.6)).map(id => [id, both()]))],
      () => ['restart'], () => ['reset'], () => ['silence', int(3)],
    ])());
  }
  return { steps, replies: Array.from({ length: 24 }, () => pick([200, 200, 409, 409, 404, 500, 'error', 'null', 'text'])),
    turns: Array.from({ length: 40 }, () => pick([null, 700, 800, NaN, 'reject', 'throw'])), wired: chance(0.8), reads: chance(0.8), reenter: chance(0.5), throws: chance(0.2) };
}

async function replay({ createSessionRuntime }, plan) {
  const trace = [];
  const names = new Map();
  const record = (...row) => trace.push(inspect(row, { depth: 9, compact: true, breakLength: Infinity }).replace(/msg_\w+/g, id => {
    if (!names.has(id)) names.set(id, `msg#${names.size}`);
    return names.get(id);
  }).replace(/at=\S+/g, 'at'));
  const clock = createClock(record);
  const warn = mock.method(console, 'warn', (...args) => record('warn', ...args));
  const failures = error => record('unhandled', String(error));
  process.on('unhandledRejection', failures);
  const replies = plan.replies.values();
  const turns = plan.turns.values();
  let runtime;
  let depth = 0;
  let calls = 0;
  let stepping = false;
  const called = () => {
    calls += 1;
    if (plan.reenter && runtime && depth < 2 && calls % 5 === 0) {
      depth += 1;
      runtime.processOpenCodeSsePayload(status('b', calls % 2 ? 'busy' : 'idle'));
      runtime.processOpenCodeSsePayload({ type: 'form.created', properties: { form: { id: `n${calls % 3}`, sessionID: 'a' } } });
      depth -= 1;
    }
    if (plan.throws && stepping && calls % 11 === 0) throw new Error(`callback ${calls}`);
  };
  const reads = [];
  try {
    runtime = createSessionRuntime({
      broadcastEvent: event => { record('event', event); called(); },
      onWorkChanged: () => { if (runtime) record('work', runtime.getActiveSessionCount(), runtime.hasRunnableSession()); called(); },
      ...plan.reads && { readTurnStart: id => {
        record('turn', id);
        const { value } = turns.next();
        if (value === 'throw') throw new Error('turn');
        return value === 'reject' ? Promise.reject(new Error('turn')) : Promise.resolve(value ?? null);
      } },
      ...plan.wired && {
        buildOpenCodeUrl: (route, prefix) => `http://core${prefix}${route}`,
        getOpenCodeAuthHeaders: () => ({ Authorization: 'x' }),
        fetchImpl: async (url, { signal, ...init }) => {
          record('fetch', url, init, signal.aborted);
          const { value = 200 } = replies.next();
          if (value === 'error') throw new Error('offline');
          if (value === 'null') throw null;
          if (value === 'text') throw 'closed';
          return new Response('{}', { status: value });
        },
      },
    });
    const actions = {
      event: (payload, spaceId) => runtime.processOpenCodeSsePayload(payload, ...spaceId === undefined ? [] : [{ spaceId }]),
      tick: ms => clock.tick(ms),
      adopt: (ids, { back }) => runtime.adoptRunningSessions(ids, Date.now() - back),
      remote: (origin, pending, { back }) => runtime.replaceRemotePendingRequests(origin, pending, Date.now() - back),
      confirm: (origin, id, type, { back }, replay) => runtime.confirmRemoteStatus(origin, id, type, Date.now() - back,
        replay === undefined ? undefined : (...args) => { record('replay', ...args); return replay; }),
      page: change => runtime.trackWaitingPage(change),
      read(aborted) {
        const controller = new AbortController();
        const pending = Promise.withResolvers();
        reads.push(pending);
        runtime.reconcileLocalPendingRequests((ids, signal, forms) => { record('read', ids, signal.aborted, forms); return pending.promise; }, controller.signal)
          .then(value => record('reconciled', value), error => record('failed', String(error)));
        if (aborted) controller.abort();
      },
      answer: (kind, rows) => kind === 'reject' ? reads.shift()?.reject(new Error('read')) : reads.shift()?.resolve(new Map(Object.entries(rows))),
      restart: () => runtime.interruptBusySessionsAfterRestart(),
      reset: () => runtime.resetAllSessionActivityToIdle(),
      silence: async count => { for (let i = 0; i < count; i++) await settle(); },
    };
    for (const [name, ...args] of plan.steps) {
      record('step', name);
      stepping = name !== 'tick';
      try { record('result', await actions[name](...structuredClone(args))); } catch (error) { record('threw', String(error)); }
      stepping = false;
      await settle();
      record('state', runtime.getSessionStateSnapshot(), runtime.getSessionStateSnapshot(true), runtime.getSessionActivitySnapshot(),
        runtime.getPendingBlockingRequestsSnapshot(), runtime.getSessionContextSnapshot(), runtime.getActiveSessionCount(),
        runtime.hasRunnableSession(), runtime.hasRunnableSession(new Set(['a'])), runtime.hasActiveLocalSessionIn(new Set(['b', 'd'])),
        ...sessions.map(id => [runtime.getRunningTurnStart(id), runtime.canContinueLocalSession(id), runtime.isRemoteSession(id), runtime.remoteOriginOf(id)]));
      record('live timers', clock.live.size);
    }
    runtime.dispose();
    for (const read of reads) read.resolve(new Map());
    await settle();
    record('disposed', clock.live.size, runtime.getSessionStateSnapshot(), runtime.getPendingBlockingRequestsSnapshot(), runtime.getSessionActivitySnapshot(), runtime.getSessionContextSnapshot());
    const callbacksMayOrphanCooldowns = plan.reenter || plan.throws;
    if (!callbacksMayOrphanCooldowns) assert.equal(clock.live.size, 0, 'dispose left a timer');
  } finally {
    process.off('unhandledRejection', failures);
    warn.mock.restore();
    clock.restore();
  }
  return trace;
}

if (process.argv[3]) {
  const reference = await load(process.argv[3]);
  assert.deepEqual(Object.keys(module), Object.keys(reference));
  assert.equal(module.RESTART_RESUME_GRACE_MS, reference.RESTART_RESUME_GRACE_MS);
  const runs = Number(process.argv[4] ?? 300);
  const seen = {};
  for (let seed = 1; seed <= runs; seed++) {
    const plan = script(seed);
    const expected = await replay(reference, plan);
    const actual = await replay(module, plan);
    const at = expected.findIndex((row, i) => row !== actual[i]);
    if (at >= 0 || actual.length !== expected.length) {
      const i = at < 0 ? expected.length : at;
      const step = expected.slice(0, i).filter(row => row.startsWith("[ 'step'")).length - 1;
      throw new Error(`Seed ${seed}, step ${step} ${inspect(plan.steps[step], { depth: 9 })}\n${expected.slice(Math.max(0, i - 4), i).join('\n')}\nold ${expected[i]}\nnew ${actual[i]}`);
    }
    for (const row of expected) { const [, name] = /^\[ '([^']+)'/.exec(row); seen[name] = (seen[name] ?? 0) + 1; }
  }
  for (const name of ['event', 'work', 'turn', 'fetch', 'warn', 'reconciled', 'failed', 'threw', 'clear', 'timer', 'replay']) {
    assert(seen[name] > 0, `No history covered ${name}`);
  }
  console.log(`${runs} histories match the reference:`, JSON.stringify(seen));
}
console.log('Session state, restart continuation and disposal passed.');
