import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = resolve(process.argv[2], 'build/server/lib/event-stream');
const { createUpstreamSseReader } = await import(pathToFileURL(resolve(root, 'upstream-reader.js')));
const text = 'data: {"id":"e","type":"test","text":"🐱"}';
const bytes = Buffer.from(`${text}\r\n\r\n${text}\n\n`);
const delays = [];
const errors = [];
const events = [];
const reasons = [];
let attempts = 0;
const reader = createUpstreamSseReader({
  buildUrl: () => 'http://example.test/events',
  initialLastEventId: 'old', maxEventBytes: Buffer.byteLength(text), stallTimeoutMs: 0,
  reconnectDelayMs: failures => { delays.push(failures); return 0; },
  fetchImpl: async (url, { headers }) => {
    assert.equal(url, 'http://example.test/events');
    assert.equal(headers['Last-Event-ID'], 'old');
    attempts++;
    if (attempts === 1) return new Response('unavailable', { status: 503 });
    if (attempts === 2) return new Response(`${text}!\n\n`);
    if (attempts === 3) return new Response('data: {');
    if (attempts > 4) throw new Error('Unexpected reconnect');
    return new Response(new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }));
  },
  onEvent(event) {
    events.push(event);
    if (events.length === 2) reader.stop();
  },
  onDisconnect: ({ reason }) => reasons.push(reason),
  onError(error) {
    if (attempts >= 4) reader.stop();
    errors.push(error.type === 'upstream_unavailable' ? error.status : error.error.code);
  },
});
const running = reader.start();
assert.equal(reader.start(), running);
await running;
assert.deepEqual(errors, [503, 'ERR_SSE_EVENT_TOO_LARGE', 'ERR_SSE_INCOMPLETE_EVENT']);
assert.deepEqual(delays, [1, 2, 3]);
assert.deepEqual(reasons, ['closed', 'closed', 'closed', 'stopped']);
assert.equal(reader.getLastEventId(), 'e');
assert.equal(events[0].payload, events[0].envelope.payload);
assert.deepEqual(events.map(event => event.block), [text, text]);
console.log('Upstream reconnect, CRLF framing, bounded byte counting, incomplete EOF and cancellation passed.');
