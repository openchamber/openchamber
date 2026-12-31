import { EventEmitter } from 'node:events';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, test, vi } from 'vitest';
import { createContextWindowController } from '../../../electron/context-window-controller.mjs';
import { RUNTIME_CONFIG_SCRIPT, readPackagedWindowRuntimeConfig } from '../../../electron/packaged-runtime-config.mjs';
import { persistWorktreeTopology } from '@openchamber/ui/sync/worktree-topology-cache';

afterEach(() => vi.unstubAllGlobals());

test('reloading a detached panel admits the worktree session on the owner’s second host', async () => {
  const firstUrl = 'https://fixture.test/first';
  const secondUrl = 'https://fixture.test/second';
  const owner = Object.assign(new EventEmitter(), {
    __ocRuntimeConfig: { apiBaseUrl: firstUrl, runtimeKey: 'host:first' },
    __ocRuntimeKey: 'host:second',
    isDestroyed: () => false,
    webContents: { getURL: () => 'openchamber-ui://app/index.html' },
  });
  const panel = Object.assign(new EventEmitter(), { isDestroyed: () => false });
  const controller = createContextWindowController({
    createBrowserWindow: ({ url, runtimeConfig }) => Object.assign(panel, { url, __ocRuntimeConfig: runtimeConfig }),
    nextWindowLabel: () => 'main-2',
    resolveRuntimeConfig: (_owner, { apiBaseUrl }) => ({ apiBaseUrl }),
    readHosts: () => [{ id: 'first', url: firstUrl }, { id: 'second', url: secondUrl }],
    readSettingsRoot: () => ({}),
    mutateSettingsRoot: async () => {},
  });
  controller.invoke(owner, 'desktop_open_context_window', {
    ownerId: 'a1b2c3d4-0000',
    apiBaseUrl: secondUrl,
  });

  const stored = new Map();
  const storage = {
    getItem: (key) => stored.get(key) ?? null,
    removeItem: (key) => stored.delete(key),
    setItem: (key, value) => stored.set(key, value),
  };
  const project = { id: 'project', path: '/repo' };
  const session = { id: 'ses_worktree', directory: '/worktrees/second' };
  persistWorktreeTopology('host:first', new Map([[project.path, [{ path: '/worktrees/first' }]]]), storage);
  persistWorktreeTopology('host:second', new Map([[project.path, [{ path: session.directory }]]]), storage);

  const origin = 'openchamber-ui://app';
  const state = {
    mainWindow: owner,
    apiBaseUrl: firstUrl,
    bootOutcome: { target: 'remote', status: 'ok', hostId: 'first', url: firstUrl },
  };
  const fetch = async () => new Response(null, { status: 404 });
  vi.stubGlobal('fetch', fetch);
  for (const load of ['open', 'reload']) {
    vi.resetModules();
    const window = Object.assign(new EventTarget(), {
      location: { origin, href: panel.url, search: new URL(panel.url).search },
      fetch,
      localStorage: storage,
      setTimeout: () => 1,
      __OPENCHAMBER_READ_RUNTIME_CONFIG__: () => readPackagedWindowRuntimeConfig(
        { parent: null, origin }, panel, state, () => false,
      ),
    });
    vi.stubGlobal('window', window);
    runInNewContext(RUNTIME_CONFIG_SCRIPT, { window });

    const { createConfiguredWebAPIs, getDesktopRelayRestoreReady } = await import('./runtimeConfig');
    const { getRuntimeKey, getRuntimeApiBaseUrl } = await import('@openchamber/ui/lib/runtime-switch');
    const { readPersistedWorktreeTopology } = await import('@openchamber/ui/sync/worktree-topology-cache');
    const { isSessionDirectoryAdmitted, resolveAdmittedLineageDirectory } = await import('@openchamber/ui/sync/session-admission-rule');
    createConfiguredWebAPIs();
    await getDesktopRelayRestoreReady();

    expect(window.__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__, load).toBeUndefined();
    expect(getRuntimeApiBaseUrl(), load).toBe(secondUrl);
    expect(getRuntimeKey(), load).toBe('host:second');
    const worktrees = readPersistedWorktreeTopology(getRuntimeKey(), storage);
    expect(resolveAdmittedLineageDirectory(
      session.id, new Map([[session.id, session]]),
      (directory) => isSessionDirectoryAdmitted(directory, [project], worktrees),
    ), load).toBe(session.directory);
  }
});
