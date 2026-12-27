import { describe, expect, it, onTestFinished, vi } from 'vitest';
import os from 'os';
import path from 'path';
import { mkdtemp, rm, readFile, writeFile } from 'fs/promises';
import { createProjectConfigRuntime } from './project-config.js';
import { createProjectIdFromPath } from './project-id.js';
import { speedUpClock } from '../../../test/short-deadlines.js';

const createRuntime = async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'oc-scheduled-project-config-'));
  const runtime = createProjectConfigRuntime({
    fsPromises: await import('fs/promises'),
    path,
    projectsDirPath: tempRoot,
    createTaskID: () => 'task-fixed-id',
  });
  return {
    runtime,
    tempRoot,
    cleanup: async () => {
      await rm(tempRoot, { recursive: true, force: true });
    },
  };
};

describe('project-config runtime', () => {
  it('keeps an imported loop separate from an authored task with the same name', async () => {
    const { runtime, cleanup } = await createRuntime();
    const execution = { prompt: 'Summarize changes', providerID: 'provider', modelID: 'model' };
    const schedule = { kind: 'cron', cron: '0 0 * * *', timezone: 'UTC' };
    try {
      const { task } = await runtime.upsertScheduledTask('project-test', { name: 'Report', schedule, execution });
      const loop = {
        scope: 'user', filePath: '/loop/report.md', accountImportId: 'loop:account:report',
        definition: { name: task.name, schedule, execution, enabled: false },
      };
      expect(await runtime.reconcileLoopTasks('project-test', [loop])).toMatchObject([
        { id: task.id, enabled: true }, { id: loop.accountImportId, loopFile: loop.filePath, enabled: false },
      ]);
      expect((await runtime.listScheduledTasks('project-test')).find(({ id }) => id === task.id)?.loopFile).toBeUndefined();
    } finally {
      await cleanup();
    }
  });

  it('imports authored task definitions under the store lock without enabling them', async () => {
    const { runtime, cleanup } = await createRuntime();
    const incoming = {
      input: { name: 'Report', schedule: { kind: 'daily', time: '23:00', timezone: 'UTC' }, execution: { prompt: 'Summarize changes', useDefaults: true } },
      runsOn: 'device_a', enabled: true,
    };
    const hints = [];
    runtime.configureTaskSyncDevice('device_b');
    const stop = runtime.subscribeTasks((hint) => hints.push(hint));
    try {
      const empty = (current) => current === null;
      expect(await runtime.importScheduledTask('project-test', 'preserved', incoming, empty, () => true, () => true)).toBe('applied');
      expect(await runtime.importScheduledTask('project-test', 'preserved', null, empty, () => true, () => true)).toBe('changed');
      expect(await runtime.listSyncTasks('project-test')).toMatchObject([{ id: 'preserved', enabled: false, runsOn: 'device_a' }]);
      expect(runtime.ownsScheduledTask((await runtime.listSyncTasks('project-test'))[0])).toBe(false);
      await runtime.upsertScheduledTask('project-test', { ...incoming.input, id: 'preserved', enabled: true }, { origin: 'user' });
      expect(await runtime.listSyncTasks('project-test')).toMatchObject([{ enabled: true, runsOn: 'device_b' }]);
      expect(runtime.ownsScheduledTask((await runtime.listSyncTasks('project-test'))[0])).toBe(true);
      expect(hints).toEqual([undefined, { origin: 'user' }]);
    } finally {
      stop();
      await cleanup();
    }
  });

  it.each([
    ['claim', 'stop'], ['claim', 'timeout'], ['discard', 'stop'],
    ['discard', 'timeout'], ['clear', 'stop'], ['clear', 'timeout'],
  ])('keeps the journal when %s waits on the project lock and %s cancels', async (stage, cause) => {
    const { runtime, tempRoot, cleanup } = await createRuntime();
    const fsPromises = await import('fs/promises');
    const lockPath = `${runtime.resolveProjectConfigPath('project-test')}.lock`;
    const blocked = Promise.withResolvers();
    const controller = new AbortController();
    const holdLock = () => writeFile(lockPath, JSON.stringify({ pid: process.pid, at: Date.now() }));
    const lockedRuntime = createProjectConfigRuntime({
      fsPromises: {
        ...fsPromises,
        open: async (...args) => {
          try { return await fsPromises.open(...args); }
          catch (error) { if (error?.code === 'EEXIST') blocked.resolve(); throw error; }
        },
      },
      path, projectsDirPath: tempRoot,
    });
    const record = {
      projectDirectory: tempRoot, worktreeDirectory: path.join(tempRoot, 'run'), directoryIdentity: '1:2',
      sessionID: 'ses_cancelled', branch: 'openchamber/run', startedAt: 1, ownerPID: process.pid, phase: 'waiting',
    };
    const remove = vi.fn(async () => { if (stage === 'clear') await holdLock(); });
    try {
      await runtime.saveScheduledWorktreeCleanup('project-test', record);
      if (stage !== 'clear') await holdLock();
      const result = lockedRuntime.finishScheduledWorktreeCleanup('project-test', record.sessionID,
        stage === 'discard' ? null : remove, { signal: controller.signal }).catch((error) => error);
      await blocked.promise;
      controller.abort(new DOMException('Cleanup cancelled', cause === 'stop' ? 'AbortError' : 'TimeoutError'));
      await fsPromises.unlink(lockPath);
      expect(await result).toBeInstanceOf(Error);
      expect(remove).toHaveBeenCalledTimes(stage === 'clear' ? 1 : 0);
      const records = await runtime.listScheduledWorktreeCleanups();
      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject(stage === 'clear' ? { phase: 'removing', ownerPID: 0 } : { phase: 'waiting' });
      await runtime.finishScheduledWorktreeCleanup('project-test', record.sessionID, async () => {});
      expect(await runtime.listScheduledWorktreeCleanups()).toEqual([]);
    } finally { await cleanup(); }
  });

  it('journals each cleanup, excludes concurrent finalizers and resumes partial removal', async () => {
    const { runtime, tempRoot, cleanup } = await createRuntime();
    const fsPromises = await import('fs/promises');
    const reopened = createProjectConfigRuntime({ fsPromises, path, projectsDirPath: tempRoot });
    const file = path.join(tempRoot, 'project-test.json');
    const base = {
      projectDirectory: path.join(tempRoot, 'repo'), worktreeDirectory: path.join(tempRoot, 'run-1'),
      directoryIdentity: '1:2', sessionID: 'ses_run_1', branch: 'openchamber/run-1',
      startedAt: 1, ownerPID: process.pid, phase: 'waiting',
    };
    try {
      await writeFile(file, JSON.stringify({ version: 1, scheduledTasks: [], custom: { keep: true } }));
      await runtime.saveScheduledWorktreeCleanup('project-test', base);
      await runtime.saveScheduledWorktreeCleanup('project-test', {
        ...base, worktreeDirectory: path.join(tempRoot, 'run-2'), sessionID: 'ses_run_2', branch: 'openchamber/run-2',
      });
      expect(await reopened.listScheduledWorktreeCleanups()).toHaveLength(2);
      const entered = Promise.withResolvers();
      const release = Promise.withResolvers();
      const remove = vi.fn(async () => { entered.resolve(); await release.promise; });
      const first = runtime.finishScheduledWorktreeCleanup('project-test', base.sessionID, remove);
      await entered.promise;
      expect(await reopened.finishScheduledWorktreeCleanup('project-test', base.sessionID, remove)).toBe(false);
      expect(remove).toHaveBeenCalledTimes(1);
      release.resolve();
      await first;
      const [second] = await reopened.listScheduledWorktreeCleanups();
      expect(second.sessionID).toBe('ses_run_2');
      await expect(reopened.finishScheduledWorktreeCleanup('project-test', second.sessionID, async () => {
        throw new Error('Branch removal failed');
      })).rejects.toThrow('Branch removal failed');
      expect((await runtime.listScheduledWorktreeCleanups())[0]).toMatchObject({ phase: 'removing', ownerPID: 0 });
      expect(await runtime.finishScheduledWorktreeCleanup('project-test', second.sessionID, null)).toBe(false);
      await runtime.finishScheduledWorktreeCleanup('project-test', second.sessionID, async () => {});
      expect(await reopened.listScheduledWorktreeCleanups()).toEqual([]);
      expect(JSON.parse(await readFile(file, 'utf8')).custom).toEqual({ keep: true });
    } finally { await cleanup(); }
  });

  it('keeps valid cleanups usable beside a malformed record', async () => {
    const { runtime, tempRoot, cleanup } = await createRuntime();
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const record = {
      projectDirectory: tempRoot, worktreeDirectory: path.join(tempRoot, 'run'), directoryIdentity: '1:2',
      sessionID: 'ses_valid', branch: 'openchamber/run', startedAt: 1, ownerPID: process.pid, phase: 'waiting',
    };
    try {
      await writeFile(path.join(tempRoot, 'project-test.json'), JSON.stringify({
        scheduledWorktreeCleanups: [null, { ...record, projectID: 'project-test' }],
      }));
      expect(await runtime.listScheduledWorktreeCleanups()).toHaveLength(1);
      await runtime.finishScheduledWorktreeCleanup('project-test', record.sessionID, async () => {});
      expect(await runtime.listScheduledWorktreeCleanups()).toEqual([]);
      expect(warning).toHaveBeenCalled();
    } finally { warning.mockRestore(); await cleanup(); }
  });

  it('preserves cleanup records when their atomic write fails', async () => {
    const { runtime, tempRoot, cleanup } = await createRuntime();
    const fsPromises = await import('fs/promises');
    const record = {
      projectDirectory: tempRoot, worktreeDirectory: path.join(tempRoot, 'run'), directoryIdentity: '1:2',
      sessionID: 'ses_1', branch: 'openchamber/run', startedAt: 1, ownerPID: process.pid, phase: 'waiting',
    };
    try {
      await runtime.saveScheduledWorktreeCleanup('project-test', record);
      const failing = createProjectConfigRuntime({
        fsPromises: { ...fsPromises, writeFile: async () => { throw new Error('Disk is full'); } },
        path, projectsDirPath: tempRoot,
      });
      await expect(failing.saveScheduledWorktreeCleanup('project-test', { ...record, sessionID: 'ses_2' })).rejects.toThrow('Disk is full');
      expect((await runtime.listScheduledWorktreeCleanups())[0].sessionID).toBe('ses_1');
    } finally { await cleanup(); }
  });

  it('round-trips target tasks, terminal states and agent-only overrides without changing legacy model requirements', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const input = { name: 'Reuse', enabled: true, targetSessionId: 'ses_target', schedule: { kind: 'daily', time: '09:00' }, execution: { prompt: 'Continue', agent: 'plan' } };
      const saved = await runtime.upsertScheduledTask('project-test', input);
      for (const lastStatus of ['queued', 'sent', 'skipped', 'failed', 'cancelled']) {
        await runtime.updateScheduledTaskState('project-test', saved.task.id, { lastStatus, lastSessionId: 'ses_target' });
        expect((await runtime.listScheduledTasks('project-test'))[0]).toMatchObject({ targetSessionId: 'ses_target', state: { lastStatus, lastSessionId: 'ses_target' } });
      }
      await expect(runtime.upsertScheduledTask('project-test', { ...input, targetSessionId: '../bad' })).rejects.toThrow('targetSessionId is invalid');
      await expect(runtime.upsertScheduledTask('project-test', { ...input, targetSessionId: '' })).rejects.toThrow('execution.providerID is required');
    } finally { await cleanup(); }
  });
  it('creates and persists a scheduled task', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const result = await runtime.upsertScheduledTask('project-test', {
        name: 'Nightly digest',
        enabled: true,
        schedule: {
          kind: 'daily',
          time: '09:30',
          timezone: 'UTC',
        },
        execution: {
          prompt: 'Summarize repository changes',
          providerID: 'openai',
          modelID: 'gpt-4.1',
        },
      });

      expect(result.created).toBe(true);
      expect(result.task.id).toBe('task-fixed-id');
      const reloaded = await runtime.listScheduledTasks('project-test');
      expect(reloaded).toHaveLength(1);
      expect(reloaded[0].name).toBe('Nightly digest');
      expect(reloaded[0].schedule.timezone).toBe('UTC');
      expect(reloaded[0].schedule.times).toEqual(['09:30']);
    } finally {
      await cleanup();
    }
  });

  it('accepts a task that follows the session defaults without a model, and still needs one when pinned', async () => {
    const { runtime, cleanup } = await createRuntime();
    const task = (execution) => ({
      name: 'Follow defaults',
      enabled: true,
      schedule: { kind: 'daily', time: '09:30', timezone: 'UTC' },
      execution: { prompt: 'Summarize', ...execution },
    });
    try {
      const result = await runtime.upsertScheduledTask('project-test', task({ useDefaults: true }));
      expect(result.task.execution).toEqual({ prompt: 'Summarize', useDefaults: true });
      await expect(runtime.upsertScheduledTask('project-test', task({}))).rejects.toThrow('execution.providerID is required');
    } finally {
      await cleanup();
    }
  });

  it('round-trips the branch and isolation a task runs with (#1959)', async () => {
    const { runtime, cleanup } = await createRuntime();
    const base = {
      name: 'Nightly review',
      enabled: true,
      schedule: { kind: 'daily', time: '09:30', timezone: 'UTC' },
      execution: { prompt: 'Review the diff', providerID: 'openai', modelID: 'gpt-4.1' },
    };
    try {
      // Absent by default: an existing task keeps running in the checkout.
      const plain = await runtime.upsertScheduledTask('project-test', base);
      expect(plain.task.runInWorktree).toBeUndefined();
      expect(plain.task.baseBranch).toBeUndefined();

      const isolated = await runtime.upsertScheduledTask('project-test', {
        ...base,
        id: plain.task.id,
        runInWorktree: true,
        baseBranch: 'release/2.5',
      });
      expect(isolated.task).toMatchObject({ runInWorktree: true, baseBranch: 'release/2.5' });

      // Persisted, not just echoed back.
      const reloaded = await runtime.listScheduledTasks('project-test');
      expect(reloaded.find((task) => task.id === plain.task.id)).toMatchObject({
        runInWorktree: true,
        baseBranch: 'release/2.5',
      });

      // A branch with a space is not a ref, and says so instead of failing at 3am.
      await expect(runtime.upsertScheduledTask('project-test', { ...base, baseBranch: 'feature/with space' }))
        .rejects.toThrow('baseBranch is invalid: a branch name cannot contain spaces or control characters');

      // Turning isolation off keeps the pick for the next time it is on.
      const off = await runtime.upsertScheduledTask('project-test', {
        ...base,
        id: plain.task.id,
        runInWorktree: false,
      });
      expect(off.task.runInWorktree).toBeUndefined();
      expect(off.task.baseBranch).toBe('release/2.5');

      // Cleanup is on unless the task says otherwise, and the choice survives a
      // reload; switching it back on drops the flag instead of storing true.
      const keeping = await runtime.upsertScheduledTask('project-test', {
        ...base,
        id: plain.task.id,
        runInWorktree: true,
        cleanupWorktree: false,
      });
      expect(keeping.task.cleanupWorktree).toBe(false);
      const keepingReloaded = await runtime.listScheduledTasks('project-test');
      expect(keepingReloaded.find((task) => task.id === plain.task.id)?.cleanupWorktree).toBe(false);

      await runtime.upsertScheduledTask('project-test', {
        ...keepingReloaded[0],
        runInWorktree: false,
      });
      const disabledReloaded = await runtime.listScheduledTasks('project-test');
      expect(disabledReloaded[0].runInWorktree).toBeUndefined();
      expect(disabledReloaded[0].cleanupWorktree).toBe(false);

      await runtime.upsertScheduledTask('project-test', {
        ...disabledReloaded[0],
        runInWorktree: true,
      });
      const enabledReloaded = await runtime.listScheduledTasks('project-test');
      expect(enabledReloaded[0]).toMatchObject({ runInWorktree: true, cleanupWorktree: false });

      const cleaned = await runtime.upsertScheduledTask('project-test', {
        ...base,
        id: plain.task.id,
        runInWorktree: true,
        cleanupWorktree: true,
      });
      expect(cleaned.task.cleanupWorktree).toBeUndefined();
    } finally {
      await cleanup();
    }
  });

  it('rejects an oversized source branch without changing the stored task', async () => {
    const { runtime, tempRoot, cleanup } = await createRuntime();
    const input = {
      name: 'Review', enabled: false, runInWorktree: true,
      baseBranch: `feature/${'x'.repeat(192)}`,
      schedule: { kind: 'daily', time: '09:00' },
      execution: { prompt: 'Review', useDefaults: true },
    };
    try {
      const saved = await runtime.upsertScheduledTask('project-test', input);
      expect((await runtime.listScheduledTasks('project-test'))[0].baseBranch).toBe(input.baseBranch);
      const before = await readFile(path.join(tempRoot, 'project-test.json'), 'utf8');
      await expect(runtime.upsertScheduledTask('project-test', {
        ...input, id: saved.task.id, baseBranch: `${input.baseBranch}x`,
      })).rejects.toThrow('baseBranch is invalid: at most 200 characters, got 201');
      expect(await readFile(path.join(tempRoot, 'project-test.json'), 'utf8')).toBe(before);
    } finally {
      await cleanup();
    }
  });

  it.each([
    ['prompt', 20_000, (task, value) => ({ ...task, execution: { ...task.execution, prompt: value } }), 'execution.prompt is invalid: at most 20000 characters, got 20001'],
    ['name', 80, (task, value) => ({ ...task, name: value }), 'task.name is invalid: at most 80 characters, got 81'],
  ])('refuses a %s over the limit on create and update, and saves one at the limit whole', async (_field, limit, withValue, message) => {
    const { runtime, tempRoot, cleanup } = await createRuntime();
    const input = {
      name: 'Digest', enabled: false, schedule: { kind: 'daily', time: '09:00' },
      execution: { prompt: 'Summarise', useDefaults: true },
    };
    const file = path.join(tempRoot, 'project-test.json');
    try {
      await expect(runtime.upsertScheduledTask('project-test', withValue(input, 'x'.repeat(limit + 1)))).rejects.toThrow(message);
      expect(await runtime.listScheduledTasks('project-test')).toEqual([]);
      await expect(readFile(file, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });

      const saved = await runtime.upsertScheduledTask('project-test', withValue(input, 'x'.repeat(limit)));
      const stored = await readFile(file, 'utf8');
      expect(JSON.stringify(JSON.parse(stored).scheduledTasks[0])).toContain('x'.repeat(limit));

      await expect(runtime.upsertScheduledTask('project-test', {
        ...withValue(input, 'y'.repeat(limit + 1)), id: saved.task.id,
      })).rejects.toThrow(message);
      expect(await readFile(file, 'utf8')).toBe(stored);
    } finally {
      await cleanup();
    }
  });

  it('counts the limit after trimming, as the stored value is measured', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const saved = await runtime.upsertScheduledTask('project-test', {
        name: ` ${'n'.repeat(80)} `, enabled: false, schedule: { kind: 'daily', time: '09:00' },
        execution: { prompt: `\n${'p'.repeat(20_000)}\n`, useDefaults: true },
      });
      expect(saved.task.name).toHaveLength(80);
      expect(saved.task.execution.prompt).toHaveLength(20_000);
    } finally {
      await cleanup();
    }
  });

  it('still lists a stored task whose prompt or name is over the limit, cut to it', async () => {
    const { runtime, tempRoot, cleanup } = await createRuntime();
    try {
      await writeFile(path.join(tempRoot, 'project-test.json'), JSON.stringify({
        version: 1,
        scheduledTasks: [{
          id: 'task-long', name: 'n'.repeat(100), enabled: false, schedule: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
          execution: { prompt: 'p'.repeat(23_499), useDefaults: true },
        }],
      }));
      const [listed] = await runtime.listScheduledTasks('project-test');
      expect(listed.id).toBe('task-long');
      expect(listed.name).toHaveLength(80);
      expect(listed.execution.prompt).toHaveLength(20_000);
    } finally {
      await cleanup();
    }
  });

  it('rejects invalid cron expressions', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      await expect(runtime.upsertScheduledTask('project-test', {
        name: 'Invalid cron task',
        enabled: true,
        schedule: {
          kind: 'cron',
          cron: 'invalid cron',
          timezone: 'UTC',
        },
        execution: {
          prompt: 'Run checks',
          providerID: 'openai',
          modelID: 'gpt-4.1',
        },
      })).rejects.toThrow('schedule.cron is invalid');
    } finally {
      await cleanup();
    }
  });

  it('writes only the device of a task it claims for sync and keeps the rest of the stored record', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const projectID = 'path_claim';
      const filePath = runtime.resolveProjectConfigPath(projectID);
      const claimed = {
        id: 'claimed', name: 'nightly', enabled: true, runsOn: 'device_a', targetSessionId: 'ses_bound', futureField: { kept: true },
        schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' },
        execution: { prompt: 'x'.repeat(20_001), providerID: 'openai', modelID: 'gpt-4.1', futureOption: 1 },
        state: { lastStatus: 'idle', futureState: 'kept' },
        createdAt: 1, updatedAt: 2,
      };
      const paused = { ...claimed, id: 'paused', enabled: false };
      await writeFile(filePath, JSON.stringify({ scheduledTasks: [claimed, paused] }), 'utf8');
      runtime.configureTaskSyncDevice('device_b');
      expect(await runtime.listSyncTasks(projectID)).toMatchObject([
        { id: 'claimed', runsOn: 'device_b', syncEnabled: true },
        { id: 'paused', runsOn: 'device_a' },
      ]);
      const raw = JSON.parse(await readFile(filePath, 'utf8'));
      expect(raw.scheduledTasks).toEqual([{ ...claimed, runsOn: 'device_b', syncEnabled: true }, paused]);
    } finally {
      await cleanup();
    }
  });

  it('preserves unknown project config keys when writing scheduled tasks', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const projectID = 'path_preserve';
      const filePath = path.join(runtime.resolveProjectConfigPath(projectID));
      await writeFile(
        filePath,
        JSON.stringify({
          projectNotes: 'hello notes',
          projectTodos: [{ id: 't1', text: 'buy milk', completed: false, createdAt: 1 }],
          projectActions: [{ id: 'a1', name: 'Run', command: 'bun run dev' }],
          projectActionsPrimaryId: 'a1',
          'setup-worktree': ['bun install'],
          projectPlanFiles: [{ id: 'p1', path: '/tmp/plans/p1.md', createdAt: 2 }],
          projectPath: '/tmp/demo',
        }, null, 2),
        'utf8',
      );

      await runtime.upsertScheduledTask(projectID, {
        name: 'nightly',
        enabled: true,
        schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' },
        execution: { prompt: 'run', providerID: 'openai', modelID: 'gpt-4.1' },
      });

      const raw = JSON.parse(await readFile(filePath, 'utf8'));
      expect(raw.projectNotes).toBe('hello notes');
      expect(raw.projectTodos).toEqual([{ id: 't1', text: 'buy milk', completed: false, createdAt: 1 }]);
      expect(raw.projectActions).toHaveLength(1);
      expect(raw.projectActionsPrimaryId).toBe('a1');
      expect(raw['setup-worktree']).toEqual(['bun install']);
      expect(raw.projectPlanFiles).toEqual([{ id: 'p1', path: '/tmp/plans/p1.md', createdAt: 2 }]);
      expect(raw.projectPath).toBe('/tmp/demo');
      expect(raw.scheduledTasks).toHaveLength(1);
      expect(raw.version).toBe(1);
    } finally {
      await cleanup();
    }
  });

  it('preserves scheduled task state timestamps when listing tasks', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const projectID = 'timestamp_preserve';
      const filePath = path.join(runtime.resolveProjectConfigPath(projectID));
      await writeFile(
        filePath,
        JSON.stringify({
          scheduledTasks: [{
            id: 'task-existing',
            name: 'nightly',
            enabled: true,
            schedule: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
            execution: { prompt: 'run', providerID: 'openai', modelID: 'gpt-4.1' },
            state: { createdAt: 10, updatedAt: 20, lastStatus: 'idle' },
          }],
        }, null, 2),
        'utf8',
      );

      const first = await runtime.listScheduledTasks(projectID);
      const second = await runtime.listScheduledTasks(projectID);

      expect(first[0].state.createdAt).toBe(10);
      expect(first[0].state.updatedAt).toBe(20);
      expect(second[0].state.updatedAt).toBe(20);
    } finally {
      await cleanup();
    }
  });

  it('accepts one-time schedule with date and time', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const result = await runtime.upsertScheduledTask('project-test', {
        name: 'One-time review',
        enabled: true,
        schedule: {
          kind: 'once',
          date: '2026-04-20',
          time: '13:45',
          timezone: 'Europe/Kyiv',
        },
        execution: {
          prompt: 'Create a release summary',
          providerID: 'openai',
          modelID: 'gpt-4.1',
        },
      });

      expect(result.task.schedule.kind).toBe('once');
      expect(result.task.schedule.date).toBe('2026-04-20');
      expect(result.task.schedule.time).toBe('13:45');
      expect(result.task.schedule.timezone).toBe('Europe/Kyiv');
    } finally {
      await cleanup();
    }
  });
});

describe('project-config file naming', () => {
  const nightly = {
    name: 'nightly',
    enabled: true,
    schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' },
    execution: { prompt: 'run', providerID: 'openai', modelID: 'gpt-4.1' },
  };

  it('names the file by the id while the id fits a file name', async () => {
    const { runtime, tempRoot, cleanup } = await createRuntime();
    try {
      const projectID = createProjectIdFromPath('/Users/someone/projects/demo');
      expect(runtime.resolveProjectConfigPath(projectID)).toBe(path.join(tempRoot, `${projectID}.json`));
    } finally {
      await cleanup();
    }
  });

  it('stores a project whose path is too long for a file name under a bounded name', async () => {
    const { runtime, tempRoot, cleanup } = await createRuntime();
    try {
      // ~190 characters, like a scratchpad checkout nested under a worktree;
      // the base64url id is longer than the 255-byte file name limit allows.
      const projectPath = `/private/tmp/claude-501/${'segment-'.repeat(18)}/scratchpad/evidence/demo-repo`;
      expect(projectPath.length).toBeGreaterThan(180);
      const projectID = createProjectIdFromPath(projectPath);
      expect(projectID.length).toBeGreaterThan(240);

      const filePath = runtime.resolveProjectConfigPath(projectID);
      const fileName = path.basename(filePath);
      expect(path.dirname(filePath)).toBe(tempRoot);
      expect(fileName.startsWith('path_sha256_')).toBe(true);
      expect(fileName.length).toBeLessThan(100);
      // The same id always maps to the same file.
      expect(runtime.resolveProjectConfigPath(projectID)).toBe(filePath);

      // The whole write path (lock file, temp file, rename) works on a real filesystem.
      const created = await runtime.upsertScheduledTask(projectID, nightly);
      expect(created.created).toBe(true);
      const setup = await runtime.updateProjectSetup(projectID, { setupWorktree: ['bun install'] });
      expect(setup.setupWorktree).toEqual(['bun install']);

      const raw = JSON.parse(await readFile(filePath, 'utf8'));
      expect(raw.scheduledTasks).toHaveLength(1);
      const setupPath = runtime.resolveSetupPath(projectID);
      expect(path.basename(path.dirname(setupPath))).toBe(fileName.replace(/\.json$/, ''));
      expect(JSON.parse(await readFile(setupPath, 'utf8'))['setup-worktree']).toEqual(['bun install']);
      expect(await runtime.listScheduledTasks(projectID)).toHaveLength(1);
      expect((await runtime.readProjectSetup(projectID)).setupWorktree).toEqual(['bun install']);
    } finally {
      await cleanup();
    }
  });

  it('reads a long id from its pre-bound file name and moves it on the next write', async () => {
    const { runtime, tempRoot, cleanup } = await createRuntime();
    try {
      // Long enough for the bounded name, short enough that an older build
      // could still have written `<id>.json` on this filesystem.
      const projectID = `path_${'a'.repeat(200)}`;
      const legacyPath = path.join(tempRoot, `${projectID}.json`);
      const currentPath = runtime.resolveProjectConfigPath(projectID);
      expect(currentPath).not.toBe(legacyPath);
      await writeFile(legacyPath, JSON.stringify({
        version: 1,
        scheduledTasks: [{ id: 'task-legacy', ...nightly, state: { createdAt: 1, updatedAt: 2, lastStatus: 'idle' } }],
        projectNotes: 'keep me',
      }), 'utf8');

      const tasks = await runtime.listScheduledTasks(projectID);
      expect(tasks.map((task) => task.id)).toEqual(['task-legacy']);

      await runtime.upsertScheduledTask(projectID, { ...nightly, name: 'weekly digest' });

      const raw = JSON.parse(await readFile(currentPath, 'utf8'));
      expect(raw.scheduledTasks.map((task) => task.id)).toEqual(['task-legacy', 'task-fixed-id']);
      expect(raw.projectNotes).toBe('keep me');
      await expect(readFile(legacyPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
      expect((await runtime.listScheduledTasks(projectID)).map((task) => task.name)).toEqual(['nightly', 'weekly digest']);
    } finally {
      await cleanup();
    }
  });

  it('treats a malformed pre-bound file as a failure, not as an empty project', async () => {
    const { runtime, tempRoot, cleanup } = await createRuntime();
    try {
      const projectID = `path_${'b'.repeat(200)}`;
      await writeFile(path.join(tempRoot, `${projectID}.json`), '{ not json', 'utf8');
      await expect(runtime.listScheduledTasks(projectID)).rejects.toThrow();
      await expect(runtime.upsertScheduledTask(projectID, nightly)).rejects.toThrow();
      await expect(readFile(runtime.resolveProjectConfigPath(projectID), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await cleanup();
    }
  });
});

describe('project-config loop reconciliation', () => {
  const loop = (name, overrides = {}) => ({
    scope: 'project',
    filePath: `/repo/.agents/loops/${name}.md`,
    definition: {
      name,
      enabled: true,
      schedule: { kind: 'cron', cron: '0 9 * * *', timezone: 'UTC' },
      execution: {
        prompt: `Loop prompt for ${name}`,
        providerID: 'openai',
        modelID: 'gpt-4.1',
      },
      ...overrides,
    },
  });

  it('creates tasks for discovered loops with deterministic ids', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const tasks = await runtime.reconcileLoopTasks('project-test', [
        loop('daily-digest'),
        loop('weekly-report'),
      ]);

      expect(tasks).toHaveLength(2);
      const digest = tasks.find((task) => task.name === 'daily-digest');
      expect(digest.id).toBe('loop:project:daily-digest');
      expect(digest.schedule.cron).toBe('0 9 * * *');
      expect(digest.execution.providerID).toBe('openai');
      expect(digest.loopFile).toBe('/repo/.agents/loops/daily-digest.md');

      const reloaded = await runtime.listScheduledTasks('project-test');
      expect(reloaded).toHaveLength(2);
      expect(reloaded[0].state.createdAt).toBeGreaterThan(0);
    } finally {
      await cleanup();
    }
  });

  it('adopts an existing task by name, preserving id and state, and persists state across reconciles', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const created = await runtime.upsertScheduledTask('project-test', {
        name: 'daily-digest',
        enabled: true,
        schedule: { kind: 'daily', time: '09:30', timezone: 'UTC' },
        execution: { prompt: 'JSON prompt', providerID: 'openai', modelID: 'gpt-4.1' },
      });

      const first = await runtime.reconcileLoopTasks('project-test', [loop('daily-digest')]);
      const adopted = first.find((task) => task.id === created.task.id);
      expect(adopted).toBeDefined();
      expect(adopted.id).toBe(created.task.id);
      expect(adopted.name).toBe('daily-digest');
      expect(adopted.schedule.kind).toBe('cron');
      expect(adopted.schedule.cron).toBe('0 9 * * *');
      expect(adopted.execution.prompt).toBe('Loop prompt for daily-digest');
      expect(adopted.loopFile).toBe('/repo/.agents/loops/daily-digest.md');

      const state = adopted.state;
      await runtime.updateScheduledTaskState('project-test', adopted.id, {
        nextRunAt: 123456,
        lastRunAt: 111,
        lastStatus: 'success',
      });

      const second = await runtime.reconcileLoopTasks('project-test', [loop('daily-digest')]);
      const again = second.find((task) => task.id === created.task.id);
      expect(again.id).toBe(created.task.id);
      expect(again.state.nextRunAt).toBe(123456);
      expect(again.state.lastRunAt).toBe(111);
      expect(again.state.lastStatus).toBe('success');
      expect(again.loopFile).toBe('/repo/.agents/loops/daily-digest.md');
    } finally {
      await cleanup();
    }
  });

  it('unschedules a loop-sourced task when its file is removed', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      await runtime.reconcileLoopTasks('project-test', [loop('daily-digest')]);
      const tasks = await runtime.reconcileLoopTasks('project-test', []);

      expect(tasks).toHaveLength(0);
      expect(await runtime.listScheduledTasks('project-test')).toHaveLength(0);
    } finally {
      await cleanup();
    }
  });

  it('leaves JSON-configured tasks untouched when no loop matches', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const created = await runtime.upsertScheduledTask('project-test', {
        name: 'json-only',
        enabled: true,
        schedule: { kind: 'daily', time: '08:00', timezone: 'UTC' },
        execution: { prompt: 'JSON prompt', providerID: 'openai', modelID: 'gpt-4.1' },
      });

      const tasks = await runtime.reconcileLoopTasks('project-test', [loop('loop-only')]);

      expect(tasks).toHaveLength(2);
      expect(tasks.find((task) => task.id === created.task.id)).toBeDefined();
      expect(tasks.find((task) => task.name === 'loop-only')).toBeDefined();
    } finally {
      await cleanup();
    }
  });

  it('does not remove a JSON task that merely shares a loop name after the loop is gone... keeps it when never adopted', async () => {
    // A JSON task that was never driven by a loop file (no loopFile marker)
    // must survive reconciles even when a loop with the same name existed
    // only in a previous reconcile round — but once a loop adopted it, the
    // file is authoritative and removing the file unschedules the task.
    const { runtime, cleanup } = await createRuntime();
    try {
      const created = await runtime.upsertScheduledTask('project-test', {
        name: 'daily-digest',
        enabled: true,
        schedule: { kind: 'daily', time: '09:30', timezone: 'UTC' },
        execution: { prompt: 'JSON prompt', providerID: 'openai', modelID: 'gpt-4.1' },
      });

      // First reconcile adopts the task (loopFile marker set).
      await runtime.reconcileLoopTasks('project-test', [loop('daily-digest')]);
      // Loop file removed -> task unscheduled.
      const afterRemoval = await runtime.reconcileLoopTasks('project-test', []);
      expect(afterRemoval.find((task) => task.id === created.task.id)).toBeUndefined();
    } finally {
      await cleanup();
    }
  });

  it('skips invalid loop definitions without blocking valid ones', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      try {
        const tasks = await runtime.reconcileLoopTasks('project-test', [
          loop('bad-loop', { schedule: { kind: 'cron', cron: 'not a cron', timezone: 'UTC' } }),
          loop('good-loop'),
        ]);

        expect(tasks.map((task) => task.name)).toEqual(['good-loop']);
        expect(warn).toHaveBeenCalled();
      } finally {
        warn.mockRestore();
      }
    } finally {
      await cleanup();
    }
  });

  it('renames a loop-sourced task in place when the loop name changes but the file stays', async () => {
    // Identity for loop-owned tasks is the loop file path: changing the `name`
    // field (or renaming via the UI) must not leave a stale duplicate running.
    const { runtime, cleanup } = await createRuntime();
    try {
      const first = await runtime.reconcileLoopTasks('project-test', [loop('daily-digest')]);
      const original = first.find((task) => task.name === 'daily-digest');

      const renamed = await runtime.reconcileLoopTasks('project-test', [{
        scope: 'project',
        filePath: '/repo/.agents/loops/daily-digest.md',
        definition: {
          name: 'digest',
          enabled: true,
          schedule: { kind: 'cron', cron: '0 9 * * *', timezone: 'UTC' },
          execution: { prompt: 'Loop prompt for digest', providerID: 'openai', modelID: 'gpt-4.1' },
        },
      }]);

      expect(renamed).toHaveLength(1);
      const adopted = renamed[0];
      expect(adopted.id).toBe(original.id);
      expect(adopted.name).toBe('digest');
      expect(adopted.loopFile).toBe('/repo/.agents/loops/daily-digest.md');
      expect(adopted.execution.prompt).toBe('Loop prompt for digest');
    } finally {
      await cleanup();
    }
  });

  it('reverts a UI rename of a loop task back to the loop name on reconcile', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      await runtime.reconcileLoopTasks('project-test', [loop('daily-digest')]);
      const created = (await runtime.listScheduledTasks('project-test'))[0];

      // The UI editor renamed the task; loopFile survives the write.
      await runtime.upsertScheduledTask('project-test', {
        id: created.id,
        name: 'renamed-by-ui',
        enabled: true,
        schedule: { kind: 'daily', time: '09:30', timezone: 'UTC' },
        execution: { prompt: 'UI prompt', providerID: 'openai', modelID: 'gpt-4.1' },
      });

      const after = await runtime.reconcileLoopTasks('project-test', [loop('daily-digest')]);
      expect(after).toHaveLength(1);
      expect(after[0].id).toBe(created.id);
      expect(after[0].name).toBe('daily-digest');
      expect(after[0].execution.prompt).toBe('Loop prompt for daily-digest');
    } finally {
      await cleanup();
    }
  });

  it('keeps a loop-sourced task while its file exists but is currently unparseable', async () => {
    // A transiently malformed file (mid-edit, bad merge) must not delete the
    // task or its runtime state — only a genuinely removed file unschedules.
    const { runtime, cleanup } = await createRuntime();
    try {
      const first = await runtime.reconcileLoopTasks('project-test', [loop('daily-digest')]);
      const original = first[0];
      await runtime.updateScheduledTaskState('project-test', original.id, {
        nextRunAt: 123456,
        lastRunAt: 111,
        lastStatus: 'success',
      });

      const after = await runtime.reconcileLoopTasks('project-test', [{
        scope: 'project',
        filePath: '/repo/.agents/loops/daily-digest.md',
        definition: null,
      }]);

      expect(after).toHaveLength(1);
      expect(after[0].id).toBe(original.id);
      expect(after[0].name).toBe('daily-digest');
      expect(after[0].loopFile).toBe('/repo/.agents/loops/daily-digest.md');
      expect(after[0].schedule.cron).toBe('0 9 * * *');
      expect(after[0].state.nextRunAt).toBe(123456);
      expect(after[0].state.lastStatus).toBe('success');
    } finally {
      await cleanup();
    }
  });

  it('turns off an enabled loop task when its imported file is held and unparseable', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const filePath = '/home/.agents/loops/daily-digest.md';
      await runtime.reconcileLoopTasks('project-test', [{ ...loop('daily-digest'), scope: 'user', filePath }]);
      const after = await runtime.reconcileLoopTasks('project-test', [{ scope: 'user', filePath, definition: null, held: true }]);
      expect(after.map((task) => [task.loopFile, task.enabled])).toEqual([[filePath, false]]);
      expect((await runtime.listScheduledTasks('project-test'))[0].enabled).toBe(false);
    } finally {
      await cleanup();
    }
  });

  it('unschedules orphan duplicates of the same loop file', async () => {
    // Zombie cleanup: two tasks driving one file (e.g. left over from a
    // rename under the old name-identity rules) — the later one is removed.
    const { runtime, cleanup } = await createRuntime();
    try {
      const first = await runtime.reconcileLoopTasks('project-test', [loop('daily-digest')]);
      const original = first[0];
      const configPath = runtime.resolveProjectConfigPath('project-test');
      const stored = JSON.parse(await readFile(configPath, 'utf8'));
      stored.scheduledTasks.push({
        id: 'zombie-copy',
        name: 'daily-digest-copy',
        enabled: true,
        loopFile: '/repo/.agents/loops/daily-digest.md',
        schedule: { kind: 'daily', time: '09:30', timezone: 'UTC' },
        execution: { prompt: 'Stale copy', providerID: 'openai', modelID: 'gpt-4.1' },
      });
      await writeFile(configPath, JSON.stringify(stored));

      const after = await runtime.reconcileLoopTasks('project-test', [loop('daily-digest')]);

      expect(after).toHaveLength(1);
      expect(after[0].id).toBe(original.id);
      expect(after.find((task) => task.id === 'zombie-copy')).toBeUndefined();
    } finally {
      await cleanup();
    }
  });

  const syncedExecution = { prompt: 'Synced prompt', providerID: 'openai', modelID: 'gpt-5', agent: 'build', variant: 'high', permissionAutoAccept: true };
  const syncedInput = { name: 'daily-digest', schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' }, execution: syncedExecution };
  const importSynced = (runtime, runsOn) => runtime.importScheduledTask('project-test', 'synced-task',
    { input: syncedInput, runsOn, enabled: true }, (current) => current === null, () => true, () => true);

  it.each([
    ['it runs on another device', 'device_d', 'device_m'],
    ['the device id is not known yet', null, 'device_d'],
  ])('leaves a same-named task as it is when %s, and gives the loop its own task', async (_case, device, runsOn) => {
    const { runtime, cleanup } = await createRuntime();
    if (device) runtime.configureTaskSyncDevice(device);
    try {
      await importSynced(runtime, runsOn);
      const discovered = { ...loop('daily-digest'), fingerprint: 'approved' };
      await runtime.setLoopApproval('project-test', discovered.filePath, discovered.fingerprint);

      await runtime.reconcileLoopTasks('project-test', [discovered]);
      const tasks = await runtime.reconcileLoopTasks('project-test', [discovered]);

      expect(tasks).toEqual([
        expect.objectContaining({ id: 'synced-task', enabled: false, runsOn, execution: expect.objectContaining(syncedExecution) }),
        expect.objectContaining({ id: 'loop:project:daily-digest', enabled: true, loopFile: discovered.filePath }),
      ]);
      expect(tasks[0].loopFile).toBeUndefined();
      expect(tasks[1].runsOn).toBeUndefined();
      expect(tasks[1].execution).not.toHaveProperty('permissionAutoAccept');
      expect(tasks[1].execution).not.toHaveProperty('agent');
    } finally {
      await cleanup();
    }
  });

  it.each([
    ['a synced task is enabled here', async (runtime) => {
      runtime.configureTaskSyncDevice('device_d');
      await importSynced(runtime, 'device_m');
      return { firstName: 'daily-digest', survivor: 'synced-task', change: () => runtime.upsertScheduledTask('project-test', { ...syncedInput, id: 'synced-task', enabled: true }, { origin: 'user' }) };
    }],
    ['the device id becomes known', async (runtime) => {
      await importSynced(runtime, 'device_d');
      return { firstName: 'daily-digest', survivor: 'synced-task', change: () => runtime.configureTaskSyncDevice('device_d') };
    }],
    ['the loop is renamed to an earlier task\'s name', async (runtime) => {
      await runtime.upsertScheduledTask('project-test', { ...syncedInput, enabled: true });
      return { firstName: 'digest', survivor: 'task-fixed-id', change: () => undefined };
    }],
  ])('never binds two tasks to one loop file: %s', async (_case, prepare) => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const { firstName, survivor, change } = await prepare(runtime);
      const discovered = loop('daily-digest');
      await runtime.reconcileLoopTasks('project-test', [{ ...discovered, definition: { ...discovered.definition, name: firstName } }]);
      await change();
      const tasks = await runtime.reconcileLoopTasks('project-test', [discovered]);
      expect(tasks.map(({ id, loopFile }) => [id, loopFile])).toEqual([[survivor, discovered.filePath]]);
    } finally {
      await cleanup();
    }
  });

  it('keeps a running loop\'s task until its run ends when a same-named synced task is enabled here', async () => {
    const { runtime, cleanup } = await createRuntime();
    runtime.configureTaskSyncDevice('device_d');
    try {
      await importSynced(runtime, 'device_m');
      const discovered = { ...loop('daily-digest'), fingerprint: 'approved' };
      await runtime.setLoopApproval('project-test', discovered.filePath, discovered.fingerprint);
      const [, own] = await runtime.reconcileLoopTasks('project-test', [discovered]);
      await runtime.updateScheduledTaskState('project-test', own.id, { lastStatus: 'running' });
      await runtime.upsertScheduledTask('project-test', { ...syncedInput, id: 'synced-task', enabled: true }, { origin: 'user' });

      const during = await runtime.reconcileLoopTasks('project-test', [discovered]);
      expect(during.map(({ id, loopFile }) => [id, loopFile])).toEqual([['synced-task', undefined], [own.id, discovered.filePath]]);
      expect((await runtime.updateScheduledTaskState('project-test', own.id, { lastStatus: 'success' })).task).toMatchObject({ id: own.id });

      const after = await runtime.reconcileLoopTasks('project-test', [discovered]);
      expect(after.map(({ id, loopFile }) => [id, loopFile])).toEqual([['synced-task', discovered.filePath]]);
    } finally {
      await cleanup();
    }
  });

  it('gives a loop a fresh id when another task already has its usual one', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const renamed = loop('daily-digest');
      await runtime.reconcileLoopTasks('project-test', [renamed]);
      const reused = { ...loop('daily-digest'), filePath: '/repo/.agents/loops/other.md' };
      const tasks = await runtime.reconcileLoopTasks('project-test', [{ ...renamed, definition: { ...renamed.definition, name: 'digest' } }, reused]);
      expect(tasks.map(({ id, loopFile }) => [id, loopFile])).toEqual([
        ['loop:project:daily-digest', renamed.filePath], ['task-fixed-id', reused.filePath],
      ]);
      await runtime.updateScheduledTaskState('project-test', 'task-fixed-id', { lastStatus: 'running' });
      expect((await runtime.listScheduledTasks('project-test')).map(({ id, loopFile }) => [id, loopFile])).toEqual([
        ['loop:project:daily-digest', renamed.filePath], ['task-fixed-id', reused.filePath],
      ]);
    } finally {
      await cleanup();
    }
  });

  const withLegacyBinding = async (runtime, runsOn) => {
    const discovered = { ...loop('daily-digest'), fingerprint: 'approved' };
    await runtime.setLoopApproval('project-test', discovered.filePath, discovered.fingerprint);
    const [own] = await runtime.reconcileLoopTasks('project-test', [discovered]);
    await runtime.updateScheduledTaskState('project-test', own.id, { lastStatus: 'success', lastRunAt: 111 });
    const configPath = runtime.resolveProjectConfigPath('project-test');
    const stored = JSON.parse(await readFile(configPath, 'utf8'));
    const legacy = { ...own, id: 'synced-task', execution: { ...own.execution, ...syncedExecution }, runsOn, syncEnabled: true };
    return { discovered, own, write: (tasks) => writeFile(configPath, JSON.stringify({ ...stored, scheduledTasks: tasks(legacy, stored.scheduledTasks[0]) })) };
  };

  it.each([
    ['beside the loop\'s own task', (legacy, own) => [legacy, own], 111],
    ['alone', (legacy) => [legacy], undefined],
  ])('drops an older build\'s binding to another device\'s task: %s', async (_case, tasks, lastRunAt) => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const { discovered, own, write } = await withLegacyBinding(runtime, 'device_m');
      await write(tasks);
      runtime.configureTaskSyncDevice('device_d');

      const unparsed = await runtime.reconcileLoopTasks('project-test', [{ ...discovered, definition: null }]);
      expect(unparsed.find(({ id }) => id === 'synced-task').enabled).toBe(false);
      expect((await runtime.listScheduledTasks('project-test')).find(({ id }) => id === 'synced-task').enabled).toBe(false);

      const after = await runtime.reconcileLoopTasks('project-test', [discovered]);
      expect(after).toHaveLength(1);
      expect(after[0]).toMatchObject({ id: own.id, enabled: true, loopFile: discovered.filePath, execution: own.execution });
      expect(after[0].execution).not.toHaveProperty('permissionAutoAccept');
      expect(after[0].state.lastRunAt).toBe(lastRunAt);
    } finally {
      await cleanup();
    }
  });

  it.each([
    ['this device owns it', 'device_d'],
    ['the device id is not known yet', null],
  ])('keeps a loop task with its own settings when %s', async (_case, device) => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const { discovered, write } = await withLegacyBinding(runtime, 'device_d');
      await write((legacy) => [legacy]);
      if (device) runtime.configureTaskSyncDevice(device);
      expect(await runtime.reconcileLoopTasks('project-test', [discovered])).toMatchObject([
        { id: 'synced-task', enabled: true, execution: { permissionAutoAccept: true, variant: 'high' } },
      ]);
    } finally {
      await cleanup();
    }
  });

  it('keeps the stored loop file when a client sends another one', async () => {
    const { runtime, cleanup } = await createRuntime();
    runtime.configureTaskSyncDevice('device_d');
    try {
      await importSynced(runtime, 'device_m');
      const discovered = { ...loop('daily-digest'), fingerprint: 'approved' };
      await runtime.setLoopApproval('project-test', discovered.filePath, discovered.fingerprint);
      const [synced, own] = await runtime.reconcileLoopTasks('project-test', [discovered]);
      expect((await runtime.upsertScheduledTask('project-test', { ...synced, loopFile: discovered.filePath }, { origin: 'user' })).task.loopFile).toBeUndefined();
      expect((await runtime.upsertScheduledTask('project-test', { ...own, loopFile: '/repo/.agents/loops/other.md' })).task.loopFile).toBe(discovered.filePath);
      const tasks = await runtime.reconcileLoopTasks('project-test', [discovered]);
      expect(tasks.map(({ id, enabled, loopFile, runsOn }) => ({ id, enabled, loopFile, runsOn }))).toEqual([
        { id: 'synced-task', enabled: false, loopFile: undefined, runsOn: 'device_m' },
        { id: 'loop:project:daily-digest', enabled: true, loopFile: discovered.filePath, runsOn: undefined },
      ]);
    } finally {
      await cleanup();
    }
  });

  it.each([
    ['without a device id', null],
    ['owned by this device', 'device_d'],
  ])('preserves UI-only execution fields when adopting a JSON task %s', async (_case, device) => {
    const { runtime, cleanup } = await createRuntime();
    if (device) runtime.configureTaskSyncDevice(device);
    try {
      const created = await runtime.upsertScheduledTask('project-test', {
        name: 'daily-digest',
        enabled: true,
        schedule: { kind: 'daily', time: '09:30', timezone: 'UTC' },
        execution: {
          prompt: 'JSON prompt',
          providerID: 'openai',
          modelID: 'gpt-4.1',
          variant: 'fast',
          goalEnabled: true,
          goalTokenBudget: 20000,
          permissionAutoAccept: true,
        },
      });

      const adopted = await runtime.reconcileLoopTasks('project-test', [loop('daily-digest')]);
      const task = adopted.find((entry) => entry.id === created.task.id);
      expect(task.runsOn).toBeUndefined();
      expect(task.execution.prompt).toBe('Loop prompt for daily-digest');
      expect(task.execution.variant).toBe('fast');
      expect(task.execution.goalEnabled).toBe(true);
      expect(task.execution.goalTokenBudget).toBe(20000);
      expect(task.execution.permissionAutoAccept).toBe(true);
    } finally {
      await cleanup();
    }
  });

  describe('fields this build does not know', () => {
    // Simulates a config written by a newer build (or a newer UI): the task
    // carries execution and state fields normalization here has never heard of.
    const seedForeignTask = async (runtime, tempRoot) => {
      const created = await runtime.upsertScheduledTask('project-test', {
        name: 'Nightly digest',
        enabled: true,
        schedule: { kind: 'daily', time: '09:30', timezone: 'UTC' },
        execution: { prompt: 'Summarize', providerID: 'openai', modelID: 'gpt-4.1', goalEnabled: true },
      });
      const filePath = path.join(tempRoot, 'project-test.json');
      const stored = JSON.parse(await readFile(filePath, 'utf8'));
      stored.scheduledTasks[0].execution.futureExecutionField = 'keep me';
      stored.scheduledTasks[0].state.futureStateField = 42;
      stored.scheduledTasks[0].futureTopLevelField = true;
      await writeFile(filePath, JSON.stringify(stored, null, 2), 'utf8');
      return { id: created.task.id, filePath };
    };

    const readStoredTask = async (filePath, id) => {
      const stored = JSON.parse(await readFile(filePath, 'utf8'));
      return stored.scheduledTasks.find((task) => task.id === id);
    };

    it('survive a state update after a run, and the claim update', async () => {
      const { runtime, tempRoot, cleanup } = await createRuntime();
      try {
        const { id, filePath } = await seedForeignTask(runtime, tempRoot);

        await runtime.updateScheduledTaskState('project-test', id, { lastStatus: 'success', lastRunAt: 1000 });
        let stored = await readStoredTask(filePath, id);
        expect(stored.execution.futureExecutionField).toBe('keep me');
        expect(stored.execution.goalEnabled).toBe(true);
        expect(stored.futureTopLevelField).toBe(true);
        expect(stored.state.lastStatus).toBe('success');

        await runtime.updateScheduledTaskStateIf('project-test', id, () => true, { lastScheduledFor: 5000 });
        stored = await readStoredTask(filePath, id);
        expect(stored.execution.futureExecutionField).toBe('keep me');
        expect(stored.state.lastScheduledFor).toBe(5000);
      } finally {
        await cleanup();
      }
    });

    it('survive writes that replace or delete a different task, and a loop sync', async () => {
      const { runtime, tempRoot, cleanup } = await createRuntime();
      try {
        const { id, filePath } = await seedForeignTask(runtime, tempRoot);

        const other = await runtime.upsertScheduledTask('project-test', {
          id: 'other-task',
          name: 'Other',
          enabled: true,
          schedule: { kind: 'daily', time: '10:00', timezone: 'UTC' },
          execution: { prompt: 'Other', providerID: 'openai', modelID: 'gpt-4.1' },
        });
        expect((await readStoredTask(filePath, id)).execution.futureExecutionField).toBe('keep me');

        await runtime.deleteScheduledTask('project-test', other.task.id);
        expect((await readStoredTask(filePath, id)).execution.futureExecutionField).toBe('keep me');

        await runtime.reconcileLoopTasks('project-test', []);
        expect((await readStoredTask(filePath, id)).execution.futureExecutionField).toBe('keep me');
      } finally {
        await cleanup();
      }
    });

    it('are dropped only when the task itself is deliberately saved', async () => {
      const { runtime, tempRoot, cleanup } = await createRuntime();
      try {
        const { id, filePath } = await seedForeignTask(runtime, tempRoot);
        const [task] = await runtime.listScheduledTasks('project-test');
        await runtime.upsertScheduledTask('project-test', { ...task, name: 'Renamed' });
        const stored = await readStoredTask(filePath, id);
        expect(stored.name).toBe('Renamed');
        expect(stored.execution.futureExecutionField).toBeUndefined();
      } finally {
        await cleanup();
      }
    });
  });

  it('conditionally updates state only when the predicate passes (occurrence claim)', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const created = await runtime.upsertScheduledTask('project-test', {
        name: 'claim-me',
        enabled: true,
        schedule: { kind: 'daily', time: '15:00', timezone: 'UTC' },
        execution: { prompt: 'Run once', providerID: 'openai', modelID: 'gpt-4.1' },
      });

      const scheduledFor = Date.UTC(2026, 0, 1, 15, 0, 0);
      const first = await runtime.updateScheduledTaskStateIf(
        'project-test',
        created.task.id,
        (task) => !Number.isFinite(task.state?.lastScheduledFor),
        {
          lastScheduledFor: scheduledFor,
          lastStatus: 'running',
          nextRunAt: scheduledFor + 86_400_000,
        },
      );
      expect(first.updated).toBe(true);
      expect(first.task.state.lastScheduledFor).toBe(scheduledFor);

      const second = await runtime.updateScheduledTaskStateIf(
        'project-test',
        created.task.id,
        (task) => task.state?.lastScheduledFor !== scheduledFor,
        {
          lastScheduledFor: scheduledFor,
          lastStatus: 'running',
        },
      );
      expect(second.updated).toBe(false);
      expect(second.task.state.lastScheduledFor).toBe(scheduledFor);

      const reloaded = await runtime.listScheduledTasks('project-test');
      expect(reloaded[0].state.lastScheduledFor).toBe(scheduledFor);
    } finally {
      await cleanup();
    }
  });

  it('recovers from a stale-by-age project config lock and cleans it up', async () => {
    const { runtime, cleanup } = await createRuntime();
    const fsPromises = await import('fs/promises');
    try {
      const projectID = 'stale-age';
      const configPath = runtime.resolveProjectConfigPath(projectID);
      const lockPath = `${configPath}.lock`;
      await fsPromises.mkdir(path.dirname(configPath), { recursive: true });
      await writeFile(lockPath, JSON.stringify({
        pid: process.pid,
        at: Date.now() - 120_000,
      }));

      const created = await runtime.upsertScheduledTask(projectID, {
        name: 'after-stale',
        enabled: true,
        schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' },
        execution: { prompt: 'Run', providerID: 'openai', modelID: 'gpt-4.1' },
      });
      expect(created.created).toBe(true);
      await expect(fsPromises.access(lockPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await cleanup();
    }
  });

  it('recovers from a stale-by-dead-pid project config lock', async () => {
    const { runtime, cleanup } = await createRuntime();
    const fsPromises = await import('fs/promises');
    try {
      const projectID = 'stale-pid';
      const configPath = runtime.resolveProjectConfigPath(projectID);
      const lockPath = `${configPath}.lock`;
      await fsPromises.mkdir(path.dirname(configPath), { recursive: true });
      // PID unlikely to exist; kill(pid, 0) should fail with ESRCH.
      await writeFile(lockPath, JSON.stringify({
        pid: 2_147_483_647,
        at: Date.now(),
      }));

      const created = await runtime.upsertScheduledTask(projectID, {
        name: 'after-dead-pid',
        enabled: true,
        schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' },
        execution: { prompt: 'Run', providerID: 'openai', modelID: 'gpt-4.1' },
      });
      expect(created.created).toBe(true);
      await expect(fsPromises.access(lockPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await cleanup();
    }
  });

  it('release does not unlink a lock stolen by another holder', async () => {
    const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'oc-project-lock-own-'));
    const realFs = await import('fs/promises');
    let enteredCritical;
    const entered = new Promise((resolve) => {
      enteredCritical = resolve;
    });
    let resumeCritical;
    const hold = new Promise((resolve) => {
      resumeCritical = resolve;
    });

    const fsPromises = {
      ...realFs,
      rename: async (from, to) => {
        if (String(from).includes('.tmp-')) {
          enteredCritical();
          await hold;
        }
        return realFs.rename(from, to);
      },
    };

    try {
      const runtime = createProjectConfigRuntime({
        fsPromises,
        path,
        projectsDirPath: tempRoot,
        createTaskID: () => 'owned-task',
      });
      const projectID = 'lock-own';
      const lockPath = `${runtime.resolveProjectConfigPath(projectID)}.lock`;
      const stolenPid = process.pid + 1;

      const upsertPromise = runtime.upsertScheduledTask(projectID, {
        name: 'ownership',
        enabled: true,
        schedule: { kind: 'daily', time: '10:00', timezone: 'UTC' },
        execution: { prompt: 'Run', providerID: 'openai', modelID: 'gpt-4.1' },
      });

      await entered;
      await realFs.writeFile(lockPath, JSON.stringify({
        pid: stolenPid,
        at: Date.now(),
      }));
      resumeCritical();
      await upsertPromise;

      const raw = await realFs.readFile(lockPath, 'utf8');
      expect(JSON.parse(raw).pid).toBe(stolenPid);
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });

  it('times out when a live lock holder never releases', async () => {
    const clock = speedUpClock(20);
    onTestFinished(() => clock.mockRestore());
    const { runtime, cleanup } = await createRuntime();
    const fsPromises = await import('fs/promises');
    try {
      const projectID = 'lock-timeout';
      const configPath = runtime.resolveProjectConfigPath(projectID);
      const lockPath = `${configPath}.lock`;
      await fsPromises.mkdir(path.dirname(configPath), { recursive: true });
      // Current process is alive — acquire must wait then throw.
      await writeFile(lockPath, JSON.stringify({
        pid: process.pid,
        at: Date.now(),
      }));

      await expect(runtime.upsertScheduledTask(projectID, {
        name: 'blocked',
        enabled: true,
        schedule: { kind: 'daily', time: '11:00', timezone: 'UTC' },
        execution: { prompt: 'Run', providerID: 'openai', modelID: 'gpt-4.1' },
      })).rejects.toThrow(/timeout acquiring project config lock/);
    } finally {
      await cleanup();
    }
  }, 15_000);

  it('releases the write chain after a lock timeout so a later write can complete', async () => {
    const { tempRoot, cleanup } = await createRuntime();
    const fsPromises = await import('fs/promises');
    const lockRead = Promise.withResolvers();
    vi.useFakeTimers();
    const runtime = createProjectConfigRuntime({
      fsPromises: {
        ...fsPromises,
        readFile: async (...args) => {
          const value = await fsPromises.readFile(...args);
          if (String(args[0]).endsWith('.lock')) lockRead.resolve();
          return value;
        },
      },
      path,
      projectsDirPath: tempRoot,
    });
    try {
      const projectID = 'lock-timeout-recover';
      const configPath = runtime.resolveProjectConfigPath(projectID);
      const lockPath = `${configPath}.lock`;
      await fsPromises.mkdir(path.dirname(configPath), { recursive: true });
      await writeFile(lockPath, JSON.stringify({
        pid: process.pid,
        at: Date.now(),
      }));

      const blocked = expect(runtime.upsertScheduledTask(projectID, {
        name: 'blocked-then-recover',
        enabled: true,
        schedule: { kind: 'daily', time: '11:00', timezone: 'UTC' },
        execution: { prompt: 'Run', providerID: 'openai', modelID: 'gpt-4.1' },
      })).rejects.toThrow(/timeout acquiring project config lock/);
      await lockRead.promise;
      await vi.advanceTimersByTimeAsync(0);
      vi.setSystemTime(Date.now() + 10_001);
      await vi.advanceTimersByTimeAsync(20);
      await blocked;

      // Remove the hostile lock. A wedged in-process chain would hang forever here.
      await fsPromises.unlink(lockPath);

      const created = await runtime.upsertScheduledTask(projectID, {
        name: 'after-timeout',
        enabled: true,
        schedule: { kind: 'daily', time: '12:00', timezone: 'UTC' },
        execution: { prompt: 'Run after timeout', providerID: 'openai', modelID: 'gpt-4.1' },
      });

      expect(created.created).toBe(true);
      expect(created.task.name).toBe('after-timeout');
      const listed = await runtime.listScheduledTasks(projectID);
      expect(listed).toHaveLength(1);
      expect(listed[0].name).toBe('after-timeout');
    } finally {
      vi.useRealTimers();
      await cleanup();
    }
  }, 20_000);

  it('recovers from an unparseable lock using mtime age', async () => {
    const { runtime, cleanup } = await createRuntime();
    const fsPromises = await import('fs/promises');
    try {
      const projectID = 'stale-unparseable';
      const configPath = runtime.resolveProjectConfigPath(projectID);
      const lockPath = `${configPath}.lock`;
      await fsPromises.mkdir(path.dirname(configPath), { recursive: true });
      // Simulate crash between open(wx) and writeFile / partial payload.
      await writeFile(lockPath, '{not-json');
      const staleMtime = new Date(Date.now() - 120_000);
      await fsPromises.utimes(lockPath, staleMtime, staleMtime);

      const created = await runtime.upsertScheduledTask(projectID, {
        name: 'after-unparseable',
        enabled: true,
        schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' },
        execution: { prompt: 'Run', providerID: 'openai', modelID: 'gpt-4.1' },
      });
      expect(created.created).toBe(true);
      await expect(fsPromises.access(lockPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await cleanup();
    }
  });

  it('persists runningOwner only while running and ignores client-supplied runningOwner on upsert', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const created = await runtime.upsertScheduledTask('project-owner', {
        name: 'owner-check',
        enabled: true,
        schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' },
        execution: { prompt: 'Run', providerID: 'openai', modelID: 'gpt-4.1' },
        state: { lastStatus: 'running', runningOwner: { pid: 99999, instance: 'spoofed' } },
      });
      expect(created.task.state.runningOwner).toBeUndefined();

      const running = await runtime.updateScheduledTaskState('project-owner', created.task.id, {
        lastStatus: 'running',
        lastRunAt: 5000,
        runningOwner: { pid: 4242, instance: 'linux:boot:123' },
      });
      expect(running.task.state.runningOwner).toEqual({ pid: 4242, instance: 'linux:boot:123' });

      // Client upsert cannot overwrite or strip server-owned runningOwner while running.
      const edited = await runtime.upsertScheduledTask('project-owner', {
        ...running.task,
        name: 'owner-check-edited',
        state: { ...running.task.state, runningOwner: { pid: 1, instance: 'forged' } },
      });
      expect(edited.task.state.runningOwner).toEqual({ pid: 4242, instance: 'linux:boot:123' });

      const toggled = await runtime.upsertScheduledTask('project-owner', { ...created.task, enabled: false, state: { lastStatus: 'idle' } });
      expect(toggled.task).toMatchObject({
        enabled: false,
        state: { lastStatus: 'running', lastRunAt: 5000, runningOwner: { pid: 4242, instance: 'linux:boot:123' } },
      });

      // Transitioning away from running automatically clears runningOwner.
      const finished = await runtime.updateScheduledTaskState('project-owner', created.task.id, {
        lastStatus: 'sent',
      });
      expect(finished.task.state.runningOwner).toBeUndefined();
      await runtime.upsertScheduledTask('project-owner', { ...edited.task, name: 'Renamed after completion' });
      expect(await runtime.listScheduledTasks('project-owner')).toMatchObject([{
        name: 'Renamed after completion',
        state: { lastStatus: 'sent', lastRunAt: 5000 },
      }]);
    } finally {
      await cleanup();
    }
  });

  it('keeps the active delivery across a stale save and clears its deadline on consumption', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const { task } = await runtime.upsertScheduledTask('project-owner', {
        name: 'Once', enabled: true, targetSessionId: 'ses_target',
        schedule: { kind: 'once', date: '2026-01-01', time: '15:00', timezone: 'UTC' },
        execution: { prompt: 'Run', useDefaults: true },
      });
      const due = Date.UTC(2026, 0, 1, 15);
      const admission = { lastScheduledFor: due, nextRunAt: due + 120_000, sendRetry: { due, attempts: 1 } };
      await runtime.updateScheduledTaskState('project-owner', task.id, admission);
      const edited = await runtime.upsertScheduledTask('project-owner', { ...task, name: 'Edited' });
      expect(edited.task.state).toMatchObject(admission);
      const consumed = await runtime.upsertScheduledTask('project-owner', { ...edited.task, enabled: false }, { consumedOnce: true });
      expect(consumed.task.state.nextRunAt).toBeUndefined();
      expect(consumed.task.state.sendRetry).toBeUndefined();
    } finally {
      await cleanup();
    }
  });

  it('does not export an enabled task without a device when recovery consumes it before sync starts', async () => {
    const { runtime, cleanup } = await createRuntime();
    try {
      const { task } = await runtime.upsertScheduledTask('project-owner', {
        name: 'Once', enabled: true,
        schedule: { kind: 'once', date: '2026-01-01', time: '15:00', timezone: 'UTC' },
        execution: { prompt: 'Run', useDefaults: true },
      });
      await runtime.updateScheduledTaskStateIf('project-owner', task.id, () => true,
        { lastStatus: 'error' }, { consumeOnce: () => true });
      const [stored] = await runtime.listScheduledTasks('project-owner');
      expect(stored.enabled).toBe(false);
      expect(stored.syncEnabled).toBeUndefined();
      expect(stored.runsOn).toBeUndefined();
    } finally {
      await cleanup();
    }
  });

  it('consumes a claimed once task in the conditional state write and keeps its edited definition and sync intent', async () => {
    const { runtime, cleanup } = await createRuntime();
    runtime.configureTaskSyncDevice('device_a');
    try {
      const { task } = await runtime.upsertScheduledTask('project-owner', {
        name: 'Once',
        enabled: true,
        schedule: { kind: 'once', date: '2026-01-01', time: '15:00', timezone: 'UTC' },
        execution: { prompt: 'Run', useDefaults: true },
      });
      const due = Date.UTC(2026, 0, 1, 15);
      const { task: claimed } = await runtime.updateScheduledTaskState('project-owner', task.id, {
        lastStatus: 'running', lastRunAt: due, lastScheduledFor: due, nextRunAt: due, runningOwner: { pid: 4242, instance: 'dead' },
      });
      await runtime.upsertScheduledTask('project-owner', { ...claimed, name: 'Edited while running' });
      const recover = (pid) => runtime.updateScheduledTaskStateIf('project-owner', task.id,
        (current) => current.state.runningOwner?.pid === pid,
        { lastStatus: 'error', lastError: 'Interrupted' }, { consumeOnce: () => true });

      expect((await recover(1)).updated).toBe(false);
      expect((await runtime.listScheduledTasks('project-owner'))[0].enabled).toBe(true);
      expect((await recover(4242)).updated).toBe(true);
      const [stored] = await runtime.listScheduledTasks('project-owner');
      expect(stored).toMatchObject({
        name: 'Edited while running', enabled: false, runsOn: 'device_a', syncEnabled: true,
        state: { lastStatus: 'error', lastScheduledFor: due },
      });
      expect(stored.state.runningOwner).toBeUndefined();
      expect(stored.state.nextRunAt).toBeUndefined();
    } finally {
      await cleanup();
    }
  });
});
