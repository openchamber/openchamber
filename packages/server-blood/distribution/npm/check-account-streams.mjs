import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { setImmediate } from 'node:timers/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/relay', `${name}.js`))
  : `@openchamber/web/server/lib/relay/${name}.js`);
const { createTunnelFetch, createTunnelSocketOpener } = await load('tunnel-streams');
const { TunnelFrameType: f, createFragmentAssembler, decodeTunnelFrame, encodeJsonPayload: json } = await load('tunnel-codec');
const frames = [];
const streams = new Map();
let id = 0;
const wait = async () => ({
  streams, dead: false, assembler: createFragmentAssembler(), nextStreamId: () => ++id,
  send: bytes => frames.push(decodeTunnelFrame(bytes)), pendingBytes: () => 37,
  abortStream(key, bytes) { assert.equal(key, id); frames.push(decodeTunnelFrame(bytes)); },
});
const send = (type, bytes = new Uint8Array()) => streams.get(id).handleFrame(type, bytes);
const fetch = createTunnelFetch(wait, 10);
const response = fetch('/a?q=x', { method: 'post', body: '' });
await setImmediate();
assert.deepEqual(frames.map(row => row.frameType), [f.HttpRequest, f.HttpBody, f.StreamEnd]);
send(f.HttpResponse, json({ status: 200, headers: { 'x-openchamber-tunnel-content-encoding': 'gzip' } }));
send(f.HttpBody, gzipSync('Hello'));
send(f.StreamEnd);
assert.equal(await (await response).text(), 'Hello');
const unread = fetch('/');
await setImmediate();
send(f.HttpResponse, json({ status: 200, headers: {} }));
send(f.HttpBody, new Uint8Array(11));
await assert.rejects((await unread).text(), /10 bytes unread/);
const early = fetch('/');
await setImmediate();
send(f.StreamEnd);
await assert.rejects(early, /before response head/);
const ac = new AbortController();
const pending = fetch('/', { signal: ac.signal });
await setImmediate();
ac.abort();
await assert.rejects(pending, { name: 'AbortError' });
const socket = createTunnelSocketOpener(wait)('/socket?a?b', ['test']);
const events = [];
socket.onopen = () => events.push(socket.protocol);
socket.onmessage = event => events.push(event.data);
socket.onclose = event => events.push(event);
await setImmediate();
send(f.WsOpened, json({ protocol: 'test' }));
send(f.WsText, new TextEncoder().encode('ok'));
assert.equal(socket.bufferedAmount, 37);
socket.send(new Uint8Array([0, 1, 2]).subarray(1));
assert.deepEqual([...frames.at(-1).payload], [1, 2]);
socket.abort();
assert.equal(socket.readyState, 3);
assert.equal(streams.size, 0);
assert.deepEqual(events, ['test', 'ok', { code: 1006, reason: 'aborted' }]);
console.log(JSON.stringify({ events, frames }));
