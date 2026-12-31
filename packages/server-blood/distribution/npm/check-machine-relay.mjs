import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const { WebSocketServer } = createRequire(resolve(reference, 'server.js'))('ws');
const load = path => import(pathToFileURL(path));
const upstream = name => resolve(reference, 'lib', `${name}.js`);
const { exportPublicKeyJwk, generateEcdhKeyPair } = await load(upstream('relay/e2ee'));
const { startRelayHost } = await load(upstream('relay/host-client'));

async function broker() {
  const relay = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await once(relay, 'listening');
  const clients = new Map();
  let control, count = 0;
  relay.on('connection', (socket, req) => {
    const query = new URL(req.url, 'http://local').searchParams;
    if (query.get('role') === 'host-control') {
      control = socket;
      socket.send(JSON.stringify({ type: 'sync', connectionIds: [...clients.keys()] }));
      return;
    }
    if (query.get('role') === 'client') {
      const id = `client-${++count}`;
      const entry = { socket, queue: [] };
      clients.set(id, entry);
      socket.on('message', (data, binary) => { if (entry.host) entry.host.send(data, { binary }); else entry.queue.push([data, binary]); });
      socket.on('close', () => { clients.delete(id); entry.host?.send(JSON.stringify({ type: 'relay-retire', code: 1001, reason: 'gone' })); });
      control?.send(JSON.stringify({ type: 'connected', connectionId: id }));
      return;
    }
    const entry = clients.get(query.get('connectionId'));
    if (!entry) return socket.close(1001);
    entry.host = socket;
    for (const [data, binary] of entry.queue.splice(0)) socket.send(data, { binary });
    socket.on('message', (data, binary) => entry.socket.send(data, { binary }));
  });
  return relay;
}
const text = async stream => { let all = ''; for await (const chunk of stream) all += chunk; return all; };

async function exercise(file) {
  const { createRelayTunnels, relayAllowedByPolicy } = await load(file('nodes/routes/relay'));
  const trace = [];
  const app = http.createServer(async (req, res) => {
    const body = await text(req);
    if (req.url === '/api/hang') return;
    trace.push([req.method, req.url, req.headers['x-openchamber-deltas'] ?? null, req.headers['x-many'] ?? null, body]);
    if (req.url === '/auth/url-token') return res.writeHead(200, { 'content-type': 'application/json' }).end('{"token":"a b"}');
    res.writeHead(201, { 'set-cookie': ['a=1', 'b=2'], 'x-own': 'yes' });
    res.write('при');
    setTimeout(() => res.end('віт'), 20);
  });
  const sockets = new WebSocketServer({ server: app });
  sockets.on('connection', (socket, req) => {
    trace.push(['socket', req.url]);
    socket.on('message', (data, binary) => socket.send(data, { binary }));
  });
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const relay = await broker();
  const relayUrl = `ws://127.0.0.1:${relay.address().port}/ws`;
  const keys = await generateEcdhKeyPair();
  const serverId = 'fixture';
  const quiet = () => undefined;
  const relayHost = startRelayHost({
    relayUrl, localPort: app.address().port, logger: { info: quiet, warn: quiet, error: quiet, log: quiet },
    identity: { serverId, hostEncPrivateKey: keys.privateKey, signRelayAuth: () => ({ ts: 0, sig: '', pk: '' }) },
  });
  const route = { kind: 'relay', relayUrl, serverId, hostEncPubJwk: await exportPublicKeyJwk(keys.publicKey) };
  let allowed = true, dials = 0;
  const tunnels = createRelayTunnels({ appVersion: '1', platform: 'test', allowsRelay: () => allowed, beforeDial: async () => { dials++; } });
  try {
    const link = tunnels.connection(route);
    const answer = await link.request({ method: 'POST', path: '/api/echo', body: Readable.from(['one', 'two']), headers: { 'X-Many': ['a', 'b'], Host: 'x' }, timeoutMs: 8000 });
    assert.equal(answer.status, 201);
    trace.push([answer.status, answer.headers['set-cookie'], answer.headers['x-own'], await text(answer.body)]);
    const events = await link.request({ path: '/api/event?x=1', timeoutMs: 8000 });
    await text(events.body);
    await assert.rejects(link.request({ path: '/api/hang', timeoutMs: 100 }), error => { trace.push([error.code, error.message]); return true; });
    const socket = await link.openSocket({ pathWithQuery: '/api/terminal/ws?x=1', protocols: [], headers: { authorization: 'Bearer x' } });
    const echoed = new Promise(done => { socket.onMessage(done); });
    await socket.send({ data: Buffer.from([1, 2]), binary: true });
    const { data, binary } = await echoed;
    trace.push([[...Buffer.from(data)], binary]);
    socket.close(1000, 'done');
    allowed = false;
    await assert.rejects(link.request({ path: '/api/echo' }), { code: 'relay_not_allowed' });
    allowed = true;
    tunnels.close();
    await assert.rejects(link.request({ path: '/api/echo' }), { code: 'node_unreachable' });
    assert.equal(relayAllowedByPolicy(relayUrl), true);
    trace.push(['dials', dials]);
  } finally {
    tunnels.close();
    await (relayHost.stop ?? relayHost.close)?.call(relayHost);
    for (const socket of [...relay.clients, ...sockets.clients]) socket.terminate();
    relay.close(); sockets.close(); app.close(); app.closeAllConnections();
  }

  let clock = 0, status;
  const actions = [];
  const parked = createRelayTunnels({ appVersion: '1', platform: 'test', now: () => clock, terminalHoldMs: 100, idleMs: 5, allowsRelay: () => true,
    createClient: () => ({
      subscribeStatus(listener) { status = listener; return () => undefined; }, getStatus: () => ({ state: 'error', closeCode: 4029 }),
      retry: () => actions.push('retry'), close: () => actions.push('close'), openWebSocket: () => assert.fail('unused'),
      fetch: async () => { throw new Error('offline'); },
    }) });
  const ask = () => assert.rejects(parked.connection(route).request({ path: '/' }), error => { actions.push(error.message, error.details); return true; });
  await ask();
  status({ state: 'error', terminal: true });
  clock = 99; await ask();
  clock = 100; await ask();
  status({ state: 'error', terminal: true });
  parked.wake(route); parked.wake(route);
  await new Promise(done => { setTimeout(done, 40); });
  assert.deepEqual(actions.filter(item => item === 'retry' || item === 'close'), ['retry', 'retry', 'close']);
  return { trace, actions };
}
const own = await exercise(name => require.resolve(`@openchamber/web/server/lib/${name}.js`));
assert.deepEqual(own, await exercise(upstream));
console.log('Relay requests, streams, cookies, sockets, deadlines, policy and reconnect holds match');
process.exit();
