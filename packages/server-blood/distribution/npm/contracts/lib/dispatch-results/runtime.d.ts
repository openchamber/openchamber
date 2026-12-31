import { z } from 'zod';
import { type LeadReportSources } from './team-standing.js';
import { type OwnWorkSources } from './own-work.js';
import { dispatchEventSchema } from './events.js';
import { type SessionReport } from './report.js';
import { type SentPrompt } from './asked.js';
import { type DispatchOutbox, type RemoteEntryOwner } from './remote-owner.js';
export { buildDispatchResultMessage, createMessageId, escapeAttribute, type DispatchOutcome, type DispatchResultMessage } from './message.js';
declare const entrySchema: z.ZodObject<{
    provider: z.ZodOptional<typeof import('./provider-recovery.js').providerState>;
    deliveryProblem: z.ZodOptional<z.ZodLiteral<true>>;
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
    id: z.ZodString;
    parentSessionId: z.ZodString;
    sessionId: z.ZodString;
    dispatchedAt: z.ZodNumber;
    afterIdleId: z.ZodOptional<z.ZodNullable<z.ZodString>>;
    messageId: z.ZodOptional<z.ZodString>;
    reportId: z.ZodOptional<z.ZodString>;
    follow: z.ZodOptional<z.ZodLiteral<true>>;
    awaitingTurn: z.ZodOptional<z.ZodLiteral<true>>;
    targetIdleId: z.ZodOptional<z.ZodString>;
    held: z.ZodOptional<z.ZodObject<{
        since: z.ZodNumber;
        bodies: z.ZodArray<z.ZodString>;
        asked: z.ZodOptional<z.ZodLiteral<true>>;
        askedNow: z.ZodOptional<z.ZodLiteral<true>>;
    }, z.core.$strip>>;
    watching: z.ZodOptional<z.ZodLiteral<true>>;
    remoteOwner: z.ZodOptional<z.ZodObject<{
        hub: z.ZodString;
        hubLabel: z.ZodString;
    }, z.core.$strip>>;
    closing: z.ZodOptional<z.ZodLiteral<true>>;
    lastMessage: z.ZodOptional<z.ZodLiteral<true>>;
    chosenByAuto: z.ZodOptional<z.ZodLiteral<true>>;
    outgoing: z.ZodOptional<z.ZodObject<{
        text: z.ZodString;
        description: z.ZodString;
        metadata: z.ZodObject<{
            source: z.ZodLiteral<"openchamber-session">;
            sessionID: z.ZodString;
            assignment: z.ZodOptional<z.ZodObject<{
                id: z.ZodString;
                started: z.ZodNumber;
                ended: z.ZodNumber;
                tokens: z.ZodOptional<z.ZodNumber>;
                cacheReadTokens: z.ZodOptional<z.ZodNumber>;
                cost: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strip>>;
            state: z.ZodEnum<{
                cancelled: "cancelled";
                completed: "completed";
                error: "error";
            }>;
            status: z.ZodOptional<z.ZodEnum<{
                done: "done";
                failed: "failed";
                "needs-decision": "needs-decision";
                waiting: "waiting";
            }>>;
            title: z.ZodOptional<z.ZodString>;
            wakesLead: z.ZodOptional<z.ZodLiteral<true>>;
            cause: z.ZodCatch<z.ZodOptional<z.ZodEnum<{
                answer: "answer";
                asks: "asks";
                hung: "hung";
                reply: "reply";
                stopped: "stopped";
                works: "works";
            }>>>;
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
        }, z.core.$strip>;
    }, z.core.$strip>>;
}, z.core.$strip>;
declare const sessionRecordSchema: z.ZodObject<{
    location: z.ZodCatch<z.ZodOptional<z.ZodObject<{
        directory: z.ZodString;
    }, z.core.$strip>>>;
    title: z.ZodOptional<z.ZodString>;
    time: z.ZodOptional<z.ZodObject<{
        archived: z.ZodOptional<z.ZodNullable<z.ZodNumber>>;
    }, z.core.$strip>>;
    metadata: z.ZodOptional<z.ZodUnknown>;
    permissions: z.ZodOptional<z.ZodArray<z.ZodJSONSchema>>;
}, z.core.$strip>;
export type DispatchPermissionRule = NonNullable<z.output<typeof sessionRecordSchema>['permissions']>[number];
export type DispatchEntry = z.infer<typeof entrySchema>;
export interface DispatchRegistration {
    handoff?: import('./provider-recovery.js').Handoff;
    parentSessionId: string;
    sessionId: string;
    dispatchedAt: number;
    afterIdleId?: string | null;
    remoteOwner?: RemoteEntryOwner;
    follow?: boolean;
    chosenByAuto?: true;
    prompt?: SentPrompt;
}
export type ParentMessage = Pick<DispatchRegistration, 'parentSessionId' | 'sessionId' | 'dispatchedAt' | 'remoteOwner' | 'handoff'> & {
    prompt: SentPrompt;
};
export interface DispatchResultsOptions extends LeadReportSources {
    providerClient?: () => import('../openchamber-sessions/opencode-client-contract.js').SessionClient;
    globalEventHub: {
        subscribeEvent: (listener: (event: DispatchEventSource) => void) => () => void;
        subscribeStatus: (listener: (status: {
            type: string;
        }) => void) => () => void;
        isConnected?: () => boolean;
    };
    buildOpenCodeUrl: (fetchPath: string, query: string) => string | URL;
    getOpenCodeAuthHeaders: () => Record<string, string>;
    dataDir: string;
    isSessionArchived?: (sessionId: string) => boolean | Promise<boolean>;
    fetchImpl?: typeof fetch;
    now?: () => number;
    quietMs?: number;
    retryDelayMs?: (failures: number) => number;
    settleRecheckMs?: number;
    waitCheckMs?: number;
    waitGraceMs?: number;
    sharesFilesystem?: () => boolean;
    ownWorkSources?: () => OwnWorkSources;
    outbox?: () => DispatchOutbox | null;
    machineLabel?: () => string;
}
export type WatchedSession = {
    kind: 'running';
    title: string;
    ownerId: string | null;
    archived: boolean;
    active: ReadonlySet<string>;
    report: SessionReport | null;
} | {
    kind: 'deleted';
} | {
    kind: 'ended';
    title: string;
    records: unknown[];
    ownerId: string | null;
    archived: boolean;
    active: ReadonlySet<string>;
    report: SessionReport | null;
    newestIdleId: string | null;
    context: (idleId: string) => Promise<string | undefined>;
};
interface DispatchEventSource {
    payload?: unknown;
    nodeId?: string | null | undefined;
    spaceId?: string | null | undefined;
    translated?: () => unknown[];
}
export declare function createDispatchResultsRuntime({ watchReports, readRemoteTeam, globalEventHub, buildOpenCodeUrl, getOpenCodeAuthHeaders, dataDir, isSessionArchived, fetchImpl, now, quietMs, retryDelayMs, settleRecheckMs, waitCheckMs, waitGraceMs, sharesFilesystem, ownWorkSources, outbox, machineLabel, }: DispatchResultsOptions): {
    load: () => Promise<void>;
    deferRegistration: (request: DispatchRegistration) => Promise<void>;
    registeredForHub: (hub: string, parent: string, sessionId: string) => boolean;
    setProviderReplacement: (replace: (owner: string, assignment: import('./provider-recovery.js').Handoff) => Promise<string>) => void;
    prepareTakeover: (sessionId: string, before: import("../openchamber-sessions/session-metadata-store.js").SessionMetadata | undefined, after: import("../openchamber-sessions/session-metadata-store.js").SessionMetadata) => Promise<(() => Promise<void>) | undefined>;
    register: ({ parentSessionId, sessionId, dispatchedAt, afterIdleId, remoteOwner, follow, chosenByAuto, prompt }: DispatchRegistration) => Promise<{
        id: string;
    }>;
    noteParentMessage: ({ parentSessionId, sessionId, dispatchedAt, remoteOwner, prompt }: ParentMessage) => Promise<void>;
    unregister: (id: string) => Promise<void>;
    checkTeam: (owner: string) => void | undefined;
    processPayload: (payload: z.infer<typeof dispatchEventSchema>) => void;
    start: () => () => void;
    stop: () => void;
    readWork: (sessionId: string, directory: string) => Promise<import("./bound-wait.js").RunningWorkItem[] | null>;
    boundWait: (sessionId: string) => import("./bound-wait.js").WatchedItem[] | null;
    pending: () => {
        provider?: DispatchEntry['provider'];
        deliveryProblem?: true | undefined;
        completedAssignment?: true | undefined;
        reportAt?: number | undefined;
        silent?: true | undefined;
        reminded?: true | undefined;
        passed?: string[] | undefined;
        unreported?: true | undefined;
        waiting?: {
            since: number;
            at: number;
            minutes?: number | undefined;
            waitingFor: string;
            summary: string;
            checkIns: number;
            first?: number | undefined;
            reports?: number | undefined;
            escalated?: true | undefined;
            blocked?: true | undefined;
            on?: {
                kind: "job" | "session" | "shell" | "subagent" | "wait" | "workflow";
                id: string;
                label: string;
                file?: string | undefined;
                directory?: string | undefined;
                lastOutputAt?: number | undefined;
                ended?: true | undefined;
            }[] | undefined;
        } | undefined;
        episode?: {
            since: number;
            at: number;
            minutes?: number | undefined;
            waitingFor: string;
            summary: string;
            checkIns: number;
            first?: number | undefined;
            reports?: number | undefined;
            escalated?: true | undefined;
            blocked?: true | undefined;
            on?: {
                kind: "job" | "session" | "shell" | "subagent" | "wait" | "workflow";
                id: string;
                label: string;
                file?: string | undefined;
                directory?: string | undefined;
                lastOutputAt?: number | undefined;
                ended?: true | undefined;
            }[] | undefined;
            openTurn?: number | undefined;
        } | undefined;
        interim?: true | undefined;
        promptedAt?: number | undefined;
        asked?: {
            after?: string | null | undefined;
            pending?: string[] | undefined;
            id?: string | undefined;
            now?: true | undefined;
            turn?: string | undefined;
        }[] | undefined;
        quiet?: string[] | undefined;
        claimed?: string[] | undefined;
        statusNote?: string | true | undefined;
        checkIn?: {
            messageId: string;
            reason: "ended" | "no-status" | "nothing-runs" | "overdue";
            text: string;
            waitAt?: number | undefined;
        } | undefined;
        id: string;
        parentSessionId: string;
        sessionId: string;
        dispatchedAt: number;
        afterIdleId?: string | null | undefined;
        messageId?: string | undefined;
        reportId?: string | undefined;
        follow?: true | undefined;
        awaitingTurn?: true | undefined;
        targetIdleId?: string | undefined;
        held?: {
            since: number;
            bodies: string[];
            asked?: true | undefined;
            askedNow?: true | undefined;
        } | undefined;
        watching?: true | undefined;
        remoteOwner?: {
            hub: string;
            hubLabel: string;
        } | undefined;
        closing?: true | undefined;
        lastMessage?: true | undefined;
        chosenByAuto?: true | undefined;
        outgoing?: {
            text: string;
            description: string;
            metadata: {
                source: "openchamber-session";
                sessionID: string;
                assignment?: {
                    id: string;
                    started: number;
                    ended: number;
                    tokens?: number | undefined;
                    cacheReadTokens?: number | undefined;
                    cost?: number | undefined;
                } | undefined;
                state: "cancelled" | "completed" | "error";
                status?: "done" | "failed" | "needs-decision" | "waiting" | undefined;
                title?: string | undefined;
                wakesLead?: true | undefined;
                cause?: "answer" | "asks" | "hung" | "reply" | "stopped" | "works" | undefined;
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
            };
        } | undefined;
    }[];
    flush: () => Promise<void>;
};
