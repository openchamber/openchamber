import type { JsonValue } from '../event-stream/contracts.js';
import type { MergedSessionList } from '../upstreams/session-index.js';
import type { ClaimsStore } from './claims-store.js';
import type { NodeLiveStatus, NodeProjectEntry, NodeReach, NodeSidebarEntry } from './host.js';
import type { NodeRecord, NodeRoute } from './registry.js';
import type { StreamAnswer, StreamRequest } from './transport.js';
export declare const NODE_DROP_CODES: Readonly<{
    malformed: "node_session_malformed";
    outsideRoot: "node_session_outside_root";
    hostId: "node_session_host_id";
    claimed: "node_session_claimed";
    eventHostSession: "node_event_host_session";
    eventOutsideRoot: "node_event_outside_root";
}>;
export declare const upstreamKeyOfNode: (nodeId: string) => string;
export declare const nodeIdOfUpstreamKey: (key: string) => string | null;
export declare const isMachinePath: (directory: string) => boolean;
export interface NodeSessionsHost {
    known(): Promise<NodeRecord[]>;
    liveOf(nodeId: string): {
        reach: NodeReach;
        route: NodeRoute['kind'] | null;
        status: NodeLiveStatus | null;
        projects: NodeProjectEntry[] | null;
        sidebar?: NodeSidebarEntry | null;
        chatsRoots?: string[] | null;
    };
    request(nodeId: string, request: StreamRequest): Promise<StreamAnswer>;
    want(nodeId: string): void;
    isBlocked(): boolean;
}
export interface HubProject {
    directory: string;
    identity: string | null;
    identityUnread?: boolean;
    prefix?: string;
}
export declare const atSamePathInRepository: (left: string | undefined, right: string | undefined) => boolean;
export declare function createNodeSessions({ host, hubName, readHubProjects, hubHolds, claimsStore, project, hubProbeMs, hubLookupMs, findWaitMs, listTimeoutMs, onListChange, logger, now }: {
    host: NodeSessionsHost;
    claimsStore?: ClaimsStore | null;
    project?: (nodeId: string, record: JsonValue) => JsonValue;
    hubName?: () => string;
    readHubProjects: () => Promise<HubProject[]>;
    hubHolds: (sessionId: string, signal: AbortSignal) => Promise<boolean | null>;
    hubProbeMs?: number;
    hubLookupMs?: number;
    findWaitMs?: number;
    listTimeoutMs?: number;
    onListChange?: (nodeId: string) => void;
    logger?: {
        warn?: (message: string) => void;
    };
    now?: () => number;
}): {
    index: {
        isHostSessionId: <Id>(id: Id) => boolean;
        claimedBy: <Id>(id: Id) => string | null;
        observeHostId: <Id>(id: Id) => void;
        observeHostRecords<Record>(records: Record[]): void;
        observeHostEvent<Payload>(payload: Payload): void;
        acceptList<Record>(key: string, records: Record[], { complete, adapt }: {
            complete: boolean;
            adapt?: (record: Record) => Record;
        }): import("../upstreams/session-index.js").UpstreamSessionList;
        markUnreachable(key: string): import("../upstreams/session-index.js").UpstreamSessionList;
        invalidateRecord(key: string, sessionId: string): void;
        forget(key: string): void;
        acceptEvent<Payload>(key: string, payload: Payload): boolean;
        sessionDropCode<Id, Directory = null>(key: string, sessionId: Id, directory?: Directory | null): string | null;
        claimEntries: () => [string, string][];
        restoreClaims(entries: Array<[string, string]>): void;
        claimKeys(): Set<string>;
        claimedIdsOf(key: string): string[];
        release: (key: string, sessionId: string) => void;
        snapshot(): {
            key: string;
            state: "complete" | "partial" | "stale" | "unknown";
            records: unknown[];
            conflicts: number;
        }[];
    };
    hostPageLimit: (limit: number) => number;
    mergeSessionList: <Payload>(payload: Payload, limit?: number, machineId?: string) => Promise<Payload | any[] | MergedSessionList>;
    holderOf: (sessionId: string) => string | null;
    confirmHolder: (sessionId: string) => Promise<string | null>;
    findHolder: (sessionId: string) => Promise<string | null>;
    forgetInconclusiveOwners: () => void;
    forget: (nodeId: string) => void;
    restored: Promise<void>;
    settleLists: () => Promise<boolean[]>;
    flushClaims: () => Promise<void>;
    invalidate: (nodeId: string, sessionID?: string) => void;
};
export type NodeSessions = ReturnType<typeof createNodeSessions>;
