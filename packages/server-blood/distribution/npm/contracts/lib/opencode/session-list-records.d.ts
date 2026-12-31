import type { Request } from '../shared/http-contracts.js';
export declare function planSessionPage(req: Request, upstreamPath: string, canMerge: boolean, hostLimitFor: (limit: number) => number): {
    merge: boolean;
    limit: number;
    machineId: string | undefined;
    path: string;
};
export declare const withoutCursorPastTheEnd: <Payload>(payload: Payload, upstreamPath: string) => Payload | {
    data: unknown[];
    cursor: {
        [x: string]: unknown;
    };
};
export declare const sessionListRecords: <Payload>(payload: Payload) => unknown[] | null;
export declare const rootsOnlyWhenAsked: <Payload>(header: string | string[] | undefined, payload: Payload) => Payload | any[] | {
    data: {
        [x: string]: unknown;
        parentID?: unknown;
        metadata?: unknown;
        time?: unknown;
    }[];
};
