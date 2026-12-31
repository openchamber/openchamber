import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { temporaryProfile, withNative } from './native.mjs';
import { eventSource } from './event-source.mjs';
if (!process.env.HOME || os.homedir() !== process.env.HOME || !/^\/tmp\/opencode\/oc-test-[A-Za-z0-9_-]+\/home$/.test(process.env.HOME)) {
  throw new Error('Private launcher home required');
}
const [file] = process.argv.slice(2);
if (!file) throw new Error('Usage: bun quiet.mjs <binary>');
const binary = await fs.realpath(file);
const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-stream-')));
const ids = ['ses_one', 'ses_other', 'ses_turn', 'ses_quiet', 'ses_control'];
const active = { data: Object.fromEntries(ids.map(id => [id, {}])) };
const sessions = ids.map(id => ({ id, time: { created: 1, updated: 2, idle: 2 } }));
const noop = () => {};

async function bounded(promise, label) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timeout: ${label}`)), 8000);
    })]);
  } finally { clearTimeout(timer); }
}

async function exercise(eventsSource) {
  let inspect = noop, stream, ws, profile;
  let connected = Promise.withResolvers();
  let barrier, seq = 0, compactStatus = 200;
  const frames = [], rows = [], posts = [];
  function receive(payload) {
    if (payload?.data?.sessionID === 'ses_control') {
      if (payload.id === barrier?.id) barrier.resolve();
    } else if (ids.includes(payload?.data?.sessionID)) {
      frames.push(`${payload.data.sessionID}:${payload.type}`);
    }
  }
  const upstream = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    async fetch(req) {
      const route = new URL(req.url).pathname;
      inspect({ headers: Object.fromEntries(req.headers), rawHeaders: [...req.headers], originalUrl: req.url, body: await req.text() });
      const event = eventsSource.handle(req, controller => { stream = controller; connected.resolve(); }, () => connected.resolve());
      if (event) return event;
      if (route === '/api/session') return Response.json({ data: sessions });
      if (route === '/api/session/active') return Response.json(active);
      if (req.method === 'POST' && route.endsWith('/compact')) {
        posts.push(route);
        return Response.json({}, { status: compactStatus });
      }
      const session = sessions.find(s => route === `/api/session/${s.id}`);
      return session ? Response.json({ data: session }) : new Response(null, { status: 404 });
    },
  });
  async function run({ request, socket }) {
    {
      const ready = Promise.withResolvers();
      ws = socket('/api/global/event/ws');
      ws.onmessage = ({ data }) => {
        const frame = JSON.parse(data);
        if (frame.type === 'ready' && frame.scope === 'global') ready.resolve();
        if (frame.type === 'event') receive(frame.payload);
      };
      await bounded(ready.promise, 'WS ready');
    }
    async function events(...items) {
      await bounded(connected.promise, 'SSE connection');
      eventsSource.check();
      barrier = Promise.withResolvers();
      for (const [sessionID, type] of [...items, ['ses_control', 'status']]) {
        const id = `evt_${++seq}`;
        const data = { sessionID };
        if (type === 'status') {
          data.status = { type: 'busy' };
          barrier.id = id;
        }
        const payload = { id, type: `session.${type}`, created: 1000 + seq, data, durable: { aggregateID: sessionID, seq } };
        stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ directory: root, payload })}\n\n`));
      }
      await bounded(barrier.promise, `stream barrier ${seq}`);
    }
    async function read(id, compact, status = 200) {
      if (compact) {
        compactStatus = status;
        const route = `/api/session/${compact}/compact`;
        const result = await request({ method: 'POST', route, body: {} });
        assert.equal(result.response.status, status);
        assert.deepEqual(posts.splice(0), [route]);
      }
      const { response, text } = await request({ method: 'GET', route: '/api/session/active' });
      assert.equal(response.status, 200);
      const body = JSON.parse(text);
      const visible = Object.keys(body.data).sort();
      assert.ok(visible.every(key => ids.includes(key)) && visible.includes('ses_control'));
      assert.deepEqual(body, { data: Object.fromEntries(visible.map(key => [key, {}])) });
      rows.push({ id, visible, frames: frames.splice(0), ...(compact && { status }) });
    }
    await events();
    await read('active.initial');
    await read('active.pending', 'ses_one');
    await read('active.rollback', 'ses_other', 409);
    await events(['ses_turn', 'execution.started']);
    await read('turn.running', 'ses_turn');
    await events(['ses_turn', 'execution.succeeded']);
    await read('turn.finished', 'ses_turn');
    await events(['ses_one', 'execution.started'], ['ses_one', 'compaction.started']);
    await read('compact.running');
    await events(['ses_one', 'compaction.ended'], ['ses_one', 'execution.succeeded']);
    await read('compact.finished');
    await read('compact.retry', 'ses_one');
    await events(['ses_one', 'execution.started'], ['ses_one', 'compaction.failed'], ['ses_one', 'execution.failed']);
    await read('compact.failed');
    await read('reconnect.mark', 'ses_quiet');
    await events(['ses_quiet', 'execution.started'], ['ses_quiet', 'compaction.started'], ['ses_other', 'execution.started']);
    await read('reconnect.before');
    connected = Promise.withResolvers();
    stream.close();
    await events();
    await read('reconnect.pending');
    await read('reconnect.running', 'ses_other');
    await events(['ses_quiet', 'compaction.ended'], ['ses_quiet', 'execution.succeeded']);
    await read('reconnect.settled');
  }
  try {
    profile = await temporaryProfile();
    await withNative({ binary, root, profile, target: upstream.url, inspect: fn => { inspect = fn; } }, run);
    return rows;
  } finally {
    ws?.close();
    await upstream.stop(true);
    if (profile) await fs.rm(profile, { recursive: true, force: true });
    eventsSource.check();
  }
}

try {
  const source = eventSource();
  const rows = await exercise(source);
  assert.deepEqual(source.trace, ['GET /api/event', 'GET /api/event']);
  const expected = (id, hidden, frames = [], status) => ({
    id, visible: ids.filter(key => !hidden.includes(key)).sort(), frames, ...(status && { status }),
  });
  const one = ['ses_one'], turn = ['ses_turn'], both = [...one, ...turn];
  assert.deepEqual(rows, [
    expected('active.initial', []),
    expected('active.pending', one, [], 200),
    expected('active.rollback', one, [], 409),
    expected('turn.running', one, ['ses_turn:session.execution.started'], 200),
    expected('turn.finished', both, ['ses_turn:session.execution.succeeded'], 200),
    expected('compact.running', both, ['ses_one:session.compaction.started']),
    expected('compact.finished', turn, ['ses_one:session.compaction.ended']),
    expected('compact.retry', both, [], 200),
    expected('compact.failed', turn, ['ses_one:session.compaction.failed']),
    expected('reconnect.mark', [...turn, 'ses_quiet'], [], 200),
    expected('reconnect.before', [...turn, 'ses_quiet'], ['ses_quiet:session.compaction.started', 'ses_other:session.execution.started']),
    expected('reconnect.pending', ['ses_quiet']),
    expected('reconnect.running', ['ses_quiet', 'ses_other'], [], 200),
    expected('reconnect.settled', ['ses_other'], ['ses_quiet:session.compaction.ended']),
  ]);
  console.log(rows.length, 'quiet compaction checks passed');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
