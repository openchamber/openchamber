import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/relay', `${name}.js`))
  : `@openchamber/web/server/lib/relay/${name}.js`);
const { WebSocketServer } = createRequire(path.resolve(process.argv[3], 'package.json'))('ws');
const { createTunnelHost, isAllowedRelayWebSocketPath } = await load('tunnel-host');
const { createTunnelFetch, createTunnelSocketOpener } = await load('tunnel-streams');
const { consumeRelayProof, hasRelayProvenance } = await load('provenance');
const { TunnelFrameType: f, createFragmentAssembler, decodeTunnelFrame, encodeJsonPayload, encodeTunnelFrame } = await load('tunnel-codec');
const server = createServer(async (req, res) => {
  consumeRelayProof(req);
  assert.ok(hasRelayProvenance(req));
  assert.equal(req.headers['x-openchamber-relay-connection'], 'local');
  assert.equal(req.headers['accept-encoding'], 'identity');
  const chunks = [];
  for await (const part of req) chunks.push(part);
  res.setHeader('content-type', 'text/plain');
  res.end(Buffer.concat(chunks));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const sockets = new WebSocketServer({ server });
sockets.on('connection', socket => socket.on('message', data => socket.send(data.toString())));
let id = 0;
const streams = new Map();
const lost = Promise.withResolvers();
const host = createTunnelHost({
  connectionId: 'local', getLocalPort: () => server.address().port, getBufferedAmount: () => 0,
  sendFrame(bytes) {
    const { frameType, streamId, payload } = decodeTunnelFrame(bytes);
    if (streamId === 77) lost.resolve(JSON.parse(Buffer.from(payload).toString()));
    else streams.get(streamId)?.handleFrame(frameType, payload);
  },
});
const wait = async () => ({ streams, dead: false, nextStreamId: () => ++id, assembler: createFragmentAssembler(),
  send: frame => { void host.handleFrame(frame); } });
try {
  assert.ok(isAllowedRelayWebSocketPath('/api/spaces/0123456789ab/terminal/ws'));
  assert.equal(isAllowedRelayWebSocketPath('/api/other'), false);
  const fetch = createTunnelFetch(wait);
  const rejected = await fetch('/other');
  assert.equal(rejected.status, 403);
  const lengths = [0, 2048, 530000];
  for (const size of lengths) {
    const body = 'a'.repeat(size);
    const response = await fetch('/api/echo', { method: 'post', body });
    assert.ok(await response.text() === body);
  }
  await host.handleFrame(encodeTunnelFrame(f.HttpRequest, 77, encodeJsonPayload({
    method: 'POST', path: '/api/echo', query: '', headers: {}, hasBody: true,
  })));
  await host.handleFrame(encodeTunnelFrame(f.StreamEnd, 77, new Uint8Array()));
  assert.equal((await lost.promise).reason, 'tunnel request body frames were lost');
  const socket = createTunnelSocketOpener(wait)('/api/event/ws', ['echo']);
  const answer = await new Promise((resolve, reject) => {
    socket.onopen = () => socket.send('test');
    socket.onmessage = event => resolve(event.data);
    socket.onerror = () => reject(new Error('ws error'));
  });
  assert.equal(answer, 'test');
  socket.close();
  assert.equal(host.streamCount, 0);
  console.log(JSON.stringify({ lengths, answer, rejected: await rejected.json() }));
} finally {
  host.close();
  for (const socket of sockets.clients) socket.terminate();
  sockets.close();
  server.close();
  server.closeAllConnections();
}
