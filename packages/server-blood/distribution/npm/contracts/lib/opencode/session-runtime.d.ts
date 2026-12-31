import type { JsonValue } from '../shared/json-values.js';
import { type EventFields } from './session-events.js';
export interface SessionStateMetadata {
    attempt?: number | undefined;
    message?: string | undefined;
    next?: number | undefined;
    reason?: string;
}
export interface SessionState {
    status: string;
    lastUpdateAt: number;
    lastEventAt: number;
    metadata: SessionStateMetadata;
}
export interface SessionStateSnapshot {
    status: string;
    lastUpdateAt: number;
    metadata: SessionStateMetadata;
    turnStartedAt: number | undefined;
}
interface StatusBroadcast {
    sessionID: string;
    status: string;
    timestamp: number;
    metadata: SessionStateMetadata;
    turnStartedAt: number | undefined;
}
export type SessionRuntimeEvent = {
    type: 'openchamber:session-status';
    properties: StatusBroadcast;
} | {
    type: 'openchamber:session-activity';
    properties: {
        sessionId: string;
        phase: ActivityPhase;
    };
} | {
    type: 'session.error';
    properties: {
        sessionID: string;
        error: {
            name: string;
            message: string;
        };
    };
};
export interface SessionRuntimeDependencies {
    broadcastEvent?: (payload: SessionRuntimeEvent) => void;
    onWorkChanged?: () => void;
    readTurnStart?: ((sessionId: string) => Promise<number | null>) | null;
    buildOpenCodeUrl?: (route: string, prefix: string) => string;
    getOpenCodeAuthHeaders?: () => Record<string, string>;
    fetchImpl?: typeof fetch;
}
type ActivityPhase = 'busy' | 'idle' | 'cooldown';
export interface PendingRequests {
    permissions: EventFields[];
    forms: EventFields[];
    pages: {
        id: string;
        sessionID: string;
        title: string;
    }[];
}
export type OpenCodeRequests = {
    permissions: readonly EventFields[];
    forms: readonly EventFields[];
};
export type ReadLocalPendingRequests = (sessionIds: readonly string[], signal: AbortSignal, formsOnly: ReadonlySet<string>) => Promise<ReadonlyMap<string, OpenCodeRequests>>;
export type SessionContextReading = {
    state: 'compacted';
} | {
    state: 'measured';
    tokens: number;
};
export interface WaitingPageChange {
    type: string;
    sessionId?: unknown;
    callId?: unknown;
    title?: unknown;
}
export declare const RESTART_RESUME_GRACE_MS: number;
export declare const createSessionRuntime: ({ broadcastEvent, onWorkChanged, readTurnStart, buildOpenCodeUrl, getOpenCodeAuthHeaders, fetchImpl, }: SessionRuntimeDependencies) => {
    processOpenCodeSsePayload: (input: JsonValue | undefined, { spaceId }?: {
        spaceId?: string | null;
    }) => void;
    adoptRunningSessions: (sessionIds: string[], readAt: number) => void;
    getRunningTurnStart: (sessionId: string) => number | null;
    getSessionActivitySnapshot: () => Record<string, {
        type: ActivityPhase;
    }>;
    getActiveSessionCount: () => number;
    hasRunnableSession: (unconfirmed?: ReadonlySet<string>) => boolean;
    canContinueLocalSession: (id: string) => boolean;
    hasActiveLocalSessionIn: (ids: ReadonlySet<string>) => boolean;
    reconcileLocalPendingRequests: (read: ReadLocalPendingRequests, signal: AbortSignal) => Promise<Set<string> | null>;
    getSessionStateSnapshot: (ownOnly?: boolean) => Record<string, SessionStateSnapshot>;
    getPendingBlockingRequestsSnapshot: () => Record<string, PendingRequests>;
    replaceRemotePendingRequests: (origin: string, pending: Readonly<Record<string, {
        permissions: readonly EventFields[];
        forms: readonly EventFields[];
    }>>, readStartedAt: number) => boolean;
    confirmRemoteStatus(origin: string, sessionId: string, status: string, readStartedAt: number, needsReplay?: (origin: string, sessionId: string) => boolean): boolean;
    getSessionContextSnapshot: () => {
        [k: string]: SessionContextReading;
    };
    isRemoteSession: (sessionId: string) => boolean;
    remoteOriginOf: (sessionId: string) => string | undefined;
    trackWaitingPage: (change: WaitingPageChange) => void;
    resetAllSessionActivityToIdle: () => void;
    interruptBusySessionsAfterRestart: () => {
        sessionIds: string[];
        autoResumeSessionIds: string[];
    };
    dispose: () => void;
};
export {};
