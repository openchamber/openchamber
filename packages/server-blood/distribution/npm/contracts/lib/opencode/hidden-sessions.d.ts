export declare const createHiddenSessionRegistry: () => {
    add<SessionID>(sessionID: SessionID): void;
    has: <SessionID, Record>(sessionID: SessionID, record?: Record) => boolean;
    isHiddenPayload<Payload>(payload: Payload): boolean;
    filterSessionList<Body>(body: Body): Body | any[] | {
        data: unknown[];
    };
    filterActive<Body>(body: Body): Body | {
        [k: string]: unknown;
    };
};
