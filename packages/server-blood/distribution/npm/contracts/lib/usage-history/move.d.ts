import type { SessionInfo, SessionStatsInfo } from '@opencode/client';
import type { AcceptedOpenCodeClient } from '../openchamber-sessions/opencode-client-contract.js';
import { type HistoryFile, type ModelUsage, type UsageTokens } from './history.js';
export type UsageHistoryOpenCodeClient = AcceptedOpenCodeClient;
export type DeadlineRunner = <T>(read: (signal: AbortSignal) => Promise<T>, timeoutMs?: number) => Promise<T>;
export declare const SETTLE_MS: number;
export declare const isSessionNotFound: (cause: unknown) => boolean;
export declare const dayStart: (time: number, zone: string) => any;
export declare const dayKey: (time: number, zone: string) => any;
export declare const dayBounds: (key: string, zone: string) => {
    from: any;
    to: any;
};
export declare const statsTokens: (tokens: SessionStatsInfo['tokens']) => UsageTokens;
interface UsageEntry {
    type: 'prompt' | 'step' | 'compaction';
    time: number;
    settledAt: number;
    model: Pick<ModelUsage, 'providerID' | 'modelID' | 'variant'> | null;
    tokens: UsageTokens;
    cost: number;
}
export interface SessionUsage {
    entries: UsageEntry[];
    isSubagent: boolean;
    owners: {
        since: number;
        projectIDs: string[];
    } | null;
}
export declare const readSessionUsage: (opencode: UsageHistoryOpenCodeClient, session: SessionInfo, signal: AbortSignal) => Promise<SessionUsage>;
export declare const transferSession: (data: HistoryFile, sessionID: string, fromProjectID: string, toProjectID: string, usage: SessionUsage, at: number) => void;
export interface SessionMove {
    session: SessionInfo;
    from: string;
    to: string;
}
export declare const resolveOwners: (opencode: UsageHistoryOpenCodeClient, data: HistoryFile, listed: ReadonlyMap<string, readonly SessionInfo[]>, knownProjects: ReadonlySet<string>, signal: AbortSignal) => Promise<{
    owners: {
        [x: string]: string;
    };
    bounds: {
        [x: string]: {
            from?: number | undefined;
            through?: number | undefined;
        };
    };
    moves: SessionMove[];
    blocked: Set<string>;
    failures: Error[];
}>;
export {};
