import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import * as fs from 'node:fs/promises';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/adapters', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/adapters/${name}.js`);
const { createTasksSyncAdapter } = await load('tasks');
const { jsonItem, fileItem } = await load('support');
const homeDir = await fs.mkdtemp(path.join(tmpdir(), 'sync-tasks-'));
const calls = [];
const scope = `git_${'c'.repeat(32)}`;
const task = { id: 'one', name: 'local', enabled: true, schedule: {}, execution: { useDefaults: true } };
const key = `${scope}/one`;
try {
  const adapter = createTasksSyncAdapter({
    homeDir, deviceId: 'local',
    projectIdentityRuntime: {
      identityIds: () => [scope], projectIdsWithIdentity: () => ['p'], storageIdOf: () => scope,
    },
    scheduledTasksRuntime: { async syncAllProjects() { calls.push('all'); }, async syncProject(id) { calls.push(id); } },
    projectConfigRuntime: {
      configureTaskSyncDevice: (...args) => calls.push(args),
      listSyncTasks: async () => [task, { ...task, id: 'old', loopFile: 'loop.md' }],
      ownsScheduledTask: () => true,
      deletedTasks: {
        list: async () => ({ checkedProjects: [], deleted: [] }),
        record: async (entries, scanned) => { calls.push(scanned); return entries; },
        forget: async values => assert.deepEqual(values, []),
        reopen: async () => calls.push('open'), forgetPresent: async () => calls.push('forget'),
      },
      async importScheduledTask(project, id, value, matches, canonical, available) {
        assert.equal(project, 'p');
        assert.equal(id, 'one');
        assert.equal(value.runsOn, 'local');
        return matches(task) && canonical(task) && available() ? 'applied' : 'changed';
      },
    },
  }, ['old']);
  const listing = await adapter.list();
  assert.deepEqual(listing.deletedKeys, [`${scope}/old`]);
  const { item, revision } = await adapter.read(key);
  assert.deepEqual(item, jsonItem({ ...task, runsOn: 'local' }));
  const op = { type: 'put', key, scope, item, expectedRevision: revision };
  const result = await adapter.apply([op, { ...op, item: jsonItem({ ...task, runsOn: null }) }]);
  assert.deepEqual(result.map(entry => entry.result), ['applied', 'rejected']);
  const loop = { ...op, key: 'loops/loop.md', scope: 'loops', item: fileItem(Buffer.from('test')), expectedRevision: null };
  assert.equal((await adapter.apply([loop]))[0].result, 'applied');
  assert.deepEqual((await adapter.read(loop.key)).item, loop.item);
  const disabled = jsonItem({ ...task, enabled: false, runsOn: null });
  const merged = adapter.merge({ key, base: disabled, local: { item, t: 1, device: 'a' },
    remote: { item: disabled, t: 2, device: 'b' } });
  assert.deepEqual(merged.item, item);
  adapter.release();
  console.log(JSON.stringify({ calls, listing, result }));
} finally {
  await fs.rm(homeDir, { recursive: true, force: true });
}
