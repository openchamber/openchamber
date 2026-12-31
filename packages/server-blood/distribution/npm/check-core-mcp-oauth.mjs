import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const express = createRequire(resolve(process.argv[3], 'package.json'))('express');
const { createMcpOAuthSignIn, isSameMachineUrl } = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/opencode/mcp-oauth.js')));
const root = await mkdtemp(join(tmpdir(), 'mcp-oauth-'));
const storePath = join(root, 'assignments.json');
const transcript = [];
const seen = [];
const logs = [];
console.error = (...args) => logs.push(args.join(' ').replaceAll(root, 'ROOT'));
let entries = {};
let stale = 0;
let answer;
let integration = { data: { name: 'one', metadata: { source: 'mcp' } } };
let count = 0;
async function serve(handler) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}
const listener = await serve((req, res) => { seen.push(['listener', req.url]); res.writeHead(302, { 'content-type': 'text/html', location: '/x' }); res.end('done'); });
const port = listener.address().port;
const upstream = await serve(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  seen.push([req.method, req.url, body, req.headers['x-opencode-directory'], req.headers['x-opencode-directory-encoding'], req.headers.authorization, req.headers.cookie, req.headers['accept-encoding']]);
  const json = (value, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
  if (req.method === 'GET') return integration ? json(integration) : json({ missing: true }, 404);
  if (req.method === 'DELETE') return json({});
  if (answer) return json(...answer);
  const oauth = entries.one.oauth || {};
  const url = new URL('https://provider.test/authorize');
  url.searchParams.set('redirect_uri', stale-- > 0 ? 'http://127.0.0.1:1/old' : oauth.redirect_uri);
  url.searchParams.set('state', `s${++count}`);
  json({ data: { url: url.href, attemptID: `a${count}`, time: { expires: Date.now() + 60000 } } });
});
const app = express();
let base = `http://127.0.0.1:${upstream.address().port}`;
let onGet = () => {};
let free = true;
let taken = [];
const signIn = createMcpOAuthSignIn({
  storePath, buildOpenCodeUrl: path => base + path, getOpenCodeAuthHeaders: () => ({ Authorization: 'Basic x' }),
  resolveProjectDirectory: async request => {
    const directory = request.get('x-opencode-directory');
    assert.equal(request.get('other'), null);
    return directory === '/bad' ? { error: 'unknown folder' } : { directory };
  },
  getMcpConfig: name => { onGet(); return entries[name] ? { name, ...structuredClone(entries[name]) } : null; },
  listMcpConfigs: () => Object.entries(entries).map(([name, entry]) => ({ name, ...entry })),
  updateMcpConfig: (name, change, directory) => { seen.push(['update', name, JSON.stringify(change), directory]); Object.assign(entries[name], change); },
  allocatePort: async ports => { taken.push([...ports]); return port; }, isPortFree: async () => free,
  configPickupTimeoutMs: 150, configPickupRetryMs: 20,
});
signIn.registerCallbackRoute(app);
signIn.registerStartRoutes(app, { readBody: (req, res) => new Promise((done, fail) => express.json()(req, res, error => error ? fail(error) : done(req.body))) });
app.use((req, res) => res.status(299).send(`passed ${req.path}`));
const server = await serve(app);
const here = `http://127.0.0.1:${server.address().port}`;
const mask = text => text.replaceAll(String(port), 'PORT').replaceAll(String(upstream.address().port), 'CORE').replace(/"expires":\d+/g, '"expires":0');
async function ask(method, path, headers = {}, body) {
  const response = await fetch(here + path, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...headers }, body });
  transcript.push([method, path, response.status, response.headers.get('content-type'), mask(await response.text())]);
  return response.status;
}
const start = (headers, query = '') => ask('POST', `/api/integration/mcp_one/connect/oauth${query}`, headers, '{"method":"oauth"}');
const secure = { origin: 'https://chamber.test', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'chamber.test', host: 'chamber.test' };
const lan = { origin: 'http://192.168.4.4:3000', 'x-forwarded-host': '192.168.4.4:3000' };
const relay = { ...secure, 'x-openchamber-relay-connection': '1' };
const remote = oauth => ({ one: { type: 'remote', url: 'https://mcp.test', ...oauth } });
try {
  entries = { ...remote(), two: { type: 'remote', oauth: { callback_port: 4567 } }, three: { type: 'remote', oauth: false }, four: { type: 'local' } };
  await ask('POST', '/api/integration/plain/connect/oauth', secure, '{}');
  await start({});
  answer = [{ data: { paste: true, attemptID: 'p' } }];
  await start(relay);
  await start(lan);
  answer = [{ data: { attemptID: 'q', url: 'https://x' } }];
  await start(relay);
  answer = [{ error: 'no' }, 418];
  await start(relay);
  answer = undefined;
  stale = 1;
  await start(secure);
  await start({ ...secure, 'x-opencode-directory': encodeURIComponent('/a ї'), 'x-opencode-directory-encoding': 'uri', cookie: 'a=1' });
  transcript.push(['store', mask(await readFile(storePath, 'utf8'))]);
  await start(relay);
  await start(secure, '?location%5Bdirectory%5D=/bad');
  free = false;
  await start({ ...secure, 'x-forwarded-host': 'other.test', host: 'other.test', origin: 'https://other.test' });
  free = true;
  stale = 100;
  await start(secure);
  stale = 0;
  const state = `s${count + 1}`;
  await start(secure);
  await ask('GET', `/api/mcp/oauth/two/callback?state=${state}`);
  await ask('GET', '/api/mcp/oauth/one/callback');
  await ask('GET', `/api/mcp/oauth/one/callback?state=${state}&code=c%201&code=d&evil=1&iss=i`);
  await ask('GET', `/api/mcp/oauth/one/callback?state=${state}`);
  await start(secure);
  await ask('DELETE', `/api/integration/mcp_one/connect/oauth/a${count}`);
  await ask('GET', `/api/mcp/oauth/one/callback?state=s${count}`);
  answer = [{ url: 'https://p.test/?redirect_uri=' + encodeURIComponent('https://chamber.test/api/mcp/oauth/one/callback'), attemptID: 'n' }];
  await start(secure);
  answer = [null];
  await start(secure);
  answer = undefined;
  let turn = 0;
  onGet = () => { entries.one.url = `https://mcp.test/${turn++}`; };
  entries.one.oauth = undefined;
  await start(secure);
  onGet = () => {};
  for (const value of [{ data: { name: 'one', metadata: { source: 'other' } } }, { name: 'three', metadata: { source: 'mcp' } }, null]) {
    integration = value;
    await start(secure);
  }
  integration = { name: 'one', metadata: { source: 'mcp' } };
  entries = remote({ oauth: { redirect_uri: 'https://own.test/cb' } });
  await start(relay);
  base = 'http://unreachable.invalid:1';
  await start(secure);
  await writeFile(storePath, '{}');
  base = `http://127.0.0.1:${upstream.address().port}`;
  await start(secure);
  transcript.push(['machine', ['http://localhost:1', 'http://127.9.9.9', 'http://[::1]:3', 'http://[FE80::1]', 'http://10.0.0.1', 'nope'].map(url => isSameMachineUrl(url, ['fe80::1'])), isSameMachineUrl.length, createMcpOAuthSignIn.length]);
  process.stdout.write(`${mask(JSON.stringify({ transcript, seen, taken, logs }))}\n`);
} finally {
  for (const item of [server, upstream, listener]) { item.closeAllConnections(); item.close(); }
  await rm(root, { recursive: true, force: true });
}
