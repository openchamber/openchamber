import { type SessionWalkLink } from '../session-lineage.js';
export type SessionReadFetch = (url: string | URL, init?: RequestInit) => Promise<Response>;
export interface SessionActivityOptions {
    buildOpenCodeUrl(route: string, directory: string): string | URL;
    getOpenCodeAuthHeaders(): Record<string, string>;
    timeoutMs?: number;
    fetchImpl?: SessionReadFetch;
    signal?: AbortSignal | undefined;
    knownWalkLink?: ((sessionId: string) => SessionWalkLink | undefined) | undefined;
}
export interface RunningSessionShell {
    sessionID: string;
    command: string;
    startedAt: number;
}
export interface RunningSessionJob {
    id: string;
    kind: string;
    sessionID: string;
    command: string | undefined;
    childSessionID?: string | undefined;
    startedAt: number;
}
export interface SessionJob extends RunningSessionJob {
    status: string;
    title?: string | undefined;
}
export interface SubagentLink {
    parentID: string | null;
    title: string;
    directory?: string | undefined;
}
export type SessionActivityProbe = ReturnType<typeof createSessionActivityProbe>;
export type ActiveSessionStatuses = NonNullable<Awaited<ReturnType<SessionActivityProbe['fetchActiveSessionStatuses']>>>;
export declare const isRunningJob: (job: Pick<SessionJob, 'kind' | 'status' | 'startedAt'>, now: number) => boolean;
export declare const createSessionActivityProbe: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, timeoutMs, fetchImpl, signal: parentSignal, knownWalkLink }: SessionActivityOptions) => {
    fetchActiveSessionStatuses: () => Promise<import("../shared/json-values.js").JsonObject | null>;
    hasWorkingChildren: (sessionId: string, statuses: NonNullable<Awaited<ReturnType<() => Promise<import("../shared/json-values.js").JsonObject | null>>>>) => Promise<boolean | null>;
    hasWorkingDescendants: (sessionId: string, statuses: NonNullable<Awaited<ReturnType<() => Promise<import("../shared/json-values.js").JsonObject | null>>>>) => Promise<boolean | null>;
    fetchRunningShells: (directory: string) => Promise<RunningSessionShell[] | null>;
    fetchRunningBackgroundJobs: (sessionId: string) => Promise<RunningSessionJob[] | null | undefined>;
    fetchBackgroundJobs: (sessionId: string) => Promise<SessionJob[] | null | undefined>;
    fetchSubagentLink: (sessionId: string) => Promise<SubagentLink | null | undefined>;
    fetchAllRunningBackgroundJobs: ({ includeSubagents }?: {
        includeSubagents?: boolean | undefined;
    }) => Promise<RunningSessionJob[] | null | undefined>;
};
