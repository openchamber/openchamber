import { type ManagedProcessRegistry } from './managed-process-registry.js';
import { type ManagedOpenCodeAdoptionOptions } from './managed-process-adoption.js';
import { topUpV1Migration } from './v1-migration-topup.js';
import { type SharedOpenCodeServiceConnector } from './shared-service.js';
import type { OpenCodeHealthFailure } from './health-contract.js';
import type { Application } from '../shared/http-contracts.js';
import type { DiagnosticJournal } from '../diagnostics/contracts.js';
import type { EnvironmentVariables, ProcessEnvironment } from '../environment/variables.js';
import { type ManagedOpenCodeLaunch, type ManagedOpenCodeLaunchSpec, type OpenCodeLaunchDiagnostics } from './launch-contract.js';
export type { OpenCodeHealthFailure, OpenCodeHealthResult, OpenCodeHealthProbeResult } from './health-contract.js';
export type { ManagedOpenCodeLaunchSpec, OpenCodeLaunchDiagnostics } from './launch-contract.js';
export interface ManagedOpenCodeProcess {
    readLaunch?: () => ManagedOpenCodeLaunch;
    url: string | null | undefined;
    pid: number | null;
    exitCode: number | null;
    signalCode: NodeJS.Signals | null;
    stderrTail: string;
    close: () => Promise<void>;
    verifyAlive?: () => Promise<boolean>;
}
export interface ManagedOpenCodeProcessSnapshot {
    pid: number | null;
    exitCode: number | null;
    signalCode: NodeJS.Signals | null;
    stderrTail: string;
}
export interface OpenCodeHealthFailureSnapshot extends OpenCodeHealthFailure {
    at: string;
    source: string;
}
export interface OpenCodeRestartDiagnostics {
    reason: string;
    healthFailure: OpenCodeHealthFailureSnapshot | null;
    process: (ManagedOpenCodeProcessSnapshot & {
        alive: boolean;
    }) | null;
    busySessionCount: number;
    at: string;
}
export interface OpenCodeLifecycleState {
    openCodeProcess: ManagedOpenCodeProcess | null;
    openCodePort: number | null;
    openCodeBaseUrl: string | null;
    openCodeWorkingDirectory: string;
    currentRestartPromise: Promise<boolean> | null;
    isRestartingOpenCode: boolean;
    lastOpenCodeError: unknown;
    lastOpenCodeLaunchDiagnostics: OpenCodeLaunchDiagnostics | null;
    lastOpenCodeHealthFailure: OpenCodeHealthFailureSnapshot | null;
    lastManagedOpenCodeProcess: ManagedOpenCodeProcessSnapshot | null;
    lastOpenCodeRestartDiagnostics: OpenCodeRestartDiagnostics | null;
    isOpenCodeReady: boolean;
    openCodeNotReadySince: number;
    isExternalOpenCode: boolean;
    isShuttingDown: boolean;
    healthCheckInterval: ReturnType<typeof setInterval> | null;
    expressApp: Application | null;
}
export interface OpenCodeLifecycleDependencies {
    state: OpenCodeLifecycleState;
    env: {
        ENV_CONFIGURED_OPENCODE_PORT: number | null;
        ENV_CONFIGURED_OPENCODE_HOST?: {
            origin: string;
            port: number;
        } | null;
        ENV_EFFECTIVE_PORT?: number | null;
        ENV_CONFIGURED_OPENCODE_HOSTNAME: string;
        ENV_SKIP_OPENCODE_START?: boolean;
    };
    syncToHmrState: () => void;
    syncFromHmrState: () => void;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    buildOpenCodeUrl: (route: string, prefixOverride?: string) => string;
    waitForReady: (url: string, timeoutMs: number) => Promise<boolean>;
    applyOpencodeBinaryFromSettings: (options?: {
        strict: boolean;
    }) => Promise<string | null | void>;
    ensureOpencodeCliEnv: () => string | null | undefined;
    ensureLocalOpenCodeServerPassword: (options: {
        rotateManaged: boolean;
    }) => Promise<string | null>;
    resolveManagedOpenCodeLaunchSpec: (binary: string | null | undefined) => ManagedOpenCodeLaunchSpec;
    setOpenCodePort: (port: number) => void;
    setupProxy: (app: Application) => void;
    clearResolvedOpenCodeBinary: () => void;
    buildAugmentedPath?: () => string;
    buildManagedOpenCodePath?: () => string;
    getManagedOpenCodeShellEnvSnapshot?: () => ProcessEnvironment | null;
    getManagedOpenCodeEnv?: () => Promise<ProcessEnvironment>;
    getUserEnvironment?: () => EnvironmentVariables;
    getActiveSessionCount?: () => number;
    managedProcessRegistry?: ManagedProcessRegistry;
    reapManagedOrphanedProcesses?: ManagedProcessRegistry['reapOrphanedProcesses'];
    managedAdoption?: ManagedOpenCodeAdoptionOptions;
    getWarmupDirectories?: () => Promise<Array<string | null>>;
    noProjectDirectory?: string | null;
    onOpenCodeRestarted?: (() => void) | null;
    managedStartupTimeoutMs?: number;
    now?: () => number;
    topUpV1SessionMigration?: typeof topUpV1Migration;
    checkOpenCodeBinary?: (launch: ManagedOpenCodeLaunchSpec) => Promise<string>;
    diagnosticJournal?: DiagnosticJournal;
    sharedService?: SharedOpenCodeServiceConnector | null;
}
export declare const createOpenCodeLifecycleRuntime: (deps: OpenCodeLifecycleDependencies) => {
    isConnectedViaSharedService: () => boolean;
    sharesLocalFilesystem: () => boolean;
    getManagedOpenCodeProcessEnv: () => ProcessEnvironment | null;
    getManagedOpenCodeLaunch: () => ManagedOpenCodeLaunch | null;
    getDefaultOpenCodeDirectory: () => Promise<string | null>;
    noteCurrentDirectory: (directory: string | null, isAllowed?: (directory: string) => Promise<boolean>) => Promise<void>;
    getManagedOpenCodePreflight: () => Promise<boolean>;
    startOpenCode: () => Promise<ManagedOpenCodeProcess>;
    restartOpenCode: (reason?: string, { whileStopped }?: {
        whileStopped?: () => Promise<void>;
    }) => Promise<boolean>;
    waitForOpenCodeReady: (timeoutMs?: number, intervalMs?: number) => Promise<void>;
    waitForAgentPresence: (agentName: string, timeoutMs?: number, intervalMs?: number) => Promise<void>;
    refreshOpenCodeAfterConfigChange: (reason: string, options?: {
        agentName?: string;
    }) => Promise<{
        reloaded: boolean;
        external: boolean;
    }>;
    bootstrapOpenCodeAtStartup: (beginOrphanSweeps?: () => AbortSignal) => Promise<void>;
    scheduleBootstrapRetry: (bootstrap: () => Promise<void>, onAlreadyRunning: () => void) => boolean;
    startHealthMonitoring: (healthCheckIntervalMs: number) => void;
    triggerHealthCheck: () => Promise<void>;
    waitForPortRelease: (port: number | null, timeoutMs: number, hostname?: string) => Promise<boolean>;
};
