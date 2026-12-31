import type { NotificationPayload } from './contracts.js';
import type { PluginNotice } from './plugin-push.js';
import type { Application, ExpressFactory, Request, RequestHandler } from '../shared/http-contracts.js';
export declare const NOTIFICATION_EMIT_PATH = "/api/notifications/emit";
interface PluginNotificationDependencies {
    readSettingsFromDiskMigrated: () => Promise<{
        nativeNotificationsEnabled?: boolean;
        notificationMode?: string;
    }>;
    emitDesktopNotification: (payload: NotificationPayload) => boolean;
    broadcastUiNotification: (payload: NotificationPayload, options: {
        desktopNotificationDelivered: boolean;
    }) => void;
    pushPluginNotification: (notice: PluginNotice) => Promise<void>;
    now?: () => number;
}
export declare const createPluginNotificationEmitter: (dependencies: PluginNotificationDependencies) => {
    emit: <Input>(input: Input) => Promise<{
        status: number;
        body: {
            error: string;
            reason?: undefined;
            delivered?: undefined;
        };
        retryAfter?: undefined;
    } | {
        status: number;
        retryAfter: number;
        body: {
            error: string;
            reason?: undefined;
            delivered?: undefined;
        };
    } | {
        retryAfter?: undefined;
        status: number;
        body: {
            error?: undefined;
            delivered: boolean;
            reason: string;
        };
    } | {
        retryAfter?: undefined;
        status: number;
        body: {
            error?: undefined;
            reason?: undefined;
            delivered: boolean;
        };
    }>;
};
export declare const registerNotificationEmitRoutes: (app: Pick<Application, 'post'>, dependencies: {
    express: Pick<ExpressFactory, 'json'>;
    isAgentToolRequestAuthorized: (req: Request) => boolean;
    emitter: ReturnType<typeof createPluginNotificationEmitter>;
}) => {
    registerPluginRoute: () => void;
    registerApiRoute: (apiAuth: RequestHandler) => void;
};
export {};
