import { type GuestNotifyRequest, type GuestNotifyResult, type HostRequestErrorCode } from '@openchamber/sdk';
import type { GuestRecord } from '../guests/contracts.js';
import type { NotificationPayload } from './contracts.js';
import { type PluginNotice } from './plugin-push.js';
export declare const GUEST_NOTIFY_WINDOW_MS = 60000;
export declare const GUEST_NOTIFY_RATE_PER_MINUTE = 5;
export declare const GUEST_NOTIFY_POOL_PER_MINUTE = 20;
export type GuestNotifySendResult = {
    ok: true;
    result: GuestNotifyResult;
} | {
    ok: false;
    status: 400 | 401 | 403 | 404 | 429;
    code: HostRequestErrorCode | 'HANDLE_UNKNOWN' | 'BAD_REQUEST' | 'NOT_FOUND';
    message: string;
    retryAfter?: number;
};
export interface GuestNotificationDependencies {
    listGuests: () => Promise<GuestRecord[]>;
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
export declare const formatGuestNotificationTitle: (guestName: string, title: string) => string;
export declare const guestNotificationTag: (guestId: string, tag?: string) => string;
export declare const createGuestNotificationEmitter: ({ listGuests, readSettingsFromDiskMigrated, emitDesktopNotification, broadcastUiNotification, pushPluginNotification, now, }: GuestNotificationDependencies) => {
    send: (guestId: string, input: GuestNotifyRequest, options?: {
        verifyActive?: () => boolean;
    }) => Promise<GuestNotifySendResult>;
};
export type GuestNotificationEmitter = ReturnType<typeof createGuestNotificationEmitter>;
export declare const createNotificationEmitters: (dependencies: GuestNotificationDependencies) => {
    pluginNotificationEmitter: {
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
    guestNotificationEmitter: {
        send: (guestId: string, input: GuestNotifyRequest, options?: {
            verifyActive?: () => boolean;
        }) => Promise<GuestNotifySendResult>;
    };
};
