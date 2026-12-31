import type { trackBackground } from './background.js';
import { type LeadDigest, type TrackChange, type DigestChanges } from './metadata.js';
import { type LeadPool } from './overview.js';
import type { AgentStanding } from '../dispatch-results/team-standing.js';
import type { LeadJournal } from './journal.js';
import type { IndexedSession, SessionIndexChange } from '../session-index/index.js';
import type { Delegations } from '../nodes/delegations.js';
interface Stats {
    agents: number;
    activeAgents: number;
    activeMs: number;
    tokens: number | null;
    cost: number | null;
    gaps: {
        indexIncomplete: boolean;
        leadMissing: boolean;
        missingLinks: number;
        unknownActive: number;
        unknownRemoteActive: number;
        missingTime: number;
        missingTokens: number;
        missingCost: number;
        usageSessions: number;
        cacheReadTokens: number | null;
        missingCacheRead: number;
        zeroCostSessions: number;
    };
    coverage: {
        agents: string;
        activeAgents: string;
        activeMs: string;
        tokens: string;
        cost: string;
    };
}
interface CompactRow {
    poolIds: string[];
    id: string;
    title: string;
    goal: string | null;
    line: string;
    state: string;
    closedAt: number | null;
    updatedAt: number;
    results: string[];
    stats: Stats;
    sessions: {
        sessionId: string;
        title: string | null;
        machineId: string | null;
    }[];
}
type Worker = {
    born?: number | null | undefined;
    idle?: number | undefined;
    sessionId: string;
    title: string | null;
    machine: string | null;
    parent: string;
    pool: string | null;
    tokens?: number | undefined;
    cost?: number | undefined;
    cacheReadTokens?: number | undefined;
    model?: string | undefined;
    settled?: boolean;
};
interface Options {
    journal: LeadJournal;
    entries: (owner: string) => Iterable<IndexedSession>;
    complete: () => boolean;
    listPools: (owner: string) => readonly LeadPool[];
    createError: (message: string, status: number) => Error;
}
export declare function createDirections({ journal, entries, complete, listPools, createError }: Options): {
    read: (owner: string, digest?: LeadDigest) => Map<string, {
        closedAt: number | null;
        updatedAt: number;
        results: string[];
        sessionIds: string[];
        poolIds: string[];
        assignmentIds?: string[] | undefined;
        reportIds?: string[] | undefined;
        goal?: string | undefined;
        id: string;
        title: string;
        line: string;
        sessionId?: string | undefined;
    }>;
    save: (owner: string, previous: LeadDigest | undefined, changes: TrackChange[], at: number) => void;
    validate: (owner: string, digest: LeadDigest | undefined, changes: DigestChanges) => void;
    inventory: (owner: string) => {
        workers: Map<string, Worker>;
        members: Map<string, string | null>;
        lead: IndexedSession | undefined;
        descend: (roots: Iterable<string>) => Set<string>;
        closedDelegations: Set<string>;
        deliveryProblems: Map<string, number>;
    };
    loadRemote: () => Promise<void>;
    project: (owner: string, digest: LeadDigest | undefined, pools: LeadPool[], elapsed: number, live: ReadonlyMap<string, number>, known: (key: string) => boolean, continuing?: ReadonlyMap<string, string>, background?: ReturnType<typeof trackBackground>, mode?: {
        compact: boolean;
        directionId?: string | undefined;
    }) => {
        directions: CompactRow[] | {
            stats: {
                agents: number;
                activeAgents: number;
                activeMs: number;
                tokens: number | null;
                cost: number | null;
                gaps: {
                    indexIncomplete: boolean;
                    leadMissing: boolean;
                    missingLinks: number;
                    unknownActive: number;
                    unknownRemoteActive: number;
                    missingTime: number;
                    missingTokens: number;
                    missingCost: number;
                    usageSessions: number;
                    cacheReadTokens: number | null;
                    missingCacheRead: number;
                    zeroCostSessions: number;
                };
                coverage: {
                    agents: string;
                    activeAgents: string;
                    activeMs: string;
                    tokens: string;
                    cost: string;
                };
            };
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
            sessions: {
                sessionId: string;
                title: string | null;
                machine: string | null;
                machineId: string | null;
                active: boolean;
                remoteWait: string | undefined;
                wait: {
                    since: number;
                    children: string[];
                } | undefined;
            }[];
            id: string;
            title: string;
            goal: string | null;
            line: string;
            state: string;
            closedAt: number | null;
            updatedAt: number;
            results: string[];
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
        }[];
        stats: Stats;
    };
    observeDelegations: (read: Delegations['team'], load?: Delegations['load']) => void;
    remoteTeam: (owner: string, isBusy: (key: string) => boolean) => Promise<AgentStanding[] | null>;
    reset: (owner?: string) => void;
    activity: (owner: string, member: string) => void;
    member: (owner: string, key: string) => void;
    assigned: (owner: string, key: string, id?: string) => void;
    reported: (owner: string, id: string) => void;
    inventoryChanged: (change?: SessionIndexChange) => void;
    usageChanged: (entry: IndexedSession) => void;
};
export {};
