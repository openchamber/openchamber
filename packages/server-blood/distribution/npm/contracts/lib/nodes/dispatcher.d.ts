import type { IncomingMessage } from 'node:http';
import type { JsonValue } from '../event-stream/contracts.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import type { UpstreamFailure, UpstreamRequester } from '../upstreams/contracts.js';
import { type NodeSessions } from './sessions.js';
export declare const MAX_TRANSLATED_BODY_BYTES: number;
type DirectoryRequest = Pick<IncomingMessage, 'headers' | 'method'> & Partial<Pick<IncomingMessage, 'rawHeaders'>>;
export type NodeReachState = 'checking' | 'online' | 'unreachable' | 'needs_update' | 'refused';
export interface NodeDispatcherNodes {
    isKnown(nodeId: string): Promise<boolean>;
    reachOf(nodeId: string): NodeReachState | null;
    checkReach?(nodeId: string): Promise<boolean>;
    capabilitiesOf(nodeId: string): Promise<readonly string[]>;
    tokenOf(nodeId: string): Promise<string | null>;
    requester: UpstreamRequester;
    want(nodeId: string): void;
}
export interface NodeDispatcherSessions {
    index: NodeSessions['index'];
    holderOf(sessionId: string): string | null;
    confirmHolder(sessionId: string): Promise<string | null>;
    findHolder?(sessionId: string): Promise<string | null>;
    isConflicting(sessionId: string): boolean;
}
export type NodeRoute = {
    kind: 'node';
    nodeId: string;
    sessionId?: string;
} | {
    kind: 'refused';
    failure: UpstreamFailure;
} | null;
export declare const describeNodeFailure: <Failure>(error: Failure) => UpstreamFailure;
export declare const nodeRouteOf: (req: DirectoryRequest, url: URL, sessions: NodeDispatcherSessions) => NodeRoute;
export declare const adaptSessionAnswer: (nodeId: string, project?: (record: JsonValue) => JsonValue) => (payload: JsonValue) => JsonValue;
export declare function createNodeDispatcher({ nodes, sessions, project, maxBodyBytes, logger }: {
    nodes: NodeDispatcherNodes;
    sessions: NodeDispatcherSessions;
    project?: (nodeId: string, record: JsonValue) => JsonValue;
    maxBodyBytes?: number;
    logger?: {
        warn?: (message: string) => void;
    };
}): {
    middleware: RequestHandler;
    routeOf: (req: DirectoryRequest & {
        url?: string;
        originalUrl?: string;
    }) => NodeRoute;
    skipsBodyParsing: (req: DirectoryRequest & {
        url?: string;
        originalUrl?: string;
    }) => boolean;
    close: () => void;
};
export type NodeDispatcher = ReturnType<typeof createNodeDispatcher>;
export {};
