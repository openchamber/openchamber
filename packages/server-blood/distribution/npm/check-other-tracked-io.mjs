import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const express = createRequire(resolve(process.argv[2], 'lib/tracked-items/routes.js'))('express');
async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/tracked-items/${name}.js`)));
  const { createTrackedItemsPersistence } = await load('persistence');
  const { createTrackedItemReaders } = await load('readers');
  const { registerTrackedItemsRoutes } = await load('routes');
  const dataDir = await mkdtemp(join(tmpdir(), 'tracked-'));
  const item = { kind: 'pull', number: 12, owner: 'demo', repo: 'test', provider: 'github' };
  const calls = [];
  const app = express();
  registerTrackedItemsRoutes(app, { service: {
    async ready() { calls.push('ready'); },
    setInterest(id, items, options) {
      if (id === 'missing') throw Object.assign(new Error('missing'), { code: 'unknown-connection' });
      calls.push([id, [...items], options]);
      return [...items.values()];
    },
    setPresence(...args) { calls.push(args); },
    refresh(items) { calls.push(items); },
  } });
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const request = async (route, body) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/tracked-items/${route}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      calls.push([response.status, await response.json()]);
      return response.status;
    };
    assert.equal(await request('interest', { connectionId: ' c ', items: [item, item], visible: false }), 200);
    assert.equal(await request('interest', { connectionId: 'missing', items: [] }), 409);
    assert.equal(await request('presence', { connectionId: 'x', visible: 0 }), 400);
    assert.equal(await request('presence', { connectionId: 'x', visible: true }), 200);
    assert.equal(await request('refresh', { items: Array(301).fill(item) }), 400);
    assert.equal(await request('refresh', { items: [item] }), 200);
    const persistence = createTrackedItemsPersistence({ dataDir });
    assert.deepEqual(await persistence.load(), []);
    await persistence.save([{ item, fetchedAt: 12, state: [] }, { item, fetchedAt: 'bad' }, { item: null, fetchedAt: 1 }]);
    const data = await persistence.load();
    assert.equal(data.length, 1);
    assert.equal(data[0].state, null);
    await writeFile(join(dataDir, 'tracked-items.json'), '{');
    await assert.rejects(persistence.load(), SyntaxError);
    const pulls = [item];
    const tracker = { liveSummaries(...args) { assert.equal(this, tracker); calls.push(args); return { connected: true, items: pulls }; } };
    const readers = createTrackedItemReaders({
      trackers: { implementation: async () => tracker },
      async readLiveSummaries(input) {
        calls.push(input);
        return input.details ? { connected: true, summaries: pulls } : { connected: true, status: 'unavailable', retryAfterMs: 111 };
      },
    });
    const query = { provider: 'github', pulls, issues: [] };
    assert.equal((await readers.sourceControl({ ...query, details: true })).pulls, pulls);
    assert.deepEqual(await readers.sourceControl(query), { status: 'unavailable', retryAfterMs: 111 });
    assert.equal((await readers.workItems({ provider: 'custom', identifiers: ['ABC'] })).items, pulls);
    return { calls, data };
  } finally { server.close(); await rm(dataDir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Tracked item HTTP routes, limits, atomic cache, callback identity and retry delay match');
