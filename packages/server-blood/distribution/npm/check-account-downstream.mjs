import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/relay', `${name}.js`))
  : `@openchamber/web/server/lib/relay/${name}.js`);
const { createDownstreamScheduler } = await load('downstream-scheduler');
const { encodeTunnelFrame } = await load('tunnel-codec');
const frame = id => encodeTunnelFrame(2, id, new Uint8Array(8187));
const frames = [1, 1, 2, 0, 3, 3, 4, 4, 5, 6, 7].map(frame);
const sent = [];
const queue = createDownstreamScheduler({
  maxBatchFrames: 3, onError: assert.fail,
  async sendBatch(batch) { sent.push(batch.map(value => frames.indexOf(value))); },
});
const all = frames.map(value => queue.send(value));
await new Promise(resolve => setImmediate(resolve));
assert.deepEqual(sent, [[3, 0, 2], [4, 6, 8], [9, 10, 1]]);
assert.throws(() => queue.acknowledge(1), /frame boundary/);
assert.throws(() => queue.acknowledge(65537), /invalid relay/);
queue.cancel(3);
queue.acknowledge(65536);
await Promise.all(all);
assert.deepEqual(sent.at(-1), [7]);
assert.throws(() => queue.acknowledge(65536), /invalid relay/);
queue.close();
const pending = Promise.withResolvers();
const slow = createDownstreamScheduler({ sendBatch: () => pending.promise, onError: assert.fail });
const inFlight = slow.send(frame(5));
await new Promise(resolve => setImmediate(resolve));
slow.cancel(5);
await inFlight;
pending.resolve();
slow.close();
console.log(JSON.stringify(sent));
