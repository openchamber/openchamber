import { type PersistSessionGoal } from './interruption.js';
import { type GoalAuditOptions } from './audit-runner.js';
import type { JsonValue } from '../shared/json-values.js';
import type { SessionActivityOptions } from '../opencode/session-activity.js';
import type { GeneratedTextResult } from '../small-model/index.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
type GoalStatus = typeof GOAL_STATUSES[number];
type SettledGoalStatus = 'blocked' | 'budgetLimited' | 'complete';
export interface SessionGoal {
    id: string;
    objective: string;
    objectiveFile: boolean;
    status: GoalStatus;
    tokenBudget: number | null;
    tokensUsed: number;
    tokensBaseline: number;
    tokensCommitted: number;
    turnsUsed: number;
    auditFailStreak: number;
    statusReason: string;
    evaluationProviderID: GeneratedTextResult['providerID'];
    evaluationModelID: GeneratedTextResult['modelID'];
    lastAccountedMessageID: string;
    createdAt: number;
    updatedAt: number;
}
interface GoalSession {
    sessionId: string;
    directory: string;
    goal: SessionGoal;
}
interface GoalRuntimeOptions extends Pick<SessionActivityOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'knownWalkLink'>, GoalAuditOptions {
    emitGoalNotification?: (notification: GoalSession & {
        status: SettledGoalStatus;
    }) => void;
    isEnabled?: () => boolean;
    idleQuietMs?: number;
    kickoffQuietMs?: number;
    recheckMs?: number;
    getMaxAutoTurns?: () => number;
    persistSessionGoal?: PersistSessionGoal | null;
    readSessionMetadata?: ((sessionId: string) => Promise<SessionMetadataInput>) | null;
}
type SessionMetadataInput = SessionMetadata | null | undefined;
export interface SessionGoalRuntime {
    processPayload: (payload: JsonValue | undefined, directoryHint?: string) => void;
    notifyGoalChanged: (sessionId: string, directory: string, metadata: SessionMetadataInput) => Promise<void>;
    recoverActiveGoals: () => Promise<void>;
    cancelRecovery: () => void;
    hasLiveWork: () => boolean;
    stop: () => void;
}
export declare const normalizeMaxAutoTurns: (value: JsonValue | undefined) => number;
declare const GOAL_STATUSES: readonly ['active', 'paused', 'blocked', 'budgetLimited', 'complete'];
export declare const parseGoalMetadata: (session: {
    metadata?: unknown;
} | undefined) => {
    id: string;
    objective: string;
    objectiveFile: boolean;
    status: "active" | "blocked" | "budgetLimited" | "complete" | "paused";
    tokenBudget: number | null;
    tokensUsed: number;
    tokensBaseline: number;
    tokensCommitted: number;
    turnsUsed: number;
    auditFailStreak: number;
    statusReason: string;
    evaluationProviderID: string;
    evaluationModelID: string;
    lastAccountedMessageID: string;
    createdAt: number;
    updatedAt: number;
} | null;
export declare const createSessionGoalRuntime: ({ buildOpenCodeUrl, getOpenCodeAuthHeaders, knownWalkLink, getSmallModelService, classifierEndpoint, jev, getChecker, emitGoalNotification, isEnabled, idleQuietMs, kickoffQuietMs, recheckMs, getMaxAutoTurns, getAuditTimeoutMs, persistSessionGoal, readSessionMetadata, }: GoalRuntimeOptions) => SessionGoalRuntime;
export {};
