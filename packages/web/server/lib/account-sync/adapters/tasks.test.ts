import fs from 'node:fs/promises';
import path from 'node:path';

import { expect, it } from 'vitest';
import { z } from 'zod';

import { createProjectConfigRuntime } from '../../projects/project-config.js';
import { proveAdapter } from '../test-support/adapter-proof.js';
import { knowledgePair, projectScope, taskInput, type KnowledgeMachine } from '../test-support/knowledge.js';
import { createTasksSyncAdapter } from './tasks.js';
import { parseJsonItem } from './support.js';

const idOf = (key: string) => key.slice(key.indexOf('/') + 1);
const factory = (machine: Parameters<typeof createTasksSyncAdapter>[0]) => [createTasksSyncAdapter(machine)];
proveAdapter({
  namespace: 'tasks', factory,
  async seed({ projectConfigRuntime, project }) {
    const { task } = await projectConfigRuntime.upsertScheduledTask(project, taskInput);
    return `${projectScope}/${task.id}`;
  },
  async edit({ projectConfigRuntime, project }, key) {
    await projectConfigRuntime.upsertScheduledTask(project, { ...taskInput, id: idOf(key), name: 'Updated report' });
  },
  async racingEdit({ projectConfigRuntime, project }, key) {
    await projectConfigRuntime.upsertScheduledTask(project, { ...taskInput, id: idOf(key), execution: { ...taskInput.execution, prompt: 'Summarize tests' } });
  },
  checkMerge(item) {
    expect(parseJsonItem(item, z.record(z.string(), z.json()))).toMatchObject({ name: 'Updated report', execution: { prompt: 'Summarize tests' } });
  },
  async remove({ projectConfigRuntime, project }, key) { await projectConfigRuntime.deleteScheduledTask(project, idOf(key)); },
  async corrupt({ projectConfigRuntime, project }) { await fs.writeFile(projectConfigRuntime.resolveProjectConfigPath(project), '{'); },
});

it('keeps task run state local and transfers the enabled device without starting a second copy', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, taskInput);
    await a.projectConfigRuntime.updateScheduledTaskState(a.project, task.id, { lastStatus: 'success', lastSessionId: 'private_session' });
    await a.engine.syncAll();
    await b.engine.syncAll();
    expect(await b.projectConfigRuntime.listScheduledTasks(b.project)).toMatchObject([{ id: task.id, enabled: false, runsOn: a.deviceId, state: { lastStatus: 'idle' } }]);
    await b.projectConfigRuntime.upsertScheduledTask(b.project, { ...taskInput, id: task.id, enabled: true });
    await b.engine.syncAll();
    await a.engine.syncAll();
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ enabled: false, runsOn: b.deviceId, state: { lastSessionId: 'private_session' } }]);
    expect(await b.projectConfigRuntime.listScheduledTasks(b.project)).toMatchObject([{ enabled: true, runsOn: b.deviceId }]);
  } finally {
    await pair.stop();
  }
});

// B restarted and account sync has not started yet, so its store has no device id.
const restartedBefore = (machine: KnowledgeMachine) => createProjectConfigRuntime({
  fsPromises: fs, path, projectsDirPath: path.join(machine.homeDir, 'projects'), storageIdOf: machine.projectIdentityRuntime.storageIdOf,
});

it('takes a task over when it is enabled before this device knows its id', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, taskInput);
    await a.engine.syncAll();
    await b.engine.syncAll();
    await restartedBefore(b).upsertScheduledTask(b.project, { ...taskInput, id: task.id, enabled: true }, { origin: 'user' });
    await b.engine.syncAll();
    await a.engine.syncAll();
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ enabled: false, runsOn: b.deviceId }]);
    const [onB] = await b.projectConfigRuntime.listScheduledTasks(b.project);
    expect(onB).toMatchObject({ enabled: true });
    expect(onB && b.projectConfigRuntime.ownsScheduledTask(onB)).toBe(true);
  } finally {
    await pair.stop();
  }
});

it('tells the other devices about a pause made before this device knows its id', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    const { task } = await b.projectConfigRuntime.upsertScheduledTask(b.project, taskInput);
    await b.engine.syncAll();
    await a.engine.syncAll();
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ enabled: false, runsOn: b.deviceId, syncEnabled: true }]);
    await restartedBefore(b).upsertScheduledTask(b.project, { ...taskInput, id: task.id, enabled: false }, { origin: 'user' });
    await b.engine.syncAll();
    await a.engine.syncAll();
    const [onA] = await a.projectConfigRuntime.listScheduledTasks(a.project);
    expect(onA).toMatchObject({ enabled: false, runsOn: b.deviceId, syncEnabled: false });
    expect(onA && a.projectConfigRuntime.ownsScheduledTask(onA)).toBe(false);
  } finally {
    await pair.stop();
  }
});

const onceInput = { ...taskInput, schedule: { kind: 'once', date: '2026-01-02', time: '03:04', timezone: 'UTC' } };

type Seed = (a: KnowledgeMachine) => Promise<string>;
it.each([
  ['synced from another device and enabled here', async (a: KnowledgeMachine) => (await a.projectConfigRuntime.upsertScheduledTask(a.project, onceInput)).task.id],
  ['created here', async () => 'created-here'],
])('names this device for a one-time task %s and cut short before it knows its id', async (_case: string, seed: Seed) => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    const id = await seed(a);
    await a.engine.syncAll();
    await b.engine.syncAll();
    const restarted = restartedBefore(b);
    await restarted.upsertScheduledTask(b.project, { ...onceInput, id, enabled: true }, { origin: 'user' });
    await restarted.updateScheduledTaskStateIf(b.project, id, () => true, { lastStatus: 'error' }, { consumeOnce: () => true });
    await restartedBefore(b).updateScheduledTaskState(b.project, id, { nextRunAt: undefined });
    await b.engine.syncAll();
    await a.engine.syncAll();
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ id, enabled: false, runsOn: b.deviceId }]);
  } finally {
    await pair.stop();
  }
});

it.each([
  ['paused later', taskInput, { origin: 'user' } as const, false],
  ['consumed as a one-time task later', onceInput, undefined, false],
  ['paused after another restart', taskInput, { origin: 'user' } as const, true],
  ['consumed as a one-time task after another restart', onceInput, undefined, true],
])('keeps a task taken over before this device knew its id as its own when it is %s', async (_case: string, input: typeof taskInput | typeof onceInput, options: { origin: 'user' } | undefined, restartedAgain: boolean) => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, input);
    await a.engine.syncAll();
    await b.engine.syncAll();
    await restartedBefore(b).upsertScheduledTask(b.project, { ...input, id: task.id, enabled: true }, { origin: 'user' });
    await b.engine.syncAll();
    await a.engine.syncAll();
    const store = restartedAgain ? restartedBefore(b) : b.projectConfigRuntime;
    await store.upsertScheduledTask(b.project, { ...input, id: task.id, enabled: false }, options);
    await b.engine.syncAll();
    await a.engine.syncAll();
    const [onA] = await a.projectConfigRuntime.listScheduledTasks(a.project);
    expect(onA).toMatchObject({ enabled: false, runsOn: b.deviceId, syncEnabled: false });
    expect(onA && a.projectConfigRuntime.ownsScheduledTask(onA)).toBe(false);
  } finally {
    await pair.stop();
  }
});

it.each([
  ['an enabled loop', true], ['a paused loop', false],
])('keeps a task taken over before this device knew its id beside %s of the same name', async (_case: string, loopEnabled: boolean) => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, taskInput);
    await a.engine.syncAll();
    await b.engine.syncAll();
    // Bound to a local session without a model, so it never syncs and B's listing stays incomplete.
    await b.projectConfigRuntime.upsertScheduledTask(b.project, { name: 'Bound', enabled: false, schedule: taskInput.schedule, targetSessionId: 'ses_bound', execution: { prompt: 'Continue' } });
    const filePath = path.join(b.homeDir, '.agents', 'loops', 'report.md');
    const loop = { scope: 'user' as const, filePath, fingerprint: 'loop', definition: {
      name: taskInput.name, enabled: loopEnabled, schedule: { kind: 'cron' as const, cron: '0 23 * * *', timezone: 'UTC' },
      execution: { prompt: 'Loop prompt', providerID: 'provider', modelID: 'model' },
    } };
    const restarted = restartedBefore(b);
    await restarted.upsertScheduledTask(b.project, { ...taskInput, id: task.id, enabled: true }, { origin: 'user' });
    for (const store of [restarted, b.projectConfigRuntime, b.projectConfigRuntime]) {
      await store.reconcileLoopTasks(b.project, [loop]);
      await b.engine.syncAll();
      await a.engine.syncAll();
    }
    expect((await b.adapter('tasks').list()).scopes).toContainEqual({ id: projectScope, complete: false });
    const onB = await b.projectConfigRuntime.listScheduledTasks(b.project);
    expect(onB.filter(({ name }) => name === taskInput.name)).toMatchObject([
      { id: task.id, enabled: true, runsOn: b.deviceId, execution: { prompt: taskInput.execution.prompt } },
      { loopFile: filePath, enabled: loopEnabled },
    ]);
    expect(onB.find(({ id }) => id === task.id)?.loopFile).toBeUndefined();
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ id: task.id, enabled: false, runsOn: b.deviceId, syncEnabled: true }]);
  } finally {
    await pair.stop();
  }
});

it('keeps the enable of another device over an ownership claim made for a paused draft', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, enabled: false });
    await a.engine.syncAll();
    await b.engine.syncAll();
    await b.projectConfigRuntime.upsertScheduledTask(b.project, { ...taskInput, id: task.id, enabled: true }, { origin: 'user' });
    await b.engine.syncAll();
    a.projectConfigRuntime.configureTaskSyncDevice('device_knowledge_a_0001', [a.deviceId]);
    await a.engine.syncAll();
    await b.engine.syncAll();
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ enabled: false, runsOn: b.deviceId, syncEnabled: true }]);
    expect(await b.projectConfigRuntime.listScheduledTasks(b.project)).toMatchObject([{ enabled: true, runsOn: b.deviceId }]);
  } finally {
    await pair.stop();
  }
});

it.each([
  ['the pausing device', 'a'], ['the enabled device', 'b'],
] as const)('pauses a task another device enabled when it is enabled and paused here later and %s merges', async (_case: string, merging: 'a' | 'b') => {
  let clock = Date.now();
  const pair = await knowledgePair(factory, true, () => clock);
  const { a, b } = pair;
  const started = clock;
  const syncAt = async (machine: typeof a, minutes: number) => {
    clock = started + minutes * 60_000;
    await machine.engine.syncAll();
  };
  try {
    const { task } = await b.projectConfigRuntime.upsertScheduledTask(b.project, { ...taskInput, enabled: false });
    await syncAt(b, 0);
    await syncAt(a, 0);
    await b.projectConfigRuntime.upsertScheduledTask(b.project, { ...taskInput, id: task.id, enabled: true }, { origin: 'user' });
    for (const enabled of [true, false]) await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, id: task.id, enabled }, { origin: 'user' });
    if (merging === 'a') await syncAt(b, 1);
    await syncAt(a, 2);
    await syncAt(b, 1);
    await syncAt(a, 3);
    expect(await b.projectConfigRuntime.listScheduledTasks(b.project)).toMatchObject([{ enabled: false, syncEnabled: false }]);
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ enabled: false, syncEnabled: false }]);
  } finally {
    await pair.stop();
  }
});

it('leaves a task with its device when it is enabled and paused again before this device knows its id', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, taskInput);
    await a.engine.syncAll();
    await b.engine.syncAll();
    const restarted = restartedBefore(b);
    await restarted.upsertScheduledTask(b.project, { ...taskInput, id: task.id, enabled: true }, { origin: 'user' });
    await restarted.upsertScheduledTask(b.project, { ...taskInput, id: task.id, enabled: false }, { origin: 'user' });
    await b.engine.syncAll();
    await a.engine.syncAll();
    const [onA] = await a.projectConfigRuntime.listScheduledTasks(a.project);
    expect(onA).toMatchObject({ enabled: false, runsOn: a.deviceId, syncEnabled: false });
  } finally {
    await pair.stop();
  }
});

it('cancels a queued session prompt when ownership moves to another device', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, targetSessionId: 'ses_target' });
    await a.engine.syncAll();
    await b.engine.syncAll();
    await b.projectConfigRuntime.upsertScheduledTask(b.project, { ...taskInput, id: task.id, enabled: true });
    await b.engine.syncAll();
    expect(a.cancelledPrompts).toEqual([]);
    await a.engine.syncAll();
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ enabled: false, targetSessionId: 'ses_target' }]);
    expect(a.cancelledPrompts).toEqual([task.id]);
  } finally {
    await pair.stop();
  }
});

it('syncs raw personal loop files and lists an oversized loop without deleting its remote copy', async () => {
  const pair = await knowledgePair(factory);
  const { a, b, server } = pair;
  const relative = '.agents/loops/report.md';
  const raw = '---\nname: Report\nschedule: "0 0 * * *"\nmodel: provider/model\n---\nSummarize changes.\n';
  try {
    const from = path.join(a.homeDir, relative);
    await fs.mkdir(path.dirname(from), { recursive: true });
    await fs.writeFile(from, raw);
    await a.engine.syncAll();
    await b.engine.syncAll();
    expect(await fs.readFile(path.join(b.homeDir, relative), 'utf8')).toBe(raw);
    await fs.writeFile(from, Buffer.alloc(6_000_000, 'x'));
    await a.engine.syncAll();
    expect(a.engine.status().namespaces.tasks?.skipped).toEqual([expect.objectContaining({ key: 'loops/report.md', reason: 'too-large' })]);
    expect(server.rows('tasks').map(({ deleted }) => deleted)).toEqual([false]);
  } finally {
    await pair.stop();
  }
});

it('places a new task in the first sorted matching checkout', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    await b.projectIdentityRuntime.reconcile([
      { id: b.project, path: b.projectFolder },
      { id: 'path_0', path: path.join(b.homeDir, 'another-checkout') },
    ]);
    const { task } = await a.projectConfigRuntime.upsertScheduledTask(a.project, taskInput);
    await a.engine.syncAll();
    await b.engine.syncAll();
    expect(await b.projectConfigRuntime.listScheduledTasks('path_0')).toMatchObject([{ id: task.id, enabled: false }]);
    expect(await b.projectConfigRuntime.listScheduledTasks(b.project)).toEqual([]);
  } finally {
    await pair.stop();
  }
});

it('merges independent offline edits to a loop field and its prompt', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  const relative = '.agents/loops/report.md';
  const original = '---\nname: Report\nschedule: "0 0 * * *"\nmodel: provider/model\n---\nSummarize changes.\n';
  const left = path.join(a.homeDir, relative);
  const right = path.join(b.homeDir, relative);
  try {
    await fs.mkdir(path.dirname(left), { recursive: true });
    await fs.writeFile(left, original);
    await a.engine.syncAll();
    await b.engine.syncAll();
    await fs.writeFile(left, original.replace('name: Report', 'name: Daily report'));
    await fs.writeFile(right, original.replace('Summarize changes.', 'Summarize tests.'));
    await a.engine.syncAll();
    await b.engine.syncAll();
    await a.engine.syncAll();
    const merged = await fs.readFile(right, 'utf8');
    expect(merged).toContain('name: Daily report');
    expect(merged).toContain('Summarize tests.');
    expect(await fs.readFile(left, 'utf8')).toBe(merged);
  } finally {
    await pair.stop();
  }
});

it('keeps another device\'s task when a same-named loop here would take its id', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  try {
    await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, id: `loop:user:${taskInput.name}` });
    await a.engine.syncAll();
    await b.engine.syncAll();
    const definition = {
      name: taskInput.name, enabled: true, schedule: { kind: 'cron' as const, cron: '0 9 * * *' },
      execution: { prompt: 'Loop prompt', providerID: 'openai', modelID: 'gpt-5' },
    };
    const tasks = await b.projectConfigRuntime.reconcileLoopTasks(b.project, [{ scope: 'user', filePath: path.join(b.homeDir, '.agents', 'loops', 'report.md'), definition }]);
    for (const task of tasks.filter(({ loopFile }) => loopFile)) {
      await b.projectConfigRuntime.updateScheduledTaskState(b.project, task.id, { lastStatus: 'running' });
    }
    await b.engine.syncAll();
    await a.engine.syncAll();
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([
      { id: `loop:user:${taskInput.name}`, enabled: true, execution: { prompt: taskInput.execution.prompt } },
    ]);
  } finally {
    await pair.stop();
  }
});

it('imports a task whose id a local loop already holds and keeps both', async () => {
  const pair = await knowledgePair(factory);
  const { a, b } = pair;
  const id = `loop:user:${taskInput.name}`;
  try {
    const loop = {
      scope: 'user' as const, filePath: path.join(b.homeDir, '.agents', 'loops', 'report.md'),
      definition: {
        name: taskInput.name, enabled: true, schedule: { kind: 'cron' as const, cron: '0 9 * * *' },
        execution: { prompt: 'Loop prompt', providerID: 'openai', modelID: 'gpt-5' },
      },
    };
    await b.projectConfigRuntime.reconcileLoopTasks(b.project, [loop]);
    await b.projectConfigRuntime.updateScheduledTaskState(b.project, id, { lastStatus: 'running', lastRunAt: 111 });
    await a.projectConfigRuntime.upsertScheduledTask(a.project, { ...taskInput, id });
    await a.engine.syncAll();
    await b.engine.syncAll();
    expect(await b.projectConfigRuntime.listScheduledTasks(b.project)).toMatchObject([{ id, loopFile: loop.filePath, state: { lastStatus: 'running' } }]);

    await b.projectConfigRuntime.updateScheduledTaskState(b.project, id, { lastStatus: 'success' });
    await b.engine.syncAll();
    const first = await b.projectConfigRuntime.reconcileLoopTasks(b.project, [loop]);
    await a.engine.syncAll();
    await b.engine.syncAll();
    const second = await b.projectConfigRuntime.reconcileLoopTasks(b.project, [loop]);

    expect(second.map((task) => task.id)).toEqual(first.map((task) => task.id));
    expect(second).toMatchObject([
      { enabled: true, loopFile: loop.filePath, execution: { prompt: 'Loop prompt' }, state: { lastStatus: 'success', lastRunAt: 111 } },
      { id, enabled: false, runsOn: a.deviceId, execution: { prompt: taskInput.execution.prompt } },
    ]);
    expect(second[0]?.id).not.toBe(id);
    expect(second[1]?.loopFile).toBeUndefined();
    expect(await a.projectConfigRuntime.listScheduledTasks(a.project)).toMatchObject([{ id, enabled: true }]);
  } finally {
    await pair.stop();
  }
});

it('syncs the projects again once the store knows this device', async () => {
  const pair = await knowledgePair(() => []);
  const { b } = pair;
  try {
    const { task } = await b.projectConfigRuntime.upsertScheduledTask(b.project, taskInput);
    // Paused, so only the device id can tell whose it is: a task enabled here is always this device's.
    const own = { ...task, enabled: false, runsOn: b.deviceId };
    const ownedAtSync: boolean[] = [];
    expect(b.projectConfigRuntime.ownsScheduledTask(own)).toBe(false);
    createTasksSyncAdapter({ ...b, scheduledTasksRuntime: { ...b.scheduledTasksRuntime, syncAllProjects: async () => { ownedAtSync.push(b.projectConfigRuntime.ownsScheduledTask(own)); } } });
    expect(ownedAtSync).toEqual([true]);
  } finally {
    await pair.stop();
  }
});
