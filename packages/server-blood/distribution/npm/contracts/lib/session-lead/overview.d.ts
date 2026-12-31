import { z } from 'zod';
import { type PublishedMessage, type SummaryFacts } from './summary.js';
import { type DispatchResultMessage } from '../dispatch-results/message.js';
import { generateSmallModelText } from '../small-model/index.js';
import type { LeadJournal } from './journal.js';
import { type Language } from '../walkthrough/languages.js';
declare const poolSchema: z.ZodObject<{
    poolId: z.ZodString;
    goal: z.ZodString;
    state: z.ZodString;
    revision: z.ZodNumber;
    closedAt: z.ZodOptional<z.ZodNumber>;
    total: z.ZodNumber;
    done: z.ZodNumber;
    running: z.ZodNumber;
    blocked: z.ZodNumber;
    queued: z.ZodOptional<z.ZodNumber>;
    issues: z.ZodOptional<z.ZodNumber>;
    updatedAt: z.ZodOptional<z.ZodNumber>;
    startedAt: z.ZodOptional<z.ZodNumber>;
    tokens: z.ZodOptional<z.ZodNumber>;
    title: z.ZodOptional<z.ZodString>;
    summary: z.ZodOptional<z.ZodString>;
    accepted: z.ZodOptional<z.ZodNumber>;
    outcome: z.ZodOptional<z.ZodEnum<{
        blocked: "blocked";
        fail: "fail";
        partial: "partial";
        pass: "pass";
        ready: "ready";
    }>>;
    followUps: z.ZodOptional<z.ZodArray<z.ZodObject<{
        key: z.ZodString;
        title: z.ZodOptional<z.ZodString>;
        followUp: z.ZodObject<{
            squadId: z.ZodString;
            key: z.ZodString;
            attempt: z.ZodNumber;
            findingId: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>>>;
}, z.core.$strip>;
export type LeadPool = z.infer<typeof poolSchema>;
export declare const evidenceSchema: z.ZodPipe<z.ZodObject<{
    assignment: z.ZodOptional<z.ZodObject<{
        id: z.ZodString;
        started: z.ZodNumber;
        ended: z.ZodNumber;
        tokens: z.ZodOptional<z.ZodNumber>;
        cacheReadTokens: z.ZodOptional<z.ZodNumber>;
        cost: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    lastReply: z.ZodOptional<z.ZodString>;
    wait: z.ZodOptional<z.ZodObject<{
        since: z.ZodNumber;
        at: z.ZodNumber;
        minutes: z.ZodOptional<z.ZodNumber>;
        first: z.ZodOptional<z.ZodNumber>;
        on: z.ZodOptional<z.ZodArray<z.ZodObject<{
            kind: z.ZodEnum<{
                job: "job";
                session: "session";
                shell: "shell";
                subagent: "subagent";
                wait: "wait";
                workflow: "workflow";
            }>;
            id: z.ZodString;
            label: z.ZodString;
            lastOutputAt: z.ZodOptional<z.ZodNumber>;
            ended: z.ZodOptional<z.ZodLiteral<true>>;
        }, z.core.$strip>>>;
        reports: z.ZodNumber;
        waitingFor: z.ZodString;
        escalated: z.ZodOptional<z.ZodLiteral<true>>;
    }, z.core.$strip>>;
    id: z.ZodString;
    at: z.ZodNumber;
    source: z.ZodEnum<{
        pool: "pool";
        quota: "quota";
        session: "session";
    }>;
    state: z.ZodString;
    text: z.ZodString;
    sessionId: z.ZodOptional<z.ZodString>;
    title: z.ZodOptional<z.ZodString>;
    machine: z.ZodOptional<z.ZodString>;
    machineId: z.ZodOptional<z.ZodString>;
    poolId: z.ZodOptional<z.ZodString>;
    watchId: z.ZodOptional<z.ZodString>;
    batchId: z.ZodOptional<z.ZodString>;
    queue: z.ZodOptional<z.ZodObject<{
        done: z.ZodNumber;
        total: z.ZodNumber;
        running: z.ZodNumber;
        blocked: z.ZodNumber;
    }, z.core.$strip>>;
}, z.core.$strip>, z.ZodTransform<{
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
}, {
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
}>>;
export type OverviewLocale = string;
export interface OverviewSources {
    listPools: (owner: string) => readonly LeadPool[];
    readWatch: (owner: string, afterSeq: number) => readonly {
        seq: number;
        id: string;
        at: number;
        state: string;
        text: string;
        watchId: string;
    }[];
}
interface Options extends OverviewSources {
    journal: LeadJournal;
    clock: (owner: string) => {
        active: boolean;
        activeMs: number;
    };
    eligible: (owner: string) => boolean;
    identity?: (owner: string) => string | undefined;
    now?: () => number;
    generate?: typeof generateSmallModelText;
    saveRecap?: (owner: string, directory: string, signal: AbortSignal) => Promise<void>;
    readReply: (owner: string, directory: string, id: string, signal: AbortSignal) => Promise<PublishedMessage>;
    readUserLanguage?: (owner: string, directory: string, signal: AbortSignal) => Promise<Language | undefined>;
}
export declare function createLeadOverview({ journal, listPools, readWatch, readReply, clock, eligible, identity, saveRecap, now, generate }: Options): {
    overview: (owner: string, before: number | undefined, facts: SummaryFacts, language?: Language) => {
        decisions: {
            directionId?: string | undefined;
            id: string;
            at: number;
            topic: string;
            decision: string;
            reason: string | null;
            authority: "lead" | "user";
            supersedes?: string | undefined;
            messageId?: string | undefined;
            questionRevision?: string | undefined;
            question?: string | undefined;
            note?: string | undefined;
            sequence: number;
            supersededBy: string | undefined;
        }[];
        nextBefore: number | null;
        active: boolean;
        activeMs: number;
        sessionId: string;
        stale: boolean;
        pools: {
            poolId: string;
            goal: string;
            state: string;
            revision: number;
            closedAt?: number | undefined;
            total: number;
            done: number;
            running: number;
            blocked: number;
            queued?: number | undefined;
            issues?: number | undefined;
            updatedAt?: number | undefined;
            startedAt?: number | undefined;
            tokens?: number | undefined;
            title?: string | undefined;
            summary?: string | undefined;
            accepted?: number | undefined;
            outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            followUps?: {
                key: string;
                title?: string | undefined;
                followUp: {
                    squadId: string;
                    key: string;
                    attempt: number;
                    findingId: string;
                };
            }[] | undefined;
        }[];
        evidence: {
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
        }[];
        updatedAt: number;
        summary: string;
        summaryAt: number | null;
        summaryOutdated: boolean;
        refresh: {
            running: boolean;
            needed: boolean;
            nextAllowedAt: number | null;
            error: "failed" | "trust" | "unavailable" | null;
            reason: "no-response" | "not-configured" | undefined;
        };
    };
    ensureSummary: (owner: string, directory: string, facts: SummaryFacts, language?: Language) => Promise<void>;
    refreshOverview: (owner: string, directory: string, facts: SummaryFacts, language?: Language) => Promise<{
        decisions: {
            directionId?: string | undefined;
            id: string;
            at: number;
            topic: string;
            decision: string;
            reason: string | null;
            authority: "lead" | "user";
            supersedes?: string | undefined;
            messageId?: string | undefined;
            questionRevision?: string | undefined;
            question?: string | undefined;
            note?: string | undefined;
            sequence: number;
            supersededBy: string | undefined;
        }[];
        nextBefore: number | null;
        active: boolean;
        activeMs: number;
        sessionId: string;
        stale: boolean;
        pools: {
            poolId: string;
            goal: string;
            state: string;
            revision: number;
            closedAt?: number | undefined;
            total: number;
            done: number;
            running: number;
            blocked: number;
            queued?: number | undefined;
            issues?: number | undefined;
            updatedAt?: number | undefined;
            startedAt?: number | undefined;
            tokens?: number | undefined;
            title?: string | undefined;
            summary?: string | undefined;
            accepted?: number | undefined;
            outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            followUps?: {
                key: string;
                title?: string | undefined;
                followUp: {
                    squadId: string;
                    key: string;
                    attempt: number;
                    findingId: string;
                };
            }[] | undefined;
        }[];
        evidence: {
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
        }[];
        updatedAt: number;
        summary: string;
        summaryAt: number | null;
        summaryOutdated: boolean;
        refresh: {
            running: boolean;
            needed: boolean;
            nextAllowedAt: number | null;
            error: "failed" | "trust" | "unavailable" | null;
            reason: "no-response" | "not-configured" | undefined;
        };
    }>;
    recordReport: (owner: string, id: string, message: DispatchResultMessage) => boolean;
    syncPools: (owner: string, update?: LeadPool) => {
        pools: {
            poolId: string;
            goal: string;
            state: string;
            revision: number;
            closedAt?: number | undefined;
            total: number;
            done: number;
            running: number;
            blocked: number;
            queued?: number | undefined;
            issues?: number | undefined;
            updatedAt?: number | undefined;
            startedAt?: number | undefined;
            tokens?: number | undefined;
            title?: string | undefined;
            summary?: string | undefined;
            accepted?: number | undefined;
            outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            followUps?: {
                key: string;
                title?: string | undefined;
                followUp: {
                    squadId: string;
                    key: string;
                    attempt: number;
                    findingId: string;
                };
            }[] | undefined;
        }[];
        changed: boolean;
    };
    poolInput: (owner: string) => {
        pools: {
            poolId: string;
            goal: string;
            state: string;
            revision: number;
            closedAt?: number | undefined;
            total: number;
            done: number;
            running: number;
            blocked: number;
            queued?: number | undefined;
            issues?: number | undefined;
            updatedAt?: number | undefined;
            startedAt?: number | undefined;
            tokens?: number | undefined;
            title?: string | undefined;
            summary?: string | undefined;
            accepted?: number | undefined;
            outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            followUps?: {
                key: string;
                title?: string | undefined;
                followUp: {
                    squadId: string;
                    key: string;
                    attempt: number;
                    findingId: string;
                };
            }[] | undefined;
        }[];
        stale: boolean;
    };
    inputs: (owner: string) => {
        stale: boolean;
        pools: {
            poolId: string;
            goal: string;
            state: string;
            revision: number;
            closedAt?: number | undefined;
            total: number;
            done: number;
            running: number;
            blocked: number;
            queued?: number | undefined;
            issues?: number | undefined;
            updatedAt?: number | undefined;
            startedAt?: number | undefined;
            tokens?: number | undefined;
            title?: string | undefined;
            summary?: string | undefined;
            accepted?: number | undefined;
            outcome?: "blocked" | "fail" | "partial" | "pass" | "ready" | undefined;
            followUps?: {
                key: string;
                title?: string | undefined;
                followUp: {
                    squadId: string;
                    key: string;
                    attempt: number;
                    findingId: string;
                };
            }[] | undefined;
        }[];
        evidence: {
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
        }[];
        through: number;
        saved: {
            attempted: number;
            generated: number | null;
            summary: string;
            through: number;
            basis?: string | null | undefined;
            error: "failed" | "trust" | "unavailable" | null;
            reason: "no-response" | "not-configured" | null;
            choice: string | null;
            retry: number | null;
        } | null;
    };
    cancel: (owner: string) => void;
    stop: () => void;
};
export {};
