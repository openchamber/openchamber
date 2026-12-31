import type { NotificationPayload, NotificationUiEvent, SseWriter } from './contracts.js';
type DesktopNotificationHandler = (payload: NotificationPayload) => void;
interface NotificationEmitterDependencies {
    process: {
        stdout: SseWriter;
    };
    getDesktopNotifyEnabled: () => boolean;
    desktopNotifyPrefix: string;
    getOpenChamberEventClients?: () => Set<SseWriter>;
    getBroadcastGlobalUiEvent?: () => ((event: NotificationUiEvent) => void) | null;
    onDesktopNotification?: DesktopNotificationHandler | null;
}
export declare const createNotificationEmitterRuntime: (dependencies: NotificationEmitterDependencies) => {
    writeSseEvent: <Payload>(res: SseWriter, payload: Payload, serializedPayload?: string) => boolean;
    emitDesktopNotification: (payload: NotificationPayload | null | undefined) => boolean;
    broadcastUiNotification: (payload: NotificationPayload | null | undefined, options?: {
        desktopNotificationDelivered?: boolean;
    }) => void;
    setOnDesktopNotification: (cb: DesktopNotificationHandler | null) => void;
};
export {};
