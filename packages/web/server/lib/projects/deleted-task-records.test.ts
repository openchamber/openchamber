import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createProjectConfigRuntime } from './project-config.js';

const project = 'project-test';
const input = { name: 'Report', schedule: { kind: 'daily', times: ['23:00'], timezone: 'UTC' }, execution: { prompt: 'Summarize changes', useDefaults: true } };
let root = '';
const records = () => path.join(root, '.account-sync', 'deleted-tasks.json');
const createRuntime = () => createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: root });

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-deleted-tasks-'));
  await fs.mkdir(path.dirname(records()), { recursive: true });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

it('saves and deletes tasks beside an unreadable sync journal when account sync was never configured', async () => {
  await fs.writeFile(records(), '{');
  const runtime = createRuntime();
  const { task } = await runtime.upsertScheduledTask(project, input);
  await runtime.upsertScheduledTask(project, { ...input, id: task.id, name: 'Renamed' });
  expect(await runtime.listScheduledTasks(project)).toMatchObject([{ id: task.id, name: 'Renamed' }]);
  expect(await runtime.deleteScheduledTask(project, task.id)).toMatchObject({ deleted: true });
  expect(await runtime.listScheduledTasks(project)).toEqual([]);
});

it('records the delete of a synced task after a restart with account sync off', async () => {
  const synced = createRuntime();
  synced.configureTaskSyncDevice('device_a');
  const { task } = await synced.upsertScheduledTask(project, input);
  const restarted = createRuntime();
  await restarted.deleteScheduledTask(project, task.id);
  expect((await restarted.deletedTasks.list()).deleted).toEqual([{ scope: project, id: task.id }]);
});

it('keeps an earlier delete when saving the task again fails to write', async () => {
  const runtime = createRuntime();
  runtime.configureTaskSyncDevice('device_a');
  const { task } = await runtime.upsertScheduledTask(project, input);
  await runtime.deleteScheduledTask(project, task.id);
  const { rename } = fs;
  vi.spyOn(fs, 'rename').mockImplementation(async (from: Parameters<typeof fs.rename>[0], to: Parameters<typeof fs.rename>[1]) => {
    if (to === runtime.resolveProjectConfigPath(project)) throw new Error('disk full');
    return rename(from, to);
  });
  await expect(runtime.upsertScheduledTask(project, { ...input, id: task.id })).rejects.toThrow('disk full');
  expect((await runtime.deletedTasks.list()).deleted).toEqual([{ scope: project, id: task.id }]);
});
