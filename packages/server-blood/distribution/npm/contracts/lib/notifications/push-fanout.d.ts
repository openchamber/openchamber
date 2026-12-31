import type { JsonValue } from './contracts.js';
import type { createApnsRuntime } from './apns-runtime.js';
import type { ExtensionNotificationDelivery } from './extension-channels.js';
import type { createPushRuntime } from './push-runtime.js';
import type { createPushTags, PushClaim } from './push-tags.js';
export type NotificationKind = ExtensionNotificationDelivery['notification']['kind'];
export type PushOptions = Parameters<ReturnType<typeof createPushRuntime>['sendPushToAllUiSessions']>[1];
export interface PushItemTarget {
    url: string;
    directory?: string | undefined;
}
export interface TriggerPushPayload {
    title: string;
    body: string;
    tag: string;
    clear?: JsonValue[];
    data: {
        url: string;
        type: NotificationKind | 'plugin';
        sessionId?: string | undefined;
        sessionName?: string;
        messageId?: string | undefined;
        nid?: JsonValue | undefined;
    };
}
export declare const itemWebRoute: ({ url, directory }: PushItemTarget) => string;
export declare const itemPhoneLink: ({ url, directory }: PushItemTarget) => string;
export declare const extensionWebRoute: (guestId: string) => string;
export declare const extensionPhoneLink: (webUrl: string) => string | null;
export declare const workflowRunPhoneLink: (webUrl: string) => string | null;
interface PushFanoutDependencies {
    pushTags: ReturnType<typeof createPushTags>;
    isAnyInteractiveClientVisible?: ((includeDesktopActivity?: boolean) => boolean) | undefined;
    readSettings?: () => Promise<{
        suppressMobilePushWhileDesktopActive?: JsonValue | undefined;
    }>;
    sendPushToAllUiSessions?: ((payload: TriggerPushPayload, options: PushOptions) => PromiseLike<boolean | void> | boolean | void) | undefined;
    sendApnsToAllUiSessions?: ReturnType<typeof createApnsRuntime>['sendApnsToAllUiSessions'] | undefined;
}
type FanoutPayload = TriggerPushPayload & {
    phoneBody: string;
    item?: PushItemTarget | undefined;
    scenarioTitle?: string | undefined;
};
export declare const createPushFanout: ({ pushTags, isAnyInteractiveClientVisible, readSettings, sendPushToAllUiSessions, sendApnsToAllUiSessions, }: PushFanoutDependencies) => ({ phoneBody, scenarioTitle, claim, ...pushPayload }: FanoutPayload & {
    claim?: PushClaim | undefined;
}, options: PushOptions) => Promise<boolean>;
export {};
