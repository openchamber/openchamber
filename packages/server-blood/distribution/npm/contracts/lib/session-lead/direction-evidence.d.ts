import type { LeadJournal } from './journal.js';
interface Selection {
    id: string;
    reports: string[];
    citations: string[];
    members: Set<string>;
    pools: string[];
}
export declare function directionEvidence(journal: LeadJournal, owner: string, selections: Selection[]): Map<string, {
    assignment?: {
        id: string;
        started: number;
        ended: number;
        tokens?: number | undefined;
        cacheReadTokens?: number | undefined;
        cost?: number | undefined;
    } | undefined;
    lastReply?: string | undefined;
    wait?: {
        since: number;
        at: number;
        minutes?: number | undefined;
        first?: number | undefined;
        on?: {
            kind: "job" | "session" | "shell" | "subagent" | "wait" | "workflow";
            id: string;
            label: string;
            lastOutputAt?: number | undefined;
            ended?: true | undefined;
        }[] | undefined;
        reports: number;
        waitingFor: string;
        escalated?: true | undefined;
    } | undefined;
    id: string;
    at: number;
    source: "pool" | "quota" | "session";
    state: string;
    text: string;
    sessionId?: string | undefined;
    title?: string | undefined;
    machine?: string | undefined;
    machineId?: string | undefined;
    poolId?: string | undefined;
    watchId?: string | undefined;
    batchId?: string | undefined;
    queue?: {
        done: number;
        total: number;
        running: number;
        blocked: number;
    } | undefined;
}[]>;
export {};
