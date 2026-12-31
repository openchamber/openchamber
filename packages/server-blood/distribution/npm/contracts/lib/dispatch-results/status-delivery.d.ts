import { z } from 'zod';
import { OPERATOR_CHILD_NOTE_SOURCE } from '../openchamber-sessions/create-session.js';
import type { ShellState } from './bound-wait.js';
import type { OwnWork } from './own-work.js';
import type { SessionReport } from './report.js';
import { type ReportCause } from './message.js';
import type { DispatchEntry, DispatchOutcome, DispatchPermissionRule, DispatchResultMessage } from './runtime.js';
import { type FollowedTurn } from './turns.js';
export declare const CHECK_IN_SOURCE = "openchamber-check-in";
export declare const statusEntryFields: {
    completedAssignment: z.ZodOptional<z.ZodLiteral<true>>;
    reportAt: z.ZodOptional<z.ZodNumber>;
    silent: z.ZodOptional<z.ZodLiteral<true>>;
    reminded: z.ZodOptional<z.ZodLiteral<true>>;
    passed: z.ZodOptional<z.ZodArray<z.ZodString>>;
    unreported: z.ZodOptional<z.ZodLiteral<true>>;
    waiting: z.ZodOptional<z.ZodObject<{
        since: z.ZodNumber;
        at: z.ZodNumber;
        minutes: z.ZodOptional<z.ZodNumber>;
        waitingFor: z.ZodString;
        summary: z.ZodString;
        checkIns: z.ZodNumber;
        first: z.ZodOptional<z.ZodNumber>;
        reports: z.ZodOptional<z.ZodNumber>;
        escalated: z.ZodOptional<z.ZodLiteral<true>>;
        blocked: z.ZodOptional<z.ZodLiteral<true>>;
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
            file: z.ZodOptional<z.ZodString>;
            directory: z.ZodOptional<z.ZodString>;
            lastOutputAt: z.ZodOptional<z.ZodNumber>;
            ended: z.ZodOptional<z.ZodLiteral<true>>;
        }, z.core.$strip>>>;
    }, z.core.$strip>>;
    episode: z.ZodOptional<z.ZodObject<{
        since: z.ZodNumber;
        at: z.ZodNumber;
        minutes: z.ZodOptional<z.ZodNumber>;
        waitingFor: z.ZodString;
        summary: z.ZodString;
        checkIns: z.ZodNumber;
        first: z.ZodOptional<z.ZodNumber>;
        reports: z.ZodOptional<z.ZodNumber>;
        escalated: z.ZodOptional<z.ZodLiteral<true>>;
        blocked: z.ZodOptional<z.ZodLiteral<true>>;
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
            file: z.ZodOptional<z.ZodString>;
            directory: z.ZodOptional<z.ZodString>;
            lastOutputAt: z.ZodOptional<z.ZodNumber>;
            ended: z.ZodOptional<z.ZodLiteral<true>>;
        }, z.core.$strip>>>;
        openTurn: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
    interim: z.ZodOptional<z.ZodLiteral<true>>;
    promptedAt: z.ZodOptional<z.ZodNumber>;
    asked: z.ZodCatch<z.ZodOptional<z.ZodArray<z.ZodObject<{
        after: z.ZodOptional<z.ZodNullable<z.ZodString>>;
        pending: z.ZodOptional<z.ZodArray<z.ZodString>>;
        id: z.ZodOptional<z.ZodString>;
        now: z.ZodOptional<z.ZodLiteral<true>>;
        turn: z.ZodOptional<z.ZodString>;
    }, z.core.$strip>>>>;
    quiet: z.ZodOptional<z.ZodArray<z.ZodString>>;
    claimed: z.ZodOptional<z.ZodArray<z.ZodString>>;
    statusNote: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodLiteral<true>]>>;
    checkIn: z.ZodOptional<z.ZodObject<{
        messageId: z.ZodString;
        reason: z.ZodEnum<{
            ended: "ended";
            "no-status": "no-status";
            "nothing-runs": "nothing-runs";
            overdue: "overdue";
        }>;
        text: z.ZodString;
        waitAt: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strip>>;
};
type Waiting = NonNullable<DispatchEntry['waiting']>;
type CheckIn = NonNullable<DispatchEntry['checkIn']>;
export interface ChildMessage {
    id: string;
    text: string;
    description: string;
    metadata: {
        source: typeof CHECK_IN_SOURCE;
        reason: CheckIn['reason'];
        parentSessionID: string;
    } | {
        source: typeof OPERATOR_CHILD_NOTE_SOURCE;
        parentSessionID: string;
    };
    delivery?: 'steer';
    resume: boolean;
}
export interface ChildPermissions {
    ownerId: string | null;
    permissions: DispatchPermissionRule[];
}
interface WatchedChild {
    title: string;
    active: ReadonlySet<string>;
    report: SessionReport | null;
    newestIdleId: string | null;
    records: unknown[];
}
type OpenChild = Pick<WatchedChild, 'title' | 'active' | 'report'>;
interface StatusDeliveryOptions {
    now: () => number;
    waitCheckMs: number;
    waitGraceMs: number;
    settleRecheckMs: number;
    nothingRunsSince: Map<string, number>;
    readInbox: (sessionId: string) => Promise<unknown[] | null>;
    readShell: (shellId: string, directory: string) => Promise<ShellState | null>;
    persist: (ids: string[]) => Promise<void>;
    readOwnWork: (sessionId: string, active: ReadonlySet<string>) => Promise<OwnWork | null>;
    createMessageId: (now: number) => string;
    buildMessage: (input: {
        sessionId: string;
        title: string;
        outcome: DispatchOutcome;
        body: string;
        status?: SessionReport['state'];
        wakesLead?: true;
        cause?: ReportCause;
    }) => DispatchResultMessage;
    postToChild: (sessionId: string, message: ChildMessage) => Promise<void>;
    readChild: (sessionId: string) => Promise<ChildPermissions | null>;
    writePermissions: (sessionId: string, permissions: DispatchPermissionRule[]) => Promise<void>;
    isCurrent: (entry: DispatchEntry) => boolean;
}
export declare const firstEstimate: (wait: Pick<Waiting, 'first' | 'minutes'>) => number | undefined;
export declare const currentWait: ({ episode, waiting }: DispatchEntry) => Waiting | undefined;
export declare const createStatusDelivery: ({ now, waitCheckMs, waitGraceMs, settleRecheckMs, nothingRunsSince, readInbox, readShell, persist, readOwnWork, createMessageId, buildMessage, postToChild, readChild, writePermissions, isCurrent }: StatusDeliveryOptions) => {
    decide: (entry: DispatchEntry, child: WatchedChild, turns: FollowedTurn[]) => Promise<'legacy' | 'minted' | {
        hold: number;
        newTurn: boolean;
    }>;
    mintArchived: (entry: DispatchEntry, child: WatchedChild, ended: FollowedTurn[]) => Promise<"minted" | "nothing-owed" | {
        hold: number;
        newTurn: boolean;
    }>;
    watchOpenTurn: (entry: DispatchEntry, child: OpenChild) => Promise<void>;
    sendSavedCheckIn: (entry: DispatchEntry, child: Pick<WatchedChild, 'report' | 'newestIdleId' | 'records' | 'active'>) => Promise<void>;
    upgradeChild: (entry: DispatchEntry) => Promise<void>;
};
export {};
