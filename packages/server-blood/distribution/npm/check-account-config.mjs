import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const adapter = name => load(`account-sync/adapters/${name}`);
const { createConfigSyncStore, mcpDefinition } = await adapter('config-values');
const { createMcpAdapter } = await adapter('mcp');
const { createOpenCodeConfigAdapter } = await adapter('opencode-config');
const { createPluginsAdapter } = await adapter('plugins');
const { createPluginSwitchStore } = await load('opencode/plugin-switches');
const { jsonItem } = await adapter('support');
const root = await mkdtemp(path.join(tmpdir(), 'sync-config-'));
const home = path.join(root, 'home');
const file = path.join(root, 'opencode.json');
const store = createConfigSyncStore({ dataDir: root, home, file, stagingKey: new Uint8Array(32) });
const document = createOpenCodeConfigAdapter(store);
const mcp = createMcpAdapter(store);
const put = (key, value, expectedRevision = null) => ({ type: 'put', key, scope: 'global', expectedRevision, item: jsonItem(value) });
try {
  const config = {
    provider: { local: { options: { apiKey: 'fixture', baseURL: 'https://example.test' } } },
    theme: 'light', paths: [home, `${home}/app`, `{file:${home}/a}`],
    mcp: { sample: { type: 'remote', url: 'https://service.example.test', oauth: { callbackPort: 2121, clientId: 'item' } } },
  };
  await writeFile(file + 'c', JSON.stringify(config));
  assert.equal(store.file, file + 'c');
  const local = await document.read('opencode.json');
  const value = JSON.parse(Buffer.from(local.item.body));
  assert.deepEqual(value.paths, [{ $home: '.' }, { $home: 'app' }, { $file: 'a' }]);
  assert.ok(!JSON.stringify(value).includes('fixture'));
  const key = value.provider.local.options.apiKey.$secret;
  assert.equal(store.listSecrets().entries[0][0], key);
  const result = await document.apply([put('opencode.json', { ...value, theme: 'dark' }, local.revision)]);
  assert.equal(result[0].result, 'applied');
  assert.equal(store.read().provider.local.options.apiKey, 'fixture');
  assert.equal((await document.apply([put('opencode.json', value, local.revision)]))[0].result, 'changed');
  const server = await mcp.read('sample');
  const incoming = JSON.parse(Buffer.from(server.item.body));
  assert.equal(incoming.oauth.callbackPort, undefined);
  const changed = await mcp.apply([put('sample', { ...incoming, enabled: true }, server.revision)]);
  assert.equal(changed[0].result, 'applied');
  assert.equal(mcpDefinition(store.read(), 'sample').oauth.callbackPort, 2121);
  const destination = createConfigSyncStore({ dataDir: root, home, file: path.join(root, 'next.json'), stagingKey: new Uint8Array(32), partition: 'other' });
  const target = createOpenCodeConfigAdapter(destination);
  const missing = await target.apply([put('opencode.json', value)]);
  assert.equal(missing[0].result, 'deferred');
  assert.equal(destination.applySecret(put(key, { value: 'sample' })).result, 'applied');
  assert.equal(destination.listSecrets().entries.length, 1);
  assert.equal((await target.apply([put('opencode.json', value)]))[0].result, 'applied');
  assert.equal(destination.read().provider.local.options.apiKey, 'sample');
  assert.throws(() => store.materialize({ path: { $home: '../escape' } }, ['document'], {}), /Invalid synced home path/);
  const dir = path.join(root, 'config');
  await mkdir(dir);
  await writeFile(path.join(dir, 'opencode.json'), JSON.stringify({ plugins: [{ package: 'demo', options: { local: true } }] }));
  const pluginSwitchStore = createPluginSwitchStore({ filePath: path.join(root, 'switches.json') });
  let refreshed = 0;
  const plugins = createPluginsAdapter({ dataDir: root, openCodeConfigDir: dir, pluginSwitchStore, refreshPluginSwitches: async () => refreshed++ });
  const ref = await plugins.read('ref/demo');
  const outcomes = await plugins.apply([
    { type: 'delete', key: 'ref/demo', expectedRevision: ref.revision, scope: 'global' },
    put('ref/another', { ref: 'another' }), put('switches', { disabled: ['plugin:demo'] }),
    put('switches', { disabled: [] }),
  ]);
  assert.deepEqual(outcomes.map(item => item.result), ['deferred', 'applied', 'applied', 'changed']);
  assert.equal(refreshed, 1);
  const side = { t: 1, item: ref.item };
  const merge = plugins.merge({ key: 'ref/demo', local: { ...side, device: 'b' }, remote: { ...side, device: 'a' } });
  assert.equal(merge.type, 'take-local');
  console.log(JSON.stringify({ missing, outcomes, merge, refreshed, key }));
} finally {
  await rm(root, { force: true, recursive: true });
}
