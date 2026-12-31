import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { temporaryProfile, withNative } from './native.mjs';

const [file] = process.argv.slice(2);
if (!file) throw new Error('Usage: bun unread.mjs <binary>');
const binary = await fs.realpath(file);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-view-'));
const id = 'ses_read';
const route = `/api/session/${id}`;
const sibling = { external: { labels: ['keep'] }, openchamber: { pinned: { at: 7 } } };
const row = { id, time: { created: 1, updated: 2, idle: 2 }, metadata: structuredClone(sibling) };
const other = { id: 'ses_other', time: { created: 1, updated: 3, idle: 3, viewed: 3 }, metadata: { openchamber: {} } };
const rows = [row, other];
const calls = [], writes = [];
let inspect, profile, upstream, since, reject = false, unexpected = false;
try {
  profile = await temporaryProfile();
  const baseline = async () => JSON.parse(await fs.readFile(path.join(profile, 'sessions-unread.json'), 'utf8')).since;
  upstream = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const body = await req.text();
      inspect({ headers: Object.fromEntries(req.headers), rawHeaders: [...req.headers], originalUrl: req.url, body });
      calls.push({ method: req.method, route: url.pathname, body: body ? JSON.parse(body) : null });
      if (req.method === 'GET' && url.pathname === '/api/session') return Response.json({ data: rows });
      const target = rows.find(item => url.pathname === `/api/session/${item.id}`);
      if (target && req.method === 'GET') return Response.json({ data: target });
      if (target && req.method === 'PATCH') {
        target.metadata = JSON.parse(body).metadata;
        return new Response(null, { status: 204 });
      }
      if (req.method === 'POST' && url.pathname === `${route}/view`) {
        const view = JSON.parse(body);
        writes.push(view);
        if (reject) return Response.json({ error: 'fixture' }, { status: 503 });
        row.time.viewed = Math.max(row.time.viewed ?? 0, view.idle);
        return new Response(null, { status: 204 });
      }
      unexpected = true;
      return new Response(null, { status: 404 });
    },
  });
  const start = run => withNative({ binary, root, profile, target: upstream.url, inspect: fn => { inspect = fn; } }, async ({ request }) => {
    async function read(step, expected) {
      for (const target of ['/api/session', route, `/api/session/${other.id}`]) {
        const { response, text } = await request({ method: 'GET', route: target });
        assert.equal(response.status, 200, step);
        assert.deepEqual(JSON.parse(text), { data: target === route ? expected : target === '/api/session' ? [expected, other] : other }, step);
      }
    }
    async function view(step, idle, status) {
      const before = writes.length;
      const { response, text } = await request({ method: 'POST', route: `${route}/view`, body: { idle } });
      assert.equal(response.status, status, step);
      if (status === 204) assert.equal(text, '');
      assert.deepEqual(writes.slice(before), status === 400 ? [] : [{ idle }]);
    }
    async function mark(step, target, at, expected) {
      const before = calls.length;
      const untouched = rows.find(item => item !== target);
      const original = structuredClone(untouched);
      const { response, text } = await request({ method: 'POST', route: `/api/openchamber/sessions/${target.id}/metadata`,
        body: { patch: { openchamber: { markedUnread: at === null ? null : { at } } } } });
      const trace = calls.slice(before);
      assert.equal(response.status, 200, step);
      const path = `/api/session/${target.id}`;
      assert.deepEqual(trace, [
        { method: 'GET', route: path, body: null },
        { method: 'PATCH', route: path, body: { metadata: expected } },
      ]);
      assert.deepEqual(JSON.parse(text).metadata, expected);
      assert.deepEqual(target.metadata, expected);
      assert.deepEqual(untouched, original);
    }
    await run({ read, view, mark });
  });
  await start(async ({ read, view }) => {
    await read('first-run', { ...row, time: { ...row.time, viewed: 2 } });
    since = await baseline();
    assert.ok(Number.isSafeInteger(since) && since > 2);
    row.time.updated = row.time.idle = since + 1;
    await read('new-turn', row);
    await view('invalid', 0, 400);
    reject = true;
    await view('rejected', since + 1, 503);
    reject = false;
    assert.equal(row.time.viewed, undefined);
    await read('not-written', row);
    await view('accepted', since + 1, 204);
    assert.equal(row.time.viewed, since + 1);
    await read('confirmed', row);
    row.time.updated = row.time.idle = since + 2;
  });
  const marked = { ...sibling, openchamber: { ...sibling.openchamber, markedUnread: { at: since + 3 } } };
  const secondMark = { openchamber: { markedUnread: { at: since + 4 } } };
  await start(async ({ read, view, mark }) => {
    assert.equal(await baseline(), since);
    await read('restart-newer-turn', row);
    await view('older-view', since + 1, 204);
    assert.equal(row.time.viewed, since + 1);
    await read('still-unread', row);
    await view('latest-view', since + 2, 204);
    assert.equal(row.time.viewed, since + 2);
    await mark('manual-mark', row, since + 3, marked);
    await mark('second-mark', other, since + 4, secondMark);
  });
  await start(async ({ read, mark }) => {
    assert.equal(await baseline(), since);
    await read('restart-confirmed', row);
    assert.deepEqual(row.metadata, marked);
    assert.deepEqual(other.metadata, secondMark);
    await mark('clear-first', row, null, sibling);
    assert.deepEqual(other.metadata, secondMark);
    await read('other-still-marked', row);
    await mark('clear-second', other, null, { openchamber: {} });
  });
  await start(async ({ read }) => {
    assert.equal(await baseline(), since);
    assert.deepEqual(row.metadata, sibling);
    assert.deepEqual(other.metadata, { openchamber: {} });
    await read('restart-cleared', row);
  });
  assert.equal(writes.length, 4);
  assert.ok(!unexpected);
  console.log('Unread baseline, views and independent marks survived three server restarts');
} finally {
  await upstream?.stop(true);
  await Promise.all([root, profile].filter(Boolean).map(dir => fs.rm(dir, { recursive: true, force: true })));
}
