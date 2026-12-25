import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { shortenTimer } from '../../../test/short-deadlines.js';
import { injectedEnvKeys } from '../injected-env.js';

const spawnMock = vi.fn();
const spawnSyncMock = vi.fn();
const execFileMock = vi.fn();
const recordStartupPerformanceMock = vi.fn();

vi.mock('node:child_process', () => ({
  spawn: spawnMock,
  spawnSync: spawnSyncMock,
  // `managed-process-registry.js` (imported transitively via lifecycle.js)
  // calls `promisify(execFile)` at module load, so the mock must expose a
  // function here. Lifecycle tests don't exercise the reaper path; the
  // registry's best-effort writes are no-ops on errors.
  execFile: execFileMock,
}));
vi.mock('../diagnostics/startup-performance.js', () => ({
  recordStartupPerformance: recordStartupPerformanceMock,
}));

const { createOpenCodeLifecycleRuntime } = await import('./lifecycle.js');
const { UnsupportedSharedServiceError } = await import('./shared-service.js');
const { registerSettingsUtilityRoutes } = await import('../server-frame/core-routes.js');
const { createServerDiagnosticJournal } = await import('../diagnostics/server-journal.js');

const originalOpencodeBinary = process.env.OPENCODE_BINARY;
const originalPath = process.env.PATH;
const originalFetch = globalThis.fetch;

afterEach(() => {
  spawnMock.mockReset();
  spawnSyncMock.mockReset();
  execFileMock.mockReset();
  recordStartupPerformanceMock.mockReset();
  globalThis.fetch = originalFetch;
  if (typeof originalOpencodeBinary === 'string') {
    process.env.OPENCODE_BINARY = originalOpencodeBinary;
  } else {
    delete process.env.OPENCODE_BINARY;
  }

  if (typeof originalPath === 'string') {
    process.env.PATH = originalPath;
  } else {
    delete process.env.PATH;
  }
});

const createMockChild = () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.exitCode = null;
  child.signalCode = null;
  child.pid = 12345;
  child.kill = vi.fn(() => {
    child.signalCode = 'SIGTERM';
    queueMicrotask(() => child.emit('close', null, 'SIGTERM'));
    return true;
  });
  return child;
};

const createRuntime = (overrides = {}, stateOverrides = {}, envOverrides = {}) => {
  const state = {
    openCodeWorkingDirectory: '/tmp/project',
    openCodeProcess: null,
    openCodePort: null,
    openCodeBaseUrl: null,
    currentRestartPromise: null,
    isRestartingOpenCode: false,
    openCodeApiPrefix: '',
    openCodeApiPrefixDetected: false,
    openCodeApiDetectionTimer: null,
    lastOpenCodeError: null,
    lastOpenCodeHealthFailure: null,
    lastManagedOpenCodeProcess: null,
    lastOpenCodeRestartDiagnostics: null,
    isOpenCodeReady: false,
    openCodeNotReadySince: 0,
    isExternalOpenCode: false,
    isShuttingDown: false,
    healthCheckInterval: null,
    expressApp: null,
    useWslForOpencode: false,
    resolvedWslBinary: null,
    resolvedWslOpencodePath: null,
    resolvedWslDistro: null,
    ...stateOverrides,
  };

  const runtime = createOpenCodeLifecycleRuntime({
    state,
    env: {
      ENV_CONFIGURED_OPENCODE_PORT: 45678,
      ENV_CONFIGURED_OPENCODE_HOST: null,
      ENV_EFFECTIVE_PORT: 3001,
      ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1',
      ENV_SKIP_OPENCODE_START: false,
      ...envOverrides,
    },
    syncToHmrState: vi.fn(),
    syncFromHmrState: vi.fn(),
    getOpenCodeAuthHeaders: () => ({}),
    buildOpenCodeUrl: (route) => `http://127.0.0.1:45678${route}`,
    waitForReady: vi.fn(async () => true),
    normalizeApiPrefix: vi.fn(() => ''),
    applyOpencodeBinaryFromSettings: vi.fn(async () => null),
    checkOpenCodeBinary: async () => '2.0.19',
  ensureOpencodeCliEnv: vi.fn(),
    ensureLocalOpenCodeServerPassword: vi.fn(async () => 'password'),
    resolveManagedOpenCodeLaunchSpec: vi.fn((binary) => ({ binary, args: [], wrapperType: null })),
    setOpenCodePort: vi.fn((port) => {
      state.openCodePort = port;
    }),
    setDetectedOpenCodeApiPrefix: vi.fn(),
    setupProxy: vi.fn(),
    ensureOpenCodeApiPrefix: vi.fn(),
    clearResolvedOpenCodeBinary: vi.fn(),
    buildAugmentedPath: vi.fn(() => '/home/user/.bun/bin:/usr/local/bin:/usr/bin'),
    buildManagedOpenCodePath: vi.fn(() => '/home/user/.bun/bin:/usr/local/bin:/usr/bin'),
    // Never let a test touch the real `~/.local/share/opencode/opencode.db`.
    topUpV1SessionMigration: vi.fn(async () => ({ status: 'skipped', missing: 0, imported: 0, reason: 'no-database' })),
    getManagedOpenCodeShellEnvSnapshot: vi.fn(() => ({
      PATH: '/home/user/.bun/bin:/usr/local/bin:/usr/bin',
      SHELL_ONLY: 'yes',
      OPENCODE_PASSWORD: 'shell-password',
      OPENCODE_SERVER_PASSWORD: 'shell-password',
    })),
    ...overrides,
  });
  runtime.testState = state;
  return runtime;
};

describe('OpenCode lifecycle', () => {
  it('uses the resolved binary directly on startup and managed restart without an env override', async () => {
    delete process.env.OPENCODE_BINARY;
    const binaries = ['/bundle one/opencode-cli/opencode', '/bundle two/opencode-cli/opencode'];
    const ensureOpencodeCliEnv = vi.fn()
      .mockReturnValueOnce(binaries[0])
      .mockReturnValueOnce(binaries[1]);
    spawnMock.mockImplementation(() => {
      const child = createMockChild();
      queueMicrotask(() => child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n'));
      return child;
    });
    globalThis.fetch = vi.fn(async () => ({ ok: false }));
    const runtime = createRuntime({ ensureOpencodeCliEnv });
    const firstServer = await runtime.startOpenCode();
    runtime.testState.openCodeProcess = firstServer;
    try {
      await runtime.restartOpenCode();
      expect(firstServer.signalCode).toBe('SIGTERM');
      expect(spawnMock.mock.calls.map(([binary]) => binary)).toEqual(binaries);
      expect(runtime.testState.lastOpenCodeLaunchDiagnostics.sourceBinary).toBe(binaries[1]);
      expect(process.env.OPENCODE_BINARY).toBeUndefined();
      for (const [, , options] of spawnMock.mock.calls) {
        expect(options.env).not.toHaveProperty('OPENCODE_BINARY');
      }
      // Credential reads take variable keys from the environment the current process got.
      expect(runtime.getManagedOpenCodeProcessEnv()).toBe(spawnMock.mock.calls[1][2].env);
      expect(runtime.getManagedOpenCodeProcessEnv()).toMatchObject({ SHELL_ONLY: 'yes' });
      expect(runtime.getManagedOpenCodeLaunch()).toEqual({
        binary: binaries[1], args: [], cwd: spawnMock.mock.calls[1][2].cwd, env: spawnMock.mock.calls[1][2].env,
        wrapperType: null,
      });
    } finally {
      await runtime.testState.openCodeProcess.close();
    }
  });

  it('journals managed launch, readiness, exit and restart as fixed actions only', async () => {
    const journal = createServerDiagnosticJournal();
    spawnMock.mockImplementation(() => {
      const child = createMockChild();
      queueMicrotask(() => {
        child.stderr.emit('data', 'plugin failed: token=secret-123 /private/file\n');
        child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return child;
    });
    globalThis.fetch = vi.fn(async () => ({ ok: false }));
    const runtime = createRuntime({ diagnosticJournal: journal });
    const firstServer = await runtime.startOpenCode();
    runtime.testState.openCodeProcess = firstServer;
    try {
      await runtime.restartOpenCode();
      expect(journal.snapshot().events.map(({ action, detail }) => [action, detail])).toEqual([
        ['managed launch', 'attempt=1'],
        ['managed ready', 'attempt=1'],
        ['managed restart started', undefined],
        ['managed process exited', undefined],
        ['managed launch', 'attempt=1'],
        ['managed ready', 'attempt=1'],
        ['managed restart ready', undefined],
      ]);
      expect(spawnMock.mock.calls[0][2].env).not.toHaveProperty('OPENCODE_PRINT_LOGS');
      expect(JSON.stringify(journal.snapshot())).not.toMatch(/secret|private/);
    } finally {
      await runtime.testState.openCodeProcess.close();
    }
  });

  it('keeps OpenCode stopped when skip-start has no external target', async () => {
    const runtime = createRuntime({}, {}, {
      ENV_CONFIGURED_OPENCODE_PORT: null,
      ENV_EFFECTIVE_PORT: null,
      ENV_SKIP_OPENCODE_START: true,
    });

    await runtime.bootstrapOpenCodeAtStartup();

    expect(runtime.testState.isOpenCodeReady).toBe(false);
    expect(runtime.testState.lastOpenCodeError).toContain('Skip-start mode requires');
    expect(runtime.scheduleBootstrapRetry(vi.fn(), vi.fn())).toBe(false);
    await expect(runtime.restartOpenCode()).rejects.toThrow('Skip-start mode requires');
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('records an authoritative ready terminal event for external startup', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));
    const runtime = createRuntime({
      env: {
        ENV_CONFIGURED_OPENCODE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOST: null,
        ENV_EFFECTIVE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1',
        ENV_SKIP_OPENCODE_START: true,
      },
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
    });

    await runtime.bootstrapOpenCodeAtStartup();

    expect(recordStartupPerformanceMock).toHaveBeenCalledWith('opencode.bootstrap.ready', {
      totalDurationMs: expect.any(Number),
      outcome: 'ready',
    });
    expect(recordStartupPerformanceMock).not.toHaveBeenCalledWith(
      'opencode.bootstrap.error',
      expect.anything(),
    );
    const terminalEvents = recordStartupPerformanceMock.mock.calls.filter(([phase]) => (
      phase === 'opencode.bootstrap.ready' || phase === 'opencode.bootstrap.error'
    ));
    expect(terminalEvents).toHaveLength(1);
  });

  it('recovers an external OPENCODE_HOST connection using its configured endpoint', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));
    globalThis.fetch = fetchMock;
    const runtime = createRuntime({}, {
      openCodePort: null,
      openCodeBaseUrl: null,
      isExternalOpenCode: true,
    }, {
      ENV_CONFIGURED_OPENCODE_PORT: null,
      ENV_CONFIGURED_OPENCODE_HOST: { origin: 'http://seamus:4095', port: 4095 },
      ENV_EFFECTIVE_PORT: 4095,
    });

    await runtime.restartOpenCode();

    expect(runtime.getManagedOpenCodeProcessEnv()).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      'http://seamus:4095/api/info',
      expect.objectContaining({ method: 'GET' }),
    );
    expect(runtime.testState.openCodePort).toBe(4095);
    expect(runtime.testState.openCodeBaseUrl).toBe('http://seamus:4095');
    expect(runtime.testState.lastOpenCodeError).toBeNull();
  });

  it('retains the OPENCODE_HOST port after an external re-probe fails', async () => {
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      json: async () => null,
    }));
    const runtime = createRuntime({}, {
      openCodePort: 4095,
      openCodeBaseUrl: 'http://seamus:4095',
      isExternalOpenCode: true,
    }, {
      ENV_CONFIGURED_OPENCODE_PORT: null,
      ENV_CONFIGURED_OPENCODE_HOST: { origin: 'http://seamus:4095', port: 4095 },
      ENV_EFFECTIVE_PORT: 4095,
    });

    await expect(runtime.restartOpenCode()).rejects.toThrow(
      'External OpenCode server on port 4095 is not responding',
    );

    expect(runtime.testState.openCodePort).toBe(4095);
    expect(runtime.testState.openCodeBaseUrl).toBe('http://seamus:4095');
  });

  it('re-probes an external server that missed the startup readiness window', async () => {
    vi.useFakeTimers();
    let healthy = false;
    globalThis.fetch = vi.fn(async () => {
      if (!healthy) throw new Error('fetch failed');
      return { ok: true, json: async () => ({ version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } }) };
    });
    const runtime = createRuntime({ reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })) }, {}, {
      ENV_CONFIGURED_OPENCODE_PORT: null,
      ENV_CONFIGURED_OPENCODE_HOST: { origin: 'http://seamus:4095', port: 4095 },
      ENV_EFFECTIVE_PORT: 4095,
      ENV_SKIP_OPENCODE_START: true,
    });

    try {
      const bootstrap = runtime.bootstrapOpenCodeAtStartup();
      await vi.advanceTimersByTimeAsync(25_000);
      await bootstrap;
      expect(runtime.testState.isOpenCodeReady).toBe(false);

      healthy = true;
      await vi.advanceTimersByTimeAsync(5_000);

      expect(runtime.testState.isOpenCodeReady).toBe(true);
      expect(runtime.testState.lastOpenCodeError).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  const externalLateStartRuntime = (overrides = {}) => createRuntime(
    { reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })), ...overrides },
    {},
    {
      ENV_CONFIGURED_OPENCODE_PORT: null,
      ENV_CONFIGURED_OPENCODE_HOST: { origin: 'http://seamus:4095', port: 4095 },
      ENV_EFFECTIVE_PORT: 4095,
      ENV_SKIP_OPENCODE_START: true,
    },
  );
  const supportedInfo = { version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } };

  it('bounds an external re-probe whose body stalls, then recovers on a later one', async () => {
    vi.useFakeTimers();
    let mode = 'down';
    const probesAfterStartup = [];
    globalThis.fetch = vi.fn(async () => {
      if (mode === 'down') throw new Error('fetch failed');
      probesAfterStartup.push(mode);
      if (mode === 'gone') throw new Error('fetch failed');
      if (mode === 'stall') {
        // Headers now, the body only long after the probe's timeout.
        return { ok: true, json: () => new Promise((resolve) => setTimeout(() => resolve(supportedInfo), 7_000)) };
      }
      return { ok: true, json: async () => supportedInfo };
    });
    const runtime = externalLateStartRuntime();

    try {
      const bootstrap = runtime.bootstrapOpenCodeAtStartup();
      await vi.advanceTimersByTimeAsync(25_000);
      await bootstrap;
      expect(runtime.testState.isOpenCodeReady).toBe(false);

      mode = 'stall';
      await vi.advanceTimersByTimeAsync(5_000);
      expect(probesAfterStartup).toEqual(['stall']);
      mode = 'gone';
      // The stalled probe has given up by now; its late body must not count.
      await vi.advanceTimersByTimeAsync(9_000);
      expect(probesAfterStartup).toEqual(['stall', 'gone']);
      expect(runtime.testState.isOpenCodeReady).toBe(false);

      mode = 'healthy';
      await vi.advanceTimersByTimeAsync(1_000);

      expect(probesAfterStartup).toEqual(['stall', 'gone', 'healthy']);
      expect(runtime.testState.isOpenCodeReady).toBe(true);
      expect(runtime.testState.lastOpenCodeError).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('drops an external re-probe answer that arrives after shutdown began', async () => {
    vi.useFakeTimers();
    let mode = 'down';
    let respond = null;
    globalThis.fetch = vi.fn(async () => {
      if (mode === 'down') throw new Error('fetch failed');
      return new Promise((resolve) => {
        respond = () => resolve({ ok: true, json: async () => supportedInfo });
      });
    });
    const syncToHmrState = vi.fn();
    const runtime = externalLateStartRuntime({ syncToHmrState });

    try {
      const bootstrap = runtime.bootstrapOpenCodeAtStartup();
      await vi.advanceTimersByTimeAsync(25_000);
      await bootstrap;
      expect(runtime.testState.isOpenCodeReady).toBe(false);

      mode = 'deferred';
      await vi.advanceTimersByTimeAsync(5_000);
      expect(respond).toBeTypeOf('function');
      const hmrSyncsBefore = syncToHmrState.mock.calls.length;

      runtime.testState.isShuttingDown = true;
      respond();
      await vi.advanceTimersByTimeAsync(10_000);

      expect(runtime.testState.isOpenCodeReady).toBe(false);
      expect(syncToHmrState.mock.calls.length).toBe(hmrSyncsBefore);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not treat a configured loopback OpenCode as sharing the filesystem', async () => {
    globalThis.fetch = vi.fn(async () => Response.json({ version: '2.5.1', pid: 42, urls: [], paths: { tmp: '/tmp' } }));
    const runtime = createRuntime({ reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })) }, {}, {
      ENV_CONFIGURED_OPENCODE_HOST: { origin: 'http://localhost:4095', port: 4095 },
      ENV_EFFECTIVE_PORT: 4095,
      ENV_SKIP_OPENCODE_START: true,
    });

    await runtime.bootstrapOpenCodeAtStartup();

    expect(runtime.testState.isOpenCodeReady).toBe(true);
    expect(runtime.sharesLocalFilesystem()).toBe(false);
  });

  it('attaches to an OPENCODE_HOST running OpenCode v1 instead of starting a managed server', async () => {
    const requested = [];
    globalThis.fetch = vi.fn(async (url) => {
      const href = String(url);
      requested.push(href);
      if (href.endsWith('/global/health')) return Response.json({ healthy: true, version: '1.18.32' });
      return new Response('<html>OpenCode</html>', { headers: { 'content-type': 'text/html' } });
    });
    const runtime = createRuntime({
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
    }, {}, {
      ENV_CONFIGURED_OPENCODE_PORT: null,
      ENV_CONFIGURED_OPENCODE_HOST: { origin: 'http://seamus:4095', port: 4095 },
      ENV_EFFECTIVE_PORT: 4095,
    });

    await runtime.bootstrapOpenCodeAtStartup();

    expect(spawnMock).not.toHaveBeenCalled();
    expect(requested).toContain('http://seamus:4095/global/health');
    expect(runtime.testState.isExternalOpenCode).toBe(true);
    expect(runtime.testState.isOpenCodeReady).toBe(false);
    expect(runtime.testState.openCodeBaseUrl).toBe('http://seamus:4095');
    expect(runtime.testState.openCodePort).toBe(4095);
    expect(runtime.testState.lastOpenCodeError).toContain('1.18.32');
  });

  it('warms only the last-used directory after a successful bootstrap', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-warm-'));
    const lastUsed = path.join(root, 'worktree-a');
    const otherProject = path.join(root, 'project-b');
    await fs.mkdir(lastUsed);
    await fs.mkdir(otherProject);
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));
    globalThis.fetch = fetchMock;
    const runtime = createRuntime({
      env: {
        ENV_CONFIGURED_OPENCODE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOST: null,
        ENV_EFFECTIVE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1',
        ENV_SKIP_OPENCODE_START: true,
      },
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
      getWarmupDirectories: vi.fn(async () => [lastUsed, otherProject]),
    });

    await runtime.bootstrapOpenCodeAtStartup();
    const warmupCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/location'));
    await expect.poll(() => warmupCalls().length).toBe(1);
    const warmups = warmupCalls().map(([url, init]) => [String(url), init.headers['x-opencode-directory']]);
    // Each warmed directory boots its whole MCP fleet on OpenCode 2 (#4018).
    // v2 reads the directory from the header, and only location routes start
    // one: `/api/session` is a global list.
    expect(warmups).toEqual([
      ['http://127.0.0.1:45678/api/location', encodeURIComponent(lastUsed)],
    ]);
    // Server-side reads without a directory of their own go to the warmed one.
    expect(await runtime.getDefaultOpenCodeDirectory()).toBe(lastUsed);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('answers null once the warmed default directory is no longer usable', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-stale-'));
    const stale = path.join(root, 'worktree-a');
    await fs.mkdir(stale);
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));
    const runtime = createRuntime({
      env: {
        ENV_CONFIGURED_OPENCODE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOST: null,
        ENV_EFFECTIVE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1',
        ENV_SKIP_OPENCODE_START: true,
      },
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
      getWarmupDirectories: vi.fn(async () => [stale]),
    });

    await runtime.bootstrapOpenCodeAtStartup();
    await new Promise((resolve) => setTimeout(resolve, 100));
    // While the directory is usable, it scopes default reads.
    expect(await runtime.getDefaultOpenCodeDirectory()).toBe(stale);

    // The project directory is removed while the server keeps running. The
    // cached default must not keep being handed to OpenCode: a stale path
    // makes every directory-scoped read answer 500 (the bug behind the quota
    // endpoints' "UnexpectedStatus: 500").
    await fs.rm(stale, { recursive: true, force: true });
    expect(await runtime.getDefaultOpenCodeDirectory()).toBeNull();

    // A path that now points at a regular file is not a directory either.
    await fs.writeFile(stale, 'x');
    expect(await runtime.getDefaultOpenCodeDirectory()).toBeNull();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('scopes default reads to the chats root while no project directory is usable', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-no-project-'));
    const chats = path.join(root, 'chats');
    const project = path.join(root, 'project');
    await fs.mkdir(chats);
    await fs.mkdir(project);
    let warmup = [];
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));
    const runtime = createRuntime({
      env: {
        ENV_CONFIGURED_OPENCODE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOST: null,
        ENV_EFFECTIVE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1',
        ENV_SKIP_OPENCODE_START: true,
      },
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
      getWarmupDirectories: vi.fn(async () => warmup),
      noProjectDirectory: chats,
    });

    await runtime.bootstrapOpenCodeAtStartup();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // No project: a read without a directory would start OpenCode over the
    // whole home, its working directory.
    expect(await runtime.getDefaultOpenCodeDirectory()).toBe(chats);
    expect(globalThis.fetch.mock.calls.filter(([url]) => String(url).endsWith('/api/location'))).toEqual([]);

    // A project opened later takes over once the warmup source names it.
    warmup = [project];
    await runtime.bootstrapOpenCodeAtStartup();
    await expect.poll(() => runtime.getDefaultOpenCodeDirectory()).toBe(project);
    await fs.rm(root, { recursive: true, force: true });
  });

  // The UI stops a chat's location once the user leaves it. A read that went
  // to the chat used last at startup would start it again, every quota poll.
  it('scopes reads without a directory to the directory the user works in now', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-current-'));
    const leftChat = path.join(root, 'left-chat');
    const current = path.join(root, 'current');
    await fs.mkdir(leftChat);
    await fs.mkdir(current);
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));
    const runtime = createRuntime({
      env: {
        ENV_CONFIGURED_OPENCODE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOST: null,
        ENV_EFFECTIVE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1',
        ENV_SKIP_OPENCODE_START: true,
      },
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
      getWarmupDirectories: vi.fn(async () => [leftChat]),
    });

    await runtime.bootstrapOpenCodeAtStartup();
    await expect.poll(() => runtime.getDefaultOpenCodeDirectory()).toBe(leftChat);

    await runtime.noteCurrentDirectory(current);
    expect(await runtime.getDefaultOpenCodeDirectory()).toBe(current);

    // A directory that is not there is never sent.
    await runtime.noteCurrentDirectory(path.join(root, 'missing'));
    expect(await runtime.getDefaultOpenCodeDirectory()).toBe(current);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('advances to a currently-valid warmup directory when the cached default goes stale', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-replace-'));
    const stale = path.join(root, 'gone');
    const surviving = path.join(root, 'still-here');
    await fs.mkdir(stale);
    await fs.mkdir(surviving);
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));
    // The warm pass offered both; only the first was cached as the default.
    const runtime = createRuntime({
      env: {
        ENV_CONFIGURED_OPENCODE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOST: null,
        ENV_EFFECTIVE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1',
        ENV_SKIP_OPENCODE_START: true,
      },
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
      getWarmupDirectories: vi.fn(async () => [stale, surviving]),
    });

    await runtime.bootstrapOpenCodeAtStartup();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await runtime.getDefaultOpenCodeDirectory()).toBe(stale);

    // Removing the first still leaves a valid directory: default reads keep
    // their location scope rather than dropping it entirely.
    await fs.rm(stale, { recursive: true, force: true });
    expect(await runtime.getDefaultOpenCodeDirectory()).toBe(surviving);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('re-resolves the settings-backed default when the cached one is stale', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-refresh-'));
    const stale = path.join(root, 'old-project');
    const navigated = path.join(root, 'new-project');
    await fs.mkdir(stale);
    await fs.mkdir(navigated);
    let current = stale;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));
    const runtime = createRuntime({
      env: {
        ENV_CONFIGURED_OPENCODE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOST: null,
        ENV_EFFECTIVE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1',
        ENV_SKIP_OPENCODE_START: true,
      },
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
      // Mirrors the real dep: the warmup source answers the settings'
      // lastDirectory, which moves as the user navigates.
      getWarmupDirectories: vi.fn(async () => [current]),
    });

    await runtime.bootstrapOpenCodeAtStartup();
    // Polling the getter before the warm pass ends would start the refresh cooldown.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await runtime.getDefaultOpenCodeDirectory()).toBe(stale);

    // The user navigated to another project while the old one vanished.
    await fs.rm(stale, { recursive: true, force: true });
    current = navigated;
    // First read drops the stale default and kicks the refresh; the next read
    // sees the re-resolved, currently-valid directory and scopes to it.
    expect(await runtime.getDefaultOpenCodeDirectory()).toBeNull();
    await expect.poll(() => runtime.getDefaultOpenCodeDirectory()).toBe(navigated);
    await fs.rm(root, { recursive: true, force: true });
  });

  // Windows chmod only toggles the read-only attribute, and root ignores the
  // permission bits, so neither can take read/execute away from a directory.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('treats a directory without read/execute permission as unusable', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-perm-'));
    const locked = path.join(root, 'locked');
    await fs.mkdir(locked);
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));
    const runtime = createRuntime({
      env: {
        ENV_CONFIGURED_OPENCODE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOST: null,
        ENV_EFFECTIVE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1',
        ENV_SKIP_OPENCODE_START: true,
      },
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
      getWarmupDirectories: vi.fn(async () => [locked]),
    });

    await runtime.bootstrapOpenCodeAtStartup();
    await expect.poll(() => runtime.getDefaultOpenCodeDirectory()).toBe(locked);

    // OpenCode answers 500 FileSystem.realPath for a directory it cannot read
    // or traverse, same as for a missing one, so it must not be sent.
    await fs.chmod(locked, 0o000);
    try {
      expect(await runtime.getDefaultOpenCodeDirectory()).toBeNull();
    } finally {
      await fs.chmod(locked, 0o755);
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('does not scope the restart agent check to a directory that went stale', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-agent-'));
    const stale = path.join(root, 'worktree-a');
    await fs.mkdir(stale);
    const requested = [];
    globalThis.fetch = vi.fn(async (url, init) => {
      requested.push([String(url), init?.headers?.['x-opencode-directory'] ?? null]);
      if (String(url).endsWith('/api/info')) {
        return { ok: true, json: async () => ({ version: '2.2.5', pid: 1, urls: [], paths: { tmp: '/tmp' } }) };
      }
      return { ok: true, json: async () => ({ data: [{ id: 'build' }] }) };
    });
    const runtime = createRuntime({
      env: {
        ENV_CONFIGURED_OPENCODE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOST: null,
        ENV_EFFECTIVE_PORT: 45678,
        ENV_CONFIGURED_OPENCODE_HOSTNAME: '127.0.0.1',
        ENV_SKIP_OPENCODE_START: true,
      },
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
      getWarmupDirectories: vi.fn(async () => [stale]),
    });

    await runtime.bootstrapOpenCodeAtStartup();
    await new Promise((resolve) => setTimeout(resolve, 0));

    await fs.rm(stale, { recursive: true, force: true });
    await expect(runtime.waitForAgentPresence('build', 500, 50)).resolves.toBeUndefined();

    const agentChecks = requested.filter(([url]) => url.endsWith('/api/agent'));
    expect(agentChecks.length).toBeGreaterThan(0);
    expect(agentChecks.every(([, directory]) => directory === null)).toBe(true);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('records an authoritative error terminal event when bootstrap fails', async () => {
    const runtime = createRuntime({
      syncFromHmrState: vi.fn(() => {
        throw new Error('bootstrap failed');
      }),
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
    });

    await runtime.bootstrapOpenCodeAtStartup();

    expect(recordStartupPerformanceMock).toHaveBeenCalledWith('opencode.bootstrap.error', {
      totalDurationMs: expect.any(Number),
      outcome: 'error',
    });
    expect(recordStartupPerformanceMock).not.toHaveBeenCalledWith(
      'opencode.bootstrap.ready',
      expect.anything(),
    );
    const terminalEvents = recordStartupPerformanceMock.mock.calls.filter(([phase]) => (
      phase === 'opencode.bootstrap.ready' || phase === 'opencode.bootstrap.error'
    ));
    expect(terminalEvents).toHaveLength(1);
  });

  describe('bootstrap retry', () => {
    const failingBootstrapRuntime = (error, stateOverrides) => createRuntime({
      syncFromHmrState: vi.fn(() => {
        throw error;
      }),
      reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
    }, stateOverrides);

    afterEach(() => {
      vi.useRealTimers();
    });

    it('keeps retrying a failed managed start at growing intervals', async () => {
      vi.useFakeTimers();
      const runtime = failingBootstrapRuntime(new Error('listener unavailable'));
      const bootstrap = vi.fn(async () => {
        await runtime.bootstrapOpenCodeAtStartup();
        runtime.scheduleBootstrapRetry(bootstrap);
      });

      await runtime.bootstrapOpenCodeAtStartup();
      expect(runtime.scheduleBootstrapRetry(bootstrap)).toBe(true);

      await vi.advanceTimersByTimeAsync(4_999);
      expect(bootstrap).toHaveBeenCalledTimes(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(bootstrap).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(bootstrap).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(30_000 + 60_000 + 60_000);
      expect(bootstrap).toHaveBeenCalledTimes(5);
    });

    it('makes a restart asked for during a retry wait for it and then really restart', async () => {
      vi.useFakeTimers();
      const runtime = failingBootstrapRuntime(new Error('listener unavailable'));
      const retryRun = Promise.withResolvers();
      await runtime.bootstrapOpenCodeAtStartup();
      runtime.scheduleBootstrapRetry(() => retryRun.promise, vi.fn());
      await vi.advanceTimersByTimeAsync(5_000);

      const child = createMockChild();
      spawnMock.mockImplementationOnce(() => {
        queueMicrotask(() => child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n'));
        return child;
      });
      const restart = runtime.restartOpenCode();
      await vi.advanceTimersByTimeAsync(0);
      expect(spawnMock).not.toHaveBeenCalled();

      retryRun.resolve();
      await vi.advanceTimersByTimeAsync(10_000);
      await restart;
      expect(spawnMock).toHaveBeenCalledTimes(1);
      await runtime.testState.openCodeProcess.close();
    });

    it('waits for a restart in flight before retrying', async () => {
      vi.useFakeTimers();
      const runtime = failingBootstrapRuntime(new Error('listener unavailable'));
      const bootstrap = vi.fn(async () => {});
      await runtime.bootstrapOpenCodeAtStartup();
      runtime.scheduleBootstrapRetry(bootstrap, vi.fn());

      const restart = Promise.withResolvers();
      runtime.testState.currentRestartPromise = restart.promise;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(bootstrap).not.toHaveBeenCalled();

      runtime.testState.currentRestartPromise = null;
      restart.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(bootstrap).toHaveBeenCalledTimes(1);
    });

    it('starts nothing when a restart has started OpenCode before the retry fires', async () => {
      vi.useFakeTimers();
      const runtime = failingBootstrapRuntime(new Error('listener unavailable'));
      const bootstrap = vi.fn(async () => {});
      const onAlreadyRunning = vi.fn();
      await runtime.bootstrapOpenCodeAtStartup();
      runtime.scheduleBootstrapRetry(bootstrap, onAlreadyRunning);

      runtime.testState.openCodeProcess = { close: vi.fn() };
      await vi.advanceTimersByTimeAsync(5_000);

      expect(bootstrap).not.toHaveBeenCalled();
      expect(onAlreadyRunning).toHaveBeenCalledTimes(1);
    });

    it('keeps the last error readable while a retry runs', async () => {
      const backoff = shortenTimer(750, 1);
      onTestFinished(() => backoff.mockRestore());
      const startFailure = new Error('spawn opencode ENOENT');
      const applyOpencodeBinaryFromSettings = vi.fn(async () => {
        expect(runtime.testState.lastOpenCodeError).toBe('earlier failure');
        throw startFailure;
      });
      const runtime = createRuntime({
        applyOpencodeBinaryFromSettings,
        reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
      }, { lastOpenCodeError: 'earlier failure' }, { ENV_CONFIGURED_OPENCODE_PORT: null, ENV_EFFECTIVE_PORT: null });

      await runtime.bootstrapOpenCodeAtStartup();

      expect(applyOpencodeBinaryFromSettings).toHaveBeenCalled();
      expect(runtime.testState.lastOpenCodeError).toBe(startFailure.message);
    });

    it('schedules nothing after a successful start', async () => {
      const runtime = createRuntime({
        reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
      }, { openCodeProcess: { close: vi.fn() }, openCodePort: 45678 });
      await runtime.bootstrapOpenCodeAtStartup();
      expect(runtime.scheduleBootstrapRetry(vi.fn())).toBe(false);
    });

    describe('after a failed restart', () => {
      const exitedProcess = () => ({ pid: null, exitCode: 1, signalCode: null, close: vi.fn(async () => {}) });
      const failingSpawn = () => {
        const child = createMockChild();
        queueMicrotask(() => {
          child.exitCode = 1;
          child.emit('exit', 1, null);
        });
        return child;
      };
      const servingSpawn = () => {
        const child = createMockChild();
        queueMicrotask(() => child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n'));
        return child;
      };
      const crashedRuntime = (stateOverrides = {}) => {
        globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => null }));
        vi.spyOn(console, 'error').mockImplementation(() => {});
        return createRuntime({}, { openCodeProcess: exitedProcess(), ...stateOverrides }, { ENV_EFFECTIVE_PORT: null });
      };

      it('keeps starting OpenCode at growing intervals until it comes up, then stops', async () => {
        vi.useFakeTimers();
        const outcomes = [false, false, false, false, false, false, true];
        spawnMock.mockImplementation(() => (outcomes.shift() ? servingSpawn() : failingSpawn()));
        const runtime = crashedRuntime();

        // Each failed restart makes its two quick attempts 750 ms apart; the wait counts from its end.
        const at = async (ms, spawns) => {
          await vi.advanceTimersByTimeAsync(ms - Date.now());
          expect(spawnMock).toHaveBeenCalledTimes(spawns);
        };
        vi.setSystemTime(0);
        void runtime.triggerHealthCheck();
        await at(2_000, 2);
        expect(runtime.testState.openCodeProcess).toBeNull();
        await at(5_500, 2);
        await at(7_000, 4);
        await at(21_000, 4);
        await at(23_000, 6);
        await at(52_000, 6);
        await at(53_000, 7);
        expect(runtime.testState.openCodeProcess).not.toBeNull();

        await vi.advanceTimersByTimeAsync(5 * 60_000);
        expect(spawnMock).toHaveBeenCalledTimes(7);
        await runtime.testState.openCodeProcess.close();
      });

      it('starts the wait over at 5 seconds after OpenCode has come up once', async () => {
        vi.useFakeTimers();
        spawnMock.mockImplementation(failingSpawn);
        const runtime = crashedRuntime();
        void runtime.triggerHealthCheck();
        await vi.advanceTimersByTimeAsync(23_000);
        expect(spawnMock).toHaveBeenCalledTimes(6);

        spawnMock.mockImplementation(servingSpawn);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(spawnMock).toHaveBeenCalledTimes(7);

        spawnMock.mockImplementation(failingSpawn);
        runtime.testState.openCodeProcess = exitedProcess();
        runtime.testState.openCodePort = null;
        void runtime.triggerHealthCheck();
        await vi.advanceTimersByTimeAsync(2_000);
        expect(spawnMock).toHaveBeenCalledTimes(9);
        await vi.advanceTimersByTimeAsync(5_000);
        expect(spawnMock).toHaveBeenCalledTimes(11);
      });

      it('lets Restart OpenCode start it during the wait without a second start when the wait ends', async () => {
        vi.useFakeTimers();
        spawnMock.mockImplementation(failingSpawn);
        const runtime = crashedRuntime();
        void runtime.triggerHealthCheck();
        await vi.advanceTimersByTimeAsync(2_000);
        expect(spawnMock).toHaveBeenCalledTimes(2);

        spawnMock.mockImplementation(servingSpawn);
        const manual = runtime.restartOpenCode('user-restart');
        await vi.advanceTimersByTimeAsync(1_000);
        await manual;
        expect(spawnMock).toHaveBeenCalledTimes(3);

        await vi.advanceTimersByTimeAsync(5 * 60_000);
        expect(spawnMock).toHaveBeenCalledTimes(3);
        await runtime.testState.openCodeProcess.close();
      });

      it('stops trying once the server shuts down', async () => {
        vi.useFakeTimers();
        spawnMock.mockImplementation(failingSpawn);
        const runtime = crashedRuntime();
        void runtime.triggerHealthCheck();
        await vi.advanceTimersByTimeAsync(2_000);
        expect(spawnMock).toHaveBeenCalledTimes(2);

        runtime.testState.isShuttingDown = true;
        await vi.advanceTimersByTimeAsync(5 * 60_000);
        expect(spawnMock).toHaveBeenCalledTimes(2);
      });

      it('adds no second retry chain when the first start is already being retried', async () => {
        vi.useFakeTimers();
        spawnMock.mockImplementation(failingSpawn);
        const runtime = crashedRuntime({ openCodeProcess: null });
        const bootstrap = vi.fn(async () => {
          await runtime.bootstrapOpenCodeAtStartup();
          runtime.scheduleBootstrapRetry(bootstrap, vi.fn());
        });
        const startup = bootstrap();
        await vi.advanceTimersByTimeAsync(2_000);
        await startup;
        expect(spawnMock).toHaveBeenCalledTimes(2);

        const manual = expect(runtime.restartOpenCode('user-restart')).rejects.toThrow();
        await vi.advanceTimersByTimeAsync(2_000);
        await manual;
        expect(spawnMock).toHaveBeenCalledTimes(4);

        // Once the waits reach a minute, one chain starts OpenCode once a minute, two attempts each.
        await vi.advanceTimersByTimeAsync(5 * 60_000);
        const before = spawnMock.mock.calls.length;
        await vi.advanceTimersByTimeAsync(5 * 60_000);
        expect(spawnMock.mock.calls.length - before).toBe(10);
      });

      it('leaves an external OpenCode that stopped answering alone', async () => {
        vi.useFakeTimers();
        const runtime = crashedRuntime({ openCodeProcess: null, isExternalOpenCode: true, openCodePort: 4096 });
        const restart = expect(runtime.restartOpenCode()).rejects.toThrow('is not responding');
        await vi.advanceTimersByTimeAsync(5_000);
        await restart;
        const probes = globalThis.fetch.mock.calls.length;

        await vi.advanceTimersByTimeAsync(5 * 60_000);
        expect(globalThis.fetch).toHaveBeenCalledTimes(probes);
        expect(spawnMock).not.toHaveBeenCalled();
      });
    });

    it('does not retry a binary the user has to change, an external server or a shutdown', async () => {
      const rejected = Object.assign(new Error('binary not found'), { code: 'OPENCODE_BINARY_INVALID' });
      const cases = [
        failingBootstrapRuntime(rejected),
        failingBootstrapRuntime(new Error('down'), { isExternalOpenCode: true }),
        failingBootstrapRuntime(new Error('down'), { isShuttingDown: true }),
      ];
      for (const runtime of cases) {
        await runtime.bootstrapOpenCodeAtStartup();
        expect(runtime.scheduleBootstrapRetry(vi.fn())).toBe(false);
      }
    });
  });

  it('does not count rapid transport-triggered checks as independent health failures', async () => {
    const close = vi.fn(async () => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let now = 1;
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      json: async () => null,
    }));
    const runtime = createRuntime({ now: () => now }, {
      openCodePort: 45678,
      openCodeProcess: {
        pid: null,
        exitCode: null,
        signalCode: null,
        close,
      },
      isOpenCodeReady: true,
    });

    for (let attempt = 0; attempt < 25; attempt += 1) {
      await runtime.triggerHealthCheck();
    }

    expect(close).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);

    now += 15_000;
    await runtime.triggerHealthCheck();

    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('(2/20)'));
    warn.mockRestore();
  });

  it.each([
    {
      name: 'timeout',
      expectedClass: 'timeout',
      fetchResult: () => {
        const error = new Error('The operation was aborted');
        error.name = 'AbortError';
        throw error;
      },
    },
    {
      name: 'connection refusal',
      expectedClass: 'connection_refused',
      fetchResult: () => {
        const error = new Error('connect ECONNREFUSED 127.0.0.1:45678');
        error.code = 'ECONNREFUSED';
        throw error;
      },
    },
    {
      name: 'invalid JSON',
      expectedClass: 'invalid_response',
      fetchResult: () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError('Unexpected token');
        },
      }),
    },
  ])('classifies and stores a counted $name health failure', async ({ expectedClass, fetchResult }) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    globalThis.fetch = vi.fn(fetchResult);
    const runtime = createRuntime({}, {
      openCodePort: 45678,
      openCodeProcess: {
        pid: process.pid,
        exitCode: null,
        signalCode: null,
        close: vi.fn(async () => {}),
      },
      isOpenCodeReady: true,
    });

    await runtime.triggerHealthCheck();

    expect(runtime.testState.lastOpenCodeHealthFailure).toEqual({
      class: expectedClass,
      detail: expect.any(String),
      at: expect.any(String),
      source: 'immediate',
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`class=${expectedClass}`));
    warn.mockRestore();
  });

  it('does not mistake a live managed process wrapper for an exited child', async () => {
    const close = vi.fn(async () => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      json: async () => null,
    }));
    const runtime = createRuntime({}, {
      openCodePort: 45678,
      openCodeProcess: {
        pid: process.pid,
        close,
      },
      isOpenCodeReady: true,
    });

    await runtime.triggerHealthCheck();

    expect(close).not.toHaveBeenCalled();
    expect(spawnMock).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('(1/20)'));
    warn.mockRestore();
  });

  it('restarts an exited managed process without waiting for the failure interval', async () => {
    const close = vi.fn(async () => {});
    const replacement = createMockChild();
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      json: async () => null,
    }));
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        replacement.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return replacement;
    });
    const runtime = createRuntime({}, {
      openCodePort: 45678,
      openCodeProcess: {
        pid: null,
        exitCode: 1,
        signalCode: null,
        close,
      },
    });

    await runtime.triggerHealthCheck();

    expect(close).toHaveBeenCalledTimes(1);
    expect(spawnMock).toHaveBeenCalledTimes(1);
  });

  it('calls onOpenCodeRestarted after a successful managed restart', async () => {
    const close = vi.fn(async () => {});
    const replacement = createMockChild();
    const onOpenCodeRestarted = vi.fn();
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      json: async () => null,
    }));
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        replacement.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return replacement;
    });
    const runtime = createRuntime({ onOpenCodeRestarted }, {
      openCodePort: 45678,
      openCodeProcess: {
        pid: null,
        exitCode: 1,
        signalCode: null,
        close,
      },
    });

    await runtime.triggerHealthCheck();

    expect(close).toHaveBeenCalledTimes(1);
    expect(spawnMock).toHaveBeenCalledTimes(1);
    // The restart completed on a (possibly new) port — the event-stream
    // upstreams must rebind so the UI keeps receiving events (#2638).
    expect(onOpenCodeRestarted).toHaveBeenCalledTimes(1);
  });

  it('retains post-listen stderr and exited process diagnostics across restart', async () => {
    const firstChild = createMockChild();
    const replacement = createMockChild();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => null,
    }));
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        firstChild.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return firstChild;
    });
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        replacement.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return replacement;
    });
    const runtime = createRuntime();
    const server = await runtime.startOpenCode();
    runtime.testState.openCodeProcess = server;

    firstChild.stderr.emit(
      'data',
      `${'x'.repeat(40 * 1024)}\ntoken=runtime-secret\nruntime worker failed after startup\n`,
    );
    firstChild.exitCode = 7;
    firstChild.emit('exit', 7, null);

    expect(server.exitCode).toBe(7);
    expect(Buffer.byteLength(server.stderrTail)).toBeLessThanOrEqual(32 * 1024);
    expect(server.stderrTail).not.toContain('runtime-secret');
    expect(server.stderrTail).toContain('runtime worker failed after startup');

    await runtime.triggerHealthCheck();

    expect(runtime.testState.lastOpenCodeRestartDiagnostics).toEqual({
      reason: 'immediate-process-exited',
      healthFailure: null,
      process: {
        pid: 12345,
        exitCode: 7,
        signalCode: null,
        stderrTail: expect.stringContaining('runtime worker failed after startup'),
        alive: false,
      },
      busySessionCount: 0,
      at: expect.any(String),
    });
    expect(runtime.testState.lastManagedOpenCodeProcess).toEqual({
      pid: 12345,
      exitCode: 7,
      signalCode: null,
      stderrTail: expect.stringContaining('runtime worker failed after startup'),
    });

    await runtime.testState.openCodeProcess.close();
    warn.mockRestore();
  });

  it('redacts Authorization scheme credentials from stderr diagnostics', async () => {
    const firstChild = createMockChild();
    const replacement = createMockChild();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => null,
    }));
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        firstChild.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return firstChild;
    });
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        replacement.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return replacement;
    });
    const runtime = createRuntime();
    const server = await runtime.startOpenCode();
    runtime.testState.openCodeProcess = server;

    firstChild.stderr.emit(
      'data',
      'request rejected: Authorization: Basic dXNlcjpwYXNz\n'
      + 'authorization: basic bG93ZXI6Y2FzZQ==\n'
      + 'Authorization: Bearer fake-bearer-token-value\n'
      + 'falling back to basic health monitor\n'
      + 'runtime worker failed after startup\n',
    );
    firstChild.exitCode = 7;
    firstChild.emit('exit', 7, null);

    expect(server.stderrTail).not.toContain('dXNlcjpwYXNz');
    expect(server.stderrTail).not.toContain('bG93ZXI6Y2FzZQ');
    expect(server.stderrTail).not.toContain('fake-bearer-token-value');
    expect(server.stderrTail).toContain('falling back to basic health monitor');
    expect(server.stderrTail).toContain('runtime worker failed after startup');

    await runtime.triggerHealthCheck();

    const diagnosticsTail = runtime.testState.lastOpenCodeRestartDiagnostics.process.stderrTail;
    expect(diagnosticsTail).not.toContain('dXNlcjpwYXNz');
    expect(diagnosticsTail).not.toContain('bG93ZXI6Y2FzZQ');
    expect(diagnosticsTail).not.toContain('fake-bearer-token-value');
    expect(diagnosticsTail).toContain('falling back to basic health monitor');
    expect(diagnosticsTail).toContain('runtime worker failed after startup');

    await runtime.testState.openCodeProcess.close();
    warn.mockRestore();
  });

  it('does not call onOpenCodeRestarted when a managed restart fails', async () => {
    const backoff = shortenTimer(750, 1);
    onTestFinished(() => backoff.mockRestore());
    const close = vi.fn(async () => {});
    const onOpenCodeRestarted = vi.fn();
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      json: async () => null,
    }));
    spawnMock.mockImplementation(() => {
      const child = createMockChild();
      queueMicrotask(() => {
        child.emit('error', new Error('spawn failed'));
      });
      return child;
    });
    const runtime = createRuntime({ onOpenCodeRestarted }, {
      openCodePort: 45678,
      openCodeProcess: {
        pid: null,
        exitCode: 1,
        signalCode: null,
        close,
      },
    });

    // triggerHealthCheck logs instead of rethrowing; call restartOpenCode
    // directly to observe the failure result.
    await expect(runtime.restartOpenCode()).rejects.toThrow();

    expect(onOpenCodeRestarted).not.toHaveBeenCalled();
  });

  it('runs a whileStopped task between stopping and starting managed OpenCode', async () => {
    const order = [];
    const close = vi.fn(async () => { order.push('close'); });
    globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => null }));
    spawnMock.mockImplementationOnce(() => {
      order.push('spawn');
      const child = createMockChild();
      queueMicrotask(() => child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n'));
      return child;
    });
    const runtime = createRuntime({}, {
      openCodePort: 45678,
      openCodeProcess: { pid: null, exitCode: null, signalCode: null, close },
    });

    await runtime.restartOpenCode('opencode-upgrade', { whileStopped: async () => { order.push('task'); } });

    expect(order).toEqual(['close', 'task', 'spawn']);
    await runtime.testState.openCodeProcess.close();
  });

  it('starts managed OpenCode again when the whileStopped task fails, then reports the failure', async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => null }));
    spawnMock.mockImplementationOnce(() => {
      const child = createMockChild();
      queueMicrotask(() => child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n'));
      return child;
    });
    const runtime = createRuntime({}, {
      openCodePort: 45678,
      openCodeProcess: { pid: null, exitCode: null, signalCode: null, close: vi.fn(async () => {}) },
    });

    await expect(runtime.restartOpenCode('opencode-upgrade', {
      whileStopped: async () => { throw new Error('upgrade failed'); },
    })).rejects.toThrow('upgrade failed');

    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(runtime.testState.isOpenCodeReady).toBe(true);
    expect(runtime.testState.lastOpenCodeError).toBeNull();
    await runtime.testState.openCodeProcess.close();
  });

  it('launches managed OpenCode with the managed PATH', async () => {
    delete process.env.OPENCODE_BINARY;
    const child = createMockChild();
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return child;
    });

    const runtime = createRuntime();
    const server = await runtime.startOpenCode();
    const [binary, args, options] = spawnMock.mock.calls[0];

    expect(binary).toBe('opencode');
    expect(args).toEqual(['serve', '--hostname', '127.0.0.1', '--port', '45678']);
    expect(options.env.PATH).toBe('/home/user/.bun/bin:/usr/local/bin:/usr/bin');
    expect(options.env.SHELL_ONLY).toBe('yes');
    expect(options.env.OPENCODE_PASSWORD).toBe('password');
    expect(options.env.OPENCODE_SERVER_PASSWORD).toBe('password');
    expect(options.env.OPENCODE_CLIENT).toBe('openchamber');
    expect(server.exitCode).toBeNull();
    expect(server.signalCode).toBeNull();

    await server.close();
    expect(server.signalCode).toBe('SIGTERM');
  });

  it('launches the bundled server through its launch spec on every platform', async () => {
    delete process.env.OPENCODE_BINARY;
    const child = createMockChild();
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', 'server listening on http://127.0.0.1:45678\n');
      });
      return child;
    });
    const entry = '/Applications/OpenChamber.app/Contents/Resources/opencode-server/serve.mjs';
    const runtime = createRuntime({
      ensureOpencodeCliEnv: vi.fn(() => entry),
      resolveManagedOpenCodeLaunchSpec: vi.fn((binary) => (binary === entry
        ? { binary: '/Applications/OpenChamber.app/Contents/MacOS/OpenChamber', args: [entry], env: { ELECTRON_RUN_AS_NODE: '1' }, wrapperType: 'bundled-server' }
        : { binary, args: [], wrapperType: null })),
    });

    const server = await runtime.startOpenCode();
    const [binary, args, options] = spawnMock.mock.calls[0];

    expect(binary).toBe('/Applications/OpenChamber.app/Contents/MacOS/OpenChamber');
    expect(args).toEqual([entry, 'serve', ...(process.platform === 'win32' ? ['--stdio'] : []), '--hostname', '127.0.0.1', '--port', '45678']);
    expect(options.env.ELECTRON_RUN_AS_NODE).toBe('1');
    expect(options.env.OPENCODE_SERVER_PASSWORD).toBe('password');

    await server.close();
  });

  it('launches managed OpenCode on the configured bind hostname', async () => {
    delete process.env.OPENCODE_BINARY;
    const child = createMockChild();
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', 'opencode server listening on http://0.0.0.0:45678\n');
      });
      return child;
    });

    const runtime = createRuntime({}, {}, { ENV_CONFIGURED_OPENCODE_HOSTNAME: '0.0.0.0' });
    const server = await runtime.startOpenCode();
    const [binary, args] = spawnMock.mock.calls[0];

    expect(binary).toBe('opencode');
    expect(args).toEqual(['serve', '--hostname', '0.0.0.0', '--port', '45678']);

    await server.close();
    expect(server.signalCode).toBe('SIGTERM');
  });

  it('removes AppImage launcher entries from the managed OpenCode launch env', async () => {
    delete process.env.OPENCODE_BINARY;
    const previous = { APPDIR: process.env.APPDIR, LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH };
    process.env.APPDIR = '/tmp/.mount_OpenChAbC123';
    process.env.LD_LIBRARY_PATH = '/tmp/.mount_OpenChAbC123/usr/lib:/opt/x:';
    const child = createMockChild();
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return child;
    });

    try {
      const runtime = createRuntime();
      const server = await runtime.startOpenCode();
      const [, , options] = spawnMock.mock.calls[0];

      expect(options.env.LD_LIBRARY_PATH).toBe('/opt/x');

      await server.close();
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('strips AppImage ARGV0 from managed OpenCode launch env', async () => {
    delete process.env.OPENCODE_BINARY;
    const previousArgv0 = process.env.ARGV0;
    process.env.ARGV0 = '/path/to/OpenChamber/OpenChamber-1.17.2-linux-x86_64.AppImage';
    const child = createMockChild();
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return child;
    });

    try {
      const runtime = createRuntime({
        getManagedOpenCodeShellEnvSnapshot: vi.fn(() => ({
          PATH: '/home/user/.bun/bin:/usr/local/bin:/usr/bin',
          ARGV0: '/leaked/from/shell/snapshot.AppImage',
          SHELL_ONLY: 'yes',
        })),
      });
      const server = await runtime.startOpenCode();
      const [, , options] = spawnMock.mock.calls[0];

      expect(options.env).not.toHaveProperty('ARGV0');
      expect(options.env.SHELL_ONLY).toBe('yes');
      expect(options.env.PATH).toBe('/home/user/.bun/bin:/usr/local/bin:/usr/bin');

      await server.close();
    } finally {
      if (previousArgv0 === undefined) delete process.env.ARGV0;
      else process.env.ARGV0 = previousArgv0;
    }
  });

  it('passes the user variables to OpenCode under the variables OpenChamber owns', async () => {
    const child = createMockChild();
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return child;
    });
    const getUserEnvironment = vi.fn(() => ({
      DATABASE_URL: 'postgres://db',
      PATH: '/opt/tools/bin',
      OPENCODE_PASSWORD: 'user-password',
      OPENCHAMBER_AGENT_TOOL_TOKEN: 'user-token',
      OPENCHAMBER_PLUGIN_KEY_FILE: '/unmanaged/key',
      OPENCHAMBER_PLUGIN_SECRETS_DIR: '/unmanaged/data',
    }));
    const getManagedOpenCodeEnv = vi.fn(async () => ({ OPENCHAMBER_AGENT_TOOL_TOKEN: 'ephemeral' }));

    const runtime = createRuntime({ getUserEnvironment, getManagedOpenCodeEnv });
    const server = await runtime.startOpenCode();
    const [, , options] = spawnMock.mock.calls[0];

    expect(options.env.DATABASE_URL).toBe('postgres://db');
    expect(options.env.OPENCHAMBER_PLUGIN_KEY_FILE).toBeUndefined();
    expect(options.env.OPENCHAMBER_PLUGIN_SECRETS_DIR).toBeUndefined();
    expect(options.env.PATH).toBe('/opt/tools/bin:/home/user/.bun/bin:/usr/local/bin:/usr/bin');
    expect(options.env.OPENCODE_PASSWORD).toBe('password');
    expect(options.env.OPENCHAMBER_AGENT_TOOL_TOKEN).toBe('ephemeral');
    expect(runtime.getManagedOpenCodeProcessEnv().DATABASE_URL).toBe('postgres://db');
    // The replaced values are recorded as OpenChamber's; the user's are not.
    const injected = injectedEnvKeys(options.env);
    for (const key of ['OPENCODE_PASSWORD', 'OPENCODE_SERVER_PASSWORD', 'OPENCHAMBER_AGENT_TOOL_TOKEN']) {
      expect(injected.has(key)).toBe(true);
    }
    expect(injected.has('DATABASE_URL')).toBe(false);
    expect(injected.has('PATH')).toBe(false);

    await server.close();
  });

  it('adds managed OpenChamber tool environment without allowing it to replace launch invariants', async () => {
    const child = createMockChild();
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return child;
    });
    const getManagedOpenCodeEnv = vi.fn(async () => ({
      OPENCODE_CONFIG_CONTENT: '{"plugin":["file:///tool.js"]}',
      OPENCHAMBER_PLUGIN_KEY_FILE: '/run/secrets/plugin-key',
      OPENCHAMBER_PLUGIN_SECRETS_DIR: '/managed/data',
      OPENCHAMBER_AGENT_TOOL_TOKEN: 'ephemeral',
      PATH: '/untrusted/path',
      OPENCODE_PASSWORD: 'untrusted-password',
      OPENCODE_SERVER_PASSWORD: 'untrusted-password',
    }));

    const runtime = createRuntime({ getManagedOpenCodeEnv });
    const server = await runtime.startOpenCode();
    const [, , options] = spawnMock.mock.calls[0];

    expect(getManagedOpenCodeEnv).toHaveBeenCalledOnce();
    expect(options.env.OPENCODE_CONFIG_CONTENT).toBe('{"plugin":["file:///tool.js"]}');
    expect(options.env.OPENCHAMBER_PLUGIN_KEY_FILE).toBe('/run/secrets/plugin-key');
    expect(options.env.OPENCHAMBER_PLUGIN_SECRETS_DIR).toBe('/managed/data');
    expect(options.env.OPENCHAMBER_AGENT_TOOL_TOKEN).toBe('ephemeral');
    expect(options.env.PATH).toBe('/home/user/.bun/bin:/usr/local/bin:/usr/bin');
    expect(options.env.OPENCODE_PASSWORD).toBe('password');
    expect(options.env.OPENCODE_SERVER_PASSWORD).toBe('password');

    await server.close();
  });

  it('mirrors Google credential env aliases into the managed OpenCode environment', async () => {
    const previousGemini = process.env.GEMINI_API_KEY;
    const previousGoogleGen = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    const previousGoogle = process.env.GOOGLE_API_KEY;
    process.env.GEMINI_API_KEY = 'AIza-from-gemini';
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    try {
      const child = createMockChild();
      spawnMock.mockImplementationOnce(() => {
        queueMicrotask(() => {
          child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
        });
        return child;
      });

      const runtime = createRuntime();
      const server = await runtime.startOpenCode();
      const [, , options] = spawnMock.mock.calls[0];

      expect(options.env.GEMINI_API_KEY).toBe('AIza-from-gemini');
      expect(options.env.GOOGLE_API_KEY).toBe('AIza-from-gemini');
      expect(options.env.GOOGLE_GENERATIVE_AI_API_KEY).toBe('AIza-from-gemini');

      await server.close();
    } finally {
      if (typeof previousGemini === 'string') {
        process.env.GEMINI_API_KEY = previousGemini;
      } else {
        delete process.env.GEMINI_API_KEY;
      }
      if (typeof previousGoogleGen === 'string') {
        process.env.GOOGLE_GENERATIVE_AI_API_KEY = previousGoogleGen;
      } else {
        delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
      }
      if (typeof previousGoogle === 'string') {
        process.env.GOOGLE_API_KEY = previousGoogle;
      } else {
        delete process.env.GOOGLE_API_KEY;
      }
    }
  });

  it('falls back to buildAugmentedPath when buildManagedOpenCodePath is not provided', async () => {
    delete process.env.OPENCODE_BINARY;
    const child = createMockChild();
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return child;
    });

    const runtime = createRuntime({
      buildManagedOpenCodePath: undefined,
      buildAugmentedPath: vi.fn(() => '/home/user/.cargo/bin:/usr/local/bin'),
    });
    const server = await runtime.startOpenCode();
    const [, , options] = spawnMock.mock.calls[0];

    expect(options.env.PATH).toBe('/home/user/.cargo/bin:/usr/local/bin');

    await server.close();
  });

  it('falls back to process.env.PATH when neither build function is provided', async () => {
    delete process.env.OPENCODE_BINARY;
    process.env.PATH = '/usr/bin:/bin';
    const child = createMockChild();
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return child;
    });

    const runtime = createRuntime({
      buildManagedOpenCodePath: undefined,
      buildAugmentedPath: undefined,
    });
    const server = await runtime.startOpenCode();
    const [, , options] = spawnMock.mock.calls[0];

    expect(options.env.PATH).toBe('/usr/bin:/bin');

    await server.close();
  });

  it('reports the binary when managed OpenCode exits before becoming ready', async () => {
    const backoff = shortenTimer(750, 1);
    onTestFinished(() => backoff.mockRestore());
    delete process.env.OPENCODE_BINARY;
    const firstChild = createMockChild();
    const secondChild = createMockChild();
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        firstChild.emit('exit', null, 'SIGTERM');
      });
      return firstChild;
    });
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        secondChild.emit('exit', null, 'SIGTERM');
      });
      return secondChild;
    });

    const runtime = createRuntime();

    await expect(runtime.startOpenCode()).rejects.toThrow('OpenCode process exited before serving with signal SIGTERM. Binary used: opencode. No stdout/stderr captured');
    expect(spawnMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry managed startup when the configured OpenCode binary is invalid', async () => {
    delete process.env.OPENCODE_BINARY;
    const error = new Error('Configured OpenCode binary not found: /missing/opencode');
    error.code = 'OPENCODE_BINARY_INVALID';
    const applyOpencodeBinaryFromSettings = vi.fn(async () => {
      throw error;
    });

    const runtime = createRuntime({ applyOpencodeBinaryFromSettings });

    await expect(runtime.startOpenCode()).rejects.toThrow('Configured OpenCode binary not found: /missing/opencode');
    expect(applyOpencodeBinaryFromSettings).toHaveBeenCalledTimes(1);
    expect(applyOpencodeBinaryFromSettings).toHaveBeenCalledWith({ strict: true });
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it('retries managed OpenCode startup once after a pre-ready exit', async () => {
    const backoff = shortenTimer(750, 1);
    onTestFinished(() => backoff.mockRestore());
    delete process.env.OPENCODE_BINARY;
    const firstChild = createMockChild();
    const secondChild = createMockChild();
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        firstChild.emit('exit', null, 'SIGTERM');
      });
      return firstChild;
    });
    spawnMock.mockImplementationOnce(() => {
      queueMicrotask(() => {
        secondChild.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n');
      });
      return secondChild;
    });

    const runtime = createRuntime();
    const server = await runtime.startOpenCode();

    expect(spawnMock).toHaveBeenCalledTimes(2);
    await server.close();
  });

  it('tops up the v1 session migration before spawning managed OpenCode', async () => {
    const calls = [];
    const topUpV1SessionMigration = vi.fn(() => {
      calls.push('top-up');
      return { status: 'imported', missing: 3, imported: 3 };
    });
    spawnMock.mockImplementation(() => {
      calls.push('spawn');
      const child = createMockChild();
      queueMicrotask(() => child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n'));
      return child;
    });
    globalThis.fetch = vi.fn(async () => ({ ok: false }));

    const getUserEnvironment = vi.fn(() => ({ XDG_DATA_HOME: '/custom/data' }));
    const runtime = createRuntime({ topUpV1SessionMigration, getUserEnvironment });
    await runtime.startOpenCode();

    expect(topUpV1SessionMigration).toHaveBeenCalledTimes(1);
    expect(topUpV1SessionMigration.mock.calls[0][0].env.XDG_DATA_HOME).toBe('/custom/data');
    expect(spawnMock.mock.calls[0][2].env.XDG_DATA_HOME).toBe('/custom/data');
    expect(calls).toEqual(['top-up', 'spawn']);
  });

});

describe('managed OpenCode restart on Windows', () => {
  const originalPlatform = process.platform;

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
  });

  it('leaves a program listening on the old port running', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    // netstat shows another program listening on the port OpenCode used.
    execFileMock.mockImplementation((command, _args, _options, done) => {
      done(null, command.endsWith('NETSTAT.EXE') ? '  TCP    127.0.0.1:45678        0.0.0.0:0              LISTENING       54321\r\n' : '');
    });
    spawnMock.mockImplementation(() => {
      const child = createMockChild();
      // `serve --stdio` exits when its stdin closes.
      child.stdin = {
        destroyed: false,
        on: vi.fn(),
        end: vi.fn(() => {
          child.exitCode = 0;
          queueMicrotask(() => child.emit('close', 0, null));
        }),
      };
      queueMicrotask(() => child.stdout.emit('data', '{"url":"http://127.0.0.1:45678"}\n'));
      return child;
    });
    globalThis.fetch = vi.fn(async () => ({ ok: false }));
    const runtime = createRuntime();
    const firstServer = await runtime.startOpenCode();
    runtime.testState.openCodeProcess = firstServer;
    const realKill = process.kill.bind(process);
    const kill = vi.spyOn(process, 'kill').mockImplementation((pid, signal) => (Math.abs(pid) === 54321 || realKill(pid, signal)));
    try {
      await runtime.restartOpenCode();

      expect(firstServer.exitCode).toBe(0);
      const calls = [execFileMock, spawnSyncMock, spawnMock, kill].flatMap((fn) => fn.mock.calls.map((call) => call.flat().map(String)));
      expect(calls.filter((call) => call.some((arg) => /^-?54321$/.test(arg)))).toEqual([]);
    } finally {
      kill.mockRestore();
      await runtime.testState.openCodeProcess.close();
    }
  });
});

it('shares the managed CLI preflight with desktop while startup is pending', async () => {
  let finish;
  let entered;
  const checking = new Promise(resolve => { entered = resolve; });
  const check = new Promise(resolve => { finish = resolve; });
  let checks = 0;
  const runtime = createRuntime({
    checkOpenCodeBinary: () => { checks += 1; entered(); return check; },
    ensureOpencodeCliEnv: () => '/tmp/opencode',
  });
  spawnMock.mockImplementation(() => {
    const child = createMockChild();
    queueMicrotask(() => child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n'));
    return child;
  });
  expect(await runtime.getManagedOpenCodePreflight()).toBe(false);
  const starting = runtime.startOpenCode();
  await checking;
  const desktopVerdict = runtime.getManagedOpenCodePreflight();
  expect(runtime.testState.isOpenCodeReady).toBe(false);
  finish('2.2.5');
  expect(await desktopVerdict).toBe(true);
  expect(checks).toBe(1);
  const server = await starting;
  try {
    expect(await runtime.getManagedOpenCodePreflight()).toBe(true);
    runtime.testState.isExternalOpenCode = true;
    expect(await runtime.getManagedOpenCodePreflight()).toBe(false);
    runtime.testState.isExternalOpenCode = false;
    runtime.testState.isShuttingDown = true;
    expect(await runtime.getManagedOpenCodePreflight()).toBe(false);
  } finally {
    await server.close();
  }
});

it('a rejected CLI preflight never permits desktop bootstrap', async () => {
  const runtime = createRuntime({
    checkOpenCodeBinary: async () => {
      throw Object.assign(new Error('Unsupported CLI'), { code: 'OPENCODE_BINARY_INVALID' });
    },
  });
  await expect(runtime.startOpenCode()).rejects.toThrow('Unsupported CLI');
  expect(await runtime.getManagedOpenCodePreflight()).toBe(false);
  expect(spawnMock).not.toHaveBeenCalled();
});

describe('OpenCode lifecycle shared-service restart outcome', () => {
  const sharedServiceEnv = { ENV_EFFECTIVE_PORT: null };

  const createSharedService = (connect) => ({
    isEnabled: vi.fn(async () => true),
    connect: vi.fn(connect),
    useEndpointAuth: vi.fn(),
  });

  const sharedEndpoint = (replaced) => ({ origin: 'http://127.0.0.1:49374', port: 49374, password: null, replaced });

  const createRetryingRuntime = async (overrides = {}, envOverrides = {}) => {
    vi.useFakeTimers();
    try {
      const runtime = createRuntime({
        syncFromHmrState: vi.fn(() => { throw new Error('listener unavailable'); }),
        reapManagedOrphanedProcesses: vi.fn(async () => ({ reaped: 0 })),
        ...overrides,
      }, {}, envOverrides);
      const retryRun = Promise.withResolvers();
      await runtime.bootstrapOpenCodeAtStartup();
      runtime.scheduleBootstrapRetry(() => retryRun.promise, vi.fn());
      await vi.advanceTimersByTimeAsync(5_000);
      return { runtime, retryRun };
    } finally {
      vi.useRealTimers();
    }
  };

  it('resolves a shared-service restart with the replacement that call performed', async () => {
    const runtime = createRuntime(
      { sharedService: createSharedService(async () => sharedEndpoint(true)) },
      {},
      sharedServiceEnv,
    );

    await expect(runtime.restartOpenCode('shared-attach')).resolves.toBe(true);
  });

  it('resolves a shared-service restart that reused the running service with replaced false', async () => {
    const runtime = createRuntime(
      { sharedService: createSharedService(async () => sharedEndpoint(false)) },
      {},
      sharedServiceEnv,
    );

    await expect(runtime.restartOpenCode('shared-attach')).resolves.toBe(false);
    expect(runtime.sharesLocalFilesystem()).toBe(true);
  });

  it('does not carry an earlier shared-service replacement into a later managed restart', async () => {
    let sharedEnabled = true;
    const runtime = createRuntime(
      {
        sharedService: {
          isEnabled: vi.fn(async () => sharedEnabled),
          connect: vi.fn(async () => sharedEndpoint(true)),
          useEndpointAuth: vi.fn(),
        },
      },
      {},
      sharedServiceEnv,
    );
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.4.1', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));

    await runtime.refreshOpenCodeAfterConfigChange('enable-shared');
    expect(runtime.testState.isExternalOpenCode).toBe(true);

    sharedEnabled = false;
    spawnMock.mockImplementation(() => {
      const child = createMockChild();
      queueMicrotask(() => child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n'));
      return child;
    });

    await expect(runtime.restartOpenCode('disable-shared')).resolves.toBe(false);
  });

  it('starts its own OpenCode when the shared service runs a version OpenChamber does not support', async () => {
    const connect = vi.fn(async () => { throw new UnsupportedSharedServiceError('0.0.0-dev-1383'); });
    const runtime = createRuntime({ sharedService: createSharedService(connect) }, {}, sharedServiceEnv);
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.4.1', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));
    spawnMock.mockImplementation(() => {
      const child = createMockChild();
      queueMicrotask(() => child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n'));
      return child;
    });

    await runtime.bootstrapOpenCodeAtStartup();
    expect(runtime.testState.isExternalOpenCode).toBe(false);
    expect(runtime.testState.openCodePort).toBe(45678);
    expect(runtime.isConnectedViaSharedService()).toBe(false);
    expect(runtime.sharesLocalFilesystem()).toBe(true);

    await expect(runtime.restartOpenCode('reload')).resolves.toBe(false);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(spawnMock).toHaveBeenCalledTimes(2);
    expect(runtime.testState.isExternalOpenCode).toBe(false);
    expect(runtime.testState.isOpenCodeReady).toBe(true);
  });

  it.each([
    ['replaced', true, { success: true, requiresReload: true }],
    ['reused', false, { success: true, requiresReload: false, requiresManualRestart: true }],
  ])('answers two reloads waiting on one bootstrap retry from the single restart that %s the service', async (_name, replaced, answer) => {
    const gate = Promise.withResolvers();
    const connect = vi.fn()
      .mockImplementationOnce(async () => { await gate.promise; return sharedEndpoint(replaced); })
      .mockImplementation(async () => { await gate.promise; return sharedEndpoint(!replaced); });
    const applyOpencodeBinaryFromSettings = vi.fn(async () => null);
    const { runtime, retryRun } = await createRetryingRuntime(
      { sharedService: createSharedService(connect), applyOpencodeBinaryFromSettings },
      sharedServiceEnv,
    );
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ version: '2.4.1', pid: 1, urls: [], paths: { tmp: '/tmp' } }),
    }));
    // The retry attaches the shared service before it waits for readiness.
    runtime.testState.isExternalOpenCode = true;
    runtime.testState.openCodePort = 49374;

    const app = express();
    registerSettingsUtilityRoutes(app, {
      refreshOpenCodeAfterConfigChange: runtime.refreshOpenCodeAfterConfigChange,
      clientReloadDelayMs: 800,
    });
    const reloads = Promise.all([
      request(app).post('/api/config/reload'),
      request(app).post('/api/config/reload'),
    ]);
    await vi.waitFor(() => expect(applyOpencodeBinaryFromSettings).toHaveBeenCalledTimes(2));
    expect(connect).not.toHaveBeenCalled();

    retryRun.resolve();
    await vi.waitFor(() => expect(connect).toHaveBeenCalled());
    await new Promise((resolve) => setImmediate(resolve));
    expect(runtime.testState.currentRestartPromise).not.toBeNull();
    gate.resolve();

    const [first, second] = await reloads;
    expect(first.body).toMatchObject(answer);
    expect(second.body).toMatchObject(answer);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(runtime.testState.currentRestartPromise).toBeNull();
  });

  it('runs a whileStopped task in its own restart after a reload claimed the slot first', async () => {
    spawnMock.mockImplementation(() => {
      const child = createMockChild();
      queueMicrotask(() => child.stdout.emit('data', 'opencode server listening on http://127.0.0.1:45678\n'));
      return child;
    });
    globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => null }));
    const { runtime, retryRun } = await createRetryingRuntime();
    const reload = runtime.restartOpenCode();
    const spawnsAtTask = [];
    const upgrade = runtime.restartOpenCode('opencode-upgrade', {
      whileStopped: async () => { spawnsAtTask.push(spawnMock.mock.calls.length); },
    });

    retryRun.resolve();
    await Promise.all([reload, upgrade]);

    expect(spawnsAtTask).toEqual([1]);
    expect(spawnMock).toHaveBeenCalledTimes(2);
    await runtime.testState.openCodeProcess.close();
  });

  it('runs an upgrade that waited while the shared service was turned on, once the managed server is stopped', async () => {
    const connect = vi.fn(async () => sharedEndpoint(false));
    const { runtime, retryRun } = await createRetryingRuntime({ sharedService: createSharedService(connect) }, sharedServiceEnv);
    const close = vi.fn(async () => {});
    runtime.testState.openCodeProcess = { close };
    runtime.testState.openCodePort = 45678;
    const whileStopped = vi.fn(async () => {
      expect(close).toHaveBeenCalledTimes(1);
      throw new Error('upgrade failed');
    });
    const upgrade = runtime.restartOpenCode('opencode-upgrade', { whileStopped });

    retryRun.resolve();

    await expect(upgrade).rejects.toThrow('upgrade failed');
    expect(whileStopped).toHaveBeenCalledTimes(1);
    expect(runtime.testState).toMatchObject({ isExternalOpenCode: true, openCodePort: 49374, openCodeProcess: null });
  });

  it('does not report an upgrade done when OpenCode became external while it waited', async () => {
    const { runtime, retryRun } = await createRetryingRuntime();
    const whileStopped = vi.fn(async () => {});
    const upgrade = runtime.restartOpenCode('opencode-upgrade', { whileStopped });

    runtime.testState.isExternalOpenCode = true;
    retryRun.resolve();

    await expect(upgrade).rejects.toThrow('An external OpenCode server cannot be stopped');
    expect(whileStopped).not.toHaveBeenCalled();
  });
});
