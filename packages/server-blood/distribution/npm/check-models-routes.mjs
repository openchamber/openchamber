import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';

const home = mkdtempSync(join(tmpdir(), 'machine-route-check-'));
process.on('exit', () => rmSync(home, { recursive: true, force: true }));
Object.assign(process.env, { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'), OPENCHAMBER_DATA_DIR: join(home, 'oc') });
const load = name => import(pathToFileURL(resolve(process.argv[2], 'lib', name + '.js')).href);
const op = name => load('opencode/' + name);
const express = createRequire(resolve(process.argv[3] ?? process.cwd(), 'package.json'))('express');
const { markHubRequest } = await load('upstreams/own-origin');
const { rememberGuestPluginSecretKeys } = await load('guests/opencode-plugin-options');
const { registerMachineConfigView } = await op('machine-config-view');
const { registerMachineProviderSetup, registeredProviderProjects } = await op('machine-provider-setup');
const { registerMachineOAuth } = await op('machine-oauth');
const file = (await op('websearch-config')).setWarmingEnabled(true).path;
writeFileSync(file, JSON.stringify({ providers: { lab: { name: 'Lab', models: { chat: { name: 'Chat' } } } } }));
assert.deepEqual(registeredProviderProjects.parse({ projects: [{ path: '/dir' }] }), ['/dir']);
const requests = new WeakSet();
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  requests.add(req);
  if (req.headers.hub) markHubRequest(req, 'fixture');
  next();
});
rememberGuestPluginSecretKeys('example', ['secret']);
const paths = [];
registerMachineConfigView(app, async (req, method, path) => {
  assert(requests.has(req));
  assert.equal(method, 'GET');
  paths.push(path);
  if (path === '/api/provider?x=1') return Response.json({ location: { directory: '/here', extra: 'private' }, data: [
    { id: 'lab', name: 'Lab', activation: 'on', package: 'bad package', settings: { apiKey: 'private' } },
  ] });
  if (path === '/api/config') return Response.json([{ type: 'document', info: {
    default_agent: 'a', plugins: [{ package: 'example', options: { secret: 'private', other: 'visible' } }],
  } }]);
  return Response.json({ invalid: true });
});
let projects = 0;
registerMachineProviderSetup(app, (req, res, next) => {
  if (!req.headers.allowed) return res.sendStatus(403);
  next();
}, async req => { assert(requests.has(req)); return { directory: null }; }, () => ({}), async () => { projects++; return []; });
let visits = 0;
const callback = createServer((req, res) => {
  if (req.url === '/return?fixture=1&code=test&state=state') visits++;
  res.end('done');
});
await new Promise(resolve => callback.listen(0, '127.0.0.1', resolve));
const target = `http://127.0.0.1:${callback.address().port}/return?fixture=1`;
const flow = [];
registerMachineOAuth(app, { readBody: async (req, res) => {
  assert.equal(req.res, res); return req.body;
} }, async (req, method, path, body) => {
  assert(requests.has(req));
  flow.push([method, path]);
  if (method === 'GET') return Response.json({ data: { status: 'pending' } });
  assert.equal(body, '{}');
  return Response.json({ data: { mode: 'auto', url: `https://example.invalid/?redirect_uri=${encodeURIComponent(target)}&state=state`, attemptID: 'first', time: { expires: Date.now() + 30000 } } });
}, () => true);
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const get = (path, headers = {}) => fetch(url + path, { headers });
const post = (path, body = {}, headers = { allowed: '1' }) => fetch(url + path, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
try {
  const hub = { hub: '1' };
  assert.equal((await get('/api/provider', hub)).status, 403);
  assert.equal((await get('/api/config', hub)).status, 403);
  assert.deepEqual((await (await get('/api/config')).json())[0].info.plugins[0].options, { other: 'visible' });
  assert.deepEqual((await (await get('/api/openchamber/settings/config-view')).json())[0].info, { default_agent: 'a' });
  assert.deepEqual(await (await get('/api/openchamber/settings/catalog/provider?x=1')).json(), { location: { directory: '/here' }, data: [{ id: 'lab', name: 'Lab', activation: 'on', package: '' }] });
  assert.equal((await get('/api/openchamber/settings/catalog/model')).status, 502);
  assert.deepEqual(paths, ['/api/config', '/api/config', '/api/provider?x=1', '/api/model']);
  const labels = '/api/provider/lab/labels/machine';
  assert.equal((await get(labels)).status, 403);
  assert.equal((await get(labels, { allowed: '1' })).status, 404);
  const view = await (await get(labels + '?machineOnly=1', { allowed: '1' })).json();
  assert.equal(view.name, 'Lab');
  const edit = { providerID: 'lab', name: 'Edited', version: view.version, models: [] };
  assert.equal((await post('/api/provider/edit/machine?machineOnly=1', edit)).status, 204);
  assert.equal((await post('/api/provider/edit/machine?machineOnly=1', edit)).status, 409);
  assert.equal((await post('/api/provider/create/machine')).status, 400);
  assert.equal((await post('/api/provider/discover-models/machine?machineOnly=1', { baseURL: 'file:invalid' })).status, 400);
  assert.equal(projects, 0);
  const base = '/api/integration/fixture/connect/oauth';
  const start = await post(base, {}, hub);
  assert.equal(start.headers.get('cache-control'), 'no-store');
  assert.equal((await start.json()).data.machineCallback, true);
  const cb = base + '/first/callback';
  const code = `${target}&code=test&state=state`;
  assert.equal((await post(cb, { code }, { ...hub, 'x-opencode-directory': '/other' })).status, 410);
  assert.equal((await post(cb, { code: code + '&state=other' }, hub)).status, 400);
  assert.equal((await post(cb, { code }, hub)).status, 204);
  assert.equal((await post(cb, { code }, hub)).status, 410);
  assert.deepEqual(flow, [['POST', base], ['GET', base + '/first']]);
  assert.equal(visits, 1);
  console.log('catalog and config filters, request identity, provider routes, OAuth callback isolation and one-time consumption passed');
} finally { server.close(); callback.close(); }
