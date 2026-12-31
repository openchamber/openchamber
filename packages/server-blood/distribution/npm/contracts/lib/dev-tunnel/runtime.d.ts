import type { DevTunnelRuntimeOptions } from './contracts.js';
export declare const isDevTunnelPath: (url: string | undefined) => boolean;
export declare function createDevTunnelRuntime({ server, discoverDevServers, uiAuthController, isRequestOriginAllowed, rejectWebSocketUpgrade, logger, }: DevTunnelRuntimeOptions): {
    dispose(): void;
};
