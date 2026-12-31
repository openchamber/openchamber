import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';

const client = process.argv.includes('--client') ? await import('../ui/src/lib/relay/held-deltas.ts') : null;
const wss = process.argv.includes('--relay-wss');
const root = mkdtempSync('/tmp/opencode/oc-events-');
const token = randomUUID();
const password = randomUUID();
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const auth = `Basic ${randomUUID()}`;
const calls = [];
const streams = [];
const snapshots = [];
const parents = [];
const parentRead = Promise.withResolvers();
const upstream = createServer((req, res) => {
  assert.ok(req.headers.authorization === auth, 'Unexpected upstream authorization');
  assert.ok(req.headers.cookie === undefined, 'Cookie forwarded upstream');
  assert.equal(decodeURIComponent(req.headers['x-opencode-directory']), root);
  if (req.url === '/api/model') return res.end('{"data":[]}');
  if (req.url === '/api/session/visible' || req.url === '/api/session/child' || (wss && req.url === '/api/session/newer')) {
    const id = req.url.split('/').at(-1);
    parents.push(id);
    const answer = () => res.end(JSON.stringify({ data: { id, directory: root, parentID: id === 'child' ? 'visible' : undefined } }));
    if (id === 'visible') return parentRead.resolve(answer);
    return answer();
  }
  if (req.url === '/api/session/active') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    snapshots.push(res);
    upstream.emit('snapshot');
    return;
  }
  calls.push(req.url);
  if (req.url === '/api/session') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ data: [{ id: 'hidden', metadata: { hidden: true } }] }));
  }
  assert.equal(req.url, '/api/event');
  assert.equal(req.headers['x-openchamber-relay-connection'], undefined);
  assert.equal(req.headers['x-openchamber-deltas'], undefined);
  streams.push(res);
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.write(': connected\r\n\r\n');
  upstream.emit('feed');
});
upstream.listen(0, '127.0.0.1');
await once(upstream, 'listening');
const serverID = randomBytes(32).toString('base64url');
const startHost = () => spawn(process.argv[2], wss ? ['--port', '23456'] : [], { env: {
  OPENCHAMBER_LOCAL_SERVER_ID: wss ? serverID : undefined,
  HOME: root, PATH: '/usr/bin:/bin', OPENCHAMBER_LOCAL_DIRECTORY: root,
  OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_UI_PASSWORD: password,
  OPENCHAMBER_LOCAL_DIST: process.env.OC_UI_DIST ?? '',
  OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1',
  OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.address().port), OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth,
} });
let child = startHost();
let exit = once(child, 'exit');
const sockets = [];
const timeout = setTimeout(() => { console.error('Event timeout:', calls); child.kill('SIGTERM'); }, wss ? 30000 : 9000);
try {
  const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
  assert.ok(base);
  const path = `${base}/api/global/event/ws`;
  assert.equal((await fetch(path)).status, 401);
  assert.deepEqual(calls, []);
  function subscribe(cursor = '', credentials = { authorization: `Bearer ${token}` }, relay = false) {
    const request = `/api/global/event/ws?scopedGaps=1&heartbeat=15000&lastEventId=${encodeURIComponent(cursor)}`;
    const open = target => new WebSocket(`${base.replace('http:', 'ws:')}${target}`,
      { headers: { ...credentials, origin: base } });
    const ws = relay && client ? client.openRelaySocket(request, open)
      : open(request + (relay ? '&lines=1&deltas=visible&reasoning=held' : ''));
    sockets.push(ws);
    const frames = [];
    const wait = [];
    ws.onmessage = event => {
      for (const line of relay && !client ? event.data.split('\n') : [event.data]) {
        const frame = JSON.parse(line);
        if (wait.length) wait.shift().resolve(frame);
        else frames.push(frame);
      }
    };
    ws.onclose = () => { for (const w of wait) w.reject(new Error('Socket closed')); };
    return () => frames.length ? frames.shift() : new Promise((resolve, reject) => wait.push({ resolve, reject }));
  }
  const feed = once(upstream, 'feed');
  const next = subscribe();
  const ready = await next();
  assert.equal(ready.type, 'ready');
  await feed;
  const firstTodos = (await next()).payload;
  assert.equal(firstTodos.type, 'openchamber:session-todos');
  assert.equal(firstTodos.properties.sessionId ?? null, null);
  const send = (id, sessionID = 'visible', directory = root) => {
    const payload = { id, type: 'session.execution.started', data: { sessionID }, created: 123 };
    const text = `data: ${JSON.stringify({ directory, payload })}\r\n\r\n`;
    streams.at(-1).write(text.slice(0, -1));
    streams.at(-1).write(text.slice(-1));
  };
  send('secret', 'hidden');
  send('foreign', 'other', '/outside');
  send('one');
  assert.equal((await next()).eventId, 'one');
  send('two');
  assert.equal((await next()).eventId, 'two');
  const replay = subscribe('one');
  assert.equal((await replay()).replayed, true);
  assert.equal((await replay()).eventId, 'two');
  sockets[1].close();
  await once(sockets[1], 'close');
  send('still-live');
  assert.equal((await next()).eventId, 'still-live');
  assert.equal(streams.length, 1);
  assert.equal((await subscribe('unknown')()).replayReset, true);
  const reconnect = once(upstream, 'feed');
  const automatic = once(upstream, 'snapshot');
  streams[0].end();
  const reset = await next();
  assert.equal(reset.type, 'ready');
  assert.notEqual(reset.cursor, ready.cursor);
  await reconnect;
  const refreshed = (await next()).payload;
  assert.equal(refreshed.type, firstTodos.type);
  assert.ok(refreshed.properties.revision > firstTodos.properties.revision);
  send('three');
  assert.equal((await next()).eventId, 'three');
  assert.equal((await subscribe('two')()).replayReset, true);
  await automatic;
  assert.equal(snapshots.length, 1);
  send('in-flight');
  assert.equal((await next()).eventId, 'in-flight');
  snapshots.shift().end('{"data":{}}');
  const get = async name => (await fetch(`${base}/api/${name}`, { headers: { authorization: `Bearer ${token}` } })).json();
  const status = async () => (await get('sessions/status')).sessions;
  assert.deepEqual(await get('session-activity'), { visible: { type: 'busy' } });
  const live = await get('sessions/snapshot');
  assert.deepEqual(live.statusSessions, await status());
  assert.ok(Number.isSafeInteger(live.serverTime));
  assert.deepEqual(Object.keys(live).sort(), ['serverTime', 'statusSessions']);
  assert.equal((await status()).visible.turnStartedAt, 123);
  const slots = get('openchamber/node/status');
  const finishParent = await Promise.race([parentRead.promise, slots.then(() => assert.fail('Missing session parent read'))]);
  send('child-start', 'child');
  assert.equal((await next()).eventId, 'child-start');
  finishParent();
  assert.equal((await slots).slots.busy, 1);
  assert.deepEqual(parents, ['visible', 'child']);
  const started = once(upstream, 'snapshot');
  const pending = get('session/active');
  await started;
  send('four', 'newer');
  assert.equal((await next()).eventId, 'four');
  snapshots.shift().end('{"data":{}}');
  await pending;
  assert.equal((await status()).newer.status, 'busy');
  assert.equal(snapshots.length, 0);
  assert.equal((await status()).visible.status, 'idle');
  const partial = once(upstream, 'snapshot');
  const incomplete = get('session/active');
  await partial;
  snapshots.shift().end('{"data":{},"complete":false}');
  await incomplete;
  assert.equal((await status()).newer.status, 'busy');
  assert.deepEqual(calls, ['/api/session', '/api/event', '/api/session', '/api/event']);
  writeFileSync(`${profile}/settings.json`, JSON.stringify({ agentMemoryToolEnabled: true }), { mode: 0o600 });
  const projectId = `path_${Buffer.from(root).toString('base64url')}`;
  for (const properties of [{ scope: 'global' }, { scope: 'project', projectId }]) {
    const dir = properties.projectId ? `${profile}/projects/${projectId}` : profile;
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/memory.json`, JSON.stringify({ version: 1, entries: [
      { id: 'item', title: 'fixture', body: 'private', type: 'fact', createdAt: 1, updatedAt: 2 },
    ] }), { mode: 0o600 });
    const changed = await fetch(`${base}/api/agent-memory/item?${new URLSearchParams(properties)}`, {
      method: 'DELETE', headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(changed.status, 200);
    assert.deepEqual((await next()).payload, { type: 'openchamber:agent-memory-changed', properties });
  }
  if (process.env.OC_UI_DIST) {
    const headers = { origin: base, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
    const login = await fetch(`${base}/auth/session`, { method: 'POST', headers, body: JSON.stringify({ password }) });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const browser = subscribe('', { cookie });
    assert.equal((await browser()).type, 'ready');
    send('before-logout');
    assert.equal((await browser()).eventId, 'before-logout');
    assert.equal((await next()).eventId, 'before-logout');
    const client = sockets.at(-1);
    const closed = once(client, 'close');
    let leaked = 0;
    client.addEventListener('message', () => leaked++);
    const reset = await fetch(`${base}/auth/logout`, { method: 'POST', headers: { ...headers, cookie } });
    assert.equal(reset.status, 200);
    send('after-logout');
    assert.equal((await next()).eventId, 'after-logout');
    await closed;
    assert.equal(leaked, 0);
    assert.equal(streams.length, 2);
    console.log('Logout: post-revocation event received only by the bearer on the same upstream');
  }
  if (process.argv.includes('--relay') || process.argv.includes('--relay-recover')) {
    const held = subscribe('', undefined, true);
    const reader = sockets.at(-1);
    assert.equal((await held()).type, 'ready');
    const reasoning = fragments => streams.at(-1).write(fragments.map(delta => {
      const payload = { id: `evt_${delta}`, type: 'session.reasoning.delta',
        data: { sessionID: 'visible', assistantMessageID: 'msg_1', delta } };
      return `data: ${JSON.stringify({ directory: root, payload })}\n\n`;
    }).join(''));
    const fragments = ['a', 'b', 'c'];
    reasoning(fragments);
    for (const fragment of fragments) assert.equal((await next()).payload.data.delta, fragment);
    assert.equal((await held()).eventId, 'evt_a');
    const release = client?.readLiveReasoning();
    if (!client) reader.send(JSON.stringify({ type: 'reasoning', live: true }));
    const merged = await held();
    assert.equal(merged.eventId, 'evt_c');
    assert.equal(merged.payload.data.delta, 'bc');
    release?.();
    if (process.argv.includes('--relay-recover')) {
      assert.ok(client);
      reasoning(['d', 'e']);
      for (const fragment of ['d', 'e']) assert.equal((await next()).payload.data.delta, fragment);
      reader.close();
      const resumed = subscribe(merged.eventId, undefined, true);
      assert.equal((await resumed()).replayed, true);
      for (const fragment of ['d', 'e']) assert.equal((await resumed()).payload.data.delta, fragment);
      reasoning(['f', 'g', 'h']);
      for (const fragment of ['f', 'g', 'h']) assert.equal((await next()).payload.data.delta, fragment);
      assert.equal((await resumed()).eventId, 'evt_f');
      const stop = client.readLiveReasoning();
      const tail = await resumed();
      stop();
      assert.equal(tail.eventId, 'evt_h');
      assert.equal(tail.payload.data.delta, 'gh');
      console.log('WS live to held: disconnect after evt_c, replay d,e, live again f,gh.');
    }
  }
  if (process.argv.includes('--relay')) {
    const fragments = ['a', 'b', 'c'];
    const history = subscribe('evt_a', undefined, true);
    assert.equal((await history()).replayed, true);
    for (const fragment of ['b', 'c']) assert.equal((await history()).payload.data.delta, fragment);
    const block = delta => `data: ${JSON.stringify({ type: 'session.reasoning.delta',
      data: { sessionID: 'visible', assistantMessageID: 'msg_1', delta } })}\n\n`;
    for (const mode of ['visible', 'unknown']) {
      const opening = once(upstream, 'feed');
      const headers = new Headers({ authorization: `Bearer ${token}` });
      if (client && mode === 'visible') client.askForHeldDeltas('/api/event', headers);
      else headers.set('x-openchamber-deltas', mode);
      const response = fetch(`${base}/api/event`, { headers });
      await Promise.race([opening, response.then(res => assert.equal(res.status, 200))]);
      await opening;
      streams.at(-1).end(fragments.map(block).join(''));
      const sse = await response;
      assert.equal(sse.status, 200);
      const expected = mode === 'visible' ? ['a', 'bc'] : fragments;
      assert.equal(await sse.text(), `: connected\r\n\r\n${expected.map(block).join('')}`);
    }
    console.log('Relay: live control, merged cursor, original replay, legacy subscriber and held SSE');
  }
  if (wss) await checkRelay(base, process.argv.at(-1));
  console.log('Events: bearer, hidden, directory, replay, stale cursor, reconnect, single subscriber close, late and partial snapshots');
} finally {
  clearTimeout(timeout);
  for (const socket of sockets) socket.close();
  child.kill('SIGTERM');
  await exit;
  upstream.closeAllConnections();
  upstream.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true });
}

async function checkRelay(base, cert) {
  const { createRelayTunnelClient } = await import('../ui/src/lib/relay/tunnel-client.ts');
  const { buildPairingConnectionPayload, encodePairingConnectionPayload } = await import('../ui/src/lib/connectionPayload.ts');
  let control;
  let disconnected = false;
  const clients = new Map();
  const relay = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    tls: { key: Bun.file(`${cert}/key`), cert: Bun.file(`${cert}/cert`) },
    fetch(request, server) {
      const params = new URL(request.url).searchParams;
      const role = params.get('role');
      if (role !== 'client') assert.ok(params.get('sig'));
      const id = role === 'client' ? randomUUID() : params.get('connectionId');
      if (!server.upgrade(request, { data: { id, role, device: params.get('fixture'), queue: [] } })) return new Response(null, { status: 400 });
    },
    websocket: {
      open(ws) {
        const { role, id } = ws.data;
        if (role === 'host-control') { control = ws; return; }
        if (role === 'client') {
          if (disconnected) return ws.close();
          clients.set(id, ws);
          control.send(JSON.stringify({ type: 'connected', connectionId: id }));
          return;
        }
        const peer = clients.get(id);
        if (!peer) return ws.close();
        ws.data.peer = peer;
        peer.data.peer = ws;
        for (const data of peer.data.queue.splice(0)) ws.send(data);
      },
      message(ws, data) {
        if (ws.data.peer) ws.data.peer.send(data);
        else ws.data.queue.push(data);
      },
      close(ws) {
        if (ws.data.role === 'client') {
          clients.delete(ws.data.id);
          control?.send(JSON.stringify({ type: 'disconnected', connectionId: ws.data.id }));
        }
        ws.data.peer?.close();
      },
    },
  });
  const owner = async (path, method = 'GET', body) => {
    const reply = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body) });
    assert.ok(reply.ok, `${path}: ${reply.status}`);
    return reply.json();
  };
  const tunnels = [];
  try {
    const relayUrl = `wss://127.0.0.1:${relay.port}/ws`;
    await owner('/api/openchamber/relay/enable', 'POST', { relayUrl });
    const connected = async () => {
      for (let i = 0; i < 80; i++) {
        const status = await owner('/api/openchamber/relay/status');
        if (status.state === 'connected') return status;
        await Bun.sleep(50);
      }
      assert.fail('Relay host did not reconnect');
    };
    const status = await connected();
    const invite = async includeRelay => owner('/api/client-auth/pairing/sessions', 'POST',
      { allowedClientKinds: ['mobile'], includeRelay, includeDirect: !includeRelay });
    const pair = async device => {
      const { server, pairing } = await invite(true);
      const [candidate] = server.candidates;
      assert.equal(candidate.relayUrl, relayUrl);
      assert.equal(candidate.serverId, status.serverId);
      const tunnel = createRelayTunnelClient({ ...candidate, relayUrl: `${relayUrl}?fixture=${device}` });
      tunnels.push(tunnel);
      const redeem = p => tunnel.fetch('/api/client-auth/pairing/redeem', { method: 'POST',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pairingId: p.id, secret: p.secret, clientKind: 'mobile' }) });
      assert.equal((await redeem((await invite(false)).pairing)).status, 400);
      const reply = await redeem(pairing);
      assert.equal(reply.status, 200);
      const grant = await reply.json();
      assert.ok(grant.client.usesRelay && !grant.client.localOnly);
      return { tunnel, grant };
    };
    const first = await pair('first');
    const second = await pair('second');
    const hubRoot = mkdtempSync('/tmp/opencode/oc-events-hub-');
    const hubProfile = mkdtempSync('/tmp/opencode/oc-profile-');
    const hubToken = randomUUID();
    const start = () => spawn(process.argv[2], [], { env: {
      HOME: hubRoot, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: hubRoot, OPENCHAMBER_LOCAL_PROFILE: hubProfile,
      OPENCHAMBER_LOCAL_TOKEN: hubToken, OPENCHAMBER_LOCAL_SERVER_ID: hubID,
      OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.address().port),
      OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth,
    } });
    const hubID = randomBytes(32).toString('base64url');
    let hub = start();
    const address = async child => {
      const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
      const origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
      assert.ok(origin);
      return origin;
    };
    const stop = async child => {
      const done = once(child, 'exit');
      child.kill('SIGTERM');
      await done;
    };
    try {
      let hubBase = await address(hub);
      const machine = async (suffix, method = 'POST', body) => {
        const reply = await fetch(`${hubBase}/api/openchamber/nodes${suffix}`, { method,
          headers: { authorization: `Bearer ${hubToken}`, 'content-type': 'application/json' },
          body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
        assert.ok(reply.ok, `hub ${method} ${suffix}: ${reply.status}`);
        return reply.json();
      };
      const linkHub = async () => {
        const { server, pairing } = await owner('/api/client-auth/pairing/sessions', 'POST',
          { allowedClientKinds: ['hub'], includeRelay: true, includeDirect: false });
        const payload = buildPairingConnectionPayload({ pairingId: pairing.id, secret: pairing.secret, fingerprint: pairing.fingerprint,
          label: server.label, serverId: server.serverId, expiresAt: pairing.expiresAt, candidates: server.candidates });
        const { node } = await machine('', 'POST', { method: 'pairing',
          link: `${encodePairingConnectionPayload(payload)}&computer=1` });
        return { node, server };
      };
      const { node, server } = await linkHub();
      assert.equal(node.reach, 'online');
      assert.equal(node.route, 'relay');
      const tunnel = createRelayTunnelClient(server.candidates[0]);
      tunnels.push(tunnel);
      const credential = JSON.parse(readFileSync(`${hubProfile}/nodes/credentials.json`, 'utf8'))[node.id].token;
      const viaRelay = (path, method = 'GET', bearer = credential) => tunnel.fetch(path, {
        method, headers: { authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(6000),
      });
      const list = '/api/client-auth/clients';
      const registration = await viaRelay(list);
      assert.equal(registration.status, 200);
      const rows = (await registration.json()).clients;
      assert.equal(rows.length, 1);
      assert.equal(rows[0].clientKind, 'hub');
      assert.equal((await viaRelay(`${list}/${first.grant.client.id}`, 'DELETE')).status, 403);
      assert.equal((await viaRelay(list, 'GET', first.grant.clientToken)).status, 403);
      assert.equal((await viaRelay('/api/event')).status, 403);
      assert.equal((await viaRelay('/api/openchamber/node/status?extra=1')).status, 403);
      assert.equal((await viaRelay('/api/openchamber/nodes')).status, 403);
      const direct = (await invite(false)).pairing;
      const device = await owner('/api/client-auth/pairing/redeem', 'POST',
        { pairingId: direct.id, secret: direct.secret, clientKind: 'mobile' });
      assert.equal((await viaRelay('/api/event', 'GET', device.clientToken)).status, 403);
      const retry = async () => (await machine(`/${node.id}/retry`)).node;
      disconnected = true;
      assert.equal((await retry()).reach, 'unreachable');
      disconnected = false;
      assert.equal((await retry()).reach, 'online');
      await stop(hub);
      hub = start();
      hubBase = await address(hub);
      let restored = (await machine('', 'GET')).nodes[0];
      for (let i = 0; i < 80 && restored.reach === 'checking'; i++) {
        await Bun.sleep(50);
        restored = (await machine('', 'GET')).nodes[0];
      }
      assert.equal(restored.route, 'relay');
      assert.equal(restored.reach, 'online');
      child.kill('SIGTERM');
      await exit;
      child = startHost();
      exit = once(child, 'exit');
      assert.equal(await address(child), base);
      assert.equal((await connected()).serverId, status.serverId);
      assert.equal((await retry()).reach, 'online');
      assert.deepEqual(await machine(`/${node.id}`, 'DELETE'), { removed: true, revoked: true });
      const remote = await owner('/api/client-auth/clients');
      assert.ok(remote.clients.find(row => row.id === rows[0].id)?.revokedAt);
      assert.equal((await viaRelay(list)).status, 403);
      tunnel.close();
      const renewed = await linkHub();
      const active = (await owner(list)).clients.filter(row => row.clientKind === 'hub' && !row.revokedAt);
      assert.equal(active.length, 1);
      await owner(`${list}/${active[0].id}`, 'DELETE');
      assert.equal((await machine(`/${renewed.node.id}/retry`)).node.reach, 'refused');
      assert.deepEqual(await machine(`/${renewed.node.id}`, 'DELETE'), { removed: true, revoked: false });
      console.log('WSS: isolated Blood hub, scoped access, disconnect, forced retry, both peers restarted and revocation from either side');
    } finally {
      if (hub.exitCode === null && hub.signalCode === null) await stop(hub);
      rmSync(hubRoot, { recursive: true, force: true });
      rmSync(hubProfile, { recursive: true, force: true });
    }
    const subscribe = async ({ tunnel, grant }, cursor, expected = 200) => {
      const headers = { authorization: `Bearer ${grant.clientToken}`, 'last-event-id': cursor };
      const opening = expected === 200 ? once(upstream, 'feed') : null;
      const reply = await tunnel.fetch('/api/event', { headers, signal: AbortSignal.timeout(6000) });
      assert.equal(reply.status, expected);
      if (expected !== 200) return;
      await opening;
      const source = streams.at(-1);
      assert.equal(source.req.headers['last-event-id'], cursor);
      return { source, reader: reply.body.getReader() };
    };
    const receive = async ({ source, reader }, id) => {
      source.write(`id: ${id}\ndata: {"type":"fixture"}\n\n`);
      let text = '';
      while (!text.includes(`id: ${id}\n`)) {
        const { value, done } = await reader.read();
        assert.ok(!done);
        text += new TextDecoder().decode(value);
      }
    };
    const a = await subscribe(first, 'evt_1');
    const b = await subscribe(second, 'evt_1');
    const parallel = await subscribe(first, 'evt_parallel');
    assert.equal((await owner('/api/openchamber/relay/status')).connectedClients, 2);
    await receive(parallel, 'evt_side');
    const ended = once(parallel.source, 'close');
    await parallel.reader.cancel();
    await ended;
    await receive(a, 'evt_2');
    await receive(b, 'evt_2');
    const [socket] = [...clients.values()].filter(ws => ws.data.device === 'first');
    socket.terminate();
    await a.reader.read().catch(() => undefined);
    const resumed = await subscribe(first, 'evt_2');
    await receive(resumed, 'evt_3');
    await owner(`/api/client-auth/clients/${first.grant.client.id}`, 'DELETE');
    assert.ok((await resumed.reader.read().catch(() => ({ done: true }))).done);
    await subscribe(first, 'evt_3', 403);
    await receive(b, 'evt_3');
    await owner(`/api/client-auth/clients/${second.grant.client.id}`, 'DELETE');
    console.log('WSS: two encrypted UI clients, three streams, isolated abort, relay-only redemption, disconnect, cursor recovery, revocation and surviving stream');
  } finally {
    for (const tunnel of tunnels) tunnel.close();
    await relay.stop(true);
  }
}
