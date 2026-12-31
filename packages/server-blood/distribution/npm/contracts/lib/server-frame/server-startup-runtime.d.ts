import type { Server } from 'node:http';
import type { createTunnelRoutesRuntime, NormalizedTunnelRouteRequest, TunnelRoutesDependencies } from '../tunnels/routes.js';
type TunnelStart = ReturnType<typeof createTunnelRoutesRuntime>['startTunnelWithNormalizedRequest'];
type StartupTunnelRequest = Omit<NormalizedTunnelRouteRequest, 'selectedPresetId' | 'selectedPresetName' | 'httpsPort'>;
type TunnelReady = (publicUrl: Awaited<ReturnType<TunnelStart>>['publicUrl'], connectUrl: string | null) => void;
export interface ServerStartupDependencies extends Pick<TunnelRoutesDependencies, 'crypto' | 'normalizeTunnelBootstrapTtlMs' | 'readSettingsFromDiskMigrated' | 'tunnelAuthController'> {
    process: Pick<NodeJS.Process, 'env' | 'send' | 'connected' | 'on'>;
    server: Server;
    startTunnelWithNormalizedRequest: TunnelStart;
    gracefulShutdown: () => void | Promise<void>;
    getSignalsAttached: () => boolean;
    setSignalsAttached: (attached: boolean) => void;
    syncToHmrState: () => void;
    TUNNEL_MODE_QUICK: string;
    TUNNEL_MODE_MANAGED_LOCAL: string;
    TUNNEL_MODE_MANAGED_REMOTE: string;
}
export interface ListenOptions {
    port: number;
    bindHost: string;
    unauthenticatedLan: boolean;
    startupTunnelRequest: StartupTunnelRequest | null;
    onTunnelReady: TunnelReady | null;
}
export interface ServerReadyMessage {
    type: 'openchamber:ready';
    port: number;
    unauthenticatedLan: boolean;
}
export declare const createServerStartupRuntime: (dependencies: ServerStartupDependencies) => {
    startListeningAndMaybeTunnel: ({ port, bindHost, unauthenticatedLan, startupTunnelRequest, onTunnelReady, }: ListenOptions) => Promise<{
        activePort: number;
    }>;
    attachProcessHandlers: ({ attachSignals }: {
        attachSignals: boolean;
    }) => void;
};
export {};
