import type { DictationRuntimeDependencies, createDictationRuntime } from '../dictation/runtime.js';
import type { MessageStreamWsRuntimeOptions, createMessageStreamWsRuntime } from '../event-stream/runtime.js';
import type { createOpenCodeEnvRuntime } from '../opencode/env-runtime.js';
import type { createTerminalRuntime } from '../terminal/runtime.js';
import type { createEnvironmentRuntime } from '../environment/runtime.js';
import type { createServerStartupRuntime, ListenOptions, ServerStartupDependencies } from './server-startup-runtime.js';
import type { createStaticRoutesRuntime } from './static-routes-runtime.js';
type TerminalOptions = Required<Pick<DictationRuntimeDependencies, 'app' | 'express' | 'uiAuthController' | 'isRequestOriginAllowed'>> & Pick<MessageStreamWsRuntimeOptions, 'rejectWebSocketUpgrade'> & Pick<ReturnType<typeof createOpenCodeEnvRuntime>, 'searchPathFor' | 'isExecutable'> & {
    server: ServerStartupDependencies['server'];
    tunnelAuthController: ServerStartupDependencies['tunnelAuthController'];
    fs: typeof import('node:fs');
    path: typeof import('node:path');
    buildAugmentedPath: () => string;
    TERMINAL_INPUT_WS_HEARTBEAT_INTERVAL_MS: number;
    environmentRuntime: ReturnType<typeof createEnvironmentRuntime> | null;
    broadcastUiEvent: (event: {
        type: string;
        properties: object;
    }) => void;
};
interface StartupPipelineDependencies {
    createTerminalRuntime: (options: TerminalOptions) => ReturnType<typeof createTerminalRuntime>;
    createDictationRuntime: typeof createDictationRuntime;
    createMessageStreamWsRuntime: typeof createMessageStreamWsRuntime;
    createServerStartupRuntime: typeof createServerStartupRuntime;
}
type PipelineOptions = ServerStartupDependencies & ListenOptions & Pick<TerminalOptions, 'fs' | 'path' | 'buildAugmentedPath' | 'searchPathFor' | 'isExecutable' | 'broadcastUiEvent'> & Pick<TerminalOptions, 'app' | 'express' | 'uiAuthController' | 'isRequestOriginAllowed' | 'rejectWebSocketUpgrade'> & Required<Pick<MessageStreamWsRuntimeOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'globalEventHub' | 'processForwardedEventPayload' | 'triggerHealthCheck' | 'upstreamStallTimeoutMs'>> & {
    messageStreamWsClients: MessageStreamWsRuntimeOptions['wsClients'];
    terminalHeartbeatIntervalMs: number;
    environmentRuntime?: TerminalOptions['environmentRuntime'];
    setupProxy: (app: TerminalOptions['app']) => void;
    bootstrapOpenCodeAtStartup: (beginOrphanSweeps: () => AbortSignal) => Promise<void>;
    startGuestOrphanSweep: (orphanSignal: AbortSignal) => void;
    syncExternalBridge: () => Promise<{
        active: boolean;
    }>;
    onListenerReady?: (() => Promise<void>) | null;
    staticRoutesRuntime: ReturnType<typeof createStaticRoutesRuntime>;
    tunnelRuntimeContext: {
        setActivePort: (port: number) => void;
    };
    attachSignals: boolean;
    apiOnly: boolean;
    dictationModelsDir: string;
};
export declare const createStartupPipelineRuntime: (dependencies: StartupPipelineDependencies) => {
    run: (options: PipelineOptions) => Promise<{
        terminalRuntime: {
            shutdown: (limitMs?: number) => Promise<void>;
            listTerminals: ({ directory }?: {
                directory?: string | undefined;
            }) => import("../terminal/runtime.js").TerminalListing[];
            readTerminal: (sessionId: string, { maxBytes }?: {
                maxBytes?: number;
            }) => import("../terminal/runtime.js").TerminalRead | null;
            closeTerminal: (sessionId: string | undefined) => Promise<boolean>;
            createSession: (fields: import("../terminal/runtime.js").TerminalRequestFields, agentSessionId?: string) => Promise<string>;
        };
        dictationRuntime: {
            stop: () => void;
        };
        messageStreamRuntime: {
            wsServer: any;
            rebindUpstream(): void;
            close(): Promise<void>;
        };
    }>;
};
export {};
