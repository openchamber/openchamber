import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const home = await mkdtemp(join(tmpdir(), 'opencode-routes-'));
const config = join(home, 'config', 'opencode');
const repo = join(home, 'repo');
for (const name of ['OPENCODE_CONFIG', 'OPENCODE_CONFIG_CONTENT', 'OPENCHAMBER_ENTERPRISE_MODE', 'HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']) delete process.env[name];
const bin = join(home, 'bin');
let upstream = { status: 200, body: { version: 'v2.6.7', pid: 1 } };
let registry = { status: 200, body: { version: ' v2.6.8 ' } };
const seen = [];
const remote = createServer((req, res) => {
  const answer = req.url.startsWith('/npm/') ? registry : upstream;
  seen.push([req.method, req.url, req.headers.authorization ?? null, req.headers.accept]);
  if (answer.drop) return req.socket.destroy();
  if (answer.reason) res.statusMessage = answer.reason;
  res.writeHead(answer.status, { 'content-type': 'application/json' }).end(answer.text ?? JSON.stringify(answer.body));
}).listen(0, '127.0.0.1');
await once(remote, 'listening');
const origin = `http://127.0.0.1:${remote.address().port}`;
Object.assign(process.env, { HOME: home, XDG_CONFIG_HOME: join(home, 'config'), OPENCODE_CONFIG_DIR: config, OPENCHAMBER_DATA_DIR: join(home, 'data'),
  PATH: `${bin}:/usr/bin:/bin`, SHELL: '/bin/sh', npm_config_registry: `${origin}/npm/`, npm_config_userconfig: join(home, 'none') });
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const express = createRequire(resolve(process.argv[3], 'package.json'))('express');
for (const folder of [config, repo, bin, join(home, 'data')]) await mkdir(folder, { recursive: true });
await mkdir(join(repo, '.git'));
await writeFile(join(bin, 'claude'), '#!/bin/sh\necho \'{"loggedIn":true,"email":"me@example.com"}\'\n', { mode: 0o755 });
const { registerOpenCodeRoutes } = await load('opencode/routes');
const { markHubRequest } = await load('upstreams/own-origin');
const providers = await load('opencode/providers');
const auth = await load('opencode/auth');
const clean = text => text.replaceAll(home, 'HOME').replaceAll(origin, 'ORIGIN').replace(/127\.0\.0\.1:\d+/g, 'HOST');
const logs = [];
const show = value => value instanceof Error ? `${value.name}: ${value.message}` : String(value).includes('\n    at ') ? value.split('\n')[0] : value;
for (const level of ['log', 'warn', 'error']) console[level] = (...args) => logs.push([level, ...args.map(show)]);

const calls = [];
let settings = { theme: 'dark', projects: [{ path: repo }] };
let setAside = [];
let fail = {};
let capability = { supported: true, manager: 'opencode', reason: null };
let compatibility = { state: 'compatible', canInstall: false };
const step = async (name, value) => { calls.push(name); if (name in fail) throw fail[name]; return value; };
const app = express();
app.use(express.json({ limit: '4mb' }), (req, _res, next) => { if (req.headers['x-hub']) markHubRequest(req, 'hub'); next(); });
registerOpenCodeRoutes(app, {
  crypto: await import('node:crypto'),
  getOpenCodeResolutionSnapshot: value => step('resolution', { binary: '/opt/opencode', theme: value.theme }),
  getOpenCodeUpgradeCapability: () => { if (fail.capability) throw fail.capability; return capability; },
  upgradeOpenCodeCli: () => step('upgrade'),
  getOpenCodeCompatibility: () => step('compatibility', compatibility),
  installOpenCodeV2: () => step('install'),
  formatSettingsResponse: value => ({ formatted: true, ...value }),
  readSettingsFromDiskMigrated: async options => { calls.push(['read', options]); if ('read' in fail) throw fail.read; return settings; },
  takeSetAsideSettingsFiles: () => setAside,
  persistSettings: async (update, options) => { calls.push(['persist', update, options]); if ('persist' in fail) throw fail.persist; return { saved: update }; },
  resolveProjectDirectory: async req => {
    if ('resolve' in fail) throw fail.resolve;
    const asked = req.get('x-opencode-directory') || [req.query.directory].flat()[0];
    if (asked === 'bad') return { directory: null, error: 'Directory is outside the project' };
    if (asked === 'silent') return { directory: null, error: null };
    return asked ? { directory: repo, error: null } : { directory: null, error: 'No project is open' };
  },
  ...providers,
  getProviderSources: (...args) => { if ('sources' in fail) throw fail.sources; return providers.getProviderSources(...args); },
  upsertProviderConfig: (...args) => { calls.push(['upsert', args[0], args[3], args[4]]); if ('upsert' in fail) throw fail.upsert; return providers.upsertProviderConfig(...args); },
  buildOpenCodeUrl: path => { if (fail.url) throw fail.url; return `${origin}${path}`; },
  getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer local' }),
});
app.use((req, res) => res.status(418).json({ passed: req.path }));
const listener = app.listen(0, '127.0.0.1');
await once(listener, 'listening');
const transcript = [];
async function call(method, path, body, status, headers = {}) {
  const sent = new Headers(headers);
  seen.length = 0;
  if (body !== undefined) sent.set('content-type', 'application/json');
  const response = await fetch(`http://127.0.0.1:${listener.address().port}/api/${path}`, {
    method, headers: sent, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = clean(await response.text());
  const shown = ['content-type', 'cache-control', 'x-powered-by'].map(name => response.headers.get(name));
  transcript.push([method, path, body?.content?.length > 99 ? body.content.length : body, headers, response.status, shown, text.startsWith('<') ? 'HTML' : text]);
  if (!path.includes('wait=')) transcript.at(-1).push(seen.map(row => JSON.stringify(row)).sort());
  if (status) assert.equal(response.status, status, `${method} ${path}: ${text}`);
  return text;
}
async function snapshot(label) {
  const rows = [];
  for (const entry of (await readdir(home, { recursive: true, withFileTypes: true })).sort((a, b) => join(a.parentPath, a.name).localeCompare(join(b.parentPath, b.name)))) {
    const path = join(entry.parentPath, entry.name);
    if (entry.isFile() && !path.startsWith(bin)) rows.push([clean(path), ((await stat(path)).mode & 0o777).toString(8), clean(await readFile(path, 'utf8')).slice(0, 4000)]);
  }
  transcript.push([label, rows]);
}
const errors = [new Error('broken'), new Error(''), null, 'text', Object.assign(new Error('refused'), { statusCode: 409, code: 'LOCKED' }), Object.assign(new Error('asked'), { statusCode: 400 })];
try {
  for (const surface of ['', '?surface=mobile', '?surface=vscode', '?surface=desktop']) await call('GET', `config/settings${surface}`, undefined, 200);
  setAside = [join(home, 'data/settings.json.bad')];
  await call('GET', 'config/settings', undefined, 200);
  await call('GET', 'config/opencode-resolution', undefined, 200);
  for (const client of ['tab-1', 'bad client', 'x'.repeat(65), '']) await call('PUT', `config/settings?client=${encodeURIComponent(client)}`, { theme: 'light' }, 200);
  await call('PUT', 'config/settings?client=a&client=b', undefined, 200);
  for (const url of ['http://proxy.example:8080', '', 'http://me:secret@proxy.example', 'ftp://proxy.example', 7]) {
    for (const surface of ['', '?surface=mobile', '?surface=vscode']) await call('PUT', `config/settings${surface}`, { outboundProxyUrl: url });
  }
  for (const error of errors) {
    fail = { read: error, persist: error };
    await call('GET', 'config/settings', undefined, 500);
    await call('GET', 'config/opencode-resolution', undefined, 500);
    await call('PUT', 'config/settings', {}, 500);
  }
  fail = {};

  await call('GET', 'opencode/compatibility', undefined, 200);
  await call('POST', 'opencode/install-v2', {}, 409);
  compatibility = { state: 'incompatible', canInstall: true };
  await Promise.all([1, 2].map(() => call('POST', 'opencode/install-v2', {}, 200)));
  fail = { install: new Error('private output') };
  assert.ok(!(await call('POST', 'opencode/install-v2', {}, 500)).includes('private'));
  fail = { compatibility: new Error('gone') };
  await call('GET', 'opencode/compatibility', undefined, 503);
  await call('POST', 'opencode/install-v2', {}, 500);
  fail = {};
  await call('POST', 'opencode/upgrade', { target: 'ignored' }, 200);
  for (const error of errors) { fail = { upgrade: error }; await call('POST', 'opencode/upgrade', {}, 500); }
  fail = {};
  const versions = async () => {
    for (const route of ['upgrade-status', 'version', 'health', 'health?wait=150']) await call('GET', `opencode/${route}`);
    await new Promise(done => setTimeout(done, 120));
  };
  await versions();
  for (const answer of [{ status: 200, body: {} }, { status: 200, body: { version: 7 } }, { status: 200, body: { version: 'v' } }, { status: 200, text: 'not json' },
    { status: 200, body: { version: '1.18.3' } }, { status: 503, body: { error: 'starting' } }, { status: 502, text: 'x', reason: 'Bad Upstream' }, { status: 401, body: { error: '' } }, { drop: true }]) {
    upstream = answer;
    await versions();
  }
  upstream = { status: 200, body: { version: '2.6.7' } };
  for (const answer of [{ status: 200, body: { version: '2.6.7' } }, { status: 200, body: { version: '2.5.0' } }, { status: 200, body: {} }, { status: 404, body: {} }, { drop: true }]) {
    registry = answer;
    await call('GET', 'opencode/upgrade-status', undefined, 200);
  }
  registry = { status: 200, body: { version: '2.7.0' } };
  for (const reason of ['bundled', 'policy', 'external', null]) {
    capability = { supported: false, manager: 'openchamber', reason };
    await call('GET', 'opencode/upgrade-status', undefined, 200);
    await call('POST', 'opencode/upgrade', {}, 409);
  }
  for (const [name, routes] of [['capability', ['upgrade-status']], ['url', ['upgrade-status', 'version', 'health']]]) {
    fail = { [name]: new Error('not ready') };
    for (const route of routes) await call('GET', `opencode/${route}`);
  }
  fail = {};

  await call('GET', 'provider/disabled', undefined, 200);
  for (const body of [undefined, {}, { disabled: 'yes' }]) await call('PUT', 'provider/acme/disabled', body, 400);
  await call('PUT', 'provider/acme/disabled', { disabled: true }, 200);
  await call('PUT', 'provider/%20/disabled', { disabled: true });
  await call('PUT', 'provider/..%2Fx/disabled', { disabled: true });
  await call('PUT', 'provider/acme/disabled', { disabled: false }, 200);
  await snapshot('disabled');

  const entry = { npm: '@ai-sdk/openai-compatible', name: 'Acme', options: { baseURL: `${origin}/v1`, apiKey: 'typed-key' }, models: { one: { name: 'One' } } };
  const unknown = await call('PUT', 'provider', { providerID: 'acme', config: entry });
  assert.ok(unknown.includes('not connected'), unknown);
  await call('PUT', 'provider', { providerID: 'acme', config: entry, hasCredential: true }, 200);
  auth.configureOpenCodeCredentials({ list: async () => ['acme', 'mine'].map(integrationID => ({ id: `cred_${integrationID}`, integrationID, active: true, label: 'Key', value: { type: 'key', key: 'stored-key' } })) });
  await call('PUT', 'provider', { providerID: 'acme', config: entry }, 200);
  for (const body of [undefined, {}, { providerID: ' ' }, { providerId: 'x' }, { providerID: 'x', config: [] }, { providerID: 'x', config: 'text' }, { providerID: 'x', config: {}, scope: 'all' }]) await call('PUT', 'provider', body, 400);
  const stored = { hasCredential: true };
  await call('PUT', 'provider', { providerID: 'mine', config: entry, scope: 'project', ...stored }, 400);
  await call('PUT', 'provider?directory=bad', { providerID: 'mine', config: entry, ...stored }, 400);
  await call('PUT', 'provider', { providerID: 'mine', config: entry, ...stored }, 400, { 'x-opencode-directory': 'silent' });
  await call('PUT', 'provider?directory=repo&directory=bad', { providerId: ' mine ', config: entry, scope: 'project', ...stored }, 200);
  await call('PUT', 'provider', { providerID: 'custom', config: entry, scope: 'custom', ...stored });
  await call('PUT', 'provider', { providerID: '../x', config: entry, ...stored });
  await snapshot('saved');
  for (const error of errors) { fail = { upsert: error }; await call('PUT', 'provider', { providerID: 'acme', config: entry, ...stored }); }
  fail = {};

  for (const suffix of ['source', 'source/machine']) {
    for (const [query, headers] of [['', {}], ['?directory=repo', {}], ['?directory=bad', {}], ['', { 'x-opencode-directory': 'repo' }], ['', { 'x-hub': '1' }]]) {
      for (const id of ['claude-code', 'acme']) await call('GET', `provider/${id}/${suffix}${query}`, undefined, undefined, headers);
    }
  }
  for (const error of errors) { fail = { sources: error }; await call('GET', 'provider/acme/source', undefined, 500); }
  fail = {};

  await call('POST', 'provider/accounts/none/renew', {});
  await call('POST', 'provider/accounts/%20/renew', {}, 400);
  auth.configureOpenCodeCredentials(null);
  await call('POST', 'provider/discover-models', { providerID: 'acme', baseURL: `/v1` });
  auth.configureOpenCodeCredentials({ list: async () => ['acme', 'mine'].map(integrationID => ({ id: `cred_${integrationID}`, integrationID, active: true, label: 'Key', value: { type: 'key', key: 'stored-key' } })) });
  upstream = { status: 200, body: { data: [{ id: 'model-a' }, { id: 'model-b' }] } };
  for (const body of [undefined, {}, { baseURL: `${origin}/v1` }, { baseURL: `${origin}/v1`, apiKey: 'k' }, { baseURL: 'file:///etc/passwd' }, { providerID: 'acme', baseURL: `${origin}/v1` }, { providerID: 'mine', baseURL: 'http://127.0.0.1:1/v1' }]) {
    await call('POST', 'provider/discover-models', body);
    await call('POST', 'provider/discover-models?directory=repo', body);
  }
  await call('POST', 'provider/discover-models?directory=bad', { providerID: 'acme' }, 404);
  for (const error of errors) { fail = { resolve: error }; await call('POST', 'provider/discover-models', { providerID: 'acme' }); }
  fail = {};

  for (const query of ['', '?machineOnly=1', '?directory=repo', '?directory=bad']) await call('GET', `provider/acme/removal-check${query}`);
  for (const query of ['', '?scope=auth', '?scope=other', '?scope=project', '?scope=user&directory=bad', '?scope=user&scope=all', '?scope=machine&directory=bad', '?scope=custom', '?scope=machine']) await call('DELETE', `provider/acme/auth${query}`);
  await call('DELETE', 'provider/mine/auth?scope=machine&directory=repo');
  await call('DELETE', 'provider/mine/auth?scope=project&directory=repo');
  await call('DELETE', 'provider/acme/auth?scope=user', undefined, 200);
  await call('DELETE', 'provider/acme/auth?scope=user', undefined, 200);
  await call('PUT', 'provider', { providerID: 'both', config: entry, ...stored }, 200);
  await call('PUT', 'provider?directory=repo', { providerID: 'both', config: entry, scope: 'project', ...stored }, 200);
  await call('DELETE', 'provider/both/auth?scope=all&directory=repo', undefined, 200);
  await call('DELETE', 'provider/both/auth?scope=all&directory=repo', undefined, 200);
  await snapshot('removed');
  for (const error of errors) { fail = { resolve: error }; await call('DELETE', 'provider/acme/auth?scope=user', undefined, 500); }
  fail = {};

  const prompt = 'behavior/agents-md';
  await call('GET', prompt, undefined, 200);
  await call('PUT', prompt, { content: 'first', expectedContent: null }, 200);
  await call('PUT', prompt, { content: 'second', expectedContent: 'other' }, 409);
  await call('PUT', prompt, { content: 'second', expectedContent: null }, 409);
  await call('PUT', prompt, { content: 'second', expectedContent: 'first' }, 200);
  await call('GET', prompt, undefined, 200);
  await call('PUT', prompt, { content: 'é'.repeat(1024 * 1024) }, 200);
  await call('PUT', prompt, { content: 'a'.repeat(1024 * 1024 + 1) }, 413);
  await call('PUT', prompt, { content: 7 }, 200);
  await call('PUT', prompt, undefined, 200);
  if (process.getuid() !== 0) {
    await chmod(join(config, 'AGENTS.md'), 0);
    await call('GET', prompt, undefined, 500);
    await call('PUT', prompt, { content: 'x', expectedContent: '' }, 500);
    await call('PUT', prompt, { content: 'x' }, 500);
    await chmod(join(config, 'AGENTS.md'), 0o600);
  }
  await rm(config, { recursive: true });
  await call('PUT', prompt, { content: 'again' }, 200);
  await call('GET', 'behavior/settings', undefined, 200);
  await call('GET', 'config/skills-catalog-settings', undefined, 200);
  for (const body of [{ responseStyleEnabled: true }, { unknown: 1 }]) await call('PUT', 'behavior/settings?surface=mobile', body);
  const listed = { id: 'mine', label: 'Mine', source: 'https://git.example.com/me/skills' };
  for (const source of [listed.source, 'https://me:secret@git.example.com/me/skills']) await call('PUT', 'config/skills-catalog-settings', { skillCatalogs: [{ ...listed, source }] });
  await call('GET', 'config/websearch', undefined, 200);

  const guarded = async () => {
    for (const [method, path] of [['GET', 'credential'], ['GET', '%63redential'], ['HEAD', 'credential'], ['GET', 'credential/one'], ['POST', 'credential'], ['POST', 'integration/openai/connect'],
      ['POST', 'integration/openai/connect/key'], ['POST', 'vcs/init'], ['POST', 'vcs/init?directory=%2F'], ['GET', 'other']]) await call(method, path, method === 'POST' ? {} : undefined);
    await call('PUT', 'provider/acme/disabled', { disabled: false }, undefined, { 'x-hub': '1' });
  };
  await guarded();
  process.env.OPENCHAMBER_ENTERPRISE_MODE = 'true';
  await guarded();
  await call('PUT', 'config/settings', { outboundProxyUrl: '' }, 403);
  await call('PUT', 'provider', { providerID: 'acme', config: entry }, 403);
  for (const [method, path] of [['POST', 'provider/accounts/a/renew'], ['POST', 'provider/discover-models'], ['GET', 'provider/acme/removal-check'], ['DELETE', 'provider/acme/auth']]) await call(method, path, undefined, 403);
  await call('GET', 'provider/disabled', undefined, 200);
  delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
  await snapshot('end');
  process.stdout.write(`${[...transcript, ['calls', calls], ['logs', logs]].map(row => clean(JSON.stringify(row))).join('\n')}\n`);
} finally {
  for (const open of [listener, remote]) { open.closeAllConnections(); open.close(); }
  await rm(home, { recursive: true, force: true });
}
