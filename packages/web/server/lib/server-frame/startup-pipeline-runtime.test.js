import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { openCodePluginDelivery } from '../guests/opencode-plugin.js';
import { EXTERNAL_BRIDGE_FILE_NAME, createExternalPluginBridgeRuntime } from '../opencode/external-plugin-bridge.js';
import { createServerStartupRuntime } from './server-startup-runtime.js';
import { createStartupPipelineRuntime } from './startup-pipeline-runtime.js';

describe('startup pipeline runtime', () => {
  it('publishes the listening port before bootstrapping managed OpenCode', async () => {
    const order = [];
    const listener = Promise.withResolvers();
    const listening = Promise.withResolvers();
    const startGuestOrphanSweep = vi.fn(() => order.push('guest sweep'));
    const bootstrapOpenCodeAtStartup = vi.fn(() => order.push('bootstrap'));
    const broadcastUiEvent = vi.fn();
    const createTerminalRuntime = vi.fn(() => ({}));
    const runtime = createStartupPipelineRuntime({
      createTerminalRuntime,
      createDictationRuntime: () => ({}),
      createMessageStreamWsRuntime: () => ({}),
      createServerStartupRuntime: () => ({
        startListeningAndMaybeTunnel: async () => {
          order.push('listen');
          listening.resolve();
          await listener.promise;
          return { activePort: 3901 };
        },
        attachProcessHandlers: vi.fn(),
      }),
    });

    const startup = runtime.run({
      app: {},
      broadcastUiEvent,
      setupProxy: vi.fn(),
      staticRoutesRuntime: { registerStaticRoutes: vi.fn() },
      apiOnly: false,
      tunnelRuntimeContext: {
        setActivePort: (port) => order.push(`port:${port}`),
      },
      scheduleOpenCodeApiDetection: () => order.push('detect'),
      startGuestOrphanSweep,
      bootstrapOpenCodeAtStartup,
      process: {},
      crypto: {},
      server: new EventEmitter(),
      syncExternalBridge: vi.fn(),
      bindHost: '127.0.0.1',
      unauthenticatedLan: false,
      attachSignals: false,
    });

    await listening.promise;
    expect(startGuestOrphanSweep).not.toHaveBeenCalled();
    expect(bootstrapOpenCodeAtStartup).not.toHaveBeenCalled();
    listener.resolve();
    await startup;
    expect(order).toEqual(['listen', 'port:3901', 'detect', 'bootstrap']);
    expect(startGuestOrphanSweep).not.toHaveBeenCalled();
    const [[beginOrphanSweeps]] = bootstrapOpenCodeAtStartup.mock.calls;
    const signal = beginOrphanSweeps();
    expect(signal.aborted).toBe(false);
    expect(startGuestOrphanSweep).toHaveBeenCalledExactlyOnceWith(signal);
    expect(beginOrphanSweeps()).toBe(signal);
    expect(createTerminalRuntime).toHaveBeenCalledWith(expect.objectContaining({ broadcastUiEvent }));
  });

  // `external` is what is known while the server starts; `shared`: the lifecycle picks the shared service during bootstrap.
  it.each([
    { name: 'a local OpenCode named at launch', external: true, origin: 'http://127.0.0.1:4096', published: true },
    { name: 'the shared service the lifecycle picks', external: false, origin: null, shared: true, published: true },
    { name: 'a managed OpenCode', external: false, origin: null, published: false },
    { name: 'a remote OpenCode', external: true, origin: 'https://opencode.example', published: false },
  ])('for $name, replaces a stale plugin bridge without waiting for skills: $published', async ({ external, origin, shared, published }) => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-pipeline-bridge-'));
    const bridgePath = path.join(dataDir, EXTERNAL_BRIDGE_FILE_NAME);
    const readToken = async () => JSON.parse(await fs.readFile(bridgePath, 'utf8')).token;
    await fs.writeFile(bridgePath, JSON.stringify({ version: 1, pid: 99999999, instance: null, url: 'http://127.0.0.1:1/old', token: 'stale', tools: {} }));
    const server = http.createServer();
    const collection = Promise.withResolvers();
    const tunnel = Promise.withResolvers();
    const tunnelStarted = Promise.withResolvers();
    const bridge = createExternalPluginBridgeRuntime({
      fsPromises: fs,
      path,
      dataDir,
      readSettings: () => ({}),
      ensureCredentials: () => {
        const address = server.address();
        return address ? { url: `http://127.0.0.1:${address.port}/api/openchamber/agent-tool`, token: 'live' } : null;
      },
      isExternalLocal: () => openCodePluginDelivery({ external, origin, ownsConfigFile: true }) === 'none',
      collectSkillsAndCommands: () => collection.promise,
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const runtime = createStartupPipelineRuntime({
      createTerminalRuntime: () => ({}),
      createDictationRuntime: () => ({}),
      createMessageStreamWsRuntime: () => ({}),
      createServerStartupRuntime: (dependencies) => ({ ...createServerStartupRuntime(dependencies), attachProcessHandlers: vi.fn() }),
    });
    const startup = runtime.run({
      app: {},
      server,
      setupProxy: vi.fn(),
      staticRoutesRuntime: { registerStaticRoutes: vi.fn() },
      tunnelRuntimeContext: { setActivePort: vi.fn() },
      scheduleOpenCodeApiDetection: vi.fn(),
      syncExternalBridge: bridge.syncBridge,
      bootstrapOpenCodeAtStartup: async () => {
        if (!shared) return;
        external = true;
        void bridge.syncBridge();
      },
      process: {},
      crypto: {},
      port: 0,
      bindHost: '127.0.0.1',
      startupTunnelRequest: { provider: 'test', mode: 'quick' },
      startTunnelWithNormalizedRequest: () => {
        tunnelStarted.resolve();
        return tunnel.promise;
      },
    });
    try {
      await tunnelStarted.promise;
      // The listener is bound and the tunnel still starting: a local target known by now is published already.
      if (published && !shared) await vi.waitFor(async () => expect(await readToken()).toBe('live'));
      else expect(await readToken()).toBe('stale');
      tunnel.resolve({});
      await startup;
      if (published) {
        await vi.waitFor(() => expect(bridge.readActiveToken()).toBe('live'));
        expect(await readToken()).toBe('live');
      } else {
        expect(await bridge.syncBridge()).toEqual({ active: false });
        expect(bridge.isActive()).toBe(false);
        expect(await readToken()).toBe('stale');
      }
    } finally {
      tunnel.resolve({});
      collection.resolve({ skills: [], commands: [] });
      await bridge.cleanupBridge();
      await new Promise((resolve) => server.close(resolve));
      vi.restoreAllMocks();
      await fs.rm(dataDir, { recursive: true, force: true });
    }
  });
});
