import type { JsonValue, NotificationPayload } from './contracts.js';
interface GoalSettings {
    locale?: JsonValue | undefined;
    notificationMode?: JsonValue | undefined;
    nativeNotificationsEnabled?: JsonValue | undefined;
    notifyOnCompletion?: JsonValue | undefined;
    notifyOnSubtasks?: JsonValue | undefined;
}
export interface GoalNotice {
    sessionId: string;
    directory?: string | undefined;
    status: 'complete' | 'budgetLimited' | 'blocked';
    goal?: {
        objective?: string;
        statusReason?: string;
    } | null | undefined;
}
type GoalPushKind = 'goal_complete' | 'goal_budget' | 'goal_blocked';
interface GoalNoticeDependencies {
    readSettings: () => Promise<GoalSettings>;
    isWindowFocused: () => boolean;
    isSquadWorker: (sessionId: string, directory: string | undefined, spaceId: null) => Promise<boolean>;
    parentIdOf: (sessionId: string, directory: string | undefined, spaceId: null) => Promise<string | null | undefined>;
    showInOpenClients: (payload: NotificationPayload) => void;
    sendSettlePush: (notice: {
        sessionId: string;
        directory?: string | undefined;
        type: GoalPushKind;
        tag: string;
        title: string;
        body: string;
        scenarioTitle: string;
    }) => Promise<void>;
}
export declare const createGoalNotifier: ({ readSettings, isWindowFocused, isSquadWorker, parentIdOf, showInOpenClients, sendSettlePush }: GoalNoticeDependencies) => ({ sessionId, directory, status, goal }: GoalNotice) => Promise<void>;
export {};
