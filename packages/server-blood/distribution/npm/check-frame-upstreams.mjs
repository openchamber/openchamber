import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import { join, resolve } from 'node:path';
import { PassThrough, Readable, Transform } from 'node:stream';
import { pathToFileURL } from 'node:url';

const server = resolve(process.argv[2]);
const express = createRequire(resolve(process.argv[3] ?? server, 'index.js'))('express');
const load = name => import(pathToFileURL(join(server, 'lib/upstreams', `${name}.js`)).href);
const api = await load('forwarder');
const events = await load('event-sources');
const seen = {};
const note = (name, value) => { seen[name] = value; };
const listen = async handler => {
  const app = handler.listen ? handler : http.createServer(handler);
  const listener = app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  return { listener, port: listener.address().port, close: () => { listener.closeAllConnections(); listener.close(); } };
};
const until = async test => {
  for (let i = 0; i < 400; i++) { if (test()) return; await new Promise(done => setTimeout(done, 10)); }
  throw new Error(`timed out: ${test}`);
};

const url = new URL('http://x/?directory=/a&location[directory]=/b&directory=/c&oc_url_token=1&oc_client_token=2&keep=3');
note('directories', api.requestedDirectories({ headers: { 'x-opencode-directory': '%2Fd%20e', 'x-opencode-directory-encoding': 'uri' } }, url));
note('directory array', api.requestedDirectories({ headers: { 'x-opencode-directory': ['/p', '', '/q'] } }, new URL('http://x/')));
const twice = { headers: { 'x-opencode-directory': '/a, /b' }, rawHeaders: ['X-OpenCode-Directory', '/a', 'x', 'y', 'x-opencode-directory', '/b'] };
note('repeated', [api.directoryHeaderFailure(twice), api.directoryHeaderFailure({ headers: {} }), api.requestedDirectories(twice, new URL('http://x/'))]);
api.stripCredentialQuery(url);
note('stripped', url.href);
const given = { Cookie: 'a', 'X-Forwarded-For': '1', forwarded: 'x', 'sec-websocket-key': 'k', 'X-Keep': ['1', '2'], gone: undefined, host: 'old', te: 't', 'content-type': 'a/b' };
const credential = { authorization: 'Bearer x', host: 'credential' };
note('headers', api.forwardRequestHeaders(given, 'inside', credential));
assert.deepEqual(credential, { authorization: 'Bearer x', host: 'credential' });
note('constants', [api.FREE_SOCKET_TIMEOUT_MS, api.MAX_ADAPTED_ANSWER_BYTES, events.RECONNECT_CAP_MS, [0, 1, 2, 3, 7, 50].map(events.reconnectDelayAfter)]);
note('body cap', [await api.readRequestBody(Readable.from([Buffer.from('ab'), Buffer.from('cd')]), 4).then(String), await api.readRequestBody(Readable.from([Buffer.from('ab'), Buffer.from('cd')]), 3)]);
const broken = new Error('broken body');
await assert.rejects(api.readRequestBody(new Readable({ read() { this.destroy(broken); } }), 9), error => error === broken);

const received = [];
let upstreamClosed = 0;
const upstream = await listen(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const path = req.url.split('?')[0];
  received.push({ method: req.method, url: req.url, headers: { ...req.headers }, body: Buffer.concat(chunks).toString() });
  if (path.endsWith('/renew') && req.headers.authorization !== 'renewed') { res.writeHead(401).end('no'); return; }
  if (path.endsWith('/denied')) { res.writeHead(401).end('no'); return; }
  if (path.endsWith('/moved')) { res.writeHead(302, { location: '/x' }).end(); return; }
  if (path.endsWith('/cached')) { res.writeHead(304, { etag: 'e' }).end(); return; }
  if (path.endsWith('/failed')) { res.writeHead(500, { 'content-type': 'application/json' }).end('{"e":1}'); return; }
  if (path.endsWith('/json')) { res.writeHead(200, { 'content-type': ' application/json', 'x-secret': 's', 'x-next-cursor': 'n', 'set-cookie': 'c=1', etag: 'tag' }).end('{"a":1}'); return; }
  if (path.endsWith('/notjson')) { res.writeHead(200, { 'content-type': 'application/json' }).end('{oops'); return; }
  if (path.endsWith('/large')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(Buffer.alloc(8 * 1024 * 1024 + 1, 32)); return; }
  if (path.endsWith('/events')) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: 1\n\n'); setTimeout(() => res.end('data: 2\n\n'), 20); return; }
  if (path.endsWith('/endless')) { res.on('close', () => { upstreamClosed++; }); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: 1\n\n'); return; }
  if (path.endsWith('/flood')) { res.writeHead(200, { 'content-type': 'text/event-stream' }); for (let i = 0; i < 64; i++) res.write(Buffer.alloc(65536, 97 + i % 26)); res.end(); return; }
  if (path.endsWith('/slow')) { res.on('close', () => { upstreamClosed++; }); return; }
  res.writeHead(200, { 'content-type': 'image/png' }).end('png');
});
const logs = [];
const fault = name => () => Object.assign(new Error(name), { code: name });
let stale = 0;
let connects = 0;
let login = () => ({ authorization: 'first' });
const calls = [];
const auth = {
  async headersFor(id) { calls.push(`headers ${id}`); return login(); },
  async renew(id) { calls.push(`renew ${id}`); return { authorization: 'renewed' }; },
  close() { calls.push('auth closed'); },
};
let guard;
const policy = {
  logTag: '[t]', name: id => `<${id}>`, isKnown: async id => id !== 'nobody',
  eventStreamGuard: path => { calls.push(`guard ${path}`); return guard; },
  notFound: { status: 404, code: 'not_found', message: 'No upstream' },
  sessionExpired: { status: 409, code: 'expired', message: 'Send again' },
  describeFailure: error => ({ status: 502, code: error.code ?? error.message, message: error.message }),
  isStaleStream(error) { assert.equal(this, policy); return error?.code === 'STALE'; },
  errors: { notFound: id => fault(`missing ${id}`)(), bodyConsumed: fault('consumed'), redirected: fault('redirected'), renewedRefused: fault('refused'), timedOut: fault('timed_out'), tooLarge: fault('too_large') },
};
const connections = api.createStreamAgents({
  host: id => `${id}.inside`,
  async connect() {
    connects++;
    if (stale > 0) { stale--; throw Object.assign(new Error('stale'), { code: 'STALE' }); }
    const socket = net.connect(upstream.port, '127.0.0.1');
    await once(socket, 'connect');
    return socket;
  },
});
assert.equal(connections.agentFor('a'), connections.agentFor('a'));
assert.notEqual(connections.agentFor('a'), connections.agentFor('b'));
assert(connections.agentFor('a') instanceof http.Agent);
const logger = { warn: line => logs.push(line) };
const forwarder = api.createUpstreamForwarder({ connections, auth, policy, logger });
let options = {};
let consume = false;
const settled = [];
const app = express();
app.use(async (req, res) => {
  if (consume) for await (const chunk of req) void chunk;
  const id = req.get('x-id') ?? 'a';
  settled.push(forwarder.forward(req, res, id, req.path, new URL(req.url, 'http://x').search, options));
});
const front = await listen(app);
const answer = async (path, init) => {
  const response = await fetch(`http://127.0.0.1:${front.port}${path}`, { redirect: 'manual', ...init });
  const { date, 'keep-alive': _keep, ...headers } = Object.fromEntries(response.headers);
  return { status: response.status, headers, body: await response.text() };
};
const forward = async (name, path, init) => {
  const from = calls.length;
  const result = await answer(path, init);
  await settled.at(-1);
  note(name, { ...result, calls: calls.slice(from), logs: logs.splice(0) });
};
await forward('get', '/api/picture?q=1&oc=2');
await forward('post', '/api/echo', { method: 'POST', body: 'hello', headers: { 'x-one': '1', origin: 'http://evil', cookie: 'a=b' } });
options = { body: Buffer.from('replaced') };
await forward('replaced', '/api/echo', { method: 'POST', body: 'original' });
options = {};
for (const path of ['renew', 'denied', 'moved', 'cached', 'failed', 'json', 'events']) await forward(path, `/api/${path}`);
await forward('renew with a body', '/api/renew', { method: 'POST', body: 'x' });
await forward('unknown', '/api/json', { headers: { 'x-id': 'nobody' } });
consume = true;
await forward('consumed', '/api/echo', { method: 'POST', body: 'gone' });
consume = false;
options = { adaptJson: payload => ({ ...payload, b: 2 }) };
for (const path of ['json', 'notjson', 'large', 'failed', 'picture']) await forward(`adapted ${path}`, `/api/${path}`);
options = { adaptJson() { throw new Error('adapter'); } };
await forward('adapter throws', '/api/json');
options = { rewriteAnswer: () => new Transform({ transform(chunk, _encoding, done) { done(null, chunk.toString().toUpperCase()); } }) };
for (const path of ['json', 'failed', 'picture']) await forward(`rewritten ${path}`, `/api/${path}`);
options = {};
for (const path of ['picture', 'json']) await forward(`raw ${path}`, `/api/FS/raw${path === 'json' ? '/json' : ''}`);
login = () => { throw fault('login')(); };
await forward('login failure', '/api/json');
login = () => ({ authorization: 'first' });
const flood = await answer('/api/flood');
note('flood', [flood.status, flood.body.length, [0, 1, 25, 63].map(i => flood.body[i * 65536])]);
guard = () => false;
await forward('guarded events', '/api/events');
guard = undefined;

const leave = async path => {
  const controller = new AbortController();
  const before = upstreamClosed;
  const count = received.length;
  const pending = fetch(`http://127.0.0.1:${front.port}${path}`, { signal: controller.signal });
  if (path.endsWith('endless')) await (await pending).body.getReader().read();
  else { pending.catch(() => {}); await until(() => received.length > count); }
  controller.abort();
  await until(() => upstreamClosed > before);
  await settled.at(-1);
  return logs.splice(0);
};
note('left events', await leave('/api/endless'));
note('left request', await leave('/api/slow'));

connections.close();
stale = 1;
await forward('stale get', '/api/json');
connections.close();
stale = 1;
await forward('stale post', '/api/echo', { method: 'POST', body: 'x' });
connections.close();
stale = 2;
await forward('stale twice', '/api/json');
note('upstream saw', received.filter(item => !item.url.includes('slow')).map(({ headers: { 'content-length': length, ...headers }, ...item }) => ({ ...item, length, headers })));
connections.close();

const inside = async (name, request, id = 'a') => {
  const from = calls.length;
  const result = await forwarder.requestInside(id, request).then(async response => {
    assert(response instanceof http.IncomingMessage);
    let body = '';
    for await (const chunk of response) body += chunk;
    return { status: response.statusCode, body };
  }, error => ({ error: error.message, code: error.code }));
  note(`inside ${name}`, { ...result, calls: calls.slice(from) });
};
received.length = 0;
await inside('get', { path: '/api/json', headers: { 'x-a': '1', host: 'mine', 'accept-encoding': 'gzip' } });
await inside('put', { path: '/api/echo', method: 'PUT', body: 'text', timeoutMs: 5000 });
await inside('renew', { path: '/api/renew' });
await inside('denied', { path: '/api/denied' });
await inside('unknown', { path: '/api/json' }, 'nobody');
await inside('timeout', { path: '/api/slow', timeoutMs: 60 });
connections.close();
stale = 1;
await inside('stale', { path: '/api/json' });
note('inside saw', received);
await assert.rejects(api.createUpstreamForwarder({ auth, policy }).requestInside('a', { path: '/' }), { name: 'TypeError', message: 'This forwarder sends through a request function and has no agents' });
forwarder.close();
assert.equal(calls.at(-1), 'auth closed');

const sent = [];
let reply;
let accepts = false;
const requester = {
  hostFor: id => `${id}.requested`,
  request: async (id, request) => { sent.push({ id, ...request, body: request.body && (Buffer.isBuffer(request.body) ? String(request.body) : 'stream'), signal: request.signal instanceof AbortSignal }); return reply(request); },
  close() { calls.push('requester closed'); },
};
const requesting = api.createUpstreamForwarder({ requester, auth: { ...auth, accepts: async (id, used) => { calls.push(`accepts ${id} ${used.authorization}`); return accepts; } }, policy, logger });
const direct = express();
direct.use((req, res) => { settled.push(requesting.forward(req, res, 'r', req.path, '', options)); });
const second = await listen(direct);
front.port = second.port;
const text = (status, body = 'text', type = 'text/plain') => () => ({ status, headers: { 'content-type': type }, body: Readable.from([Buffer.from(body)]) });
reply = text(200);
await forward('requested', '/api/x');
await forward('requested body', '/api/x', { method: 'POST', body: 'body' });
reply = text(401);
await forward('requested refused', '/api/x');
accepts = true;
await forward('requested accepted 401', '/api/x');
reply = () => { throw 'plain text'; };
await forward('requested string error', '/api/x');
options = { timeoutMs: 40 };
reply = () => new Promise(() => {});
await forward('requested timeout', '/api/x');
const stalled = new PassThrough();
stalled.write('{');
reply = () => ({ status: 200, headers: { 'content-type': 'application/json' }, body: stalled });
await assert.rejects(answer('/api/x'));
assert(stalled.destroyed);
logs.length = 0;
note('requests', sent);
requesting.close();
assert.deepEqual(calls.slice(-2), ['requester closed', 'auth closed']);

assert.equal(await events.readCappedText(Readable.from(['é', Buffer.from('x')]), 3), 'éx');
const over = Readable.from(['éx']);
await assert.rejects(events.readCappedText(over, 2), { message: 'the answer exceeds 2 bytes' });
assert(over.destroyed);
const timeline = [];
const streams = [];
let statusAnswers = [];
const pick = payload => payload?.data ?? payload;
const sources = events.createUpstreamEventSources({
  logTag: '[e]', describe: key => `<${key}>`, eventPath: '/events', statusPath: '/status',
  errorCodeOf: error => error?.code ?? null, logger: { warn: line => timeline.push(['warn', line]) },
  async request(key, { path, headers, timeoutMs }) {
    if (path === '/status') {
      timeline.push(['status', key, headers, timeoutMs]);
      const [statusCode, body] = statusAnswers.length > 1 ? statusAnswers.shift() : statusAnswers[0];
      return { statusCode, headers: {}, body: Readable.from([body.sessions || body.complete === false ? JSON.stringify(body) : body]) };
    }
    if (key === 'lost') throw fault('GONE')();
    const body = new PassThrough();
    streams.push({ key, path, body });
    return { statusCode: key === 'busy' ? 503 : 200, headers: { 'content-type': key === 'html' ? 'text/html' : 'text/event-stream; charset=utf-8' }, body };
  },
  onConnect: (...args) => timeline.push(['connect', ...args]),
  onDisconnect: (...args) => timeline.push(['disconnect', ...args]),
  onEvent: (key, payload) => timeline.push(['event', key, pick(payload)]),
  onStatus: (key, payload, id, state, startedAt) => { assert(Math.abs(Date.now() - startedAt) < 10_000); timeline.push(['live', key, payload, id, state]); },
  onPending: (key, pending) => timeline.push(['pending', key, pending]),
  control: {
    path: '/control', onConnect: (key, isCurrent) => timeline.push(['control', key, isCurrent()]),
    onEvent: (key, payload) => timeline.push(['control event', key, pick(payload)]), onDisconnect: key => timeline.push(['control gone', key]),
  },
});
statusAnswers = [[503, ''], [200, { complete: false }], [200, {
  sessions: { one: { status: 'busy' }, two: { status: 'odd' }, three: { status: 'idle', x: 1 }, four: null, five: ['busy'] },
  pending: { one: { permissions: [{ id: 'p' }] } }, extra: 1,
}]];
sources.start('a');
sources.start('a');
assert(sources.has('a'));
assert.deepEqual(sources.keys(), ['a']);
await until(() => timeline.some(item => item[0] === 'pending'));
assert.equal(streams.length, 2);
for (const { path, body } of streams) body.write(`data: ${JSON.stringify({ type: 'x', data: { path } })}\n\n`);
await until(() => timeline.filter(item => item[0].endsWith('event')).length === 2);
streams.find(item => item.path === '/events').body.end();
await until(() => timeline.some(item => item[0] === 'connect' && item[2] === true));
await until(() => timeline.filter(item => item[0] === 'pending').length === 2);
assert.equal(sources.stop('a'), true);
assert.equal(sources.stop('a'), false);
await until(() => streams.every(item => item.body.destroyed));
await until(() => timeline.some(item => item[0] === 'control gone'));
const order = kind => timeline.filter(item => item[0] === kind);
const kinds = () => Object.fromEntries([...new Set(timeline.map(item => item[0]))].sort().map(kind => [kind, order(kind)]));
note('events', kinds());
timeline.length = 0;
statusAnswers = [[200, 'not json']];
for (const key of ['lost', 'busy', 'html', 'b']) sources.start(key);
await until(() => order('warn').length >= 7);
sources.close();
assert.deepEqual(sources.keys(), []);
await new Promise(done => setTimeout(done, 30));
note('failures', { ...kinds(), warn: order('warn').map(item => item[1]).sort() });

for (const item of [upstream, front, second]) item.close();
process.stdout.write(`${JSON.stringify(seen, null, 1)}\n`);
process.exit(0);
