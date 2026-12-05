import fs from 'node:fs/promises';
import path from 'node:path';

import { expect, it } from 'vitest';
import { z } from 'zod';

import { proveAdapter } from '../test-support/adapter-proof.js';
import { knowledgePair, projectScope, taskInput } from '../test-support/knowledge.js';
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
    expect(a.engine.status().namespaces.tasks?.skipped).toEqual([{ key: 'loops/report.md', title: 'loops/report.md', reason: 'too-large' }]);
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
