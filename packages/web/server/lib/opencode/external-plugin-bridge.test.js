import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  EXTERNAL_BRIDGE_FILE_NAME,
  collectSkillEntriesFromRoots,
  createExternalPluginBridgeRuntime,
  isBridgePluginLoaded,
  registerExternalPluginBridgeRoutes,
} from './external-plugin-bridge.js';
import { readProcessInstance } from '../scheduled-tasks/process-instance.js';
import { materializeHooksPlugin } from '../hooks/plugin.js';
import { CONFIG_READ_ONLY } from './config-files.js';
import { canonicalPluginPath } from './plugin-paths.js';

const tempDirs = [];
let savedAgentToolUrl;

const createTempDir = async (prefix) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

beforeEach(() => {
  savedAgentToolUrl = process.env.OPENCHAMBER_AGENT_TOOL_URL;
  delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
});

afterEach(async () => {
  if (savedAgentToolUrl === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
  else process.env.OPENCHAMBER_AGENT_TOOL_URL = savedAgentToolUrl;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

const createMockPluginContext = (initialTools = []) => {
  const toolTransforms = new Set();
  const agentTransforms = new Set();
  let retryHook = null;
  let promptHook = null;
  const requestHooks = {};
  let titleHook = null;
  let toolReloads = 0;
  let agentReloads = 0;
  let sessionPermissions = [];
  let sessionParentID;
  let sessionMetadata;
  let sessionContextMessages = [];
  let permissionHooks = [];

  const runToolTransform = () => {
    const added = {};
    const removed = [];
    const namespaces = [];
    const tools = initialTools.map((tool) => ({ ...tool }));
    const editor = {
      list: () => tools,
      get: (id) => tools.find((tool) => tool.id === id),
      update: (id, fn) => fn(tools.find((tool) => tool.id === id)),
      namespace: (ns) => namespaces.push(ns),
      add: (tool) => { added[tool.name] = tool; },
      remove: (id) => { removed.push(id); },
    };
    for (const transform of toolTransforms) transform(editor);
    return { added, removed, namespaces, tools };
  };

  const runAgentTransform = (originalSystem = 'Original OpenCode title prompt') => {
    const titleAgent = { id: 'title', system: originalSystem };
    const editor = {
      get: (id) => (id === 'title' ? titleAgent : undefined),
      update: (id, fn) => {
        if (id === 'title') fn(titleAgent);
      },
    };
    for (const transform of agentTransforms) transform(editor);
    return titleAgent.system;
  };

  const ctx = {
    tool: {
      // OpenCode refreshes the tool list when a registration is disposed, as reload() does.
      transform: async (fn) => { toolTransforms.add(fn); return { dispose: () => { if (toolTransforms.delete(fn)) toolReloads += 1; } }; },
      reload: async () => { toolReloads += 1; },
    },
    agent: {
      transform: async (fn) => { agentTransforms.add(fn); },
      reload: async () => { agentReloads += 1; },
    },
    session: {
      hook: async (name, fn) => {
        if (name === 'retry') retryHook = fn;
        if (name === 'prompt') promptHook = fn;
        (requestHooks[name] ??= []).push(fn);
        if (name === 'title') titleHook = fn;
      },
      get: async () => {
        const session = { permissions: sessionPermissions, metadata: sessionMetadata };
        if (sessionParentID) session.parentID = sessionParentID;
        return session;
      },
      context: async () => sessionContextMessages,
    },
    permission: {
      hook: async (name, fn) => { if (name === 'evaluate') permissionHooks.push(fn); },
    },
    event: {
      subscribe: () => (async function* () {})(),
    },
    provider: { get: async () => ({ data: {} }) },
    // big-pickle is free on Zen without a -free suffix.
    model: {
      list: async () => ({
        data: [{ providerID: 'opencode', id: 'big-pickle', cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }] }],
      }),
    },
    integration: {
      get: async () => ({ data: { connections: [] } }),
      connection: { active: async () => undefined },
    },
  };

  return {
    ctx,
    runToolTransform,
    runAgentTransform,
    getRetryHook: () => retryHook,
    getPromptHook: () => promptHook,
    getRequestHook: (name) => async (draft) => { for (const hook of requestHooks[name] ?? []) await hook(draft); },
    runTitleHook: async (system, model = { providerID: 'opencode', id: 'big-pickle' }) => {
      const draft = {
        sessionID: 'ses_1',
        model,
        system: [{ type: 'text', text: system }],
        messages: [{ role: 'user', content: [{ type: 'text', text: '<message>\nExplain what an API endpoint is.\n</message>' }] }],
        options: {},
      };
      await titleHook(draft);
      return draft;
    },
    setSessionPermissions: (rules) => { sessionPermissions = rules; },
    setSessionParentID: (id) => { sessionParentID = id; },
    setSessionMetadata: (metadata) => { sessionMetadata = metadata; },
    setSessionContextMessages: (messages) => { sessionContextMessages = messages; },
    getPermissionHook: () => async (event) => {
      for (const hook of permissionHooks) await hook(event);
    },
    getReloadCounts: () => ({ toolReloads, agentReloads }),
  };
};

describe('external-plugin-bridge', () => {
  it('stays dormant when closed, activates tools and hides builtins when running, and restores on close', async () => {
    const dataDir = await createTempDir('oc-ext-bridge-');
    let settings = {
      agentControlToolEnabled: true,
      agentScheduleToolEnabled: true,
      agentWebToolEnabled: true,
      agentRenderToolEnabled: true,
      agentSecretToolEnabled: true,
      agentImageToolEnabled: true,
      agentKnowledgeToolEnabled: false,
      agentMemoryToolEnabled: false,
      agentNotifyToolEnabled: false,
      agentUsageToolEnabled: false,
      agentTerminalToolEnabled: false,
      agentWorkflowToolEnabled: false,
    };
    let externalLocal = true;

    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => settings,
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'bridge-secret-token' }),
      isExternalLocal: () => externalLocal,
    });

    const pluginDir = await runtime.materializePlugin();
    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    const builtinTools = [
      { id: 'browser_open', options: { namespace: 'browser' } },
      { id: 'browser_tab_click', options: { namespace: 'browser.tab' } },
      { id: 'opencode_worktree_create', options: { namespace: 'opencode' } },
      { id: 'opencode_models', options: { namespace: 'opencode' } },
      { id: 'experimental_image_generate', options: {} },
      { id: 'generate_image', options: {} },
      { id: 'automation_create', options: {} },
    ];
    const mock = createMockPluginContext(builtinTools);
    const cleanup = await mod.default.setup(mock.ctx);

    try {
      // 1. Bridge file absent -> completely dormant.
      const before = mock.runToolTransform();
      expect(Object.keys(before.added)).toEqual([]);
      expect(before.removed).toEqual([]);
      expect(mock.runAgentTransform('Native title')).toBe('Native title');

      // 2. OpenChamber writes bridge file -> tools appear, builtins hidden, title prompt active.
      const syncResult = await runtime.syncBridge();
      expect(syncResult).toEqual({ active: true });
      expect(runtime.isActive()).toBe(true);

      await vi.waitFor(() => {
        expect(mock.getReloadCounts().toolReloads).toBeGreaterThanOrEqual(1);
        expect(mock.getReloadCounts().agentReloads).toBeGreaterThanOrEqual(1);
      });

      const active = mock.runToolTransform();
      expect(active.added).toHaveProperty('openchamber');
      expect(active.added).toHaveProperty('openchamber_schedule');
      expect(active.added).toHaveProperty('openchamber_web');
      expect(active.added).toHaveProperty('openchamber_render');
      expect(active.added).toHaveProperty('openchamber_secret');
      expect(active.added).toHaveProperty('openchamber_image');
      expect(active.added).not.toHaveProperty('openchamber_knowledge');
      expect(active.removed).toContain('browser_open');
      expect(active.removed).toContain('browser_tab_click');
      expect(active.removed).toContain('opencode_worktree_create');
      expect(active.removed).toContain('opencode_models');
      expect(active.removed).toContain('experimental_image_generate');
      expect(active.removed).toContain('generate_image');
      expect(active.removed).toContain('automation_create');
      const styledTitleSystem = mock.runAgentTransform('Native title');
      expect(styledTitleSystem).not.toBe('Native title');
      // A free Zen model without the -free suffix keeps the native prompt and gets the style in its input.
      const bigPickleDraft = await mock.runTitleHook(styledTitleSystem);
      expect(bigPickleDraft.system[0].text).toBe('Native title');
      expect(bigPickleDraft.messages.at(-1).content.at(-1).text).toBe(styledTitleSystem);

      // 3. Settings change disables image tool -> reload fires and image builtin is no longer removed.
      const reloadsBeforeToggle = mock.getReloadCounts().toolReloads;
      settings = { ...settings, agentImageToolEnabled: false };
      await runtime.syncBridge();
      await vi.waitFor(() => {
        expect(mock.getReloadCounts().toolReloads).toBeGreaterThan(reloadsBeforeToggle);
      });
      const afterToggle = mock.runToolTransform();
      expect(afterToggle.added).toHaveProperty('openchamber');
      expect(afterToggle.added).not.toHaveProperty('openchamber_image');
      expect(afterToggle.removed).not.toContain('experimental_image_generate');

      // 4. Managed OpenCode child env suppresses external plugin even while bridge file exists.
      const savedUrl = process.env.OPENCHAMBER_AGENT_TOOL_URL;
      process.env.OPENCHAMBER_AGENT_TOOL_URL = 'http://127.0.0.1:9999/api/openchamber/agent-tool';
      try {
        const suppressed = mock.runToolTransform();
        expect(Object.keys(suppressed.added)).toEqual([]);
        expect(suppressed.removed).toEqual([]);
      } finally {
        if (savedUrl === undefined) delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
        else process.env.OPENCHAMBER_AGENT_TOOL_URL = savedUrl;
      }

      // 5. OpenChamber closes -> cleanup removes bridge file, watcher reloads, builtins return.
      const reloadsBeforeClose = mock.getReloadCounts();
      await runtime.cleanupBridge();
      await vi.waitFor(() => {
        expect(mock.getReloadCounts().toolReloads).toBeGreaterThan(reloadsBeforeClose.toolReloads);
        expect(mock.getReloadCounts().agentReloads).toBeGreaterThan(reloadsBeforeClose.agentReloads);
      });
      const afterClose = mock.runToolTransform();
      expect(Object.keys(afterClose.added)).toEqual([]);
      expect(afterClose.removed).toEqual([]);
      expect(mock.runAgentTransform('Native title')).toBe('Native title');
      const closedDraft = await mock.runTitleHook(styledTitleSystem);
      expect(closedDraft.system[0].text).toBe(styledTitleSystem);
      expect(closedDraft.messages.at(-1).content).toHaveLength(1);
    } finally {
      await cleanup?.();
    }
  });

  it('never releases an external tool on a form reply after its bridge disconnects', async () => {
    const dataDir = await createTempDir('oc-ext-consent-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({}),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'fixture' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    await runtime.syncBridge();
    const mod = await import(path.join(pluginDir, 'index.js'));
    const { ctx } = createMockPluginContext();
    ctx.location = { directory: dataDir };
    const before = [];
    ctx.tool.hook = async (name, handler) => { if (name === 'execute.before') before.push(handler); };
    const execute = async (event) => { for (const handler of before) await handler(event); };
    const cancel = vi.fn();
    let count = 0;
    ctx.session.form = {
      create: async ({ sessionID }) => ({ sessionID, id: 'form-' + ++count }),
      get: async ({ sessionID, formID }) => {
        if (count === 2) await runtime.cleanupBridge();
        return { sessionID, id: formID, state: { status: 'answered', answer: { approval: 'onaylıyorum' } } };
      },
      cancel,
    };
    const cleanup = await mod.default.setup(ctx);
    const callback = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      if (!String(url).endsWith('/api/openchamber/hooks/event')) return new Response(null, { status: 404 });
      return Response.json({ blocked: { requiresApproval: true, reason: 'needs approval' }, updatedInput: { pattern: 'reviewed' } });
    });
    try {
      const first = { sessionID: 's', id: 't1', tool: 'glob', input: { pattern: 'original' } };
      await execute(first);
      expect(first.input.pattern).toBe('reviewed');
      const second = { ...first, id: 't2', input: { pattern: 'original' } };
      await expect(execute(second)).rejects.toThrow('needs approval');
      expect(second.input.pattern).toBe('original');
      expect(cancel).toHaveBeenCalledWith({ sessionID: 's', formID: 'form-2' });
    } finally {
      callback.mockRestore();
      await cleanup?.();
      await runtime.cleanupBridge();
    }
  });

  it('asks for shell descriptions only while connected, and always lets an unreadable one through as a plain call', async () => {
    const dataDir = await createTempDir('oc-ext-shell-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({}),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'bridge-secret-token' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    const inputOf = (fields) => ({ fields, mapFields: (fn) => inputOf(fn(fields)) });
    const text = { annotate: (note) => note };
    const mock = createMockPluginContext([{ id: 'shell', options: {}, input: inputOf({ command: text, workdir: text }) }]);
    let beforeExecute;
    mock.ctx.tool.hook = async (name, fn) => { if (name === 'execute.before') beforeExecute = fn; };
    const shellFields = () => Object.keys(mock.runToolTransform().tools.find((tool) => tool.id === 'shell').input.fields);
    const cleanup = await mod.default.setup(mock.ctx);

    try {
      expect(shellFields()).toEqual(['command', 'workdir']);
      await runtime.syncBridge();
      await vi.waitFor(() => expect(shellFields()).toEqual(['command', 'workdir', 'description']));
      await runtime.cleanupBridge();
      await vi.waitFor(() => expect(shellFields()).toEqual(['command', 'workdir']));

      const event = { tool: 'shell', input: { command: 'ls', description: null } };
      await beforeExecute(event);
      expect(event.input).toEqual({ command: 'ls' });
    } finally {
      await cleanup?.();
    }
  });

  it('ignores a stale bridge file whose pid is dead', async () => {
    const dataDir = await createTempDir('oc-ext-dead-pid-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      pid: 99999999,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    await runtime.syncBridge();
    const raw = await fs.readFile(path.join(dataDir, EXTERNAL_BRIDGE_FILE_NAME), 'utf8');
    expect(JSON.parse(raw).pid).toBe(99999999);

    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    const mock = createMockPluginContext([{ id: 'browser_open', options: { namespace: 'browser' } }]);
    const cleanup = await mod.default.setup(mock.ctx);
    try {
      const result = mock.runToolTransform();
      expect(Object.keys(result.added)).toEqual([]);
      expect(result.removed).toEqual([]);
    } finally {
      await cleanup?.();
    }
  });

  it('keeps plugin timestamps across restarts and repairs only the changed file', async () => {
    const dataDir = await createTempDir('oc-ext-restart-');
    const createRuntime = () => createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({}),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await createRuntime().materializePlugin();
    const manifest = path.join(pluginDir, 'package.json');
    const entry = path.join(pluginDir, 'index.js');
    const source = await fs.readFile(entry, 'utf8');
    await fs.utimes(manifest, 1, 1);
    await fs.utimes(entry, 1, 1);

    await createRuntime().syncBridge();
    expect((await fs.stat(manifest)).mtimeMs).toBe(1000);
    expect((await fs.stat(entry)).mtimeMs).toBe(1000);

    await fs.writeFile(entry, 'stale');
    await createRuntime().syncBridge();
    expect(await fs.readFile(entry, 'utf8')).toBe(source);
    expect((await fs.stat(manifest)).mtimeMs).toBe(1000);
  });

  it('replaces a stale bridge and gives the plugin its tools while the skills are still being collected', async () => {
    const dataDir = await createTempDir('oc-ext-early-write-');
    const bridgePath = path.join(dataDir, EXTERNAL_BRIDGE_FILE_NAME);
    const readBridgeFile = async () => JSON.parse(await fs.readFile(bridgePath, 'utf8'));
    const skill = (id) => ({ id, name: id, path: `/skills/${id}.md`, content: `# ${id}` });
    // This pid, held earlier by another process: nothing it advertised is ours.
    await fs.writeFile(bridgePath, JSON.stringify({
      version: 1, pid: process.pid, instance: 'linux:00000000-0000-0000-0000-000000000000:1',
      url: 'http://127.0.0.1:1/old', token: 'old-token', tools: { control: true },
      skills: [skill('former-owner')], commands: [{ name: 'former', description: 'former', template: 'former' }],
    }));
    let collection = Promise.withResolvers();
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'live-token' }),
      isExternalLocal: () => true,
      collectSkillsAndCommands: () => collection.promise,
    });
    const pluginDir = await runtime.materializePlugin();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    const mock = createMockPluginContext();
    const cleanup = await mod.default.setup(mock.ctx);
    try {
      expect(mock.runToolTransform().added).toEqual({});

      const first = runtime.syncBridge();
      await vi.waitFor(() => expect(mock.runToolTransform().added).toHaveProperty('openchamber'));
      await vi.waitFor(() => expect(runtime.readActiveToken()).toBe('live-token'));
      expect(runtime.isActive()).toBe(true);
      expect(await readBridgeFile()).toMatchObject({ token: 'live-token', skills: [], commands: [] });
      collection.resolve({ skills: [skill('first')], commands: [] });
      await first;
      expect((await readBridgeFile()).skills).toEqual([skill('first')]);

      // A later sync keeps what this process advertised until the new set is in.
      collection = Promise.withResolvers();
      await fs.rm(bridgePath);
      const second = runtime.syncBridge();
      await vi.waitFor(async () => expect((await readBridgeFile()).skills).toEqual([skill('first')]));
      collection.resolve({ skills: [skill('second')], commands: [] });
      await second;
      expect((await readBridgeFile()).skills).toEqual([skill('second')]);
    } finally {
      await cleanup?.();
      warn.mockRestore();
    }
  });

  it('stays active on the published connection when writing the collected skills fails', async () => {
    const dataDir = await createTempDir('oc-ext-second-write-');
    const bridgePath = path.join(dataDir, EXTERNAL_BRIDGE_FILE_NAME);
    let bridgeWrites = 0;
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: {
        ...fs,
        rename: async (from, to) => {
          if (to === bridgePath && (bridgeWrites += 1) === 2) throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
          await fs.rename(from, to);
        },
      },
      path,
      dataDir,
      readSettings: () => ({}),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'live-token' }),
      isExternalLocal: () => true,
      collectSkillsAndCommands: async () => ({ skills: [{ id: 's', name: 's', path: '/s.md', content: 's' }], commands: [] }),
    });

    await expect(runtime.syncBridge()).rejects.toThrow('no space left');
    expect(JSON.parse(await fs.readFile(bridgePath, 'utf8'))).toMatchObject({ token: 'live-token', skills: [] });
    expect(runtime.isActive()).toBe(true);
    expect(runtime.readActiveToken()).toBe('live-token');
  });

  it('says why it is dormant at setup, and stays silent when the dormancy is deliberate', async () => {
    const dataDir = await createTempDir('oc-ext-dormant-warn-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      pid: 99999999,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    await runtime.syncBridge();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
      const mock = createMockPluginContext([]);
      const cleanup = await mod.default.setup(mock.ctx);
      try {
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('plugin dormant at setup'));
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('dead pid'));
      } finally {
        await cleanup?.();
      }
      warn.mockClear();
      process.env.OPENCHAMBER_AGENT_TOOL_URL = 'http://127.0.0.1:1/agent-tool';
      const deliberate = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now() + 1}`);
      const deliberateMock = createMockPluginContext([]);
      const deliberateCleanup = await deliberate.default.setup(deliberateMock.ctx);
      try {
        expect(warn).not.toHaveBeenCalled();
      } finally {
        await deliberateCleanup?.();
      }
    } finally {
      warn.mockRestore();
      delete process.env.OPENCHAMBER_AGENT_TOOL_URL;
    }
  });

  it('proves to the OpenChamber holding its token, and only to it, that it is loaded in a location', async () => {
    const dataDir = await createTempDir('oc-ext-proof-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'bridge-secret-token' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    const mock = createMockPluginContext();
    const registered = new Map();
    mock.ctx.rpc = { register: async (definition, handlers) => { registered.set(definition.id, handlers); } };
    const cleanup = await mod.default.setup(mock.ctx);

    // OpenCode's answers as the client throws them: an RpcError carries its type.
    const location = (handlersById) => ({
      plugin: { list: async () => ({ data: [{ id: 'opencode.agent' }] }) },
      rpc: {
        call: async ({ rpcID, method, input }) => {
          const handler = handlersById.get(rpcID)?.[method];
          if (!handler) throw Object.assign(new Error('RPC is unavailable'), { type: 'rpc.unavailable' });
          return { output: await handler(input) };
        },
      },
    });

    try {
      expect(await isBridgePluginLoaded(location(registered), 'bridge-secret-token')).toBe(false);

      await runtime.syncBridge();
      expect(runtime.readActiveToken()).toBe('bridge-secret-token');
      expect(await isBridgePluginLoaded(location(registered), 'bridge-secret-token')).toBe(true);
      expect(await isBridgePluginLoaded(location(registered), 'another-openchamber-token')).toBe(false);
      expect(await isBridgePluginLoaded(location(new Map()), 'bridge-secret-token')).toBe(false);

      // Mid-reload: OpenCode lists the plugin before its setup registered the RPC again.
      const reloading = { ...location(new Map()), plugin: { list: async () => ({ data: [{ id: 'opencode.agent' }, { id: 'openchamber' }] }) } };
      expect(await isBridgePluginLoaded(reloading, 'bridge-secret-token')).toBe(null);

      const unreachable = { ...location(registered), rpc: { call: async () => { throw new TypeError('fetch failed'); } } };
      expect(await isBridgePluginLoaded(unreachable, 'bridge-secret-token')).toBe(null);
    } finally {
      await cleanup?.();
      await runtime.cleanupBridge();
    }
  });

  it('serves GET, POST, and DELETE routes for registering and removing the plugin in global config', async () => {
    const dataDir = await createTempDir('oc-ext-routes-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });

    const globalTargets = new Set();
    const askedDirectories = [];
    const app = express();
    registerExternalPluginBridgeRoutes(app, {
      getBridge: () => runtime,
      getDelivery: () => 'none',
      isLoadedIn: async (directory) => { askedDirectories.push(directory); return false; },
      readGlobalEntries: () => ({ path: '/tmp/opencode.json', targets: [...globalTargets].map(canonicalPluginPath) }),
      addGlobalEntry: (dir) => {
        const added = !globalTargets.has(dir);
        globalTargets.add(dir);
        return { path: '/tmp/opencode.json', added };
      },
      removeGlobalEntry: (dir) => {
        const removed = globalTargets.delete(dir);
        return { path: '/tmp/opencode.json', removed };
      },
    });

    const initial = await request(app).get('/api/config/external-opencode-plugin').expect(200);
    expect(initial.body).toEqual({
      delivery: 'none',
      pluginPath: runtime.pluginDirectory,
      globalConfigPath: '/tmp/opencode.json',
      inGlobalConfig: false,
      bridgeActive: false,
      loadedInDirectory: null,
    });

    const added = await request(app).post('/api/config/external-opencode-plugin/global-config').expect(200);
    expect(added.body).toEqual({
      path: '/tmp/opencode.json',
      added: true,
      pluginPath: runtime.pluginDirectory,
    });

    const afterAdd = await request(app).get('/api/config/external-opencode-plugin').expect(200);
    expect(afterAdd.body.bridgeActive).toBe(true);
    expect(afterAdd.body.loadedInDirectory).toBe(null);
    const inProject = await request(app).get('/api/config/external-opencode-plugin').query({ directory: '/work/app' }).expect(200);
    expect(inProject.body.loadedInDirectory).toBe(false);
    expect(askedDirectories).toEqual(['/work/app']);

    const removed = await request(app).delete('/api/config/external-opencode-plugin/global-config').expect(200);
    expect(removed.body).toEqual({
      path: '/tmp/opencode.json',
      removed: true,
    });
  });

  it('asks the plugin in the project when the global config does not list it, and names a read-only global config', async () => {
    const dataDir = await createTempDir('oc-ext-plugins-dir-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    await runtime.syncBridge();
    const app = express();
    registerExternalPluginBridgeRoutes(app, {
      getBridge: () => runtime,
      getDelivery: () => 'none',
      isLoadedIn: async () => true,
      waitForRemoval: async () => {},
      readGlobalEntries: () => ({ path: '/home/me/.config/opencode/opencode.json', targets: [] }),
      addGlobalEntry: () => {
        throw Object.assign(new Error('read-only'), { code: CONFIG_READ_ONLY, path: '/home/me/.config/opencode/opencode.json' });
      },
      removeGlobalEntry: () => {
        throw Object.assign(new Error('read-only'), { code: CONFIG_READ_ONLY, path: '/home/me/.config/opencode/opencode.json' });
      },
    });

    // Loaded from OpenCode's plugins/ folder: no global entry, and the plugin still answers for the project.
    const inProject = await request(app).get('/api/config/external-opencode-plugin').query({ directory: '/work/app' }).expect(200);
    expect(inProject.body).toMatchObject({ inGlobalConfig: false, bridgeActive: true, loadedInDirectory: true });

    const refused = { error: 'config-read-only', path: '/home/me/.config/opencode/opencode.json' };
    expect((await request(app).post('/api/config/external-opencode-plugin/global-config').expect(409)).body).toEqual(refused);
    expect((await request(app).delete('/api/config/external-opencode-plugin/global-config').expect(409)).body).toEqual(refused);
    await runtime.cleanupBridge();
  });

  it('prevents an in-flight sync from recreating the bridge file after cleanup', async () => {
    const dataDir = await createTempDir('oc-ext-shutdown-race-');
    let releaseSettings;
    const settingsPromise = new Promise((resolve) => { releaseSettings = resolve; });
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => settingsPromise,
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });

    const pendingSync = runtime.syncBridge();
    const pendingCleanup = runtime.cleanupBridge();
    releaseSettings({ agentControlToolEnabled: true });

    const [syncResult] = await Promise.all([pendingSync, pendingCleanup]);
    expect(syncResult).toEqual({ active: false });
    expect(runtime.isActive()).toBe(false);
    await expect(fs.stat(path.join(dataDir, EXTERNAL_BRIDGE_FILE_NAME))).rejects.toThrow();
  });

  it('refuses to overwrite a bridge owned by another live OpenChamber process', async () => {
    const dataDir = await createTempDir('oc-ext-two-instances-');
    const first = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      pid: process.pid,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41001/api/openchamber/agent-tool', token: 'first-token' }),
      isExternalLocal: () => true,
    });
    const second = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      pid: process.ppid,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41002/api/openchamber/agent-tool', token: 'second-token' }),
      isExternalLocal: () => true,
    });

    expect(await first.syncBridge()).toEqual({ active: true });
    expect(await second.syncBridge()).toEqual({ active: false });
    const stored = JSON.parse(await fs.readFile(path.join(dataDir, EXTERNAL_BRIDGE_FILE_NAME), 'utf8'));
    expect(stored.token).toBe('first-token');
    expect(stored.pid).toBe(process.pid);
  });

  it('leaves the bridge to a running owner that could not record its start identity', async () => {
    const dataDir = await createTempDir('oc-ext-unknown-identity-');
    const bridgeFile = path.join(dataDir, EXTERNAL_BRIDGE_FILE_NAME);
    await fs.writeFile(bridgeFile, JSON.stringify({
      version: 1, pid: process.ppid, instance: null, url: 'http://127.0.0.1:41001/api/openchamber/agent-tool', token: 'first-token', tools: { control: true },
    }));
    const second = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41002/api/openchamber/agent-tool', token: 'second-token' }),
      isExternalLocal: () => true,
    });

    expect(await second.syncBridge()).toEqual({ active: false });
    expect(JSON.parse(await fs.readFile(bridgeFile, 'utf8')).token).toBe('first-token');
  });

  // After a crash or a reboot the file names a pid the OS has since given to
  // some other process. The test's parent stands in for that process: it is
  // alive and it is not the OpenChamber that wrote the file.
  it.each([
    ['whose pid now belongs to another process', { instance: 'linux:00000000-0000-0000-0000-000000000000:1' }],
    ['written by a build that recorded no start identity', {}],
  ])('takes over a bridge %s', async (_name, owner) => {
    const dataDir = await createTempDir('oc-ext-reused-pid-');
    const bridgeFile = path.join(dataDir, EXTERNAL_BRIDGE_FILE_NAME);
    await fs.writeFile(bridgeFile, JSON.stringify({
      version: 1, pid: process.ppid, ...owner, url: 'http://127.0.0.1:41001/api/openchamber/agent-tool', token: 'dead-token', tools: { control: true },
    }));
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41002/api/openchamber/agent-tool', token: 'live-token' }),
      isExternalLocal: () => true,
    });

    expect(await runtime.syncBridge()).toEqual({ active: true });
    const stored = JSON.parse(await fs.readFile(bridgeFile, 'utf8'));
    expect(stored).toMatchObject({ pid: process.pid, token: 'live-token', instance: await readProcessInstance(process.pid) });
  });

  it('keeps the plugin dormant for a bridge whose pid now belongs to another process, until OpenChamber writes its own', async () => {
    const dataDir = await createTempDir('oc-ext-reused-pid-plugin-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    await fs.writeFile(path.join(dataDir, EXTERNAL_BRIDGE_FILE_NAME), JSON.stringify({
      version: 1, pid: process.ppid, instance: 'linux:00000000-0000-0000-0000-000000000000:1',
      url: 'http://127.0.0.1:41001/api/openchamber/agent-tool', token: 'dead-token', tools: { control: true },
    }));

    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    const mock = createMockPluginContext([{ id: 'browser_open', options: { namespace: 'browser' } }]);
    const cleanup = await mod.default.setup(mock.ctx);
    try {
      expect(mock.runToolTransform()).toMatchObject({ added: {}, removed: [] });

      await runtime.syncBridge();
      await vi.waitFor(() => {
        expect(Object.keys(mock.runToolTransform().added)).toContain('openchamber');
      });
    } finally {
      await cleanup?.();
    }
  });

  it('asks for the start time of an owner it cannot inspect once a minute, not on every liveness tick', async () => {
    const dataDir = await createTempDir('oc-ext-unreadable-owner-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    await fs.writeFile(path.join(dataDir, EXTERNAL_BRIDGE_FILE_NAME), JSON.stringify({
      version: 1, pid: process.ppid, instance: 'linux:00000000-0000-0000-0000-000000000000:1',
      url: 'http://127.0.0.1:41001/api/openchamber/agent-tool', token: 'tok', tools: { control: true },
    }));

    // The system refuses to say when the process started, as /proc does under hidepid.
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const readFile = fs.readFile;
    let asked = 0;
    const procfs = vi.spyOn(fs, 'readFile').mockImplementation((file, ...rest) => {
      if (!String(file).startsWith('/proc/')) return readFile(file, ...rest);
      asked += 1;
      return Promise.reject(Object.assign(new Error('EACCES'), { code: 'EACCES' }));
    });
    vi.useFakeTimers();
    let cleanup;
    try {
      const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
      const mock = createMockPluginContext();
      cleanup = await mod.default.setup(mock.ctx);
      expect(Object.keys(mock.runToolTransform().added)).toContain('openchamber');
      expect(asked).toBe(1);

      await vi.advanceTimersByTimeAsync(30_000);
      expect(asked).toBe(1);
      await vi.advanceTimersByTimeAsync(35_000);
      expect(asked).toBe(2);
      expect(Object.keys(mock.runToolTransform().added)).toContain('openchamber');
    } finally {
      await cleanup?.();
      vi.useRealTimers();
      procfs.mockRestore();
      Object.defineProperty(process, 'platform', platform);
    }
  });

  it.each([
    ['system-update', true, 2],
    ['system-reminder', true, 2],
    ['system-update', false, 1],
  ])('follows the Plan mode %s with where plans are saved, knowledge tool on: %s', async (tag, enabled, count) => {
    const dataDir = await createTempDir('oc-ext-plan-note-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentKnowledgeToolEnabled: enabled }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    await runtime.syncBridge();

    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    const mock = createMockPluginContext();
    const cleanup = await mod.default.setup(mock.ctx);
    try {
      const reminder = { role: 'user', content: [{ type: 'text', text: `<${tag}>\nYou are in Plan mode. Discuss.\n</${tag}>` }] };
      for (const hook of ['context', 'compaction', 'generate']) {
        const draft = { sessionID: 'ses_plan', messages: [reminder], tools: {} };
        await mock.getRequestHook(hook)(draft);
        expect(draft.messages).toHaveLength(count);
        expect(draft.messages[0]).toBe(reminder);
      }
    } finally {
      await cleanup?.();
    }
  });

  it('applies the session permission mode, asking the safety net through the bridge and asking the user while OpenChamber is away', async () => {
    const dataDir = await createTempDir('oc-ext-permission-hook-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({}),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    const mock = createMockPluginContext();
    const cleanup = await mod.default.setup(mock.ctx);
    const fetchMock = vi.fn(async (url) => new Response(JSON.stringify(String(url).endsWith('/permission-evaluate') ? { effect: 'ask', message: 'Held by safety net' } : {})));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const evaluate = mock.getPermissionHook();
      const event = (effect) => ({ sessionID: 'ses_1', action: 'shell', resources: ['rm -rf build'], effect });
      mock.setSessionMetadata({ permissions: { mode: 'auto' } });
      const away = event('ask');
      await evaluate(away);
      expect(away.effect).toBe('allow');
      mock.setSessionMetadata({ permissions: { mode: 'safety' } });
      const unchecked = event('ask');
      await evaluate(unchecked);
      expect(unchecked.effect).toBe('ask');
      expect(fetchMock).not.toHaveBeenCalled();
      const allowed = event('allow');
      await evaluate(allowed);
      expect(allowed.effect).toBe('allow');

      await runtime.syncBridge();
      mock.setSessionMetadata({ permissions: { mode: 'auto' } });
      const auto = event('ask');
      await evaluate(auto);
      expect(auto.effect).toBe('allow');

      mock.setSessionMetadata({ permissions: { mode: 'safety' } });
      const safety = event('ask');
      await evaluate(safety);
      expect(safety).toMatchObject({ effect: 'ask', message: 'Held by safety net' });
      const permissionCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/permission-evaluate'));
      expect(permissionCall?.[0]).toBe('http://127.0.0.1:41234/api/openchamber/permission-evaluate');
      expect(permissionCall?.[1].headers.authorization).toBe('Bearer tok');
      expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/api/openchamber/hooks/event'))).toBe(true);

      // In an OpenCode OpenChamber started, the managed plugin applies the mode and this one stays out.
      process.env.OPENCHAMBER_AGENT_TOOL_URL = 'http://127.0.0.1:1/api/openchamber/agent-tool';
      mock.setSessionMetadata({ permissions: { mode: 'auto' } });
      const managed = event('ask');
      await evaluate(managed);
      expect(managed.effect).toBe('ask');
    } finally {
      vi.unstubAllGlobals();
      await cleanup?.();
      await runtime.cleanupBridge();
    }
  });

  it('rechecks live and broken administrator limits after external permission commands', async () => {
    const dataDir = await createTempDir('oc-ext-permission-limits-');
    const file = path.join(dataDir, 'policy.json');
    let policyError = null;
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs, path, dataDir, readSettings: () => ({}),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true, permissionLimitFiles: [file], readPolicy: () => ({ policyError }),
    });
    const dir = await runtime.materializePlugin();
    await runtime.syncBridge();
    const mock = createMockPluginContext();
    mock.setSessionMetadata({ permissions: { mode: 'auto' } });
    const cleanup = await (await import(path.join(dir, 'index.js'))).default.setup(mock.ctx);
    let tighten = false;
    const restrict = () => fs.writeFile(file, '{"permissionModes":["ask"]}');
    vi.stubGlobal('fetch', async () => {
      if (tighten) await restrict();
      return Response.json({ effect: 'allow' });
    });
    const evaluate = async (effect = 'ask') => {
      const event = { sessionID: 's', action: 'shell', resources: ['ls'], effect };
      await mock.getPermissionHook()(event);
      return event.effect;
    };
    try {
      await restrict();
      expect(await evaluate()).toBe('ask');
      expect(await evaluate('allow')).toBe('allow');
      await fs.writeFile(file, '{');
      expect(await evaluate()).toBe('ask');
      await fs.writeFile(file, '{}');
      policyError = 'invalid policy';
      await runtime.syncBridge();
      expect(await evaluate()).toBe('ask');
      policyError = null;
      await runtime.syncBridge();
      expect(await evaluate()).toBe('allow');
      tighten = true;
      expect(await evaluate()).toBe('ask');
    } finally {
      vi.unstubAllGlobals();
      await cleanup?.();
      await runtime.cleanupBridge();
    }
  });

  it('leaves managed child context untouched when the external plugin also sees the first step', async () => {
    const dataDir = await createTempDir('oc-dual-child-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs, path, dataDir, readSettings: () => ({}), ensureCredentials: () => null, isExternalLocal: () => true,
    });
    const managed = await materializeHooksPlugin({ fsPromises: fs, path, instanceDir: dataDir });
    const external = await runtime.materializePlugin();
    const sessionID = 'dual_child';
    const mock = createMockPluginContext();
    mock.ctx.location = { directory: '/work/repo' };
    mock.ctx.event.subscribe = async function* ({ types } = {}) {
      if (types?.includes('session.created')) yield {
        type: 'session.created', id: 'evt_dual_child', data: { sessionID, parentID: 'parent', location: mock.ctx.location },
      };
    };
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_URL', 'http://127.0.0.1:41234/api/openchamber/agent-tool');
    vi.stubEnv('OPENCHAMBER_AGENT_TOOL_TOKEN', 'tok');
    vi.stubGlobal('fetch', async (_url, init) => Response.json(JSON.parse(init.body).event === 'SubagentStart'
      ? { additionalContext: 'child instructions' } : {}));
    let cleanup;
    try {
      await (await import(path.join(managed, 'index.js'))).default.setup(mock.ctx);
      cleanup = await (await import(path.join(external, 'index.js'))).default.setup(mock.ctx);
      await mock.getRequestHook('experimental.step')({ sessionID, first: true, messages: [] });
      const draft = { sessionID, messages: [{ role: 'user', content: [] }] };
      await mock.getRequestHook('context')(draft);
      expect(draft.messages[0].content).toEqual([{ type: 'text', text: 'child instructions' }]);
    } finally {
      await cleanup?.();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  it('delivers child hook context and non-resuming Stop warnings through the external bridge', async () => {
    const dataDir = await createTempDir('oc-ext-child-hooks-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs, path, dataDir,
      readSettings: () => ({}),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    await runtime.syncBridge();
    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    const mock = createMockPluginContext();
    const sessionID = 'ses_external_child';
    mock.ctx.location = { directory: '/work/repo' };
    mock.ctx.session.synthetic = vi.fn();
    mock.ctx.event.subscribe = async function* ({ types } = {}) {
      if (types?.includes('session.created')) {
        yield { type: 'session.created', id: 'evt_external_child', data: { sessionID, parentID: 'ses_parent', location: mock.ctx.location } };
      }
    };
    const requests = [];
    vi.stubGlobal('fetch', async (url, init) => {
      if (!String(url).endsWith('/api/openchamber/hooks/event')) return Response.json({});
      const { event } = JSON.parse(init.body);
      requests.push(event);
      if (event === 'SubagentStart') return Response.json({ additionalContext: 'child policy' });
      if (event === 'Stop') return Response.json({ outcomes: [{ status: 'error', warning: true, reason: 'Stop cannot block the turn.' }] });
      return Response.json({ ran: 0 });
    });
    let cleanup;
    try {
      cleanup = await mod.default.setup(mock.ctx);
      await vi.waitFor(() => expect(requests).toEqual(['SessionStart', 'SubagentStart']));
      const step = { first: true, sessionID, messages: [] };
      await mock.getRequestHook('experimental.step')(step);
      expect(step.messages).toEqual([]);
      const context = { sessionID, messages: [{ role: 'user', content: [] }] };
      await mock.getRequestHook('context')(context);
      expect(context.messages[0].content).toEqual([{ type: 'text', text: 'child policy' }]);
      await mock.getRequestHook('experimental.idle')({ sessionID, background: [] });
      await vi.waitFor(() => expect(requests).toEqual(['SessionStart', 'SubagentStart', 'Stop']));
      expect(mock.ctx.session.synthetic).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      await cleanup?.();
      await runtime.cleanupBridge();
    }
  });

  it('sends hook events through the external bridge and stays out of a managed server', async () => {
    const dataDir = await createTempDir('oc-ext-hooks-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({}),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    await runtime.syncBridge();
    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    const mock = createMockPluginContext();
    mock.ctx.location = { directory: '/work/repo' };
    const cleanup = await mod.default.setup(mock.ctx);
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ additionalContext: 'ctx' })));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const prompt = { sessionID: 'ses_1', messageID: 'msg_1', prompt: { text: 'hi' }, delivery: 'steer' };
      await mock.getRequestHook('prompt')(prompt);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe('http://127.0.0.1:41234/api/openchamber/hooks/event');
      expect(fetchMock.mock.calls[0][1].headers.authorization).toBe('Bearer tok');
      expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
        event: 'UserPromptSubmit',
        directory: '/work/repo',
        sessionID: 'ses_1',
        data: { message_id: 'msg_1', prompt: 'hi', delivery: 'steer' },
      });
      expect(prompt.prompt.text).toBe('hi');
      mock.setSessionContextMessages([{ id: 'msg_1', type: 'user', text: 'hi' }]);
      const contextDraft = { sessionID: 'ses_1', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] };
      await mock.getRequestHook('context')(contextDraft);
      expect(contextDraft.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'hi' }, { type: 'text', text: 'ctx' }] }]);
      const retryDraft = { sessionID: 'ses_1', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] };
      await mock.getRequestHook('context')(retryDraft);
      expect(retryDraft.messages).toEqual([{ role: 'user', content: [{ type: 'text', text: 'hi' }, { type: 'text', text: 'ctx' }] }]);

      const notice = { version: 1, component: 'hindsight', code: 'usage', recall: 'start', docs: 'current', memory: 'no_change' };
      const synthetic = vi.fn();
      mock.ctx.session.synthetic = synthetic;
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ran: 1, outcomes: [
        { hookId: 'stop', hookName: 'Memory', scope: 'global', status: 'ok', exitCode: 0, notice: { ...notice, stdout: 'private' } },
      ] })));
      await mock.getRequestHook('experimental.idle')({ sessionID: 'ses_1', background: [] });
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
        event: 'Stop', sessionID: 'ses_1', data: { message_id: 'msg_1' },
      });
      const step = { sessionID: 'ses_1', first: true, messages: [] };
      await mock.getRequestHook('experimental.step')(step);
      expect(step.messages[0].metadata.hookNotice.outcomes[0].notice).toEqual(notice);
      expect(synthetic).not.toHaveBeenCalled();

      process.env.OPENCHAMBER_AGENT_TOOL_URL = 'http://127.0.0.1:1/api/openchamber/agent-tool';
      fetchMock.mockClear();
      const managed = { sessionID: 'ses_2', messageID: 'msg_2', prompt: { text: 'native' }, delivery: 'steer' };
      await mock.getRequestHook('prompt')(managed);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(managed.prompt.text).toBe('native');
    } finally {
      vi.unstubAllGlobals();
      await cleanup?.();
      await runtime.cleanupBridge();
    }
  });

  it('hides openchamber_workflow_answer from ordinary requests and compactions while allowing workflow schema sessions', async () => {
    const dataDir = await createTempDir('oc-ext-workflow-answer-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentWorkflowToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    const pluginDir = await runtime.materializePlugin();
    await runtime.syncBridge();

    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    const mock = createMockPluginContext();
    const cleanup = await mod.default.setup(mock.ctx);
    try {
      for (const hookName of ['context', 'compaction', 'generate']) {
        mock.setSessionPermissions([]);
        mock.setSessionParentID(undefined);
        const hook = mock.getRequestHook(hookName);
        const ordinaryDraft = { sessionID: 'ses_ordinary', messages: [], tools: { openchamber_workflow_answer: { description: 'x' }, openchamber_workflow: { description: 'y' } } };
        await hook(ordinaryDraft);
        expect(ordinaryDraft.tools).not.toHaveProperty('openchamber_workflow_answer');
        expect(ordinaryDraft.tools).toHaveProperty('openchamber_workflow');

        mock.setSessionPermissions([{ action: 'openchamber_workflow_answer', resource: '*', effect: 'allow' }]);
        const workflowDraft = { sessionID: 'ses_workflow', messages: [], tools: { openchamber_workflow_answer: { description: 'x' }, openchamber_report: { description: 'z' } } };
        await hook(workflowDraft);
        expect(workflowDraft.tools).toHaveProperty('openchamber_workflow_answer');
        expect(workflowDraft.tools).not.toHaveProperty('openchamber_report');

        // The report tool shows only in a session another agent runs.
        mock.setSessionPermissions([{ action: 'openchamber_report', resource: '*', effect: 'allow' }]);
        const childDraft = { sessionID: 'ses_child', messages: [], tools: { openchamber_report: { description: 'z' }, openchamber_workflow_answer: { description: 'x' } } };
        await hook(childDraft);
        expect(Object.keys(childDraft.tools)).toEqual(['openchamber_report']);

        // A subagent of that session inherits its allow rule but reports to it, not here.
        mock.setSessionParentID('ses_child');
        const subagentDraft = { sessionID: 'ses_sub', messages: [], tools: { openchamber_report: { description: 'z' } } };
        await hook(subagentDraft);
        expect(subagentDraft.tools).not.toHaveProperty('openchamber_report');

        const reviewDraft = { sessionID: 'ses_child', agent: 'build', messages: [], tools: { shell: { description: 's' }, review_read: { description: 'r' }, review_submit: { description: 'w' } } };
        await hook(reviewDraft);
        expect(Object.keys(reviewDraft.tools)).toEqual(['shell']);
      }
    } finally {
      await cleanup?.();
    }
  });

  it('sends openchamber_report to the OpenChamber server from a shared OpenCode service', async () => {
    const dataDir = await createTempDir('oc-ext-report-');
    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
    });
    const requests = [];
    vi.stubGlobal('fetch', async (url, init) => {
      requests.push({ url, authorization: init.headers.authorization, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ schemaVersion: 1, ok: true, action: 'report.send' }), { status: 200 });
    });
    let cleanup;
    try {
      const pluginDir = await runtime.materializePlugin();
      await runtime.syncBridge();
      const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
      const mock = createMockPluginContext();
      cleanup = await mod.default.setup(mock.ctx);
      const { added } = mock.runToolTransform();
      const result = await added.openchamber_report.execute(
        { action: 'report.send', parameters: { state: 'done', summary: 'finished' } },
        { sessionID: 'ses_child', id: 'call_1', progress: () => {}, signal: new AbortController().signal },
      );
      expect(requests).toHaveLength(1);
      expect(requests[0].url).toBe('http://127.0.0.1:41234/api/openchamber/agent-tool');
      expect(requests[0].authorization).toBe('Bearer tok');
      expect(requests[0].body).toMatchObject({ tool: 'openchamber_report', sessionID: 'ses_child', input: { action: 'report.send', state: 'done', summary: 'finished' } });
      expect(JSON.parse(result.content)).toMatchObject({ ok: true, action: 'report.send' });
    } finally {
      vi.unstubAllGlobals();
      await cleanup?.();
      await runtime.cleanupBridge();
    }
  });

  it('registers extension skills and commands while active and clears them on close', async () => {
    const dataDir = await createTempDir('oc-ext-skills-');
    const skillsRoot = await createTempDir('oc-ext-skill-root-');
    const skillDir = path.join(skillsRoot, 'my-ext-skill');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      '---\nname: My Extension Skill\ndescription: Helps with extension tasks\n---\nFollow these steps.',
      'utf8',
    );

    const foldedRoot = await createTempDir('oc-ext-folded-');
    await fs.mkdir(path.join(foldedRoot, 'folded'), { recursive: true });
    await fs.writeFile(path.join(foldedRoot, 'folded', 'SKILL.md'), '---\ndescription: >\n  A long text\n  on two lines\n---\nBody', 'utf8');
    expect(await collectSkillEntriesFromRoots(fs, path, [foldedRoot])).toMatchObject([{ id: 'folded', name: 'folded', description: 'A long text on two lines', content: 'Body' }]);

    const collected = await collectSkillEntriesFromRoots(fs, path, [skillsRoot]);
    expect(collected).toEqual([
      expect.objectContaining({
        id: 'my-ext-skill',
        name: 'My Extension Skill',
        description: 'Helps with extension tasks',
        content: 'Follow these steps.',
      }),
    ]);

    const runtime = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({ agentControlToolEnabled: true }),
      ensureCredentials: () => ({ url: 'http://127.0.0.1:41234/api/openchamber/agent-tool', token: 'tok' }),
      isExternalLocal: () => true,
      collectSkillsAndCommands: async () => ({
        skills: collected,
        commands: [{ name: 'new-extension', description: 'Build an OpenChamber extension', template: 'Build: $ARGUMENTS' }],
      }),
    });

    const pluginDir = await runtime.materializePlugin();
    const mod = await import(`${path.join(pluginDir, 'index.js')}?t=${Date.now()}`);
    let skillTransform = null;
    let commandTransform = null;
    let skillReloads = 0;
    let commandReloads = 0;
    const prompts = [];
    const mock = createMockPluginContext();
    const ctx = {
      ...mock.ctx,
      skill: {
        transform: async (fn) => { skillTransform = fn; },
        reload: async () => { skillReloads += 1; },
      },
      command: {
        transform: async (fn) => { commandTransform = fn; },
        reload: async () => { commandReloads += 1; },
      },
      session: {
        ...mock.ctx.session,
        prompt: async (input) => { prompts.push(input); },
      },
    };

    const cleanup = await mod.default.setup(ctx);
    try {
      await runtime.syncBridge();
      await vi.waitFor(() => {
        expect(skillReloads).toBeGreaterThanOrEqual(1);
        expect(commandReloads).toBeGreaterThanOrEqual(1);
      });

      const addedSkills = [];
      skillTransform({ add: (s) => addedSkills.push(s) });
      expect(addedSkills).toHaveLength(1);
      expect(addedSkills[0].id).toBe('my-ext-skill');

      const addedCommands = [];
      commandTransform({ add: (c) => addedCommands.push(c) });
      expect(addedCommands).toHaveLength(1);
      expect(addedCommands[0].name).toBe('new-extension');
      await addedCommands[0].execute({ sessionID: 'ses_1', prompt: { text: ' weather widget ' }, delivery: 'steer' });
      expect(prompts).toEqual([{ sessionID: 'ses_1', text: 'Build: weather widget', delivery: 'steer' }]);

      const reloadsBeforeClose = { skillReloads, commandReloads };
      await runtime.cleanupBridge();
      await vi.waitFor(() => {
        expect(skillReloads).toBeGreaterThan(reloadsBeforeClose.skillReloads);
        expect(commandReloads).toBeGreaterThan(reloadsBeforeClose.commandReloads);
      });
      const afterSkills = [];
      const afterCommands = [];
      skillTransform({ add: (s) => afterSkills.push(s) });
      commandTransform({ add: (c) => afterCommands.push(c) });
      expect(afterSkills).toEqual([]);
      expect(afterCommands).toEqual([]);
    } finally {
      await cleanup?.();
    }
  });
});
