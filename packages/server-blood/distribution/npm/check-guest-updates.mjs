import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const express = createRequire(resolve(reference, 'server.js'))('express');
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)));
  const updates = await load('updates');
  const persist = await load('persist');
  const { registerGuestUpdateRoutes } = await load('update-routes');
  const { findInstalledGuest } = await load('catalog');
  const dir = await mkdtemp(join(tmpdir(), 'guest-updates-'));
  const persistPath = persist.extensionsPersistPath(dir);
  const id = 'news';
  const local = join(persist.guestCopiesDir(persistPath), id);
  const remote = join(dir, 'remote');
  const origin = { url: remote };
  const changed = [];
  const loadGuest = name => findInstalledGuest(name, persistPath);
  const app = express();
  registerGuestUpdateRoutes(app, { persistPath, loadGuest, resolveGitBinaryForSpawn: () => 'git',
    packageChanged: async name => changed.push(name) });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const post = (path, body) => fetch(`http://127.0.0.1:${server.address().port}/api/guests/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    const versions = ['1.0.0', '1.0.0-alpha.10', '1.0.0-alpha.2', '1.0.0-alpha', '1.0.0-A', '1.0.0+build', '1.0.1', 'invalid'];
    const order = versions.flatMap(a => versions.map(b => updates.compareSemver(a, b)));
    const panel = { id, name: 'News', icon: 'window', entry: 'index.html' };
    for (const [root, version] of [[local, '1.0.0'], [remote, '1.1.0']]) {
      await mkdir(root, { recursive: true });
      await writeFile(join(root, 'index.html'), version);
      await writeFile(join(root, 'package.json'), JSON.stringify({ version, openchamber: { apiVersion: 1, contributes: { panel } } }));
    }
    const git = (...args) => execFileSync('git', args, { cwd: remote, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } });
    git('init', '-q');
    git('add', '.');
    git('-c', 'user.name=Local', '-c', 'user.email=local@example.invalid', 'commit', '-qm', 'version');
    await persist.writeExtensionStore(persistPath, { paths: [local], sources: { [local]: 'git' }, gitOrigins: { [local]: origin } });
    const guest = await loadGuest(id);
    assert.equal(guest.source, 'git');
    assert.equal(updates.withGuestUpdate(guest, persistPath), guest);
    const work = updates.checkGuestUpdate({ guest, origin });
    assert.equal(work, updates.checkGuestUpdate({ guest, origin }));
    assert.equal((await work).available, true);
    assert.equal((await post('updates/check', { force: 1 })).status, 400);
    const result = await (await post('updates/check', { force: true })).json();
    assert.deepEqual(result.updates[id], { version: '1.1.0' });
    assert.notEqual(updates.withGuestUpdate(guest, persistPath), guest);
    const response = await (await post(`${id}/update`)).json();
    assert.equal(response.guest?.version, '1.1.0', JSON.stringify(response.error));
    assert.equal(await readFile(join(local, 'index.html'), 'utf8'), '1.1.0');
    assert.equal(updates.getCachedGuestUpdate(persistPath, guest), null);
    assert.deepEqual(changed, [id]);
    return { order, result, changed };
  } finally { server.close(); await rm(dir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Guest version order, shared check promise, local Git fetch, HTTP update and cache invalidation match');
