import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMessageQueueRuntime } from '../message-queue/runtime.js';
import { createOpenChamberControlService } from '../openchamber-control/service.js';
import { createProjectConfigRuntime } from '../projects/project-config.js';
import { CHATS_SCOPE_PUBLIC_ID, createChatsScope } from './chats-scope.js';
import { createScheduledTasksRuntime } from './runtime.js';
import { createScheduledTaskService } from './service.js';

const SESSION = 'ses_caller';
const SAME = 'The check found the same as the last time the prompt was sent';

let root;
let chatDirectory;
let posts;
let checkResult;
let promptStatus;
let servers;

const startServer = async () => {
  const config = createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: path.join(root, 'projects') });
  const chatsScope = createChatsScope(path.join(root, 'chats'));
  await chatsScope.refreshRealRoot();
  const settings = { projects: [{ id: 'project-1', path: path.join(root, 'repo') }] };
  let scheduler;
  const queue = createMessageQueueRuntime({
    globalEventHub: { subscribeEvent: () => () => {}, subscribeStatus: () => () => {}, isConnected: () => true },
    buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    beforeScheduledTaskSend: (...args) => scheduler.beforeScheduledTaskSend(...args),
    validateScheduledTaskTarget: (...args) => scheduler.validateTarget(...args),
    onScheduledTaskResult: (...args) => scheduler.onScheduledTaskResult(...args),
    dataDir: root,
    dispatchQuietMs: 0,
    retryDelayMs: () => 0,
    scheduledMaxAttempts: 1,
  });
  await queue.start();
  scheduler = createScheduledTasksRuntime({
    projectConfigRuntime: config,
    messageQueueRuntime: queue,
    chatsScope,
    listProjects: async () => settings.projects,
    buildOpenCodeUrl: (route) => `http://opencode.test${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    runCheckCommand: async (command) => ({ command, success: true, capturedBytes: 0, ...checkResult }),
    logger: { info: () => {}, warn: () => {} },
  });
  const service = createScheduledTaskService({
    readSettingsFromDiskMigrated: async () => settings,
    sanitizeProjects: (projects) => projects,
    projectConfigRuntime: config,
    scheduledTasksRuntime: scheduler,
    chatsScope,
  });
  const control = createOpenChamberControlService({ scheduledTaskService: service });
  const server = {
    /** The agent tool's call from the session that lives in a chat folder. */
    tool: (action, input) => control.execute(action, input, chatDirectory, { contextSessionId: SESSION }),
    list: () => service.list(CHATS_SCOPE_PUBLIC_ID),
    state: async (id) => (await service.list(CHATS_SCOPE_PUBLIC_ID)).find((task) => task.id === id).state,
    async fire(id) {
      const result = await service.run(CHATS_SCOPE_PUBLIC_ID, id);
      if (result.skipped) return result.skipped;
      await vi.waitFor(async () => expect((await server.state(id)).lastStatus).toMatch(/^(sent|failed)$/));
      return (await server.state(id)).lastStatus;
    },
    async stop() {
      scheduler.stop();
      queue.stop();
      await queue.flush();
    },
  };
  servers.push(server);
  return server;
};

const wrapped = (data) => Response.json({ location: { directory: chatDirectory }, data });
const found = (stdout) => { checkResult = { exitCode: 0, stdout }; };
const prompts = () => posts.filter((post) => post.route === 'prompt').map((post) => post.body);
const create = async (server, input = {}) => (await server.tool('schedule.create', {
  name: 'Disk watch', prompt: 'Free some space', cron: '0 * * * *', check: 'disk', checkOnChange: true, targetSessionId: SESSION, ...input,
})).task;

beforeEach(async () => {
  root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-check-on-change-')));
  chatDirectory = path.join(root, 'chats', '2026-01-01', 'session-1');
  await fs.mkdir(chatDirectory, { recursive: true });
  await fs.mkdir(path.join(root, 'repo'));
  posts = [];
  servers = [];
  promptStatus = 200;
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
    const { pathname } = new URL(String(input));
    if (init.method === 'POST') {
      const route = pathname.split('/').at(-1);
      if (route === 'prompt' && promptStatus !== 200) return new Response('boom', { status: promptStatus });
      posts.push({ pathname, route, body: JSON.parse(init.body) });
      return wrapped({ id: 'ses_new' });
    }
    if (pathname === '/api/session/active') return Response.json({ data: {} });
    if (pathname.endsWith('/message')) return Response.json({ data: [], cursor: {} });
    if (pathname === `/api/session/${SESSION}`) return wrapped({ id: SESSION, location: { directory: chatDirectory } });
    if (pathname === '/api/plugin') return wrapped([{ source: { type: 'builtin' }, features: {}, state: { status: 'active' } }]);
    if (pathname === '/api/command') return wrapped([{ name: 'review' }]);
    return wrapped([]);
  }));
});

afterEach(async () => {
  for (const server of servers) await server.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});

describe('a session scheduling itself', () => {
  it('creates a task for its own chat that the user sees in the Chats list', async () => {
    const server = await startServer();
    const task = await create(server);
    expect(await server.list()).toMatchObject([{
      id: task.id, name: 'Disk watch', enabled: true, targetSessionId: SESSION,
      execution: { check: 'disk', checkOnChange: true, useDefaults: true },
    }]);
  });

  it('tells the session that the prompt comes from its schedule', async () => {
    const server = await startServer();
    const task = await create(server);
    found('95% full');
    await server.fire(task.id);
    expect(prompts()).toEqual([{
      id: expect.any(String),
      text: 'Scheduled task "Disk watch":\n\nFree some space\n\nOutput of this task\'s check command:\n\n```\n95% full\n```',
      metadata: { source: 'openchamber-schedule', schedule: { id: task.id, name: 'Disk watch' } },
    }]);
  });

  it('keeps a slash command runnable and names its schedule before it', async () => {
    const server = await startServer();
    const task = await create(server, { prompt: '/review now' });
    found('95% full');
    await server.fire(task.id);
    const sent = posts.filter((post) => post.pathname.startsWith(`/api/session/${SESSION}/`));
    expect(sent.map((post) => post.route)).toEqual(['synthetic', 'command']);
    expect(sent[0].body.text).toContain('Scheduled task "Disk watch"');
    expect(sent[1].body).toMatchObject({ name: 'review', text: 'now' });
  });
});

describe('checkOnChange', () => {
  it('sends the same finding once, a new one again, and the first one after it went away', async () => {
    const server = await startServer();
    const task = await create(server);

    found('95% full');
    expect(await server.fire(task.id)).toBe('sent');
    expect(await server.fire(task.id)).toBe(SAME);
    expect(await server.state(task.id)).toMatchObject({ lastStatus: 'skipped', lastError: SAME });
    expect(prompts()).toHaveLength(1);

    found('97% full');
    expect(await server.fire(task.id)).toBe('sent');
    expect(await server.fire(task.id)).toBe(SAME);

    found('');
    expect(await server.fire(task.id)).toBe('The check found nothing to do');
    found('97% full');
    expect(await server.fire(task.id)).toBe('sent');
    expect(prompts()).toHaveLength(3);
  });

  it('remembers across a restart and an edit that keeps the check', async () => {
    const first = await startServer();
    const task = await create(first);
    found('95% full');
    await first.fire(task.id);
    await first.stop();

    const second = await startServer();
    await second.list();
    await second.tool('schedule.update', { taskId: task.id, prompt: 'Free at least 20 GB' });
    expect(await second.fire(task.id)).toBe(SAME);
    expect(prompts()).toHaveLength(1);
  });

  it('sends again when the prompt never reached the session', async () => {
    const server = await startServer();
    const task = await create(server);
    found('95% full');
    promptStatus = 500;
    expect(await server.fire(task.id)).toBe('failed');
    promptStatus = 200;
    expect(await server.fire(task.id)).toBe('sent');
  });

  it('a check that fails does not forget the last finding', async () => {
    const server = await startServer();
    const task = await create(server);
    found('95% full');
    await server.fire(task.id);
    checkResult = { exitCode: 127, stderr: 'disk: not found' };
    await expect(server.fire(task.id)).rejects.toThrow('exit code 127');
    found('95% full');
    expect(await server.fire(task.id)).toBe(SAME);
  });

  it('skips unchanged findings by default', async () => {
    const server = await startServer();
    const task = await create(server, { checkOnChange: undefined });
    expect(task.execution.checkOnChange).toBe(true);
    found('95% full');
    expect(await server.fire(task.id)).toBe('sent');
    expect(await server.fire(task.id)).toBe(SAME);
  });

  it('sends every finding when checkOnChange is explicitly false', async () => {
    const server = await startServer();
    const task = await create(server, { checkOnChange: false });
    expect(task.execution).not.toHaveProperty('checkOnChange');
    found('95% full');
    expect(await server.fire(task.id)).toBe('sent');
    expect(await server.fire(task.id)).toBe('sent');
    expect(prompts()).toHaveLength(2);
  });

  it('holds for a task that starts a new session each run', async () => {
    const server = await startServer();
    const task = await create(server, { targetSessionId: undefined, model: 'provider/model' });
    const sessions = () => posts.filter((post) => post.pathname === '/api/session').length;
    found('95% full');
    expect(await server.fire(task.id)).toBe('sent');
    expect(await server.fire(task.id)).toBe(SAME);
    expect(sessions()).toBe(1);
    found('');
    await server.fire(task.id);
    found('95% full');
    expect(await server.fire(task.id)).toBe('sent');
    expect(sessions()).toBe(2);
  });

  it('is refused without a check and goes away with it', async () => {
    const server = await startServer();
    await expect(create(server, { check: undefined })).rejects.toThrow('checkOnChange requires check');
    const task = await create(server);
    const updated = await server.tool('schedule.update', { taskId: task.id, check: '' });
    expect(updated.task.execution).not.toHaveProperty('checkOnChange');
  });
});
