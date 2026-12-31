import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const home = await mkdtemp(join(tmpdir(), 'plugin-routes-'));
Object.assign(process.env, { HOME: home, XDG_CONFIG_HOME: home, OPENCODE_CONFIG_DIR: join(home, 'user') });
delete process.env.OPENCODE_CONFIG;
delete process.env.OPENCODE_CONFIG_CONTENT;
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/${name}.js`)));
const express = createRequire(resolve(process.argv[3], 'package.json'))('express');
const repo = join(home, 'repo');
await mkdir(join(home, 'user'));
await mkdir(repo);
await writeFile(join(repo, 'local.js'), 'export default {}');
await writeFile(join(home, 'secret.js'), '');
await chmod(join(home, 'secret.js'), 0);
const { registerPluginRoutes } = await load('opencode/plugin-routes');
const { markHubRequest } = await load('upstreams/own-origin');
const plugins = await load('opencode/plugins');
const logs = [];
for (const level of ['warn', 'error']) console[level] = (label, error) => logs.push([label, error?.code ?? error?.message]);
const calls = [];
let available = true;
let refresh = async () => ({ updated: true });
let failure;
const app = express();
app.use(express.json(), (req, _res, next) => {
  if (req.headers['x-hub']) markHubRequest(req, 'hub');
  next();
});
registerPluginRoutes(app, {
  ...plugins,
  resolveOptionalProjectDirectory: async req => req.query.error ? { directory: null, error: 'invalid checkout' } : { directory: req.query.directory === 'repo' ? repo : null },
  listPluginEntries(...args) {
    if (failure) throw failure;
    return plugins.listPluginEntries(...args);
  },
  updatePluginEntry(...args) {
    calls.push(['update', args.length, args[3]]);
    return plugins.updatePluginEntry(...args);
  },
  setPluginEntryEnabled(id, enabled) {
    if (failure) throw failure;
    return { enabled, resource: 'plugin:test', changed: true };
  },
  setPluginFileEnabled: (id, enabled) => ({ enabled, resource: 'plugin:file', changed: false }),
  isPluginSwitchAvailable: () => available,
  refreshPluginSwitches: () => refresh(),
  async getNpmInfo(name, options) {
    calls.push([name, options]);
    if (name === 'gone') return { ok: false, status: 404, error: 'missing' };
    if (name === 'offline') return { ok: false, status: 'network', error: 'no route' };
    if (name === 'busy') return { ok: false, status: 503, error: 'hidden' };
    return { ok: true, latest: '2.0.0', versions: ['1.0.0', '2.0.0'] };
  },
});
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const transcript = [];
async function call(method, path, status, body, headers = {}) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/config/${path}`, {
    method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const text = (await response.text()).replaceAll(home, 'HOME');
  assert.equal(response.status, status, `${method} ${path}: ${text}`);
  transcript.push([method, path.replaceAll(encodeURIComponent(home), 'HOME'), status, text]);
  return JSON.parse(text);
}
try {
  const at = 'directory=repo';
  await call('GET', 'plugins?error=1', 400);
  await call('POST', 'plugins/entry', 200, { spec: 'portable@1.0.0', options: { token: 'private' }, scope: 'user' });
  await call('POST', 'plugins/entry', 409, { spec: 'portable@1.0.0', scope: 'user' });
  await call('POST', 'plugins/entry', 400, { spec: '', scope: 'user' });
  await call('POST', `plugins/entry?${at}`, 200, { spec: './local.js', scope: 'project' });
  const list = await call('GET', `plugins?${at}`, 200);
  assert.equal(list.entries.length, 2);
  const entry = list.entries.find(row => row.spec === 'portable@1.0.0');
  assert.equal(entry.options.token, 'private');
  for (const [prefix, headers] of [['machine-plugins', {}], ['plugins', { 'x-hub': '1' }]]) {
    const shown = await call('GET', `${prefix}?${at}`, 200, undefined, headers);
    assert.deepEqual(shown.entries.map(row => row.spec), ['portable@1.0.0']);
    assert.ok(!JSON.stringify(shown).includes('private'));
    assert.ok(!('options' in await call('GET', `${prefix}/entry/${entry.id}`, 200, undefined, headers)));
  }
  const local = list.entries.find(row => row !== entry);
  await call('GET', `machine-plugins/entry/${local.id}?${at}`, 404);
  await call('GET', `plugins/entry/${plugins.encodePluginId('file', 'user:a.js')}`, 404);
  await call('GET', 'plugins/entry/broken', 400);
  await call('PATCH', `plugins/entry/${entry.id}`, 409, { spec: 'portable@2.0.0' }, { 'x-hub': '1' });
  await call('PATCH', `plugins/entry/${entry.id}`, 200, { spec: 'portable@2.0.0', options: { mode: 1 } });
  await call('PUT', `plugins/entry/${local.id}/enabled`, 400, { enabled: 'yes' });
  await call('PUT', `plugins/entry/${local.id}/enabled`, 200, { enabled: true });
  refresh = async () => ({ updated: false });
  await call('PUT', `plugins/entry/${local.id}/enabled`, 200, { enabled: false });
  refresh = () => { throw new Error('read only'); };
  await call('PUT', `plugins/entry/${local.id}/enabled`, 200, { enabled: false });
  failure = Object.assign(new Error('overridden'), { code: 'SWITCH_OVERRIDDEN' });
  await call('PUT', `plugins/entry/${local.id}/enabled`, 409, { enabled: false });
  failure = Object.assign(new Error('missing'), { code: 'ENOENT' });
  await call('GET', 'plugins', 500);
  failure = null;
  await call('PUT', 'plugins/file/broken/enabled', 400, { enabled: true });
  await call('POST', 'plugins/file', 200, { fileName: 'own.js', content: 'export default {}', scope: 'user' });
  await call('POST', 'plugins/file', 409, { fileName: 'own.js', content: '', scope: 'user' });
  await call('POST', 'plugins/file', 400, { fileName: '../own.js', content: '' });
  const file = plugins.encodePluginId('file', 'user:own.js');
  await call('PUT', `plugins/file/${file}`, 200, { content: 'export default 1' });
  assert.equal((await call('GET', `plugins/file/${file}`, 200)).content, 'export default 1');
  await call('GET', `machine-plugins/file/${file}?error=1`, 403);
  await call('PUT', `plugins/file/${plugins.encodePluginId('file', 'user:none.js')}`, 404, { content: '' });
  await call('PUT', `plugins/file/${file}/enabled`, 200, { enabled: false });
  available = false;
  await call('PUT', `plugins/file/${file}/enabled`, 409, { enabled: false });
  assert.ok((await call('GET', 'plugins', 200)).files.every(row => row.switchState === 'unavailable'));
  await call('DELETE', `plugins/file/${file}`, 200);
  await call('DELETE', `plugins/file/${file}`, 404);
  await call('DELETE', `plugins/entry/${entry.id}`, 404);
  const query = rows => rows.map(row => `spec=${encodeURIComponent(row)}`).join('&');
  const specs = ['pkg', 'pkg@1.0.0', 'pkg@2.0.0', 'pkg@9.9.9', 'pkg@^1.0.0', 'pkg', 'gone', 'offline', 'busy@1.0.0', './local.js',
    '../none.js', join(home, 'secret.js'), 'git+https://example.com/a.git', 'github:a/b', '@scope/name@1.0.0', '@bad', '-*', 'a@', ''];
  calls.push('registry');
  const { results } = await call('GET', `plugins/registry?${at}&refresh=true&${query(specs)}`, 200);
  if (process.getuid() !== 0) assert.ok(results.some(row => row.kind === 'path-unreadable'));
  await call('GET', 'plugins/registry?specs=pkg%25401.0.0,%25zz,,pkg', 200);
  await call('GET', 'plugins/registry', 200);
  await call('GET', 'plugins/registry?error=1', 400);
  await call('GET', `plugins/registry?specs=${Array.from({ length: 101 }, (_, i) => `p${i}`).join(',')}`, 400);
  failure = new Error('unreadable');
  await call('GET', `plugins/registry?${at}&${query(['./local.js', './none.js'])}`, 200);
  console.log(JSON.stringify({ transcript, calls, logs }).replaceAll(home, 'HOME'));
} finally {
  server.closeAllConnections();
  server.close();
  await rm(home, { recursive: true, force: true });
}
