import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(resolve(tmpdir(), 'switch-'));
process.env.OPENCODE_CONFIG_DIR = dir;
delete process.env.OPENCODE_CONFIG;
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/opencode/${name}.js`)));
const express = createRequire(resolve(process.argv[3], 'package.json'))('express');
const app = express();
app.use(express.json());
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const { createGlobalConfigPluginSwitchStore, createAdaptivePluginSwitchStore } = await load('global-plugin-switches');
  const { setSkillEnabled } = await load('skill-switch');
  const { registerSettingsProjections } = await load('settings-projections');
  const mcp = await load('mcp');
  const readOnly = [];
  registerSettingsProjections({ get: path => readOnly.push(path), put() {} }, { readSettingsFromDiskMigrated: async () => ({}) }, () => 'web');
  assert.equal(readOnly.length, 2);
  const rule = { action: 'integration.use', resource: 'plugin:a', effect: 'deny' };
  const other = { ...rule, effect: 'allow' };
  const layers = { paths: { userPath: 'a', userOverridePath: 'b' }, userConfig: { policies: [other, rule] },
    userOverrideConfig: { policies: [rule] }, layerErrors: [] };
  const writes = [];
  const globalStore = createGlobalConfigPluginSwitchStore({ readLayers: () => layers, writeLayer: (config, file) => writes.push([file, config]) });
  let global = true;
  const store = createAdaptivePluginSwitchStore({ globalStore, managedStore: { filePath: 'managed' }, isGlobalMode: () => global });
  assert.deepEqual(store.denials(), [rule]);
  assert.deepEqual(store.set(rule.resource, false), { changed: false });
  assert.deepEqual(store.set(rule.resource, true), { changed: true });
  assert.deepEqual(writes, [['a', { policies: [other] }], ['b', {}]]);
  assert.equal(writes[0][1], layers.userConfig);
  layers.layerErrors.push({ path: 'b', message: 'invalid' });
  assert.equal(store.read().ok, false);
  assert.throws(() => store.set('plugin:b', false), { code: 'CONFIG_INVALID' });
  global = false;
  assert.equal(store.filePath, 'managed');
  const file = resolve(dir, 'opencode.json');
  await writeFile(file, '{"other":1}');
  const skill = enabled => setSkillEnabled({ id: 'one', directory: null, enabled, scope: 'user' });
  assert.deepEqual(skill(false).changed, [file]);
  assert.deepEqual(skill(false).changed, []);
  assert.deepEqual(skill(true).changed, [file]);
  assert.throws(() => mcp.createMcpConfig('bad name', {}, null), /lowercase/);
  const config = { type: 'remote', url: 'https://example.invalid' };
  assert.equal(mcp.createMcpConfig('one', config, null).path, file);
  assert.throws(() => mcp.createMcpConfig('one', config, null), /already exists/);
  assert.equal(mcp.getMcpConfig('one', null).scope, 'user');
  mcp.updateMcpConfig('one', { disabled: true }, null);
  assert.equal(mcp.listMcpConfigs(null)[0].disabled, true);
  mcp.deleteMcpConfig('one', null);
  assert.equal(mcp.getMcpConfig('one', null), null);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).other, 1);
  const privateSource = 'https://fixture:placeholder@example.invalid/catalog';
  const settings = { skillCatalogs: [{ id: 'one', label: 'Catalog', source: privateSource }], private: true };
  registerSettingsProjections(app, {
    readSettingsFromDiskMigrated: async () => settings,
    persistSettings: async (value, { surface }) => { assert.equal(surface, 'web'); Object.assign(settings, value); },
  }, () => 'web');
  const endpoint = `http://127.0.0.1:${server.address().port}/api/config/skills-catalog-settings`;
  const put = body => fetch(endpoint, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await (await fetch(endpoint)).json();
  assert.equal(data.skillCatalogs[0].source, 'https://example.invalid/catalog');
  assert.equal((await put(data)).status, 204);
  assert.equal(settings.skillCatalogs[0].source, privateSource);
  assert.equal((await put({ skillCatalogs: settings.skillCatalogs })).status, 400);
  console.log('layer precedence, policy preservation, skill toggle, MCP CRUD and catalog redaction passed');
} finally {
  server.closeAllConnections();
  server.close();
  await rm(dir, { recursive: true, force: true });
}
