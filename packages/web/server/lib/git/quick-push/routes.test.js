import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { registerQuickPushRoutes } from './routes.js';

const tempDirs = [];

const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-quick-push-routes-'));
  tempDirs.push(dir);
  return dir;
};

const gitEnv = () => (
  process.platform === 'win32'
    ? { ...process.env, MSYS: [process.env.MSYS, 'noglob'].filter(Boolean).join(' ') }
    : process.env
);

const runGit = (cwd, args) => execFileSync('git', args, {
  cwd,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  env: gitEnv(),
});

const runGitIgnoringExit = (cwd, args) => {
  try {
    return runGit(cwd, args);
  } catch (error) {
    return String(error.stdout || '');
  }
};

const createRepo = () => {
  const repo = createTempDir();
  runGit(repo, ['init', '-b', 'main']);
  runGit(repo, ['config', 'user.name', 'Test User']);
  runGit(repo, ['config', 'user.email', 'test@example.com']);
  return repo;
};

const commitFile = (repo, file, content, message) => {
  fs.writeFileSync(path.join(repo, file), content);
  runGit(repo, ['add', file]);
  runGit(repo, ['commit', '-m', message]);
};

const createRouteRegistry = () => {
  const routes = new Map();
  return {
    app: {
      get(routePath, handler) {
        routes.set(`GET ${routePath}`, handler);
      },
      post(routePath, handler) {
        routes.set(`POST ${routePath}`, handler);
      },
      put(routePath, handler) {
        routes.set(`PUT ${routePath}`, handler);
      },
      delete(routePath, handler) {
        routes.set(`DELETE ${routePath}`, handler);
      },
    },
    getRoute(method, routePath) {
      return routes.get(`${method} ${routePath}`);
    },
  };
};

const createMockResponse = () => {
  let statusCode = 200;
  let body = null;
  return {
    status(code) {
      statusCode = code;
      return this;
    },
    set() {
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
  };
};

const invoke = async (handler, request) => {
  const response = createMockResponse();
  await handler(request, response);
  return response;
};

const bindingEndpoint = {
  displayUrl: 'https://example.com/owner/repository.git',
  fingerprint: 'endpoint_fingerprint_one',
};

const bindingRead = {
  repository: {
    repositoryId: 'repo_one',
    configRevision: 'config_revision_one',
    bare: false,
    remotes: [{ name: 'origin', fetch: bindingEndpoint, push: bindingEndpoint }],
  },
  revision: 3,
  binding: {
    repositoryId: 'repo_one',
    revision: 3,
    configRevision: 'config_revision_one',
    state: 'bound',
    providers: [],
    auxiliary: [],
    remotes: [{
      name: 'origin',
      readiness: 'ready',
      mode: 'system',
      fetch: bindingEndpoint,
      push: bindingEndpoint,
    }],
  },
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const emptyGlobalGitConfig = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-quick-push-routes-config-')),
  'git-config',
);
fs.writeFileSync(emptyGlobalGitConfig, '');

let savedGitConfigGlobal;

beforeAll(() => {
  savedGitConfigGlobal = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = emptyGlobalGitConfig;
});

afterAll(() => {
  if (savedGitConfigGlobal === undefined) {
    delete process.env.GIT_CONFIG_GLOBAL;
  } else {
    process.env.GIT_CONFIG_GLOBAL = savedGitConfigGlobal;
  }
  fs.rmSync(path.dirname(emptyGlobalGitConfig), { recursive: true, force: true });
});

describe('quick push HTTP routes', () => {
  it('exposes the preflight through a validated body', async () => {
    const registry = createRouteRegistry();
    registerQuickPushRoutes(registry.app);
    const repo = createRepo();
    commitFile(repo, 'README.md', '# test\n', 'init');

    const response = await invoke(
      registry.getRoute('POST', '/api/git/quick-push/preflight'),
      { body: { directory: repo }, query: {} },
    );

    expect(response.statusCode).toBe(200);
    expect(response.body.kind).toBe('ready');
    expect(response.body.snapshot.branch).toBe('main');
  });

  it('rejects an invalid request body before touching Git', async () => {
    const registry = createRouteRegistry();
    registerQuickPushRoutes(registry.app);

    const response = await invoke(
      registry.getRoute('POST', '/api/git/quick-push/preflight'),
      { body: { directory: '   ' }, query: {} },
    );

    expect(response.statusCode).toBe(400);
    expect(response.body.code).toBe('INVALID_REQUEST');
  });

  it('maps a stale head commit to a conflict status', async () => {
    const registry = createRouteRegistry();
    registerQuickPushRoutes(registry.app);
    const repo = createRepo();
    commitFile(repo, 'README.md', '# test\n', 'init');
    const staleHead = runGit(repo, ['rev-parse', 'HEAD']).trim();
    commitFile(repo, 'external.txt', 'external\n', 'external');
    fs.writeFileSync(path.join(repo, 'a.txt'), 'planned\n');

    const response = await invoke(
      registry.getRoute('POST', '/api/git/quick-push/commit'),
      {
        body: { directory: repo, subject: 'feat: x', files: ['a.txt'], expectedHead: staleHead },
        query: {},
      },
    );

    expect(response.statusCode).toBe(409);
    expect(response.body.code).toBe('STALE_HEAD');
  });

  it('plans and executes a publish through the binding and planned operation API', async () => {
    const registry = createRouteRegistry();
    const planWithInternals = vi.fn(async (request) => ({
      publicPlan: { operationId: 'git_push_one' },
      internalPlan: {
        operationId: 'git_push_one',
        sourceSha: 'a'.repeat(40),
        target: {
          operation: 'push',
          sourceRef: request.sourceRef,
          destinationRef: request.destinationRef,
          configureUpstream: request.configureUpstream,
        },
      },
    }));
    registerQuickPushRoutes(registry.app, {
      getSourceControlBinding: async () => bindingRead,
      networkOperations: {
        planWithInternals,
        execute: vi.fn(async () => ({ state: 'succeeded' })),
      },
    });

    const response = await invoke(
      registry.getRoute('POST', '/api/git/quick-push/publish'),
      {
        body: {
          directory: '/repository',
          localBranch: 'feat/local',
          expectedHead: 'a'.repeat(40),
          target: { remote: 'origin', branch: 'feat/remote' },
        },
        query: {},
      },
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ state: 'succeeded', operationId: 'git_push_one' });
    expect(planWithInternals).toHaveBeenCalledWith(expect.objectContaining({
      operation: 'push',
      sourceRef: 'refs/heads/feat/local',
      destinationRef: 'refs/heads/feat/remote',
      configureUpstream: true,
      repositoryId: 'repo_one',
      bindingRevision: 3,
      configRevision: 'config_revision_one',
      transportMode: 'system',
    }));
  });

  it('plans and executes a publish for an unbound repository through the implicit system remote', async () => {
    const registry = createRouteRegistry();
    const planWithInternals = vi.fn(async (request) => ({
      publicPlan: { operationId: 'git_push_unbound' },
      internalPlan: {
        operationId: 'git_push_unbound',
        sourceSha: 'a'.repeat(40),
        target: {
          operation: 'push',
          sourceRef: request.sourceRef,
          destinationRef: request.destinationRef,
          configureUpstream: request.configureUpstream,
        },
      },
    }));
    registerQuickPushRoutes(registry.app, {
      getSourceControlBinding: async () => ({ ...bindingRead, binding: null }),
      networkOperations: {
        planWithInternals,
        execute: vi.fn(async () => ({ state: 'succeeded' })),
      },
    });

    const response = await invoke(
      registry.getRoute('POST', '/api/git/quick-push/publish'),
      {
        body: {
          directory: '/repository',
          localBranch: 'feat/local',
          expectedHead: 'a'.repeat(40),
          target: { remote: 'origin', branch: 'feat/remote' },
        },
        query: {},
      },
    );

    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({ state: 'succeeded', operationId: 'git_push_unbound' });
    expect(planWithInternals).toHaveBeenCalledWith(expect.objectContaining({
      repositoryId: 'repo_one',
      bindingRevision: 3,
      configRevision: 'config_revision_one',
      transportMode: 'system',
      remote: { name: 'origin', endpoint: bindingEndpoint },
    }));
  });

  it('refuses a remote the binding does not have', async () => {
    const registry = createRouteRegistry();
    registerQuickPushRoutes(registry.app, {
      getSourceControlBinding: async () => bindingRead,
      networkOperations: {
        planWithInternals: vi.fn(),
        execute: vi.fn(),
      },
    });

    const response = await invoke(
      registry.getRoute('POST', '/api/git/quick-push/publish'),
      {
        body: {
          directory: '/repository',
          localBranch: 'feat/local',
          expectedHead: 'a'.repeat(40),
          target: { remote: 'missing', branch: 'feat/remote' },
        },
        query: {},
      },
    );

    expect(response.statusCode).toBe(409);
    expect(response.body.code).toBe('QUICK_PUSH_BINDING_REMOTE_MISSING');
  });

  it('returns the conflict state for a real merge conflict', async () => {
    const registry = createRouteRegistry();
    registerQuickPushRoutes(registry.app);
    const repo = createRepo();
    commitFile(repo, 'conflict.txt', 'base\n', 'base');
    runGit(repo, ['checkout', '-b', 'feature']);
    commitFile(repo, 'conflict.txt', 'theirs\n', 'theirs');
    runGit(repo, ['checkout', 'main']);
    commitFile(repo, 'conflict.txt', 'ours\n', 'ours');
    runGitIgnoringExit(repo, ['merge', 'feature']);

    const response = await invoke(
      registry.getRoute('GET', '/api/git/quick-push/conflicts'),
      { query: { directory: repo }, body: undefined },
    );

    expect(response.statusCode).toBe(200);
    expect(response.body.operation).toBe('merge');
    expect(response.body.files).toEqual([
      expect.objectContaining({ path: 'conflict.txt', resolved: false }),
    ]);
  });
});
