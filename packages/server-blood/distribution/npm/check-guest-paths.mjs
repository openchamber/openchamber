import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve, win32 } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const express = createRequire(resolve(reference, 'lib/guests/catalog.js'))('express');
const home = await mkdtemp(join(tmpdir(), 'guest-files-'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)).href);
  const api = await load('files');
  const { readUploadFolders, readInstallFolders, registerGuestAvailabilityRoutes } = await load('availability-routes');
  const { createGuestPackageWatch } = await load('package-watch');
  const { extensionsPersistPath, writeExtensionStore } = await load('persist');
  const root = join(home, 'extension');
  const persistPath = extensionsPersistPath(home);
  await mkdir(root, { recursive: true });
  const panel = { id: 'my-extension', name: 'Plugin', icon: 'window', entry: 'index.html' };
  await writeFile(join(root, 'package.json'), JSON.stringify({ version: '1.0.0', openchamber: { apiVersion: 1, contributes: { panel } } }));
  await writeFile(join(root, 'index.html'), '<script src="panel.js"></script>');
  await writeFile(join(root, 'panel.js'), 'document.title="Plugin"');
  await symlink(home, join(root, 'outside'));
  const run = (op, path, content) => api.runGuestFileOperation({ op, path, content, projectDirectory: root,
    grants: ['files', 'filesystem'], homeDir: home, patterns: ['~/data/**'] });
  const patterns = ['*', '', '**', '**/**', 'file/**', '**/*.ts', '/a/**/b?', '**/**/x', '**/x/**', 'x[1]{}\\|.$+^()', 'file**/x', 'abc/💡/**'];
  const expressions = patterns.map(pattern => api.globToRegExp(pattern).source);
  assert.deepEqual(api.resolveGuestFolders(['C:/a', 'c:/b', 'C:\\a'], 'C:\\', win32), ['C:\\a', 'c:\\b']);
  assert.equal((await run('write', 'outside/new', 'no')).code, 'BAD_PATH');
  assert.equal((await run('write', '~/data/config', 'value')).ok, true);
  assert.equal((await run('read', '~/data/config')).result.content, 'value');
  const results = await Promise.all([run('list', '.'), run('read', '../no'), run('stat', 'missing'), run('read', '~/other')]);
  const changed = Promise.withResolvers();
  const watch = createGuestPackageWatch({ listFolderInstalls: async () => [root], onChange: changed.resolve, pollMs: 20 });
  try {
    await watch.sync();
    const timer = setTimeout(() => changed.reject(new Error('missing asset event')), 4000);
    try {
      await writeFile(join(root, 'panel.js'), 'document.title="Updated"');
      assert.equal(await changed.promise, root);
    } finally { clearTimeout(timer); }
  } finally { watch.stop(); }
  const guest = { ...panel, packageRoot: root, source: 'path', capabilityGrants: [] };
  await writeExtensionStore(persistPath, { paths: [root] });
  const events = [];
  const app = express();
  registerGuestAvailabilityRoutes(app, { persistPath, loadGuest: async () => guest, announce: () => events.push('announce'),
    activated: async id => events.push(id), deactivated: async event => events.push(event) });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const send = async (path, body) => (await fetch(`http://127.0.0.1:${server.address().port}/api/guests/${guest.id}/${path}`, {
      method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
    })).status;
    assert.equal(await send('folders', { folders: ['relative'] }), 400);
    assert.equal(await send('folders', { folders: [home] }), 200);
    assert.equal(await send('enabled', { enabled: false }), 200);
    assert.equal(await send('notify-enabled', { enabled: true }), 403);
    assert.deepEqual(events, ['announce', { guestId: guest.id, guestName: guest.name }]);
    return { events, expressions, results, folders: [readUploadFolders(JSON.stringify([root, root])), readInstallFolders(['relative'])] };
  } finally { server.close(); }
}
try {
  const current = await exercise(path => require.resolve(`@openchamber/web/server/${path}`));
  await rm(home, { recursive: true });
  assert.deepEqual(current, await exercise(path => resolve(reference, path)));
  console.log('Guest glob semantics, filesystem scopes, watched HTML assets, folder updates and activation match');
} finally { await rm(home, { recursive: true, force: true }); }
