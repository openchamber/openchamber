import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib/event-stream');
const load = name => import(pathToFileURL(resolve(root, `${name}.js`)));
const { acceptDirectoryMessageStreamWsConnection } = await load('directory-ws-bridge');
const { createGlobalMessageStreamWsBridge } = await load('global-ws-bridge');
const { createGlobalMessageStreamHub } = await load('global-hub');
class Socket extends EventEmitter {
  readyState = 1;
  frames = [];
  send(text) {
    this.frames.push(JSON.parse(text));
    this.emit('sent');
  }
  close(...args) {
    this.readyState = 3;
    this.emit('close', ...args);
  }
}
const server = createServer((req, res) => {
  const directory = new URL(req.url, 'http://localhost').searchParams.get('directory');
  if (directory === 'fail') return res.writeHead(503).end();
  if (directory) assert.equal(req.headers['last-event-id'], 'previous');
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write('data: {"type":"session.idle","id":"evt","data":{"sessionID":"s"}}\n\n');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let health = 0;
const options = {
  wsClients: new Set(), heartbeatIntervalMs: 30000,
  buildOpenCodeUrl: route => `http://127.0.0.1:${server.address().port}${route}`,
  getOpenCodeAuthHeaders: () => ({}), triggerHealthCheck: () => health++,
  processForwardedEventPayload: (payload, emit) => emit({ type: 'synthetic', id: payload.id }),
};
const hub = createGlobalMessageStreamHub(options);
const bridge = createGlobalMessageStreamWsBridge({ ...options, globalHub: hub, ownsGlobalHub: true });
const directory = new Socket();
const global = new Socket();
const second = new Socket();
const bad = new Socket();
try {
  acceptDirectoryMessageStreamWsConnection({ ...options, socket: directory, requestedDirectory: '/repo', requestedLastEventId: 'previous' });
  bridge.accept(global, { heldDeltas: { reasoningLive: false } });
  global.emit('message', Buffer.from('{"type":"reasoning","live":true}'));
  for (const socket of [directory, global]) {
    while (socket.frames.length < 3) await once(socket, 'sent', { signal: AbortSignal.timeout(4000) });
    assert.deepEqual(socket.frames.map(entry => entry.type), ['ready', 'event', 'event']);
    assert.equal(socket.frames[1].eventId, 'evt');
    assert.equal(socket.frames[2].payload.type, 'synthetic');
    assert.equal(socket.frames[2].directory, 'global');
  }
  assert.equal(directory.frames[1].directory, '/repo');
  bridge.accept(second, { requestedLastEventId: 'evt' });
  assert.deepEqual(second.frames, [{ type: 'ready', scope: 'global', replayed: true }]);
  assert(options.wsClients.has(second));
  second.close();
  assert(!options.wsClients.has(second));
  assert(hub.isConnected());
  acceptDirectoryMessageStreamWsConnection({ ...options, socket: bad, requestedDirectory: 'fail', requestedLastEventId: '' });
  assert.deepEqual(await once(bad, 'close'), [1011, 'OpenCode event stream unavailable']);
  assert.deepEqual(bad.frames, [{ type: 'error', message: 'OpenCode event stream unavailable (503)' }]);
  assert.equal(health, 1);
} finally {
  for (const socket of [directory, global, second, bad]) if (socket.readyState === 1) socket.close();
  bridge.close();
  server.close();
  server.closeAllConnections();
}
assert.equal(options.wsClients.size, 0);
console.log('Loopback SSE to global and directory sockets, held frames, resume, health and disconnect passed.');
