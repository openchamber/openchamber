import type { SqliteConnection } from '../message-search/sqlite.js';
export declare function poolDemand(db: SqliteConnection, owner: string, poolId: string, revision: number): {
    approvedConcurrency: number;
    running: number;
    ready: number;
    blocked: number;
    queued: number;
    candidates: {
        key: string;
        role: string;
        roleLimit: number;
        outcome: string;
        authority: string | undefined;
        verifies: string | undefined;
        acceptance: string | undefined;
        resources: string[];
    }[];
} | null;
