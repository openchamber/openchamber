import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/${name}.js`)));
  const { createDispatchOutboxStore } = await load('node-self/outbox');
  const { createOutboxReader } = await load('nodes/outbox-reader');
  const { createResultDelivery } = await load('nodes/result-delivery');
  const dataDir = await mkdtemp(join(tmpdir(), 'box-'));
  const path = join(dataDir, 'dispatch-outbox.json');
  const trace = [];
  const node = { id: 'remote', name: 'Machine' };
  const now = 1760000000000;
  const entry = n => ({
    id: `msg_${String(n).padStart(8, '0')}`, hub: 'h', sessionId: `child${n}`,
    recipient: { kind: 'session', sessionId: 'parent/a' }, text: 'ready', description: 'result',
    wake: true, at: new Date(now).toISOString(), acked: false,
    metadata: { source: 'openchamber-session', state: 'completed', sessionID: `child${n}`,
      leftover: true, oneShot: true, lastReply: '', outcome: { kind: 'pool-request', captured: ['file'], input: { artifacts: {} } } },
  });
  const server = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text);
    trace.push([req.url, body]);
    res.writeHead(body.id === entry(2).id ? 404 : 200).end();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const store = createDispatchOutboxStore({ dataDir, now: () => now, onWrite: hub => trace.push(hub) });
  const logger = { log: text => trace.push(text), warn: text => trace.push(text) };
  const deliver = createResultDelivery({
    delegations: { find: () => null, findClosed: () => ({ parentSessionId: 'parent/a' }) },
    isSessionArchived: async () => true, logger, getOpenCodeAuthHeaders: () => ({}),
    buildOpenCodeUrl: route => `http://127.0.0.1:${server.address().port}${route}`,
    watchReports: { accept: async (_id, key, report) => {
      assert.equal(report.metadata.oneShot, true);
      return key === entry(3).id;
    } },
    onSessionReport: parent => trace.push(parent),
  });
  const reader = createOutboxReader({
    host: { known: async () => [node], reachOf: () => 'online', want: id => trace.push(id) },
    delegations: { load: async () => {}, openFor: () => [1], close: async (...args) => trace.push(args) },
    callJson: async (_id, req) => {
      trace.push(req);
      return req.method === 'GET' ? store.page('h', null) : { acknowledged: await store.ack('h', req.body.ids) };
    }, deliver, logger,
  });
  try {
    await Promise.all([entry(1), entry(1), entry(2), { ...entry(3), final: true }, { ...entry(4), hub: 'other' }].map(store.write));
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    await reader.sweep();
    assert.equal((await store.list('h')).length, 0);
    assert.equal((await store.list('other')).length, 1);
    const saved = JSON.parse(await readFile(path, 'utf8'));
    assert.deepEqual(saved.entries[0].metadata.outcome, { kind: 'pool-request', input: { artifacts: null } });
    const posts = trace.filter(row => row[0] === '/api/session/parent%2Fa/synthetic');
    assert.equal(posts.length, 2);
    assert.equal(posts[0][1].resume, false);
    assert.equal(posts[0][1].metadata.oneShot, undefined);
    await writeFile(path, JSON.stringify({ version: 1, entries: Array.from({ length: 1001 }, (_, i) => entry(i)) }));
    const page = await store.page('h', null);
    assert.equal(page.next, entry(999).id);
    await store.ack('h', [page.next]);
    assert.deepEqual((await store.page('h', page.next)).entries, [entry(1000)]);
    return { trace, saved };
  } finally {
    reader.close();
    server.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Outbox pagination, private writes, deferred reports, archived and removed parents match');
