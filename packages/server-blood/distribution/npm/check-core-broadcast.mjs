import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const lib = resolve(process.argv[2], 'build/server/lib');
const load = name => import(pathToFileURL(resolve(lib, name)));
const { createGlobalUiEventBroadcaster, createMessageStreamWsRuntime } = await load('event-stream/index.js');
const { markOwnOriginClient } = await load('upstreams/own-origin.js');
const own = {};
markOwnOriginClient(own);
const healthy = {};
const failed = {};
const calls = [];
const wsClients = new Set([{ readyState: 3 }]);
const broadcast = createGlobalUiEventBroadcaster({
  sseClients: new Set([own, failed, healthy]), wsClients,
  writeSseEvent(client, payload, text) {
    if (client === failed) throw new Error('dropped');
    calls.push([client, payload, text]);
  },
});
const payload = { type: 'notice' };
broadcast(payload, { remote: true });
assert.equal(calls.length, 1);
assert.equal(calls[0][0], healthy);
assert.equal(calls[0][1], payload);
assert.equal(calls[0][2], JSON.stringify(payload));
assert.equal(wsClients.size, 0);
const server = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write('data: {"id":"event","type":"session.idle","data":{"sessionID":"s"}}\n\n');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = `127.0.0.1:${server.address().port}`;
const runtime = createMessageStreamWsRuntime({
  server, wsClients, isRequestOriginAllowed: async () => true,
  rejectWebSocketUpgrade: socket => socket.destroy(),
  buildOpenCodeUrl: route => `http://${address}${route}`,
  getOpenCodeAuthHeaders: () => ({}), processForwardedEventPayload: () => {},
});
const open = async path => {
  const ws = new WebSocket(`ws://${address}/api/${path}`);
  const messages = [];
  const arrived = Promise.withResolvers();
  ws.addEventListener('message', event => {
    messages.push(...event.data.split('\n').map(line => JSON.parse(line)));
    if (messages.length >= 2) arrived.resolve();
  });
  ws.addEventListener('error', event => arrived.reject(event.error));
  await arrived.promise;
  assert.equal(messages[0].type, 'ready');
  assert.equal(messages[1].eventId, 'event');
  return { ws, messages };
};
const timeout = setTimeout(() => { throw new Error('WebSocket delivery timed out'); }, 8000);
try {
  const global = await open('global/event/ws?lines=1&scopedGaps=1&deltas=visible');
  const directory = await open('event/ws?directory=%2Frepo');
  assert.equal(directory.messages[1].directory, '/repo');
  assert.equal(global.messages[0].scope, 'global');
  const closed = once(directory.ws, 'close');
  runtime.rebindUpstream();
  assert.equal((await closed)[0].code, 1012);
  global.ws.close();
} finally {
  clearTimeout(timeout);
  await runtime.close();
  server.close();
  server.closeAllConnections();
}
assert.equal(server.listenerCount('upgrade'), 0);
assert.equal(wsClients.size, 0);
console.log('Real WebSocket upgrade, SSE broadcast isolation, line frames, rebind and shutdown passed.');
