import type { createNotificationEmitterRuntime } from '../notifications/emitter-runtime.js';
import type { createNotificationTriggerRuntime } from '../notifications/runtime.js';
import type { attachRealtimeProxy } from '../realtime-proxy.js';
import type { DesktopUpdater } from '../../index.js';
import type { DesktopUpdateIdle } from '../desktop-update-idle.js';
type NotificationEmitter = Pick<ReturnType<typeof createNotificationEmitterRuntime>, 'setOnDesktopNotification'>;
type NotificationTrigger = Pick<ReturnType<typeof createNotificationTriggerRuntime>, 'setGetIsWindowFocused'>;
export interface DesktopHostOptions {
    desktopClientToken?: string | undefined;
    onDesktopNotification?: Parameters<NotificationEmitter['setOnDesktopNotification']>[0] | undefined;
    getIsWindowFocused?: Parameters<NotificationTrigger['setGetIsWindowFocused']>[0] | undefined;
    getDesktopRuntimeConfig?: Parameters<typeof attachRealtimeProxy>[0]['getDesktopRuntimeConfig'] | undefined;
    desktopUpdater?: DesktopUpdater | undefined;
    desktopSshForward?: ((hostId: string) => Promise<number | null>) | undefined;
}
export declare const applyDesktopHostOptions: (options: DesktopHostOptions, { notificationEmitter, notificationTrigger }: {
    notificationEmitter: NotificationEmitter;
    notificationTrigger: NotificationTrigger;
}) => {
    getDesktopRuntimeConfig: (() => import("../realtime-proxy.js").DesktopRuntimeConfig | null) | null;
    desktopUpdater: DesktopUpdater | null;
    desktopSshForward: ((hostId: string) => Promise<number | null>) | null;
};
export declare const createDesktopHostControls: <ScheduledTasksStatus>({ isTunnelActive, getScheduledTasksStatus, collectUpdateIdle, countWorkingSessions }: {
    isTunnelActive: () => boolean;
    getScheduledTasksStatus: () => ScheduledTasksStatus;
    collectUpdateIdle: () => Promise<DesktopUpdateIdle>;
    countWorkingSessions: () => Promise<number | null>;
}) => {
    getQuitRiskStatus: () => {
        tunnel: {
            active: boolean;
        };
        scheduledTasks: ScheduledTasksStatus;
    };
    getUpdateIdleStatus: () => Promise<DesktopUpdateIdle>;
    getWorkingSessions: () => Promise<number | null>;
    trustDesktopClientToken: (token: string) => void;
    mintOutsideFileGrant: (filePath: string) => Promise<{
        path: string;
        outsideFileGrant: `${string}-${string}-${string}-${string}-${string}`;
        expiresAt: number;
    }>;
};
export {};
