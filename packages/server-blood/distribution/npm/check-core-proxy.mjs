import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/${name}.js`)));
const express = createRequire(resolve(process.argv[3], 'package.json'))('express');
const api = await load('opencode/proxy');
const lines = [];
for (const level of ['log', 'warn', 'error']) {
  console[level] = (...args) => lines.push(args.map(arg => String(arg).replace(/port \d+|:\d{4,5}/g, 'PORT')).join(' '));
}
const row = (id, extra) => ({ id, title: id, time: { created: 1, updated: 2 }, secret: 'hidden', ...extra });
const rows = [row('a', { revert: { messageID: 'm', partID: 4, diff: 'x' } }), row('b', { parentID: 'a', time: { created: 1, archived: 9 } }), row('hidden')];
const seen = [];
let stream;
const upstream = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const url = new URL(req.url, 'http://upstream');
  const pick = Object.fromEntries(['content-type', 'content-length', 'content-encoding', 'transfer-encoding', 'x-opencode-directory',
    'x-opencode-directory-encoding', 'authorization', 'cookie', 'origin', 'accept-encoding', 'accept'].map(key => [key, req.headers[key]]));
  seen.push([req.method, req.url, pick, Buffer.concat(chunks).toString('latin1')]);
  const json = (value, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json', 'set-cookie': 'a=1', connection: 'keep-alive', 'x-kept': 'yes' });
    res.end(JSON.stringify(value));
  };
  if (url.pathname === '/api/event') {
    if (url.searchParams.has('plain')) { res.writeHead(418, { 'content-type': 'text/plain' }); return res.end('no stream'); }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: {"n":1}\n\ndata: {"half"');
    stream = res;
    return;
  }
  if (url.pathname === '/api/session/slow' || url.pathname === '/api/slow') return;
  if (url.pathname === '/api/session/text') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('text'); }
  if (url.pathname === '/api/session/broken') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{'); }
  if (url.pathname === '/api/session/active') return json({ data: { a: {}, hidden: {} } });
  if (url.pathname === '/api/session') return json(url.searchParams.has('array') ? rows : { data: rows, cursor: { next: 'n' } });
  if (url.pathname.startsWith('/api/session/') && req.method === 'GET') return json({ data: row(url.pathname.split('/').at(-1), { location: { directory: '/source' } }) });
  json({ path: req.url });
});
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}
const port = await listen(upstream);
const servers = [upstream];
let subscriber;
let unsubscribed = 0;
const statuses = new Map();
const base = {
  OPEN_CODE_READY_GRACE_MS: 1000, LONG_REQUEST_TIMEOUT_MS: 700, SSE_HEARTBEAT_INTERVAL_MS: 60, SSE_UPSTREAM_STALL_TIMEOUT_MS: 5000,
  getRuntime: () => ({ openCodePort: port, openCodeBaseUrl: null, isOpenCodeReady: true, openCodeNotReadySince: 0, isRestartingOpenCode: false }),
  getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic owner' }),
  buildOpenCodeUrl: path => `http://127.0.0.1:${port}${path}`,
  fs: { promises: { realpath: async path => path.replace('/link', '/real') } },
  readWorktreeBootstrapStatus: async folder => {
    const list = statuses.get(folder) ?? [{ status: 'ready' }];
    return list.length > 1 ? list.shift() : list[0];
  },
  waitForWorktreeRemovalToSettle: async folder => { if (folder === '/explode') throw Object.assign(new Error('removal failed'), { status: 409 }); },
  WORKTREE_READY_TIMEOUT_MS: 200, WORKTREE_REMOVAL_HOLD_MS: 200,
};
async function start(extra, before = () => {}) {
  const app = express();
  before(app);
  api.registerOpenCodeProxy(app, { ...base, ...extra });
  api.registerOpenCodeProxy(app, { ...base, ...extra });
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({ caught: error.message }));
  const server = http.createServer(app);
  servers.push(server);
  return `http://127.0.0.1:${await listen(server)}`;
}
const transcript = [];
async function ask(origin, path, init) {
  const response = await fetch(origin + path, init);
  const headers = Object.fromEntries(['content-type', 'cache-control', 'set-cookie', 'x-kept', 'x-openchamber-error', 'x-accel-buffering'].map(key => [key, response.headers.get(key)]));
  const text = (await response.text()).replaceAll(String(port), 'PORT');
  transcript.push([init?.method ?? 'GET', path, response.status, headers, text]);
  return { response, text };
}
const settle = async check => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise(done => setTimeout(done, 20));
  assert.ok(check());
};
try {
  const plain = await start({});
  await ask(plain, '/api/session?directory=/link/a&origin=own');
  await ask(plain, '/api/session?array=1');
  await ask(plain, '/api/session/a');
  await ask(plain, '/api/session/active');
  const json = { 'content-type': 'application/json' };
  await ask(plain, '/api/session', { method: 'POST', headers: { ...json, cookie: 'secret=1', origin: 'http://evil', 'accept-encoding': 'gzip' }, body: '{"title":"ї"}' });
  await ask(plain, '/api/other?directory=/link/b', { headers: { 'x-opencode-directory': '%2Flink%2F%D1%97', 'x-opencode-directory-encoding': 'uri' } });
  await ask(plain, '/api/other', { headers: { 'x-opencode-directory': encodeURIComponent('/link/a b'), 'x-opencode-directory-encoding': 'uri' } });
  await ask(plain, '/api/session/slow');
  await ask(plain, '/api/slow');
  for (const [folder, list] of [['/later', [{ status: 'pending' }, { status: 'pending', phase: 'git-ready' }]], ['/bad', [{ status: 'failed', error: 'clone failed' }]],
    ['/bad2', [{ status: 'failed' }]], ['/never', [{ status: 'pending' }]]]) {
    statuses.set(folder, list);
    await ask(plain, `/api/file?directory=${folder}`);
  }
  await ask(plain, '/api/session?directory=/bad');
  await ask(plain, '/api/file?directory=/explode');

  const parsed = await start({}, app => app.use('/api/parsed', express.json(), express.urlencoded({ extended: true }), express.raw({ type: 'application/octet-stream' }), express.text()));
  await ask(parsed, '/api/parsed', { method: 'POST', headers: { ...json, 'content-encoding': 'gzip' }, body: gzipSync('{"a":[1,"ї"]}') });
  await ask(parsed, '/api/parsed', { method: 'POST', headers: json, body: '{}' });
  await ask(parsed, '/api/parsed', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'a=1&a=2&b=x+y&c[d]=3' });
  await ask(parsed, '/api/parsed', { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array([0, 255, 7]) });
  await ask(parsed, '/api/parsed', { method: 'PATCH', headers: { 'content-type': 'text/plain' }, body: 'raw' });
  await ask(parsed, '/api/parsed', { method: 'DELETE' });

  const merged = [];
  const owned = await start({
    getArchivedSessions: async () => ({ a: 77, b: null }),
    getStoredSessionState: async () => { throw new Error('store'); },
    getUnreadBaseline: async () => 5,
    hiddenSessions: { filterSessionList: page => ({ ...page, data: page.data.filter(item => item.id !== 'hidden') }), filterActive: page => ({ filtered: Object.keys(page.data) }) },
    mergeSpaceSessionList: async (page, limit, machine) => { merged.push([limit, machine]); return { ...page, merged: true }; },
    machineAwareHostLimit: limit => limit + 1,
    chatReplies: undefined,
  });
  await ask(owned, '/api/session?limit=2');
  await ask(owned, '/api/session?limit=2', { headers: { 'x-openchamber-roots-only': '1' } });
  await ask(owned, '/api/session/active');
  for (const id of ['a', 'b', 'c', 'text', 'broken']) await ask(owned, `/api/session/${id}`);
  const failing = await start({ getArchivedSessions: async () => { throw new Error('archive'); }, getUnreadBaseline: async () => 0.5 });
  await ask(failing, '/api/session/a');

  const refusals = [];
  const trusted = await start({
    getSessionDirectoryCanonicalizer: () => async folder => folder.replace('/link', '/real'),
    openCodeTrust: {
      handleRoute: async ({ method, query }) => { if (query.fail) throw new Error('assessment'); return { status: 207, body: { method, query } }; },
      refusalFor: async request => {
        const body = await request.readBody();
        refusals.push([request.method, request.path, body, request.path.includes('/move') ? await request.resolveSessionDirectory('a') : null]);
        return request.path.includes('deny') ? { status: 403, body: { code: 'opencode_trust_required' } } : null;
      },
    },
  });
  await ask(trusted, '/api/opencode/trust?directory=/x');
  await ask(trusted, '/api/opencode/trust?fail=1');
  await ask(trusted, '/api/file?deny=1');
  await ask(trusted, '/api/session', { method: 'POST', headers: json, body: '{"location":{"directory":"/link/a"}}' });
  await ask(trusted, '/api/session', { method: 'POST', headers: json, body: '{' });
  await ask(trusted, '/api/session/a/move', { method: 'POST', headers: json, body: '{"directory":"/link/move"}' });
  await ask(trusted, '/api/session/a/move', { method: 'POST', headers: json, body: '{"directory":4}' });
  await ask(trusted, '/api/big', { method: 'POST', headers: json, body: JSON.stringify({ a: 'x'.repeat(70000) }) });

  const dead = await start({ getRuntime: () => ({ ...base.getRuntime(), openCodePort: 1 }), buildOpenCodeUrl: path => `http://127.0.0.1:1${path}` });
  await ask(dead, '/api/session');
  await ask(dead, '/api/session/a/prompt', { method: 'POST', headers: json, body: '{}' });
  await ask(dead, '/api/event');
  const external = await start({ getRuntime: () => ({ ...base.getRuntime(), openCodePort: null, openCodeBaseUrl: ` http://127.0.0.1:${port}// ` }) });
  await ask(external, '/api/anything');

  const spaces = await start({ spaceEventHub: { subscribeEvent(fn, options) { subscriber = fn; lines.push(JSON.stringify(options)); return () => { unsubscribed++; }; } } });
  await ask(spaces, '/api/event?plain=1');
  const controller = new AbortController();
  const live = await fetch(`${spaces}/api/global/event`, { signal: controller.signal });
  assert.equal(live.headers.get('x-accel-buffering'), 'no');
  const reader = live.body.getReader();
  let text = '';
  const until = async part => { while (!text.includes(part)) { const { done, value } = await reader.read(); assert.ok(!done, text); text += Buffer.from(value); } };
  await until('"half"');
  subscriber({ spaceId: null, nodeId: null, payload: 'ignored' });
  subscriber({ spaceId: 's', nodeId: null, payload: { space: 1 } });
  await new Promise(done => setTimeout(done, 150));
  stream.write(':2}\n\n');
  await until('{"space":1}\n\n');
  await until(':heartbeat\n\n');
  transcript.push(['stream', text.slice(0, text.indexOf(':heartbeat'))]);
  const closed = once(stream, 'close');
  controller.abort();
  await closed;
  await settle(() => unsubscribed === 1);
  const own = new AbortController();
  subscriber = null;
  await (await fetch(`${spaces}/api/event?origin=own`, { signal: own.signal })).body.getReader().read();
  assert.equal(subscriber, null);
  own.abort();
  const stalled = await start({ SSE_UPSTREAM_STALL_TIMEOUT_MS: 150, SSE_HEARTBEAT_INTERVAL_MS: 10000 });
  await ask(stalled, '/api/event');

  const secure = api.createOpenCodeProxyAgent('https://host');
  const insecure = api.createOpenCodeProxyAgent(null);
  transcript.push(['agents', secure instanceof https.Agent, insecure instanceof https.Agent, insecure instanceof http.Agent, insecure.options.timeout, insecure.maxFreeSockets, secure.keepAlive]);
  const headers = { 'x-opencode-directory': '%zz', 'x-opencode-directory-encoding': 'uri' };
  assert.equal(api.normalizeForwardedDirectoryHeaders(headers), headers);
  transcript.push([headers, api.normalizeForwardedDirectoryHeaders({ 'x-opencode-directory': '%0A', 'x-opencode-directory-encoding': 'uri' }), Object.keys(api).sort()]);
  process.stdout.write(`${JSON.stringify({ transcript, seen, merged, refusals, lines }).replaceAll(String(port), 'PORT').replace(/"date":"[^"]*",?/g, '')}\n`);
} finally {
  for (const server of servers) { server.closeAllConnections(); server.close(); }
}
