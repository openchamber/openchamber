import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(path.resolve(consumer, 'consumer.mjs'));
const root = await fs.mkdtemp(path.join(tmpdir(), 'config-'));
const data = path.join(root, 'settings');
const id = 'local';
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/${name}.js`)));
  const { createProjectConfigRuntime } = await load('projects/project-config');
  const loops = await load('scheduled-tasks/loops');
  const events = [];
  const config = createProjectConfigRuntime({
    fsPromises: fs, path, projectsDirPath: data, createTaskID: () => 'task1',
    switchNotesTodosStorage: async (project, change) => {
      events.push([project, change.enabled, change.file]);
      await change.commit();
    },
  });
  assert.throws(() => config.resolveProjectConfigPath('../x'), /unsupported/);
  await config.updateProjectSetup(id, { projectPath: root, notesTodosInRepository: true });
  assert.equal(await config.resolveNotesTodosFile(id), path.join(root, '.openchamber/notes-todos.json'));
  const foreign = { keep: 'entry' };
  assert.equal(await config.updateSharedProjectEntry(id, root, '__proto__', () => foreign), foreign);
  const view = await config.updateSharedProjectSetup(id, { setupWorktree: ['go'], plansDir: 'local/plans' });
  assert(view.trust.trusted);
  const shared = await config.readSharedProjectFile(root);
  assert.deepEqual(shared.document.__proto__, foreign);
  const task = { name: 'nightly', baseBranch: 'main', runInWorktree: true,
    schedule: { kind: 'once', date: '2027-01-08', time: '07:00', timezone: 'UTC' },
    execution: { prompt: 'run', providerID: 'p', modelID: 'm', agent: 'test' } };
  config.subscribeTasks(hint => events.push(hint));
  await assert.rejects(config.upsertScheduledTask(id, { ...task, baseBranch: 'x\ny' }), /baseBranch/);
  const result = await config.upsertScheduledTask(id, task, { origin: 'user' });
  assert.equal(result.task, result.tasks[0]);
  const filePath = config.resolveProjectConfigPath(id);
  const raw = JSON.parse(await fs.readFile(filePath, 'utf8'));
  raw.scheduledTasks[0].custom = 'retained';
  await fs.writeFile(filePath, JSON.stringify(raw));
  const skip = await config.updateScheduledTaskStateIf(id, result.task.id, () => false, {});
  assert.equal(skip.task, skip.tasks[0]);
  assert(!skip.updated);
  const consumed = await config.updateScheduledTaskStateIf(id, result.task.id, () => true, {}, { consumeOnce: () => true });
  assert.equal(consumed.task.enabled, false);
  assert.equal(JSON.parse(await fs.readFile(filePath, 'utf8')).scheduledTasks[0].custom, 'retained');
  const loop = path.join(root, 'test.md');
  await fs.writeFile(loop, '---\nname: runner\nschedule: "0 0 * * *"\nmodel: p/m\ntimezone: UTC\nagent: test\ncheck: "echo ok"\nenabled: true\n---\nrun\n');
  const definition = loops.parseLoopDefinition(loop);
  assert(definition);
  assert.equal(await config.isLoopCheckApproved(id, loop, 'echo ok'), false);
  await config.setLoopApproval(id, loop, loops.loopFingerprint(definition));
  assert(await config.isLoopCheckApproved(id, loop, 'echo ok'));
  const adopted = await config.reconcileLoopTasks(id, [{ filePath: loop, definition, scope: 'project' }]);
  assert.equal(adopted.length, 2);
  await config.saveScheduledWorktreeCleanup(id, {
    sessionID: 's', ownerPID: 0, phase: 'waiting', branch: null, projectDirectory: root,
    worktreeDirectory: path.join(root, 'tree'), directoryIdentity: 'dir', startedAt: 123,
  });
  await assert.rejects(config.finishScheduledWorktreeCleanup(id, 's', async (_record, resuming) => {
    assert(!resuming);
    throw new Error('interrupted');
  }), /interrupted/);
  assert.equal((await config.listScheduledWorktreeCleanups())[0].ownerPID, 0);
  assert(await config.finishScheduledWorktreeCleanup(id, 's', async (_record, resuming) => assert(resuming)));
  assert.deepEqual(await config.listScheduledWorktreeCleanups(), []);
  await config.deleteScheduledTask(id, result.task.id);
  const output = { events, result, consumed, shared, adopted, tasks: await config.listScheduledTasks(id) };
  await fs.rm(data, { recursive: true });
  await fs.rm(path.join(root, '.openchamber'), { recursive: true });
  return JSON.parse(JSON.stringify(output, (key, value) => ['createdAt', 'updatedAt'].includes(key) ? typeof value : value));
}
try {
  assert.deepEqual(await exercise(file => require.resolve(`@openchamber/web/server/${file}`)), await exercise(file => path.resolve(reference, file)));
  console.log('Config locks, trust, loop approvals, task identity, one-shot state and interrupted cleanup match');
} finally { await fs.rm(root, { force: true, recursive: true }); }
