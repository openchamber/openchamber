import type { JsonObject, JsonValue } from '../shared/json-values.js';
export interface GoalRecoveryOptions {
    fetchSessions: (query: Record<string, string>, signal: AbortSignal) => Promise<JsonValue | undefined>;
    canRun: () => boolean;
    isTracked: (sessionId: string) => boolean;
    isActiveGoal: (session: JsonObject | undefined) => boolean;
    arm: (sessionId: string, directory: string) => void;
    warn: (message: string, cause: unknown) => void;
}
export declare const createGoalRecovery: ({ fetchSessions, canRun, isTracked, isActiveGoal, arm, warn, }: GoalRecoveryOptions) => {
    recover: () => Promise<void>;
    cancel: () => void;
};
