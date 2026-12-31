import type { RelayTunnelClient, RelayTunnelClientOptions } from '../../relay/tunnel-client.js';
import type { RelayRoute } from '../registry.js';
import type { RouteConnection } from '../transport.js';
export interface RelayTunnelsOptions {
    appVersion: string;
    platform: string;
    idleMs?: number;
    terminalHoldMs?: number;
    now?: () => number;
    createClient?: (options: RelayTunnelClientOptions) => RelayTunnelClient;
    allowsRelay?: (relayUrl: string) => boolean;
    beforeDial?: (route: RelayRoute) => Promise<void>;
}
export declare const relayAllowedByPolicy: (relayUrl: string) => boolean;
export declare function createRelayTunnels({ appVersion, platform, idleMs, terminalHoldMs, now, createClient, allowsRelay, beforeDial }: RelayTunnelsOptions): {
    connection: (route: RelayRoute) => RouteConnection;
    wake: (route: RelayRoute) => void;
    retire: (route: RelayRoute) => void;
    allows: (route: RelayRoute) => boolean;
    close: () => void;
};
export type RelayTunnels = ReturnType<typeof createRelayTunnels>;
