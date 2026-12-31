export type { RelayTunnelSocket, TunnelBody, TunnelFetchInit } from './tunnel-streams.js';
export declare const RelayClientCloseCode: {
    readonly DuplicateClient: 4002;
    readonly AuthFailed: 4010;
    readonly LimitExceeded: 4029;
};
export interface TunnelWireSocket {
    readonly readyState: number;
    readonly bufferedAmount?: number;
    send(data: string | Uint8Array<ArrayBuffer>): void;
    close(code?: number, reason?: string): void;
    terminate?(): void;
    onopen: (() => void) | null;
    onmessage: ((event: {
        data: string | Uint8Array<ArrayBuffer>;
    }) => void) | null;
    onclose: ((event: {
        code: number;
        reason: string;
    }) => void) | null;
    onerror: (() => void) | null;
}
export type RelayTunnelState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';
export interface RelayTunnelStatus {
    state: RelayTunnelState;
    lastError?: string;
    terminal?: boolean;
    closeCode?: number;
}
export interface RelayTunnelClientOptions {
    relayUrl: string;
    serverId: string;
    hostEncPubJwk: JsonWebKey;
    appVersion: string;
    platform: string;
    createWireSocket?: (url: string) => TunnelWireSocket;
    abortDeliveryMs?: number;
}
export declare const createRelayTunnelClient: (options: RelayTunnelClientOptions) => {
    fetch: (input: string | URL, init?: import("./tunnel-streams.js").TunnelFetchInit) => Promise<Response>;
    openWebSocket: (pathWithQuery: string, protocols?: string[]) => import("./tunnel-streams.js").RelayTunnelSocket;
    getStatus: () => RelayTunnelStatus;
    subscribeStatus(listener: (next: RelayTunnelStatus) => void): () => void;
    retry: () => void;
    close: () => void;
};
export type RelayTunnelClient = ReturnType<typeof createRelayTunnelClient>;
