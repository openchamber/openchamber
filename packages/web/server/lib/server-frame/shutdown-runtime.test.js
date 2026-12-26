import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import net from 'node:net';
import { once } from 'node:events';

import { spawn } from 'node:child_process';

import { createGracefulShutdownRuntime } from './shutdown-runtime.js';
import { trackFinalWrite } from '../nodes/final-writes.js';
import { linuxManagedProcessRecovery } from '../opencode/linux-managed-process.js';

const isAlive = (pid) => {
  if (process.platform === 'linux' && linuxManagedProcessRecovery.readIdentity(pid)?.exited) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const createRuntime = (server, overrides = {}) => {
  const runtime = createGracefulShutdownRuntime({
    process: { exit: vi.fn() },
    shutdownTimeoutMs: 1000,
    getExitOnShutdown: () => false,
    getIsShuttingDown: () => false,
    setIsShuttingDown: vi.fn(),
    syncToHmrState: vi.fn(),
    openCodeWatcherRuntime: { stop: vi.fn() },
    sessionRuntime: { dispose: vi.fn() },
    scheduledTasksRuntime: { stop: vi.fn() },
    getHealthCheckInterval: () => null,
    clearHealthCheckInterval: vi.fn(),
    getTerminalRuntime: () => null,
    setTerminalRuntime: vi.fn(),
    getMessageStreamRuntime: () => null,
    setMessageStreamRuntime: vi.fn(),
    shouldSkipOpenCodeStop: () => true,
    getOpenCodePort: () => null,
    getOpenCodeProcess: () => null,
    setOpenCodeProcess: vi.fn(),
    waitForPortRelease: vi.fn(async () => true),
    getServer: () => server,
    getUiAuthController: () => null,
    setUiAuthController: vi.fn(),
    getActiveTunnelController: () => null,
    setActiveTunnelController: vi.fn(),
    tunnelAuthController: { clearActiveTunnel: vi.fn() },
    beginGuestServiceShutdown: vi.fn(),
    stopAllGuestServices: vi.fn(),
    getGuestSurfaceRuntime: () => null,
    getRealtimeProxyRuntime: () => null,
    getDictationRuntime: () => null,
    getRelayService: () => null,
    getServerAccount: () => null,
    getRelayReconcileTimer: () => null,
    ...overrides,
  });
  if (server instanceof http.Server) runtime.trackServerConnections(server);
  return runtime;
};

describe('graceful shutdown runtime', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('clears the server close timeout when the server closes first', async () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = {
      close: vi.fn((callback) => {
        callback();
      }),
    };

    const runtime = createRuntime(server);
    await runtime.gracefulShutdown({ exitProcess: false });

    await vi.advanceTimersByTimeAsync(1000);

    expect(warnSpy).not.toHaveBeenCalledWith('Server close timeout reached, forcing shutdown');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes an active HTTP stream instead of waiting for the shutdown deadline', async () => {
    const server = http.createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write('data: fixture\n\n');
    });
    const runtime = createRuntime(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const request = http.get(`http://127.0.0.1:${server.address().port}`);
    request.on('error', () => {});
    const response = await new Promise((resolve) => request.once('response', resolve));
    response.resume();
    const closed = new Promise((resolve) => response.once('close', resolve));
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await runtime.gracefulShutdown({ exitProcess: false });
      expect(warning).not.toHaveBeenCalledWith('Server close timeout reached, forcing shutdown');
      await closed;
    } finally {
      request.destroy();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it.each([false, true])('closes upgraded sockets without the HTTP timeout (handshake completed: %s)', async (completeHandshake) => {
    const server = http.createServer();
    const runtime = createRuntime(server);
    const sockets = new Set();
    server.on('upgrade', (_request, socket) => {
      sockets.add(socket);
      if (completeHandshake) {
        socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
      }
      // A listener for another WS route can leave the upgrade unanswered.
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const client = net.connect(server.address().port, '127.0.0.1');
    client.on('error', () => {});
    client.resume();
    const clientClosed = once(client, 'close');
    const upgraded = once(server, 'upgrade');
    client.write('GET /api/global/event/ws HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
    await upgraded;
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await runtime.gracefulShutdown({ exitProcess: false });
      expect(warning).not.toHaveBeenCalledWith('Server close timeout reached, forcing shutdown');
      await clientClosed;
      const connections = await new Promise((resolve, reject) => {
        server.getConnections((error, count) => error ? reject(error) : resolve(count));
      });
      expect(connections).toBe(0);
    } finally {
      for (const socket of sockets) socket.destroy();
      client.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('drains processes before closing sockets accepted during cleanup, including after a cleanup failure', async () => {
    const server = http.createServer();
    const cleanupStarted = Promise.withResolvers();
    const finishCleanup = Promise.withResolvers();
    const sockets = new Set();
    const clients = [];
    server.on('upgrade', (_request, socket) => sockets.add(socket));
    const terminalShutdown = vi.fn(async () => {
      expect([...sockets].every((socket) => !socket.destroyed)).toBe(true);
    });
    const processClose = vi.fn(async () => {
      expect(terminalShutdown).toHaveBeenCalledOnce();
      expect([...sockets].every((socket) => !socket.destroyed)).toBe(true);
    });
    const runtime = createRuntime(server, {
      stopAllGuestServices: async () => {
        cleanupStarted.resolve();
        await finishCleanup.promise;
        throw new Error('fixture cleanup failure');
      },
      getTerminalRuntime: () => ({ shutdown: terminalShutdown }),
      shouldSkipOpenCodeStop: () => false,
      getOpenCodeProcess: () => ({ close: processClose }),
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const shutdown = runtime.gracefulShutdown({ exitProcess: false });
    expect(runtime.gracefulShutdown({ exitProcess: false })).toBe(shutdown);
    await cleanupStarted.promise;
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const closed = [];
      for (let index = 0; index < 8; index += 1) {
        const client = net.connect(server.address().port, '127.0.0.1');
        clients.push(client);
        client.resume();
        closed.push(once(client, 'close'));
        const upgraded = once(server, 'upgrade');
        client.write('GET /api/global/event/ws HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
        await upgraded;
      }
      expect(sockets.size).toBe(8);
      expect(processClose).not.toHaveBeenCalled();
      finishCleanup.resolve();
      await shutdown;
      expect(processClose).toHaveBeenCalledOnce();
      expect(warning).not.toHaveBeenCalledWith('Server close timeout reached, forcing shutdown');
      await Promise.all(closed);
      expect(server.listening).toBe(false);
    } finally {
      finishCleanup.resolve();
      for (const socket of sockets) socket.destroy();
      for (const client of clients) client.destroy();
      await shutdown;
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it.skipIf(process.platform === 'win32')('stops a running exec command and its children before the command timeout', async () => {
    const server = { close: vi.fn((callback) => callback()) };
    // Earlier shutdowns in this file closed command admission on the shared
    // module, so the command and its sweep run on a fresh module instance.
    vi.resetModules();
    const { runCommandInDirectory, stopActiveCommands } = await import('../fs/exec-command.js');
    let output = '';
    const result = runCommandInDirectory({
      shell: '/bin/sh',
      shellFlag: '-c',
      command: 'sleep 30 & echo $!; wait',
      resolvedCwd: process.cwd(),
      maxOutputBytes: 1024,
      spawn: (...args) => {
        const child = spawn(...args);
        child.stdout.on('data', (chunk) => { output += chunk; });
        return child;
      },
      execEnv: process.env,
      commandTimeoutMs: 30_000,
    });
    await vi.waitFor(() => expect(output).toMatch(/^\d+\n/));
    const grandchild = Number(output.trim());
    expect(isAlive(grandchild)).toBe(true);

    await createRuntime(server, { stopExecCommands: stopActiveCommands }).gracefulShutdown({ exitProcess: false });

    expect((await result).success).toBe(false);
    await vi.waitFor(() => expect(isAlive(grandchild)).toBe(false));
  });

  it('kills OpenCode and ends on time when cleanups wait for an OpenCode that never answers', async () => {
    vi.useFakeTimers();
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const startedAt = Date.now();
    let killedAfter = null;
    const frozen = () => new Promise(() => {});
    const exit = vi.fn();
    const runtime = createRuntime({ close: vi.fn() }, {
      process: { exit },
      shutdownTimeoutMs: 10_000,
      messageSearchRuntime: { stop: frozen },
      chatDirectoryCleanupRuntime: { stop: frozen },
      getServerAccount: () => ({ dispose: frozen }),
      stopAllGuestServices: frozen,
      getTerminalRuntime: () => ({ shutdown: frozen }),
      getMessageStreamRuntime: () => ({ close: frozen }),
      shouldSkipOpenCodeStop: () => false,
      getOpenCodeProcess: () => ({ close: () => { killedAfter = Date.now() - startedAt; return frozen(); } }),
    });
    void runtime.gracefulShutdown({ exitProcess: true });
    await vi.advanceTimersByTimeAsync(31_500);
    expect(exit).toHaveBeenCalledWith(0);
    expect(killedAfter).toBeLessThanOrEqual(5_000);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('[shutdown] server account did not stop within 5.0 s'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves terminals time to kill their jobs after slow cleanups', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const shutdown = vi.fn();
    const slow = () => { vi.setSystemTime(Date.now() + 4_000); };
    const runtime = createRuntime({ close: vi.fn((callback) => callback()) }, {
      workflowRuntime: { shutdown: slow },
      messageSearchRuntime: { stop: slow },
      getTerminalRuntime: () => ({ shutdown }),
    });
    await runtime.gracefulShutdown({ exitProcess: false });
    expect(shutdown).toHaveBeenCalledWith(12_500);
  });

  it('detaches the account wake before the relay stops', async () => {
    const order = [];
    const server = { close: vi.fn((callback) => callback()) };
    const runtime = createRuntime(server, {
      getServerAccount: () => ({ dispose: () => order.push('account') }),
      getRelayService: () => ({ stop: () => order.push('relay') }),
    });
    await runtime.gracefulShutdown({ exitProcess: false });
    expect(order).toEqual(['account', 'relay']);
  });

  it('waits for the machines\' last claims write that closing them started', async () => {
    const server = { close: vi.fn((callback) => { callback(); }) };
    let finishWrite;
    let written = false;
    const write = new Promise((resolve) => { finishWrite = resolve; }).then(() => { written = true; });
    const runtime = createRuntime(server, { setIsShuttingDown: (value) => { if (value) trackFinalWrite(write); } });
    let done = false;
    const shutdown = runtime.gracefulShutdown({ exitProcess: false }).then(() => { done = true; });
    for (let tick = 0; tick < 20; tick += 1) await new Promise((resolve) => { setImmediate(resolve); });
    expect(done).toBe(false);
    finishWrite();
    await shutdown;
    expect(written).toBe(true);
  });

  it('stops guest services during shutdown', async () => {
    const server = {
      close: vi.fn((callback) => {
        callback();
      }),
    };
    const stopAllGuestServices = vi.fn(async () => {});

    const runtime = createRuntime(server, { stopAllGuestServices });
    await runtime.gracefulShutdown({ exitProcess: false });

    expect(stopAllGuestServices).toHaveBeenCalledTimes(1);
  });

  it('continues shutdown when stopping guest services fails', async () => {
    const server = {
      close: vi.fn((callback) => {
        callback();
      }),
    };
    const stopAllGuestServices = vi.fn(async () => {
      throw new Error('guest teardown failed');
    });
    const terminalRuntime = { shutdown: vi.fn(async () => {}) };

    const runtime = createRuntime(server, {
      stopAllGuestServices,
      getTerminalRuntime: () => terminalRuntime,
    });
    await runtime.gracefulShutdown({ exitProcess: false });

    expect(stopAllGuestServices).toHaveBeenCalledTimes(1);
    expect(terminalRuntime.shutdown).toHaveBeenCalledTimes(1);
    expect(server.close).toHaveBeenCalled();
  });

  it('closes guest admission synchronously and cleans every runtime once across repeated shutdown calls', async () => {
    vi.useFakeTimers();
    const order = [];
    const cleanup = (name) => vi.fn(() => { order.push(name); });
    const viewers = { stop: cleanup('viewers') };
    const proxy = { stop: cleanup('proxy') };
    const dictation = { stop: cleanup('dictation') };
    const relay = { stop: cleanup('relay') };
    const gate = cleanup('gate');
    const guests = cleanup('guests');
    const reconcile = vi.fn();
    const timer = setInterval(reconcile, 100);
    const runtime = createRuntime(null, {
      beginGuestServiceShutdown: gate,
      laterPagesRuntime: { stop: cleanup('later pages') },
      sessionLead: { stop: cleanup('session lead') },
      stopAllGuestServices: guests,
      getGuestSurfaceRuntime: () => viewers,
      getRealtimeProxyRuntime: () => proxy,
      getDictationRuntime: () => dictation,
      getRelayService: () => relay,
      getRelayReconcileTimer: () => timer,
    });
    const first = runtime.gracefulShutdown();
    expect(order.slice(0, 3)).toEqual(['gate', 'later pages', 'session lead']);
    expect(runtime.gracefulShutdown()).toBe(first);
    await first;
    await runtime.gracefulShutdown();
    expect(order).toEqual(['gate', 'later pages', 'session lead', 'viewers', 'proxy', 'relay', 'dictation', 'guests']);
    await vi.advanceTimersByTimeAsync(200);
    expect(reconcile).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('isolates failed viewer and relay cleanup and still drains guests and exits', async () => {
    const stop = vi.fn(() => { throw new Error('stop failed'); });
    const stopAllGuestServices = vi.fn(async () => {});
    const dictation = { stop: vi.fn() };
    const process = { exit: vi.fn() };
    const runtime = createRuntime(null, {
      process,
      getGuestSurfaceRuntime: () => ({ stop }),
      getRelayService: () => ({ stop }),
      getDictationRuntime: () => dictation,
      stopAllGuestServices,
    });
    await runtime.gracefulShutdown({ exitProcess: true });
    expect(stop).toHaveBeenCalledTimes(2);
    expect(dictation.stop).toHaveBeenCalledTimes(1);
    expect(stopAllGuestServices).toHaveBeenCalledTimes(1);
    expect(process.exit).toHaveBeenCalledWith(0);
  });
});
