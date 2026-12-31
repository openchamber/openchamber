import type { DispatchOutcome } from './message.js';
import type { DispatchEntry } from './runtime.js';
export declare const realIdleId: (records: unknown[], idleId: string) => string;
interface RecordPage<Item> {
    data: Item[];
    cursor?: {
        next?: string | null | undefined;
    } | undefined;
}
export declare const withOlderRecords: <Item>(page: RecordPage<Item>, limit: number, cursors: (string | null | undefined)[], readOlder: (cursor: string) => Promise<RecordPage<Item> | null>) => Promise<Item[] | null>;
export declare const readDispatchOutcome: (records: unknown[], dispatchedAt: number, afterIdleId?: string | null, { withText }?: {
    withText?: boolean;
}) => DispatchOutcome | null;
export declare const hasUnendedTurn: (records: unknown[]) => boolean;
export interface FollowedTurn {
    idleId: string;
    outcome: DispatchOutcome;
}
export declare const cutOffTurn: (records: unknown[], idleId: string) => FollowedTurn[];
export declare const latestIdleId: (records: unknown[], idleId: string) => string;
export declare const turnsAfter: (records: unknown[], entry: Pick<DispatchEntry, 'afterIdleId' | 'dispatchedAt'>, upTo?: string) => FollowedTurn[];
export declare const turnEndedBy: (records: unknown[], idleId: string) => FollowedTurn[];
export {};
