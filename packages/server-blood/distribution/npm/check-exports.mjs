import assert from 'node:assert/strict';
import { globSync, statSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from '@openchamber/web';
import * as server from '@openchamber/web/server/index.js';
import { isGitString } from '@openchamber/web/server/lib/git/input-guards.js';
import * as validation from '@openchamber/web/server/lib/gitlab/validation.js';
import * as guards from '@openchamber/web/server/lib/shared/guards.js';
import { discoverSkills } from '@openchamber/web/server/lib/opencode/skills.js';
import { compareVersions } from '@openchamber/web/server/lib/version-order.js';
import { parseServeCliOptions } from '@openchamber/web/server/lib/server-frame/cli-options.js';
import { createKeyFile } from '@openchamber/web/server/lib/account-keys/key-file.js';
import { KeysUnreadableError } from '@openchamber/web/server/vendor/account-core/index.js';
import { collectForwardProxyHeaders } from '@openchamber/web/server/proxy-headers.js';
import { startWebUiServer as runtimeStart } from '@openchamber/web/server/runtime.js';
import { startWebUiServer as bundleStart } from '@openchamber/web/server/bundle.js';

assert.equal(server, api);
for (const name of ['isString', 'isPlainObject', 'isPresent']) {
  assert.equal(typeof validation[name], 'function');
  assert.equal(validation[name], guards[name]);
}
assert.equal(runtimeStart, api.startWebUiServer);
assert.equal(bundleStart, api.startWebUiServer);
const cli = parseServeCliOptions({ argv: ['--port=4321', '--tunnel', 'config'], defaultPort: 3000,
  cloudflareProvider: 'cloudflare', managedLocalMode: 'managed-local' });
assert.equal(cli.port, 4321);
assert.equal(cli.tunnelMode, 'managed-local');
assert.equal(cli.tunnelConfigPath, 'config');
assert.deepEqual(collectForwardProxyHeaders({ cookie: 'private', accept: 'text/plain' }), { accept: 'text/plain' });
const directory = await mkdtemp(join(tmpdir(), 'oc-account-consumer-'));
try {
  const store = createKeyFile(directory);
  const account = store.forAccount('test', 'device');
  const state = { deviceId: 'device', keyspaces: {}, pending: null };
  assert.equal(await account.deviceKeys(false), null);
  const keys = await account.deviceKeys(true);
  assert(keys);
  await account.write(state);
  const reopened = createKeyFile(directory).forAccount('test', 'device');
  assert.deepEqual(await reopened.read(), state);
  assert.deepEqual((await reopened.deviceKeys(false)).encPublicKey, keys.encPublicKey);
  await store.removeAccount('test', 'other-device');
  assert.deepEqual(await account.read(), state);
  await account.remove();
  assert.equal(await account.read(), null);
  await writeFile(store.filePath, '{');
  await assert.rejects(account.read(), KeysUnreadableError);
} finally {
  await rm(directory, { recursive: true, force: true });
}
assert.equal(api.parseArgs(['--port=4321']).port, 4321);
assert.equal(compareVersions('2.11.3', '2.11.2'), 1);
assert.equal(isGitString(null), false);
assert.equal(typeof discoverSkills, 'function');
const base = new URL('./build/server/', import.meta.resolve('@openchamber/web/package.json'));
const files = globSync(['lib/**/*.js', 'vendor/account-core/**/*.js'], { cwd: fileURLToPath(base) })
  .filter(path => !/(^|[\\/])chunk-[^/]+\.js$/.test(path));
// These four take vitest from the program that imports them, and an installation alone has none.
const vitest = (() => { try { return !!import.meta.resolve('vitest'); } catch { return false; } })();
const withVitest = /\/(?:code-in-bait|contract-suite|docker-live-support|escape-suite)\.js$/;
for (const file of files) {
  const subpath = `@openchamber/web/server/${file.replaceAll('\\', '/')}`;
  if (file.replaceAll('\\', '/') === 'lib/message-search/store-worker.js') await assert.rejects(import(subpath), /must run inside a worker thread/);
  else if (!vitest && withVitest.test(subpath)) await assert.rejects(import(subpath), /Cannot find package 'vitest'/);
  else await import(subpath);
  const types = new URL(import.meta.resolve(subpath.replace(/\.js$/, '.d.ts')));
  assert(statSync(types).size, `Empty declarations for ${subpath}`);
}
console.log(`Imported ${files.length} host modules with declarations`);
