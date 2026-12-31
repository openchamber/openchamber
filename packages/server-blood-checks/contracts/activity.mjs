import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { temporaryProfile, withNative } from './native.mjs';
import { eventSource } from './event-source.mjs';

if (!process.env.HOME || os.homedir() !== process.env.HOME || !/^\/tmp\/opencode\/oc-test-[A-Za-z0-9_-]+\/home$/.test(process.env.HOME)) {
  throw new Error('Private launcher home required');
}
const [file] = process.argv.slice(2);
if (!file) throw new Error('Usage: bun activity.mjs <binary>');
const binary = await fs.realpath(file);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-activity-'));
const since = 1700000000000;
const id = 'ses_live';
const session = (id, idle, viewed) => ({ id, time: { created: 1, updated: idle, idle, ...(viewed && { viewed }) } });
const rows = [
  session(id, since + 1, since - 1), session('ses_old', since - 2),
  session('ses_equal', since, since - 1), session('ses_read', since - 1, since + 2),
  { ...session('ses_mark', since), metadata: { openchamber: { markedUnread: { at: since + 3 } } } },
];
let profile, upstream, inspect, stream, marker, active = { data: {} };
let connection = Promise.withResolvers();
const gates = [];
let current;
let sequence = 0, connections = 0, activeReads = 0, unexpected = false;
const observations = [], differences = [];
const events = eventSource();
function check(name, ok) {
  if (!ok) differences.push(name);
}
async function wait(signal, label) {
  let timer;
  try {
    await Promise.race([signal.promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Missing ${label}`)), 8000);
    })]);
  } finally { clearTimeout(timer); }
}
try {
  profile = await temporaryProfile();
  const baseline = path.join(profile, 'sessions-unread.json');
  await fs.writeFile(baseline, JSON.stringify({ since }), { mode: 0o600 });
  upstream = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    async fetch(req) {
      const route = new URL(req.url).pathname;
      inspect({ headers: Object.fromEntries(req.headers), rawHeaders: [...req.headers], originalUrl: req.url, body: await req.text() });
      if (req.method !== 'GET') { unexpected = true; return new Response(null, { status: 405 }); }
      const event = events.handle(req, controller => {
        stream = controller;
        connections++;
        connection.resolve();
      }, () => connection.resolve());
      if (event) return event;
      if (route === '/api/session') return Response.json({ data: rows });
      if (route === '/api/session/active') {
        activeReads++;
        const gate = gates.shift();
        if (!gate) return Response.json(active);
        current = gate;
        gate.arrived.resolve();
        return gate.reply.promise;
      }
      const row = rows.find(row => route === `/api/session/${row.id}`);
      if (row) return Response.json({ data: row });
      unexpected = true;
      return new Response(null, { status: 404 });
    },
  });
  await withNative({ binary, root, profile, target: upstream.url, inspect: fn => { inspect = fn; } }, async ({ request, socket }) => {
    const ws = socket('/api/global/event/ws');
    const ready = Promise.withResolvers();
    const delivered = new Set();
    ws.onmessage = ({ data }) => {
      const frame = JSON.parse(data);
      if (frame.type === 'ready') ready.resolve();
      if (frame.type !== 'event') return;
      delivered.add(frame.payload.id);
      if (marker && frame.payload.id === marker.id) marker.resolve();
    };
    async function send(type, extra = {}, seq, target = id) {
      await wait(connection, 'SSE');
      events.check();
      marker = Promise.withResolvers();
      function emit(sessionID, type, fields, durable) {
        const key = `evt_${++sequence}`;
        const payload = { id: key, type, created: since + 10, data: { sessionID, ...fields },
          durable: { aggregateID: sessionID, seq: durable ?? sequence } };
        stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ directory: root, payload })}\n\n`));
        return key;
      }
      const key = type && emit(target, type, extra, seq);
      marker.id = emit('ses_old', 'session.status', { status: { type: 'idle' } });
      await wait(marker, 'WS barrier');
      if (type && seq === undefined) check(`delivery.${key}.${type}`, delivered.has(key));
    }
    async function get(route) {
      const { response, text } = await request({ method: 'GET', route });
      assert.equal(response.status, 200, route);
      assert.ok(response.headers.get('content-type')?.startsWith('application/json'));
      return JSON.parse(text);
    }
    async function snapshot(value) {
      active = value;
      assert.deepEqual(await get('/api/session/active'), value);
    }
    function expectRefresh() {
      const gate = { arrived: Promise.withResolvers(), reply: Promise.withResolvers() };
      gates.push(gate);
      return gate;
    }
    async function committed() {
      const deadline = performance.now() + 3000;
      do {
        const result = await get('/api/sessions/status');
        if (result.complete) return result;
        await Bun.sleep(20);
      } while (performance.now() < deadline);
      throw new Error('No complete status after automatic snapshot');
    }
    async function record(step, status, phase, complete, pending = false) {
      const result = await get('/api/sessions/status');
      const activity = await get('/api/session-activity');
      const row = result.sessions[id];
      check(`${step}.status`, row?.status === status);
      check(`${step}.phase`, activity[id]?.type === phase);
      check(`${step}.complete`, result.complete === complete);
      check(`${step}.clock`, Number.isSafeInteger(result.serverTime) && (!status ||
        (Number.isSafeInteger(row?.lastUpdateAt) && row.lastUpdateAt <= result.serverTime)));
      if (status === 'busy') check(`${step}.start`, row?.turnStartedAt === since + 10);
      const permissions = result.pending[id]?.permissions;
      check(`${step}.permission`, pending ? permissions?.length === 1 && permissions[0].id === 'perm_probe' &&
        permissions[0].action === 'read' && permissions[0].sessionID === id : !permissions?.length);
      observations.push({ step, status: row?.status, phase: activity[id]?.type, complete: result.complete,
        permissions: permissions?.length ?? 0, start: row?.turnStartedAt, activeReads });
    }
    async function unread(step) {
      const list = await get('/api/session');
      const expected = [
        rows[0], session('ses_old', since - 2, since - 2), session('ses_equal', since, since),
        rows[3], { ...rows[4], time: { ...rows[4].time, viewed: since } },
      ];
      check(`${step}.list`, isDeepStrictEqual(list, { data: expected }));
      for (const row of expected) {
        const detail = await get(`/api/session/${row.id}`);
        check(`${step}.detail.${row.id}`, isDeepStrictEqual(detail, { data: row }));
      }
      observations.push({ step, viewed: list.data.map(row => row.time.viewed ?? null), idle: list.data[0].time.idle });
    }
    try {
      await wait(ready, 'global ready');
      await send();
      await unread('baseline');
      await snapshot({ data: {} });
      await record('empty', undefined, undefined, true);
      await send('session.execution.started');
      await send('permission.asked', { id: 'perm_probe', action: 'read', resources: ['fixture'] });
      await record('started', 'busy', 'busy', true, true);
      await send('session.execution.succeeded', {}, 1);
      await record('stale', 'busy', 'busy', true, true);
      await snapshot({ data: {}, partial: true });
      await record('partial', 'busy', 'busy', false, true);
      await snapshot({ data: {}, complete: false });
      await record('incomplete', 'busy', 'busy', false, true);
      await snapshot({ data: { [id]: {} } });
      await record('confirmed', 'busy', 'busy', true, true);
      const partial = expectRefresh();
      const failure = expectRefresh();
      const late = expectRefresh();
      connection = Promise.withResolvers();
      stream.close();
      await send();
      await wait(partial.arrived, 'automatic active after SSE reconnect');
      await record('reconnect', 'busy', 'busy', false, true);
      await unread('reconnected');
      await send('session.execution.failed', {}, 1);
      await record('stale-after-gap', 'busy', 'busy', false, true);
      partial.reply.resolve(Response.json({ data: {}, partial: true }));
      await wait(failure.arrived, 'retry after partial snapshot');
      await record('automatic-partial', 'busy', 'busy', false, true);
      failure.reply.resolve(Response.json({ data: {} }, { status: 503 }));
      await wait(late.arrived, 'retry after 503');
      await record('automatic-error', 'busy', 'busy', false, true);
      await send('session.execution.started', {}, undefined, 'ses_read');
      late.reply.resolve(Response.json({ data: { [id]: {} } }));
      const committedLate = await committed();
      check('late.status', committedLate.sessions.ses_read?.status === 'busy');
      check('late.phase', (await get('/api/session-activity')).ses_read?.type === 'busy');
      observations.push({ step: 'late', status: committedLate.sessions.ses_read?.status, complete: committedLate.complete });
      await record('recovered', 'busy', 'busy', true, true);
      const before = activeReads;
      active = { data: {} };
      const missed = expectRefresh();
      connection = Promise.withResolvers();
      stream.close();
      await send();
      await wait(missed.arrived, 'automatic active for missed completion');
      missed.reply.resolve(Response.json(active));
      const afterGap = await committed();
      observations.push({ step: 'autonomous-recovery', reads: activeReads - before,
        complete: afterGap.complete, status: afterGap.sessions[id]?.status });
      check('autonomous-recovery', activeReads > before && afterGap.sessions[id]?.status === 'idle' &&
        afterGap.sessions.ses_read?.status === 'idle' && !afterGap.pending[id]);
      check('autonomous-phase', (await get('/api/session-activity'))[id]?.type === 'cooldown');
      await send('session.execution.started');
      await send('permission.asked', { id: 'perm_probe', action: 'read', resources: ['fixture'] });
      rows[0].time.idle = since + 20;
      rows[0].time.updated = since + 20;
      await send('session.execution.succeeded');
      await record('settled', 'idle', 'cooldown', true);
      await unread('new-idle');
      rows[0].time.viewed = since + 20;
      await send('session.viewed', { idle: since + 20 });
      await unread('view-confirmed');
      await Bun.sleep(2050);
      await record('cooldown-ended', 'idle', 'idle', true);
      assert.equal(connections, 3);
      assert.deepEqual(JSON.parse(await fs.readFile(baseline, 'utf8')), { since });
      assert.ok(!unexpected);
    } finally {
      current?.reply.resolve(new Response(null, { status: 503 }));
      ws.close();
    }
  });
  events.check();
  console.log(observations.length, 'observations; differences:', differences);
  if (differences.length) process.exitCode = 1;
} finally {
  await upstream?.stop(true);
  await Promise.all([root, profile].filter(Boolean).map(dir => fs.rm(dir, { recursive: true, force: true })));
}
