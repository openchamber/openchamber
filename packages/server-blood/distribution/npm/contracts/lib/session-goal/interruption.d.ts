import { type MetadataDecider, type SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import type { SessionGoal } from './runtime.js';
type GoalUpdate = (metadata: SessionMetadata | null | undefined) => SessionGoal | null;
export type PersistSessionGoal = (sessionId: string, directory: string, goal: SessionGoal | {
    update: GoalUpdate;
}, canWrite?: ((metadata: SessionMetadata | null | undefined) => boolean) | null) => Promise<SessionMetadata | boolean | void>;
export interface GoalTick {
    goalId?: string;
    replaced?: boolean;
    aborted?: boolean;
}
export declare const createGoalPersistence: (persistPatch: (sessionId: string, patch: SessionMetadata, options: {
    directory: string;
}) => Promise<SessionMetadata | void>, updateMetadata: (sessionId: string, decide: MetadataDecider, options: {
    directory: string;
}) => Promise<{
    changed: boolean;
}>) => PersistSessionGoal;
export declare const announceGoalPatch: (patch: SessionMetadata | null, notify: () => Promise<void>) => void;
export declare const announcingGoalPatches: (update: (sessionId: string, decide: MetadataDecider, options: {
    directory?: string;
}) => Promise<{
    changed: boolean;
    metadata: SessionMetadata;
}>, notify: (sessionId: string, directory: string, metadata: SessionMetadata) => Promise<void>) => (sessionId: string, decide: MetadataDecider, options?: {
    directory?: string;
}) => Promise<{
    changed: boolean;
    metadata: SessionMetadata;
}>;
export declare const createGoalInterruptions: ({ persistSessionGoal, parseGoalMetadata, recheckMs, onSettled }: {
    persistSessionGoal: PersistSessionGoal | null;
    parseGoalMetadata: (session: {
        metadata: SessionMetadata | null | undefined;
    }) => SessionGoal | null;
    recheckMs: number;
    onSettled: (sessionId: string) => void;
}) => {
    pause: (sessionId: string, directory: string, reason: 'abort' | 'archive') => void;
    sendReserved: ({ sessionId, directory, written, attempt, confirmTail, isCurrent, send }: {
        sessionId: string;
        directory: string;
        written: SessionGoal;
        attempt: GoalTick;
        confirmTail: () => Promise<boolean>;
        isCurrent: () => boolean;
        send: () => Promise<void>;
    }) => Promise<void>;
    notifyGoalChanged: (sessionId: string, goal: SessionGoal | null) => void;
    notifyStatus: (sessionId: string, type: string) => void;
    isSupersededStop: (sessionId: string) => boolean;
    cancelPause: (sessionId: string) => void;
    hasPending: (sessionId: string) => boolean;
    startTick: (sessionId: string, attempt: GoalTick) => Map<string, GoalTick>;
    finishTick: (sessionId: string) => boolean;
    stop: () => void;
};
export {};
