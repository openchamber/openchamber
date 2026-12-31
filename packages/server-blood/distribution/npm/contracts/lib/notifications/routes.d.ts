import type { JsonValue, SseWriter } from './contracts.js';
import type { UpdateSettingsFromDisk } from '../settings/settings-write-queue.js';
import type { createPushRuntime } from './push-runtime.js';
import type { createSessionRuntime } from '../opencode/session-runtime.js';
import type { IncomingHttpHeaders } from 'node:http';
interface NotificationRequest {
    url?: string;
    originalUrl?: string;
    body?: JsonValue;
    params: {
        id: string;
    };
    headers: IncomingHttpHeaders;
    on: (event: 'close', listener: () => void) => void;
}
interface NotificationResponse extends SseWriter {
    setHeader: (name: string, value: string) => void;
    status: (status: number) => NotificationResponse;
    json: <Body>(body: Body) => void;
    on: (event: 'error', listener: () => void) => void;
    flushHeaders?: () => void;
    flush?: () => void;
    writableEnded: boolean;
    destroyed: boolean;
}
type NotificationRouteHandler = (req: NotificationRequest, res: NotificationResponse, next: () => void) => void | Promise<void>;
type SessionRuntime = ReturnType<typeof createSessionRuntime>;
type PushRuntime = ReturnType<typeof createPushRuntime>;
interface NotificationRouteDependencies extends Pick<PushRuntime, 'ensurePushInitialized' | 'getOrCreateVapidKeys' | 'addOrUpdatePushSubscription' | 'removePushSubscription' | 'updateUiVisibility' | 'isUiVisible' | 'setPushInitialized'>, Pick<SessionRuntime, 'getSessionActivitySnapshot' | 'getSessionStateSnapshot'> {
    uiAuthController?: {
        ensureSessionToken?: (req: NotificationRequest, res: NotificationResponse) => string | null | Promise<string | null>;
    };
    ensureGlobalWatcherStarted?: () => Promise<void>;
    getUiSessionTokenFromRequest: (req: NotificationRequest) => string | null;
    updateSettingsFromDisk: UpdateSettingsFromDisk;
    addOrUpdateApnsToken?: (token: string, deviceToken: string, userAgent: string | undefined, platform: string, environment: string, pushKey: JsonValue | undefined, accountDeviceIds: JsonValue | undefined) => Promise<void>;
    removeApnsToken?: (token: string, deviceToken: string) => Promise<void>;
    clearPendingPushBadge?: () => void;
    clearSessionPushNotifications?: (sessionId: string, options?: {
        viewed?: boolean;
    }) => Promise<void>;
    getUiNotificationClients: () => Set<NotificationResponse>;
    writeSseEvent: (res: SseWriter, payload: {
        type: string;
        properties: {
            uiToken: string;
        };
    }) => void;
    getPendingBlockingRequestsSnapshot?: SessionRuntime['getPendingBlockingRequestsSnapshot'];
    getSessionContextSnapshot?: SessionRuntime['getSessionContextSnapshot'];
    isRemoteSession?: SessionRuntime['isRemoteSession'];
    remoteOriginOf?: SessionRuntime['remoteOriginOf'];
    isSessionStatusComplete: () => boolean;
    isLocalOnlyPushRequest: (req: NotificationRequest, uiToken: string) => Promise<boolean>;
}
export declare const NOTIFICATION_SSE_HEARTBEAT_INTERVAL_MS = 20000;
export declare const registerNotificationRoutes: (app: {
    get: (route: string, handler: NotificationRouteHandler) => void;
    post: (route: string, handler: NotificationRouteHandler) => void;
    delete: (route: string, handler: NotificationRouteHandler) => void;
}, dependencies: NotificationRouteDependencies) => void;
export {};
