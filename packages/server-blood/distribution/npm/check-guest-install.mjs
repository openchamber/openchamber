import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const dir = await mkdtemp(join(tmpdir(), 'guest-install-'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)).href);
  const owners = await load('installation-owners');
  const plugins = await load('opencode-plugin');
  const sockets = await load('sockets');
  const persist = await load('persist');
  const config = persist.extensionsPersistPath(dir);
  const paths = ['first', 'second', 'third'].map(name => join(dir, name));
  for (const [i, path] of paths.entries()) {
    await mkdir(path);
    const panel = { id: i === 0 ? 'alpha' : 'duplicate', name: 'Plugin', icon: 'window', entry: 'index.html' };
    await writeFile(join(path, 'package.json'), JSON.stringify({ apiVersion: 1, contributes: { panel } }));
  }
  await persist.writeExtensionStore(config, { paths });
  await owners.pinLegacyInstallations(config);
  const pinned = (await persist.readExtensionStore(config)).installedIds;
  assert.deepEqual(pinned, { [paths[0]]: 'alpha' });
  const folder = join(paths[0], 'plugin');
  await mkdir(folder);
  const fs = await import('node:fs/promises');
  await writeFile(join(folder, 'package.json'), JSON.stringify({
    name: 'plugin', exports: { './server': { types: './types.d.ts', node: { import: './plugin.mjs' } } },
  }));
  const target = join(folder, 'plugin.mjs');
  await symlink('../package.json', target);
  const plugin = () => plugins.resolveOpenCodePluginFolder(fs, paths[0], 'plugin');
  assert.equal(await plugin(), null);
  await rm(target);
  await writeFile(target, 'export default {}');
  assert.equal(await plugin(), folder);
  const delivery = [null, 'http://[::1]:8080', 'https://example.org', 'invalid'].map(origin =>
    plugins.openCodePluginDelivery({ external: true, origin, ownsConfigFile: false }));
  const attempts = [];
  const bindings = ['one', 'two'].map(id => ({ id, candidatesByPlatform: { linux: ['~/absent', '~\\active'] } }));
  const env = await sockets.resolveServiceSocketEnv(bindings, { two: ' ~/manual ' }, {
    home: dir, platform: 'linux', access: async path => {
      attempts.push(path);
      if (path.endsWith('absent')) throw new Error('not accessible');
    },
  });
  assert.deepEqual(env, { one: join(dir, 'active'), two: join(dir, 'manual') });
  assert.equal(attempts.length, 2);
  for (const path of paths) await rm(path, { recursive: true, force: true });
  return { pinned, delivery, attempts, env };
}
try {
  assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
  console.log('Unambiguous guest ownership, nested plugin exports, symlink boundaries and socket overrides match');
} finally {
  await rm(dir, { recursive: true, force: true });
}
