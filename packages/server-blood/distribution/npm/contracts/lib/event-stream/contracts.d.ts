import type { UpstreamFetch, UpstreamResponse } from './upstream-reader.js';
import type { TranslatedEvent } from './translate-v2.js';
export type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;
export interface JsonObject {
    [key: string]: JsonValue | undefined;
}
export interface SseEnvelope {
    eventId?: string | null | undefined;
    directory?: string | null | undefined;
    spaceId?: string | null;
    nodeId?: string | null;
    payload?: JsonValue;
}
export interface StreamEvent {
    envelope?: SseEnvelope | null | undefined;
    payload: JsonValue;
    block?: string;
    eventId?: string | null | undefined;
    directory?: string | null | undefined;
}
export interface UpstreamEvent extends StreamEvent {
    envelope: SseEnvelope;
    block: string;
    eventId: string | null | undefined;
    directory: string | null | undefined;
}
export type TimeoutMs = number | (() => number);
export interface StreamSocket {
    readyState: number;
    bufferedAmount?: number;
    _ocBackpressureWarned?: boolean;
    send: (frame: string) => void;
    close: (code?: number, reason?: string) => void;
    on(event: 'close' | 'error', handler: () => void): void;
    on(event: 'message', handler: (data: Buffer | ArrayBuffer | Buffer[]) => void): void;
}
export interface EventRouting {
    eventId?: string | null | undefined;
    directory?: string | null;
    remote?: boolean;
}
export interface WsEventFrame<T> {
    type: 'event';
    payload: T;
    eventId?: string;
    directory?: string;
}
export interface GlobalReadyFrame {
    type: 'ready';
    scope: 'global';
    replayReset?: boolean;
    replayed?: boolean;
    cursor?: string;
}
export interface WsHeartbeat {
    intervalMs: number;
    upstreamAware: boolean;
}
export interface UpstreamConnection {
    buildOpenCodeUrl: (route: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    fetchImpl?: UpstreamFetch;
    upstreamStallTimeoutMs?: TimeoutMs | undefined;
    upstreamReconnectDelayMs?: TimeoutMs | undefined;
}
export type ForwardEventPayload = (payload: JsonValue, emit: (payload: JsonValue) => void, options?: {
    spaceId: string | null;
    nodeId?: string | null;
    translated?: () => TranslatedEvent[];
}) => void;
export interface BridgeOptions {
    wsClients: Set<StreamSocket>;
    processForwardedEventPayload: ForwardEventPayload;
    triggerHealthCheck?: (() => void) | undefined;
    heartbeatIntervalMs: number;
}
export interface InitialStreamError {
    message: string;
    closeReason?: string;
    triggerHealthCheckFor?: boolean | UpstreamResponse | null;
}
