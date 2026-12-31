// Run with isolated.sh like check.mjs. Restart the owner to force a fresh
// collection without waiting out the 60 second successful-read cache.
import '../../profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';

const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const home = `${profile}/home`;
const root = `${process.env.OC_TEST_ROOT}/project`;
mkdirSync(root);
mkdirSync(`${home}/.config/opencode`, { recursive: true });
const owner = randomUUID();
const auth = `Basic ${randomUUID()}`;
const now = Date.now() - 5000;
const day = 86400000;
const closed = now - 3 * day;
const date = value => new Date(value).toISOString().slice(0, 10);
const tokens = input => ({ input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } });
const model = { providerID: 'local', id: 'm', variant: 'fast' };
const messages = [
  { type: 'assistant', time: { created: closed - 1 }, tokens: tokens(999), cost: 999, model },
  { type: 'user', time: { created: closed } },
  { type: 'assistant', time: { created: closed }, tokens: tokens(100), cost: 1, model },
  { type: 'assistant', time: { created: now }, tokens: tokens(200), cost: 2, model },
];
let moved = false;
let failLog = false;
let messagePages = 0;
let logs = 0;
let lookups = 0;
let ambiguous = false;
let feed;
let held;
const session = { id: 'ses_moving', time: { created: closed }, fork: { sessionID: 'ses_source' } };
const core = createServer((req, res) => {
  req.resume();
  assert.ok(req.headers.authorization === auth);
  const { pathname, searchParams: q } = new URL(req.url, 'http://localhost');
  const send = value => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(value));
  };
  if (pathname === '/api/event') {
    feed = res;
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(': connected\n\n');
    core.emit('feed');
    return;
  }
  if (pathname === '/api/session/active') return send({ data: {} });
  if (req.url === '/api/session') return send({ data: [] });
  // One checkout acquires a new project ID, as after git init.
  if (pathname === '/api/project') return send(['global', 'repo'].map(id => ({ id, canonical: root })));
  if (pathname === '/api/session') {
    const here = q.get('project') === (moved ? 'repo' : 'global');
    return send({ data: here || ambiguous ? [session] : [], cursor: {} });
  }
  if (pathname === '/api/session/ses_moving') {
    lookups++;
    return send({ data: { ...session, projectID: 'repo' } });
  }
  if (pathname === '/api/session/ses_moving/message') {
    messagePages++;
    assert.equal(q.get('limit'), '200');
    if (!q.has('cursor')) {
      assert.equal(q.get('order'), 'asc');
      return send({ data: messages.slice(0, 3), cursor: { next: 'page + /' } });
    }
    assert.equal(q.get('cursor'), 'page + /');
    assert.ok(!q.has('order'));
    return send({ data: messages.slice(3), cursor: {} });
  }
  if (pathname === '/api/experimental/session/ses_moving/log') {
    logs++;
    assert.equal(req.headers.accept, 'text/event-stream');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const event = (type, created, data) => res.write(`data: ${JSON.stringify({ type, created, data })}\n\n`);
    event('session.created', closed, { projectID: 'global' });
    event('session.moved', now, { projectID: 'repo' });
    event('session.usage.recorded', now, { source: 'compaction', tokens: tokens(50), cost: 0.5 });
    if (failLog) return res.end();
    // A snapshot ends at this marker, not when Core closes the socket.
    return event('log.synced', now, {});
  }
  assert.equal(pathname, '/api/experimental/session/stats');
  if (held) {
    held.resolve(() => send({ data: {
      sessions: 1, subagents: 0, prompts: 99, steps: 99, activity: [],
      tokens: tokens(999), cost: 999, models: [],
    } }));
    return;
  }
  const from = q.has('from') ? Number(q.get('from')) : -Infinity;
  const to = Number(q.get('to'));
  const here = q.get('project') === (moved ? 'repo' : 'global');
  const active = [closed, now].filter(t => here && t >= from && t < to);
  const input = active.reduce((sum, t) => sum + (t === now ? 200 : 100), 0);
  const extra = active.includes(now) ? 50 : 0;
  return send({ data: {
    sessions: Number(active.length > 0), subagents: 0, steps: active.length, prompts: Number(active.includes(closed)),
    activity: active.map(t => ({ date: date(t) })), tokens: tokens(input + extra), cost: (input + extra) / 100,
    models: input ? [{ model, steps: active.length, tokens: tokens(input), cost: input / 100 }] : [],
  } });
});
core.listen(0, '127.0.0.1');
await once(core, 'listening');
const sync = async (interrupt = false) => {
  const child = spawn(process.argv[2], [], { env: {
    HOME: home, PATH: '', TZ: 'UTC', OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_TOKEN: owner, OPENCHAMBER_LOCAL_OPENCODE_HOME: home,
    OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_OPENCODE_PORT: String(core.address().port),
    OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth,
  } });
  const exit = once(child, 'exit');
  let socket;
  try {
    const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
    assert.ok(origin);
    const request = () => fetch(`${origin}/api/usage-history/sync`, {
      method: 'POST', headers: { authorization: `Bearer ${owner}` }, signal: AbortSignal.timeout(10000),
    });
    if (interrupt) {
      const before = readFileSync(`${profile}/usage-history.json`, 'utf8');
      const signal = AbortSignal.timeout(12000);
      const opening = once(core, 'feed', { signal });
      socket = new WebSocket(`${origin.replace('http:', 'ws:')}/api/global/event/ws?scopedGaps=1&heartbeat=15000`,
        { headers: { authorization: `Bearer ${owner}`, origin } });
      await opening;
      held = Promise.withResolvers();
      const pending = request();
      const answer = await Promise.race([held.promise, pending.then(() => assert.fail('Expected pending stats'))]);
      moved = true;
      const delivered = Promise.withResolvers();
      signal.addEventListener('abort', () => delivered.reject(signal.reason), { once: true });
      socket.onmessage = ({ data }) => {
        if (JSON.parse(data).eventId === 'move-1') delivered.resolve();
      };
      const payload = { id: 'move-1', type: 'session.moved', created: Date.now(),
        data: { sessionID: session.id, projectID: 'repo', directory: root } };
      feed.write(`data: ${JSON.stringify({ directory: root, payload })}\n\n`);
      await delivered.promise;
      held = undefined;
      answer();
      const stale = await pending;
      assert.equal(stale.status, 502);
      assert.match((await stale.json()).error, /ownership changed/);
      assert.equal(readFileSync(`${profile}/usage-history.json`, 'utf8'), before);
    }
    if (interrupt) {
      failLog = true;
      const broken = await request();
      assert.equal(broken.status, 200);
      assert.match((await broken.json()).error, /Incomplete usage log/);
      totals(JSON.parse(readFileSync(`${profile}/usage-history.json`, 'utf8')), 'global');
      failLog = false;
      ambiguous = true;
    }
    const response = await request();
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(Boolean(result.error), failLog, result.error);
    return JSON.parse(readFileSync(`${profile}/usage-history.json`, 'utf8'));
  } finally {
    socket?.close();
    child.kill('SIGTERM');
    const deadline = setTimeout(() => child.kill('SIGKILL'), 3000);
    await exit;
    clearTimeout(deadline);
  }
};

function totals(history, project) {
  assert.equal(history.sessionProjects.ses_moving, project);
  assert.equal(Object.keys(history.days).length, 2);
  for (const [time, input, extra] of [[closed, 100, 0], [now, 200, 50]]) {
    const row = history.days[date(time)];
    assert.deepEqual(Object.keys(row), [project]);
    const value = row[project];
    assert.equal(value.steps, 1);
    assert.equal(value.sessions, 1);
    assert.equal(value.prompts, Number(time === closed));
    assert.equal(value.models[0].tokens.input, input);
    assert.equal(value.models[0].cost, input / 100);
    assert.equal(value.models[0].variant, 'fast');
    assert.equal(value.unattributed.tokens.input, extra);
    assert.equal(value.unattributed.cost, extra / 100);
  }
}

try {
  totals(await sync(), 'global');
  const transferred = await sync(true);
  totals(transferred, 'repo');
  ambiguous = false;
  const repeated = await sync();
  totals(repeated, 'repo');
  assert.deepEqual(repeated.days, transferred.days);
  assert.equal(messagePages, 4);
  assert.equal(logs, 2);
  assert.equal(lookups, 1);
  console.log('Move: live move during stats, stale reply discarded, interrupted log, retry, ambiguous owner, two message pages, fork, compaction, sealed and open days, restart OK');
} finally {
  core.closeAllConnections();
  core.close();
  rmSync(profile, { recursive: true, force: true });
}
