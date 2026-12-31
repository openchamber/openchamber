export declare const SPACE_DROP_CODES: Readonly<{
    malformed: "space_session_malformed";
    outsideRoot: "space_session_outside_root";
    hostId: "space_session_host_id";
    claimed: "space_session_claimed";
    eventHostSession: "space_event_host_session";
    eventOutsideRoot: "space_event_outside_root";
}>;
export interface SessionOwnership {
    spaceId: string;
    isHostSessionId: (id: string) => boolean;
}
export interface SpaceSessionList {
    spaceId: string;
    records: unknown[];
    state: 'unknown' | 'complete' | 'partial' | 'stale';
}
export interface NamedSpaceSessionList extends SpaceSessionList {
    name?: unknown;
    taskTitle?: unknown;
    projectDirectory?: string | null;
    directory?: string | null;
}
export declare function filterSpaceSessionRecords<Record>({ spaceId, records, isHostSessionId, claimedBy }: SessionOwnership & {
    records: Record[];
    claimedBy: (id: string) => string | null;
}): {
    records: unknown[];
    dropped: {
        [code: string]: number;
    };
};
export declare function spaceEventDropCode<Payload>({ spaceId, payload, isHostSessionId }: SessionOwnership & {
    payload: Payload;
}): string | null;
export declare function mergeSessionLists<Payload>(hostPayload: Payload, spaceLists: NamedSpaceSessionList[]): Payload | unknown[];
export declare function createSpaceSessionIndex({ logger }?: {
    logger?: {
        warn?: (message: string) => void;
    };
}): {
    isHostSessionId: <Id>(id: Id) => boolean;
    claimedBy: <Id>(id: Id) => string | null;
    observeHostRecords: <Record>(records: Record[]) => void;
    observeHostEvent: <Payload>(payload: Payload) => void;
    acceptSpaceList<Record>(spaceId: string, records: Record[], { complete }: {
        complete: boolean;
    }): SpaceSessionList;
    markUnreachable: (spaceId: string) => SpaceSessionList;
    forget: (key: string) => void;
    acceptSpaceEvent: <Payload>(key: string, payload: Payload) => boolean;
    spaceSessionDropCode: <Id, Directory = null>(key: string, sessionId: Id, directory?: Directory | null) => string | null;
    snapshot: () => SpaceSessionList[];
};
