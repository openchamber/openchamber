import type { SseEnvelope, TimeoutMs, UpstreamEvent } from './contracts.js';
export interface UpstreamResponse {
    ok: boolean;
    status: number;
    body: Response['body'] | import('node:stream/web').ReadableStream<Uint8Array>;
}
export type UpstreamFetch = (url: string, options: {
    headers: Record<string, string>;
    signal: AbortSignal;
}) => Promise<UpstreamResponse>;
export type UpstreamError = {
    type: 'upstream_unavailable';
    status: number;
    response: UpstreamResponse;
} | {
    type: 'stream_error';
    error: unknown;
};
export interface UpstreamDisconnect {
    reason: 'upstream_stalled' | 'stopped' | 'closed';
}
export interface UpstreamReaderOptions {
    buildUrl: () => string | URL;
    getHeaders?: () => Record<string, string>;
    fetchImpl?: UpstreamFetch | undefined;
    parseBlock?: (block: string) => SseEnvelope | null;
    initialLastEventId?: string;
    signal?: AbortSignal;
    stallTimeoutMs?: TimeoutMs | undefined;
    reconnectDelayMs?: number | ((consecutiveFailures: number) => number) | undefined;
    reconnectMaxDelayMs?: number;
    reconnectBackoffMultiplier?: number;
    maxEventBytes?: number;
    setTimeoutImpl?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
    onEvent?: (event: UpstreamEvent) => void;
    onConnect?: (connection: {
        response: UpstreamResponse;
        lastEventId: string;
    }) => void;
    onDisconnect?: (status: UpstreamDisconnect) => void;
    onError?: (error: UpstreamError) => void;
}
export declare const DEFAULT_UPSTREAM_STALL_TIMEOUT_MS = 20000;
export declare const UPSTREAM_STALL_TIMEOUT_CONCURRENT_MS: number;
export declare const DEFAULT_UPSTREAM_RECONNECT_DELAY_MS = 250;
export declare const DEFAULT_UPSTREAM_MAX_EVENT_BYTES: number;
export declare function createUpstreamSseReader({ buildUrl, getHeaders, fetchImpl, parseBlock, initialLastEventId, signal, stallTimeoutMs, reconnectDelayMs, reconnectMaxDelayMs, reconnectBackoffMultiplier, maxEventBytes, setTimeoutImpl, onEvent, onConnect, onDisconnect, onError, }: UpstreamReaderOptions): {
    start: () => Promise<void>;
    stop: () => void;
    getLastEventId(): string;
};
