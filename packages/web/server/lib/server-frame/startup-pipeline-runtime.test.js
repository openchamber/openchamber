import { describe, expect, it, vi } from 'vitest';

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
      server: {},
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
});
