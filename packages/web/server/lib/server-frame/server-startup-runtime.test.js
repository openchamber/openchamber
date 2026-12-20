import { describe, expect, test, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { createServerStartupRuntime } from './server-startup-runtime.js';

describe('passwordless LAN startup warning', () => {
  const listen = (server, bindHost, unauthenticatedLan, { port = 0, process = {} } = {}) =>
    createServerStartupRuntime({ process, server }).startListeningAndMaybeTunnel({
      port,
      bindHost,
      unauthenticatedLan,
      startupTunnelRequest: null,
      onTunnelReady: null,
    });

  test.each([
    { bindHost: '0.0.0.0', unauthenticatedLan: true, warnings: 1 },
    { bindHost: '0.0.0.0', unauthenticatedLan: false, warnings: 0 },
    { bindHost: '127.0.0.1', unauthenticatedLan: false, warnings: 0 },
  ])('logs $warnings warning(s) on $bindHost with unauthenticatedLan=$unauthenticatedLan', async ({
    bindHost, unauthenticatedLan, warnings,
  }) => {
    const server = createServer();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const send = vi.fn((_message, acknowledge) => acknowledge(null));
    try {
      const { activePort } = await listen(server, bindHost, unauthenticatedLan, {
        process: { connected: true, send },
      });
      expect(send).toHaveBeenCalledExactlyOnceWith(
        { type: 'openchamber:ready', port: activePort, unauthenticatedLan },
        expect.any(Function),
      );
      expect(warn).toHaveBeenCalledTimes(warnings);
      if (warnings) {
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('without UI authentication'));
      }
    } finally {
      warn.mockRestore();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('does not warn if the opted-in LAN listener cannot bind', async () => {
    const occupied = createServer();
    const server = createServer();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { activePort } = await listen(occupied, '0.0.0.0', false);
      await expect(listen(server, '0.0.0.0', true, { port: activePort })).rejects.toMatchObject({ code: 'EADDRINUSE' });
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
      await Promise.all([server, occupied].map((listener) => new Promise((resolve) => listener.close(resolve))));
    }
  });
});

/**
 * The desktop app embeds this server and nothing restarts it, so shutting down
 * on a single uncaught exception turned every stray socket error into "the
 * instance is unreachable until restarted". Only a sustained storm shuts down.
 */
describe('uncaught exception policy', () => {
  const setup = () => {
    const fakeProcess = new EventEmitter();
    let shutdowns = 0;
    const runtime = createServerStartupRuntime({
      process: fakeProcess,
      gracefulShutdown: () => { shutdowns += 1; },
      getSignalsAttached: () => true,
      setSignalsAttached: () => {},
      syncToHmrState: () => {},
    });
    runtime.attachProcessHandlers({ attachSignals: false });
    return { fakeProcess, shutdowns: () => shutdowns };
  };

  test('a single uncaught exception keeps the server running', () => {
    const { fakeProcess, shutdowns } = setup();
    fakeProcess.emit('uncaughtException', new Error('setTypeOfService EINVAL'));
    expect(shutdowns()).toBe(0);
  });

  test('a storm of uncaught exceptions still shuts down', () => {
    const { fakeProcess, shutdowns } = setup();
    for (let i = 0; i < 11; i += 1) {
      fakeProcess.emit('uncaughtException', new Error(`stray ${i}`));
    }
    expect(shutdowns()).toBeGreaterThan(0);
  });

  test('an unhandled rejection is logged without shutting down', () => {
    const { fakeProcess, shutdowns } = setup();
    fakeProcess.emit('unhandledRejection', new Error('late failure'), Promise.resolve());
    expect(shutdowns()).toBe(0);
  });
});
