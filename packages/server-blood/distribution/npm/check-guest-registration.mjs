import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)).href);
  const api = await load('install');
  const { extensionsPersistPath, guestCopiesDir, readExtensionStore } = await load('persist');
  const dir = await mkdtemp(join(tmpdir(), 'registration-'));
  try {
    const root = join(dir, 'plugin');
    const file = extensionsPersistPath(dir);
    const id = 'sample-plugin';
    const panel = { id, name: 'Example', icon: 'window', entry: 'index.html' };
    await mkdir(root);
    await writeFile(join(root, 'package.json'), JSON.stringify({ version: '1.0.0', openchamber: { apiVersion: 1, contributes: { panel } } }));
    await writeFile(join(root, 'index.html'), '<p>Plugin</p>');
    const input = api.parseInstallRequest({ path: ` ${root} ` });
    assert.equal(input.path, root);
    assert.equal((await api.installGuest(input, file)).ok, true);
    const original = (await readExtensionStore(file)).storageIds[id];
    assert(original);
    const twice = await api.installGuest(input, file);
    assert.equal(twice.code, 'already-installed');
    const git = (...args) => execFileSync('git', args, { cwd: root, env: { ...process.env, HOME: dir, GIT_CONFIG_NOSYSTEM: '1' } });
    git('init', '-q');
    git('add', '.');
    const zip = git('archive', '--format=zip', git('write-tree').toString().trim());
    const replaced = await api.installGuestFromZipBuffer(zip, file, { replace: true });
    assert.equal(replaced.replaced, true);
    const saved = await readExtensionStore(file);
    assert.equal(saved.storageIds[id], original);
    assert.equal(saved.portableSources[saved.paths[0]].source.archive, zip.toString('base64'));
    const vault = { available: false };
    assert.deepEqual(await api.uninstallGuest(id, file, { pluginSecretVault: vault }), { ok: true });
    const cancelled = await api.installGuestFromZipBuffer(zip, file, { sync: { id, update: async () => null } });
    assert.equal(cancelled.code, 'changed');
    assert.deepEqual(await readdir(guestCopiesDir(file)), []);
    assert.deepEqual((await readExtensionStore(file)).paths, []);
    assert((await readdir(root)).includes('package.json'));
    const calls = [];
    const archive = await api.downloadZip('https://example.org/a.zip', {
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
      request: async (url, target, limit) => {
        calls.push({ url, target, limit });
        return calls.length === 1 ? { status: 302, location: '/file' } : { status: 200, body: zip };
      },
    });
    assert.equal(archive, zip);
    const sync = await load('sync-store');
    const { extensionDigest, extensionSourceId } = await load('sync-source');
    const source = { type: 'zip', digest: extensionDigest(zip), archive: zip.toString('base64') };
    const item = { id, source, disabled: false, approval: null };
    const key = extensionSourceId(source);
    assert(sync.validExtensionSyncItem(key, item));
    const events = [];
    sync.onSyncedGuestChanged(file, async (guest, active) => events.push([guest, active]));
    const apply = (value, matches) => sync.importSyncedExtension({ persistPath: file }, key, value, matches);
    assert.deepEqual(await apply(item, current => !current), { result: 'applied' });
    assert.deepEqual(await sync.readPortableExtensions(file), [item]);
    assert.deepEqual(await apply(null, current => !current), { result: 'changed' });
    assert.deepEqual(await apply({ ...item, disabled: true }, current => !current.disabled), { result: 'applied' });
    assert.deepEqual(await apply(null, current => current.disabled), { result: 'applied' });
    assert.deepEqual(await sync.readPortableExtensions(file), []);
    assert.deepEqual(await apply(item, current => !current), { result: 'applied' });
    assert.deepEqual(events.map(([, active]) => active), [true, false, false, true]);
    return { twice, cancelled, calls, events };
  } finally { await rm(dir, { force: true, recursive: true }); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Guest path and ZIP replacement, stable storage, rollback, cleanup and redirected download match');
