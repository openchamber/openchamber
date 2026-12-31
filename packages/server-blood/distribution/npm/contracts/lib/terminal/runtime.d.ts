import { loadTerminalPtyProvider } from './pty-provider.js';
export { loadTerminalPtyProvider };
import { shutdownTerminalProcesses } from './shutdown.js';
import type { Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Stats } from 'node:fs';
import type * as nodePath from 'node:path';
import type { IWindowsPtyForkOptions, IPtyForkOptions } from 'node-pty';
import type { Application } from '../shared/http-contracts.js';
import type { RequestOriginChecker } from '../security/request-security.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import type { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import type { createEnvironmentRuntime } from '../environment/runtime.js';
import type { TerminalShellResolverOptions, TerminalLaunchMode } from './shells.js';
export type TerminalPurpose = {
    type: 'terminal';
} | {
    type: 'project-action';
    actionId: string;
    executionId: string;
    agentSessionId?: string;
};
type TerminalStatus = 'running' | 'exited';
type TerminalBackend = 'bun-pty' | 'node-pty';
type PtyOptions = IPtyForkOptions & IWindowsPtyForkOptions;
type PtyExit = {
    exitCode: number;
    signal?: number | string | undefined;
};
type Disposable = {
    dispose(): void;
};
export interface TerminalPty {
    pid: number;
    onData(listener: (data: string) => void): Disposable;
    onExit(listener: (event: PtyExit) => void): Disposable;
    write(data: string): void;
    resize(cols: number, rows: number): void;
    kill(signal?: string): void;
}
export interface TerminalPtyModule {
    spawn(executable: string, args: string[], options: PtyOptions): TerminalPty | Promise<TerminalPty>;
}
export interface TerminalPtyProvider extends TerminalPtyModule {
    backend: TerminalBackend;
}
export interface TerminalRuntimeOptions extends Pick<TerminalShellResolverOptions, 'searchPathFor' | 'isExecutable'> {
    app: Pick<Application, 'get' | 'post' | 'delete'>;
    server: Pick<Server, 'on' | 'off'>;
    fs: {
        promises: TerminalShellResolverOptions['fs']['promises'] & {
            stat(cwd: string): Promise<Pick<Stats, 'isDirectory'>>;
        };
    };
    path: Pick<typeof nodePath, 'join' | 'resolve'>;
    uiAuthController?: Pick<ReturnType<typeof createUiAuth>, 'enabled' | 'socketCredentialOf'> | null;
    tunnelAuthController?: Pick<ReturnType<typeof createTunnelAuth>, 'classifyRequestScope' | 'getActiveTunnelOrigin' | 'getTunnelSessionFromRequest' | 'bindTunnelSession' | 'hubClientOf' | 'bindHubClient'>;
    buildAugmentedPath: () => string;
    isRequestOriginAllowed: RequestOriginChecker;
    rejectWebSocketUpgrade(socket: Duplex, code: number, reason: string): void;
    TERMINAL_INPUT_WS_HEARTBEAT_INTERVAL_MS: number;
    loadPtyProvider?: () => TerminalPtyProvider | Promise<TerminalPtyProvider>;
    terminalTerminationGraceMs?: number;
    shutdownProcesses?: typeof shutdownTerminalProcesses;
    environmentRuntime?: Pick<ReturnType<typeof createEnvironmentRuntime>, 'applyToDirectory'> | null;
    broadcastUiEvent?: (event: {
        type: 'openchamber:terminal-sessions-changed';
        properties: object;
    }) => void;
    logger?: {
        warn?: typeof console.warn;
    };
}
export interface TerminalAppearanceInput {
    themeMode?: unknown;
    terminalBackground?: unknown;
    terminalForeground?: unknown;
}
export interface TerminalRequestFields extends TerminalAppearanceInput {
    cwd?: unknown;
    sessionId?: unknown;
    sessionIds?: unknown;
    cols?: unknown;
    rows?: unknown;
    shell?: unknown;
    loginShell?: unknown;
    mode?: unknown;
    command?: unknown;
    purpose?: unknown;
}
export interface TerminalListing {
    sessionId: string;
    cwd: string;
    status: TerminalStatus;
    createdAt: number | null;
    mode: TerminalLaunchMode;
    purpose: TerminalPurpose;
}
export interface TerminalRead extends TerminalListing {
    exitCode: number | null;
    signal: number | null;
    text: string;
    truncated: boolean;
    retainedBytes: number;
}
export declare function createTerminalRuntime({ app, server, fs, path, uiAuthController, tunnelAuthController, buildAugmentedPath, searchPathFor, isExecutable, isRequestOriginAllowed, rejectWebSocketUpgrade, TERMINAL_INPUT_WS_HEARTBEAT_INTERVAL_MS, loadPtyProvider, terminalTerminationGraceMs, shutdownProcesses, environmentRuntime, broadcastUiEvent, logger, }: TerminalRuntimeOptions): {
    shutdown: (limitMs?: number) => Promise<void>;
    listTerminals: ({ directory }?: {
        directory?: string | undefined;
    }) => TerminalListing[];
    readTerminal: (sessionId: string, { maxBytes }?: {
        maxBytes?: number;
    }) => TerminalRead | null;
    closeTerminal: (sessionId: string | undefined) => Promise<boolean>;
    createSession: (fields: TerminalRequestFields, agentSessionId?: string) => Promise<string>;
};
