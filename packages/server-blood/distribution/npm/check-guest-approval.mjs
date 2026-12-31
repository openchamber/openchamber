import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const oracle = createRequire(resolve(reference, 'lib/guests/catalog.js'));
const express = oracle('express');
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)).href);
  const { extensionsPersistPath, writeExtensionStore } = await load('persist');
  const { registerExtensionSettingsRoute } = await load('settings-routes');
  const { registerGuestPushedStateRoutes } = await load('pushed-state-routes');
  const { registerGuestOpenCodePluginRoutes } = await load('opencode-plugin-routes');
  const { recordGuestCapabilityGrants } = await load('capability-approval');
  const dir = await mkdtemp(join(tmpdir(), 'approval-'));
  const server = express();
  const root = join(dir, 'plugin');
  const persistPath = extensionsPersistPath(dir);
  const panel = { id: 'my-extension', name: 'Plugin', icon: 'window', entry: 'index.html' };
  const guest = { ...panel, packageRoot: dir, source: 'path', capabilityGrants: ['opencodePlugin'],
    settings: [{ fields: [{ type: 'text', id: 'label' }] }],
    opencodePlugin: { entry: 'plugin', options: [{ id: 'count', type: 'number' }] } };
  const events = [];
  let delivery = 'file';
  let revoke = false;
  const loadGuest = async id => {
    if (id !== guest.id) return null;
    const enabled = guest.enabled;
    if (revoke) guest.enabled = false;
    return { ...guest, enabled };
  };
  registerGuestPushedStateRoutes(server, { persistPath, marks: { list: () => assert.fail('inactive marks') } });
  registerExtensionSettingsRoute(server, { loadGuest, authPath: join(dir, 'auth.json'), trackers: null });
  registerGuestOpenCodePluginRoutes(server, { loadGuest, pluginOptionsPath: join(dir, 'options.json'),
    pluginSecretVault: { available: false }, announce: () => events.push('announce'),
    onPluginOptionsChanged: id => events.push(id), opencodePlugins: { delivery: () => delivery,
      refreshManagedConfig: async () => { events.push('refresh'); return { updated: true }; },
      addGlobalEntry: path => { assert.equal(path, root); return { path: 'config', added: true }; },
    } });
  const http = server.listen(0, '127.0.0.1');
  await once(http, 'listening');
  try {
    await mkdir(root);
    await writeFile(join(root, 'index.js'), 'export default async () => ({})');
    await writeFile(join(root, 'index.html'), '<p>Plugin</p>');
    const contributes = { panel, urlSchemes: ['slack'] };
    await writeFile(join(root, 'package.json'), JSON.stringify({ version: '1.0.0', openchamber: { apiVersion: 1, contributes } }));
    await writeExtensionStore(persistPath, { paths: [root] });
    const { requestedGuestCapabilities } = await import(pathToFileURL(oracle.resolve('@openchamber/sdk')).href);
    const [installed] = await (await load('catalog')).listInstalledGuests({ persistPath });
    const granted = requestedGuestCapabilities(installed);
    const grant = urlSchemes => recordGuestCapabilityGrants(persistPath, guest.id, granted, { urlSchemes });
    assert.equal((await grant(['other'])).status, 409);
    assert.equal((await grant(['slack', 'slack'])).ok, true);
    const answers = [];
    async function send(method, route, expected, body) {
      const response = await fetch(`http://127.0.0.1:${http.address().port}/api/guests/${route}`, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const value = await response.json();
      assert.equal(response.status, expected, `${route}: ${JSON.stringify(value)}`);
      answers.push(value);
    }
    await send('GET', 'marks', 200);
    const settings = `${guest.id}/settings`;
    await send('PATCH', settings, 400, { id: 'label', value: 'blue', secret: true });
    await send('PATCH', settings, 200, { id: 'label', value: 'blue', secret: false });
    const plugin = `${guest.id}/opencode-plugin`;
    await send('PUT', `${plugin}/options`, 200, { options: { count: 4 } });
    await send('GET', `${plugin}/options`, 200);
    delivery = 'restart';
    await send('POST', `${plugin}/global-config`, 200);
    revoke = true;
    await send('POST', `${plugin}/global-config`, 409);
    assert.deepEqual(events, ['refresh', guest.id, 'announce']);
    return { answers, events };
  } finally { http.close(); await rm(dir, { force: true, recursive: true }); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Guest scope changes, inactive marks, settings, plugin delivery, revocation and callback order match');
