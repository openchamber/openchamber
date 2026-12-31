import type { ClientRequestArgs, OutgoingHttpHeaders } from 'node:http';
import type { Duplex } from 'node:stream';
import type { RawData, WebSocketConstructor } from '../shared/websocket-contracts.js';
import type { RelayTunnelSocket } from '../relay/tunnel-client.js';
export interface SocketMessage {
    data: Buffer | string;
    binary: boolean;
}
export interface UpstreamSocket {
    readonly protocol: string;
    send(message: SocketMessage): Promise<void>;
    close(code: number, reason: string): void;
    terminate(): void;
    onMessage(listener: (message: SocketMessage) => void): void;
    onClose(listener: (code: number, reason: string) => void): void;
    pause(): void;
    resume(): void;
}
export interface SocketTarget {
    compress?: boolean | undefined;
    pathWithQuery: string;
    protocols: string[];
    sendOrigin: boolean;
    headers: OutgoingHttpHeaders;
}
export declare const RELAY_HIGH_WATER_BYTES: number;
export declare const SEND_STALL_MS = 30000;
export declare const MAX_QUEUED_BYTES: number;
export declare const sendableCloseCode: (code: number) => number;
export declare const asMessage: (data: RawData, binary: boolean) => SocketMessage;
export declare const openWsUpstream: ({ url, protocols, headers, createConnection, lookup, compress }: {
    url: string;
    protocols: string[];
    headers: OutgoingHttpHeaders;
    createConnection?: (() => Duplex) | undefined;
    lookup?: ClientRequestArgs['lookup'];
    compress?: boolean | undefined;
}, Socket?: WebSocketConstructor) => Promise<UpstreamSocket>;
export declare const openRelayUpstream: (open: () => RelayTunnelSocket, { highWater, stallMs }?: {
    highWater?: number | undefined;
    stallMs?: number | undefined;
}) => Promise<UpstreamSocket>;
export interface ClientSocket {
    send(data: Buffer | string, options: {
        binary: boolean;
    }, callback: (error?: Error) => void): void;
    close(code: number, reason: string): void;
    terminate(): void;
    on(event: 'message', listener: (data: RawData, binary: boolean) => void): void;
    once(event: 'close', listener: (code: number, reason: Buffer) => void): void;
    pause(): void;
    resume(): void;
}
export interface JoinLimits {
    highWaterBytes?: number;
    maxQueuedBytes?: number;
    stallMs?: number;
    setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
    clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}
type Side = 'machine' | 'client';
export type EndpointState = 'open' | 'closing' | 'closed';
export type DirectionState = 'open' | 'draining' | 'closed';
export interface JoinState {
    endpoints: Record<Side, EndpointState>;
    directions: Record<'toMachine' | 'toClient', DirectionState>;
}
export declare const joinSockets: (client: ClientSocket, upstream: UpstreamSocket, { maxQueuedBytes, highWaterBytes, stallMs, setTimer, clearTimer }?: JoinLimits) => {
    state: () => JoinState;
};
export {};
