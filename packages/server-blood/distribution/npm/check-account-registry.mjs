import assert from 'node:assert/strict';
import * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const { createAccountSyncAdapters } = await load('account-sync/adapters/index');
const { createSessionFoldersStore } = await load('session-folders/store');
const dataDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'sync-registry-'));
try {
  const deviceId = 'l'.repeat(16);
  const history = [];
  const sessionFoldersStore = createSessionFoldersStore({ openchamberDataDir: dataDir, fsPromises, path });
  const adapters = createAccountSyncAdapters({
    dataDir, homeDir: dataDir, openCodeConfigDir: path.join(dataDir, 'config'), deviceId, sessionFoldersStore,
    projectConfigRuntime: { configureTaskSyncDevice: (...args) => history.push(args) },
    scheduledTasksRuntime: { async syncAllProjects() { history.push('refresh'); } },
  }, { deviceId, previousDeviceIds: [], incarnation: 'fixture', keyspace: 'account', stagingKey: new Uint8Array(32), canUseSecrets: () => false });
  const names = adapters.map(row => row.namespace);
  assert.equal(new Set(names).size, names.length);
  const byName = name => adapters.find(row => row.namespace === name);
  assert.deepEqual((await byName('ssh-keys').list()).items, []);
  assert.equal(typeof byName('sign-ins').missing, 'function');
  assert.equal(typeof byName('secrets').machineBound, 'function');
  assert.equal(byName('folders').replicas.matches('scope/sessions/peer'), true);
  for (const adapter of adapters) adapter.release?.();
  assert.deepEqual(history, [[deviceId, []], 'refresh', [null]]);
  console.log(JSON.stringify(names));
} finally {
  await fsPromises.rm(dataDir, { recursive: true, force: true });
}
