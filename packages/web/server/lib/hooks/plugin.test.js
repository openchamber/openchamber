import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HOOKS_EVENT_ROUTE, materializeHooksPlugin } from './plugin.js';
import { classifyHookRead } from './read-scope.js';
import { materializePermissionHookPlugin } from '../permission-auto-accept/hook.js';

const temporaryDirectories = [];
const originalUrl = process.env.OPENCHAMBER_AGENT_TOOL_URL;
const originalToken = process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;

afterEach(async () => {
  const pending = globalThis[Symbol.for('openchamber.hooks.pendingContext')];
  if (pending) {
    pending.sessions?.clear?.();
    pending.stops?.clear?.();
    pending.modelNotices?.clear?.();
    pending.promptAttempts?.clear?.();
    pending.tools?.clear?.();
    pending.prompts?.clear?.();
    pending.stopPrompts?.clear?.();
    pending.cancelledPrompts?.clear?.();
    pending.sessionEpochs?.clear?.();
    if ('totalBytes' in pending) pending.totalBytes = 0;
    if ('order' in pending) pending.order = 0;
  }
  const dedupe = globalThis[Symbol.for('openchamber.hooks.eventDedupe')];
  if (dedupe instanceof Map) dedupe.clear();
  vi.unstubAllGlobals();
  if (originalUrl === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
  else process.env.OPENCHAMBER_AGENT_TOOL_URL = originalUrl;
  if (originalToken === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
  else process.env.OPENCHAMBER_AGENT_TOOL_TOKEN = originalToken;
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const createMockContext = () => {
  const sessionHooks = new Map();
  const toolHooks = new Map();
  const shellHooks = new Set();
  const permissionHooks = [];
  const syntheticNotices = [];
  const queuedEvents = [];
  let eventWaiter = null;
  let subscription = null;
  let sessionRecord = null;
  const sessionContexts = new Map();

  const pushEvent = (event) => {
    if (eventWaiter) {
      const resolve = eventWaiter;
      eventWaiter = null;
      resolve({ value: event, done: false });
    } else {
      queuedEvents.push(event);
    }
  };

  const iterator = {
    next: () => {
      if (queuedEvents.length > 0) return Promise.resolve({ value: queuedEvents.shift(), done: false });
      return new Promise((resolve) => {
        eventWaiter = resolve;
      });
    },
  };

  const ctx = {
    location: { directory: '/work/repo' },
    session: {
      hook: async (name, fn) => {
        const list = sessionHooks.get(name) ?? [];
        list.push(fn);
        sessionHooks.set(name, list);
        return { dispose: async () => {} };
      },
      get: async ({ sessionID }) => (sessionRecord && sessionRecord.id === sessionID ? sessionRecord : null),
      context: async ({ sessionID }) => sessionContexts.get(sessionID) ?? [],
      synthetic: async (notice) => {
        syntheticNotices.push(notice);
        return notice;
      },
    },
    tool: {
      list: async () => ['read', 'glob', 'grep', 'shell'].map(id => ({ id })),
      hook: async (name, fn) => {
        const list = toolHooks.get(name) ?? [];
        list.push(fn);
        toolHooks.set(name, list);
        return { dispose: async () => {} };
      },
    },
    shell: {
      hook: async (name, fn) => {
        expect(name).toBe('create.before');
        shellHooks.add(fn);
        return { dispose: async () => shellHooks.delete(fn) };
      },
    },
    permission: {
      hook: async (name, fn) => {
        if (name === 'evaluate') permissionHooks.push(fn);
        return { dispose: async () => {} };
      },
    },
    event: {
      subscribe: (options) => {
        subscription = options;
        return { [Symbol.asyncIterator]: () => iterator };
      },
    },
  };

  return {
    ctx,
    sessionHooks,
    toolHooks,
    shellHooks,
    permissionHooks,
    syntheticNotices,
    pushEvent,
    getSubscription: () => subscription,
    setSession: (record) => { sessionRecord = record; },
    setSessionContext: (sessionID, messages) => { sessionContexts.set(sessionID, messages); },
  };
};

const loadPlugin = async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-hooks-plugin-'));
  temporaryDirectories.push(directory);
  const pluginDirectory = await materializeHooksPlugin({ fsPromises: fs, path, instanceDir: directory });
  expect(JSON.parse(await fs.readFile(path.join(pluginDirectory, 'package.json'), 'utf8'))).toMatchObject({ name: 'openchamber-hooks' });
  const mod = await import(`${pathToFileURL(path.join(pluginDirectory, 'index.js')).href}?t=${Date.now()}-${Math.random()}`);
  return mod.default;
};

const configureCallback = () => {
  process.env.OPENCHAMBER_AGENT_TOOL_URL = 'http://127.0.0.1:41234/api/openchamber/agent-tool';
  process.env.OPENCHAMBER_AGENT_TOOL_TOKEN = 'hook-token';
};

const stubFetch = (answer) => {
  const fetchMock = vi.fn(async (_url, init) => new Response(JSON.stringify(answer(JSON.parse(init.body))), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const createDeferred = () => {
  let resolve;
  const promise = new Promise((next) => { resolve = next; });
  return { promise, resolve };
};

const flushMicrotasks = async (count = 8) => {
  for (let index = 0; index < count; index += 1) await Promise.resolve();
};

const hookOutcome = (overrides = {}) => ({
  hookId: 'h1',
  hookName: 'Guard',
  scope: 'user',
  status: 'ok',
  exitCode: 0,
  ...overrides,
});

const initGit = root => execFileSync('git', ['-C', root, 'init', '-q'], {
  env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
});

const createReadProject = async (mock) => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-read-'));
  temporaryDirectories.push(parent);
  const root = path.join(await fs.realpath(parent), 'project');
  await fs.mkdir(root);
  initGit(root);
  for (const file of ['main.ts', 'other.ts']) await fs.writeFile(path.join(root, file), 'original');
  mock.ctx.location.directory = root;
  vi.stubGlobal('fetch', async (_url, init) => {
    const { data, directory } = JSON.parse(init.body);
    return Response.json({
      blocked: { reason: 'review', requiresApproval: true, policy: 'a'.repeat(64),
        readScope: await classifyHookRead(data, directory) },
      outcomes: [hookOutcome({ status: 'error', warning: true, reason: 'optional context unavailable' })],
    });
  });
  return root;
};

const readApproval = async () => {
  configureCallback();
  const mock = createMockContext();
  const root = await createReadProject(mock);
  const create = vi.fn(async () => ({ sessionID: 's', id: 'f' }));
  const state = { approval: 'session-read', path: 'main.ts' };
  mock.ctx.session.form = {
    create, cancel: vi.fn(),
    get: async () => {
      await state.onAnswer?.();
      return { sessionID: 's', id: 'f', state: { status: 'answered', answer: { approval: state.approval } } };
    },
  };
  await (await loadPlugin()).setup(mock.ctx);
  let id = 0;
  const call = (command) => mock.toolHooks.get('execute.before')[0]({
    sessionID: 's', id: String(++id), tool: command ? 'shell' : 'read',
    input: command ? { command } : { path: state.path },
  });
  return { mock, root, call, state, create };
};

describe('hooks plugin', () => {
  it('keeps a pending approval alive beyond two minutes and accepts the late answer', async () => {
    configureCallback();
    stubFetch(() => ({ blocked: { reason: 'needs consent', requiresApproval: true } }));
    const mock = createMockContext();
    const opened = createDeferred();
    const cancel = vi.fn();
    let answered = false;
    mock.ctx.session.form = {
      create: async () => ({ sessionID: 's', id: 'f' }),
      get: async () => {
        opened.resolve();
        return { sessionID: 's', id: 'f', state: answered
          ? { status: 'answered', answer: { approval: 'onaylıyorum' } } : { status: 'pending' } };
      },
      cancel,
    };
    await (await loadPlugin()).setup(mock.ctx);
    vi.useFakeTimers();
    try {
      const run = mock.toolHooks.get('execute.before')[0]({ sessionID: 's', id: 't', tool: 'shell', input: { command: 'git push' } });
      let status = 'pending';
      void run.then(() => { status = 'approved'; }, () => { status = 'denied'; });
      await opened.promise;
      await vi.advanceTimersByTimeAsync(185000);
      expect(status).toBe('pending');
      expect(cancel).not.toHaveBeenCalled();
      answered = true;
      await vi.advanceTimersByTimeAsync(1000);
      await run;
      expect(status).toBe('approved');
    } finally { vi.useRealTimers(); }
  });

  it('cancels an interrupted approval even while the form read is stalled', async () => {
    configureCallback();
    stubFetch(() => ({ blocked: { reason: 'needs consent', requiresApproval: true } }));
    const mock = createMockContext();
    const opened = createDeferred();
    const cancel = vi.fn();
    mock.ctx.session.form = {
      create: async () => ({ sessionID: 's', id: 'f' }),
      get: () => { opened.resolve(); return new Promise(() => {}); },
      cancel,
    };
    await (await loadPlugin()).setup(mock.ctx);
    vi.useFakeTimers();
    try {
      const run = mock.toolHooks.get('execute.before')[0]({ sessionID: 's', id: 't', tool: 'shell', input: { command: 'git push' } });
      const denied = expect(run).rejects.toThrow('needs consent');
      await opened.promise;
      mock.pushEvent({ id: 'int', type: 'session.execution.interrupted', data: { sessionID: 's' } });
      await vi.advanceTimersByTimeAsync(1000);
      await denied;
      expect(cancel).toHaveBeenCalledWith({ sessionID: 's', formID: 'f' });
    } finally { vi.useRealTimers(); }
  });

  it('uses only three fixed decisions and describes the operation without serializing input', async () => {
    configureCallback();
    stubFetch(() => ({ blocked: { requiresApproval: true,
      policy: 'f'.repeat(64), reason: 'Check the file pattern. Approve once or enter “onaylıyorum” in the approval form.' } }));
    const mock = createMockContext();
    const create = vi.fn(async () => ({ sessionID: 's', id: 'f' }));
    mock.ctx.session.form = {
      create, get: async () => ({ sessionID: 's', id: 'f', state: { status: 'answered', answer: { approval: 'no' } } }),
      cancel: vi.fn(),
    };
    await (await loadPlugin()).setup(mock.ctx);
    await expect(mock.toolHooks.get('execute.before')[0]({ sessionID: 's', id: 't', tool: 'glob',
      input: { pattern: 'packages/*/package.json', extra: 'not for display' } })).rejects.toThrow();
    const form = create.mock.calls[0][0];
    const field = form.fields[0];
    expect(field.custom).toBe(false);
    expect(field.options.map(({ value }) => value)).toEqual(['no', 'onaylıyorum', 'session']);
    expect(field.description).toContain('packages/\\*/package.json');
    expect(field.description).toContain('Check the file pattern.');
    expect(field.description).not.toMatch(/~~~|not for display|Approve once|"pattern"|\{[\s\S]*\}/);
    expect(field.title).not.toMatch(/minutes|120/);
  });

  it.each([undefined, 'invalid'])('refuses a session grant without a verified hook policy: %s', async (policy) => {
    configureCallback();
    stubFetch(() => ({ blocked: { reason: '[guard] Review push', requiresApproval: true, policy } }));
    const mock = createMockContext();
    const create = vi.fn(async () => ({ sessionID: 's', id: 'f' }));
    mock.ctx.session.form = {
      create, get: async () => ({ sessionID: 's', id: 'f', state: { status: 'answered', answer: { approval: 'session' } } }),
      cancel: vi.fn(),
    };
    await (await loadPlugin()).setup(mock.ctx);
    for (const workdir of ['/repo/first', '/repo/second']) {
      await expect(mock.toolHooks.get('execute.before')[0]({ sessionID: 's', id: workdir, tool: 'shell',
        input: { command: 'git push origin topic', workdir } })).rejects.toThrow('[guard] Review push');
      const field = create.mock.calls.at(-1)[0].fields[0];
      expect(field.options.map(({ value }) => value)).toEqual(['no', 'onaylıyorum']);
      expect(field.description).toContain('git push origin topic');
      expect(field.description).toContain(workdir);
      expect(field.description).toContain('\\[guard\\] Review push');
    }
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('reuses session consent only for the same guarded action and reruns every guard', async () => {
    configureCallback();
    let reason = 'review this search';
    let policy = 'a'.repeat(64);
    let block = false;
    const fetch = stubFetch(() => ({ blocked: block ? { reason: 'denied by guard' }
      : { reason, requiresApproval: true, policy } }));
    const mock = createMockContext();
    let decision = 'session';
    const create = vi.fn(async ({ sessionID }) => ({ sessionID, id: 'f' }));
    mock.ctx.session.form = {
      create, get: async ({ sessionID }) => ({ sessionID, id: 'f', state: { status: 'answered', answer: { approval: decision } } }),
      cancel: vi.fn(),
    };
    await (await loadPlugin()).setup(mock.ctx);
    const execute = mock.toolHooks.get('execute.before')[0];
    let nextId = 0;
    const call = (sessionID = 's', pattern = 'packages/*') =>
      execute({ sessionID, id: String(++nextId), tool: 'glob', input: { pattern } });
    await call();
    decision = 'no';
    await call();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenCalledTimes(1);
    block = true;
    await expect(call()).rejects.toThrow('denied by guard');
    block = false;
    await expect(call('other')).rejects.toThrow();
    await expect(call('s', 'docs/*')).rejects.toThrow();
    reason = 'new reason';
    await expect(call()).rejects.toThrow();
    reason = 'review this search';
    policy = 'b'.repeat(64);
    await expect(call()).rejects.toThrow();
    policy = 'a'.repeat(64);
    mock.ctx.location.directory = '/different';
    await expect(call()).rejects.toThrow();
    mock.ctx.location.directory = '/work/repo';
    await call();
    mock.pushEvent({ id: 'deleted', type: 'session.deleted', data: { sessionID: 's' } });
    await flushMicrotasks();
    await expect(call()).rejects.toThrow();
    decision = 'session';
    await call();
    decision = 'no';
    process.env.OPENCHAMBER_AGENT_TOOL_TOKEN = 'new-owner';
    await expect(call()).rejects.toThrow();
  });

  it('reuses only the explicit read decision within the same actor, project, session and policy', async () => {
    configureCallback();
    const mock = createMockContext();
    let decision = 'onaylıyorum';
    const create = vi.fn(async ({ sessionID }) => ({ sessionID, id: 'f' }));
    mock.ctx.session.form = {
      create, get: async ({ sessionID }) => ({ sessionID, id: 'f', state: { status: 'answered', answer: { approval: decision } } }),
      cancel: vi.fn(),
    };
    let policy = 'a'.repeat(64);
    let denied = false;
    let target = 'team/app';
    let kind = 'pull-request';
    let rewrite = false;
    const fetch = stubFetch((body) => {
      const blocked = denied ? { reason: 'veto' } : {
        reason: 'review', requiresApproval: true, policy,
        readScope: kind && { kind, target, number: 12 },
      };
      return rewrite ? { blocked, updatedInput: body.data.tool_input } : { blocked };
    });
    await (await loadPlugin()).setup(mock.ctx);
    const execute = mock.toolHooks.get('execute.before')[0];
    let id = 0;
    const call = (overrides = {}, input = {}) => execute({
      sessionID: 's', agent: 'build', id: String(++id), tool: 'shell',
      input: { command: `gh pr view ${id} --repo ${target}`, description: `Check reviews ${id}`, ...input }, ...overrides,
    });
    await call();
    expect(create.mock.calls[0][0].metadata).toMatchObject({ purpose: 'Check reviews 1', readScope: { kind, target } });
    expect(create.mock.calls[0][0].fields[0].options.map(x => x.value)).toEqual(['no', 'onaylıyorum', 'session-read']);
    decision = 'session-read';
    await call();
    decision = 'no';
    await call();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(create).toHaveBeenCalledTimes(2);
    await expect(call({ agent: 'other' })).rejects.toThrow();
    await expect(call({ codemode: true })).rejects.toThrow();
    await expect(call({ sessionID: 'other' })).rejects.toThrow();
    mock.ctx.location.directory = '/work/other';
    await expect(call()).rejects.toThrow();
    mock.ctx.location.directory = '/work/repo';
    await expect(call({}, { workdir: '/elsewhere' })).rejects.toThrow();
    target = 'team/other';
    await expect(call()).rejects.toThrow();
    target = 'team/app';
    policy = 'b'.repeat(64);
    await expect(call()).rejects.toThrow();
    policy = 'a'.repeat(64);
    denied = true;
    await expect(call()).rejects.toThrow('veto');
    denied = false;
    rewrite = true;
    await expect(call()).rejects.toThrow();
    rewrite = false;
    kind = undefined;
    for (decision of ['session-read', 'session']) {
      await expect(call({}, { command: 'git push', description: 'Read reviews' })).rejects.toThrow();
      expect(create.mock.calls.at(-1)[0].fields[0].options.map(x => x.value)).toEqual(['no', 'onaylıyorum']);
    }
  });

  it('never carries a grant into a location where the tool can change directory or machine', async () => {
    configureCallback();
    const mock = createMockContext();
    const root = await createReadProject(mock);
    let decision = 'session-read';
    const create = vi.fn(async () => ({ sessionID: 's', id: 'f' }));
    mock.ctx.session.form = {
      create, get: async () => ({ sessionID: 's', id: 'f', state: { status: 'answered', answer: { approval: decision } } }),
      cancel: vi.fn(),
    };
    await (await loadPlugin()).setup(mock.ctx);
    const execute = mock.toolHooks.get('execute.before')[0];
    const call = (tool, input) => execute({ sessionID: 's', id: tool, tool, input });
    await call('shell', { command: 'git status' });
    await call('read', { path: 'main.ts' });
    decision = 'session';
    await call('glob', { pattern: '*.ts' });
    decision = 'no';
    mock.ctx.tool.list = async () => [{ id: 'cd' }, { id: 'shell' }, { id: 'read' }, { id: 'glob' }];
    await expect(call('shell', { command: 'git status -sb' })).rejects.toThrow();
    const prompt = create.mock.calls.at(-1)[0];
    expect(prompt.metadata.target).toBe('git status -sb');
    expect(prompt.fields[0].description).not.toContain(root);
    await expect(call('shell', { command: 'git status', workdir: '/chosen' })).rejects.toThrow();
    expect(create.mock.calls.at(-1)[0].metadata.target).toBe('git status · /chosen');
    await expect(call('read', { path: 'other.ts' })).rejects.toThrow();
    await expect(call('glob', { pattern: '*.ts' })).rejects.toThrow();
    mock.ctx.tool.list = async () => { throw new Error('unavailable'); };
    await expect(call('shell', { command: 'git status' })).rejects.toThrow();
    expect(create.mock.calls.at(-1)[0].metadata.target).toBe('git status');
    for (const [form] of create.mock.calls.slice(3)) {
      expect(form.fields[0].options.map(o => o.value)).toEqual(['no', 'onaylıyorum']);
      expect(form.metadata.readScope).toBeUndefined();
    }
  });

  it('checks the actual shell directory and environment until a scoped command finishes', async () => {
    configureCallback();
    const mock = createMockContext();
    const root = await createReadProject(mock);
    mock.ctx.session.form = {
      create: async () => ({ sessionID: 's', id: 'f' }),
      get: async () => ({ sessionID: 's', id: 'f', state: { status: 'answered', answer: { approval: 'session-read' } } }),
      cancel: vi.fn(),
    };
    await (await loadPlugin()).setup(mock.ctx);
    const invoke = async (env, cwd = root, command = 'git status') => {
      const { PATH, HOME, SHELL } = process.env;
      for (const hook of mock.shellHooks) await hook({ env: { PATH, HOME, SHELL, ...env }, cwd, command });
    };
    for (const id of ['first', 'reused']) {
      const call = { sessionID: 's', id, tool: 'shell', input: { command: 'git status' } };
      await mock.toolHooks.get('execute.before')[0](call);
      await invoke({});
      await invoke({ GIT_DIR: 'another' }, '/other', 'unrelated');
      await expect(invoke({}, '/other')).rejects.toThrow('approval');
      for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_CONFIG_COUNT', 'GIT_ICASE_PATHSPECS', 'GH_HOST', 'PATH', 'HOME', 'SHELL']) {
        await expect(invoke({ [name]: 'another' }), name).rejects.toThrow('approval');
      }
      await mock.toolHooks.get('execute.after')[0]({ ...call, status: 'completed' });
      await invoke({ GIT_DIR: 'another' });
    }
    const first = { sessionID: 's', id: 'left', tool: 'shell', input: { command: 'git status' } };
    const second = { ...first, id: 'right' };
    await Promise.all([first, second].map(call => mock.toolHooks.get('execute.before')[0](call)));
    await mock.toolHooks.get('execute.after')[0]({ ...first, status: 'completed' });
    await expect(invoke({ GH_HOST: 'another' })).rejects.toThrow('approval');
    await mock.toolHooks.get('execute.after')[0]({ ...second, status: 'error' });
    await invoke({ GH_HOST: 'another' });
  });

  it.each(['onaylıyorum', 'session-read'])('rejects a substituted file during the form and forgets the answer: %s', async (approval) => {
    const { root, call, state, create } = await readApproval();
    const file = path.join(root, 'main.ts');
    state.approval = approval;
    state.onAnswer = async () => {
      await fs.rename(file, `${file}.old`);
      await fs.symlink('other.ts', file);
    };
    await expect(call()).rejects.toThrow();
    expect(create.mock.calls[0][0].metadata.readScope).toEqual({ kind: 'source', target: root });
    await fs.rename(`${file}.old`, file);
    state.onAnswer = undefined;
    state.approval = 'no';
    await expect(call()).rejects.toThrow('review');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it.each(['onaylıyorum', 'session'])('also binds exact read decisions to the pending file: %s', async (approval) => {
    const { root, call, state, create } = await readApproval();
    state.path = 'data.json';
    const file = path.join(root, state.path);
    await fs.writeFile(file, '{}');
    state.approval = approval;
    state.onAnswer = () => fs.writeFile(file, '{"changed":true}');
    await expect(call()).rejects.toThrow();
    expect(create.mock.calls[0][0].metadata.readScope).toBeUndefined();
    state.onAnswer = undefined;
    state.approval = 'no';
    await expect(call()).rejects.toThrow('review');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('keeps an exact read tied to the original destination of a symlink', async () => {
    const { root, call, state, create } = await readApproval();
    state.path = 'link.ts';
    const link = path.join(root, state.path);
    await fs.symlink('main.ts', link);
    state.approval = 'session';
    state.onAnswer = async () => {
      await fs.unlink(link);
      await fs.symlink('other.ts', link);
    };
    await expect(call()).rejects.toThrow('approval');
    expect(create.mock.calls[0][0].metadata.readScope).toBeUndefined();
    state.onAnswer = undefined;
    await call();
    state.approval = 'no';
    await call();
    await fs.unlink(link);
    await fs.symlink('main.ts', link);
    await expect(call()).rejects.toThrow('review');
    expect(create).toHaveBeenCalledTimes(3);
  });

  it('refuses a file that appears while a one-time read is pending', async () => {
    const { root, call, state, create } = await readApproval();
    state.path = 'absent.ts';
    state.approval = 'onaylıyorum';
    state.onAnswer = () => fs.writeFile(path.join(root, state.path), 'new');
    await expect(call()).rejects.toThrow('approval');
    expect(create.mock.calls[0][0].fields[0].options.map(o => o.value)).toEqual(['no', 'onaylıyorum']);
  });

  it('checks the original directory even when an exact read still points to a missing file', async () => {
    const { root, call, state } = await readApproval();
    state.path = 'absent.ts';
    state.approval = 'onaylıyorum';
    state.onAnswer = async () => {
      await fs.rename(root, `${root}-old`);
      await fs.mkdir(root);
    };
    await expect(call()).rejects.toThrow('approval');
  });

  it('checks a one-time source approval when session grants are unavailable', async () => {
    const { root, call, state, mock, create } = await readApproval();
    mock.ctx.tool.list = async () => [];
    state.approval = 'onaylıyorum';
    state.onAnswer = () => fs.unlink(path.join(root, 'main.ts'));
    await expect(call()).rejects.toThrow();
    expect(create.mock.calls[0][0].fields[0].options.map(o => o.value)).toEqual(['no', 'onaylıyorum']);
  });

  it('checks the shell target of a one-time Git read without a session option', async () => {
    const { root, call, state, mock, create } = await readApproval();
    mock.ctx.tool.list = async () => [];
    state.approval = 'onaylıyorum';
    const command = 'git status';
    await call(command);
    expect(create.mock.calls[0][0].fields[0].options.map(o => o.value)).toEqual(['no', 'onaylıyorum']);
    const invoke = cwd => Promise.all([...mock.shellHooks].map(hook => hook({ command, cwd, env: process.env })));
    await invoke(root);
    await expect(invoke(path.dirname(root))).rejects.toThrow('approval');
  });

  it.each([undefined, 'git diff -- main.ts'])('rechecks file identity after a notice on a reused grant: %s', async (command) => {
    const { root, call, state, create, mock } = await readApproval();
    await call(command);
    if (command) {
      for (const hook of mock.shellHooks) await hook({ command, cwd: root, env: process.env });
    }
    state.approval = 'no';
    mock.ctx.session.synthetic = () => fs.rename(path.join(root, 'other.ts'), path.join(root, 'main.ts'));
    await expect(call(command)).rejects.toThrow();
    expect(create).toHaveBeenCalledTimes(1);
    await expect(call(command)).rejects.toThrow('review');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it.each(['onaylıyorum', 'session-read'])('does not approve a different checkout at the same path: %s', async (approval) => {
    const { root, call, state, create } = await readApproval();
    state.approval = approval;
    const marker = path.join(root, '.git');
    state.onAnswer = async () => {
      await fs.rename(marker, `${marker}-old`);
      initGit(root);
    };
    await expect(call('git status')).rejects.toThrow();
    await fs.rm(marker, { recursive: true });
    await fs.rename(`${marker}-old`, marker);
    state.onAnswer = undefined;
    state.approval = 'no';
    await expect(call('git status')).rejects.toThrow('review');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('does not reuse a grant after replacing the directory at the same path', async () => {
    const { root, call, state, create } = await readApproval();
    await call();
    await fs.rename(root, `${root}-old`);
    await fs.mkdir(root);
    await fs.writeFile(path.join(root, 'main.ts'), 'different project');
    state.approval = 'no';
    await expect(call()).rejects.toThrow('review');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('rejects an exact session grant if a directory switch becomes available before use', async () => {
    const { mock, state, create } = await readApproval();
    const list = mock.ctx.tool.list;
    state.approval = 'session';
    state.onAnswer = () => { mock.ctx.tool.list = async () => [{ id: 'glob' }, { id: 'cd' }]; };
    const search = () => mock.toolHooks.get('execute.before')[0]({ sessionID: 's', id: 'g', tool: 'glob', input: { pattern: '*.ts' } });
    await expect(search()).rejects.toThrow('no longer valid');
    mock.ctx.tool.list = list;
    state.onAnswer = undefined;
    state.approval = 'no';
    await expect(search()).rejects.toThrow();
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('blocks a location that stops being fixed during approval', async () => {
    const { call, mock, state } = await readApproval();
    state.onAnswer = () => { mock.ctx.tool.list = async () => [{ id: 'cd' }, { id: 'read' }]; };
    await expect(call()).rejects.toThrow();
  });

  it('invalidates a one-time read when the workspace changes at the same path', async () => {
    const { call, mock, state } = await readApproval();
    mock.ctx.location.workspaceID = 'first';
    state.approval = 'onaylıyorum';
    state.onAnswer = () => { mock.ctx.location.workspaceID = 'second'; };
    await expect(call()).rejects.toThrow();
  });

  it('invalidates a Git status approval when HEAD switches between unborn branches', async () => {
    const { root, call, state } = await readApproval();
    state.approval = 'onaylıyorum';
    state.onAnswer = () => fs.writeFile(path.join(root, '.git/HEAD'), 'ref: refs/heads/another\n');
    await expect(call('git status -sb')).rejects.toThrow('approval');
  });

  it('waits for the actual Git shell target before sharing the decision with another call', async () => {
    const { root, call, state, mock, create } = await readApproval();
    const command = 'git status';
    await call(command);
    state.approval = 'no';
    await expect(call('git status -s')).rejects.toThrow('review');
    for (const hook of mock.shellHooks) await hook({ command, cwd: root, env: process.env });
    await call('git status -sb');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('checks Git targets again at shell creation and drops an unusable grant', async () => {
    const { root, call, state, mock, create } = await readApproval();
    const command = 'git diff -- main.ts';
    await call(command);
    await fs.rename(path.join(root, 'other.ts'), path.join(root, 'main.ts'));
    const [guard] = mock.shellHooks;
    await expect(async () => guard({ command, cwd: root, env: process.env })).rejects.toThrow('approval');
    state.approval = 'no';
    await expect(call(command)).rejects.toThrow('review');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('drops each failed grant when concurrent Git calls have the same command', async () => {
    const { root, state, mock } = await readApproval();
    const command = 'git status';
    const before = mock.toolHooks.get('execute.before')[0];
    const events = ['left', 'right'].map(agent => ({ sessionID: 's', id: agent, agent, tool: 'shell', input: { command } }));
    await Promise.all(events.map(before));
    const [guard] = mock.shellHooks;
    await guard({ command, cwd: root, env: process.env });
    await expect(guard({ command, cwd: path.dirname(root), env: process.env })).rejects.toThrow('approval');
    state.approval = 'no';
    for (const event of events) await expect(before({ ...event, id: `retry-${event.id}` })).rejects.toThrow('review');
  });

  it('shares verified source reads but keeps searches exact, even in one session', async () => {
    configureCallback();
    const mock = createMockContext();
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-hook-sources-'));
    temporaryDirectories.push(directory);
    mock.ctx.location.directory = await fs.realpath(directory);
    for (const file of ['a.ts', 'b.ts', 'private.key', 'credentials.ts']) await fs.writeFile(path.join(directory, file), '');
    let decision = 'session-read';
    const create = vi.fn(async () => ({ sessionID: 's', id: 'f' }));
    mock.ctx.session.form = {
      create, get: async () => ({ sessionID: 's', id: 'f', state: { status: 'answered', answer: { approval: decision } } }),
      cancel: vi.fn(),
    };
    vi.stubGlobal('fetch', async (_url, init) => {
      const { data, directory } = JSON.parse(init.body);
      return Response.json({ blocked: { reason: 'Review sources', requiresApproval: true,
        policy: '2'.repeat(64), readScope: await classifyHookRead(data, directory) } });
    });
    await (await loadPlugin()).setup(mock.ctx);
    const execute = mock.toolHooks.get('execute.before')[0];
    let id = 0;
    const call = (tool, input) => execute({ sessionID: 's', id: String(++id), tool, input });
    await call('read', { path: 'a.ts' });
    decision = 'no';
    await call('read', { path: 'b.ts', offset: 2 });
    expect(create).toHaveBeenCalledTimes(1);
    await expect(call('read', { path: 'private.key' })).rejects.toThrow();
    await expect(call('glob', { pattern: '*.ts' })).rejects.toThrow();
    decision = 'session';
    await call('grep', { pattern: 'alpha', include: '*.ts' });
    expect(create.mock.calls.at(-1)[0].metadata.readScope).toBeUndefined();
    decision = 'no';
    await call('grep', { pattern: 'alpha', include: '*.ts' });
    await expect(call('grep', { pattern: 'beta', include: '*.ts' })).rejects.toThrow();
    await expect(call('grep', { pattern: 'beta' })).rejects.toThrow();
    await expect(call('glob', { pattern: '*.ts' })).rejects.toThrow();
    await fs.unlink(path.join(directory, 'b.ts'));
    await fs.symlink('private.key', path.join(directory, 'b.ts'));
    await expect(call('read', { path: 'b.ts' })).rejects.toThrow();
    expect(create).toHaveBeenCalledTimes(8);
  });

  it('matches a later PR query with new filters and rejects every change of scope', async () => {
    configureCallback();
    const mock = createMockContext();
    let decision = 'session-read';
    const create = vi.fn(async () => ({ sessionID: 's', id: 'f' }));
    mock.ctx.session.form = {
      create, get: async () => ({ sessionID: 's', id: 'f', state: { status: 'answered', answer: { approval: decision } } }),
      cancel: vi.fn(),
    };
    const fetch = vi.fn(async (_url, init) => {
      const { data, directory } = JSON.parse(init.body);
      return Response.json({ blocked: {
        reason: 'Explicit approval required for this repository operation.', requiresApproval: true,
        policy: '1'.repeat(64), readScope: await classifyHookRead(data, directory),
      } });
    });
    vi.stubGlobal('fetch', fetch);
    await (await loadPlugin()).setup(mock.ctx);
    const execute = mock.toolHooks.get('execute.before')[0];
    let id = 0;
    const call = command => execute({ sessionID: 's', id: String(++id), tool: 'shell', agent: 'build',
      input: { command, description: `Read reviews ${id}` } });
    const query = `gh api graphql -f query='query {repository(owner:"team",name:"app") {pullRequest(number:1) {state reviews(last:5) {nodes {updatedAt body}}}}}' --jq '.data.repository.pullRequest.reviews.nodes[] | select(.updatedAt > "2026-12-27T00:00:00Z")'`;
    await call(query);
    expect(create.mock.calls[0][0].fields[0].description).toContain(query);
    decision = 'no';
    await call(query.replace('number:1', 'number:2').replace('12-27', '12-28'));
    expect(create).toHaveBeenCalledTimes(1);
    await expect(call(query.replace('name:"app"', 'name:"other"'))).rejects.toThrow();
    await expect(call(query.replace('query {', 'mutation {'))).rejects.toThrow();
    await expect(call('gh run view 12 -R team/app --json status,conclusion')).rejects.toThrow();
    expect(create.mock.calls.at(-1)[0].metadata.readScope).toEqual({ kind: 'workflow', target: 'team/app', number: 12 });
    await expect(call('git status --short')).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it.each(['wrong-session', 'unavailable', 'secret', 'wrong-id'])('blocks an unverifiable approval: %s', async (scenario) => {
    configureCallback();
    stubFetch(() => ({ blocked: { reason: 'needs consent', requiresApproval: true } }));
    const mock = createMockContext();
    if (scenario !== 'unavailable') mock.ctx.session.form = {
      create: async () => ({ sessionID: 's', id: 'f' }),
      get: async () => ({ sessionID: scenario === 'wrong-session' ? 'other' : 's', id: scenario === 'wrong-id' ? 'other' : 'f',
        state: { status: 'answered', answer: { approval: 'onaylıyorum' } } }),
      cancel: vi.fn(),
    };
    await (await loadPlugin()).setup(mock.ctx);
    const input = scenario === 'secret' ? { token: 'fixture' } : { command: 'git push' };
    await expect(mock.toolHooks.get('execute.before')[0]({ sessionID: 's', id: 't', tool: 'shell', input })).rejects.toThrow();
  });
  it.each([
    { command: 'export AWS_SECRET_ACCESS_KEY=fixture-value' },
    { command: 'curl -H "X-Custom-Auth: fixture-value" https://example.test' },
    { credentials: { AWS_ACCESS_KEY_ID: 'fixture-value' } },
    { secretKey: 'fixture-value' },
  ])('keeps credential-bearing input out of forms and notices: %j', async (input) => {
    configureCallback();
    stubFetch(() => ({ blocked: { reason: 'needs consent', requiresApproval: true } }));
    const mock = createMockContext();
    const create = vi.fn();
    mock.ctx.session.form = { create, get: vi.fn(), cancel: vi.fn() };
    await (await loadPlugin()).setup(mock.ctx);
    await expect(mock.toolHooks.get('execute.before')[0]({ sessionID: 's', id: 't', tool: 'shell', input })).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
    expect(JSON.stringify(mock.syntheticNotices)).not.toContain('fixture-value');
  });

  it.each(['owner', 'directory', 'input', 'unchanged'])('rechecks the approved call after notice delivery: %s', async (change) => {
    configureCallback();
    stubFetch(() => ({
      blocked: { reason: 'needs consent', requiresApproval: true },
      outcomes: [hookOutcome({ status: 'error', warning: true, reason: 'optional context unavailable' })],
      updatedInput: { command: 'gh auth status' },
    }));
    const mock = createMockContext();
    const event = { sessionID: 's', id: 't', tool: 'shell', input: { command: 'echo original' } };
    const delivered = createDeferred();
    const release = createDeferred();
    mock.ctx.session.synthetic = async () => { delivered.resolve(); await release.promise; };
    mock.ctx.session.form = {
      create: async () => ({ sessionID: 's', id: 'f' }),
      get: async () => ({ sessionID: 's', id: 'f', state: { status: 'answered', answer: { approval: 'onaylıyorum' } } }),
      cancel: vi.fn(),
    };
    await (await loadPlugin()).setup(mock.ctx);
    const run = mock.toolHooks.get('execute.before')[0](event);
    await delivered.promise;
    if (change === 'owner') delete process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
    if (change === 'directory') mock.ctx.location.directory = '/other';
    if (change === 'input') event.input = { command: 'echo changed' };
    release.resolve();
    if (change === 'unchanged') {
      await expect(run).resolves.toBeUndefined();
      expect(event.input.command).toBe('gh auth status');
      return;
    }
    await expect(run).rejects.toThrow();
    expect(event.input.command).toBe(change === 'input' ? 'echo changed' : 'echo original');
  });

  it.each(['onaylıyorum', 'no', 'yes', 'onaylıyorum!', undefined])('accepts only an explicit form decision: %s', async (approval) => {
    configureCallback();
    stubFetch(() => ({ blocked: { reason: 'needs consent', requiresApproval: true } }));
    const mock = createMockContext();
    const form = mock.ctx.session.form = {
      create: vi.fn(async () => ({ sessionID: 's', id: 'f' })),
      get: vi.fn(async () => ({ sessionID: 's', id: 'f', state: approval
        ? { status: 'answered', answer: { approval } } : { status: 'cancelled' } })),
      cancel: vi.fn(),
    };
    await (await loadPlugin()).setup(mock.ctx);
    const run = mock.toolHooks.get('execute.before')[0]({ sessionID: 's', id: 't', tool: 'shell', input: { command: 'git push origin topic' } });
    if (approval === 'onaylıyorum') await expect(run).resolves.toBeUndefined();
    else await expect(run).rejects.toThrow();
    expect(form.create).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ kind: 'openchamber.hook-consent', tool: 'shell' }),
    }));
    expect(JSON.stringify(form.create.mock.calls[0])).toContain('git push origin topic');
    expect(form.get).toHaveBeenCalledWith({ sessionID: 's', formID: 'f' });
  });
  it.each(['input', 'call', 'callback', 'reason'])('never approves stale or sensitive form data: %s', async (scenario) => {
    configureCallback();
    const reason = scenario === 'reason' ? 'authorization: fixture' : 'needs consent';
    stubFetch(() => ({ updatedInput: { command: 'echo reviewed' }, blocked: { reason, requiresApproval: true } }));
    const event = { sessionID: 's', id: 't', tool: 'shell', input: { command: 'echo original' } };
    const mock = createMockContext();
    const form = mock.ctx.session.form = {
      create: vi.fn(async () => ({ sessionID: 's', id: 'f' })),
      get: async () => {
        if (scenario === 'input') event.input = { command: 'echo changed' };
        if (scenario === 'call') event.id = 'other';
        if (scenario === 'callback') process.env.OPENCHAMBER_AGENT_TOOL_TOKEN = 'changed';
        return { sessionID: 's', id: 'f', state: { status: 'answered', answer: { approval: 'onaylıyorum' } } };
      },
      cancel: vi.fn(),
    };
    await (await loadPlugin()).setup(mock.ctx);
    await expect(mock.toolHooks.get('execute.before')[0](event)).rejects.toThrow();
    if (scenario === 'reason') {
      expect(form.create).not.toHaveBeenCalled();
      expect(JSON.stringify(mock.syntheticNotices)).not.toContain('authorization: fixture');
    } else {
      expect(JSON.stringify(form.create.mock.calls[0])).toContain('echo reviewed');
      expect(form.cancel).toHaveBeenCalledWith({ sessionID: 's', formID: 'f' });
    }
  });

  it('calls the callback route for prompt, tool and permission hooks', async () => {
    configureCallback();
    const answers = [];
    const fetchMock = stubFetch((body) => {
      answers.push(body);
      if (body.event === 'UserPromptSubmit') return { blocked: { reason: 'blocked prompt' } };
      if (body.event === 'PreToolUse') return { updatedInput: { command: 'safe' } };
      if (body.event === 'PermissionRequest') return { effect: 'deny', message: 'denied' };
      return {};
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const prompt = { sessionID: 'ses_1', messageID: 'msg_1', prompt: { text: 'hello' }, delivery: 'steer', metadata: { source: 'user' } };
    await expect(mock.sessionHooks.get('prompt')[0](prompt)).rejects.toThrow('blocked prompt');
    expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:41234/api/openchamber/hooks/event');
    expect(fetchMock.mock.calls[0][1].headers.authorization).toBe('Bearer hook-token');
    expect(answers[0]).toEqual({
      event: 'UserPromptSubmit',
      directory: '/work/repo',
      sessionID: 'ses_1',
      data: { message_id: 'msg_1', prompt: 'hello', delivery: 'steer', metadata: { source: 'user' } },
    });

    const toolEvent = { tool: 'bash', sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', codemode: false, input: { command: 'ls' } };
    await mock.toolHooks.get('execute.before')[0](toolEvent);
    expect(toolEvent.input).toEqual({ command: 'safe' });
    expect(answers[1]).toMatchObject({
      event: 'PreToolUse',
      data: { tool_name: 'bash', tool_use_id: 'call_1', tool_input: { command: 'ls' }, agent: 'build' },
    });

    const permission = { sessionID: 'ses_1', agent: 'build', action: 'bash', resources: ['ls'], effect: 'ask' };
    await mock.permissionHooks[0](permission);
    expect(permission).toMatchObject({ effect: 'deny', message: 'denied' });
    expect(answers[2]).toMatchObject({
      event: 'PermissionRequest',
      data: { action: 'bash', resources: ['ls'], effect: 'ask' },
    });
  });

  it('preserves administrator Ask across mode and command decisions and rechecks it after notices', async () => {
    configureCallback();
    const mock = createMockContext();
    mock.setSession({ id: 's', metadata: { permissions: { mode: 'auto' } } });
    const instanceDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-hook-limits-'));
    temporaryDirectories.push(instanceDir);
    const file = path.join(instanceDir, 'limits.json');
    const dir = await materializePermissionHookPlugin({ fsPromises: fs, path, instanceDir, limitFiles: [file] });
    await (await import(pathToFileURL(path.join(dir, 'index.js')).href)).default.setup(mock.ctx);
    await (await loadPlugin()).setup(mock.ctx);
    let answer = 'allow';
    const fetchMock = stubFetch(() => ({ effect: answer, outcomes: [hookOutcome()] }));
    const evaluate = async (effect = 'ask') => {
      const event = { sessionID: 's', effect, action: 'shell', resources: ['ls'] };
      for (const hook of mock.permissionHooks) await hook(event);
      return event.effect;
    };
    const restrict = () => fs.writeFile(file, '{"permissionModes":["ask"]}');
    await restrict();
    expect(await evaluate()).toBe('ask');
    expect(await evaluate('allow')).toBe('allow');
    answer = 'deny';
    expect(await evaluate()).toBe('deny');
    answer = 'allow';
    await fs.writeFile(file, '{');
    expect(await evaluate()).toBe('ask');
    await fs.writeFile(file, '{"permissionModes":["safety"]}');
    expect(await evaluate()).toBe('ask');
    await fs.writeFile(file, '{}');
    expect(await evaluate()).toBe('allow');
    expect(JSON.parse(fetchMock.mock.calls.at(-1)[1].body).data).toMatchObject({ effect: 'allow', rule_effect: 'ask' });
    mock.ctx.session.synthetic = restrict;
    expect(await evaluate()).toBe('ask');
    await fs.writeFile(file, '{}');
    await fs.writeFile(path.join(dir, 'broken-policy.json'), '{"permissionModes":["ask"]}');
    expect(await evaluate()).toBe('ask');
  });

  it('keeps an unknown agent absent for server-side guard matching and honors the result', async () => {
    configureCallback();
    const mock = createMockContext();
    mock.ctx.session.get = async () => { throw new Error('unavailable'); };
    await (await loadPlugin()).setup(mock.ctx);
    const prompt = mock.sessionHooks.get('prompt')[0];
    const body = { sessionID: 's', messageID: 'm', prompt: { text: 'hello' } };
    const fetchMock = stubFetch(() => ({}));
    await prompt(body);
    await prompt({ ...body, agent: '  ' });
    for (const [, init] of fetchMock.mock.calls) expect(JSON.parse(init.body).data).not.toHaveProperty('agent');
    stubFetch(() => ({ blocked: { reason: 'Agent could not be verified' } }));
    await expect(prompt(body)).rejects.toThrow('Agent could not be verified');
  });

  it('resolves the prompt agent from the session when the prompt event omits it', async () => {
    configureCallback();
    const answers = [];
    stubFetch((body) => {
      answers.push(body);
      return {};
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    mock.setSession({ id: 'ses_1', agent: 'plan' });
    await plugin.setup(mock.ctx);

    const prompt = { sessionID: 'ses_1', messageID: 'msg_1', prompt: { text: 'hello' }, delivery: 'steer' };
    await mock.sessionHooks.get('prompt')[0](prompt);
    expect(answers[0].data.agent).toBe('plan');
  });

  it('bounds large callback fields and still applies blocking decisions', async () => {
    configureCallback();
    const answers = [];
    stubFetch((body) => {
      answers.push({ body, bytes: Buffer.byteLength(JSON.stringify(body)) });
      if (body.event === 'UserPromptSubmit') return { blocked: { reason: 'prompt too big' } };
      if (body.event === 'PreToolUse') return { blocked: { reason: 'tool too big' } };
      return {};
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const huge = 'x'.repeat(2 * 1024 * 1024);
    const prompt = { sessionID: 'ses_1', messageID: 'msg_1', prompt: { text: huge }, delivery: 'steer', metadata: { blob: huge } };
    await expect(mock.sessionHooks.get('prompt')[0](prompt)).rejects.toThrow('prompt too big');
    expect(answers[0].bytes).toBeLessThan(2 * 1024 * 1024);
    expect(answers[0].body.inputIncomplete).toBe(true);
    expect(typeof answers[0].body.data.prompt).toBe('string');
    expect(answers[0].body.data.prompt.length).toBeLessThan(huge.length);
    expect(typeof answers[0].body.data.metadata.blob).toBe('string');
    expect(answers[0].body.data.metadata.blob.length).toBeLessThan(huge.length);

    const toolEvent = { tool: 'bash', sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', codemode: false, input: { command: huge, workdir: '/work/repo' } };
    await expect(mock.toolHooks.get('execute.before')[0](toolEvent)).rejects.toThrow('tool too big');
    expect(answers[1].bytes).toBeLessThan(2 * 1024 * 1024);
    expect(answers[1].body.inputIncomplete).toBe(true);
    expect(answers[1].body.data.tool_input.command).toBeTypeOf('string');
    expect(answers[1].body.data.tool_input.command.length).toBeLessThan(huge.length);
    expect(answers[1].body.data.tool_input.workdir).toBe('/work/repo');
  });

  it('preserves callback fields that already fit within the byte budget', async () => {
    configureCallback();
    const requests = [];
    stubFetch((body) => {
      requests.push(body);
      return {};
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const largeInput = { filePath: '/work/a.ts', oldString: 'x'.repeat(200 * 1024), newString: 'y' };
    const largeEvent = { tool: 'edit', sessionID: 'ses_fit_large', agent: 'build', messageID: 'm1', id: 'call_fit_large', codemode: false, input: largeInput };
    await mock.toolHooks.get('execute.before')[0](largeEvent);
    expect(requests[0].inputIncomplete).toBeUndefined();
    expect(requests[0].data.tool_input).toEqual(largeInput);

    let deepInput = 'leaf';
    for (let index = 0; index < 13; index += 1) deepInput = { x: deepInput };
    const deepEvent = { tool: 'bash', sessionID: 'ses_fit_deep', agent: 'build', messageID: 'm2', id: 'call_fit_deep', codemode: false, input: deepInput };
    await mock.toolHooks.get('execute.before')[0](deepEvent);
    expect(requests[1].inputIncomplete).toBeUndefined();
    expect(requests[1].data.tool_input).toEqual(deepInput);

    const arrayInput = Array.from({ length: 1001 }, (_, index) => index % 10);
    const arrayEvent = { tool: 'bash', sessionID: 'ses_fit_array', agent: 'build', messageID: 'm3', id: 'call_fit_array', codemode: false, input: arrayInput };
    await mock.toolHooks.get('execute.before')[0](arrayEvent);
    expect(requests[2].inputIncomplete).toBeUndefined();
    expect(requests[2].data.tool_input).toEqual(arrayInput);
    expect(requests[2].data.tool_input).toHaveLength(1001);
  });

  it('queues additional prompt context without changing the prompt and fails closed when the callback cannot answer blocking events', async () => {
    configureCallback();
    stubFetch((body) => (
      body.event === 'UserPromptSubmit' ? { additionalContext: 'policy context' } : {}
    ));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const prompt = { sessionID: 'ses_1', messageID: 'msg_1', prompt: { text: 'hello' }, delivery: 'steer' };
    await mock.sessionHooks.get('prompt')[0](prompt);
    expect(prompt.prompt.text).toBe('hello');

    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw timeout; }));
    const blockedPrompt = { sessionID: 'ses_1', messageID: 'msg_2', prompt: { text: 'still works' }, delivery: 'steer' };
    await expect(mock.sessionHooks.get('prompt')[0](blockedPrompt)).rejects.toThrow(/timed out/);
    const toolEvent = { tool: 'bash', sessionID: 'ses_1', agent: 'build', messageID: 'msg_1', id: 'call_1', codemode: false, input: { command: 'ls' } };
    await expect(mock.toolHooks.get('execute.before')[0](toolEvent)).rejects.toThrow(/timed out/);
    const permission = { sessionID: 'ses_1', action: 'bash', resources: ['ls'], effect: 'ask' };
    await mock.permissionHooks[0](permission);
    expect(permission).toMatchObject({ effect: 'deny' });
    expect(permission.message).toContain('timed out');

    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const offlinePrompt = { sessionID: 'ses_1', messageID: 'msg_3', prompt: { text: 'offline' }, delivery: 'steer' };
    await expect(mock.sessionHooks.get('prompt')[0](offlinePrompt)).rejects.toThrow(/could not be evaluated/);

    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    const failedPrompt = { sessionID: 'ses_1', messageID: 'msg_4', prompt: { text: 'still works' }, delivery: 'steer' };
    await expect(mock.sessionHooks.get('prompt')[0](failedPrompt)).rejects.toThrow(/http 500/);
  });

  it('stays inactive without managed callback credentials', async () => {
    delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
    delete process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    const prompt = { sessionID: 'ses_1', messageID: 'msg_1', prompt: { text: 'hello' }, delivery: 'steer' };
    await expect(mock.sessionHooks.get('prompt')[0](prompt)).resolves.toBeUndefined();
    expect(prompt.prompt.text).toBe('hello');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('carries PreToolUse context with the tool result and SessionStart context into the first step', async () => {
    configureCallback();
    const requests = [];
    stubFetch((body) => {
      requests.push(body);
      if (body.event === 'PreToolUse') return { additionalContext: 'tool policy' };
      if (body.event === 'SessionStart') return { additionalContext: 'session policy' };
      return {};
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const toolEvent = { tool: 'bash', sessionID: 'ses_tool_ctx', agent: 'build', messageID: 'msg_1', id: 'call_ctx', codemode: false, input: { command: 'ls' } };
    await mock.toolHooks.get('execute.before')[0](toolEvent);
    const completed = {
      ...toolEvent,
      status: 'completed',
      result: { content: [{ type: 'text', text: 'ok' }] },
    };
    mock.toolHooks.get('execute.after')[0](completed);
    expect(completed.result.content).toEqual([
      { type: 'text', text: 'ok' },
      { type: 'text', text: 'tool policy' },
    ]);
    const unrelated = {
      tool: 'bash',
      sessionID: 'ses_tool_ctx',
      agent: 'build',
      messageID: 'msg_2',
      id: 'call_other',
      codemode: false,
      input: { command: 'ls' },
      status: 'completed',
      result: { content: [{ type: 'text', text: 'other' }] },
    };
    mock.toolHooks.get('execute.after')[0](unrelated);
    expect(unrelated.result.content).toEqual([{ type: 'text', text: 'other' }]);

    mock.pushEvent({
      id: 'evt_child_context',
      type: 'session.created',
      data: {
        sessionID: 'ses_child_ctx',
        parentID: 'ses_parent',
        agent: 'build',
        location: { directory: '/work/repo' },
      },
      location: { directory: '/work/repo' },
    });
    await vi.waitFor(() => {
      expect(requests.some((entry) => entry.event === 'SessionStart' && entry.sessionID === 'ses_child_ctx')).toBe(true);
    });
    const step = { sessionID: 'ses_child_ctx', first: true, messages: [] };
    await mock.sessionHooks.get('experimental.step')[0](step);
    expect(step.messages).toHaveLength(1);
    expect(step.messages[0].text).toBe('session policy');
    const repeated = { sessionID: 'ses_child_ctx', first: false, messages: [] };
    await mock.sessionHooks.get('experimental.step')[0](repeated);
    expect(repeated.messages).toEqual([]);
    const parentStep = { sessionID: 'ses_parent', first: true, messages: [] };
    await mock.sessionHooks.get('experimental.step')[0](parentStep);
    expect(parentStep.messages).toEqual([]);
  });

  it('matches Stop once to the last delivered prompt, without waiting for context or trusting other message IDs', async () => {
    configureCallback();
    const requests = [];
    stubFetch((body) => { requests.push(body); return { ran: 0 }; });
    const mock = createMockContext();
    await (await loadPlugin()).setup(mock.ctx);
    const sessionID = 'ses_stop';
    const prompt = (messageID, session = sessionID) => mock.sessionHooks.get('prompt')[0]({
      sessionID: session, messageID, prompt: { text: 'private' }, delivery: 'steer',
    });
    await prompt('msg_other', 'ses_other');
    await prompt('msg_a');
    await prompt('msg_b');
    const pending = createDeferred();
    mock.ctx.session.context = () => pending.promise;
    const idle = mock.sessionHooks.get('experimental.idle')[0];
    expect(idle({ sessionID, messageID: 'msg_assistant', background: [] })).toBeUndefined();
    pending.resolve([
      { id: 'msg_a', type: 'user' }, { id: 'msg_b', type: 'user' },
      { id: 'msg_assistant', type: 'assistant' }, { id: 'msg_notice', type: 'synthetic' },
    ]);
    const stops = () => requests.filter((body) => body.event === 'Stop').map((body) => body.data);
    await vi.waitFor(() => expect(stops()).toEqual([{ background: [], message_id: 'msg_b' }]));
    idle({ sessionID, background: [] });
    await vi.waitFor(() => expect(stops()).toHaveLength(2));
    expect(stops()[1]).toEqual({ background: [] });
    expect(JSON.stringify(stops())).not.toContain('private');
  });

  it('carries the same user ID through a matching Hindsight recovery only once', async () => {
    configureCallback();
    const stops = [];
    stubFetch((body) => {
      if (body.event !== 'Stop') return { ran: 0 };
      stops.push(body.data.message_id);
      const notice = { version: 1, component: 'hindsight', code: 'checking' };
      return { ran: 1, outcomes: [hookOutcome({ notice })] };
    });
    const sessionID = 'ses_recovery';
    const mock = createMockContext();
    await (await loadPlugin()).setup(mock.ctx);
    const prompt = mock.sessionHooks.get('prompt')[0];
    const idle = mock.sessionHooks.get('experimental.idle')[0];
    const user = { type: 'user', id: 'msg_request' };
    await prompt({ sessionID, messageID: user.id, prompt: { text: 'private' } });
    const stop = async (messages) => {
      const count = stops.length;
      mock.setSessionContext(sessionID, messages);
      idle({ sessionID });
      await vi.waitFor(() => expect(stops).toHaveLength(count + 1));
    };
    await stop([user]);
    const recovery = { type: 'synthetic', id: 'msg_recovery', metadata: { source: 'local.hindsight-checks', request: user.id } };
    await stop([user, { ...recovery, metadata: { ...recovery.metadata, request: 'msg_wrong' } }]);
    await stop([user, { ...recovery, metadata: { ...recovery.metadata, source: 'other' } }]);
    await stop([user, recovery, { type: 'assistant', id: 'msg_answer' }]);
    await stop([user, recovery]);
    expect(stops).toEqual([user.id, undefined, undefined, user.id, undefined]);
    await prompt({ sessionID, messageID: 'msg_next', prompt: { text: 'new' } });
    await stop([user, recovery]);
    expect(stops.at(-1)).toBeUndefined();
  });

  it('never falls back to an earlier user when Stop cannot identify the current prompt', async () => {
    configureCallback();
    const stops = [];
    stubFetch((body) => {
      if (body.event === 'Stop') stops.push(body.data);
      return body.data.message_id === 'msg_blocked' ? { blocked: { reason: 'blocked' } } : { ran: 0 };
    });
    const mock = createMockContext();
    await (await loadPlugin()).setup(mock.ctx);
    const sessionID = 'ses_unknown_stop';
    const prompt = (messageID) => mock.sessionHooks.get('prompt')[0]({ sessionID, messageID, prompt: { text: 'private' } });
    const idle = mock.sessionHooks.get('experimental.idle')[0];
    const user = { id: 'msg_old', type: 'user' };
    for (const messages of [[user, { type: 'user' }], [user, { id: 'msg_unseen', type: 'user' }],
      [{ id: user.id, type: 'synthetic' }], [{ id: user.id, type: 'assistant' }], []]) {
      await prompt(user.id);
      mock.setSessionContext(sessionID, messages);
      idle({ sessionID });
    }
    await expect(prompt('msg_blocked')).rejects.toThrow('blocked');
    mock.setSessionContext(sessionID, [{ id: 'msg_blocked', type: 'user' }]);
    idle({ sessionID });
    await prompt('msg_error');
    mock.ctx.session.context = async () => { throw new Error('lookup failed'); };
    idle({ sessionID });
    await vi.waitFor(() => expect(stops).toHaveLength(7));
    for (const data of stops) expect(data).not.toHaveProperty('message_id');
  });

  it('still reports Stop once if context stalls, and a new prompt invalidates an outstanding lookup', async () => {
    configureCallback();
    const stops = [];
    stubFetch((body) => { if (body.event === 'Stop') stops.push(body.data); return { ran: 0 }; });
    const mock = createMockContext();
    await (await loadPlugin()).setup(mock.ctx);
    const sessionID = 'ses_stop_timeout';
    const prompt = (messageID) => mock.sessionHooks.get('prompt')[0]({ sessionID, messageID, prompt: { text: 'local' } });
    const idle = mock.sessionHooks.get('experimental.idle')[0];
    const first = createDeferred();
    const second = createDeferred();
    vi.useFakeTimers();
    try {
      await prompt('msg_timeout');
      mock.ctx.session.context = () => first.promise;
      expect(idle({ sessionID })).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1001);
      expect(stops).toEqual([{}]);
      first.resolve([{ type: 'user', id: 'msg_timeout' }]);
      await prompt('msg_replaced');
      mock.ctx.session.context = () => second.promise;
      idle({ sessionID });
      await prompt('msg_current');
      second.resolve([{ type: 'user', id: 'msg_replaced' }]);
      await flushMicrotasks(12);
      mock.ctx.session.context = async () => [{ type: 'user', id: 'msg_current' }];
      idle({ sessionID });
      await flushMicrotasks(12);
      expect(stops).toEqual([{}, {}, { message_id: 'msg_current' }]);
    } finally { vi.useRealTimers(); }
  });

  it('runs a superseded Stop without replacing the latest live or archived result', async () => {
    configureCallback();
    const stops = [];
    stubFetch((body) => {
      if (body.event !== 'Stop') return { ran: 0 };
      stops.push(body);
      const code = body.data.message_id === 'msg_new' ? 'question_pending' : 'question_clear';
      return { ran: 1, outcomes: [hookOutcome({ notice: { version: 1, component: 'question', code } })] };
    });
    const mock = createMockContext();
    await (await loadPlugin()).setup(mock.ctx);
    const sessionID = 'ses_superseded';
    const prompt = (messageID) => mock.sessionHooks.get('prompt')[0]({ sessionID, messageID, prompt: { text: 'local' } });
    const idle = mock.sessionHooks.get('experimental.idle')[0];
    const step = mock.sessionHooks.get('experimental.step')[0];
    const delayed = createDeferred();
    await prompt('msg_old');
    mock.ctx.session.context = () => delayed.promise;
    idle({ sessionID });
    await prompt('msg_new');
    await step({ sessionID, first: true, messages: [] });
    mock.ctx.session.context = async () => [{ type: 'user', id: 'msg_new' }];
    idle({ sessionID });
    await vi.waitFor(() => expect(stops).toHaveLength(1));
    delayed.resolve([{ type: 'user', id: 'msg_old' }]);
    await vi.waitFor(() => expect(stops).toHaveLength(2));
    expect(stops[0].data.message_id).toBe('msg_new');
    expect(stops[0].skipStopNotice).toBeUndefined();
    expect(stops[1]).toMatchObject({ skipStopNotice: true, data: {} });
    expect(stops[1].data).not.toHaveProperty('message_id');
    const messages = [];
    await step({ sessionID, first: true, messages });
    expect(messages).toHaveLength(1);
    expect(messages[0].metadata.hookNotice.outcomes[0].notice.code).toBe('question_pending');
    expect(mock.syntheticNotices).toEqual([]);
  });

  it.each([false, true])('archive eviction does not decide whether a pending Stop is current, newer step: %s', async (stepped) => {
    configureCallback();
    const calls = [];
    stubFetch((body) => {
      if (body.event === 'Stop') calls.push(body);
      return { ran: 1, outcomes: [hookOutcome()] };
    });
    const mock = createMockContext();
    await (await loadPlugin()).setup(mock.ctx);
    const sessionID = 'ses_lookup';
    const pending = createDeferred();
    mock.ctx.session.context = () => pending.promise;
    const idle = mock.sessionHooks.get('experimental.idle')[0];
    const step = mock.sessionHooks.get('experimental.step')[0];
    await mock.sessionHooks.get('prompt')[0]({ sessionID, messageID: 'msg_lookup', prompt: { text: 'first' } });
    idle({ sessionID });
    for (let i = 0; i < 64; i++) idle({ sessionID: `ses_other_${i}` });
    if (stepped) await step({ sessionID, first: true, messages: [] });
    pending.resolve([{ type: 'user', id: 'msg_lookup' }]);
    await vi.waitFor(() => expect(calls).toHaveLength(65));
    const original = calls.find(call => call.sessionID === sessionID);
    expect(original.skipStopNotice).toBe(stepped ? true : undefined);
    if (!stepped) expect(original.data.message_id).toBe('msg_lookup');
    const messages = [];
    await step({ sessionID, first: true, messages });
    expect(messages).toEqual([]);
  });

  it('retains the fixed Stop veto warning in history without the underlying reason', async () => {
    configureCallback();
    stubFetch(() => ({ ran: 1, outcomes: [hookOutcome({
      status: 'error', warning: true, exitCode: 2, reason: 'Stop cannot block the turn. Use a waiting form for questions.',
    })] }));
    const mock = createMockContext();
    await (await loadPlugin()).setup(mock.ctx);
    const sessionID = 'ses_stop_veto';
    mock.sessionHooks.get('experimental.idle')[0]({ sessionID });
    await flushMicrotasks(40);
    const messages = [];
    await mock.sessionHooks.get('experimental.step')[0]({ sessionID, first: true, messages });
    expect(messages[0].metadata.hookNotice).toMatchObject({ warning: true, unsupported: true });
    expect(JSON.stringify(messages)).not.toContain('Stop cannot block');
  });

  it.each(['session.inbox.cancelled', 'session.execution.interrupted', 'session.execution.failed', 'session.deleted'])(
    'drops the Stop identity on %s even during a pending lookup', async (type) => {
      configureCallback();
      const stops = [];
      stubFetch((body) => { if (body.event === 'Stop') stops.push(body.data); return { ran: 0 }; });
      const mock = createMockContext();
      await (await loadPlugin()).setup(mock.ctx);
      const sessionID = `ses_stop_${type}`;
      await mock.sessionHooks.get('prompt')[0]({ sessionID, messageID: 'msg_live', prompt: { text: 'private' } });
      const pending = createDeferred();
      mock.ctx.session.context = () => pending.promise;
      mock.sessionHooks.get('experimental.idle')[0]({ sessionID });
      mock.pushEvent({ id: `evt_${type}`, type, data: { sessionID, inboxID: 'msg_live' } });
      await flushMicrotasks(6);
      pending.resolve([{ type: 'user', id: 'msg_live' }]);
      await vi.waitFor(() => expect(stops).toEqual([{}]));
    },
  );

  it('emits both start events once per child across plugin instances and delivers context in event order', async () => {
    configureCallback();
    const requests = [];
    const gate = createDeferred();
    vi.stubGlobal('fetch', async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      if (body.event === 'SessionStart') await gate.promise;
      return Response.json({ ran: 1, outcomes: [hookOutcome()], additionalContext: body.event });
    });
    const plugin = await loadPlugin();
    const producer = createMockContext();
    const consumer = createMockContext();
    await plugin.setup(producer.ctx);
    await plugin.setup(consumer.ctx);
    const child = { id: 'evt_child', type: 'session.created', data: {
      sessionID: 'child', parentID: 'parent', agent: 'review', location: { directory: '/work/child' },
    } };
    producer.pushEvent(child);
    consumer.pushEvent(child);
    producer.pushEvent({ id: 'evt_root', type: 'session.created', data: { sessionID: 'root', location: producer.ctx.location } });
    await flushMicrotasks(16);
    expect(requests.filter((body) => body.sessionID === 'root').map((body) => body.event)).toEqual(['SessionStart']);
    expect(requests.filter((body) => body.sessionID === 'child')).toMatchObject(
      ['SessionStart', 'SubagentStart'].map((event) => ({
        event, sessionID: 'child', directory: '/work/child', data: { agent: 'review', parent_id: 'parent' },
      })),
    );
    gate.resolve();
    const step = async (sessionID) => {
      const messages = [];
      await consumer.sessionHooks.get('experimental.step')[0]({ sessionID, first: true, messages });
      return messages;
    };
    const recorded = await step('child');
    expect(recorded.filter(message => message.metadata.hook_event)).toEqual([
      { text: 'SessionStart', metadata: { source: 'openchamber-hooks', hook_event: 'SessionStart' } },
    ]);
    expect(recorded.filter(message => message.metadata.hookNotice).map(message => message.metadata.hookNotice.event))
      .toEqual(['SessionStart', 'SubagentStart']);
    const request = async (sessionID) => {
      const draft = { sessionID, messages: [{ role: 'user', content: [{ type: 'text', text: 'task' }] }] };
      await consumer.sessionHooks.get('context')[0](draft);
      return draft.messages[0].content.map(part => part.text);
    };
    expect(await request('parent')).toEqual(['task']);
    expect(await request('child')).toEqual(['task', 'SubagentStart']);
    expect(await request('child')).toEqual(['task']);
    expect(await request('fork')).toEqual(['task']);
    expect(await step('child')).toEqual([]);
    expect(await step('parent')).toEqual([]);
    expect([...producer.syntheticNotices, ...consumer.syntheticNotices]).toEqual([]);
  });

  it.each(['SessionStart', 'SubagentStart'])('keeps available child context when %s misses the first step', async (late) => {
    configureCallback();
    const gate = createDeferred();
    vi.stubGlobal('fetch', async (_url, init) => {
      const { event } = JSON.parse(init.body);
      if (event === late) await gate.promise;
      return Response.json({ ran: 1, outcomes: [hookOutcome()], additionalContext: event });
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    vi.useFakeTimers();
    try {
      mock.pushEvent({ id: 'evt_slow', type: 'session.created', data: { sessionID: 'child', parentID: 'parent', location: mock.ctx.location } });
      await flushMicrotasks();
      const step = { sessionID: 'child', first: true, messages: [] };
      const first = mock.sessionHooks.get('experimental.step')[0](step);
      await vi.advanceTimersByTimeAsync(1000);
      await first;
      expect(step.messages.filter(message => message.metadata.hookNotice).map(message => message.metadata.hookNotice.event))
        .toEqual([late === 'SessionStart' ? 'SubagentStart' : 'SessionStart']);
      const draft = { sessionID: 'child', messages: [{ role: 'user', content: [] }] };
      await mock.sessionHooks.get('context')[0](draft);
      expect(draft.messages[0].content).toEqual(late === 'SessionStart' ? [{ type: 'text', text: 'SubagentStart' }] : []);
      expect(step.messages.filter(message => message.metadata.hook_event).map(message => message.text))
        .toEqual(late === 'SessionStart' ? [] : ['SessionStart']);
      gate.resolve();
      await flushMicrotasks(16);
      expect(mock.syntheticNotices).toEqual([]);
      const retry = { ...step, messages: [] };
      await mock.sessionHooks.get('experimental.step')[0](retry);
      expect(retry.messages).toEqual([]);
      expect(globalThis[Symbol.for('openchamber.hooks.pendingContext')].totalBytes).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shares the UTF-8 limit between start events and preserves the existing session context first', async () => {
    configureCallback();
    const session = 's'.repeat(65531);
    stubFetch(({ event }) => ({ additionalContext: event === 'SessionStart' ? session : '😀😀' }));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    mock.pushEvent({ id: 'evt_limit', type: 'session.created', data: { sessionID: 'child', parentID: 'parent', location: mock.ctx.location } });
    await flushMicrotasks();
    const step = { sessionID: 'child', first: true, messages: [] };
    await mock.sessionHooks.get('experimental.step')[0](step);
    expect(step.messages.map((message) => message.text)).toEqual([session]);
    const draft = { sessionID: 'child', messages: [{ role: 'user', content: [] }] };
    await mock.sessionHooks.get('context')[0](draft);
    expect(draft.messages[0].content).toEqual([{ type: 'text', text: '😀' }]);
    expect(globalThis[Symbol.for('openchamber.hooks.pendingContext')].totalBytes).toBe(0);
  });

  it.each(['session.execution.interrupted', 'session.deleted', 'session.execution.failed'])('releases buffered child text on %s even with another callback in flight', async (type) => {
    configureCallback();
    const gate = createDeferred();
    vi.stubGlobal('fetch', async (_url, init) => {
      const { event } = JSON.parse(init.body);
      if (event === 'SessionStart') await gate.promise;
      return Response.json(event.endsWith('Start') ? { ran: 1, additionalContext: 'x'.repeat(63000) } : {});
    });
    const mock = createMockContext();
    await (await loadPlugin()).setup(mock.ctx);
    const pending = globalThis[Symbol.for('openchamber.hooks.pendingContext')];
    mock.pushEvent({ id: 'evt_pending', type: 'session.created', data: { sessionID: 'child', parentID: 'parent', location: mock.ctx.location } });
    await vi.waitFor(() => expect(pending.totalBytes).toBeGreaterThanOrEqual(63000));
    const entry = pending.sessions.get('child');
    mock.pushEvent({ id: 'evt_cancel', type, data: { sessionID: 'child' } });
    await vi.waitFor(() => expect(pending.totalBytes).toBe(0));
    expect(entry.childContext).toBe('');
    gate.resolve();
    await flushMicrotasks(16);
    expect(mock.syntheticNotices).toEqual([]);
  });

  it('never queues a late Stop outcome as input during another turn', async () => {
    configureCallback();
    const gate = createDeferred();
    const warning = hookOutcome({ status: 'error', warning: true, reason: 'Stop cannot block the turn.' });
    const requests = [];
    vi.stubGlobal('fetch', async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      if (body.sessionID === 'skipped') return Response.json({ ran: 0, skipped: 2, outcomes: [] });
      await gate.promise;
      return Response.json({ ran: 1, skipped: 2, outcomes: [warning] });
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    for (const sessionID of ['skipped', 'question']) mock.sessionHooks.get('experimental.idle')[0]({ sessionID, background: [] });
    await mock.sessionHooks.get('experimental.step')[0]({ sessionID: 'question', first: true, messages: [] });
    gate.resolve();
    await flushMicrotasks(16);
    expect(requests.map(request => request.event)).toEqual(['Stop', 'Stop']);
    expect(mock.syntheticNotices).toEqual([]);
  });

  it('never turns observe-only Stop decisions into blocking errors', async () => {
    configureCallback();
    const requests = [];
    stubFetch((body) => {
      requests.push(body);
      return { blocked: { reason: 'should be ignored' }, decision: 'block', reason: 'should be ignored' };
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const idle = { sessionID: 'ses_stop_observe', background: [] };
    expect(() => mock.sessionHooks.get('experimental.idle')[0](idle)).not.toThrow();
    await vi.waitFor(() => {
      expect(requests.some((entry) => entry.event === 'Stop')).toBe(true);
    });
    const step = { sessionID: 'ses_stop_observe', first: true, messages: [] };
    mock.sessionHooks.get('experimental.step')[0](step);
    expect(step.messages).toEqual([]);
  });

  it('reports observation events and session lifecycle events without waiting on hooks', async () => {
    configureCallback();
    const requests = [];
    const fetchMock = stubFetch((body) => {
      requests.push(body);
      return {};
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    expect(mock.getSubscription().types).toEqual(['session.created', 'session.deleted', 'session.execution.interrupted', 'session.execution.failed', 'session.inbox.cancelled']);

    mock.toolHooks.get('execute.after')[0]({
      tool: 'bash',
      sessionID: 'ses_1',
      agent: 'build',
      messageID: 'msg_1',
      id: 'call_1',
      codemode: false,
      input: { command: 'ls' },
      status: 'completed',
      result: { output: 'ok' },
    });
    mock.sessionHooks.get('compaction')[0]({ sessionID: 'ses_1', agent: 'build', model: { providerID: 'anthropic', id: 'claude' }, messages: [1, 2] });
    mock.sessionHooks.get('model.request')[0]({ sessionID: 'ses_1', agent: 'build', kind: 'primary', model: { providerID: 'anthropic', id: 'claude' }, headers: { authorization: 'secret' } });
    mock.sessionHooks.get('experimental.model.resolve')[0]({ sessionID: 'ses_1', agent: 'build', kind: 'primary', model: { providerID: 'anthropic', id: 'claude' } });
    mock.sessionHooks.get('experimental.idle')[0]({ sessionID: 'ses_1', background: [] });

    mock.pushEvent({ type: 'session.created', data: { sessionID: 'ses_2', agent: 'build', location: { directory: '/work/other' } }, location: { directory: '/work/other' } });
    mock.pushEvent({ type: 'session.deleted', data: { sessionID: 'ses_2' }, location: { directory: '/work/other' } });
    mock.pushEvent({ type: 'session.execution.interrupted', data: { sessionID: 'ses_3', reason: 'user' }, location: { directory: '/work/other' } });

    await vi.waitFor(() => {
      expect(requests.map((entry) => entry.event)).toEqual([
        'PostToolUse',
        'PreCompact',
        'ModelRequest',
        'ModelResolve',
        'Stop',
        'SessionStart',
        'SessionEnd',
        'Interrupt',
      ]);
    });
    expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:41234/api/openchamber/hooks/event');
    expect(requests[0].directory).toBe('/work/repo');
    expect(requests[0].data).toMatchObject({ tool_name: 'bash', status: 'completed', tool_result: { output: 'ok' } });
    expect(requests[1].data).toEqual({ agent: 'build', model: { providerID: 'anthropic', id: 'claude' }, message_count: 2 });
    expect(requests[2].data).toEqual({ agent: 'build', kind: 'primary', model: { providerID: 'anthropic', id: 'claude' } });
    expect(requests[2].data).not.toHaveProperty('headers');
    expect(requests[4].data).toEqual({ background: [] });
    for (const request of requests.slice(5)) {
      expect(request.directory).toBe('/work/other');
    }
    expect(requests[5]).toMatchObject({ event: 'SessionStart', sessionID: 'ses_2', data: { agent: 'build' } });
    expect(requests[6]).toEqual({ event: 'SessionEnd', directory: '/work/other', sessionID: 'ses_2', data: {} });
    expect(requests[7]).toEqual({ event: 'Interrupt', directory: '/work/other', sessionID: 'ses_3', data: { reason: 'user' } });
  });

  it.each(['session.created', 'session.deleted', 'session.execution.interrupted'])(
    'never claims %s for the first subscriber when the event location is missing', async (type) => {
      configureCallback();
      const requests = stubFetch(() => ({}));
      const first = createMockContext();
      const second = createMockContext();
      second.ctx.location.directory = '/work/other';
      const plugin = await loadPlugin();
      await plugin.setup(first.ctx);
      await plugin.setup(second.ctx);
      const event = { id: 'evt_no_location', type, data: { sessionID: 's' } };
      first.pushEvent(event);
      await flushMicrotasks();
      expect(requests.mock.calls.length).toBe(0);
      second.pushEvent({ ...event, location: { directory: '/work/right' } });
      await flushMicrotasks();
      expect(requests).toHaveBeenCalledTimes(1);
      expect(JSON.parse(requests.mock.calls[0][1].body).directory).toBe('/work/right');
    },
  );

  it('reports a subscribed lifecycle event once across plugin instances loaded per location', async () => {
    configureCallback();
    const requests = [];
    stubFetch((body) => {
      requests.push(body);
      return {};
    });
    const plugin = await loadPlugin();
    const first = createMockContext();
    const second = createMockContext();
    await plugin.setup(first.ctx);
    await plugin.setup(second.ctx);

    const event = {
      id: 'evt_dedupe_session_start',
      type: 'session.created',
      created: 1790000000000,
      data: { sessionID: 'ses_dedupe', agent: 'build' },
      location: { directory: '/work/repo' },
    };
    first.pushEvent(event);
    second.pushEvent(event);
    await vi.waitFor(() => {
      expect(requests.filter((entry) => entry.event === 'SessionStart')).toHaveLength(1);
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(requests.filter((entry) => entry.event === 'SessionStart')).toHaveLength(1);
  });

  it('marks truncated and unserializable blocking inputs incomplete and ignores decisions derived from them', async () => {
    configureCallback();
    const requests = [];
    let permissionAnswer = { effect: 'allow', message: 'should-not-apply' };
    stubFetch((body) => {
      requests.push(body);
      if (body.event === 'UserPromptSubmit') return { additionalContext: 'should-not-apply' };
      if (body.event === 'PreToolUse') return { updatedInput: { command: 'should-not-apply' }, additionalContext: 'should-not-apply' };
      if (body.event === 'PermissionRequest') return permissionAnswer;
      return {};
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const huge = 'x'.repeat(2 * 1024 * 1024);
    const promptEvent = { sessionID: 'ses_incomplete_prompt', messageID: 'msg_prompt', prompt: { text: huge }, delivery: 'steer' };
    await mock.sessionHooks.get('prompt')[0](promptEvent);
    const promptRequest = requests.find((entry) => entry.event === 'UserPromptSubmit' && entry.sessionID === 'ses_incomplete_prompt');
    expect(promptRequest.inputIncomplete).toBe(true);
    expect(promptRequest.data.prompt.length).toBeLessThan(huge.length);
    expect(promptEvent.prompt.text).toBe(huge);

    const toolInput = { command: huge, workdir: '/work/repo' };
    const toolEvent = { tool: 'bash', sessionID: 'ses_incomplete_tool', agent: 'build', messageID: 'msg_1', id: 'call_incomplete', codemode: false, input: toolInput };
    await mock.toolHooks.get('execute.before')[0](toolEvent);
    const toolRequest = requests.find((entry) => entry.event === 'PreToolUse' && entry.data.tool_use_id === 'call_incomplete');
    expect(toolRequest.inputIncomplete).toBe(true);
    expect(toolRequest.data.tool_input.command).toBeTypeOf('string');
    expect(toolRequest.data.tool_input.command.length).toBeLessThan(huge.length);
    expect(toolRequest.data.tool_input.workdir).toBe('/work/repo');
    expect(toolEvent.input).toBe(toolInput);
    expect(toolEvent.input.command).toBe(huge);
    const completed = { ...toolEvent, status: 'completed', result: { content: [{ type: 'text', text: 'ok' }] } };
    mock.toolHooks.get('execute.after')[0](completed);
    expect(completed.result.content).toEqual([{ type: 'text', text: 'ok' }]);

    const circular = { command: 'ls' };
    circular.self = circular;
    const cyclicEvent = { tool: 'bash', sessionID: 'ses_incomplete_cycle', agent: 'build', messageID: 'msg_2', id: 'call_cycle', codemode: false, input: circular };
    await mock.toolHooks.get('execute.before')[0](cyclicEvent);
    const cyclicRequest = requests.find((entry) => entry.event === 'PreToolUse' && entry.data.tool_use_id === 'call_cycle');
    expect(cyclicRequest.inputIncomplete).toBe(true);
    expect(cyclicRequest.data.tool_input.self).toBe('[unserializable]');
    expect(cyclicEvent.input).toBe(circular);

    const permission = { sessionID: 'ses_incomplete_perm', action: 'bash', resources: Array.from({ length: 200 }, () => huge), effect: 'ask' };
    await mock.permissionHooks[0](permission);
    const permissionRequest = requests.find((entry) => entry.event === 'PermissionRequest' && entry.sessionID === 'ses_incomplete_perm');
    expect(permissionRequest.inputIncomplete).toBe(true);
    expect(permission).toEqual({ sessionID: 'ses_incomplete_perm', action: 'bash', resources: expect.any(Array), effect: 'ask' });

    permissionAnswer = { effect: 'deny', message: 'incomplete denied' };
    const denied = { sessionID: 'ses_incomplete_perm2', action: 'bash', resources: Array.from({ length: 200 }, () => huge), effect: 'ask' };
    await mock.permissionHooks[0](denied);
    expect(denied).toMatchObject({ effect: 'deny', message: 'incomplete denied' });
  });

  it('returns before reading or bounding payloads when no hook callback is available', async () => {
    delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
    delete process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    let reads = 0;
    const read = (value) => {
      reads += 1;
      return value;
    };
    const prompt = { sessionID: 'ses_early', messageID: 'msg_early', delivery: 'steer' };
    Object.defineProperty(prompt, 'prompt', { enumerable: true, get: () => read({ text: 'hello' }) });
    Object.defineProperty(prompt, 'metadata', { enumerable: true, get: () => read({ source: 'user' }) });
    await expect(mock.sessionHooks.get('prompt')[0](prompt)).resolves.toBeUndefined();

    const toolEvent = { tool: 'bash', sessionID: 'ses_early', agent: 'build', messageID: 'msg_early', id: 'call_early', codemode: false, status: 'completed' };
    Object.defineProperty(toolEvent, 'input', { enumerable: true, get: () => read({ command: 'ls' }) });
    Object.defineProperty(toolEvent, 'result', { enumerable: true, get: () => read({ output: 'ok' }) });
    await expect(mock.toolHooks.get('execute.before')[0](toolEvent)).resolves.toBeUndefined();
    mock.toolHooks.get('execute.after')[0](toolEvent);

    const permission = { sessionID: 'ses_early', action: 'bash', effect: 'ask' };
    Object.defineProperty(permission, 'resources', { enumerable: true, get: () => read(['ls']) });
    await mock.permissionHooks[0](permission);

    mock.sessionHooks.get('compaction')[0]({ sessionID: 'ses_early', get agent() { reads += 1; return 'build'; } });
    mock.sessionHooks.get('model.request')[0]({ sessionID: 'ses_early', get model() { reads += 1; return {}; } });
    mock.sessionHooks.get('experimental.model.resolve')[0]({ sessionID: 'ses_early', get agent() { reads += 1; return 'build'; } });
    mock.sessionHooks.get('experimental.idle')[0]({
      get sessionID() { reads += 1; return 'ses_early'; },
      get background() { reads += 1; return []; },
    });

    expect(reads).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shares pending SessionStart context immediately and waits for it at the first step', async () => {
    configureCallback();
    const gate = createDeferred();
    const requests = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      if (body.event === 'SessionStart') {
        await gate.promise;
        return new Response(JSON.stringify({ additionalContext: 'shared policy' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    const plugin = await loadPlugin();
    const creator = createMockContext();
    const consumer = createMockContext();
    await plugin.setup(creator.ctx);
    await plugin.setup(consumer.ctx);

    creator.pushEvent({
      id: 'evt_race_shared',
      type: 'session.created',
      created: 1790000000001,
      data: { sessionID: 'ses_race_shared', agent: 'build' },
      location: { directory: '/work/repo' },
    });
    await flushMicrotasks();
    await vi.waitFor(() => {
      expect(requests.some((entry) => entry.event === 'SessionStart' && entry.sessionID === 'ses_race_shared')).toBe(true);
    });

    const step = { sessionID: 'ses_race_shared', first: true, messages: [] };
    const stepPromise = consumer.sessionHooks.get('experimental.step')[0](step);
    await flushMicrotasks();
    expect(step.messages).toEqual([]);
    gate.resolve();
    await stepPromise;
    expect(step.messages.map((message) => message.text)).toEqual(['shared policy']);
    const creatorStep = { sessionID: 'ses_race_shared', first: true, messages: [] };
    await creator.sessionHooks.get('experimental.step')[0](creatorStep);
    expect(creatorStep.messages).toEqual([]);
  });

  it('stops waiting at the first step and does not move a late SessionStart response to a later step', async () => {
    configureCallback();
    const gate = createDeferred();
    const requests = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      if (body.event === 'SessionStart') {
        await gate.promise;
        return new Response(JSON.stringify({ additionalContext: 'late policy' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    mock.pushEvent({
      id: 'evt_race_timeout',
      type: 'session.created',
      created: 1790000000002,
      data: { sessionID: 'ses_race_timeout', agent: 'build' },
      location: { directory: '/work/repo' },
    });
    await flushMicrotasks();
    await vi.waitFor(() => {
      expect(requests.some((entry) => entry.event === 'SessionStart' && entry.sessionID === 'ses_race_timeout')).toBe(true);
    });
    vi.useFakeTimers();
    try {
      const first = { sessionID: 'ses_race_timeout', first: true, messages: [] };
      const stepPromise = mock.sessionHooks.get('experimental.step')[0](first);
      await vi.advanceTimersByTimeAsync(1000);
      await stepPromise;
      expect(first.messages).toEqual([]);
      gate.resolve();
      await flushMicrotasks(12);
      const nextTurn = { sessionID: 'ses_race_timeout', first: true, messages: [] };
      await mock.sessionHooks.get('experimental.step')[0](nextTurn);
      expect(nextTurn.messages).toEqual([]);
      const later = { sessionID: 'ses_race_timeout', first: false, messages: [] };
      await mock.sessionHooks.get('experimental.step')[0](later);
      expect(later.messages).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not deliver a late SessionStart context after the first step already ran', async () => {
    configureCallback();
    const requests = [];
    stubFetch((body) => {
      requests.push(body);
      if (body.event === 'SessionStart') return { additionalContext: 'late policy' };
      return {};
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const stepHook = mock.sessionHooks.get('experimental.step')[0];
    const first = { sessionID: 'ses_step_before_create', first: true, messages: [] };
    await stepHook(first);
    expect(first.messages).toEqual([]);

    mock.pushEvent({
      id: 'evt_step_before_create',
      type: 'session.created',
      created: 1790000000030,
      data: { sessionID: 'ses_step_before_create', agent: 'build' },
      location: { directory: '/work/repo' },
    });
    await vi.waitFor(() => {
      expect(requests.some((entry) => entry.event === 'SessionStart' && entry.sessionID === 'ses_step_before_create')).toBe(true);
    });
    await flushMicrotasks(12);
    const next = { sessionID: 'ses_step_before_create', first: true, messages: [] };
    await stepHook(next);
    expect(next.messages).toEqual([]);
    const state = globalThis[Symbol.for('openchamber.hooks.pendingContext')];
    expect(state.sessions.has('ses_step_before_create')).toBe(false);
  });

  it('does not wait at the first step for existing sessions without a pending SessionStart', async () => {
    configureCallback();
    stubFetch(() => ({}));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    vi.useFakeTimers();
    try {
      const step = { sessionID: 'ses_existing_no_wait', first: true, messages: [] };
      let settled = false;
      const promise = mock.sessionHooks.get('experimental.step')[0](step).then(() => { settled = true; });
      await flushMicrotasks();
      expect(settled).toBe(true);
      expect(step.messages).toEqual([]);
      await promise;
    } finally {
      vi.useRealTimers();
    }
  });

  it('marks truncated observe-only callback inputs incomplete', async () => {
    configureCallback();
    const requests = [];
    stubFetch((body) => {
      requests.push(body);
      return {};
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const huge = 'x'.repeat(2 * 1024 * 1024);
    mock.toolHooks.get('execute.after')[0]({
      tool: 'bash',
      sessionID: 'ses_observe_incomplete',
      agent: 'build',
      messageID: 'm1',
      id: 'call_1',
      codemode: false,
      input: { command: 'ls' },
      status: 'completed',
      result: { output: huge },
    });
    mock.sessionHooks.get('experimental.idle')[0]({ sessionID: 'ses_observe_incomplete', background: huge });
    mock.pushEvent({
      id: 'evt_observe_incomplete',
      type: 'session.created',
      created: 1790000000031,
      data: { sessionID: 'ses_observe_incomplete', agent: 'build', title: huge },
      location: { directory: '/work/repo' },
    });
    await vi.waitFor(() => {
      expect(requests.map((entry) => entry.event)).toEqual(['PostToolUse', 'Stop', 'SessionStart']);
    });
    for (const request of requests) expect(request.inputIncomplete).toBe(true);
    expect(requests[0].data.tool_result.output.length).toBeLessThan(huge.length);
    expect(requests[1].data.background.length).toBeLessThan(huge.length);
    expect(requests[2].data.title.length).toBeLessThan(huge.length);
  });

  it('caps stored session epochs on every bump', async () => {
    delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
    delete process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    const state = globalThis[Symbol.for('openchamber.hooks.pendingContext')];

    for (let index = 0; index < 2005; index += 1) {
      mock.pushEvent({
        id: `evt_epoch_cap_${index}`,
        type: 'session.execution.interrupted',
        data: { sessionID: `ses_epoch_cap_${index}`, reason: 'user' },
        location: { directory: '/work/repo' },
      });
    }
    await vi.waitFor(() => {
      expect(state.sessionEpochs.has('ses_epoch_cap_2004')).toBe(true);
    });
    expect(state.sessionEpochs.size).toBe(2000);
    expect(state.sessionEpochs.has('ses_epoch_cap_0')).toBe(false);
  });

  it('does not consume lifecycle dedupe records while inactive or without a callback', async () => {
    delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
    delete process.env.OPENCHAMBER_AGENT_TOOL_TOKEN;
    const requests = [];
    const fetchMock = vi.fn(async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    const event = {
      id: 'evt_inactive_dedupe',
      type: 'session.created',
      created: 1790000000003,
      data: { sessionID: 'ses_inactive_dedupe', agent: 'build' },
      location: { directory: '/work/repo' },
    };
    mock.pushEvent(event);
    await flushMicrotasks(12);
    expect(requests).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    configureCallback();
    mock.pushEvent(event);
    await vi.waitFor(() => {
      expect(requests.filter((entry) => entry.event === 'SessionStart' && entry.sessionID === 'ses_inactive_dedupe')).toHaveLength(1);
    });
    mock.pushEvent(event);
    await flushMicrotasks(12);
    expect(requests.filter((entry) => entry.event === 'SessionStart' && entry.sessionID === 'ses_inactive_dedupe')).toHaveLength(1);
  });

  it('caps stored hook context bytes and evicts the oldest entries over the shared budget', async () => {
    configureCallback();
    const big = 'c'.repeat(100000);
    stubFetch((body) => (body.event === 'PreToolUse' ? { additionalContext: big } : {}));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const first = { tool: 'bash', sessionID: 'ses_context_cap', agent: 'build', messageID: 'm1', id: 'call_cap_1', codemode: false, input: { command: 'ls' } };
    await mock.toolHooks.get('execute.before')[0](first);
    const firstAfter = { ...first, status: 'completed', result: { content: [{ type: 'text', text: 'ok' }] } };
    mock.toolHooks.get('execute.after')[0](firstAfter);
    expect(Buffer.byteLength(firstAfter.result.content[1].text, 'utf8')).toBeLessThanOrEqual(65536);

    for (let index = 2; index <= 12; index += 1) {
      const call = { tool: 'bash', sessionID: 'ses_context_cap_fill', agent: 'build', messageID: `m${index}`, id: `call_fill_${index}`, codemode: false, input: { command: 'ls' } };
      await mock.toolHooks.get('execute.before')[0](call);
    }
    const state = globalThis[Symbol.for('openchamber.hooks.pendingContext')];
    expect(state.totalBytes).toBeLessThanOrEqual(524288);
    const oldest = { tool: 'bash', sessionID: 'ses_context_cap_fill', agent: 'build', messageID: 'm2', id: 'call_fill_2', codemode: false, input: { command: 'ls' }, status: 'completed', result: { content: [{ type: 'text', text: 'kept' }] } };
    mock.toolHooks.get('execute.after')[0](oldest);
    expect(oldest.result.content).toEqual([{ type: 'text', text: 'kept' }]);
    const newest = { tool: 'bash', sessionID: 'ses_context_cap_fill', agent: 'build', messageID: 'm12', id: 'call_fill_12', codemode: false, input: { command: 'ls' }, status: 'completed', result: { content: [{ type: 'text', text: 'latest' }] } };
    mock.toolHooks.get('execute.after')[0](newest);
    expect(newest.result.content).toHaveLength(2);
    expect(newest.result.content[1].text).toHaveLength(65536);
  });

  it('cleans queued session and tool context on delete or interrupt across instances', async () => {
    configureCallback();
    stubFetch((body) => {
      if (body.event === 'SessionStart') return { additionalContext: 'session cleanup' };
      if (body.event === 'PreToolUse') return { additionalContext: 'tool cleanup' };
      return {};
    });
    const plugin = await loadPlugin();
    const first = createMockContext();
    const second = createMockContext();
    await plugin.setup(first.ctx);
    await plugin.setup(second.ctx);
    const state = globalThis[Symbol.for('openchamber.hooks.pendingContext')];

    first.pushEvent({
      id: 'evt_cleanup_create',
      type: 'session.created',
      created: 1790000000010,
      data: { sessionID: 'ses_cleanup', agent: 'build' },
      location: { directory: '/work/repo' },
    });
    await vi.waitFor(() => {
      const entry = state.sessions.get('ses_cleanup');
      expect(entry && entry.context).toBe('session cleanup');
    });
    const tool = { tool: 'bash', sessionID: 'ses_cleanup', agent: 'build', messageID: 'm1', id: 'call_cleanup', codemode: false, input: { command: 'ls' } };
    await first.toolHooks.get('execute.before')[0](tool);
    second.pushEvent({
      id: 'evt_cleanup_delete',
      type: 'session.deleted',
      data: { sessionID: 'ses_cleanup' },
      location: { directory: '/work/repo' },
    });
    await vi.waitFor(() => {
      expect(state.sessions.has('ses_cleanup')).toBe(false);
      expect(Array.from(state.tools.values()).some((entry) => entry.sessionID === 'ses_cleanup')).toBe(false);
    });
    const step = { sessionID: 'ses_cleanup', first: true, messages: [] };
    await first.sessionHooks.get('experimental.step')[0](step);
    expect(step.messages).toEqual([]);
    const after = { ...tool, status: 'completed', result: { content: [{ type: 'text', text: 'tool result' }] } };
    first.toolHooks.get('execute.after')[0](after);
    expect(after.result.content).toEqual([{ type: 'text', text: 'tool result' }]);

    first.pushEvent({
      id: 'evt_cleanup_create2',
      type: 'session.created',
      created: 1790000000011,
      data: { sessionID: 'ses_cleanup_interrupt', agent: 'build' },
      location: { directory: '/work/repo' },
    });
    await vi.waitFor(() => {
      const entry = state.sessions.get('ses_cleanup_interrupt');
      expect(entry && entry.context).toBe('session cleanup');
    });
    second.pushEvent({
      id: 'evt_cleanup_interrupt',
      type: 'session.execution.interrupted',
      data: { sessionID: 'ses_cleanup_interrupt', reason: 'user' },
      location: { directory: '/work/repo' },
    });
    await vi.waitFor(() => {
      expect(state.sessions.has('ses_cleanup_interrupt')).toBe(false);
    });
    const interruptedStep = { sessionID: 'ses_cleanup_interrupt', first: true, messages: [] };
    await first.sessionHooks.get('experimental.step')[0](interruptedStep);
    expect(interruptedStep.messages).toEqual([]);
  });

  it('ignores late SessionStart and PreToolUse context responses after delete or interrupt', async () => {
    configureCallback();
    const sessionGate = createDeferred();
    const toolGate = createDeferred();
    const requests = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      if (body.event === 'SessionStart') {
        await sessionGate.promise;
        return new Response(JSON.stringify({ additionalContext: 'late session' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (body.event === 'PreToolUse') {
        await toolGate.promise;
        return new Response(JSON.stringify({ additionalContext: 'late tool' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    const plugin = await loadPlugin();
    const first = createMockContext();
    const second = createMockContext();
    await plugin.setup(first.ctx);
    await plugin.setup(second.ctx);
    const state = globalThis[Symbol.for('openchamber.hooks.pendingContext')];

    first.pushEvent({
      id: 'evt_late_session_create',
      type: 'session.created',
      created: 1790000000020,
      data: { sessionID: 'ses_late_session', agent: 'build' },
      location: { directory: '/work/repo' },
    });
    await flushMicrotasks();
    await vi.waitFor(() => {
      expect(requests.some((entry) => entry.event === 'SessionStart' && entry.sessionID === 'ses_late_session')).toBe(true);
    });
    second.pushEvent({
      id: 'evt_late_session_delete',
      type: 'session.deleted',
      data: { sessionID: 'ses_late_session' },
      location: { directory: '/work/repo' },
    });
    await vi.waitFor(() => {
      expect(state.sessions.has('ses_late_session')).toBe(false);
    });
    sessionGate.resolve();
    await flushMicrotasks(12);
    const lateStep = { sessionID: 'ses_late_session', first: true, messages: [] };
    await first.sessionHooks.get('experimental.step')[0](lateStep);
    expect(lateStep.messages).toEqual([]);
    expect(state.sessions.has('ses_late_session')).toBe(false);

    const tool = { tool: 'bash', sessionID: 'ses_late_tool', agent: 'build', messageID: 'm1', id: 'call_late_tool', codemode: false, input: { command: 'ls' } };
    const beforePromise = first.toolHooks.get('execute.before')[0](tool);
    await vi.waitFor(() => {
      expect(requests.some((entry) => entry.event === 'PreToolUse' && entry.sessionID === 'ses_late_tool')).toBe(true);
    });
    second.pushEvent({
      id: 'evt_late_tool_interrupt',
      type: 'session.execution.interrupted',
      data: { sessionID: 'ses_late_tool', reason: 'user' },
      location: { directory: '/work/repo' },
    });
    await vi.waitFor(() => {
      expect(state.sessionEpochs.get('ses_late_tool')?.epoch).toBe(1);
    });
    toolGate.resolve();
    await beforePromise;
    await flushMicrotasks(12);
    const after = { ...tool, status: 'completed', result: { content: [{ type: 'text', text: 'tool ok' }] } };
    first.toolHooks.get('execute.after')[0](after);
    expect(after.result.content).toEqual([{ type: 'text', text: 'tool ok' }]);
    expect(Array.from(state.tools.values()).some((entry) => entry.sessionID === 'ses_late_tool')).toBe(false);
  });

  it.each([false, true])('removes old instructions when the same prompt ID retries without context, overlapping: %s', async (overlap) => {
    configureCallback();
    const mock = createMockContext();
    await (await loadPlugin()).setup(mock.ctx);
    const gate = createDeferred();
    vi.stubGlobal('fetch', async (_url, init) => {
      if (JSON.parse(init.body).data.prompt !== 'original') return Response.json({});
      if (overlap) await gate.promise;
      return Response.json({ additionalContext: 'original instructions' });
    });
    const sessionID = 'retry';
    const submit = text => mock.sessionHooks.get('prompt')[0]({ sessionID, messageID: 'm', agent: 'build', prompt: { text } });
    const first = submit('original');
    if (!overlap) await first;
    await submit('retry');
    gate.resolve();
    await first;
    mock.setSessionContext(sessionID, [{ type: 'user', id: 'm' }]);
    const draft = { sessionID, messages: [{ role: 'user', content: [] }] };
    await mock.sessionHooks.get('context')[0](draft);
    expect(draft.messages[0].content).toEqual([]);
  });

  it('delivers UserPromptSubmit additionalContext on the existing user message and re-injects it on later steps', async () => {
    configureCallback();
    stubFetch((body) => (body.event === 'UserPromptSubmit' ? { additionalContext: 'policy context' } : {}));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    const state = globalThis[Symbol.for('openchamber.hooks.pendingContext')];
    const promptHook = mock.sessionHooks.get('prompt')[0];
    const contextHook = mock.sessionHooks.get('context')[0];

    const prompt = { sessionID: 'ses_ctx_once', messageID: 'msg_ctx_once', prompt: { text: 'hello' }, delivery: 'steer' };
    await promptHook(prompt);
    expect(prompt.prompt.text).toBe('hello');
    expect(state.prompts.size).toBe(1);

    mock.setSessionContext('ses_ctx_once', [{ id: 'msg_ctx_once', type: 'user', text: 'hello' }]);
    const draft = { sessionID: 'ses_ctx_once', messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] };
    await contextHook(draft);
    expect(draft.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'hello' },
          { type: 'text', text: 'policy context' },
        ],
      },
    ]);
    expect(prompt.prompt.text).toBe('hello');
    expect(state.prompts.size).toBe(1);

    await contextHook(draft);
    expect(draft.messages[0].content).toHaveLength(2);

    const laterStep = {
      sessionID: 'ses_ctx_once',
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'hello' }] },
        { role: 'assistant', content: [] },
        { role: 'tool', content: [] },
      ],
    };
    await contextHook(laterStep);
    expect(laterStep.messages[0].content).toEqual([
      { type: 'text', text: 'hello' },
      { type: 'text', text: 'policy context' },
    ]);
    expect(laterStep.messages[1]).toEqual({ role: 'assistant', content: [] });

    const noUser = { sessionID: 'ses_ctx_once', messages: [{ role: 'assistant', content: [] }] };
    await contextHook(noUser);
    expect(noUser.messages).toEqual([{ role: 'assistant', content: [] }]);

    const emptyPrompt = { sessionID: 'ses_ctx_empty', messageID: 'msg_ctx_empty', prompt: { text: '' }, delivery: 'steer' };
    await promptHook(emptyPrompt);
    expect(emptyPrompt.prompt.text).toBe('');
    mock.setSessionContext('ses_ctx_empty', [{ id: 'msg_ctx_empty', type: 'user', text: '' }]);
    const emptyDraft = { sessionID: 'ses_ctx_empty', messages: [{ role: 'user', content: [{ type: 'text', text: '' }] }] };
    await contextHook(emptyDraft);
    expect(emptyDraft.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: '' },
          { type: 'text', text: 'policy context' },
        ],
      },
    ]);
    expect(emptyPrompt.prompt.text).toBe('');

    const missingMessageID = { sessionID: 'ses_ctx_missing', prompt: { text: 'no id' }, delivery: 'steer' };
    await promptHook(missingMessageID);
    expect(missingMessageID.prompt.text).toBe('no id');
    expect(Array.from(state.prompts.values()).some((entry) => entry.sessionID === 'ses_ctx_missing')).toBe(false);
  });

  it('isolates prompt context by session and message, drops older delivered messages, and keeps queued prompts across interrupt', async () => {
    configureCallback();
    const answers = new Map([
      ['msg_a', { additionalContext: 'ctx a' }],
      ['msg_b', { additionalContext: 'ctx b' }],
      ['msg_cancel', { additionalContext: 'ctx cancel' }],
      ['msg_block', { blocked: { reason: 'blocked' } }],
    ]);
    let duplicateCount = 0;
    stubFetch((body) => {
      if (body.event !== 'UserPromptSubmit') return {};
      if (body.data.message_id === 'msg_dup') {
        duplicateCount += 1;
        return { additionalContext: `dup ${duplicateCount}` };
      }
      return answers.get(body.data.message_id) ?? {};
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    const state = globalThis[Symbol.for('openchamber.hooks.pendingContext')];
    const promptHook = mock.sessionHooks.get('prompt')[0];
    const contextHook = mock.sessionHooks.get('context')[0];

    const promptA = { sessionID: 'ses_iso', messageID: 'msg_a', prompt: { text: 'a' }, delivery: 'steer' };
    const promptB = { sessionID: 'ses_iso', messageID: 'msg_b', prompt: { text: 'b' }, delivery: 'queue' };
    await promptHook(promptA);
    await promptHook(promptB);
    expect(promptA.prompt.text).toBe('a');
    expect(promptB.prompt.text).toBe('b');
    mock.setSessionContext('ses_iso', [{ id: 'msg_a', type: 'user', text: 'a' }]);
    const firstDraft = { sessionID: 'ses_iso', messages: [{ role: 'user', content: [{ type: 'text', text: 'a' }] }] };
    await contextHook(firstDraft);
    expect(firstDraft.messages[0].content).toEqual([
      { type: 'text', text: 'a' },
      { type: 'text', text: 'ctx a' },
    ]);
    expect(Array.from(state.prompts.values()).some((entry) => entry.messageID === 'msg_b')).toBe(true);

    const otherSession = { sessionID: 'ses_other', messages: [{ role: 'user', content: [{ type: 'text', text: 'b' }] }] };
    mock.setSessionContext('ses_other', [{ id: 'msg_b', type: 'user', text: 'b' }]);
    await contextHook(otherSession);
    expect(otherSession.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'b' }] }]);

    mock.setSessionContext('ses_iso', [{ id: 'msg_a', type: 'user', text: 'a' }, { id: 'msg_b', type: 'user', text: 'b' }]);
    const secondDraft = {
      sessionID: 'ses_iso',
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'a' }] },
        { role: 'assistant', content: [] },
        { role: 'user', content: [{ type: 'text', text: 'b' }] },
      ],
    };
    await contextHook(secondDraft);
    expect(secondDraft.messages[0].content).toEqual([{ type: 'text', text: 'a' }]);
    expect(secondDraft.messages[2].content).toEqual([
      { type: 'text', text: 'b' },
      { type: 'text', text: 'ctx b' },
    ]);
    expect(state.prompts.has(JSON.stringify(['ses_iso', 'msg_a']))).toBe(false);
    expect(state.prompts.has(JSON.stringify(['ses_iso', 'msg_b']))).toBe(true);

    await expect(promptHook({ sessionID: 'ses_iso', messageID: 'msg_block', prompt: { text: 'blocked' }, delivery: 'steer' })).rejects.toThrow('blocked');
    expect(state.prompts.has(JSON.stringify(['ses_iso', 'msg_block']))).toBe(false);

    const cancelPrompt = { sessionID: 'ses_iso', messageID: 'msg_cancel', prompt: { text: 'cancel' }, delivery: 'queue' };
    await promptHook(cancelPrompt);
    expect(state.prompts.has(JSON.stringify(['ses_iso', 'msg_cancel']))).toBe(true);
    mock.pushEvent({ id: 'evt_cancel_prompt', type: 'session.inbox.cancelled', data: { sessionID: 'ses_iso', inboxID: 'msg_cancel' }, location: { directory: '/work/repo' } });
    await vi.waitFor(() => {
      expect(state.prompts.has(JSON.stringify(['ses_iso', 'msg_cancel']))).toBe(false);
    });
    mock.setSessionContext('ses_iso', [{ id: 'msg_cancel', type: 'user', text: 'cancel' }]);
    const cancelledDraft = { sessionID: 'ses_iso', messages: [{ role: 'user', content: [{ type: 'text', text: 'cancel' }] }] };
    await contextHook(cancelledDraft);
    expect(cancelledDraft.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'cancel' }] }]);

    const dupPrompt = { sessionID: 'ses_iso', messageID: 'msg_dup', prompt: { text: 'dup' }, delivery: 'steer' };
    await promptHook(dupPrompt);
    await promptHook(dupPrompt);
    const dupEntries = Array.from(state.prompts.values()).filter((entry) => entry.messageID === 'msg_dup');
    expect(dupEntries).toHaveLength(1);
    expect(dupEntries[0].context).toBe('dup 2');
    mock.setSessionContext('ses_iso', [{ id: 'msg_dup', type: 'user', text: 'dup' }]);
    const dupDraft = { sessionID: 'ses_iso', messages: [{ role: 'user', content: [{ type: 'text', text: 'dup' }] }] };
    await contextHook(dupDraft);
    expect(dupDraft.messages[0].content).toEqual([
      { type: 'text', text: 'dup' },
      { type: 'text', text: 'dup 2' },
    ]);

    const gate = createDeferred();
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.event === 'UserPromptSubmit') {
        await gate.promise;
        return new Response(JSON.stringify({ additionalContext: 'late ctx' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    const latePrompt = { sessionID: 'ses_late_prompt', messageID: 'msg_late', prompt: { text: 'late' }, delivery: 'queue' };
    const latePromise = promptHook(latePrompt);
    await flushMicrotasks();
    mock.pushEvent({ id: 'evt_late_prompt_interrupt', type: 'session.execution.interrupted', data: { sessionID: 'ses_late_prompt', reason: 'user' }, location: { directory: '/work/repo' } });
    await vi.waitFor(() => { expect(state.sessionEpochs.get('ses_late_prompt')?.epoch).toBe(1); });
    gate.resolve();
    await latePromise;
    expect(latePrompt.prompt.text).toBe('late');
    expect(state.prompts.has(JSON.stringify(['ses_late_prompt', 'msg_late']))).toBe(true);
    mock.setSessionContext('ses_late_prompt', [{ id: 'msg_late', type: 'user', text: 'late' }]);
    const lateDraft = { sessionID: 'ses_late_prompt', messages: [{ role: 'user', content: [{ type: 'text', text: 'late' }] }] };
    await contextHook(lateDraft);
    expect(lateDraft.messages[0].content).toEqual([
      { type: 'text', text: 'late' },
      { type: 'text', text: 'late ctx' },
    ]);
  });

  it('bounds pending prompt contexts, evicts oldest, expires and clears on session delete', async () => {
    configureCallback();
    const big = 'p'.repeat(100000);
    stubFetch((body) => (body.event === 'UserPromptSubmit' ? { additionalContext: big } : {}));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    const state = globalThis[Symbol.for('openchamber.hooks.pendingContext')];
    const promptHook = mock.sessionHooks.get('prompt')[0];
    const contextHook = mock.sessionHooks.get('context')[0];

    for (let index = 1; index <= 12; index += 1) {
      await promptHook({ sessionID: 'ses_prompt_cap', messageID: `msg_cap_${index}`, prompt: { text: `p${index}` }, delivery: 'steer' });
    }
    expect(state.totalBytes).toBeLessThanOrEqual(524288);
    expect(state.prompts.size).toBeLessThan(12);
    expect(state.prompts.has(JSON.stringify(['ses_prompt_cap', 'msg_cap_1']))).toBe(false);
    const newest = state.prompts.get(JSON.stringify(['ses_prompt_cap', 'msg_cap_12']));
    expect(Buffer.byteLength(newest.context, 'utf8')).toBeLessThanOrEqual(65536);
    mock.setSessionContext('ses_prompt_cap', [{ id: 'msg_cap_12', type: 'user', text: 'p12' }]);
    const draft = { sessionID: 'ses_prompt_cap', messages: [{ role: 'user', content: [{ type: 'text', text: 'p12' }] }] };
    await contextHook(draft);
    expect(draft.messages[0].content[1]).toEqual({ type: 'text', text: big.slice(0, 65536) });
    mock.pushEvent({ id: 'evt_prompt_cap_delete', type: 'session.deleted', data: { sessionID: 'ses_prompt_cap' }, location: { directory: '/work/repo' } });
    await vi.waitFor(() => {
      expect(state.prompts.size).toBe(0);
    });
    expect(state.totalBytes).toBe(0);

    await promptHook({ sessionID: 'ses_prompt_expire', messageID: 'msg_expire', prompt: { text: 'expire' }, delivery: 'steer' });
    const expireKey = JSON.stringify(['ses_prompt_expire', 'msg_expire']);
    state.prompts.get(expireKey).expiresAt = Date.now() - 1;
    mock.setSessionContext('ses_prompt_expire', [{ id: 'msg_expire', type: 'user', text: 'expire' }]);
    const expiredDraft = { sessionID: 'ses_prompt_expire', messages: [{ role: 'user', content: [{ type: 'text', text: 'expire' }] }] };
    await contextHook(expiredDraft);
    expect(expiredDraft.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'expire' }] }]);
    expect(state.prompts.has(expireKey)).toBe(false);

    await promptHook({ sessionID: 'ses_prompt_delete', messageID: 'msg_delete', prompt: { text: 'delete' }, delivery: 'steer' });
    mock.pushEvent({ id: 'evt_prompt_delete', type: 'session.deleted', data: { sessionID: 'ses_prompt_delete' }, location: { directory: '/work/repo' } });
    await vi.waitFor(() => {
      expect(Array.from(state.prompts.values()).some((entry) => entry.sessionID === 'ses_prompt_delete')).toBe(false);
    });
    mock.setSessionContext('ses_prompt_delete', [{ id: 'msg_delete', type: 'user', text: 'delete' }]);
    const deletedDraft = { sessionID: 'ses_prompt_delete', messages: [{ role: 'user', content: [{ type: 'text', text: 'delete' }] }] };
    await contextHook(deletedDraft);
    expect(deletedDraft.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'delete' }] }]);
  });

  it('applies prompt context only to the last delivered user message and discards older or failed lookups', async () => {
    configureCallback();
    stubFetch((body) => {
      if (body.event !== 'UserPromptSubmit') return {};
      return { additionalContext: `ctx ${body.data.message_id}` };
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    const state = globalThis[Symbol.for('openchamber.hooks.pendingContext')];
    const promptHook = mock.sessionHooks.get('prompt')[0];
    const contextHook = mock.sessionHooks.get('context')[0];

    for (const id of ['msg_a', 'msg_b', 'msg_future']) {
      await promptHook({ sessionID: 'ses_last', messageID: id, prompt: { text: id }, delivery: id === 'msg_future' ? 'queue' : 'steer' });
    }
    mock.setSessionContext('ses_last', [{ id: 'msg_a', type: 'user', text: 'msg_a' }]);
    const originalContext = mock.ctx.session.context;
    mock.ctx.session.context = async () => { throw new Error('context lookup failed'); };
    const failedLookup = { sessionID: 'ses_last', messages: [{ role: 'user', content: [{ type: 'text', text: 'msg_a' }] }] };
    await contextHook(failedLookup);
    expect(failedLookup.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'msg_a' }] }]);
    expect(state.prompts.has(JSON.stringify(['ses_last', 'msg_a']))).toBe(true);
    mock.ctx.session.context = originalContext;

    mock.setSessionContext('ses_last', [
      { id: 'msg_a', type: 'user', text: 'msg_a' },
      { id: 'msg_b', type: 'user', text: 'msg_b' },
    ]);
    const draft = {
      sessionID: 'ses_last',
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'msg_a' }] },
        { role: 'assistant', content: [] },
        { role: 'user', content: [{ type: 'text', text: 'msg_b' }] },
      ],
    };
    await contextHook(draft);
    expect(draft.messages[0].content).toEqual([{ type: 'text', text: 'msg_a' }]);
    expect(draft.messages[2].content).toEqual([
      { type: 'text', text: 'msg_b' },
      { type: 'text', text: 'ctx msg_b' },
    ]);
    expect(state.prompts.has(JSON.stringify(['ses_last', 'msg_a']))).toBe(false);
    expect(state.prompts.has(JSON.stringify(['ses_last', 'msg_b']))).toBe(true);
    expect(state.prompts.has(JSON.stringify(['ses_last', 'msg_future']))).toBe(true);
  });

  it('discards cancelled and deleted prompt callbacks but keeps queued prompt context after execution failure', async () => {
    configureCallback();
    const gate = createDeferred();
    const requests = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      if (body.event === 'UserPromptSubmit') {
        await gate.promise;
        return new Response(JSON.stringify({ additionalContext: 'late ctx' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    const state = globalThis[Symbol.for('openchamber.hooks.pendingContext')];
    const promptHook = mock.sessionHooks.get('prompt')[0];
    const contextHook = mock.sessionHooks.get('context')[0];

    const cancelledPrompt = { sessionID: 'ses_late_cancel', messageID: 'msg_late_cancel', prompt: { text: 'cancel late' }, delivery: 'steer' };
    const cancelledPromise = promptHook(cancelledPrompt);
    await vi.waitFor(() => {
      expect(requests.some((entry) => entry.event === 'UserPromptSubmit' && entry.sessionID === 'ses_late_cancel')).toBe(true);
    });
    mock.pushEvent({ id: 'evt_late_cancel', type: 'session.inbox.cancelled', data: { sessionID: 'ses_late_cancel', inboxID: 'msg_late_cancel' }, location: { directory: '/work/repo' } });
    await flushMicrotasks();
    gate.resolve();
    await cancelledPromise;
    expect(cancelledPrompt.prompt.text).toBe('cancel late');
    expect(state.prompts.has(JSON.stringify(['ses_late_cancel', 'msg_late_cancel']))).toBe(false);
    expect(state.cancelledPrompts.has(JSON.stringify(['ses_late_cancel', 'msg_late_cancel']))).toBe(true);
    mock.setSessionContext('ses_late_cancel', [{ id: 'msg_late_cancel', type: 'user', text: 'cancel late' }]);
    const cancelledDraft = { sessionID: 'ses_late_cancel', messages: [{ role: 'user', content: [{ type: 'text', text: 'cancel late' }] }] };
    await contextHook(cancelledDraft);
    expect(cancelledDraft.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'cancel late' }] }]);

    const failedGate = createDeferred();
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      if (body.event === 'UserPromptSubmit') {
        await failedGate.promise;
        return new Response(JSON.stringify({ additionalContext: 'failed ctx' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    const failedPrompt = { sessionID: 'ses_late_failed', messageID: 'msg_late_failed', prompt: { text: 'failed late' }, delivery: 'queue' };
    const failedPromise = promptHook(failedPrompt);
    await vi.waitFor(() => {
      expect(state.sessionEpochs.get('ses_late_failed')?.epoch ?? 0).toBe(0);
    });
    mock.pushEvent({ id: 'evt_late_failed', type: 'session.execution.failed', data: { sessionID: 'ses_late_failed', reason: 'error' }, location: { directory: '/work/repo' } });
    await vi.waitFor(() => {
      expect(state.sessionEpochs.get('ses_late_failed')?.epoch).toBe(1);
    });
    failedGate.resolve();
    await failedPromise;
    expect(failedPrompt.prompt.text).toBe('failed late');
    expect(state.prompts.has(JSON.stringify(['ses_late_failed', 'msg_late_failed']))).toBe(true);
    mock.setSessionContext('ses_late_failed', [{ id: 'msg_late_failed', type: 'user', text: 'failed late' }]);
    const failedDraft = { sessionID: 'ses_late_failed', messages: [{ role: 'user', content: [{ type: 'text', text: 'failed late' }] }] };
    await contextHook(failedDraft);
    expect(failedDraft.messages[0].content).toEqual([
      { type: 'text', text: 'failed late' },
      { type: 'text', text: 'failed ctx' },
    ]);
    mock.sessionHooks.get('experimental.idle')[0]({ sessionID: failedPrompt.sessionID });
    await vi.waitFor(() => expect(requests.find(call => call.event === 'Stop')?.data.message_id).toBe(failedPrompt.messageID));

    const deletedGate = createDeferred();
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      if (body.event === 'UserPromptSubmit') {
        await deletedGate.promise;
        return new Response(JSON.stringify({ additionalContext: 'deleted ctx' }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    const deletedPrompt = { sessionID: 'ses_late_deleted', messageID: 'msg_late_deleted', prompt: { text: 'deleted late' }, delivery: 'queue' };
    const deletedPromise = promptHook(deletedPrompt);
    await flushMicrotasks();
    mock.pushEvent({ id: 'evt_late_deleted', type: 'session.deleted', data: { sessionID: 'ses_late_deleted' }, location: { directory: '/work/repo' } });
    await vi.waitFor(() => {
      expect(state.sessionEpochs.get('ses_late_deleted')?.epoch).toBe(1);
    });
    deletedGate.resolve();
    await deletedPromise;
    expect(deletedPrompt.prompt.text).toBe('deleted late');
    expect(state.prompts.has(JSON.stringify(['ses_late_deleted', 'msg_late_deleted']))).toBe(false);
    mock.setSessionContext('ses_late_deleted', [{ id: 'msg_late_deleted', type: 'user', text: 'deleted late' }]);
    const deletedDraft = { sessionID: 'ses_late_deleted', messages: [{ role: 'user', content: [{ type: 'text', text: 'deleted late' }] }] };
    await contextHook(deletedDraft);
    expect(deletedDraft.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'deleted late' }] }]);
  });

  it('writes gray synthetic notices for important hook event successes without waking the session', async () => {
    configureCallback();
    const answers = {
      UserPromptSubmit: { ran: 1, outcomes: [hookOutcome({ hookId: 'h-prompt', hookName: 'Prompt guard', scope: 'user' })] },
      SessionStart: { ran: 1, outcomes: [hookOutcome({ hookId: 'h-start', hookName: 'Session setup', scope: 'project' })] },
      PreCompact: { ran: 1, outcomes: [hookOutcome({ hookId: 'h-compact', hookName: 'Compact guard', scope: 'project' })] },
      Interrupt: { ran: 1, outcomes: [hookOutcome({ hookId: 'h-int', hookName: 'Interrupt log', scope: 'user' })] },
      SessionEnd: { ran: 1, outcomes: [hookOutcome({ hookId: 'h-end', hookName: 'Cleanup', scope: 'project' })] },
      PermissionRequest: { ran: 1, effect: 'allow', outcomes: [hookOutcome({ hookId: 'h-perm', hookName: 'Permission guard', scope: 'user' })] },
    };
    stubFetch((body) => answers[body.event] ?? {});
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    await mock.sessionHooks.get('prompt')[0]({
      sessionID: 'ses_notice_ok', messageID: 'msg_notice_ok', prompt: { text: 'hello' }, delivery: 'steer',
    });
    const permission = { sessionID: 'ses_notice_ok', agent: 'build', action: 'bash', resources: ['ls'], effect: 'ask' };
    await mock.permissionHooks[0](permission);
    expect(permission.effect).toBe('allow');
    mock.sessionHooks.get('compaction')[0]({
      sessionID: 'ses_notice_ok', agent: 'build', model: { providerID: 'anthropic', id: 'claude' }, messages: [],
    });
    mock.sessionHooks.get('experimental.idle')[0]({ sessionID: 'ses_notice_ok', background: [] });
    mock.pushEvent({
      id: 'evt_notice_start', type: 'session.created', created: 1790000000100,
      data: { sessionID: 'ses_notice_start', agent: 'build' }, location: { directory: '/work/repo' },
    });
    mock.pushEvent({
      id: 'evt_notice_interrupt', type: 'session.execution.interrupted',
      data: { sessionID: 'ses_notice_ok', reason: 'user' }, location: { directory: '/work/repo' },
    });
    mock.pushEvent({
      id: 'evt_notice_end', type: 'session.deleted',
      data: { sessionID: 'ses_notice_end' }, location: { directory: '/work/repo' },
    });

    await vi.waitFor(() => expect(mock.syntheticNotices).toHaveLength(5));
    const start = { sessionID: 'ses_notice_start', first: true, messages: [] };
    await mock.sessionHooks.get('experimental.step')[0](start);
    const byEvent = new Map([...mock.syntheticNotices, ...start.messages].map((notice) => [notice.metadata.hookNotice.event, notice]));
    expect([...byEvent.keys()].sort()).toEqual([
      'Interrupt', 'PermissionRequest', 'PreCompact', 'SessionEnd', 'SessionStart', 'UserPromptSubmit',
    ]);
    for (const [event, answer] of Object.entries(answers)) {
      const notice = byEvent.get(event);
      if (event !== 'SessionStart') expect(notice.resume).toBe(false);
      expect(notice).toMatchObject({
        description: `Hook completed: ${event}`,
        metadata: {
          source: 'openchamber-hooks',
          hookNotice: { event, status: 'ok', outcomes: answer.outcomes },
        },
      });
      expect(notice.text).toBe(notice.description);
    }
    expect(start.messages).toEqual([byEvent.get('SessionStart')]);
    expect(byEvent.get('SessionEnd').sessionID).toBe('ses_notice_end');
  });

  it('stores only known event-specific results and ignores success claims on a warning or failure', async () => {
    configureCallback();
    const usage = { version: 1, component: 'hindsight', code: 'usage', recall: 'start', docs: 'updated', memory: 'retained', topic: 'task-topic' };
    stubFetch(() => ({ ran: 5, outcomes: [
      hookOutcome({ notice: { ...usage, raw: 'private note' }, stdout: 'private output', reason: 'private prompt' }),
      hookOutcome({ notice: { ...usage, topic: 'private\ntext' }, hookName: 'Authorization: private', hookId: 'github_pat_private' }),
      hookOutcome({ notice: { version: 1, component: 'guard', code: 'checked' } }),
      hookOutcome({ status: 'error', warning: true, reason: 'private diagnostic', notice: usage }),
      hookOutcome({ status: 'error', exitCode: 3, notice: usage }),
    ] }));
    const mock = createMockContext();
    await (await loadPlugin()).setup(mock.ctx);
    mock.sessionHooks.get('experimental.idle')[0]({ sessionID: 'ses_summary' });
    await flushMicrotasks(40);
    const step = { sessionID: 'ses_summary', first: true, messages: [] };
    await mock.sessionHooks.get('experimental.step')[0](step);
    const [card] = step.messages;
    expect(mock.syntheticNotices).toEqual([]);
    expect(card.metadata.hookNotice.status).toBe('error');
    expect(card.metadata.hookNotice).not.toHaveProperty('warning');
    expect(card.metadata.hookNotice.outcomes.map((outcome) => outcome.notice)).toEqual([
      usage, { version: 1, component: 'hindsight', code: 'usage', recall: 'start', docs: 'updated', memory: 'retained' },
      undefined, undefined, undefined,
    ]);
    expect(JSON.stringify(card)).not.toContain('private');
  });

  it('archives model failures and warnings once on a natural step without queuing another request', async () => {
    configureCallback();
    const mock = createMockContext();
    await (await loadPlugin()).setup(mock.ctx);
    const sessionID = 's';
    vi.stubGlobal('fetch', async (_url, init) => {
      if (JSON.parse(init.body).event === 'ModelRequest') throw new Error('offline');
      return Response.json({ outcomes: [hookOutcome({ warning: true, reason: 'private details' })] });
    });
    for (const hook of ['model.request', 'experimental.model.resolve']) {
      await mock.sessionHooks.get(hook)[0]({ sessionID });
    }
    await flushMicrotasks(16);
    expect(mock.syntheticNotices).toEqual([]);
    const step = async id => {
      const messages = [];
      await mock.sessionHooks.get('experimental.step')[0]({ sessionID: id, first: false, messages });
      return messages;
    };
    expect(await step('other')).toEqual([]);
    const messages = await step(sessionID);
    expect(messages.map(m => m.metadata.hookNotice)).toMatchObject([
      { event: 'ModelRequest', failure: 'unavailable' }, { event: 'ModelResolve', warning: true },
    ]);
    expect(JSON.stringify(messages)).not.toContain('private details');
    expect(await step(sessionID)).toEqual([]);
  });

  it('keeps PreToolUse, PostToolUse, ModelRequest and ModelResolve successes hidden', async () => {
    configureCallback();
    const fetchMock = stubFetch(() => ({ ran: 1, outcomes: [hookOutcome()] }));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const tool = {
      tool: 'bash', sessionID: 'ses_hidden', agent: 'build', messageID: 'm1', id: 'call_hidden', codemode: false,
      input: { command: 'ls' },
    };
    await mock.toolHooks.get('execute.before')[0](tool);
    mock.toolHooks.get('execute.after')[0]({
      ...tool, status: 'completed', result: { content: [{ type: 'text', text: 'ok' }] },
    });
    mock.sessionHooks.get('model.request')[0]({
      sessionID: 'ses_hidden', agent: 'build', kind: 'primary', model: { providerID: 'anthropic', id: 'claude' },
    });
    mock.sessionHooks.get('experimental.model.resolve')[0]({
      sessionID: 'ses_hidden', agent: 'build', kind: 'primary', model: { providerID: 'anthropic', id: 'claude' },
    });

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    await flushMicrotasks(12);
    expect(mock.syntheticNotices).toEqual([]);
  });

  it('shows a warning without model context and keeps a later guard more severe', async () => {
    configureCallback();
    const warning = hookOutcome({ hookId: 'h-warning', hookName: 'Optional memory', status: 'error', warning: true, exitCode: 0, reason: 'optional dependency failed' });
    let answer = { ran: 1, outcomes: [warning] };
    stubFetch(() => answer);
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    const prompt = { sessionID: 'ses_optional', messageID: 'msg_warning', prompt: { text: 'unchanged' }, delivery: 'steer' };
    await mock.sessionHooks.get('prompt')[0](prompt);
    expect(prompt.prompt.text).toBe('unchanged');
    const notice = mock.syntheticNotices[0];
    expect(notice).toMatchObject({ description: 'Hook warning: UserPromptSubmit', resume: false, metadata: { hookNotice: { event: 'UserPromptSubmit', status: 'error', warning: true, outcomes: [{ hookId: 'h-warning', warning: true }] } } });
    const message = { role: 'user', content: [{ type: 'text', text: 'unchanged' }] };
    const context = { sessionID: 'ses_optional', messages: [{ role: 'system', content: [{ type: 'text', text: notice.text }], metadata: notice.metadata }, message] };
    await mock.sessionHooks.get('context')[0](context);
    expect(context.messages).toEqual([message]);
    answer = { ran: 2, blocked: { reason: 'guard denied' }, outcomes: [warning, hookOutcome({ hookId: 'h-guard', hookName: 'Guard', status: 'blocked', reason: 'guard denied' })] };
    await expect(mock.sessionHooks.get('prompt')[0]({ ...prompt, messageID: 'msg_guard' })).rejects.toThrow('guard denied');
    expect(mock.syntheticNotices[1].metadata.hookNotice).not.toHaveProperty('warning');
    expect(mock.syntheticNotices[1].metadata.hookNotice.status).toBe('blocked');
  });

  it('writes red synthetic notices for blocked and error outcomes with sanitized details', async () => {
    configureCallback();
    let answer = {
      ran: 1,
      blocked: { reason: 'blocked prompt' },
      outcomes: [
        hookOutcome({
          hookId: 'h-block', hookName: 'Prompt guard', scope: 'user', status: 'blocked', exitCode: 2,
          reason: 'blocked prompt', stdout: 'do not leak', command: 'secret-command',
        }),
        null,
      ],
    };
    stubFetch(() => answer);
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    await expect(mock.sessionHooks.get('prompt')[0]({
      sessionID: 'ses_red', messageID: 'msg_blocked', prompt: { text: 'blocked' }, delivery: 'steer',
    })).rejects.toThrow('blocked prompt');
    expect(mock.syntheticNotices).toHaveLength(1);
    const blockedNotice = mock.syntheticNotices[0];
    expect(blockedNotice).toMatchObject({
      sessionID: 'ses_red',
      resume: false,
      description: 'Hook blocked: UserPromptSubmit',
      metadata: {
        source: 'openchamber-hooks',
        hookNotice: {
          event: 'UserPromptSubmit',
          status: 'blocked',
          outcomes: [{
            hookId: 'h-block', hookName: 'Prompt guard', scope: 'user', status: 'blocked',
            exitCode: 2,
          }],
        },
      },
    });
    expect(blockedNotice.metadata.hookNotice.outcomes[0]).not.toHaveProperty('stdout');
    expect(blockedNotice.metadata.hookNotice.outcomes[0]).not.toHaveProperty('command');
    expect(JSON.stringify(blockedNotice)).not.toContain('blocked prompt');
    expect(blockedNotice.text).not.toContain('do not leak');

    answer = {
      ran: 1,
      outcomes: [hookOutcome({
        hookId: 'h-timeout', hookName: 'Slow hook', scope: 'project', status: 'error', exitCode: undefined,
        timedOut: true, reason: 'Hook timed out after 500ms',
      })],
    };
    const tool = {
      tool: 'bash', sessionID: 'ses_red', agent: 'build', messageID: 'msg_tool', id: 'call_timeout', codemode: false,
      input: { command: 'ls' },
    };
    await mock.toolHooks.get('execute.before')[0](tool);
    expect(mock.syntheticNotices).toHaveLength(2);
    const timeoutNotice = mock.syntheticNotices[1];
    expect(timeoutNotice).toMatchObject({
      description: 'Hook failed: PreToolUse',
      metadata: {
        hookNotice: {
          event: 'PreToolUse',
          status: 'error',
          outcomes: [{
            hookId: 'h-timeout', hookName: 'Slow hook', scope: 'project', status: 'error',
            timedOut: true,
          }],
        },
      },
    });
    expect(timeoutNotice.metadata.hookNotice.outcomes[0]).not.toHaveProperty('exitCode');
    expect(timeoutNotice.text).toBe(timeoutNotice.description);

    answer = {
      ran: 1,
      outcomes: [hookOutcome({
        hookId: 'h-spawn', hookName: 'Spawn hook', scope: 'user', status: 'error', exitCode: undefined,
        reason: 'Hook command could not be started',
      })],
    };
    mock.toolHooks.get('execute.after')[0]({
      ...tool, status: 'completed', result: { content: [{ type: 'text', text: 'ok' }] },
    });
    await vi.waitFor(() => expect(mock.syntheticNotices).toHaveLength(3));
    const spawnNotice = mock.syntheticNotices[2];
    expect(spawnNotice.description).toBe('Hook failed: PostToolUse');
    expect(spawnNotice.metadata.hookNotice.outcomes[0].failure).toBe('launch');
  });

  it('writes red synthetic notices for permission denials and fail-closed callback failures', async () => {
    configureCallback();
    let mode = 'deny';
    stubFetch((body) => {
      if (mode === 'deny' && body.event === 'PermissionRequest') {
        return {
          ran: 1,
          effect: 'deny',
          message: 'denied by policy',
          outcomes: [hookOutcome({ hookId: 'h-perm', hookName: 'Permission guard', scope: 'user' })],
        };
      }
      return {};
    });
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    const permission = { sessionID: 'ses_perm', agent: 'build', action: 'bash', resources: ['ls'], effect: 'ask' };
    await mock.permissionHooks[0](permission);
    expect(permission).toMatchObject({ effect: 'deny', message: 'denied by policy' });
    expect(mock.syntheticNotices).toHaveLength(1);
    const deniedNotice = mock.syntheticNotices[0];
    expect(deniedNotice).toMatchObject({
      description: 'Hook blocked: PermissionRequest',
      metadata: {
        hookNotice: {
          event: 'PermissionRequest',
          status: 'blocked',
          outcomes: [hookOutcome({ hookId: 'h-perm', hookName: 'Permission guard', scope: 'user' })],
        },
      },
    });
    expect(deniedNotice.metadata.hookNotice.effect).toBe('deny');
    expect(JSON.stringify(deniedNotice)).not.toContain('denied by policy');

    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    mock.sessionHooks.get('experimental.idle')[0]({ sessionID: 'ses_perm', background: [] });
    await flushMicrotasks(16);
    expect(mock.syntheticNotices).toHaveLength(1);
    const next = { sessionID: 'ses_perm', first: true, messages: [] };
    await mock.sessionHooks.get('experimental.step')[0](next);
    const httpNotice = next.messages[0];
    expect(httpNotice).toMatchObject({
      description: 'Hook failed: Stop',
      metadata: { hookNotice: { event: 'Stop', status: 'error', outcomes: [] } },
    });
    expect(httpNotice.metadata.hookNotice.failure).toBe('unavailable');

    vi.stubGlobal('fetch', vi.fn(async () => {
      throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    }));
    await expect(mock.sessionHooks.get('prompt')[0]({
      sessionID: 'ses_perm', messageID: 'msg_fail', prompt: { text: 'fail' }, delivery: 'steer',
    })).rejects.toThrow(/timed out/);
    await vi.waitFor(() => expect(mock.syntheticNotices).toHaveLength(2));
    const timeoutNotice = mock.syntheticNotices[1];
    expect(timeoutNotice).toMatchObject({
      description: 'Hook failed: UserPromptSubmit',
      metadata: { hookNotice: { event: 'UserPromptSubmit', status: 'error', outcomes: [] } },
    });
    expect(timeoutNotice.metadata.hookNotice.failure).toBe('timeout');
    mode = 'allow';
  });

  it('treats missing or malformed callback outcomes as an empty list', async () => {
    configureCallback();
    stubFetch(() => ({ ran: 2, outcomes: 'invalid' }));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    await mock.sessionHooks.get('prompt')[0]({
      sessionID: 'ses_fallback', messageID: 'msg_fallback', prompt: { text: 'hello' }, delivery: 'steer',
    });
    expect(mock.syntheticNotices).toHaveLength(1);
    expect(mock.syntheticNotices[0]).toMatchObject({
      description: 'Hook completed: UserPromptSubmit',
      metadata: { hookNotice: { event: 'UserPromptSubmit', status: 'ok', outcomes: [] } },
    });
    expect(mock.syntheticNotices[0].text).toBe('Hook completed: UserPromptSubmit');
  });

  it('does not fail hook handling when synthetic notices are unavailable or rejected', async () => {
    configureCallback();
    stubFetch((body) => (body.event === 'UserPromptSubmit' ? { blocked: { reason: 'blocked prompt' } } : {}));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);

    mock.ctx.session.synthetic = undefined;
    await expect(mock.sessionHooks.get('prompt')[0]({
      sessionID: 'ses_no_synthetic', messageID: 'msg_no_synthetic', prompt: { text: 'hello' }, delivery: 'steer',
    })).rejects.toThrow('blocked prompt');

    const attempted = [];
    mock.ctx.session.synthetic = async (notice) => {
      attempted.push(notice);
      throw new Error('synthetic unavailable');
    };
    await expect(mock.sessionHooks.get('prompt')[0]({
      sessionID: 'ses_no_synthetic', messageID: 'msg_reject_synthetic', prompt: { text: 'hello' }, delivery: 'steer',
    })).rejects.toThrow('blocked prompt');
    expect(attempted).toHaveLength(1);
    expect(attempted[0].metadata.hookNotice.status).toBe('blocked');
  });

  it('keeps hook notices out of context, compaction and generate messages while preserving SessionStart context', async () => {
    configureCallback();
    stubFetch((body) => (body.event === 'UserPromptSubmit' ? { additionalContext: 'policy context' } : {}));
    const plugin = await loadPlugin();
    const mock = createMockContext();
    await plugin.setup(mock.ctx);
    expect(mock.sessionHooks.get('generate')).toHaveLength(1);

    const hookNotice = {
      role: 'user',
      content: [{ type: 'text', text: 'Hook failed' }],
      metadata: { source: 'openchamber-hooks', hookNotice: { event: 'Stop', status: 'error', outcomes: [] } },
    };
    const startContext = {
      role: 'user',
      content: [{ type: 'text', text: 'session policy' }],
      metadata: { source: 'openchamber-hooks', hook_event: 'SessionStart' },
    };
    const other = { role: 'user', content: [{ type: 'text', text: 'hello' }] };

    const generateEvent = { sessionID: 'ses_filter', messages: [hookNotice, startContext, other] };
    mock.sessionHooks.get('generate')[0](generateEvent);
    expect(generateEvent.messages).toEqual([startContext, other]);
    const malformed = { ...hookNotice, metadata: { source: 'openchamber-hooks' } };
    const titleEvent = { sessionID: 'ses_filter', messages: [hookNotice, malformed, other] };
    mock.sessionHooks.get('title')[0](titleEvent);
    expect(titleEvent.messages).toEqual([other]);

    const compactionEvent = {
      sessionID: 'ses_filter', agent: 'build', model: { providerID: 'anthropic', id: 'claude' }, messages: [hookNotice, other],
    };
    mock.sessionHooks.get('compaction')[0](compactionEvent);
    expect(compactionEvent.messages).toEqual([other]);

    const contextWithoutPending = { sessionID: 'ses_filter_plain', messages: [hookNotice, startContext, other] };
    await mock.sessionHooks.get('context')[0](contextWithoutPending);
    expect(contextWithoutPending.messages).toEqual([startContext, other]);

    await mock.sessionHooks.get('prompt')[0]({
      sessionID: 'ses_filter', messageID: 'msg_filter', prompt: { text: 'hello' }, delivery: 'steer',
    });
    mock.setSessionContext('ses_filter', [{ id: 'msg_filter', type: 'user', text: 'hello' }]);
    const draft = { sessionID: 'ses_filter', messages: [other, hookNotice] };
    await mock.sessionHooks.get('context')[0](draft);
    expect(draft.messages).toEqual([{
      role: 'user',
      content: [{ type: 'text', text: 'hello' }, { type: 'text', text: 'policy context' }],
    }]);
  });
});
