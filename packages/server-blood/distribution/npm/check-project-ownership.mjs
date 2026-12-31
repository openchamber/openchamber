import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/projects/${name}.js`)).href);
  const { createScheduledTaskSync } = await load('scheduled-task-sync');
  const { createDeletedTaskRecords } = await load('deleted-task-records');
  const changes = [];
  const project = 'work';
  const task = { id: 'one', enabled: true, runsOn: 'former', state: { count: 1 } };
  const snapshot = { scheduledTasks: [task], rawTasksByID: new Map([[task.id, { extra: 'keep' }]]) };
  const lock = async (id, run) => { assert.equal(id, project); return run(); };
  const sync = createScheduledTaskSync({
    withLock: lock, read: async () => snapshot,
    write: async (id, original, tasks, ids) => {
      assert.equal(original, snapshot);
      snapshot.scheduledTasks = tasks;
      changes.push([id, [...ids]]);
    },
    normalize: input => ({ ...input }), createId: () => 'new',
  });
  const cases = [];
  const { configureTaskSyncDevice, listSyncTasks, importScheduledTask, subscribeTasks } = sync.methods;
  for (const device of [null, 'local']) {
    configureTaskSyncDevice(device, device ? ['former'] : []);
    for (const previous of [null, task, { enabled: false, runsOn: 'foreign', syncEnabled: true },
      { enabled: true, takenOver: true }, { enabled: false, syncEnabled: false }]) {
      for (const options of [{}, { localRunState: true }, { consumedOnce: true }]) {
        for (const enabled of [true, false]) {
          const item = { enabled, runsOn: 'stale' };
          sync.assignOwnership(item, previous, options);
          cases.push([item, sync.mayBeSynced(item), sync.methods.ownsScheduledTask(item)]);
        }
      }
    }
  }
  assert.equal((await listSyncTasks(project))[0], task);
  assert.deepEqual(snapshot.rawTasksByID.get('one'), { extra: 'keep', runsOn: 'local', syncEnabled: true });
  const stop = subscribeTasks(hint => changes.push(hint));
  const apply = valid => importScheduledTask(project, 'one', { input: {}, enabled: true, runsOn: 'foreign' },
    entry => entry === task, () => valid, () => true);
  assert.equal(await apply(false), 'invalid');
  assert.equal(await apply(true), 'applied');
  assert.equal(snapshot.scheduledTasks[0].enabled, false);
  assert.equal(snapshot.scheduledTasks[0].state, task.state);
  stop();
  sync.notifyTasks({ origin: 'user' });
  let doc = null;
  const records = createDeletedTaskRecords('deleted.json', {
    read: async () => structuredClone(doc), write: async (_file, next) => { doc = structuredClone(next); },
    lock: async (_key, _file, run) => run(), lockProject: lock, readTasks: async () => snapshot.scheduledTasks,
    mayBeSynced: sync.mayBeSynced, storageIdOf: id => id,
  });
  const deleted = { scope: project, id: task.id };
  assert.equal((await records.record([{ ...deleted }, deleted], [project, project]))[0], deleted);
  assert(await records.reopen(project, deleted));
  assert.deepEqual(await records.list(), { deleted: [], checkedProjects: [project] });
  const failed = new Error('transaction failed');
  await assert.rejects(records.recordTasks(project, [task], async () => { throw failed; }), error => error === failed);
  assert.deepEqual(doc.pending, []);
  await records.recordTasks(project, [task], async () => {
    assert.deepEqual(doc.pending, [[project, project, task.id]]);
    snapshot.scheduledTasks = [];
  });
  await assert.rejects(records.saveTask(project, task.id, async () => { throw failed; }), error => error === failed);
  assert.deepEqual((await records.list()).deleted, [deleted]);
  await records.saveTask(project, task.id, async () => { snapshot.scheduledTasks = [task]; });
  assert.deepEqual((await records.list()).deleted, []);
  return { changes, cases, doc };
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Scheduled task ownership, device replacement, callbacks, rollback and interrupted deletion recovery match');
