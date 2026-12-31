export interface CheckRun {
    id?: number | undefined;
    name?: string;
    app?: {
        id?: number | undefined;
        slug?: string;
    } | null;
    started_at?: string | null | undefined;
    status?: string;
    conclusion?: string | null;
}
export interface ChecksSummary {
    state: 'failure' | 'pending' | 'success' | 'unknown';
    total: number;
    success: number;
    failure: number;
    pending: number;
    inProgress: number;
    queued: number;
    startedAt?: string;
}
interface SummarizedCheckRun {
    status?: unknown;
    conclusion?: unknown;
    started_at?: unknown;
}
export declare function dedupeCheckRuns<Run extends CheckRun | null | undefined>(checkRuns: readonly Run[]): Run[];
export declare function summarizeChecks(checkRuns: readonly (SummarizedCheckRun | null | undefined)[], statuses: readonly {
    state: string;
}[]): ChecksSummary;
export declare function summarizeCheckRead(checkRuns: readonly SummarizedCheckRun[] | null, statuses: readonly {
    state: string;
}[] | null): ChecksSummary | null;
export {};
