import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createOpenChamberSessionService } from './routes.js';
import { getWorktreeBootstrapStatus } from '../git/service.js';
import { createOpenCodeClient } from './opencode-client.js';
import { createSessionDirectoryCanonicalizer } from '../opencode/directory-canonicalization.js';
import { shortenAbortTimeout } from '../../../test/short-deadlines.js';

const directory = '/fixture/worktree';
const bound = { providerID: 'example', id: 'build-model', variant: 'high' };
const recent = { providerID: 'example', id: 'recent-model' };
const agents = [
  { id: 'build', name: 'Build', mode: 'primary', model: bound },
  { id: 'plan', name: 'Plan', mode: 'primary' },
];

const fixture = (overrides = {}) => {
  const records = new Map();
  const delivered = [];
  const sdk = {
    plugin: { list: vi.fn(async () => ({ data: [{ state: { status: 'active' } }] })) },
    agent: { list: vi.fn(async () => ({ data: agents })) },
    config: { get: vi.fn(async () => [{ info: { default_agent: 'plan' } }]) },
    model: { list: vi.fn(async () => ({ data: [
      { ...bound, modelID: bound.id, variants: [{ id: 'high' }] },
      { ...recent, modelID: recent.id, variants: [] },
    ] })) },
    message: { list: vi.fn(async () => ({ data: [] })) },
    session: {
      create: vi.fn(async ({ location }) => {
        const session = { id: `ses_${records.size}`, location, agent: 'plan', model: recent };
        records.set(session.id, session);
        return session;
      }),
      get: vi.fn(async ({ sessionID }) => records.get(sessionID)),
      switchAgent: vi.fn(async ({ sessionID, agent }) => { records.get(sessionID).agent = agent; }),
      switchModel: vi.fn(async ({ sessionID, model }) => { records.get(sessionID).model = model; }),
      prompt: vi.fn(async ({ sessionID }) => {
        delivered.push(structuredClone(records.get(sessionID)));
        return { id: 'msg_queued' };
      }),
    },
  };
  const createWorktree = vi.fn(async () => ({ path: directory, name: 'task', branch: 'task' }));
  const createClient = vi.fn(() => sdk);
  const service = createOpenChamberSessionService({
    archiveStore: {}, sessionMetadataStore: {},
    readSettingsFromDiskMigrated: async () => ({
      projects: [{ id: 'test', path: '/fixture/project' }, { id: 'checkout', path: directory }],
      defaultAgent: 'build', lastSelectedModel: 'example/recent-model',
    }),
    sanitizeProjects: (projects) => projects,
    validateDirectoryPath: async (directory) => ({ ok: true, directory }),
    buildOpenCodeUrl: (route) => `http://unused.invalid${route}`,
    getOpenCodeAuthHeaders: () => ({}),
    createOpenCodeClient: createClient,
    createWorktree,
    getWorktreeBootstrapStatus: async () => ({ status: 'ready', phase: 'setup-ready' }),
    worktreeBootstrapStore: { read: async () => null, write: async () => {} },
    hydrateWorktreeCheckout: async () => {},
    resolveWorktreeTopLevel: async () => ({ prefix: '' }),
    ...overrides,
  });
  return { service, sdk, records, delivered, createWorktree, createClient };
};

// OpenCode 2.4 on a location it has just built: agent.list answers from a registry the plugins
// have not filled yet, and plugin.list stays empty until they have activated.
const coldLocation = (f) => {
  let polls = 0;
  f.sdk.plugin.list.mockImplementation(async () => {
    polls += 1;
    return { data: polls > 1 ? [{ state: { status: 'active' } }] : [] };
  });
  f.sdk.agent.list.mockImplementation(async () => ({ data: polls > 1 ? agents : [] }));
};

const request = { projectId: 'test', worktree: { name: 'task' }, prompt: 'Only the test double receives this' };

describe('session creation preconditions', () => {
  it('uses the configured model for an explicit agent even when the saved default agent is missing', async () => {
    const f = fixture({
      readSettingsFromDiskMigrated: async () => ({ defaultAgent: 'deleted-agent', defaultModel: 'example/recent-model' }),
    });
    await f.service.create({ directory, agent: 'plan', prompt: request.prompt });
    expect(f.delivered).toMatchObject([{ agent: 'plan', model: recent }]);
  });

  it('names a missing default agent and explains how to fix it before creating a session', async () => {
    const f = fixture({
      readSettingsFromDiskMigrated: async () => ({ defaultAgent: 'deleted-agent', defaultModel: 'example/recent-model' }),
    });
    await expect(f.service.create({ directory, prompt: request.prompt })).rejects.toMatchObject({
      statusCode: 503,
      message: expect.stringMatching(/deleted-agent.*(?:change|update).*default agent.*(?:explicit|agent)/i),
    });
    expect(f.records.size).toBe(0);
    expect(f.delivered).toEqual([]);
  });

  it.each([['a new worktree', request], ['an existing folder', { directory, prompt: request.prompt }]])(
    'creates the session in %s whose location has not activated its plugins yet, from one read', async (_, input) => {
      const f = fixture();
      coldLocation(f);
      const result = await f.service.create(input);
      expect(result).toMatchObject({ agent: 'build', promptDispatched: true });
      expect(f.sdk.agent.list).toHaveBeenCalledTimes(1);
      expect(f.sdk.plugin.list).toHaveBeenCalledTimes(2);
      expect(f.sdk.plugin.list.mock.invocationCallOrder[1]).toBeLessThan(f.sdk.agent.list.mock.invocationCallOrder[0]);
      expect(f.delivered).toMatchObject([{ agent: 'build', model: bound }]);
    },
  );

  it('refuses an unknown agent in a folder whose location has not activated its plugins yet', async () => {
    const f = fixture();
    coldLocation(f);
    await expect(f.service.create({ directory, agent: 'deleted-agent', prompt: request.prompt })).rejects.toMatchObject({
      statusCode: 400, message: expect.stringContaining("Unknown agent 'deleted-agent'"),
    });
    expect(f.records.size).toBe(0);
  });

  it('refuses a default selection when the plugins did not activate, even with some agents and a good config', async () => {
    const f = fixture();
    // The model read goes through the real SDK, so OpenCode's declared 503 is decoded as in production.
    const opencode = createOpenCodeClient({ baseUrl: 'http://opencode.test', directory });
    const fetch = vi.fn(async () => Response.json(
      { _tag: 'ServiceUnavailableError', service: 'plugin', message: 'Location plugins did not finish activating' },
      { status: 503 },
    ));
    vi.stubGlobal('fetch', fetch);
    f.sdk.model.list.mockImplementationOnce((...args) => opencode.model.list(...args));
    try {
      const refused = f.service.create(request);
      await expect(refused).rejects.toMatchObject({
        statusCode: 503, partial: true, partialAction: 'worktree-created', directory,
      });
      await expect(refused).rejects.toThrow('Session selection is not ready: Location plugins did not finish activating');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(f.sdk.agent.list).toHaveBeenCalledTimes(1);
    expect(f.records.size).toBe(0);
    expect(f.delivered).toEqual([]);
  });

  it('reports why an explicit model could not be verified when the plugins have not activated', async () => {
    const deadline = shortenAbortTimeout(3_000, 300);
    onTestFinished(() => deadline.mockRestore());
    const f = fixture();
    f.sdk.model.list.mockRejectedValue({ _tag: 'ServiceUnavailableError', service: 'plugin', message: 'Location plugins did not finish activating' });
    await expect(f.service.create({ directory, agent: 'build', model: 'example/build-model', variant: 'high', prompt: request.prompt })).rejects.toMatchObject({
      statusCode: 503, message: 'Session selection is not ready: Location plugins did not finish activating',
    });
    expect(f.records.size).toBe(0);
    expect(f.delivered).toEqual([]);
  });

  it('answers 503 for an explicit agent missing from the partial list the plugins left when they did not activate', async () => {
    const f = fixture();
    f.sdk.model.list.mockRejectedValue({ _tag: 'ServiceUnavailableError', service: 'plugin', message: 'Location plugins did not finish activating' });
    await expect(f.service.create({ directory, agent: 'plugin-agent', prompt: request.prompt })).rejects.toMatchObject({
      statusCode: 503, message: 'Session selection is not ready: Location plugins did not finish activating',
    });
    expect(f.records.size).toBe(0);
  });

  it.each(['plugins that did not activate', 'empty agents', 'failed agents', 'failed config', 'missing default agent'])(
    'creates nothing after %s and lets the caller retry the checkout', async (failure) => {
      const f = fixture();
      if (failure === 'plugins that did not activate') {
        f.sdk.model.list.mockRejectedValueOnce({ _tag: 'ServiceUnavailableError', service: 'plugin', message: 'Location plugins did not finish activating' });
        f.sdk.agent.list.mockResolvedValueOnce({ data: [] });
      } else if (failure === 'empty agents') f.sdk.agent.list.mockResolvedValueOnce({ data: [] });
      else if (failure === 'failed agents') f.sdk.agent.list.mockRejectedValueOnce(new Error('starting'));
      else if (failure === 'failed config') f.sdk.config.get.mockRejectedValueOnce(new Error('starting'));
      else f.sdk.agent.list.mockResolvedValueOnce({ data: [agents[1]] });

      const refused = f.service.create(request);
      await expect(refused).rejects.toMatchObject({
        statusCode: 503, partial: true, partialAction: 'worktree-created', directory,
      });
      if (failure === 'plugins that did not activate') {
        await expect(refused).rejects.toThrow('Session selection is not ready: Location plugins did not finish activating');
      }
      expect(f.sdk.agent.list).toHaveBeenCalledTimes(1);
      expect(f.sdk.config.get).toHaveBeenCalledTimes(1);
      expect(f.records.size).toBe(0);
      expect(f.sdk.session.switchModel).not.toHaveBeenCalled();
      expect(f.delivered).toEqual([]);

      const result = await f.service.create({ directory, prompt: request.prompt });
      expect(result).toMatchObject({ agent: 'build', variant: 'high', promptDispatched: true });
      expect(f.delivered).toMatchObject([{ agent: 'build', model: bound }]);
      expect(f.createWorktree).toHaveBeenCalledTimes(1);
      expect(f.sdk.agent.list).toHaveBeenCalledTimes(2);
      expect(f.createClient.mock.calls.every(([options]) => options.directory === directory)).toBe(true);
    },
  );

  it('resolves the selection before creating the session on a ready directory', async () => {
    const f = fixture();
    await f.service.create({ directory, prompt: request.prompt });
    expect(f.sdk.agent.list.mock.invocationCallOrder[0]).toBeLessThan(f.sdk.session.create.mock.invocationCallOrder[0]);
    expect(f.delivered).toMatchObject([{ agent: 'build', model: bound }]);
  });

  it('joins unfinished setup when the caller retries an existing directory', async () => {
    const started = Promise.withResolvers();
    const setup = Promise.withResolvers();
    const f = fixture({ waitForActiveWorktreeBootstrap: () => {
      started.resolve();
      return setup.promise;
    } });
    const pending = f.service.create({ directory, prompt: request.prompt });
    await started.promise;
    expect(f.records.size).toBe(0);
    expect(f.sdk.agent.list).not.toHaveBeenCalled();
    setup.resolve();
    await pending;
    expect(f.delivered).toMatchObject([{ agent: 'build', model: bound }]);
    expect(f.createWorktree).not.toHaveBeenCalled();
  });

  it('waits for setup to expose the requested model in an existing checkout', async () => {
    let setupFinished = false;
    const f = fixture({ waitForActiveWorktreeBootstrap: async () => { setupFinished = true; } });
    f.sdk.model.list.mockImplementation(async () => ({
      data: setupFinished ? [{ ...bound, modelID: bound.id, variants: [{ id: 'high' }] }] : [],
    }));
    await f.service.create({ directory, agent: 'build', model: 'example/build-model', variant: 'high', prompt: request.prompt });
    expect(f.delivered).toMatchObject([{ agent: 'build', model: bound }]);
  });

  it('checks the real bootstrap record at the checkout root for a subdirectory retry', async () => {
    const subdirectory = `${directory}/ai`;
    const states = new Map([[directory, { status: 'failed', phase: 'git-ready', error: 'Setup failed' }]]);
    const read = vi.fn(async (key) => states.get(key) ?? null);
    const f = fixture({
      resolveWorktreeTopLevel: async () => ({ root: directory, prefix: 'ai' }),
      getWorktreeBootstrapStatus,
      worktreeBootstrapStore: { read, write: async () => {}, remove: async () => false },
    });
    await expect(f.service.create({ directory: subdirectory, prompt: request.prompt })).rejects.toMatchObject({
      statusCode: 500, message: 'Worktree bootstrap failed: Setup failed',
    });
    expect(read).toHaveBeenCalledWith(directory);
    expect(f.records.size).toBe(0);
    expect(f.sdk.agent.list).not.toHaveBeenCalled();

    states.set(directory, { status: 'ready', phase: 'setup-ready' });
    await f.service.create({ directory: subdirectory, prompt: request.prompt });
    expect(f.delivered).toMatchObject([{ location: { directory: subdirectory }, agent: 'build', model: bound }]);
    expect(f.createWorktree).not.toHaveBeenCalled();
  });

  it('joins the root setup task while preserving the requested session subdirectory', async () => {
    const started = Promise.withResolvers();
    const setup = Promise.withResolvers();
    const f = fixture({
      resolveWorktreeTopLevel: async () => ({ root: directory, prefix: 'ai' }),
      waitForActiveWorktreeBootstrap: (key) => {
        started.resolve(key);
        return key === directory ? setup.promise : Promise.resolve();
      },
    });
    const pending = f.service.create({ directory: `${directory}/ai`, prompt: request.prompt });
    try {
      expect(await started.promise).toBe(directory);
      expect(f.records.size).toBe(0);
      expect(f.sdk.agent.list).not.toHaveBeenCalled();
    } finally {
      setup.resolve();
      await pending;
    }
    expect(f.delivered).toMatchObject([{ location: { directory: `${directory}/ai` } }]);
  });

  it('does not need agent or config discovery for a verified model and explicit agent', async () => {
    const f = fixture();
    f.sdk.agent.list.mockRejectedValue(new Error('unavailable'));
    f.sdk.config.get.mockRejectedValue(new Error('unavailable'));
    await f.service.create({ ...request, agent: 'build', model: 'example/build-model', variant: 'high' });
    expect(f.delivered).toMatchObject([{ agent: 'build', model: bound }]);
  });

  it('refuses an untrusted folder with 403 before creating a worktree or calling OpenCode', async () => {
    const f = fixture({
      isOpenCodeDirectoryTrusted: vi.fn(async () => false),
    });
    await expect(f.service.create({ directory, prompt: request.prompt })).rejects.toMatchObject({
      statusCode: 403,
      message: `OpenCode is paused for ${directory}: its configuration runs plugins or commands the user has not trusted. Ask the user to open the folder in OpenChamber and trust it.`,
    });
    await expect(f.service.create(request)).rejects.toMatchObject({
      statusCode: 403,
      message: 'OpenCode is paused for /fixture/project: its configuration runs plugins or commands the user has not trusted. Ask the user to open the folder in OpenChamber and trust it.',
    });
    expect(f.createWorktree).not.toHaveBeenCalled();
    expect(f.sdk.plugin.list).not.toHaveBeenCalled();
    expect(f.records.size).toBe(0);
  });

  it('refuses a newly created worktree whose checkout is untrusted with 403 and partial worktree details', async () => {
    const f = fixture({
      isOpenCodeDirectoryTrusted: vi.fn(async (target) => target === '/fixture/project'),
    });
    await expect(f.service.create(request)).rejects.toMatchObject({
      statusCode: 403,
      partial: true,
      partialAction: 'worktree-created',
      directory,
      message: `OpenCode is paused for ${directory}: its configuration runs plugins or commands the user has not trusted. Ask the user to open the folder in OpenChamber and trust it.`,
    });
    expect(f.createWorktree).toHaveBeenCalledTimes(1);
    expect(f.sdk.plugin.list).not.toHaveBeenCalled();
    expect(f.records.size).toBe(0);
  });

  it('surfaces a 403 trust refusal from the fetch guard instead of reporting unfinished plugin activation', async () => {
    const f = fixture();
    const opencode = createOpenCodeClient({ baseUrl: 'http://opencode.test', directory });
    const fetch = vi.fn(async () => Response.json(
      { code: 'opencode_trust_required', directory, error: 'OpenCode is paused' },
      { status: 403 },
    ));
    vi.stubGlobal('fetch', fetch);
    f.sdk.plugin.list.mockImplementationOnce((...args) => opencode.plugin.list(...args));
    try {
      await expect(f.service.create({ directory, prompt: request.prompt })).rejects.toMatchObject({
        statusCode: 403,
        message: `OpenCode is paused for ${directory}: its configuration runs plugins or commands the user has not trusted. Ask the user to open the folder in OpenChamber and trust it.`,
      });
    } finally {
      vi.unstubAllGlobals();
    }
    expect(f.sdk.agent.list).not.toHaveBeenCalled();
    expect(f.records.size).toBe(0);
  });

  it('refuses send and fork in an untrusted folder with 403 before touching OpenCode', async () => {
    const f = fixture({
      isOpenCodeDirectoryTrusted: vi.fn(async () => false),
    });
    const expected = {
      statusCode: 403,
      message: `OpenCode is paused for ${directory}: its configuration runs plugins or commands the user has not trusted. Ask the user to open the folder in OpenChamber and trust it.`,
    };
    await expect(f.service.send('ses_1', { directory, prompt: 'continue' })).rejects.toMatchObject(expected);
    await expect(f.service.fork('ses_1', { directory, prompt: 'branch' })).rejects.toMatchObject(expected);
    expect(f.sdk.plugin.list).not.toHaveBeenCalled();
    expect(f.sdk.session.prompt).not.toHaveBeenCalled();
  });
});

describe('session creation in a symlinked checkout', () => {
  const roots = [];
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  const symlinkedCheckout = async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'control-create-')));
    roots.push(root);
    const real = path.join(root, 'real');
    const link = path.join(root, 'link');
    await mkdir(real);
    await symlink(real, link, process.platform === 'win32' ? 'junction' : undefined);
    return { real, link };
  };

  const createIn = async (sharesFilesystem) => {
    const { real, link } = await symlinkedCheckout();
    const events = [];
    const f = fixture({
      getSessionDirectoryCanonicalizer: createSessionDirectoryCanonicalizer({ sharesFilesystem: () => sharesFilesystem }),
      createWorktree: vi.fn(async () => ({ path: link, name: 'task', branch: 'task' })),
      emitSessionCreatedEvent: (event) => events.push(event),
    });
    const result = await f.service.create(request);
    return { f, real, link, result, events };
  };

  it('creates, prompts and reports the session at the resolved path while OpenCode shares this filesystem', async () => {
    const { f, real, result, events } = await createIn(true);
    expect(f.sdk.session.create.mock.calls[0][0].location.directory).toBe(real);
    expect(f.delivered).toMatchObject([{ location: { directory: real } }]);
    expect(result.directory).toBe(real);
    expect(events).toMatchObject([{ directory: real }]);
  });

  it('keeps the requested spelling everywhere for an OpenCode on another filesystem', async () => {
    const { f, link, result, events } = await createIn(false);
    expect(f.sdk.session.create.mock.calls[0][0].location.directory).toBe(link);
    expect(result.directory).toBe(link);
    expect(events).toMatchObject([{ directory: link }]);
  });
});
