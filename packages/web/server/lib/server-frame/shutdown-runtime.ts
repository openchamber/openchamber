import type { Server } from 'node:http';
import type { Socket } from 'node:net';
import { isBoolean } from '../shared/object-guards.js';
import { stopActiveCommands } from '../fs/exec-command.js';
import { finalWritesSettled } from '../nodes/final-writes.js';

const STEP_TIMEOUT_MS = 5_000;
const GUEST_SERVICES_TIMEOUT_MS = 15_000;
const BEFORE_OPENCODE_TIMEOUT_MS = 22_000;
const LANDING_TIMEOUT_MS = 10_000;
const TERMINAL_KILL_MS = 1_500;
const TERMINALS_MIN_MS = 3_000;
const OPENCODE_STOP_TIMEOUT_MS = 9_000;
const WHOLE_TIMEOUT_MS = 30_000;
const SERVER_CLOSE_MIN_MS = 1_000;

type Cleanup = () => void | Promise<void | object>;
type Stop = { stop: Cleanup };
type OptionalStop = Partial<Stop> | null;
type Close = { close: Cleanup };
type Timer = ReturnType<typeof setInterval>;

export interface ShutdownOptions {
  exitProcess?: boolean;
}

interface ShutdownDependencies {
  process: Pick<NodeJS.Process, 'exit'>;
  shutdownTimeoutMs: number;
  getExitOnShutdown: () => boolean;
  getIsShuttingDown: () => boolean;
  setIsShuttingDown: (value: boolean) => void;
  syncToHmrState: Cleanup;
  openCodeWatcherRuntime: Stop;
  chatDirectoryCleanupRuntime?: Stop | null;
  sessionRuntime: { dispose: Cleanup };
  sessionAssistRuntime?: OptionalStop;
  sessionWorkRuntime?: OptionalStop;
  sessionGoalRuntime?: OptionalStop;
  contextObligatoryRuntime?: OptionalStop;
  sessionWarmingRuntime?: OptionalStop;
  sessionTodosRuntime?: OptionalStop;
  usageHistoryRuntime?: OptionalStop;
  openChamberAccountRuntime?: OptionalStop;
  autoReviewRuntime?: OptionalStop;
  prWatchRuntime?: OptionalStop;
  extensionWaitsRuntime?: OptionalStop;
  laterPagesRuntime?: OptionalStop;
  sessionLead?: OptionalStop;
  landingRuntime?: OptionalStop;
  budgetRuntime?: OptionalStop;
  mergeFollowRuntime?: OptionalStop;
  messageQueueRuntime?: OptionalStop;
  dispatchResultsRuntime?: OptionalStop;
  workflowRuntime?: { shutdown: Cleanup } | null;
  messageSearchRuntime?: OptionalStop;
  scheduledTasksRuntime?: OptionalStop;
  getHealthCheckInterval: () => Timer | null;
  clearHealthCheckInterval: (value: Timer) => void;
  getTerminalRuntime: () => { shutdown: (limitMs?: number) => void | Promise<void> } | null;
  setTerminalRuntime: (value: null) => void;
  getMessageStreamRuntime: () => Close | null;
  setMessageStreamRuntime: (value: null) => void;
  shouldSkipOpenCodeStop: () => boolean;
  getOpenCodePort: () => number | null;
  getOpenCodeProcess: () => Close | null;
  setOpenCodeProcess: (value: null) => void;
  waitForPortRelease: (port: number | null, timeoutMs: number) => Promise<boolean>;
  getServer: () => Server | null;
  getUiAuthController: () => { dispose: Cleanup } | null;
  setUiAuthController: (value: null) => void;
  getActiveTunnelController: () => Stop | null;
  setActiveTunnelController: (value: null) => void;
  tunnelAuthController: { clearActiveTunnel: Cleanup };
  beginGuestServiceShutdown: Cleanup;
  stopAllGuestServices: Cleanup;
  extensionServiceLifetime?: OptionalStop;
  extensionSessionEvents?: OptionalStop;
  getGuestSurfaceRuntime: () => Stop | null;
  getRealtimeProxyRuntime: () => Stop | null;
  getDictationRuntime: () => Stop | null;
  getRelayService: () => Stop | null;
  getServerAccount: () => { dispose: Cleanup } | null;
  getRelayReconcileTimer: () => Timer | null;
  getSpacesHost?: () => Close | null;
  stopAccountSync?: Cleanup;
  stopFolderWatches?: Cleanup;
  stopExecCommands?: Cleanup;
}

const finishWithin = async (name: string, cleanup: Cleanup, timeoutMs: number): Promise<boolean> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = Math.max(0, timeoutMs);
  const expired = new Promise<boolean>((resolve) => {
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
};

export const createGracefulShutdownRuntime = (dependencies: ShutdownDependencies) => {
  const {
    process,
    shutdownTimeoutMs,
    getExitOnShutdown,
    getIsShuttingDown,
    setIsShuttingDown,
    syncToHmrState,
    openCodeWatcherRuntime,
    chatDirectoryCleanupRuntime,
    sessionRuntime,
    sessionAssistRuntime,
    sessionWorkRuntime,
    sessionGoalRuntime,
    contextObligatoryRuntime,
    sessionWarmingRuntime,
    sessionTodosRuntime,
    usageHistoryRuntime,
    openChamberAccountRuntime,
    autoReviewRuntime,
    prWatchRuntime,
    extensionWaitsRuntime = null,
    laterPagesRuntime,
    sessionLead,
    landingRuntime,
    budgetRuntime,
    mergeFollowRuntime,
    messageQueueRuntime,
    dispatchResultsRuntime,
    workflowRuntime = null,
    messageSearchRuntime,
    scheduledTasksRuntime,
    getHealthCheckInterval,
    clearHealthCheckInterval,
    getTerminalRuntime,
    setTerminalRuntime,
    getMessageStreamRuntime,
    setMessageStreamRuntime,
    shouldSkipOpenCodeStop,
    getOpenCodePort,
    getOpenCodeProcess,
    setOpenCodeProcess,
    waitForPortRelease,
    getServer,
    getUiAuthController,
    setUiAuthController,
    getActiveTunnelController,
    setActiveTunnelController,
    tunnelAuthController,
    beginGuestServiceShutdown,
    stopAllGuestServices,
    extensionServiceLifetime,
    extensionSessionEvents,
    getGuestSurfaceRuntime,
    getRealtimeProxyRuntime,
    getDictationRuntime,
    getRelayService,
    getServerAccount,
    getRelayReconcileTimer,
    getSpacesHost = () => null,
    stopAccountSync = () => {},
    stopFolderWatches = () => {},
    stopExecCommands = stopActiveCommands,
  } = dependencies;

  let shutdownPromise: Promise<void> | null = null;
  const serverConnections = new Set<Socket>();
  let closingHttpServer = false;

  const trackServerConnections = (server: Server) => {
    const onConnection = (socket: Socket) => {
      if (closingHttpServer) {
        socket.destroy();
        return;
      }
      serverConnections.add(socket);
      socket.once('close', () => serverConnections.delete(socket));
    };
    server.on('connection', onConnection);
    server.once('close', () => server.off('connection', onConnection));
  };

  const stopManagedOpenCode = async () => {
    if (shouldSkipOpenCodeStop()) {
      console.log('Skipping OpenCode shutdown (external server)');
      return;
    }
    const portToRelease = getOpenCodePort();
    const openCodeProcess = getOpenCodeProcess();
    if (openCodeProcess) {
      console.log('Stopping OpenCode process...');
      await finishWithin('OpenCode', async () => {
        try {
          await openCodeProcess.close();
        } catch (error) {
          console.warn('Error closing OpenCode process:', error);
        }
      }, OPENCODE_STOP_TIMEOUT_MS);
      setOpenCodeProcess(null);
    }
    if (!(await waitForPortRelease(portToRelease, 5000))) {
      console.warn(`Timed out waiting for OpenCode port ${portToRelease} to be released during shutdown`);
    }
  };

  let openCodeStop: Promise<void> | null = null;
  const stopOpenCode = () => (openCodeStop ??= stopManagedOpenCode());

  const runShutdown = async (options: ShutdownOptions = {}) => {
    if (getIsShuttingDown()) return;

    setIsShuttingDown(true);
    beginGuestServiceShutdown();
    extensionSessionEvents?.stop?.();
    extensionServiceLifetime?.stop?.();
    extensionWaitsRuntime?.stop?.();
    laterPagesRuntime?.stop?.();
    sessionLead?.stop?.();
    syncToHmrState();
    console.log('Starting graceful shutdown...');
    const startedAt = Date.now();
    const beforeOpenCode = startedAt + BEFORE_OPENCODE_TIMEOUT_MS;
    const exitProcess = isBoolean(options.exitProcess) ? options.exitProcess : getExitOnShutdown();

    const cleanupOperations: [name: string, cleanup: Cleanup, timeoutMs?: number][] = [
      ['landing', () => landingRuntime?.stop?.(), LANDING_TIMEOUT_MS],
      ['budgets', () => budgetRuntime?.stop?.()],
      ['running commands', stopExecCommands],
      ['relay timer', () => clearInterval(getRelayReconcileTimer() ?? undefined)],
      ['extension pages', () => getGuestSurfaceRuntime()?.stop()],
      ['realtime proxy', () => getRealtimeProxyRuntime()?.stop()],
      ['isolated spaces', () => getSpacesHost()?.close()],
      ['server account', () => getServerAccount()?.dispose()],
      ['final writes', finalWritesSettled],
      ['relay', () => getRelayService()?.stop()],
      ['dictation', () => getDictationRuntime()?.stop()],
      ['account sync', stopAccountSync],
      ['folder watches', stopFolderWatches],
      ['chat folders', () => chatDirectoryCleanupRuntime?.stop()],
      ['OpenCode events', () => openCodeWatcherRuntime.stop()],
      ['sessions', () => sessionRuntime.dispose()],
      ['session assist', () => sessionAssistRuntime?.stop?.()],
      ['session work', () => sessionWorkRuntime?.stop?.()],
      ['session goals', () => sessionGoalRuntime?.stop?.()],
      ['required context', () => contextObligatoryRuntime?.stop?.()],
      ['session warming', () => sessionWarmingRuntime?.stop?.()],
      ['session todos', () => sessionTodosRuntime?.stop?.()],
      ['usage history', () => usageHistoryRuntime?.stop?.()],
      ['OpenChamber account', () => openChamberAccountRuntime?.stop?.()],
      ['auto review', () => autoReviewRuntime?.stop?.()],
      ['pull request watch', () => prWatchRuntime?.stop?.()],
      ['merge follow', () => mergeFollowRuntime?.stop?.()],
      ['message queue', () => messageQueueRuntime?.stop?.()],
      ['dispatch results', () => dispatchResultsRuntime?.stop?.()],
      ['workflows', () => workflowRuntime?.shutdown()],
      ['message search', () => messageSearchRuntime?.stop?.()],
      ['scheduled tasks', () => scheduledTasksRuntime?.stop?.()],
      ['extension services', stopAllGuestServices, GUEST_SERVICES_TIMEOUT_MS],
    ];
    for (const [name, cleanup, timeoutMs = STEP_TIMEOUT_MS] of cleanupOperations) {
      const finished = await finishWithin(name, cleanup, Math.min(timeoutMs, beforeOpenCode - Date.now()));
      if (!finished) stopOpenCode().catch(() => undefined);
    }

    const healthCheckInterval = getHealthCheckInterval();
    if (healthCheckInterval) {
      clearHealthCheckInterval(healthCheckInterval);
    }

    const terminalRuntime = getTerminalRuntime();
    if (terminalRuntime) {
      const timeLeft = Math.max(TERMINALS_MIN_MS, beforeOpenCode - Date.now());
      await finishWithin('terminals', () => terminalRuntime.shutdown(timeLeft - TERMINAL_KILL_MS), timeLeft);
      setTerminalRuntime(null);
    }

    const messageStreamRuntime = getMessageStreamRuntime();
    if (messageStreamRuntime) {
      await finishWithin('message stream', () => messageStreamRuntime.close(), Math.min(STEP_TIMEOUT_MS, beforeOpenCode - Date.now()));
      setMessageStreamRuntime(null);
    }

    await stopOpenCode();

    const server = getServer();
    if (server) {
      closingHttpServer = true;
      let closeTimeout: ReturnType<typeof setTimeout> | null = null;
      try {
        await Promise.race([
          new Promise<void>((resolve) => {
            server.close(() => {
              console.log('HTTP server closed');
              resolve();
            });
            server.closeAllConnections?.();
            for (const socket of serverConnections) socket.destroy();
          }),
          new Promise<void>((resolve) => {
            closeTimeout = setTimeout(() => {
              console.warn('Server close timeout reached, forcing shutdown');
              resolve();
            }, Math.max(SERVER_CLOSE_MIN_MS, Math.min(shutdownTimeoutMs, startedAt + WHOLE_TIMEOUT_MS - Date.now())));
          }),
        ]);
      } finally {
        if (closeTimeout) {
          clearTimeout(closeTimeout);
        }
      }
    }

    const uiAuthController = getUiAuthController();
    if (uiAuthController) {
      uiAuthController.dispose();
      setUiAuthController(null);
    }

    const activeTunnelController = getActiveTunnelController();
    if (activeTunnelController) {
      console.log('Stopping active tunnel...');
      activeTunnelController.stop();
      setActiveTunnelController(null);
      tunnelAuthController.clearActiveTunnel();
    }

    console.log('Graceful shutdown complete');
    if (exitProcess) {
      process.exit(0);
    }
  };

  const gracefulShutdown = (options: ShutdownOptions = {}) => {
    if (shutdownPromise) return shutdownPromise;
    shutdownPromise = runShutdown(options);
    return shutdownPromise;
  };

  return {
    gracefulShutdown,
    trackServerConnections,
  };
};
