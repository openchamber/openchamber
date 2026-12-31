import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateRawSync, constants } from 'node:zlib';

const relay = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/relay/compact-channel.js'))
  : '@openchamber/web/server/lib/relay/compact-channel.js');
const reader = relay.createRequestHeadReader();
const read = fields => reader.read(Buffer.from(JSON.stringify({ method: 'GET', path: '/', query: '', ...fields })));
assert.throws(() => read({ headers: null }), /unexpected JSON/);
assert.throws(() => read({ headerSet: 255 }), /unknown request/);
read({ headerSet: 255, headers: { a: 1 } });
read({ headerSet: 256, headers: { a: 2 } });
assert.deepEqual(read({ headerSet: 255, extraHeaders: { a: 3 } }).headers, { a: 3 });
assert.deepEqual(read({ headerSet: 255 }).headers, { a: 1 });
assert.throws(() => read({ headerSet: 256 }), /unknown request/);
assert.equal(await relay.readReusableBody(new Response(null)), null);
const chunks = [Buffer.alloc(8388608), Buffer.of(1), Buffer.of(2)];
const body = new ReadableStream({ start(controller) {
  for (const chunk of chunks) controller.enqueue(chunk);
  controller.close();
} });
const stored = await relay.readReusableBody(new Response(body));
assert.equal(stored.body.length, 8388609);
const whole = await Array.fromAsync(relay.wholeBody(stored));
assert.equal(whole[0], stored.body);
assert.equal(whole[1], chunks[2]);
const signal = new AbortController().signal;
const delays = [];
const deflated = await Array.fromAsync(relay.deflateStream(new Response(':heartbeat').body, signal, ms => delays.push(ms)));
assert.deepEqual(delays, [250]);
assert.equal(inflateRawSync(deflated[0], { finishFlush: constants.Z_SYNC_FLUSH }).toString(), ':heartbeat');
console.log(JSON.stringify({ delays, size: stored.body.length, compressed: Buffer.from(deflated[0]).toString('hex') }));
