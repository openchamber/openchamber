import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(process.argv[2], 'build/server/lib/event-stream');
const { createGlobalMessageStreamHub } = await import(pathToFileURL(resolve(root, 'global-hub.js')));
assert.throws(() => createGlobalMessageStreamHub({ replayLimit: -1 }), RangeError);
const hub = createGlobalMessageStreamHub({ replayLimit: 1 });
const initial = hub.cursor();
const local = [];
const all = [];
const release = hub.subscribeEvent(value => local.push(value));
hub.subscribeEvent(value => all.push(value), { remotes: true });
const payload = { type: 'session.idle', data: { sessionID: 's' } };
hub.injectEvent({ payload, directory: '/repo' });
const first = hub.cursor();
assert.equal(local[0], all[0]);
assert.equal(local[0].payload, payload);
assert.equal(local[0].translated(), local[0].translated());
assert.equal(local[0].translated().length, 2);
hub.injectEvent({ payload, directory: '/repo', nodeId: 'n' });
hub.injectEvent({ payload, directory: '/repo', spaceId: 'space' });
assert.equal(local.length, 1);
assert.equal(all.length, 3);
assert.equal(hub.replayAfter(first), null);
const scoped = hub.replayAfter(first, true);
assert.equal(scoped.length, 2);
assert.deepEqual(JSON.parse(scoped[0].serializedFrame).payload, {
  type: 'openchamber:node-stream', properties: { nodeId: 'n', state: 'gap', wasReady: true },
});
assert.equal(scoped[1].serializedFrame, all[2].serialize());
release();
hub.injectEvent({ payload, directory: '/repo' });
assert.equal(local.length, 1);
assert.equal(hub.replayAfter(initial, true), null);
assert.deepEqual(hub.replayAfter(hub.cursor()), []);
assert.deepEqual(hub.replayAfter(first, true).map(entry => entry.sequence), [2, 3, 4]);
hub.stop();

let connected = 0;
const online = Promise.withResolvers();
const real = createGlobalMessageStreamHub({
  buildOpenCodeUrl: () => 'http://example.test/event', getOpenCodeAuthHeaders: () => ({}), upstreamReconnectDelayMs: 0,
  fetchImpl: async () => new Response('data: {"id":"live","type":"session.idle","data":{"sessionID":"s"}}\n\n'),
});
const cursor = real.cursor();
real.subscribeStatus(status => {
  if (status.type === 'connect' && ++connected === 2) {
    online.resolve({ cursor: real.cursor(), previous: real.replayAfter(cursor) });
    real.stop();
  }
});
real.start();
const replay = await online.promise;
assert.notEqual(replay.cursor, cursor);
assert.equal(replay.previous, null);
assert.equal(real.isConnected(), false);
assert.equal(real.hasConnected(), false);
console.log('Hub listeners, cached translation, remote gaps, host eviction and reconnect epochs passed.');
