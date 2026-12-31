import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { createOpenCodeWatcherRuntime } = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/opencode/watcher.js')));
const gate = Promise.withResolvers();
const payload = { type: 'server.connected', id: 'one' };
const calls = [];
let event, status, waits = 0;
const runtime = createOpenCodeWatcherRuntime({
  waitForOpenCodePort: () => waits++ === 0 ? gate.promise : Promise.resolve(123),
  globalEventHub: {
    subscribeEvent(callback, options) {
      assert.deepEqual(options, { remotes: true });
      event = callback;
      return () => { calls.push('unsubscribe'); throw new Error('cleanup'); };
    },
    subscribeStatus(callback) { status = callback; return () => calls.push('status'); },
    start() {}, isConnected: () => true,
  },
  onWirePayload(data, options) {
    assert.equal(data, payload);
    calls.push(options.spaceId);
    if (options.spaceId === 'end') runtime.stop();
  },
  onPayload: (_data, options) => calls.push(options.nodeId),
  onConnect: () => calls.push('open'), onDisconnect: () => calls.push('closed'),
});
const first = runtime.start();
assert.equal(runtime.start(), first);
runtime.stop();
await first;
await runtime.start();
gate.resolve(123);
event({ payload: { payload }, spaceId: 'space', nodeId: 'node' });
status({ type: 'disconnect' });
event({ payload, spaceId: 'end' });
event({ payload });
status({ type: 'connect' });
assert.deepEqual(calls, ['open', 'space', 'node', 'closed', 'end', 'unsubscribe', 'status']);
const received = Promise.withResolvers();
const server = createServer((req, res) => {
  assert.equal(req.url, '/api/event');
  assert.equal(req.headers['x-fixture'], '1');
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write(`data: ${JSON.stringify({ payload })}\n\n`);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const direct = createOpenCodeWatcherRuntime({
  waitForOpenCodePort: async () => server.address().port,
  buildOpenCodeUrl: path => `http://127.0.0.1:${server.address().port}${path}`,
  getOpenCodeAuthHeaders: () => ({ 'x-fixture': '1' }),
  onPayload: (_data, options) => received.resolve(options),
});
try {
  await direct.start();
  assert.deepEqual(await received.promise, { spaceId: null, nodeId: null });
} finally {
  direct.stop();
  server.closeAllConnections();
  server.close();
}
console.log('watcher cancellation, remote scope, reentrant stop, cleanup and HTTP SSE passed');
