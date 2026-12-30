import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import type { ScheduledTask } from '../../projects/contracts.js';
import { knowledgePair, taskInput } from '../test-support/knowledge.js';
import { createTasksSyncAdapter } from './tasks.js';

type Pair = Awaited<ReturnType<typeof knowledgePair>>;
type Machine = Pair['b'];

const factory = (machine: Parameters<typeof createTasksSyncAdapter>[0]) => [createTasksSyncAdapter(machine)];
const sessionBound = { name: 'Bound', schedule: taskInput.schedule, execution: { prompt: 'Check' }, targetSessionId: 'ses_bound' };
const loopOf = (machine: Machine, enabled: boolean) => ({ scope: 'user' as const, filePath: path.join(machine.homeDir, '.agents', 'loops', 'report.md'), fingerprint: 'loop', definition: {
  name: taskInput.name, enabled, schedule: { kind: 'cron' as const, cron: '0 23 * * *', timezone: 'UTC' },
  execution: { prompt: taskInput.execution.prompt, providerID: 'provider', modelID: 'model' },
} });
const editedLoop = '---\nname: Loop 0\nschedule: "0 1 * * *"\nmodel: provider/model\n---\nEdited on A.\n';
const deletedFlags = (server: Pair['server']) => server.rows('tasks').map(({ deleted }) => deleted).sort();
const changedRows = async (server: Pair['server'], machine: Machine) => {
  const before = new Map(server.rows('tasks').map(({ oid, version }) => [oid, version]));
  await machine.engine.syncAll();
  return server.rows('tasks').filter(({ oid, version }) => before.get(oid) !== version).map(({ deleted }) => deleted);
};
const recordsFile = (machine: Machine) => path.join(machine.homeDir, 'projects', '.account-sync', 'deleted-tasks.json');
type StoredItem = { baseHash: string | null; localHash: string | null; status: string };
type StoredState = { pausedDeletes?: string[]; items: [string, StoredItem][] };
const forgetUpgradeState = async (machine: Machine, unbasedId?: string, inferredId?: string) => {
  await fs.rm(recordsFile(machine), { force: true });
  const root = path.join(machine.dataDir, 'account-sync');
  for (const entry of await fs.readdir(root)) {
    const file = path.join(root, entry, 'tasks', 'state.json');
    const stored = await fs.readFile(file, 'utf8').catch(() => null);
    if (stored === null) continue;
    const { pausedDeletes: _paused, ...state }: StoredState = JSON.parse(stored);
    const items = state.items.map(([key, item]): [string, StoredItem] => [key, unbasedId !== undefined && key.includes(unbasedId) ? { ...item, baseHash: null, status: 'dirty' }
      : inferredId !== undefined && key.includes(inferredId) ? { ...item, localHash: null, status: 'dirty' } : item]);
    await fs.writeFile(file, JSON.stringify({ ...state, items }));
  }
};
afterEach(() => { vi.restoreAllMocks(); });
const twoCheckouts = (machine: Machine) => machine.projectIdentityRuntime.reconcile([{ id: machine.project, path: machine.projectFolder }, { id: 'path_0', path: path.join(machine.homeDir, 'another-checkout') }]);
const gateRename = (target: string, fail = false) => {
  const rename = fs.rename;
  let release: () => void = () => undefined;
  let reached: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => { release = resolve; });
  const renaming = new Promise<void>((resolve) => { reached = resolve; });
  vi.spyOn(fs, 'rename').mockImplementation(async (from: Parameters<typeof fs.rename>[0], to: Parameters<typeof fs.rename>[1]) => {
    if (to === target) {
      if (fail) throw new Error('disk full');
      reached();
      await opened;
    }
    return rename(from, to);
  });
  return { release, renaming };
};
const heldTaskAndLoops = async (machine: Machine) => {
  const loops = path.join(machine.homeDir, '.agents', 'loops');
  const { task } = await machine.projectConfigRuntime.upsertScheduledTask(machine.project, taskInput);
  await fs.mkdir(loops, { recursive: true });
  for (let index = 0; index < 10; index++) {
    await fs.writeFile(path.join(loops, `loop-${index}.md`), `---\nname: Loop ${index}\nschedule: "0 0 * * *"\nmodel: provider/model\n---\nSummarize changes.\n`);
  }
  await machine.engine.syncAll();
  await machine.projectConfigRuntime.deleteScheduledTask(machine.project, task.id);
  await fs.rm(loops, { recursive: true });
  await machine.engine.syncAll();
  const pending = machine.engine.status().namespaces.tasks?.pendingDeletes;
  expect(pending?.keys.length).toBe(11);
  await fs.mkdir(loops, { mode: 0 });
  return { task, loops, token: pending?.token ?? '' };
};
const adoptByLoop = async (pair: Pair) => {
  const { a, b } = pair;
  const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, enabled: true });
  await a.engine.syncAll();
  await b.engine.syncAll();
  await b.projectConfigRuntime.upsertScheduledTask(b.project, { ...taskInput, id: task.id, enabled: true });
  await b.projectConfigRuntime.upsertScheduledTask(b.project, sessionBound);
  await b.projectConfigRuntime.reconcileLoopTasks(b.project, [loopOf(b, false)]);
  await b.projectConfigRuntime.reconcileLoopTasks(b.project, [loopOf(b, true)]);
  return task;
};

it('keeps a task on the other devices when the checkout holding it is removed', async () => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  try {
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }, { id: 'path_0', path: path.join(b.homeDir, 'another-checkout') }]);
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, enabled: true });
    await a.engine.syncAll();
    await b.engine.syncAll();
    expect(await b.projectConfigRuntime.listScheduledTasks('path_0')).toMatchObject([{ id: task.id }]);
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }]);
    await b.engine.syncAll();
    await a.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ id: task.id, enabled: true }]);
  } finally {
    await pair.stop();
  }
});

it('stops the other device running a task a loop took over next to a session-bound task', async () => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  try {
    const task = await adoptByLoop(pair);
    expect(await changedRows(server, b)).toEqual([true]);
    await a.engine.syncAll();
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toEqual([]);
    expect(await b.projectConfigRuntime.listScheduledTasks(b.project)).toEqual(expect.arrayContaining([expect.objectContaining({ id: task.id, enabled: true, loopFile: loopOf(b, true).filePath })]));
  } finally {
    await pair.stop();
  }
});

it('sends a loop takeover made before the upgrade once, next to a session-bound task', async () => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  try {
    await adoptByLoop(pair);
    await fs.rm(recordsFile(b), { force: true });
    expect(await changedRows(server, b)).toEqual([true]);
    expect(await changedRows(server, b)).toEqual([]);
    await a.engine.syncAll();
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toEqual([]);
  } finally {
    await pair.stop();
  }
});

it.each([{ when: 'after the guard held them', syncFirst: true }, { when: 'before they were synced', syncFirst: false }])('keeps 11 deleted tasks held when one checkout is removed $when', async ({ syncFirst }: { when: string; syncFirst: boolean }) => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  const other = { id: 'path_other', path: path.join(b.homeDir, 'other-checkout') };
  try {
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }, other]);
    const tasks = [{ project: other.id, id: (await b.projectConfigRuntime.upsertScheduledTask(other.id, taskInput)).task.id }];
    for (let index = 0; index < 10; index++) {
      tasks.push({ project: b.project, id: (await b.projectConfigRuntime.upsertScheduledTask(b.project, { ...taskInput, name: `Report ${index}` })).task.id });
    }
    await b.engine.syncAll();
    for (const { project, id } of tasks) await b.projectConfigRuntime.deleteScheduledTask(project, id);
    if (syncFirst) await b.engine.syncAll();
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }]);
    await b.engine.syncAll();
    expect(b.engine.status().namespaces.tasks?.state).toBe('needs-confirmation');
    expect(b.engine.status().namespaces.tasks?.pendingDeletes?.keys.length).toBe(11);
    expect(deletedFlags(server).filter(Boolean)).toEqual([]);
  } finally {
    await pair.stop();
  }
});

it.each([{ base: 'a synced base', unbased: false }, { base: 'no synced base', unbased: true }])('keeps 10 loop deletes from a confirmation pending before the upgrade held, and the inferred task delete unsent, for a task with $base', async ({ unbased }: { base: string; unbased: boolean }) => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  const loops = path.join(b.homeDir, '.agents', 'loops');
  try {
    const { task } = await heldTaskAndLoops(b);
    await forgetUpgradeState(b, unbased ? task.id : undefined);
    await b.projectIdentityRuntime.reconcile([]);
    const upgraded = b.restart();
    await upgraded.syncAll();
    expect(deletedFlags(server).filter(Boolean)).toEqual([]);
    await fs.chmod(loops, 0o755);
    await upgraded.syncAll();
    const pending = upgraded.status().namespaces.tasks?.pendingDeletes;
    expect(pending?.keys.length).toBe(10);
    expect(deletedFlags(server).filter(Boolean)).toEqual([]);
    await upgraded.confirmDeletes('tasks', pending?.token ?? '');
    await upgraded.syncAll();
    expect(deletedFlags(server).filter(Boolean).length).toBe(10);
  } finally {
    await fs.chmod(loops, 0o755).catch(() => undefined);
    await pair.stop();
  }
});

it('keeps held loop deletes held after they could not be read and the held task came back', async () => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  const loops = path.join(b.homeDir, '.agents', 'loops');
  try {
    const { task } = await heldTaskAndLoops(b);
    await b.engine.syncAll();
    expect(b.engine.status().namespaces.tasks?.state).toBe('needs-confirmation');
    await b.projectConfigRuntime.upsertScheduledTask(b.project, { ...taskInput, id: task.id });
    await b.engine.syncAll();
    await fs.chmod(loops, 0o755);
    await b.engine.syncAll();
    expect(b.engine.status().namespaces.tasks?.pendingDeletes?.keys.length).toBe(10);
    expect(deletedFlags(server).filter(Boolean)).toEqual([]);
  } finally {
    await fs.chmod(loops, 0o755).catch(() => undefined);
    await pair.stop();
  }
});

it('keeps the account copy when deleting a task fails to write its checkout', async () => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  try {
    await twoCheckouts(b);
    const { task } = await b.projectConfigRuntime.upsertScheduledTask('path_0', taskInput);
    await b.engine.syncAll();
    gateRename(b.projectConfigRuntime.resolveProjectConfigPath('path_0'), true);
    await expect(b.projectConfigRuntime.deleteScheduledTask('path_0', task.id)).rejects.toThrow('disk full');
    vi.restoreAllMocks();
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }]);
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
  } finally {
    await pair.stop();
  }
});

it('keeps a delete recorded while a listing reads the checkout', async () => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  try {
    const { task } = await b.projectConfigRuntime.upsertScheduledTask(b.project, taskInput);
    await b.engine.syncAll();
    const gate = gateRename(b.projectConfigRuntime.resolveProjectConfigPath(b.project));
    const deleting = b.projectConfigRuntime.deleteScheduledTask(b.project, task.id);
    await gate.renaming;
    const { readFile } = fs;
    vi.spyOn(fs, 'readFile').mockImplementation((...args: Parameters<typeof fs.readFile>) => {
      if (args[0] === recordsFile(b)) gate.release();
      return readFile(...args);
    });
    await Promise.all([deleting, b.adapter('tasks').list()]);
    vi.restoreAllMocks();
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([true]);
  } finally {
    await pair.stop();
  }
});

it('keeps a task saved again under its id after the delete commit was lost, when its checkout is removed', async () => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  try {
    await twoCheckouts(b);
    const { task } = await b.projectConfigRuntime.upsertScheduledTask('path_0', taskInput);
    await b.engine.syncAll();
    await b.projectConfigRuntime.deleteScheduledTask('path_0', task.id);
    b.beforeApply.set('commit-journaled', async () => { throw new Error('commit lost'); });
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
    await b.projectConfigRuntime.upsertScheduledTask('path_0', { ...taskInput, id: task.id });
    await b.restart(true).syncAll();
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }]);
    await b.restart().syncAll();
    expect(deletedFlags(server)).toEqual([false]);
  } finally {
    await pair.stop();
  }
});

it('keeps a task saved again under its id as a session-bound task', async () => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  try {
    const { task } = await b.projectConfigRuntime.upsertScheduledTask(b.project, taskInput);
    await b.engine.syncAll();
    await b.projectConfigRuntime.deleteScheduledTask(b.project, task.id);
    await b.projectConfigRuntime.upsertScheduledTask(b.project, { ...sessionBound, id: task.id });
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
  } finally {
    await pair.stop();
  }
});

it('records no loop takeover made before the upgrade from checkouts it could not all read', async () => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  const checkout = (id: string) => ({ id, path: path.join(b.homeDir, id) });
  const configOf = (id: string) => b.projectConfigRuntime.resolveProjectConfigPath(id);
  try {
    await b.projectIdentityRuntime.reconcile([checkout('path_a_loop'), { id: b.project, path: b.projectFolder }, checkout('path_z_broken')]);
    await b.projectConfigRuntime.upsertScheduledTask(b.project, taskInput);
    await b.engine.syncAll();
    const document: { scheduledTasks: ScheduledTask[] } = JSON.parse(await fs.readFile(configOf(b.project), 'utf8'));
    const loopFile = path.join(b.homeDir, '.agents', 'loops', 'report.md');
    await fs.writeFile(configOf('path_a_loop'), JSON.stringify({ ...document, scheduledTasks: document.scheduledTasks.map((task) => ({ ...task, loopFile })) }));
    await fs.writeFile(configOf('path_z_broken'), '{');
    await fs.rm(recordsFile(b), { force: true });
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
  } finally {
    await pair.stop();
  }
});

it.each([{ away: 'detached', pathOnly: false }, { away: 'known only by its path', pathOnly: true }])('sends a loop takeover made before the upgrade once its checkout, $away at the upgrade, is back', async ({ pathOnly }: { away: string; pathOnly: boolean }) => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  try {
    await adoptByLoop(pair);
    await fs.rm(recordsFile(b), { force: true });
    await (pathOnly ? b.attach(true) : b.projectIdentityRuntime.reconcile([]));
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
    await b.attach();
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([true]);
  } finally {
    await pair.stop();
  }
});

it('sends a delete recorded while offline exactly once after a restart, next to a session-bound task', async () => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  try {
    const { task } = await b.projectConfigRuntime.upsertScheduledTask(b.project, taskInput);
    await b.projectConfigRuntime.upsertScheduledTask(b.project, sessionBound);
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
    const offline = b.restart(true);
    await b.projectConfigRuntime.deleteScheduledTask(b.project, task.id);
    await offline.syncAll();
    expect(offline.status().namespaces.tasks?.state).toBe('error');
    expect(deletedFlags(server)).toEqual([false]);
    const online = b.restart();
    await online.syncAll();
    expect(deletedFlags(server)).toEqual([true]);
    const versions = server.rows('tasks').map(({ version }) => version);
    await online.syncAll();
    expect(server.rows('tasks').map(({ version }) => version)).toEqual(versions);
    expect((await b.projectConfigRuntime.deletedTasks.list()).deleted).toEqual([]);
  } finally {
    await pair.stop();
  }
});

it.each([{ when: 'after a sync', syncFirst: true }, { when: 'before any sync', syncFirst: false }])('keeps a task saved again under a deleted id when its checkout is removed $when', async ({ syncFirst }: { when: string; syncFirst: boolean }) => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  try {
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }, { id: 'path_0', path: path.join(b.homeDir, 'another-checkout') }]);
    const { task } = await b.projectConfigRuntime.upsertScheduledTask('path_0', taskInput);
    await b.engine.syncAll();
    await b.projectConfigRuntime.deleteScheduledTask('path_0', task.id);
    await b.projectConfigRuntime.upsertScheduledTask('path_0', { ...taskInput, id: task.id });
    if (syncFirst) await b.engine.syncAll();
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }]);
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
  } finally {
    await pair.stop();
  }
});

it('keeps a task the account brought back over a recorded delete when its checkout is removed', async () => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  try {
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }, { id: 'path_0', path: path.join(b.homeDir, 'another-checkout') }]);
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, taskInput);
    await a.engine.syncAll();
    await b.engine.syncAll();
    await b.projectConfigRuntime.deleteScheduledTask('path_0', task.id);
    await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, id: task.id, name: 'Updated report' });
    await a.engine.syncAll();
    await b.engine.syncAll();
    expect(await b.projectConfigRuntime.listScheduledTasks('path_0')).toMatchObject([{ id: task.id, name: 'Updated report' }]);
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }]);
    await b.engine.syncAll();
    await a.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ id: task.id, name: 'Updated report' }]);
  } finally {
    await pair.stop();
  }
});

it('keeps a task saved again before the first sync after the upgrade, run offline, when its checkout is removed', async () => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  try {
    await twoCheckouts(b);
    const { task } = await b.projectConfigRuntime.upsertScheduledTask('path_0', taskInput);
    await b.engine.syncAll();
    await b.projectConfigRuntime.deleteScheduledTask('path_0', task.id);
    b.beforeApply.set('commit-journaled', async () => { throw new Error('commit lost'); });
    await b.engine.syncAll();
    await forgetUpgradeState(b);
    await b.projectConfigRuntime.upsertScheduledTask('path_0', { ...taskInput, id: task.id });
    await b.restart(true).syncAll();
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }]);
    await b.restart().syncAll();
    expect(deletedFlags(server)).toEqual([false]);
  } finally {
    await pair.stop();
  }
});

it('keeps a recorded delete waiting while a checkout of its identity cannot be read', async () => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  const broken = { id: 'path_z_broken', path: path.join(b.homeDir, 'path_z_broken') };
  try {
    const { task } = await b.projectConfigRuntime.upsertScheduledTask(b.project, taskInput);
    await b.engine.syncAll();
    await b.projectConfigRuntime.deleteScheduledTask(b.project, task.id);
    await b.projectConfigRuntime.upsertScheduledTask(b.project, { ...sessionBound, id: task.id });
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }, broken]);
    await fs.writeFile(b.projectConfigRuntime.resolveProjectConfigPath(broken.id), '{');
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
  } finally {
    await pair.stop();
  }
});

it('records no takeover for a loop generated in a newly attached checkout next to a synced task with its id', async () => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  const fresh = { id: 'path_1', path: path.join(b.homeDir, 'fresh-checkout') };
  try {
    await twoCheckouts(b);
    await b.projectConfigRuntime.upsertScheduledTask('path_0', { ...taskInput, name: 'Unrelated', id: `loop:user:${taskInput.name}` });
    await b.engine.syncAll();
    await b.projectIdentityRuntime.reconcile([{ id: b.project, path: b.projectFolder }, fresh]);
    await b.projectConfigRuntime.reconcileLoopTasks(fresh.id, [loopOf(b, true)]);
    expect(await b.projectConfigRuntime.listScheduledTasks(fresh.id)).toMatchObject([{ id: `loop:user:${taskInput.name}` }]);
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
  } finally {
    await pair.stop();
  }
});

it('keeps the rest of a confirmed batch held when its commit met an edit from another device', async () => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  const loops = path.join(b.homeDir, '.agents', 'loops');
  try {
    const { token } = await heldTaskAndLoops(b);
    await fs.chmod(loops, 0o755);
    await a.engine.syncAll();
    await b.engine.confirmDeletes('tasks', token);
    b.beforeApply.set('commit-journaled', async () => {
      await fs.writeFile(path.join(a.homeDir, '.agents', 'loops', 'loop-0.md'), editedLoop);
      await a.engine.syncAll();
    });
    await b.engine.syncAll();
    await b.engine.syncAll();
    expect(b.engine.status().namespaces.tasks?.state).toBe('needs-confirmation');
    expect(deletedFlags(server).filter(Boolean)).toEqual([]);
  } finally {
    await fs.chmod(loops, 0o755).catch(() => undefined);
    await pair.stop();
  }
});

it('keeps a delete recorded while an import of the same task finishes', async () => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  try {
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, taskInput);
    await a.engine.syncAll();
    await b.engine.syncAll();
    await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, id: task.id, name: 'Updated report' });
    await a.engine.syncAll();
    const { importScheduledTask } = b.projectConfigRuntime;
    vi.spyOn(b.projectConfigRuntime, 'importScheduledTask').mockImplementationOnce(async (...args: Parameters<typeof importScheduledTask>) => {
      const result = await importScheduledTask(...args);
      await b.projectConfigRuntime.deleteScheduledTask(args[0], args[1]);
      return result;
    });
    await b.engine.syncAll();
    vi.restoreAllMocks();
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([true]);
  } finally {
    await pair.stop();
  }
});

it.each([{ then: 'sends it once the commit goes through', bound: false }, { then: 'keeps it held once the task is saved again as session-bound', bound: true }])('for a pending delete of a task with no synced base, $then', async ({ bound }: { then: string; bound: boolean }) => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  try {
    const { task } = await b.projectConfigRuntime.upsertScheduledTask(b.project, taskInput);
    await b.engine.syncAll();
    await forgetUpgradeState(b, task.id);
    const upgraded = b.restart();
    await b.projectConfigRuntime.deleteScheduledTask(b.project, task.id);
    b.beforeApply.set('commit-journaled', async () => { throw new Error('commit lost'); });
    await upgraded.syncAll();
    if (bound) await b.projectConfigRuntime.upsertScheduledTask(b.project, { ...sessionBound, id: task.id });
    await upgraded.syncAll();
    expect(deletedFlags(server)).toEqual([!bound]);
  } finally {
    await pair.stop();
  }
});

it('records no loop takeover made before the upgrade of a task another device owns', async () => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  try {
    await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, enabled: true });
    await a.engine.syncAll();
    await b.engine.syncAll();
    const configPath = b.projectConfigRuntime.resolveProjectConfigPath(b.project);
    const document: { scheduledTasks: ScheduledTask[] } = JSON.parse(await fs.readFile(configPath, 'utf8'));
    const loopFile = path.join(b.homeDir, '.agents', 'loops', 'report.md');
    await fs.writeFile(configPath, JSON.stringify({ ...document, scheduledTasks: document.scheduledTasks.map((task) => ({ ...task, loopFile })) }));
    await fs.rm(recordsFile(b), { force: true });
    await b.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
  } finally {
    await pair.stop();
  }
});

it('keeps a confirmation pending from before the upgrade when another device edited one of its held loop files', async () => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  const loops = path.join(b.homeDir, '.agents', 'loops');
  try {
    await heldTaskAndLoops(b);
    await a.engine.syncAll();
    await fs.writeFile(path.join(a.homeDir, '.agents', 'loops', 'loop-0.md'), editedLoop);
    await a.engine.syncAll();
    await b.engine.syncAll();
    await forgetUpgradeState(b);
    const upgraded = b.restart();
    await upgraded.syncAll();
    await fs.chmod(loops, 0o755);
    await upgraded.syncAll();
    expect(upgraded.status().namespaces.tasks?.state).toBe('needs-confirmation');
    expect(deletedFlags(server).filter(Boolean)).toEqual([]);
  } finally {
    await fs.chmod(loops, 0o755).catch(() => undefined);
    await pair.stop();
  }
});

it('leaves the other device its task when an older build inferred a delete from a detached checkout and stopped before the push', async () => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  try {
    await twoCheckouts(b);
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, taskInput);
    await a.engine.syncAll();
    await b.engine.syncAll();
    expect(await b.projectConfigRuntime.listScheduledTasks('path_0')).toMatchObject([{ id: task.id }]);
    await b.attach();
    await forgetUpgradeState(b, undefined, task.id);
    const upgraded = b.restart();
    await upgraded.syncAll();
    await a.engine.syncAll();
    expect(deletedFlags(server)).toEqual([false]);
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ id: task.id }]);
    expect(upgraded.status().namespaces.tasks?.state).toBe('idle');
  } finally {
    await pair.stop();
  }
});

it.each([{ point: 'before', written: false }, { point: 'after', written: true }])('settles a delete interrupted $point its checkout write by what the checkout holds', async ({ written }: { point: string; written: boolean }) => {
  const pair = await knowledgePair(factory);
  const { b, server } = pair;
  try {
    await twoCheckouts(b);
    const { task } = await b.projectConfigRuntime.upsertScheduledTask('path_0', taskInput);
    await b.engine.syncAll();
    const checkout = b.projectConfigRuntime.resolveProjectConfigPath('path_0');
    const { rename } = fs;
    let stopped = false;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(fs, 'rename').mockImplementation(async (from: Parameters<typeof fs.rename>[0], to: Parameters<typeof fs.rename>[1]) => {
      if (stopped || (to === checkout && !written)) {
        stopped = true;
        throw new Error('process stopped');
      }
      await rename(from, to);
      if (to === checkout) stopped = true;
    });
    await b.projectConfigRuntime.deleteScheduledTask('path_0', task.id).catch(() => undefined);
    expect(stopped).toBe(true);
    vi.restoreAllMocks();
    await b.attach();
    await b.restart().syncAll();
    expect(deletedFlags(server)).toEqual([written]);
  } finally {
    await pair.stop();
  }
});

it.each([{ then: 'sends a delete made before the restart', edited: false }, { then: 'takes an edit the other device made since over the delete', edited: true }])('after a first import interrupted before its state was saved, $then', async ({ edited }: { then: string; edited: boolean }) => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  try {
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, taskInput);
    await a.engine.syncAll();
    b.beforeApply.set('applied', async () => { throw new Error('process stopped'); });
    await b.engine.syncAll();
    expect(await b.projectConfigRuntime.listScheduledTasks(b.project)).toMatchObject([{ id: task.id }]);
    await b.projectConfigRuntime.deleteScheduledTask(b.project, task.id);
    if (edited) {
      await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, id: task.id, name: 'Updated report' });
      await a.engine.syncAll();
    }
    await b.restart().syncAll();
    await a.engine.syncAll();
    expect(deletedFlags(server)).toEqual([!edited]);
    const left = edited ? [{ id: task.id, name: 'Updated report' }] : [];
    expect(await b.projectConfigRuntime.listScheduledTasks(b.project)).toMatchObject(left);
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject(left);
  } finally {
    await pair.stop();
  }
});

it.each([{ when: 'after', hook: 'applied', written: true }, { when: 'before', hook: 'tasks', written: false }])('settles a delete made after a first import was interrupted twice, the second time $when it wrote an edit from the other device', async ({ hook, written }: { when: string; hook: string; written: boolean }) => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  const stop = async () => { throw new Error('process stopped'); };
  try {
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, taskInput);
    await a.engine.syncAll();
    await b.engine.chooseFirstSync('account');
    b.beforeApply.set('applied', stop);
    await b.engine.syncAll();
    await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, id: task.id, name: 'Updated report' });
    await a.engine.syncAll();
    b.beforeApply.set(hook, stop);
    await b.restart().syncAll();
    expect(await b.projectConfigRuntime.listScheduledTasks(b.project)).toMatchObject([{ id: task.id, name: written ? 'Updated report' : taskInput.name }]);
    await b.projectConfigRuntime.deleteScheduledTask(b.project, task.id);
    await b.restart().syncAll();
    await a.engine.syncAll();
    expect(deletedFlags(server)).toEqual([written]);
    const left = written ? [] : [{ id: task.id, name: 'Updated report' }];
    expect(await b.projectConfigRuntime.listScheduledTasks(b.project)).toMatchObject(left);
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject(left);
  } finally {
    await pair.stop();
  }
});
