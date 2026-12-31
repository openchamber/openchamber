import type { Duplex, Transform } from 'node:stream';
import type { IncomingHttpHeaders, IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import type { JsonValue } from '../event-stream/contracts.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type { UpstreamAuth, UpstreamConnections, UpstreamFailure, UpstreamPolicy, UpstreamRequester } from './contracts.js';
export interface InsideRequest {
    method?: string;
    path: string;
    headers?: OutgoingHttpHeaders;
    body?: string | Buffer | null;
    timeoutMs?: number;
}
export interface InsideResponse extends IncomingMessage {
    statusCode: number;
}
type DirectoryRequest = Pick<IncomingMessage, 'headers'> & Partial<Pick<IncomingMessage, 'rawHeaders'>>;
export declare const FREE_SOCKET_TIMEOUT_MS = 4000;
export declare const directoryHeaderFailure: (req: DirectoryRequest) => UpstreamFailure | null;
export declare function requestedDirectories(req: DirectoryRequest, url: URL): string[];
export declare const answerFailure: (res: Response, status: number, code: string, message: string) => void;
export declare const refuseRepeatedDirectoryHeader: (req: DirectoryRequest, res: Response, pathname: string) => boolean;
export declare const forwardRequestHeaders: (requestHeaders: IncomingHttpHeaders, host: string, credential: OutgoingHttpHeaders) => OutgoingHttpHeaders;
export declare const stripCredentialQuery: (url: URL) => void;
export declare function createStreamAgents({ connect, host, freeSocketTimeoutMs }: {
    connect: (id: string) => Promise<Duplex>;
    host: (id: string) => string;
    freeSocketTimeoutMs?: number | undefined;
}): UpstreamConnections;
export declare const MAX_ADAPTED_ANSWER_BYTES: number;
export interface ForwardOptions {
    body?: Buffer | null;
    adaptJson?: ((payload: JsonValue) => JsonValue) | null;
    rewriteAnswer?: (() => Transform) | null;
    timeoutMs?: number | undefined;
}
export declare const readRequestBody: (req: IncomingMessage, cap: number) => Promise<Buffer<ArrayBufferLike> | null>;
export declare function createUpstreamForwarder({ connections, requester, auth, policy, logger }: {
    connections?: UpstreamConnections | null;
    requester?: UpstreamRequester | null;
    auth: UpstreamAuth;
    policy: UpstreamPolicy;
    logger?: {
        warn?: (message: string) => void;
    };
}): {
    forward: (req: Request, res: Response, id: string, innerPath: string, search: string, options?: ForwardOptions) => Promise<void>;
    requestInside: (id: string, { method, path: requestPath, headers, body, timeoutMs }: InsideRequest) => Promise<InsideResponse>;
    close: () => void;
};
export {};
