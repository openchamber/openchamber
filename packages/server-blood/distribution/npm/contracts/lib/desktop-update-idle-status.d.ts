import type { SessionActivityProbe } from './opencode/session-activity.js';
import { type SessionStateReader, type DesktopUpdateIdle } from './desktop-update-idle.js';
type DesktopUpdateTerminal = {
    status: string;
    mode?: string | null;
};
type LiveWork = {
    load: () => Promise<void>;
    hasLiveWork: () => boolean;
};
export declare const createDesktopUpdateActiveSessionReadiness: ({ readStatuses, isConnected, adoptRunning, onReconciled, }: {
    readStatuses: SessionActivityProbe['fetchActiveSessionStatuses'];
    isConnected: () => boolean;
    adoptRunning: (ids: string[], readAt: number) => void;
    onReconciled: () => void;
}) => {
    disconnect: () => void;
    connect: () => Promise<void>;
    ensureReady: () => Promise<boolean>;
    isReady: () => boolean;
};
export type DesktopUpdateIdleParts = {
    canReadSessions: () => boolean | Promise<boolean>;
    sessionRuntime: SessionStateReader;
    readBackgroundJobs?: SessionActivityProbe['fetchAllRunningBackgroundJobs'];
    terminalRuntime: {
        listTerminals: () => readonly DesktopUpdateTerminal[];
    } | null;
    scheduledTasksRuntime: {
        getStatus: () => {
            runningScheduledTasksCount: number;
            queuedScheduledTasksCount: number;
        };
    };
    workflowRuntime: {
        hasLiveRun: () => boolean;
    };
    sessionGoalRuntime: {
        hasLiveWork: () => boolean;
    };
    sessionAssistRuntime: {
        hasLiveWork: () => boolean;
    };
    messageQueueRuntime: LiveWork;
    autoReviewRuntime: LiveWork;
};
export declare const collectDesktopUpdateIdle: (parts: DesktopUpdateIdleParts) => Promise<DesktopUpdateIdle>;
export declare const countDesktopWorkingSessions: ({ canReadSessions, sessionRuntime, readBackgroundJobs }: Pick<DesktopUpdateIdleParts, 'canReadSessions' | 'sessionRuntime' | 'readBackgroundJobs'>) => Promise<number | null>;
export declare const createDesktopWorkReaders: (parts: DesktopUpdateIdleParts) => {
    collectUpdateIdle: () => Promise<DesktopUpdateIdle>;
    countWorkingSessions: () => Promise<number | null>;
};
export {};
