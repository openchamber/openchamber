import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/session-index/${name}.js`)));
const { createSessionIndex, toIndexedSession, archivedWithOverlay, sessionTokenCount } = await load('index');
const { createSessionIndexRuntime } = await load('runtime');
const { childLinksOf } = await load('routes');
const tokens = { input: 1, output: 2, reasoning: 3, cache: { read: 4, write: 5 } };
const lead = { id: 's', location: { directory: '/test' }, time: { archived: 2 }, tokens,
  metadata: { openchamber: { lead: { at: 1 }, pinned: { at: 10 } } } };
const child = { id: 'c', directory: '/c', parentID: 's' };
const overlay = { s: null };
assert.equal(archivedWithOverlay('s', 2, overlay), null);
assert.equal(archivedWithOverlay('toString', 2, {}), 2);
assert.equal(sessionTokenCount.parse(tokens), 15);
assert.equal(toIndexedSession(lead, null).leadDirectory, null);
assert.deepEqual(toIndexedSession(lead, overlay).pin, { at: 10, list: null });
let get = async () => child;
let changes = [];
let stale = 0;
const index = createSessionIndex({
  listPage: async cursor => cursor ? { data: [child], next: null } : { data: [lead], next: 'more' },
  getSession: id => get(id), readArchiveOverlay: async () => overlay,
  onChange: change => changes.push(change), onStale: () => stale++,
});
const ready = index.whenReady();
assert.equal(await index.rebuild(), true);
assert.equal(await ready, true);
assert.deepEqual(changes, [undefined]);
assert.deepEqual([...index.tree('s')].map(row => row.id), ['s', 'c']);
assert.equal(childLinksOf(index, () => false).get('c').parentID, 's');
assert.equal(childLinksOf(index, () => true).size, 0);
const original = index.get('s');
assert.equal([...index.leads()][0], original);
const usage = [];
const unsubscribe = index.onUsage(row => usage.push(row));
const activity = { type: 'session.usage.updated', data: { sessionID: 's', tokens, cost: 0.1 } };
index.observe(activity);
index.observe(activity);
assert.deepEqual(usage, [original]);
assert.equal(usage[0], original);
assert.equal(unsubscribe(), true);
let release;
let start;
const started = new Promise(resolve => { start = resolve; });
get = () => new Promise(resolve => { release = resolve; start(); });
index.touch('c');
const first = index.settle();
assert.equal(first, index.settle());
await started;
assert.equal(index.currentWalkLink('c'), undefined);
index.observe({ type: 'session.deleted', data: { sessionID: 'c' } });
release(child);
await first;
assert.equal(index.get('c'), null);
assert.deepEqual([...index.tree('s')], [original]);
get = async () => child;
index.observe({ type: 'session.created', data: { info: { id: 'c' } } });
assert.equal(await index.whenSettled(), true);
assert.equal(index.get('c'), changes.at(-1).after);
get = async () => { throw new Error('unavailable'); };
index.touch('s');
assert.equal(await index.whenSettled(), false);
assert.equal(stale, 1);
assert.equal(index.get('s'), original);
const server = createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ data: [lead, child], cursor: {} }));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  let status;
  const runtime = createSessionIndexRuntime({
    buildOpenCodeUrl: route => `http://127.0.0.1:${server.address().port}${route}`, getOpenCodeAuthHeaders: () => ({}),
    globalEventHub: { subscribeStatus(callback) { status = callback; } }, readArchiveOverlay: async () => overlay, hiddenSessions: new Set(),
  });
  const signal = AbortSignal.timeout(3000);
  const fallback = await runtime.listLeads(signal);
  assert.deepEqual(fallback, [{ id: 's', directory: '/test' }]);
  status({ type: 'connect' });
  assert.equal(await runtime.index.whenReady(), true);
  assert.deepEqual(await runtime.listLeads(signal), fallback);
  assert.deepEqual([...await runtime.readInventory()], [['s', '/test'], ['c', '/c']]);
  assert.deepEqual((await runtime.listRootSessions()).map(row => row.id), ['s']);
  status({ type: 'disconnect' });
  assert.equal(await runtime.readInventory(), null);
} finally {
  server.close();
  server.closeAllConnections();
}
console.log('Index usage identity, overlay, deletion during refresh, reconnect, fallback SDK and inventory passed.');
