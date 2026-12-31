import type { WaitNote } from '../dispatch-results/report.js';
import type { DispatchEntry } from '../dispatch-results/runtime.js';
import type { poolStatus } from '../pools/status.js';
import type { createDirections } from './directions.js';
import type { LeadJournal } from './journal.js';
import type { LeadDigest } from './metadata.js';
import type { createRoster } from './roster.js';
type PoolStatus = ReturnType<typeof poolStatus>;
type MemberState = 'blocked' | 'working' | 'waiting' | 'done' | 'failed' | 'needs-decision' | 'unknown' | 'idle';
export interface TeamStatusSources {
    readWaits: () => Promise<readonly DispatchEntry[]>;
    readPoolStatus: (owner: string) => readonly PoolStatus[];
}
export interface ObservedTeam {
    live: ReadonlyMap<string, number>;
    held: ReadonlySet<string>;
    known: ReadonlySet<string>;
    reports: ReadonlyMap<string, {
        state: string;
        at: number;
        text: string;
        wait?: WaitNote | undefined;
    }>;
}
interface Options extends TeamStatusSources {
    journal: LeadJournal;
    directions: Pick<ReturnType<typeof createDirections>, 'inventory' | 'loadRemote' | 'read'>;
    roster: Pick<ReturnType<typeof createRoster>, 'live' | 'known' | 'hasSnapshot'>;
    steps: ReadonlyMap<string, number>;
    isHeld: (key: string) => boolean;
    complete: () => boolean;
}
export declare const createTeamStatus: ({ journal, directions, roster, steps, isHeld, complete, readWaits, readPoolStatus }: Options) => (owner: string, digest?: LeadDigest, observed?: ObservedTeam, fullReports?: boolean) => Promise<{
    at: number;
    complete: boolean;
    totals: {
        members: number;
        working: number;
        waiting: number;
        idle: number;
        needsDecision: number;
        blocked: number;
        done: number;
        failed: number;
        unknown: number;
        tokens: number | null;
        cost: number | null;
        missingTokens: number;
        missingCost: number;
        lead: {
            tokens: number | null;
            cost: number | null;
        };
    };
    members: {
        sessionId: string;
        title: string | null;
        machine: string | null;
        model: string | null;
        machineId?: string | undefined;
        state: MemberState;
        stateSince: number | null;
        lastProgressAt: number | null;
        providerStall?: { since: number; at: number; error?: string | undefined; continuation?: string | undefined } | undefined;
        lastReport: {
            state: string;
            at: number;
            summary: string;
        } | null;
        wait: {
            for: string;
            since: number;
            ageMinutes: number;
            firstEstimate: number | null;
            estimate: number | null;
            reports: number;
            on: {
                kind: "job" | "session" | "shell" | "subagent" | "wait" | "workflow";
                id: string;
                lastOutputAt?: number | undefined;
                ended?: true | undefined;
                label: string;
            }[];
            lastOutputAt: number | null;
            running: string[];
        } | {
            for: null;
            since: number | null;
            ageMinutes: number | null;
            firstEstimate: null;
            estimate: null;
            reports: null;
            running: never[];
            on: never[];
            lastOutputAt: null;
        } | undefined;
        idle: boolean;
        assignmentId: string | null;
        assignedAt: number | null;
        assignments: number;
        trackId: string | null;
        tokens: number | null;
        cost: number | null;
        subtree: {
            agents: number;
            active: number;
            tokens: number | null;
            cost: number | null;
        };
    }[];
    squads: {
        squadId: string;
        goal: string;
        state: "done" | "paused" | "running" | "stopped" | "stopping";
        total: number;
        done: number;
        running: number;
        blocked: number;
        queued: number;
        limit: number;
        free: number;
        claimable: number;
        oldestQueuedAt: number | null;
        tokens: number;
        cost: number;
        spendMissing: boolean;
        waiting: {
            key: string;
            reasons: import("../pools/queue.js").Blocker[];
        }[];
        waitingOmitted: number;
    }[];
}>;
export {};
