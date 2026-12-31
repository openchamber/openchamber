import type { Attempt, Item, Pool, Profile, Report, Spent, Usage } from './contracts.js';
export declare function workerFor(item: Item, profile: Profile): string | undefined;
export declare function resumeWorker(pool: Pool, item: Item, profile: Profile): {
    worker: string | undefined;
    afterIdleId?: undefined;
    sessionId?: undefined;
    placed?: undefined;
    baseline?: undefined;
} | {
    worker: string | undefined;
    afterIdleId: string;
    sessionId: string;
    placed: {
        nodeId: string;
        directory: string;
        name: string;
    } | undefined;
    baseline: {
        tokens: number;
        cost: number;
        missing: boolean;
    } | undefined;
};
export declare function delta(attempt: Attempt, total?: {
    tokens?: number | undefined;
    cost?: number | undefined;
} | null): Spent;
export declare function closeAttempt(pool: Pool, item: Item, result?: Report, failure?: string, usage?: Usage | null, idleId?: string, context?: string): void;
