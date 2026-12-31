import type { Application, Response } from '../shared/http-contracts.js';
import type { createScheduledTasksRuntime } from './runtime.js';
import type { createProjectConfigRuntime } from '../projects/project-config.js';
import type { ScheduledTaskServiceDependencies } from './service.js';
import type { AcceptedScheduledTaskService } from '../openchamber-control/schedule-input.js';
import type { createNotificationEmitterRuntime } from '../notifications/emitter-runtime.js';
export interface ScheduledTaskEventClient extends Response {
    openchamberBrowserCapable?: boolean;
    openchamberConnectionId?: string;
}
export interface ScheduledTaskRouteDependencies extends ScheduledTaskServiceDependencies {
    projectConfigRuntime: ReturnType<typeof createProjectConfigRuntime>;
    scheduledTasksRuntime: ReturnType<typeof createScheduledTasksRuntime>;
    getOpenChamberEventClients: () => Set<ScheduledTaskEventClient>;
    writeSseEvent: ReturnType<typeof createNotificationEmitterRuntime>['writeSseEvent'];
    readWaitingPages: (sessionId: string) => readonly {
        id: string;
        sessionID: string;
        title: string;
    }[];
    scheduledTaskService?: AcceptedScheduledTaskService;
}
export declare const CONTROL_STREAM_HEARTBEAT_INTERVAL_MS = 25000;
export declare const CONTROL_STREAM_MIN_HEARTBEAT_INTERVAL_MS = 15000;
export declare const CONTROL_STREAM_MAX_HEARTBEAT_INTERVAL_MS = 30000;
export declare const resolveControlStreamHeartbeatIntervalMs: (requested: string | null) => number;
export declare const registerScheduledTaskRoutes: (app: Application, dependencies: ScheduledTaskRouteDependencies) => void;
import { createScheduledTaskService } from './service.js';
