import type { Server } from 'node:http';
type Cleanup = () => void | Promise<void | object>;
type Stop = {
    stop: Cleanup;
};
type OptionalStop = Partial<Stop> | null;
type Close = {
    close: Cleanup;
};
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
    sessionRuntime: {
        dispose: Cleanup;
    };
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
    mergeFollowRuntime?: OptionalStop;
    messageQueueRuntime?: OptionalStop;
    dispatchResultsRuntime?: OptionalStop;
    workflowRuntime?: {
        shutdown: Cleanup;
    } | null;
    messageSearchRuntime?: OptionalStop;
    scheduledTasksRuntime?: OptionalStop;
    getHealthCheckInterval: () => Timer | null;
    clearHealthCheckInterval: (value: Timer) => void;
    getTerminalRuntime: () => {
        shutdown: (limitMs?: number) => void | Promise<void>;
    } | null;
    setTerminalRuntime: (value: null) => void;
    getMessageStreamRuntime: () => Close | null;
    setMessageStreamRuntime: (value: null) => void;
    shouldSkipOpenCodeStop: () => boolean;
    getOpenCodePort: () => number | null;
    getOpenCodeProcess: () => Close | null;
    setOpenCodeProcess: (value: null) => void;
    waitForPortRelease: (port: number | null, timeoutMs: number) => Promise<boolean>;
    getServer: () => Server | null;
    getUiAuthController: () => {
        dispose: Cleanup;
    } | null;
    setUiAuthController: (value: null) => void;
    getActiveTunnelController: () => Stop | null;
    setActiveTunnelController: (value: null) => void;
    tunnelAuthController: {
        clearActiveTunnel: Cleanup;
    };
    beginGuestServiceShutdown: Cleanup;
    stopAllGuestServices: Cleanup;
    extensionServiceLifetime?: OptionalStop;
    extensionSessionEvents?: OptionalStop;
    getGuestSurfaceRuntime: () => Stop | null;
    getRealtimeProxyRuntime: () => Stop | null;
    getDictationRuntime: () => Stop | null;
    getRelayService: () => Stop | null;
    getServerAccount: () => {
        dispose: Cleanup;
    } | null;
    getRelayReconcileTimer: () => Timer | null;
    getSpacesHost?: () => Close | null;
    stopAccountSync?: Cleanup;
    stopFolderWatches?: Cleanup;
    stopExecCommands?: Cleanup;
}
export declare const createGracefulShutdownRuntime: (dependencies: ShutdownDependencies) => {
    gracefulShutdown: (options?: ShutdownOptions) => Promise<void>;
    trackServerConnections: (server: Server) => void;
};
export {};
