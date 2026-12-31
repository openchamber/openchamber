export { openOutboundWebSocket, relayDialBypassesProxy } from './relay-socket.js';
import type { WebSocket as RelayWebSocket } from '../shared/websocket-contracts.js';
import type { RelayIdentity } from './identity.js';
export interface RelayHostStatus {
    state: string;
    lastError: string | null;
    connectedClients: number;
    identityConflict: boolean;
}
export interface RelayHostOptions {
    relayUrl: string;
    identity: Pick<RelayIdentity, 'serverId' | 'hostEncPrivateKey' | 'signRelayAuth'>;
    localPort?: number;
    getLocalPort?: () => number;
    onStatus?: (status: RelayHostStatus) => void;
    onShareState?: (shareId: string) => void;
    onHookEvent?: () => void;
    logger?: Pick<Console, 'warn'> & Partial<Pick<Console, 'info'>>;
    createSocket?: (url: string) => RelayWebSocket<Buffer>;
    batchWindowMs?: number;
    batch?: boolean;
    flowControl?: boolean;
    compact?: boolean;
}
export declare const describeRelayError: (cause: unknown) => string;
export declare const startRelayHost: ({ relayUrl, identity, localPort, getLocalPort, onStatus, onShareState, onHookEvent, logger, createSocket, batchWindowMs, batch, flowControl, compact }: RelayHostOptions) => {
    stop: () => void;
    getStatus: () => RelayHostStatus;
};
