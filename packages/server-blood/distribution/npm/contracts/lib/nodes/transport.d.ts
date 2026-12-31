import type { JsonValue } from '../shared/json-values.js';
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { Readable } from 'node:stream';
import type { z } from 'zod';
import type { NodeRoute } from './registry.js';
import type { RelayTunnels } from './routes/relay.js';
import type { SocketTarget, UpstreamSocket } from './upstream-socket.js';
import type { NodeError } from './errors.js';
export declare const nodeTimedOut: () => NodeError;
export declare function withinDeadline<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T>;
export interface NodeAnswer {
    status: number;
    headers: IncomingHttpHeaders;
    text: string;
}
export interface NodeRequest {
    method?: string;
    path: string;
    headers?: OutgoingHttpHeaders;
    body?: string | null;
    timeoutMs: number;
    signal?: AbortSignal | undefined;
}
export interface StreamRequest {
    method?: string;
    path: string;
    headers?: OutgoingHttpHeaders;
    body?: Readable | Buffer | null;
    timeoutMs?: number;
    signal?: AbortSignal | undefined;
}
export interface StreamAnswer {
    status: number;
    headers: IncomingHttpHeaders;
    body: Readable;
}
export interface RouteConnection {
    host: string;
    request: (request: StreamRequest) => Promise<StreamAnswer>;
    openSocket: (target: SocketTarget) => Promise<UpstreamSocket>;
    expect?: (serverId: string) => void;
    close: () => void;
}
export declare const parseSshDestination: (destination: string) => {
    user: string;
    host: string;
    port: number | null;
} | null;
export declare const sshArgs: (destination: string, controlDirectory: string | null, options: string[], remoteCommand: string | null) => string[];
export declare const isPrivateAddress: (address: string) => boolean;
export declare const withoutCredentials: <Value>(headers: Record<string, Value>) => Record<string, Value>;
export declare const nodeRequestSignal: (timeoutMs: number | undefined, signal?: AbortSignal) => AbortSignal | undefined;
export declare const openWindowConnection: ({ url, headers, serverId }: {
    url: string;
    headers: Record<string, string>;
    serverId: string;
}) => RouteConnection;
export type DesktopForward = (hostId: string) => Promise<number | null>;
export interface RouteContext {
    controlDirectory: string | null;
    relay: RelayTunnels;
    forward?: DesktopForward | null;
}
export declare const openRouteConnection: (route: NodeRoute, context: RouteContext) => RouteConnection;
export declare const readAnswerBytes: (body: Readable, limit?: number) => Promise<Buffer<ArrayBuffer>>;
export declare const parseJsonOrNull: (text: string) => JsonValue;
export declare const readAnswerText: (body: Readable, limit?: number) => Promise<string>;
export declare const sendToNode: (connection: RouteConnection, { method, path: requestPath, headers, body, timeoutMs, signal }: NodeRequest) => Promise<NodeAnswer>;
export declare const parseJsonAnswer: <Parsed>(answer: NodeAnswer, schema: z.ZodType<Parsed>) => Parsed | null;
