import { afterEach, describe, expect, it, vi } from 'vitest';
import fsPromises, { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createProjectConfigRuntime } from '../projects/project-config.js';
import { createScheduledTasksRuntime } from './runtime.js';
import { createScheduledTaskService } from './service.js';

const cleanups = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const REVOKED = Object.assign(new Error('Hub access was revoked on this computer'), { statusCode: 403 });

// The real service, scheduler and task store against a fake OpenCode.
const setUp = async ({ targetSessionId, check, prompt = 'Write it', goalEnabled } = {}) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'oc-run-refusal-'));
  cleanups.push(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));
  vi.stubEnv('OPENCHAMBER_DATA_DIR', root);
  const store = createProjectConfigRuntime({ fsPromises, path, projectsDirPath: root });
  store.configureTaskSyncDevice('device_a');
  const { task } = await store.upsertScheduledTask('proj', {
    name: 'Report', enabled: true, targetSessionId, schedule: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
    execution: { prompt, providerID: 'openai', modelID: 'gpt-5', check, goalEnabled },
  });
  const state = { revoked: false, onLookup: undefined, onReady: undefined, onCheck: undefined, onGoal: undefined, onKnowledge: undefined, onSynthetic: undefined, sessions: 0, commands: 0, prompts: 0 };
  vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input));
    if (pathname === '/api/session/ses_target') await state.onLookup?.();
    if (init.method === 'POST' && pathname === '/api/session') state.sessions += 1;
    if (pathname.endsWith('/synthetic')) await state.onSynthetic?.();
    if (pathname.endsWith('/prompt')) state.prompts += 1;
    if (pathname.endsWith('/command') && init.method === 'POST') {
      state.commands += 1;
      return Response.json({ _tag: 'CommandNotFoundError', name: 'CommandNotFoundError', message: 'Command not found' }, { status: 404 });
    }
    const data = pathname === '/api/session' ? { id: 'ses_run' } : pathname === '/api/session/ses_target' ? { id: 'ses_target', location: { directory: root } } : {};
    return Response.json({ location: { directory: root }, data });
  }));
  const enqueue = vi.fn(async () => {});
  const runCheckCommand = vi.fn(async (command) => {
    await state.onCheck?.();
    return { command, success: true, exitCode: 0, stdout: 'PR #12 is red', capturedBytes: 13 };
  });
  const listProjects = async () => [{ id: 'proj', path: root }];
  const runtime = createScheduledTasksRuntime({
    projectConfigRuntime: store, messageQueueRuntime: { enqueue, cancelScheduledTask: async () => {} }, listProjects,
    buildOpenCodeUrl: () => 'http://opencode.test/', getOpenCodeAuthHeaders: () => ({}),
    waitForOpenCodeReady: async () => { await state.onReady?.(); },
    persistSessionGoal: async () => { await state.onGoal?.(); },
    sessionKnowledgeRuntime: { sync: async () => { await state.onKnowledge?.(); return true; } },
    runCheckCommand, isFolderUnreachable: async () => false,
    logger: { info: () => {}, warn: () => {} },
  });
  await runtime.syncProject('proj');
  const service = createScheduledTaskService({
    readSettingsFromDiskMigrated: async () => ({ projects: await listProjects() }),
    sanitizeProjects: (projects) => projects,
    projectConfigRuntime: store, scheduledTasksRuntime: runtime,
  });
  const stored = async () => (await store.listScheduledTasks('proj')).find((entry) => entry.id === task.id);
  return {
    state, enqueue, runCheckCommand, stored,
    revoke: () => { state.revoked = true; },
    moveToAnotherDevice: () => store.importScheduledTask('proj', task.id, {
      input: { name: task.name, schedule: task.schedule, execution: task.execution }, runsOn: 'device_b', enabled: true,
    }, () => true, () => true, () => true),
    remove: () => store.deleteScheduledTask('proj', task.id),
    hubRun: () => service.run('proj', task.id, { fromHub: true, recheck: async () => { if (state.revoked) throw REVOKED; } }),
  };
};

const CHANGES = [
  ['the hub is revoked', (f) => f.revoke(), { statusCode: 403, message: REVOKED.message }],
  ['account sync gives the task to another device', (f) => f.moveToAnotherDevice(), { statusCode: 409, message: 'This task belongs to another machine' }],
  ['the task is deleted', (f) => f.remove(), { statusCode: 404 }],
];

describe('a paired hub\'s Run now that waits after it was accepted', () => {
  it('runs the check and queues the prompt when nothing changes', async () => {
    const fixture = await setUp({ targetSessionId: 'ses_target', check: 'list-prs' });
    await expect(fixture.hubRun()).resolves.toMatchObject({ sessionId: 'ses_target' });
    expect(fixture.runCheckCommand).toHaveBeenCalledTimes(1);
    expect(fixture.enqueue).toHaveBeenCalledTimes(1);
  });

  it.each(CHANGES)('runs no check and queues nothing when %s during the run\'s own session lookup', async (_change, change, refusal) => {
    const fixture = await setUp({ targetSessionId: 'ses_target', check: 'list-prs' });
    fixture.state.onLookup = () => change(fixture);
    await expect(fixture.hubRun()).rejects.toMatchObject(refusal);
    expect(fixture.runCheckCommand).not.toHaveBeenCalled();
    expect(fixture.enqueue).not.toHaveBeenCalled();
    expect((await fixture.stored())?.state.lastStatus).not.toBe('failed');
  });

  it.each(CHANGES)('queues nothing when %s while the check runs', async (_change, change, refusal) => {
    const fixture = await setUp({ targetSessionId: 'ses_target', check: 'list-prs' });
    fixture.state.onCheck = () => change(fixture);
    await expect(fixture.hubRun()).rejects.toMatchObject(refusal);
    expect(fixture.enqueue).not.toHaveBeenCalled();
  });

  it.each(CHANGES)('creates no session when %s while a new-session run waits for OpenCode', async (_change, change, refusal) => {
    const fixture = await setUp();
    fixture.state.onReady = () => change(fixture);
    await expect(fixture.hubRun()).rejects.toMatchObject(refusal);
    expect(fixture.state).toMatchObject({ sessions: 0, prompts: 0 });
  });

  describe.each([
    ['its goal is being created', 'onGoal', { goalEnabled: true }, 0],
    ['the project knowledge is being written', 'onKnowledge', {}, 0],
    ['the goal briefing is being written', 'onSynthetic', { goalEnabled: true }, 0],
    ['an unknown command falls back to plain text', 'onSynthetic', { prompt: '/missing go' }, 1],
  ])('while %s', (_wait, hook, task, commands) => {
    it('sends the prompt when nothing changes', async () => {
      const fixture = await setUp(task);
      await expect(fixture.hubRun()).resolves.toMatchObject({ sessionId: 'ses_run' });
      expect(fixture.state).toMatchObject({ commands, prompts: 1 });
    });

    it.each(CHANGES)('sends no prompt when %s', async (_change, change, refusal) => {
      const fixture = await setUp(task);
      fixture.state[hook] = () => change(fixture);
      await expect(fixture.hubRun()).rejects.toMatchObject(refusal);
      expect(fixture.state).toMatchObject({ commands, prompts: 0 });
    });
  });
});
