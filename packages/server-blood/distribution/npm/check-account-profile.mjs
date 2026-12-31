import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/adapters', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/adapters/${name}.js`);
const { createProfileAdapter } = await load('profile');
const { createSnippetsAdapter } = await load('snippets');
const { fileItem, jsonItem } = await load('support');
const root = await fs.mkdtemp(path.join(tmpdir(), 'sync-profile-'));
try {
  const snippets = createSnippetsAdapter({ openCodeConfigDir: root });
  const op = { key: 'global/example.md', scope: 'global', expectedRevision: null, type: 'put', item: fileItem(Buffer.from('example')) };
  const statuses = await snippets.apply([op, op, { ...op, key: 'global/Example.md' }]);
  assert.deepEqual(statuses.map(value => value.result), ['applied', 'changed', 'rejected']);
  const stored = await snippets.read(op.key);
  assert.equal(stored.revision, statuses[0].revision);
  const backup = path.join(root, 'backup');
  await snippets.snapshot(backup);
  assert.equal(await fs.readFile(path.join(backup, 'example.md'), 'utf8'), 'example');
  await snippets.apply([{ ...op, type: 'delete', expectedRevision: stored.revision }]);
  assert.equal((await snippets.list()).items.length, 0);
  let listener;
  const units = { lightThemeId: 'openchamber-light' };
  const profile = createProfileAdapter({ settingsRuntime: {
    readProfile: async () => ({ units, revision: 'r' }),
    subscribeSettingsChanges(fn) { listener = fn; return () => { listener = null; }; },
    async importProfile(next, before) {
      assert.deepEqual(next, units);
      return before === 'r' ? { result: 'applied', revision: 'new' } : { result: 'changed' };
    },
  } });
  let count = 0;
  const stop = profile.watch(() => count++);
  for (const origin of ['save', 'import']) listener({ origin, changedKeys: ['lightThemeId@dark'] });
  listener({ origin: 'save', changedKeys: ['nativeNotificationsEnabled'] });
  assert.equal(count, 1);
  stop();
  assert.equal(listener, null);
  const put = { ...op, key: 'preferences', item: jsonItem(units) };
  const results = await profile.apply([put, { ...put, expectedRevision: 'r' }, op]);
  assert.deepEqual(results.map(value => value.result), ['changed', 'applied', 'rejected']);
  assert.equal(profile.isFirstSyncDefault(put.item), true);
  await profile.snapshot(backup);
  assert.equal((await fs.stat(path.join(backup, 'profile.json'))).mode & 0o777, 0o600);
  console.log(JSON.stringify({ statuses, results }));
} finally {
  await fs.rm(root, { force: true, recursive: true });
}
