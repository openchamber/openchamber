import type { TrackerSessionStatusResult } from '../trackers/tracker-contract.js';
interface LinearSessionStatusInput {
    kind?: unknown;
    sessionId?: unknown;
    issueIdentifier?: unknown;
    sessionOrigin?: unknown;
    organizationId?: unknown;
}
export declare class LinearSessionStatusError extends Error {
    code: string;
    constructor(message: string, code: string);
}
export { isPublicSessionOrigin, readSessionOrigin, buildSessionOpenUrl as buildLinearSessionOpenUrl, buildSessionStatusComment as buildLinearSessionStatusComment, } from '../trackers/session-origin.js';
export declare function pruneSessionStatusRecords<Value>(records: Record<string, Value>, limit?: number): Record<string, Value | undefined>;
export declare function postLinearSessionStatus(input: LinearSessionStatusInput | null | undefined): Promise<TrackerSessionStatusResult>;
