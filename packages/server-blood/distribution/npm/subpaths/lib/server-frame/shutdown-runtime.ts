import type { Socket } from 'node:net';
import { stopActiveCommands } from '../fs/exec-command.js';
import { finalWritesSettled } from '../nodes/final-writes.js';
import type * as API from '../../../contracts/lib/server-frame/shutdown-runtime.js';
export type { ShutdownOptions } from '../../../contracts/lib/server-frame/shutdown-runtime.js';

type Cleanup = () => void | Promise<void | object>;
type Step = [name: string, cleanup: Cleanup, limitMs?: number];

async function finishWithin(name: string, cleanup: Cleanup, timeoutMs: number) {
  const limit = Math.max(0, timeoutMs);
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<boolean>(resolve => {
    timer = setTimeout(() => {
      console.warn(`[shutdown] ${name} did not stop within ${(limit / 1000).toFixed(1)} s, going on without it`);
      resolve(false);
    }, limit);
  });
  try {
    return await Promise.race([Promise.resolve(cleanup()).then(() => true), expired]);
  } catch {
    return true;
  } finally {
    clearTimeout(timer);
  }
}

export const createGracefulShutdownRuntime: typeof API.createGracefulShutdownRuntime = options => {
  const sockets = new Set<Socket>();
  let closing = false;
  let shutdown: Promise<void> | undefined;
  let openCode: Promise<void> | undefined;

  async function stopManaged() {
    if (options.shouldSkipOpenCodeStop()) {
      console.log('Skipping OpenCode shutdown (external server)');
      return;
    }
    const port = options.getOpenCodePort();
    const child = options.getOpenCodeProcess();
    if (child) {
      console.log('Stopping OpenCode process...');
      await finishWithin('OpenCode', async () => {
        try { await child.close(); } catch (error) { console.warn('Error closing OpenCode process:', error); }
      }, 9000);
      options.setOpenCodeProcess(null);
    }
    if (!await options.waitForPortRelease(port, 5000)) console.warn(`Timed out waiting for OpenCode port ${port} to be released during shutdown`);
  }
  const stopOpenCode = () => (openCode ??= stopManaged());

  const steps = (): Step[] => [
    ['running commands', options.stopExecCommands ?? stopActiveCommands],
    ['relay timer', () => clearInterval(options.getRelayReconcileTimer() ?? undefined)],
    ['extension pages', () => options.getGuestSurfaceRuntime()?.stop()],
    ['realtime proxy', () => options.getRealtimeProxyRuntime()?.stop()],
    ['isolated spaces', () => options.getSpacesHost?.()?.close()],
    ['server account', () => options.getServerAccount()?.dispose()],
    ['final writes', finalWritesSettled],
    ['relay', () => options.getRelayService()?.stop()],
    ['dictation', () => options.getDictationRuntime()?.stop()],
    ['account sync', () => options.stopAccountSync?.()],
    ['folder watches', () => options.stopFolderWatches?.()],
    ['chat folders', () => options.chatDirectoryCleanupRuntime?.stop()],
    ['OpenCode events', () => options.openCodeWatcherRuntime.stop()],
    ['sessions', () => options.sessionRuntime.dispose()],
    ['session assist', () => options.sessionAssistRuntime?.stop?.()],
    ['session work', () => options.sessionWorkRuntime?.stop?.()],
    ['session goals', () => options.sessionGoalRuntime?.stop?.()],
    ['required context', () => options.contextObligatoryRuntime?.stop?.()],
    ['session warming', () => options.sessionWarmingRuntime?.stop?.()],
    ['session todos', () => options.sessionTodosRuntime?.stop?.()],
    ['usage history', () => options.usageHistoryRuntime?.stop?.()],
    ['OpenChamber account', () => options.openChamberAccountRuntime?.stop?.()],
    ['auto review', () => options.autoReviewRuntime?.stop?.()],
    ['pull request watch', () => options.prWatchRuntime?.stop?.()],
    ['merge follow', () => options.mergeFollowRuntime?.stop?.()],
    ['message queue', () => options.messageQueueRuntime?.stop?.()],
    ['dispatch results', () => options.dispatchResultsRuntime?.stop?.()],
    ['workflows', () => options.workflowRuntime?.shutdown()],
    ['message search', () => options.messageSearchRuntime?.stop?.()],
    ['scheduled tasks', () => options.scheduledTasksRuntime?.stop?.()],
    ['extension services', options.stopAllGuestServices, 15_000],
  ];

  async function closeServer(startedAt: number) {
    const server = options.getServer();
    if (!server) return;
    closing = true;
    let timer: NodeJS.Timeout | undefined;
    const limit = Math.max(1000, Math.min(options.shutdownTimeoutMs, startedAt + 30_000 - Date.now()));
    try {
      await new Promise<void>(resolve => {
        timer = setTimeout(() => {
          console.warn('Server close timeout reached, forcing shutdown');
          resolve();
        }, limit);
        server.close(() => {
          console.log('HTTP server closed');
          resolve();
        });
        server.closeAllConnections?.();
        for (const socket of sockets) socket.destroy();
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async function run({ exitProcess }: API.ShutdownOptions) {
    if (options.getIsShuttingDown()) return;
    options.setIsShuttingDown(true);
    options.beginGuestServiceShutdown();
    options.extensionSessionEvents?.stop?.();
    options.extensionServiceLifetime?.stop?.();
    options.extensionWaitsRuntime?.stop?.();
    options.laterPagesRuntime?.stop?.();
    options.sessionLead?.stop?.();
    options.syncToHmrState();
    console.log('Starting graceful shutdown...');
    const startedAt = Date.now();
    const remaining = () => startedAt + 22_000 - Date.now();
    const exits = exitProcess === true || exitProcess === false ? exitProcess : options.getExitOnShutdown();

    for (const [name, cleanup, limit = 5000] of steps()) {
      if (!await finishWithin(name, cleanup, Math.min(limit, remaining()))) stopOpenCode().catch(() => undefined);
    }
    const health = options.getHealthCheckInterval();
    if (health) options.clearHealthCheckInterval(health);
    const terminals = options.getTerminalRuntime();
    if (terminals) {
      const left = Math.max(3000, remaining());
      await finishWithin('terminals', () => terminals.shutdown(left - 1500), left);
      options.setTerminalRuntime(null);
    }
    const stream = options.getMessageStreamRuntime();
    if (stream) {
      await finishWithin('message stream', () => stream.close(), Math.min(5000, remaining()));
      options.setMessageStreamRuntime(null);
    }
    await stopOpenCode();
    await closeServer(startedAt);

    const auth = options.getUiAuthController();
    if (auth) {
      auth.dispose();
      options.setUiAuthController(null);
    }
    const tunnel = options.getActiveTunnelController();
    if (tunnel) {
      console.log('Stopping active tunnel...');
      tunnel.stop();
      options.setActiveTunnelController(null);
      options.tunnelAuthController.clearActiveTunnel();
    }
    console.log('Graceful shutdown complete');
    if (exits) options.process.exit(0);
  }

  return {
    gracefulShutdown: (request = {}) => (shutdown ??= run(request)),
    trackServerConnections(server) {
      function connected(socket: Socket) {
        if (closing) { socket.destroy(); return; }
        sockets.add(socket);
        socket.once('close', () => sockets.delete(socket));
      }
      server.on('connection', connected);
      server.once('close', () => server.off('connection', connected));
    },
  };
};
