import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { Readable } from 'node:stream';
import { z } from 'zod';
import type { JsonValue, TimeoutMs } from '../event-stream/contracts.js';
export interface UpstreamEventAnswer {
    statusCode: number;
    headers: IncomingHttpHeaders;
    body: Readable;
}
export type UpstreamEventRequest = (key: string, request: {
    path: string;
    headers: OutgoingHttpHeaders;
    timeoutMs?: number;
}) => Promise<UpstreamEventAnswer>;
export interface UpstreamControlHooks {
    path: string;
    onConnect(key: string, isCurrent: () => boolean): void;
    onEvent(key: string, payload: JsonValue): void;
    onDisconnect?(key: string): void;
}
export interface UpstreamEventSourcesOptions {
    logTag: string;
    describe: (key: string) => string;
    request: UpstreamEventRequest;
    eventPath: string;
    statusPath: string;
    onConnect(key: string, wasReady: boolean): void;
    onDisconnect(key: string): void;
    onEvent(key: string, payload: JsonValue): void;
    onStatus(key: string, payload: JsonValue, sessionId: string, status: string, readStartedAt: number): void;
    onPending?(key: string, pending: UpstreamPending, readStartedAt: number): void;
    control?: UpstreamControlHooks | null;
    errorCodeOf: <Cause>(error: Cause) => string | null;
    logger?: {
        warn?: (message: string) => void;
    };
    stallTimeoutMs?: TimeoutMs | undefined;
    stateStallTimeoutMs?: TimeoutMs | undefined;
}
export declare const RECONNECT_CAP_MS = 60000;
export declare const reconnectDelayAfter: (failures: number) => number;
declare const pendingSchema: z.ZodRecord<z.ZodString, z.ZodObject<{
    permissions: z.ZodDefault<z.ZodArray<z.ZodRecord<z.ZodString, z.ZodJSONSchema>>>;
    forms: z.ZodDefault<z.ZodArray<z.ZodRecord<z.ZodString, z.ZodJSONSchema>>>;
}, z.core.$strip>>;
export type UpstreamPending = z.infer<typeof pendingSchema>;
export declare const readCappedText: (body: Readable, cap: number) => Promise<string>;
export declare function createUpstreamEventSources({ logTag, describe, request, eventPath, statusPath, onConnect, onDisconnect, onEvent, onStatus, onPending, control, errorCodeOf, logger, stallTimeoutMs, stateStallTimeoutMs }: UpstreamEventSourcesOptions): {
    start: (key: string) => void;
    stop: (key: string) => boolean;
    has: (key: string) => boolean;
    keys: () => string[];
    close(): void;
};
export type UpstreamEventSources = ReturnType<typeof createUpstreamEventSources>;
export {};
