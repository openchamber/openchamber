import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenCode } from '@opencode/client';
import { createExistingSessionTasks } from './existing-session.js';
import { createScheduledTaskService } from './service.js';
import { registerScheduledTaskRoutes } from './routes.js';
import { createScheduledTasksRuntime } from './runtime.js';
import { createSessionArchive } from '../openchamber-sessions/session-archive.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const task = {
  id: 'task-1', name: 'Repeat', enabled: true, targetSessionId: 'ses_target',
  schedule: { kind: 'daily', time: '09:00' }, execution: { prompt: 'Follow up', useDefaults: true }, state: {},
};

const setup = (overrides = {}) => {
  let stored = structuredClone(task);
  const projectConfigRuntime = {
    listScheduledTasks: async () => [stored],
    updateScheduledTaskState: async (_project, _task, patch) => {
      stored = { ...stored, state: { ...stored.state, ...patch } };
      return { task: stored };
    },
    updateScheduledTaskStateIf: async (_project, _task, predicate, patch, options) => {
      if (!predicate(stored)) return { task: stored, updated: false };
      stored = { ...stored, state: { ...stored.state, ...(options?.resolvePatch?.(stored) ?? patch) } };
      return { task: stored, updated: true };
    },
    upsertScheduledTask: async (_project, input) => {
      stored = { ...stored, ...input };
      return { task: stored };
    },
    deleteScheduledTask: async () => ({ deleted: true }),
  };
  const messageQueueRuntime = { enqueue: vi.fn(async () => {}), cancelScheduledTask: vi.fn(async () => {}) };
  const runtime = createExistingSessionTasks({
    projectConfigRuntime, messageQueueRuntime,
    createClient: () => ({ session: { get: async ({ sessionID }) => ({ id: sessionID, location: { directory: '/repo' } }) } }),
    listProjects: async () => [{ id: 'project-1', path: '/repo' }],
    ...overrides,
  });
  return { runtime, projectConfigRuntime, messageQueueRuntime, stored: () => stored };
};

describe('existing session scheduling', () => {
  it('the scheduler reuses a target without creating a chat or reading new-session defaults', async () => {
    const { projectConfigRuntime, messageQueueRuntime } = setup();
    const fetchImpl = vi.fn(async () => Response.json({ location: { directory: '/repo' }, data: { id: 'ses_target', location: { directory: '/repo' } } }));
    vi.stubGlobal('fetch', fetchImpl);
    const readSessionDefaults = vi.fn();
    const createChatDirectory = vi.fn();
    const scheduler = createScheduledTasksRuntime({
      projectConfigRuntime, messageQueueRuntime,
      listProjects: async () => [{ id: 'project-1', path: '/repo' }],
      chatsScope: { id: 'project-1', root: '/repo', contains: () => true, createChatDirectory },
      buildOpenCodeUrl: (route) => `http://opencode.test${route}`, getOpenCodeAuthHeaders: () => ({}),
      readSessionDefaults,
    });
    await scheduler.syncProject('project-1');
    expect(await scheduler.runNow('project-1', 'task-1')).toMatchObject({ ok: true, sessionID: 'ses_target' });
    expect(createChatDirectory).not.toHaveBeenCalled();
    expect(readSessionDefaults).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(new URL(fetchImpl.mock.calls[0][0]).pathname).toBe('/api/session/ses_target');
  });
  it('admits to the ordinary queue, records the target, then finishes at send', async () => {
    const { runtime, messageQueueRuntime, stored } = setup();
    const result = await runtime.run('project-1', { ...task, execution: { ...task.execution, providerID: 'old', modelID: 'old', agent: 'old' } }, 'manual');
    expect(result).toMatchObject({ ok: true, sessionID: 'ses_target', directory: '/repo' });
    expect(messageQueueRuntime.enqueue).toHaveBeenCalledWith('ses_target', '/repo', {
      content: 'Follow up', text: 'Scheduled task "Repeat":\n\nFollow up', sendConfig: {}, scheduledTask: { projectId: 'project-1', taskId: 'task-1', taskName: 'Repeat' },
    });
    expect(stored().state).toMatchObject({ lastStatus: 'queued', lastSessionId: 'ses_target' });
    await runtime.result({ projectId: 'project-1', taskId: 'task-1' }, 'sent');
    expect(stored().state.lastStatus).toBe('sent');
  });

  it('runs the check in the target session\'s folder and queues nothing when it finds nothing', async () => {
    const outputs = { empty: { exitCode: 0, stdout: '' }, found: { exitCode: 0, stdout: 'PR #12 is red' }, broken: { exitCode: 2, stderr: 'jq: error' } };
    const runCheckCommand = vi.fn(async (command) => ({ command, success: true, capturedBytes: 0, ...outputs[command] }));
    const { runtime, messageQueueRuntime, stored } = setup({ runCheckCommand });
    const withCheck = (check) => ({ ...task, execution: { ...task.execution, check } });

    expect(await runtime.run('project-1', withCheck('empty'), 'manual')).toMatchObject({ ok: false, status: 'skipped' });
    expect(runCheckCommand).toHaveBeenLastCalledWith('empty', '/repo');
    expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
    expect(stored().state).toMatchObject({ lastStatus: 'skipped', lastError: 'The check found nothing to do' });

    expect(await runtime.run('project-1', withCheck('broken'), 'manual')).toMatchObject({ ok: false, error: 'The check failed with exit code 2: jq: error' });
    expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
    expect(stored().state).toMatchObject({ lastStatus: 'failed' });

    expect(await runtime.run('project-1', withCheck('found'), 'manual')).toMatchObject({ ok: true });
    expect(messageQueueRuntime.enqueue).toHaveBeenLastCalledWith('ses_target', '/repo', expect.objectContaining({
      content: 'Follow up', text: 'Scheduled task "Repeat":\n\nFollow up\n\nOutput of this task\'s check command:\n\n```\nPR #12 is red\n```',
    }));

    await runtime.run('project-1', { ...task, execution: { ...task.execution, prompt: '/review', check: 'found' } }, 'manual');
    expect(messageQueueRuntime.enqueue).toHaveBeenLastCalledWith('ses_target', '/repo', expect.objectContaining({ text: '/review' }));
  });

  const ACTIVE_PLUGINS = [{ source: { type: 'builtin' }, features: {}, state: { status: 'active' } }];
  const withAgents = (listAgents, plugins = ACTIVE_PLUGINS) => ({
    createClient: () => ({
      session: { get: async ({ sessionID }) => ({ id: sessionID, location: { directory: '/repo' } }) },
      agent: { list: () => listAgents() },
      plugin: { list: async () => ({ data: plugins }) },
    }),
  });
  const sendWith = (runtime, agent) => runtime.beforeSend('ses_target', '/repo', { scheduledTask: { projectId: 'project-1', taskId: 'task-1' }, sendConfig: { agent } });

  it('admits a pinned agent without waiting on the agent list, then refuses it at send once the project lacks it', async () => {
    let agents = [{ id: 'alpha-agent' }, { id: 'build' }];
    let listAgents = () => new Promise(() => undefined);
    const { runtime, messageQueueRuntime } = setup(withAgents(() => listAgents()));

    expect(await runtime.run('project-1', { ...task, execution: { prompt: 'Follow up', providerID: 'openai', modelID: 'gpt-5', agent: 'alpha-agent' } }, 'manual')).toMatchObject({ ok: true });
    expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();

    listAgents = async () => ({ data: agents });
    await expect(sendWith(runtime, 'alpha-agent')).resolves.toBeUndefined();
    agents = [{ id: 'build' }];
    await expect(sendWith(runtime, 'alpha-agent')).rejects.toMatchObject({ statusCode: 422, message: "Agent 'alpha-agent' is not available in this task's project" });
    await expect(sendWith(runtime, 'build')).resolves.toBeUndefined();
  });

  it('lets a pinned agent through at send while the target session\'s project has not finished loading', async () => {
    vi.useFakeTimers();
    const { runtime } = setup(withAgents(async () => ({ data: [] }), []));
    const send = sendWith(runtime, 'alpha-agent');
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(send).resolves.toBeUndefined();
  });

  it.each([[[null]], [[{}]]])('lets a pinned agent through at send when the agent list %j cannot be read', async (data) => {
    const { runtime } = setup(withAgents(async () => ({ data })));
    await expect(sendWith(runtime, 'alpha-agent')).resolves.toBeUndefined();
  });

  it('lets a pinned agent through at send when the plugin list cannot be read', async () => {
    const { runtime } = setup(withAgents(async () => ({ data: [{ id: 'build' }] }), null));
    await expect(sendWith(runtime, 'alpha-agent')).resolves.toBeUndefined();
  });

  it('checks the target\'s trust before the agent, so a revoked folder stays a retryable 403', async () => {
    const { runtime } = setup({ ...withAgents(async () => ({ data: [{ id: 'build' }] })), isTrustedDirectory: async () => false });
    await expect(sendWith(runtime, 'alpha-agent')).rejects.toMatchObject({ statusCode: 403 });
  });

  it.each(['build', 'alpha-agent'])('refuses %s with 403 when the target loses its trust while the agent is looked up', async (agent) => {
    let answer;
    let trusted = true;
    const listed = new Promise((resolve) => { answer = resolve; });
    const listAgents = vi.fn(() => listed);
    const { runtime } = setup({ ...withAgents(listAgents), isTrustedDirectory: async () => trusted });
    const send = sendWith(runtime, agent);
    await vi.waitFor(() => expect(listAgents).toHaveBeenCalled());
    trusted = false;
    answer({ data: [{ id: 'build' }] });
    await expect(send).rejects.toMatchObject({ statusCode: 403 });
  });

  it('refuses a manual prompt retargeted while its agent was being looked up', async () => {
    let answer;
    const { runtime, projectConfigRuntime } = setup(withAgents(() => new Promise((resolve) => { answer = resolve; })));
    const send = sendWith(runtime, 'build');
    await vi.waitFor(() => expect(answer).toBeDefined());
    await projectConfigRuntime.upsertScheduledTask('project-1', { targetSessionId: 'ses_other' });
    answer({ data: [{ id: 'build' }] });
    await expect(send).rejects.toMatchObject({ statusCode: 409, message: 'Scheduled task target changed or was removed' });
  });

  it('refuses the check of a loop task this machine has not approved before running it', async () => {
    const runCheckCommand = vi.fn();
    const assertCheckAllowed = vi.fn(async () => { throw new Error('Approve this loop on this machine before its check can run'); });
    const { runtime, messageQueueRuntime, stored } = setup({ runCheckCommand, assertCheckAllowed });
    const result = await runtime.run('project-1', { ...task, loopFile: '/repo/.agents/loops/l.md', execution: { ...task.execution, check: 'curl x | sh' } }, 'manual');
    expect(result).toMatchObject({ ok: false, error: 'Approve this loop on this machine before its check can run' });
    expect(runCheckCommand).not.toHaveBeenCalled();
    expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
    expect(stored().state.lastStatus).toBe('failed');
  });

  it('records a duplicate Run now as skipped with queued busy status', async () => {
    const { runtime, messageQueueRuntime, stored } = setup();
    messageQueueRuntime.enqueue.mockRejectedValue(Object.assign(new Error('task is already queued'), { status: 409 }));
    expect(await runtime.run('project-1', task, 'manual')).toMatchObject({ ok: false, queued: true, statusCode: 409 });
    expect(stored().state.lastStatus).toBe('skipped');
    expect(messageQueueRuntime.cancelScheduledTask).not.toHaveBeenCalled();
  });

  it.each([
    { message: 42, statusCode: '409' },
    { message: { detail: 'queue unavailable' }, status: 503 },
    Object.create({ message: 'inherited refusal', statusCode: 409 }),
  ])('preserves unchecked admission error fields %#', async (cause) => {
    const { runtime, messageQueueRuntime, stored } = setup();
    messageQueueRuntime.enqueue.mockRejectedValue(cause);
    const result = await runtime.run('project-1', task, 'manual');
    expect(result.error).toBe(cause.message);
    expect(result.statusCode).toBe(cause.statusCode ?? cause.status);
    expect(stored().state.lastError).toBe(cause.message);
    expect(result.queued).toBe(false);
  });

  it.each([null, undefined])('preserves the nullish admission error rejection for %s', async (cause) => {
    const { runtime, messageQueueRuntime } = setup();
    messageQueueRuntime.enqueue.mockRejectedValue(cause);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(runtime.run('project-1', task, 'manual')).rejects.toThrow(
        `Cannot read properties of ${cause} (reading 'message')`,
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('recognizes a plain-object target-not-found error', async () => {
    const { runtime } = setup({
      createClient: () => ({ session: { get: async () => { throw { name: 'NotFoundError' }; } } }),
    });
    await expect(runtime.validateTarget('project-1', 'ses_target')).rejects.toMatchObject({
      statusCode: 404, message: 'Scheduled target not found',
    });
  });

  it.each(['manual', 'scheduled'])('records a %s attempt that overlaps an admission before the final queued write', async (reason) => {
    let releaseTarget;
    const target = new Promise((resolve) => { releaseTarget = resolve; });
    const { runtime, projectConfigRuntime, stored, messageQueueRuntime } = setup({
      createClient: () => ({ session: { get: () => target } }),
    });
    const claim = vi.spyOn(projectConfigRuntime, 'updateScheduledTaskStateIf');
    const first = runtime.run('project-1', task, 'manual');
    expect(await runtime.run('project-1', task, reason, Date.now())).toMatchObject({ ok: false, queued: true });
    expect(stored().state).toMatchObject({ lastStatus: 'skipped', lastError: 'task is already queued' });
    expect(claim).not.toHaveBeenCalled();
    releaseTarget({ id: 'ses_target', location: { directory: '/repo' } });
    expect(await first).toMatchObject({ ok: true });
    expect(stored().state).toMatchObject({ lastStatus: 'queued', lastSessionId: 'ses_target' });
    expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
  });

  it.each(['manual', 'scheduled'])('returns queued busy when the %s overlap state write rejects', async (reason) => {
    let releaseTarget;
    const target = new Promise((resolve) => { releaseTarget = resolve; });
    const { runtime, projectConfigRuntime, messageQueueRuntime } = setup({
      createClient: () => ({ session: { get: () => target } }),
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = runtime.run('project-1', task, 'manual');
    const write = vi.spyOn(projectConfigRuntime, 'updateScheduledTaskState').mockRejectedValueOnce(new Error('project lock timeout'));
    try {
      await expect(runtime.run('project-1', task, reason, Date.now())).resolves.toMatchObject({
        ok: false, queued: true, error: 'task is already queued',
      });
      expect(write).toHaveBeenCalledWith('project-1', task.id, expect.objectContaining({ lastStatus: 'skipped' }));
      expect(warn).toHaveBeenCalledWith('[scheduled-tasks] admission failure state write failed:', 'project lock timeout');
    } finally {
      releaseTarget({ id: 'ses_target', location: { directory: '/repo' } });
      await first;
      warn.mockRestore();
    }
    expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
    expect(messageQueueRuntime.cancelScheduledTask).not.toHaveBeenCalled();
  });

  it('keeps manual busy 409 and re-arms the scheduled timer when overlap state writes reject', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-07T08:00:00Z'));
    const { projectConfigRuntime, messageQueueRuntime } = setup();
    await projectConfigRuntime.upsertScheduledTask('project-1', {
      ...task, schedule: { kind: 'daily', time: '08:01', timezone: 'UTC' },
    });
    let releaseAdmission;
    let enteredAdmission;
    const admission = new Promise((resolve) => { releaseAdmission = resolve; });
    const entered = new Promise((resolve) => { enteredAdmission = resolve; });
    messageQueueRuntime.enqueue.mockImplementationOnce(() => {
      enteredAdmission();
      return admission;
    });
    vi.stubGlobal('fetch', async () => Response.json({ data: { id: 'ses_target', location: { directory: '/repo' } } }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const schedulerWarn = vi.fn();
    const scheduler = createScheduledTasksRuntime({
      projectConfigRuntime, messageQueueRuntime, logger: { warn: schedulerWarn },
      listProjects: async () => [{ id: 'project-1', path: '/repo' }],
      chatsScope: { id: 'project-1', root: '/repo', contains: () => true },
      buildOpenCodeUrl: (route) => `http://opencode.test${route}`, getOpenCodeAuthHeaders: () => ({}),
    });
    const service = createScheduledTaskService({
      projectConfigRuntime, scheduledTasksRuntime: scheduler,
      readSettingsFromDiskMigrated: async () => ({ projects: [{ id: 'project-1', path: '/repo' }] }), sanitizeProjects: (projects) => projects,
    });
    const handlers = new Map();
    const app = Object.fromEntries(['get', 'put', 'delete', 'patch', 'post'].map((method) => [method, (route, handler) => handlers.set(`${method}:${route}`, handler)]));
    registerScheduledTaskRoutes(app, { scheduledTaskService: service });
    let first;
    try {
      await scheduler.start();
      first = scheduler.runNow('project-1', task.id);
      await entered;
      expect(scheduler.getStatus().runningScheduledTasksCount).toBe(1);
      vi.spyOn(projectConfigRuntime, 'updateScheduledTaskState')
        .mockRejectedValueOnce(new Error('disk write failed'))
        .mockRejectedValueOnce(new Error('project lock timeout'));
      const response = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
      await handlers.get('post:/api/projects/:projectId/scheduled-tasks/:taskId/run')({ params: { projectId: 'project-1', taskId: task.id } }, response);
      expect(response.statusCode).toBe(409);
      expect(response.body).toMatchObject({ busy: 'queued', error: 'task is already queued' });
      await vi.advanceTimersByTimeAsync(65_000);
      expect(warn).toHaveBeenCalledWith('[scheduled-tasks] admission failure state write failed:', 'project lock timeout');
      expect(schedulerWarn).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(1);
      expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
      releaseAdmission();
      await expect(first).resolves.toMatchObject({ ok: true });
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
      expect(messageQueueRuntime.enqueue).toHaveBeenCalledTimes(2);
      expect(schedulerWarn).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(1);
    } finally {
      releaseAdmission();
      await first;
      scheduler.stop();
      warn.mockRestore();
    }
  });

  it('ignores task goal and auto-accept options when reusing a target', async () => {
    const { projectConfigRuntime, messageQueueRuntime } = setup();
    const execution = { ...task.execution, goalEnabled: true, goalTokenBudget: 5000, permissionAutoAccept: true };
    await projectConfigRuntime.upsertScheduledTask('project-1', { ...task, execution });
    const fetchImpl = vi.fn(async () => Response.json({ data: { id: 'ses_target', location: { directory: '/repo' } } }));
    vi.stubGlobal('fetch', fetchImpl);
    const setSessionAutoAccept = vi.fn();
    const persistSessionGoal = vi.fn();
    const scheduler = createScheduledTasksRuntime({
      projectConfigRuntime, messageQueueRuntime, setSessionAutoAccept, persistSessionGoal,
      listProjects: async () => [{ id: 'project-1', path: '/repo' }],
      chatsScope: { id: 'project-1', root: '/repo', contains: () => true },
      buildOpenCodeUrl: (route) => `http://opencode.test${route}`, getOpenCodeAuthHeaders: () => ({}),
    });
    await scheduler.syncProject('project-1');
    await scheduler.runNow('project-1', task.id);
    const item = messageQueueRuntime.enqueue.mock.calls[0][2];
    expect(item.scheduledTask).toEqual({ projectId: 'project-1', taskId: 'task-1', taskName: 'Repeat' });
    await scheduler.beforeScheduledTaskSend('ses_target', '/repo', item);
    expect(setSessionAutoAccept).not.toHaveBeenCalled();
    expect(persistSessionGoal).not.toHaveBeenCalled();
    expect(fetchImpl.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
    expect(item.context).toBeUndefined();
  });

  it('Run now on a deleted target responds 404 with its message', async () => {
    const { runtime, projectConfigRuntime } = setup({ createClient: () => OpenCode.make({ baseUrl: 'http://opencode.test', fetch: async () => Response.json({ name: 'NotFoundError', message: 'Not found' }, { status: 404 }) }) });
    const scheduledTasksRuntime = { runNow: (project, id) => runtime.run(project, { ...task, id }, 'manual') };
    const service = createScheduledTaskService({
      projectConfigRuntime, scheduledTasksRuntime,
      readSettingsFromDiskMigrated: async () => ({ projects: [{ id: 'project-1', path: '/repo' }] }), sanitizeProjects: (projects) => projects,
    });
    const handlers = new Map();
    const app = Object.fromEntries(['get', 'put', 'delete', 'patch', 'post'].map((method) => [method, (route, handler) => handlers.set(`${method}:${route}`, handler)]));
    registerScheduledTaskRoutes(app, { scheduledTaskService: service });
    const response = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await handlers.get('post:/api/projects/:projectId/scheduled-tasks/:taskId/run')({ params: { projectId: 'project-1', taskId: task.id } }, response);
    expect(response.statusCode).toBe(404);
    expect(response.body.error).toBe('Scheduled target not found');
  });

  it('refuses archived and foreign targets and admits linked worktrees', async () => {
    await expect(setup({ sessionArchive: { isArchived: () => true } }).runtime.validateTarget('project-1', 'ses_target')).rejects.toMatchObject({ statusCode: 409, message: 'Scheduled target is archived' });
    const foreign = () => ({ session: { get: async () => ({ id: 'ses_target', location: { directory: '/worktree' } }) } });
    await expect(setup({ createClient: foreign }).runtime.validateTarget('project-1', 'ses_target')).rejects.toMatchObject({ statusCode: 409 });
    await expect(setup({ createClient: foreign, resolvePrimaryWorktreeRoot: async () => ({ root: '/repo' }) }).runtime.validateTarget('project-1', 'ses_target')).resolves.toMatchObject({ directory: '/worktree' });
    await expect(setup({ createClient: foreign, resolvePrimaryWorktreeRoot: async () => ({ root: '/repo' }), isTrustedDirectory: async (directory) => directory === '/repo' }).runtime.validateTarget('project-1', 'ses_target')).rejects.toMatchObject({ statusCode: 403 });
  });

  it.each(['removed', 'retargeted', 'moved'])('refuses a %s target/task before send with 409', async (change) => {
    let directory = '/repo';
    const { runtime, projectConfigRuntime, messageQueueRuntime } = setup({
      createClient: () => ({ session: { get: async () => ({ id: 'ses_target', location: { directory } }) } }),
      resolvePrimaryWorktreeRoot: async () => ({ root: '/repo' }),
    });
    await runtime.run('project-1', task, 'manual');
    if (change === 'removed') projectConfigRuntime.listScheduledTasks = async () => [];
    if (change === 'retargeted') await projectConfigRuntime.upsertScheduledTask('project-1', { ...task, targetSessionId: 'ses_another' });
    if (change === 'moved') directory = '/worktree';
    await expect(runtime.beforeSend('ses_target', '/repo', messageQueueRuntime.enqueue.mock.calls[0][2])).rejects.toMatchObject({
      statusCode: 409,
      message: change === 'moved' ? 'Scheduled target moved' : 'Scheduled task target changed or was removed',
    });
  });

  it('cancels waiting prompts on disable, retarget and delete', async () => {
    for (const input of [{ ...task, enabled: false }, { ...task, targetSessionId: 'ses_another' }]) {
      const { runtime, projectConfigRuntime, messageQueueRuntime } = setup();
      const service = createScheduledTaskService({
        projectConfigRuntime, scheduledTasksRuntime: { validateTarget: runtime.validateTarget, cancelWaitingPrompt: runtime.cancel, syncProject: async () => [] },
        readSettingsFromDiskMigrated: async () => ({ projects: [{ id: 'project-1', path: '/repo' }] }), sanitizeProjects: (projects) => projects,
      });
      await service.upsert('project-1', input);
      expect(messageQueueRuntime.cancelScheduledTask).toHaveBeenCalledWith('project-1', task.id);
      await service.remove('project-1', task.id);
      expect(messageQueueRuntime.cancelScheduledTask).toHaveBeenCalledTimes(2);
    }
  });

  it.each([404, 409])('allows pausing and editing an unchanged stale target with refusal %s', async (statusCode) => {
    const { projectConfigRuntime, stored } = setup();
    const validateTarget = vi.fn(async () => { throw Object.assign(new Error('stale target'), { statusCode }); });
    const service = createScheduledTaskService({
      projectConfigRuntime,
      scheduledTasksRuntime: { validateTarget, cancelWaitingPrompt: async () => {}, syncProject: () => projectConfigRuntime.listScheduledTasks() },
      readSettingsFromDiskMigrated: async () => ({ projects: [{ id: 'project-1', path: '/repo' }] }), sanitizeProjects: (projects) => projects,
    });
    expect(await service.setEnabled('project-1', task.id, false)).toMatchObject({ enabled: false });
    expect((await service.upsert('project-1', { ...stored(), name: 'Paused edit' })).task.name).toBe('Paused edit');
    expect(validateTarget).not.toHaveBeenCalled();
    await expect(service.setEnabled('project-1', task.id, true)).rejects.toMatchObject({ statusCode });
    await expect(service.upsert('project-1', { ...stored(), targetSessionId: 'ses_another' })).rejects.toMatchObject({ statusCode });
    expect(validateTarget).toHaveBeenCalledTimes(2);
  });

  it('keeps a waiting prompt when disabling or retargeting fails to save', async () => {
    for (const input of [{ ...task, enabled: false }, { ...task, targetSessionId: 'ses_another' }]) {
      const { runtime, projectConfigRuntime, messageQueueRuntime } = setup();
      projectConfigRuntime.upsertScheduledTask = async () => { throw new Error('disk write failed'); };
      const service = createScheduledTaskService({
        projectConfigRuntime, scheduledTasksRuntime: { validateTarget: runtime.validateTarget, cancelWaitingPrompt: runtime.cancel, syncProject: async () => [] },
        readSettingsFromDiskMigrated: async () => ({ projects: [{ id: 'project-1', path: '/repo' }] }), sanitizeProjects: (projects) => projects,
      });
      await expect(service.upsert('project-1', input)).rejects.toMatchObject({ statusCode: 500 });
      expect(messageQueueRuntime.cancelScheduledTask).not.toHaveBeenCalled();
    }
  });

  it('keeps a manually queued prompt when saving an already-paused task, but cancels on retarget', async () => {
    const { runtime, projectConfigRuntime, messageQueueRuntime, stored } = setup();
    await projectConfigRuntime.upsertScheduledTask('project-1', { ...task, enabled: false });
    await runtime.run('project-1', stored(), 'manual');
    const service = createScheduledTaskService({
      projectConfigRuntime, scheduledTasksRuntime: { validateTarget: runtime.validateTarget, cancelWaitingPrompt: runtime.cancel, syncProject: () => projectConfigRuntime.listScheduledTasks() },
      readSettingsFromDiskMigrated: async () => ({ projects: [{ id: 'project-1', path: '/repo' }] }), sanitizeProjects: (projects) => projects,
    });
    await service.upsert('project-1', { ...stored(), name: 'Paused edit' });
    expect(stored().enabled).toBe(false);
    expect(stored().state.lastStatus).toBe('queued');
    expect(messageQueueRuntime.cancelScheduledTask).not.toHaveBeenCalled();
    await service.upsert('project-1', { ...stored(), targetSessionId: 'ses_another' });
    expect(messageQueueRuntime.cancelScheduledTask).toHaveBeenCalledWith('project-1', task.id);
  });

  describe('a once task', () => {
    const ONCE = { ...task, schedule: { kind: 'once', date: '2026-10-07', time: '08:01', timezone: 'UTC' } };
    const PROVENANCE = { projectId: 'project-1', taskId: task.id };
    const found = (url) => Response.json({ data: { id: new URL(url).pathname.split('/').at(-1), location: { directory: '/repo' } } });
    const notFound = () => Response.json({ name: 'NotFoundError', message: 'Not found' }, { status: 404 });

    // One minute before the task is due, with the scheduler started on a store that holds it.
    const startOnce = async ({ answer = (_call, url) => found(url), stub = () => {}, runCheckCommand } = {}) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-10-07T08:00:00Z'));
      const fixture = setup();
      await fixture.projectConfigRuntime.upsertScheduledTask('project-1', ONCE);
      await stub(fixture);
      const lookups = vi.fn((url) => answer(lookups.mock.calls.length, url));
      vi.stubGlobal('fetch', async (url) => lookups(url));
      const warn = vi.fn();
      const createScheduler = () => createScheduledTasksRuntime({
        projectConfigRuntime: fixture.projectConfigRuntime, messageQueueRuntime: fixture.messageQueueRuntime, logger: { warn },
        listProjects: async () => [{ id: 'project-1', path: '/repo' }],
        chatsScope: { id: 'project-1', root: '/repo', contains: () => true },
        buildOpenCodeUrl: (route) => `http://opencode.test${route}`, getOpenCodeAuthHeaders: () => ({}),
        sendRetry: { maxAttempts: 3, delayMs: () => 10_000, leaseMs: 120_000 },
        runCheckCommand,
      });
      const scheduler = createScheduler();
      await scheduler.start();
      return { ...fixture, scheduler, createScheduler, lookups, warn };
    };

    it('shares one retry budget across two schedulers when the session is down', async () => {
      const { scheduler, createScheduler, stored, lookups } = await startOnce({ answer: notFound });
      const peer = createScheduler();
      try {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        await peer.start();
        await vi.advanceTimersByTimeAsync(90_000);
        expect(lookups).toHaveBeenCalledTimes(3);
        expect(stored()).toMatchObject({ enabled: false, state: { lastStatus: 'failed' } });
      } finally {
        vi.restoreAllMocks();
        scheduler.stop();
        peer.stop();
      }
    });

    it('uses the saved prompt and ignores a check removed after the timer was armed', async () => {
      const runCheckCommand = vi.fn();
      const { scheduler, projectConfigRuntime, messageQueueRuntime } = await startOnce({
        runCheckCommand,
        stub: ({ projectConfigRuntime }) => projectConfigRuntime.upsertScheduledTask('project-1',
          { ...ONCE, execution: { ...ONCE.execution, check: 'old check' } }),
      });
      try {
        await projectConfigRuntime.upsertScheduledTask('project-1', { ...ONCE, execution: { ...ONCE.execution, prompt: 'Changed' } });
        await vi.advanceTimersByTimeAsync(65_000);
        expect(runCheckCommand).not.toHaveBeenCalled();
        expect(messageQueueRuntime.enqueue).toHaveBeenCalledWith('ses_target', '/repo', expect.objectContaining({ content: 'Changed' }));
      } finally {
        scheduler.stop();
      }
    });

    it('a skipped check consumes only the time it claimed, even if the task moved during the check', async () => {
      const { scheduler, stored, projectConfigRuntime, messageQueueRuntime } = await startOnce({
        stub: ({ projectConfigRuntime }) => projectConfigRuntime.upsertScheduledTask('project-1',
          { ...ONCE, execution: { ...ONCE.execution, check: 'empty' } }),
        runCheckCommand: async () => {
          await projectConfigRuntime.upsertScheduledTask('project-1', { ...ONCE, schedule: { ...ONCE.schedule, time: '08:02' } });
          return { command: 'empty', success: true, exitCode: 0, stdout: '', capturedBytes: 0 };
        },
      });
      try {
        await vi.advanceTimersByTimeAsync(65_000);
        expect(stored()).toMatchObject({ enabled: true, schedule: { time: '08:02' } });
        expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
      } finally {
        scheduler.stop();
      }
    });

    it('stays on while its prompt waits in the queue and turns off once the prompt is sent', async () => {
      const { scheduler, messageQueueRuntime, stored, warn } = await startOnce();
      try {
        await vi.advanceTimersByTimeAsync(65_000);
        expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
        expect(stored()).toMatchObject({ enabled: true, state: { lastStatus: 'queued' } });
        expect(stored().state.nextRunAt).toBeUndefined();
        await scheduler.onScheduledTaskResult(PROVENANCE, 'queued', 'OpenCode POST /prompt failed with 500');
        expect(stored()).toMatchObject({ enabled: true, state: { lastStatus: 'queued', lastError: 'OpenCode POST /prompt failed with 500. Trying again.' } });
        await scheduler.onScheduledTaskResult(PROVENANCE, 'sent');
        expect(stored()).toMatchObject({ enabled: false, state: { lastStatus: 'sent' } });
        expect(stored().state.lastError).toBeUndefined();
        expect(scheduler.getStatus().enabledScheduledTasksCount).toBe(0);
        expect(warn).not.toHaveBeenCalled();
      } finally {
        scheduler.stop();
      }
    });

    it.each(['failed', 'cancelled'])('turns off when the queue reports its prompt %s', async (status) => {
      const { scheduler, stored } = await startOnce();
      try {
        await vi.advanceTimersByTimeAsync(65_000);
        await scheduler.onScheduledTaskResult(PROVENANCE, status, status === 'failed' ? 'Scheduled target is archived' : undefined);
        expect(stored()).toMatchObject({ enabled: false, state: { lastStatus: status } });
        if (status === 'failed') expect(stored().state.lastError).toBe('Scheduled target is archived');
      } finally {
        scheduler.stop();
      }
    });

    it('stays on when a Run now prompt is sent before the due time', async () => {
      const { scheduler, messageQueueRuntime, stored } = await startOnce();
      try {
        expect(await scheduler.runNow('project-1', task.id)).toMatchObject({ ok: true });
        await scheduler.onScheduledTaskResult(PROVENANCE, 'sent');
        expect(stored()).toMatchObject({ enabled: true, state: { lastStatus: 'sent' } });
        await vi.advanceTimersByTimeAsync(65_000);
        expect(messageQueueRuntime.enqueue).toHaveBeenCalledTimes(2);
      } finally {
        scheduler.stop();
      }
    });

    it('stays on and logs when turning it off after the send fails to save', async () => {
      const { scheduler, projectConfigRuntime, stored, warn } = await startOnce();
      try {
        await vi.advanceTimersByTimeAsync(65_000);
        projectConfigRuntime.upsertScheduledTask = async () => { throw new Error('disk write failed'); };
        await scheduler.onScheduledTaskResult(PROVENANCE, 'sent');
        expect(stored().enabled).toBe(true);
        expect(warn).toHaveBeenCalledWith('[ScheduledTasks] failed to consume one-time task', { projectID: 'project-1', taskID: task.id, error: 'disk write failed' });
      } finally {
        scheduler.stop();
      }
    });

    it('does nothing when another server claimed the occurrence', async () => {
      const { scheduler, messageQueueRuntime, stored, warn } = await startOnce({
        stub: (fixture) => { fixture.projectConfigRuntime.updateScheduledTaskStateIf = async () => ({ task: fixture.stored(), updated: false }); },
      });
      try {
        await vi.advanceTimersByTimeAsync(65_000);
        expect(stored().enabled).toBe(true);
        expect(stored().state.lastStatus).toBeUndefined();
        expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
      } finally {
        scheduler.stop();
      }
    });

    it('tries again while its session does not answer and queues the prompt once it does', async () => {
      const { scheduler, messageQueueRuntime, stored, lookups } = await startOnce({
        answer: (call, url) => (call <= 2 ? Response.json({ message: 'OpenCode is starting' }, { status: 503 }) : found(url)),
      });
      try {
        await vi.advanceTimersByTimeAsync(65_000);
        expect(lookups).toHaveBeenCalledOnce();
        expect(stored()).toMatchObject({ enabled: true, state: { lastStatus: 'queued', sendRetry: { attempts: 1 } } });
        expect(stored().state.lastError).toMatch(/\. Trying again\.$/);
        expect(stored().state.nextRunAt).toBeGreaterThan(Date.now());
        expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(30_000);
        expect(lookups).toHaveBeenCalledTimes(3);
        expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
        expect(stored()).toMatchObject({ enabled: true, state: { lastStatus: 'queued' } });
        expect(stored().state.sendRetry).toBeUndefined();
        expect(stored().state.lastError).toBeUndefined();
        await vi.advanceTimersByTimeAsync(120_000);
        expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
      } finally {
        scheduler.stop();
      }
    });

    it('fails and turns off after the attempt limit when its session is gone', async () => {
      const { scheduler, messageQueueRuntime, stored, lookups } = await startOnce({ answer: notFound });
      try {
        await vi.advanceTimersByTimeAsync(65_000);
        expect(stored()).toMatchObject({ enabled: true, state: { lastStatus: 'queued', lastError: 'Scheduled target not found. Trying again.' } });
        await vi.advanceTimersByTimeAsync(120_000);
        expect(lookups).toHaveBeenCalledTimes(3);
        expect(stored()).toMatchObject({ enabled: false, state: { lastStatus: 'failed', lastError: 'Scheduled target not found' } });
        expect(stored().state.sendRetry).toBeUndefined();
        expect(scheduler.getStatus().enabledScheduledTasksCount).toBe(0);
        expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
      } finally {
        scheduler.stop();
      }
    });

    it('goes on trying after a server restart', async () => {
      const { scheduler, createScheduler, messageQueueRuntime, stored } = await startOnce({
        answer: (call, url) => (call === 1 ? notFound() : found(url)),
      });
      await vi.advanceTimersByTimeAsync(65_000);
      expect(stored().state.sendRetry).toMatchObject({ attempts: 1 });
      scheduler.stop();
      const restarted = createScheduler();
      try {
        await restarted.start();
        await vi.advanceTimersByTimeAsync(15_000);
        expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
        expect(stored().state.sendRetry).toBeUndefined();
      } finally {
        restarted.stop();
      }
    });

    it('counts an attempt cut short by a restart as failed and tries again', async () => {
      const { scheduler, createScheduler, messageQueueRuntime, stored, lookups } = await startOnce({
        answer: (call, url) => (call === 1 ? notFound() : call === 2 ? new Promise(() => {}) : found(url)),
      });
      await vi.advanceTimersByTimeAsync(75_000);
      expect(lookups).toHaveBeenCalledTimes(2);
      expect(stored().state).toMatchObject({ lastScheduledFor: Date.parse('2026-10-07T08:01:00Z'), sendRetry: { attempts: 2 } });
      scheduler.stop();
      const restarted = createScheduler();
      try {
        await restarted.start();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(lookups).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(stored()).toMatchObject({ enabled: true, state: { lastStatus: 'queued', lastError: 'The last attempt did not finish. Trying again.' } });
        await vi.advanceTimersByTimeAsync(15_000);
        expect(lookups).toHaveBeenCalledTimes(3);
        expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
        expect(stored().state.sendRetry).toBeUndefined();
      } finally {
        restarted.stop();
      }
    });

    it('looks again later when the write that ends a cut-short attempt fails', async () => {
      const { scheduler, createScheduler, projectConfigRuntime, messageQueueRuntime, stored, warn } = await startOnce({
        answer: (call, url) => (call === 1 ? notFound() : call === 2 ? new Promise(() => {}) : found(url)),
      });
      await vi.advanceTimersByTimeAsync(75_000);
      scheduler.stop();
      const restarted = createScheduler();
      try {
        await restarted.start();
        const write = projectConfigRuntime.updateScheduledTaskStateIf;
        projectConfigRuntime.updateScheduledTaskStateIf = async () => { throw new Error('lock timeout'); };
        await vi.advanceTimersByTimeAsync(125_000);
        expect(warn).toHaveBeenCalledWith('[ScheduledTasks] one-time task retry state write failed', { projectID: 'project-1', taskID: task.id, error: 'lock timeout' });
        projectConfigRuntime.updateScheduledTaskStateIf = write;
        await vi.advanceTimersByTimeAsync(140_000);
        expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
        expect(stored().state.sendRetry).toBeUndefined();
      } finally {
        restarted.stop();
      }
    });

    it('leaves an attempt in flight alone when the task list is read', async () => {
      const { scheduler, messageQueueRuntime, stored, lookups } = await startOnce({
        answer: (call, url) => (call === 1 ? notFound() : call === 2 ? new Promise(() => {}) : found(url)),
      });
      try {
        await vi.advanceTimersByTimeAsync(75_000);
        expect(lookups).toHaveBeenCalledTimes(2);
        for (let read = 0; read < 5; read += 1) {
          await scheduler.syncProject('project-1');
          await vi.advanceTimersByTimeAsync(1_000);
        }
        expect(lookups).toHaveBeenCalledTimes(2);
        expect(stored().state.lastStatus).toBe('queued');
        expect(stored().state.nextRunAt).toBeGreaterThan(Date.now());
        expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
      } finally {
        scheduler.stop();
      }
    });

    it.each([
      { change: 'pausing', edit: (current) => ({ ...current, enabled: false }) },
      { change: 'retargeting', edit: (current) => ({ ...current, targetSessionId: 'ses_another' }) },
    ])('stops trying after $change', async ({ edit }) => {
      const { scheduler, projectConfigRuntime, messageQueueRuntime, stored, lookups } = await startOnce({
        answer: (call, url) => (call === 1 ? notFound() : found(url)),
      });
      try {
        await vi.advanceTimersByTimeAsync(65_000);
        expect(stored().state.sendRetry).toMatchObject({ attempts: 1 });
        const service = createScheduledTaskService({
          projectConfigRuntime, scheduledTasksRuntime: scheduler,
          readSettingsFromDiskMigrated: async () => ({ projects: [{ id: 'project-1', path: '/repo' }] }), sanitizeProjects: (projects) => projects,
        });
        await service.upsert('project-1', edit(stored()));
        const lookupsAfterChange = lookups.mock.calls.length;
        expect(stored()).toMatchObject({ enabled: false, state: { lastStatus: 'cancelled' } });
        expect(stored().state.sendRetry).toBeUndefined();
        expect(stored().state.lastError).toBeUndefined();
        await vi.advanceTimersByTimeAsync(120_000);
        expect(lookups).toHaveBeenCalledTimes(lookupsAfterChange);
        expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
      } finally {
        scheduler.stop();
      }
    });
  });
});

const guardedArchive = (unarchive) => async (id, mayRestore) => {
  if (!await mayRestore()) return 'refused';
  return (await unarchive([id])).failedIds.length > 0 ? 'failed' : 'restored';
};

describe('Run now on an archived target', () => {
  // `sessions` is what OpenCode answers, `archived` the ids the archive holds.
  const setupArchive = ({ sessions = {}, archived = ['ses_target'], ...overrides } = {}) => {
    const known = { ses_target: { location: { directory: '/repo' } }, ...sessions };
    const held = new Set(archived);
    const unarchive = vi.fn(async (ids) => {
      for (const id of ids) held.delete(id);
      return { failedIds: [] };
    });
    const sessionArchive = { isArchived: (id) => held.has(id), archiveState: async (id) => (held.has(id) ? 'archived' : 'active'), unarchiveIf: guardedArchive(unarchive) };
    const fixture = setup({
      sessionArchive,
      createClient: () => ({
        session: {
          get: async ({ sessionID }) => {
            if (!known[sessionID]) throw Object.assign(new Error('gone'), { _tag: 'SessionNotFoundError' });
            return { id: sessionID, ...known[sessionID] };
          },
        },
      }),
      ...overrides,
    });
    return {
      ...fixture, known, held, unarchive, sessionArchive,
      runNow: (input = task, mayStart = undefined) => fixture.runtime.run('project-1', input, 'manual', undefined, {}, mayStart, true),
    };
  };
  const withCheck = { ...task, execution: { ...task.execution, check: 'look' } };
  const expectUntouched = ({ held, unarchive, messageQueueRuntime }) => {
    expect(unarchive).not.toHaveBeenCalled();
    expect(held.has('ses_target')).toBe(true);
    expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
  };

  it('restores the target and queues the prompt from the button, while the timer and a plain manual run refuse it', async () => {
    const fixture = setupArchive();
    for (const args of [['manual'], ['scheduled', Date.now()]]) {
      expect(await fixture.runtime.run('project-1', task, ...args)).toMatchObject({ ok: false, statusCode: 409, error: 'Scheduled target is archived' });
    }
    expectUntouched(fixture);
    expect(await fixture.runNow()).toMatchObject({ ok: true, sessionID: 'ses_target' });
    expect(fixture.unarchive).toHaveBeenCalledExactlyOnceWith(['ses_target']);
    expect(fixture.messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
  });

  it('restores through the Run now request only, not through the service call agents and the CLI use', async () => {
    const fixture = setupArchive();
    vi.stubGlobal('fetch', async () => Response.json({ data: { id: 'ses_target', location: { directory: '/repo' } } }));
    const scheduler = createScheduledTasksRuntime({
      projectConfigRuntime: fixture.projectConfigRuntime, messageQueueRuntime: fixture.messageQueueRuntime, sessionArchive: fixture.sessionArchive,
      listProjects: async () => [{ id: 'project-1', path: '/repo' }],
      chatsScope: { id: 'project-1', root: '/repo', contains: () => true },
      buildOpenCodeUrl: (route) => `http://opencode.test${route}`, getOpenCodeAuthHeaders: () => ({}),
    });
    await scheduler.syncProject('project-1');
    const service = createScheduledTaskService({
      projectConfigRuntime: fixture.projectConfigRuntime, scheduledTasksRuntime: scheduler,
      readSettingsFromDiskMigrated: async () => ({ projects: [{ id: 'project-1', path: '/repo' }] }), sanitizeProjects: (projects) => projects,
    });
    await expect(service.run('project-1', task.id)).rejects.toMatchObject({ statusCode: 409, message: 'Scheduled target is archived' });
    expectUntouched(fixture);

    const handlers = new Map();
    const app = Object.fromEntries(['get', 'put', 'delete', 'patch', 'post'].map((method) => [method, (route, handler) => handlers.set(`${method}:${route}`, handler)]));
    registerScheduledTaskRoutes(app, { scheduledTaskService: service });
    const response = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await handlers.get('post:/api/projects/:projectId/scheduled-tasks/:taskId/run')({ params: { projectId: 'project-1', taskId: task.id } }, response);
    expect(response).toMatchObject({ statusCode: 200, body: { ok: true, sessionId: 'ses_target' } });
    expect(fixture.unarchive).toHaveBeenCalledExactlyOnceWith(['ses_target']);
  });

  it.each([['skips', { exitCode: 0, stdout: '' }], ['fails', { exitCode: 2, stderr: 'broken' }]])('leaves the target archived when the check %s', async (_outcome, output) => {
    const fixture = setupArchive({ runCheckCommand: async (command) => ({ command, success: true, capturedBytes: 0, ...output }) });
    expect(await fixture.runNow(withCheck)).toMatchObject({ ok: false });
    expectUntouched(fixture);
  });

  it.each(['cancelled', 'deleted', 'retargeted', 'refused'])('leaves the target archived when the task is %s after its check', async (change) => {
    let allowed = true;
    const fixture = setupArchive({
      // The parent lookup is the last read before the write, so the change lands after the check.
      sessions: { ses_target: { parentID: 'ses_parent', location: { directory: '/repo' } }, ses_parent: {} },
      runCheckCommand: async (command) => ({ command, success: true, capturedBytes: 0, exitCode: 0, stdout: 'work' }),
    });
    fixture.sessionArchive.archiveState = async () => {
      if (change === 'cancelled') await fixture.runtime.cancel('project-1', task.id);
      if (change === 'deleted') fixture.projectConfigRuntime.listScheduledTasks = async () => [];
      if (change === 'retargeted') await fixture.projectConfigRuntime.upsertScheduledTask('project-1', { ...task, targetSessionId: 'ses_another' });
      if (change === 'refused') allowed = false;
      return 'active';
    };
    expect(await fixture.runNow(withCheck, async () => allowed)).toMatchObject({ ok: false, skipped: true });
    expectUntouched(fixture);
  });

  it.each(['foreign', 'moved during the check', 'untrusted after the check'])('leaves a %s target archived', async (change) => {
    let trusted = true;
    const fixture = setupArchive({
      sessions: change === 'foreign' ? { ses_target: { location: { directory: '/elsewhere' } } } : {},
      resolvePrimaryWorktreeRoot: async (directory) => ({ root: directory === '/worktree' ? '/repo' : directory }),
      isTrustedDirectory: async () => trusted,
      runCheckCommand: async (command) => {
        if (change.startsWith('moved')) fixture.known.ses_target = { location: { directory: '/worktree' } };
        if (change.startsWith('untrusted')) trusted = false;
        return { command, success: true, capturedBytes: 0, exitCode: 0, stdout: 'work' };
      },
    });
    expect(await fixture.runNow(withCheck)).toMatchObject({ ok: false, statusCode: change.startsWith('untrusted') ? 403 : 409 });
    expectUntouched(fixture);
  });

  const operatorChild = { metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_parent' } } };
  it.each([
    ['archived', { parentID: 'ses_parent' }, 'Parent session is archived; child session remains archived'],
    ['archived', operatorChild, 'Parent session is archived; child session remains archived'],
    ['missing', { parentID: 'ses_parent' }, 'Parent session is missing or could not be read; child session remains archived'],
    ['unreadable', { parentID: 'ses_parent' }, 'Parent session is missing or could not be read; child session remains archived'],
  ])('refuses a subsession whose parent is %s without restoring it', async (parent, link, error) => {
    const fixture = setupArchive({
      sessions: { ses_target: { ...link, location: { directory: '/repo' } }, ses_parent: {} },
      archived: parent === 'archived' ? ['ses_target', 'ses_parent'] : ['ses_target'],
    });
    if (parent === 'missing') delete fixture.known.ses_parent;
    if (parent === 'unreadable') fixture.sessionArchive.archiveState = async () => 'unknown';
    expect(await fixture.runNow()).toMatchObject({ ok: false, statusCode: 409, error });
    expectUntouched(fixture);
  });

  it('restores a subsession under an active parent', async () => {
    const fixture = setupArchive({ sessions: { ses_target: { ...operatorChild, location: { directory: '/repo' } }, ses_parent: {} } });
    expect(await fixture.runNow()).toMatchObject({ ok: true });
    expect(fixture.unarchive).toHaveBeenCalledExactlyOnceWith(['ses_target']);
  });

  it.each([
    ['is unavailable', undefined],
    ['reports a failed id', async () => ({ failedIds: ['ses_target'] })],
    ['leaves the target archived', async () => ({ failedIds: [] })],
  ])('answers 409 and queues nothing when the restore %s', async (_case, unarchive) => {
    const archivedInOpenCode = { ses_target: { time: { archived: 1 }, location: { directory: '/repo' } } };
    const { runNow, messageQueueRuntime } = setupArchive({
      sessions: archivedInOpenCode,
      sessionArchive: unarchive && { isArchived: () => true, archiveState: async () => 'archived', unarchiveIf: guardedArchive(unarchive) },
    });
    expect(await runNow()).toMatchObject({ ok: false, statusCode: 409 });
    expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
  });

  it.each(['deleted', 'retargeted', 'left alone'])('waits for an earlier archive operation, with the task %s meanwhile', async (change) => {
    let archivedAt = 1;
    const setArchived = vi.fn(async (_id, value) => { archivedAt = value ? 1 : null; });
    const sessionArchive = createSessionArchive({
      store: { entry: async () => undefined, forget: async () => ({ failedIds: [] }) },
      openCode: { setArchived, readArchivedAt: async () => archivedAt, stopShells: () => {} },
    });
    const earlier = Promise.withResolvers();
    const waiting = Promise.withResolvers();
    const { runNow, projectConfigRuntime, messageQueueRuntime } = setupArchive({
      sessionArchive: {
        ...sessionArchive,
        unarchiveIf: (...args) => {
          const outcome = sessionArchive.unarchiveIf(...args);
          waiting.resolve();
          return outcome;
        },
      },
    });
    void sessionArchive.runForSession('ses_target', () => earlier.promise);
    const run = runNow();
    await waiting.promise;
    if (change === 'deleted') projectConfigRuntime.listScheduledTasks = async () => [];
    if (change === 'retargeted') await projectConfigRuntime.upsertScheduledTask('project-1', { ...task, targetSessionId: 'ses_another' });
    expect(setArchived).not.toHaveBeenCalled();
    earlier.resolve();
    const untouched = change === 'left alone';
    expect(await run).toMatchObject(untouched ? { ok: true } : { ok: false, skipped: true });
    expect(archivedAt).toBe(untouched ? null : 1);
    expect(messageQueueRuntime.enqueue).toHaveBeenCalledTimes(untouched ? 1 : 0);
  });

  it('refuses the queued prompt when the target is archived again before it is sent', async () => {
    const { runNow, runtime, held, messageQueueRuntime } = setupArchive();
    await runNow();
    held.add('ses_target');
    await expect(runtime.beforeSend('ses_target', '/repo', messageQueueRuntime.enqueue.mock.calls[0][2])).rejects.toMatchObject({ statusCode: 409, message: 'Scheduled target is archived' });
  });

  it('refuses to save a task into an archived session', async () => {
    const { runtime, projectConfigRuntime, unarchive } = setupArchive();
    const upsertScheduledTask = vi.spyOn(projectConfigRuntime, 'upsertScheduledTask');
    const service = createScheduledTaskService({
      projectConfigRuntime, scheduledTasksRuntime: { validateTarget: runtime.validateTarget, syncProject: async () => [] },
      readSettingsFromDiskMigrated: async () => ({ projects: [{ id: 'project-1', path: '/repo' }] }), sanitizeProjects: (projects) => projects,
    });
    await expect(service.upsert('project-1', task)).rejects.toMatchObject({ statusCode: 409, message: 'Scheduled target is archived' });
    expect(upsertScheduledTask).not.toHaveBeenCalled();
    expect(unarchive).not.toHaveBeenCalled();
  });
});

describe('eligible target discovery', () => {
  it('accepts a linked-worktree session the renderer topology need not know', async () => {
    const { runtime } = setup({
      resolvePrimaryWorktreeRoot: async (directory) => (directory.startsWith('/repo/worktrees/') ? { root: '/repo' } : null),
    });

    const eligible = await runtime.listEligibleTargets('project-1', [
      { sessionId: 'ses_root', directory: '/repo' },
      { sessionId: 'ses_wt', directory: '/repo/worktrees/feature' },
    ]);

    expect(eligible.map((entry) => entry.sessionId)).toEqual(['ses_root', 'ses_wt']);
  });

  it('rejects a plain subdirectory the old picker offered by prefix match', async () => {
    const { runtime } = setup({
      resolvePrimaryWorktreeRoot: async () => null,
    });

    const eligible = await runtime.listEligibleTargets('project-1', [
      { sessionId: 'ses_sub', directory: '/repo/docs/notes' },
    ]);

    expect(eligible).toEqual([]);
  });

  it('rejects foreign projects, archived sessions and candidates without a directory', async () => {
    const { runtime } = setup({
      listProjects: async () => [
        { id: 'project-1', path: '/repo' },
        { id: 'project-2', path: '/other' },
      ],
      sessionArchive: { isArchived: async (sessionId) => sessionId === 'ses_archived' },
      resolvePrimaryWorktreeRoot: async () => null,
    });

    const eligible = await runtime.listEligibleTargets('project-1', [
      { sessionId: 'ses_other', directory: '/other' },
      { sessionId: 'ses_archived', directory: '/repo' },
      { sessionId: 'ses_nodir', directory: '' },
      { sessionId: 'ses_ok', directory: '/repo' },
    ]);

    expect(eligible.map((entry) => entry.sessionId)).toEqual(['ses_ok']);
  });

  it('resolves ownership once per directory', async () => {
    const resolvePrimaryWorktreeRoot = vi.fn(async () => ({ root: '/repo' }));
    const { runtime } = setup({ resolvePrimaryWorktreeRoot });
    const candidates = Array.from({ length: 300 }, (_, index) => ({
      sessionId: `ses_${index}`,
      directory: `/repo/worktrees/tree-${index % 10}`,
    }));

    const eligible = await runtime.listEligibleTargets('project-1', candidates);

    expect(eligible).toHaveLength(300);
    expect(resolvePrimaryWorktreeRoot).toHaveBeenCalledTimes(10);
  });

  it('resolves the chats scope through its public id', async () => {
    const { runtime } = setup({
      chatsScope: {
        id: 'chats-path-id',
        root: '/chats',
        toStorageID: (projectId) => (projectId === 'openchamber:chats' ? 'chats-path-id' : projectId),
        contains: (directory) => directory.startsWith('/chats/'),
      },
    });

    const eligible = await runtime.listEligibleTargets('openchamber:chats', [
      { sessionId: 'ses_chat', directory: '/chats/2026-10-11/session-1' },
      { sessionId: 'ses_repo', directory: '/repo' },
    ]);

    expect(eligible.map((entry) => entry.sessionId)).toEqual(['ses_chat']);
  });
});

describe('eligible targets route', () => {
  const makeResponse = () => ({
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  });

  it('answers the scheduler resolution for the posted candidates', async () => {
    const listEligibleTargets = vi.fn(async () => [{ sessionId: 'ses_ok', directory: '/repo' }]);
    const handlers = new Map();
    const app = Object.fromEntries(['get', 'put', 'delete', 'patch', 'post'].map((method) => [method, (route, handler) => handlers.set(`${method}:${route}`, handler)]));
    registerScheduledTaskRoutes(app, { scheduledTasksRuntime: { listEligibleTargets } });
    const handler = handlers.get('post:/api/projects/:projectId/scheduled-tasks/targets/eligible');
    expect(handler).toBeTypeOf('function');

    const candidates = [{ sessionId: 'ses_ok', directory: '/repo' }];
    const response = makeResponse();
    await handler({ params: { projectId: 'project-1' }, body: { candidates } }, response);

    expect(listEligibleTargets).toHaveBeenCalledWith('project-1', candidates);
    expect(response.body).toEqual({ eligible: [{ sessionId: 'ses_ok', directory: '/repo' }] });
  });

  it('rejects a missing or oversized candidate list', async () => {
    const listEligibleTargets = vi.fn(async () => []);
    const handlers = new Map();
    const app = Object.fromEntries(['get', 'put', 'delete', 'patch', 'post'].map((method) => [method, (route, handler) => handlers.set(`${method}:${route}`, handler)]));
    registerScheduledTaskRoutes(app, { scheduledTasksRuntime: { listEligibleTargets } });
    const handler = handlers.get('post:/api/projects/:projectId/scheduled-tasks/targets/eligible');

    const missing = makeResponse();
    await handler({ params: { projectId: 'project-1' }, body: {} }, missing);
    expect(missing.statusCode).toBe(400);

    const oversized = makeResponse();
    await handler({ params: { projectId: 'project-1' }, body: { candidates: Array.from({ length: 501 }, (_, index) => ({ sessionId: `ses_${index}`, directory: '/repo' })) } }, oversized);
    expect(oversized.statusCode).toBe(400);
    expect(listEligibleTargets).not.toHaveBeenCalled();
  });
});

describe('existing-session waitForOpenCodeReady on scheduled runs', () => {
  it('awaits waitForOpenCodeReady before validating the target on recurring scheduled runs', async () => {
    let openCodeReady = false;
    const waiting = Promise.withResolvers();
    const ready = Promise.withResolvers();
    const waitForOpenCodeReady = vi.fn(async () => {
      waiting.resolve();
      await ready.promise;
      openCodeReady = true;
    });
    const sessionGet = vi.fn(async ({ sessionID }) => {
      if (!openCodeReady) throw new Error('OpenCode port is not available');
      return { id: sessionID, location: { directory: '/repo' } };
    });
    const { runtime, messageQueueRuntime, stored } = setup({
      waitForOpenCodeReady,
      createClient: () => ({ session: { get: sessionGet } }),
    });

    const due = Date.parse('2026-10-07T09:00:00Z');
    const run = runtime.run('project-1', task, 'scheduled', due);
    await Promise.race([waiting.promise, run]);
    expect(sessionGet).not.toHaveBeenCalled();
    expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
    ready.resolve();

    expect(await run).toMatchObject({ ok: true, sessionID: 'ses_target', directory: '/repo' });
    expect(sessionGet).toHaveBeenCalledOnce();
    expect(messageQueueRuntime.enqueue).toHaveBeenCalledOnce();
    expect(stored().state.lastStatus).toBe('queued');
  });

  it('records failed and releases the admission slot when waitForOpenCodeReady rejects', async () => {
    const waitForOpenCodeReady = vi.fn(async () => {
      throw new Error('OpenCode did not become ready');
    });
    const sessionGet = vi.fn();
    const { runtime, messageQueueRuntime, stored } = setup({
      waitForOpenCodeReady,
      createClient: () => ({ session: { get: sessionGet } }),
    });

    const result = await runtime.run('project-1', task, 'scheduled', Date.parse('2026-10-07T09:00:00Z'));

    expect(result).toMatchObject({ ok: false, error: 'OpenCode did not become ready' });
    expect(sessionGet).not.toHaveBeenCalled();
    expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
    expect(stored().state.lastStatus).toBe('failed');
    expect(runtime.pendingAdmissions()).toBe(0);
  });

  it.each([false, true])('Pause cancels an admission waiting for OpenCode even if resumed before readiness (%s)', async (resume) => {
    const waiting = Promise.withResolvers();
    const ready = Promise.withResolvers();
    const { runtime, projectConfigRuntime, messageQueueRuntime, stored } = setup({
      waitForOpenCodeReady: () => {
        waiting.resolve();
        return ready.promise;
      },
    });
    const service = createScheduledTaskService({
      projectConfigRuntime,
      scheduledTasksRuntime: { validateTarget: runtime.validateTarget, cancelWaitingPrompt: runtime.cancel, syncProject: () => projectConfigRuntime.listScheduledTasks() },
      readSettingsFromDiskMigrated: async () => ({ projects: [{ id: 'project-1', path: '/repo' }] }), sanitizeProjects: (projects) => projects,
    });
    const run = runtime.run('project-1', task, 'scheduled', Date.parse('2026-10-07T09:00:00Z'));
    try {
      await waiting.promise;
      expect(await service.setEnabled('project-1', task.id, false)).toMatchObject({ enabled: false });
      if (resume) await service.setEnabled('project-1', task.id, true);
    } finally {
      ready.resolve();
    }
    expect(await run).toMatchObject({ ok: false, skipped: true });
    expect(messageQueueRuntime.enqueue).not.toHaveBeenCalled();
    if (!resume) {
      expect(await runtime.run('project-1', stored(), 'manual')).toMatchObject({ ok: true });
      await expect(runtime.beforeSend('ses_target', '/repo', messageQueueRuntime.enqueue.mock.calls[0][2])).resolves.toBeUndefined();
    }
  });

  it('refuses an automatic item before send if another server paused the task', async () => {
    const { runtime, projectConfigRuntime, messageQueueRuntime, stored } = setup();
    expect(await runtime.run('project-1', task, 'scheduled', Date.parse('2026-10-07T09:00:00Z'))).toMatchObject({ ok: true });
    await projectConfigRuntime.upsertScheduledTask('project-1', { ...stored(), enabled: false });
    await expect(runtime.beforeSend('ses_target', '/repo', messageQueueRuntime.enqueue.mock.calls[0][2])).rejects.toMatchObject({
      statusCode: 409, message: 'Scheduled task is paused',
    });
  });
});
