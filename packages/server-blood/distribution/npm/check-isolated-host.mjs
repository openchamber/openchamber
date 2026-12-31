import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const { createSpaceDispatcher, classifySpacePath, isSpaceRequest } = await load('spaces/dispatcher');
const { createSpaceWebSocketForwarder, parseHandshakeAnswer } = await load('spaces/websocket');
const { mergeSessionLists, createSpaceSessionIndex } = await load('spaces/space-sessions');
const { createSpaceEventSources } = await load('spaces/space-events');
const { createSpaceArchive } = await load('spaces/space-archive');
const { createSpacesHost, readOrCreateOwner } = await load('spaces/host');
const { SPACES_ROUTE, registerSpaceRoutes, createSwitchController } = await load('spaces/routes');
const { createMemoryPlace } = await load('spaces/places/memory-place');
const { createSshConnections } = await load('spaces/places/ssh-connections');
const { SpaceError } = await load('spaces/errors');
const root = mkdtempSync(join(tmpdir(), 'openchamber-host-'));
const id = '123456789abc';
const servers = [];
const closers = [];
async function listen(server) {
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
try {
  const seen = [];
  let logins = 0;
  const event = { type: 'session.created', location: { directory: `/spaces/${id}/app` }, data: { sessionID: 'ses_inner' } };
  const inner = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk)).on('end', () => {
      const body = Buffer.concat(chunks).toString();
      if (req.url === '/auth/session') {
        assert.deepEqual(JSON.parse(body), { password: 'synthetic-token' });
        res.setHeader('set-cookie', `oc=${++logins}; Path=/; Max-Age=60`).end();
        return;
      }
      seen.push([req.method, req.url, req.headers.cookie, req.headers.authorization ?? null, body]);
      if (req.url === '/api/event') { res.writeHead(200, { 'content-type': 'text/event-stream' }).write(`data: ${JSON.stringify(event)}\n\n`); return; }
      if (req.url === '/api/expired' && req.headers.cookie === 'oc=1') { res.writeHead(401).end(); return; }
      res.setHeader('content-type', 'application/json').end('{"ok":"так"}');
    });
  });
  inner.on('upgrade', (req, socket) => {
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nX-Inner: hidden\r\n\r\nearly`);
    socket.pipe(socket);
  });
  const innerPort = await listen(inner);
  const connect = async () => net.connect(innerPort, '127.0.0.1');
  const logger = { warn() {}, info() {} };
  const dispatcher = createSpaceDispatcher({ logger, transport: { connect, readToken: async () => 'synthetic-token', listSpaceIds: async () => ({ ids: [id], failure: null }) } });
  closers.push(() => dispatcher.close());
  const outer = http.createServer((req, res) => {
    Object.assign(req, { originalUrl: req.url, path: new URL(req.url, 'http://x').pathname });
    Object.assign(res, { status(code) { res.statusCode = code; return res; }, json(value) { res.setHeader('content-type', 'application/json').end(JSON.stringify(value)); return res; } });
    dispatcher.middleware(req, res, () => res.end('host'));
  });
  const sockets = createSpaceWebSocketForwarder({ dispatcher, connect, logger, uiAuthController: null, isRequestOriginAllowed: async () => true });
  closers.push(() => sockets.close());
  outer.on('upgrade', sockets.upgradeHandler);
  const base = `http://127.0.0.1:${await listen(outer)}`;
  const ask = async (path, options) => { const response = await fetch(base + path, options); return [response.status, await response.text()]; };
  const answers = [];
  answers.push(await ask('/api/session'));
  answers.push(await ask(`/api/spaces/${id}/session?x=1`, { method: 'POST', body: 'дані', headers: { cookie: 'host=1', authorization: 'Bearer host' } }));
  assert.deepEqual(seen.at(-1), ['POST', '/api/session?x=1', 'oc=1', null, 'дані']);
  for (const path of [`/api/spaces/${id}/provider`, `/api/spaces/${id}/git/worktrees`, `/api/spaces/${id}/session?directory=/etc`, '/api/spaces/ffffffffffff/session']) answers.push(await ask(path));
  answers.push(await ask(`/api/spaces/${id}/expired`));
  assert.equal(logins, 2);
  const key = 'dGhlIHNhbXBsZSBub25jZQ==';
  const client = net.connect(Number(new URL(base).port), '127.0.0.1');
  client.write(`GET /api/spaces/${id}/terminal/ws HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\nping`);
  let data = Buffer.alloc(0);
  client.on('data', chunk => { data = Buffer.concat([data, chunk]); });
  while (!data.includes('earlyping')) await once(client, 'data');
  const upgrade = parseHandshakeAnswer(data);
  assert.equal(upgrade.headers['x-inner'], undefined);
  assert.equal(sockets.openSocketCount(id), 1);
  const closed = once(client, 'close');
  sockets.close();
  await closed;

  const index = createSpaceSessionIndex({ logger });
  const events = [];
  const arrived = new Promise(done => {
    const sources = createSpaceEventSources({ requestInside: dispatcher.requestInside, index, logger, now: () => 1, hub: { injectEvent(entry) { events.push(entry); if (entry.payload.type === event.type) done(); } } });
    closers.push(() => sources.close());
    sources.sync([id]);
  });
  await arrived;
  assert.equal(index.claimedBy('ses_inner'), id);
  const record = { id: 'ses_inner', location: { directory: `/spaces/${id}/app` } };
  const merged = mergeSessionLists({ data: [], keep: record }, [{ spaceId: id, records: [record], state: 'complete' }]);
  assert.equal(merged.data[0], record);
  assert.equal(merged.keep, record);

  const info = { id: 'ses_child', parentID: 'ses_parent', projectID: 'p', cost: 0, time: { created: 1, updated: 2 }, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } };
  const order = [];
  const options = { dataDir: root, logger, now: () => 5, hostOpenCode: { importChat: async chat => { order.push(chat.info.id); }, removeChat: async () => {} } };
  const archive = createSpaceArchive(options);
  const chats = [{ id: 'ses_child', title: 'Child' }, { id: 'ses_parent', title: 'Parent' }];
  const source = { listChats: async () => ({ chats, complete: true }), exportChat: async chat => ({ info: { ...info, id: chat, parentID: chat === 'ses_child' ? 'ses_parent' : undefined }, messages: [] }) };
  const saved = await archive.saveChats({ spaceId: id, name: 'Архів', projectDirectory: null, source, allowUnsaved: false });
  assert.deepEqual(order, ['ses_parent', 'ses_child']);
  assert.equal(createSpaceArchive(options).isArchivedChat('ses_child'), true);
  const refused = createSpaceArchive({ ...options, dataDir: join(root, 'none') });
  await assert.rejects(refused.saveChats({ spaceId: id, name: 'x', projectDirectory: null, allowUnsaved: false, source: { ...source, exportChat: async () => { throw new Error('lost'); } } }),
    error => error instanceof SpaceError && error.code === 'chats_not_saved' && error.details.failed === 2);
  assert.equal(existsSync(join(root, 'none', 'spaces', 'archive', `${id}.json`)), false);

  const owner = readOrCreateOwner(root);
  assert.equal(readFileSync(join(root, 'spaces', 'owner'), 'utf8'), `${owner}\n`);
  const host = createSpacesHost({ dataDir: root, place: createMemoryPlace(), logger, readHostCatalog: async () => ({ providers: [] }) });
  closers.push(() => host.close());
  const routes = new Map();
  const app = Object.fromEntries(['get', 'put', 'post', 'delete'].map(method => [method, (path, handler) => routes.set(`${method} ${path}`, handler)]));
  let current = host;
  const control = createSwitchController({ getHost: () => current, setHost: next => { current = next; }, buildHost: async () => host, startHost() {}, persist: async () => {} });
  registerSpaceRoutes(app, { getJourney: () => current?.journey ?? null, readSwitch: control.readSwitch, setSwitch: control.setSwitch, getArchive: () => archive });
  const call = (name, req = {}) => new Promise(done => {
    const res = { code: 200, status(code) { res.code = code; return res; }, json: body => done([res.code, body]) };
    routes.get(name)({ params: {}, ...req }, res);
  });
  const views = [await call(`get ${SPACES_ROUTE}`), await call(`post ${SPACES_ROUTE}`, { body: { projectDirectory: '/nowhere', name: 'x' } }),
    await call(`post ${SPACES_ROUTE}/:id/start`, { params: { id: 'bad' } }), await call(`put ${SPACES_ROUTE}/idle-stop`, { body: { enabled: true, hours: 0 } }),
    await call(`put ${SPACES_ROUTE}/switch`, { body: { enabled: false } }), await call(`get ${SPACES_ROUTE}`)];
  const ssh = createSshConnections({ dockerHost: 'ssh://user@host.invalid:22', directory: join(root, 'ssh'), environment: { PATH: '' } });
  assert.equal((await ssh.lease(null)).path, null);
  ssh.close();
  console.log(JSON.stringify([answers, upgrade.headers, events, merged.spaces, saved, archive.listArchives().map(entry => [entry.name, entry.archivedAt]), views,
    [...routes.keys()], ['/api/providerx', '/api/session/a/move', '/API/THEMES/x'].map(classifySpacePath), isSpaceRequest({ url: `/api/fs?directory=/spaces/${id}/a`, headers: {} })]));
} finally {
  for (const close of closers.reverse()) close();
  for (const server of servers) { server.closeAllConnections(); server.close(); }
  rmSync(root, { recursive: true, force: true });
}
