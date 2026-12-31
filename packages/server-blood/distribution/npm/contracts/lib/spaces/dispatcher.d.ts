import type { IncomingHttpHeaders, IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import type { Duplex } from 'node:stream';
import type { RequestHandler } from '../shared/http-contracts.js';
import type { UpstreamFailure } from '../upstreams/contracts.js';
import { requestedDirectories } from '../upstreams/forwarder.js';
import { isSpaceDirectory } from '../upstreams/remote-directory.js';
export { requestedDirectories };
export interface SpaceDispatcherTransport {
    listSpaceIds(): Promise<{
        ids: unknown[];
        failure: unknown;
    }>;
    connect(spaceId: string): Promise<Duplex>;
    readToken(spaceId: string): Promise<string>;
}
export interface SpaceDispatcherOptions {
    transport: SpaceDispatcherTransport;
    now?: (() => number) | undefined;
    logger?: {
        warn?: (message: string) => void;
    };
    freeSocketTimeoutMs?: number | undefined;
}
type DirectoryValue = string | string[];
type DirectoryRequest = Pick<IncomingMessage, 'headers'> & Partial<Pick<IncomingMessage, 'rawHeaders'>>;
type RouteRequest = DirectoryRequest & Pick<IncomingMessage, 'url'> & {
    originalUrl?: string;
};
export interface SpaceRoute {
    spaceId: string;
    path: string;
}
export type SpaceFailure = UpstreamFailure;
export declare function parseSpaceRoute(pathname: string): SpaceRoute | null;
export { isSpaceDirectory };
export declare const isDirectoryOfSpace: (value: DirectoryValue, spaceId: string) => boolean;
export declare function classifySpacePath(pathname: string): "host_only" | "refused_across_boundary" | null;
export declare function spaceRouteOf(req: DirectoryRequest, url: URL): SpaceRoute | null;
export declare const isSpaceRequest: (req: RouteRequest) => boolean;
export declare const describeFailure: <Failure>(error: Failure) => SpaceFailure;
export declare const forwardRequestHeaders: (requestHeaders: IncomingHttpHeaders, cookie: string) => OutgoingHttpHeaders;
export declare function createSpaceDispatcher({ transport, now, logger, freeSocketTimeoutMs }: SpaceDispatcherOptions): {
    middleware: RequestHandler;
    validateDirectoryHeaders: RequestHandler;
    close: () => void;
    isSpaceDirectory: typeof isSpaceDirectory;
    isSpaceRequest: typeof isSpaceRequest;
    requestInside: (id: string, { method, path: requestPath, headers, body, timeoutMs }: import("../upstreams/forwarder.js").InsideRequest) => Promise<import("../upstreams/forwarder.js").InsideResponse>;
    spaceSessions: {
        isKnownSpace: (spaceId: string) => Promise<boolean>;
        cookieFor: (spaceId: string) => Promise<string>;
        renew: (spaceId: string) => Promise<string>;
    };
};
