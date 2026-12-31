import type { JsonValue, StoredSessionMetadata } from './contracts.js';
import { type PushTagsStore } from './push-tags.js';
import { type TurnPushDependencies } from './turn-push.js';
import { type TriggerSourceDependencies } from './trigger-source.js';
import { type PushOptions, type TriggerPushPayload } from './push-fanout.js';
import type { createNotificationTemplateRuntime, NotificationTemplateEvent, NotificationTemplateInfo } from './template-runtime.js';
import type { createNotificationEmitterRuntime } from './emitter-runtime.js';
import type { createApnsRuntime } from './apns-runtime.js';
import type { NotificationMessageSettings } from './message.js';
import type { ExtensionNotificationDelivery } from './extension-channels.js';
import type { AutoReviewOptions } from '../auto-review/runtime.js';
import type { TurnNotificationVerdict } from '../session-work/runtime.js';
type TemplateRuntime = ReturnType<typeof createNotificationTemplateRuntime>;
type WindowFocusResolver = () => boolean;
type JsonField = JsonValue | undefined;
export interface TriggerInfo extends NotificationTemplateInfo {
    id?: JsonField;
    sessionID?: JsonField;
    sessionId?: JsonField;
    directory?: JsonField;
    parentID?: JsonField;
    metadata?: JsonField;
    role?: JsonField;
    finish?: JsonField;
    error?: JsonField;
}
export interface NotificationTriggerEvent extends NotificationTemplateEvent {
    properties?: NonNullable<NotificationTemplateEvent['properties']> & {
        info?: TriggerInfo;
        sessionID?: JsonField;
        sessionId?: JsonField;
        status?: {
            type?: JsonField;
        } | null;
        turnStartedAt?: JsonField;
        turnEnded?: JsonField;
        turnEndedAt?: number;
        form?: {
            id?: JsonField;
            title?: JsonField;
            fields?: JsonField;
        } | null;
        page?: {
            id?: JsonField;
            title?: JsonField;
        } | null;
        formID?: JsonField;
        pageID?: JsonField;
        aborted?: JsonField;
        error?: JsonField;
        requestID?: JsonField;
        requestId?: JsonField;
        id?: JsonField;
        action?: JsonField;
        resources?: JsonField;
        message?: JsonField;
    };
}
export interface ShareAnswerNotice {
    sessionId: string;
    label: string;
    title: string;
    summary: string;
}
interface NotificationTriggerSettings extends NotificationMessageSettings {
    locale?: JsonField;
    notificationTemplates?: JsonField;
    notificationMode?: JsonField;
    nativeNotificationsEnabled?: JsonField;
    notifyOnSubtasks?: JsonField;
    notifyOnCompletion?: JsonField;
    suppressMobilePushWhileDesktopActive?: JsonField;
    notifyOnWorkDone?: JsonField;
    notifyOnWaitingOnYou?: JsonField;
    notifyOnError?: JsonField;
    notifyOnSubagentErrors?: JsonField;
    notifyOnQuestion?: JsonField;
    notifyOnPullRequests?: JsonField;
}
export interface NotificationTriggerDependencies extends TurnPushDependencies, TriggerSourceDependencies, Pick<TemplateRuntime, 'buildTemplateVariables' | 'extractLastMessageText' | 'fetchLastAssistantMessageText' | 'resolveNotificationTemplate' | 'shouldApplyResolvedTemplateMessage'> {
    readSettingsFromDisk: () => Promise<NotificationTriggerSettings>;
    prepareNotificationLastMessage: typeof import('./message.js').prepareNotificationLastMessage;
    emitDesktopNotification: ReturnType<typeof createNotificationEmitterRuntime>['emitDesktopNotification'];
    broadcastUiNotification: ReturnType<typeof createNotificationEmitterRuntime>['broadcastUiNotification'];
    sendPushToAllUiSessions?: (payload: TriggerPushPayload, options: PushOptions) => PromiseLike<boolean | void> | boolean | void;
    sendApnsToAllUiSessions?: ReturnType<typeof createApnsRuntime>['sendApnsToAllUiSessions'];
    clearApnsNotifications?: ReturnType<typeof createApnsRuntime>['clearApnsNotifications'] | null;
    openPushTagsStore?: PushTagsStore | null;
    isAnyInteractiveClientVisible?: (includeDesktopActivity?: boolean) => boolean;
    isAnyUiVisible?: () => boolean;
    readSessionMetadata?: ((sessionId: string, options?: {
        signal?: AbortSignal;
    }) => Promise<StoredSessionMetadata | undefined>) | null;
    isInAutoReview?: (sessionId: string, turnEndedAt: number) => boolean;
    deliverToExtensionChannels?: ((delivery: ExtensionNotificationDelivery) => PromiseLike<void> | void) | null;
    getIsWindowFocused?: WindowFocusResolver | null;
}
export declare const createNotificationTriggerRuntime: (deps: NotificationTriggerDependencies) => {
    notifyShareAnswer: (answer: ShareAnswerNotice) => void;
    recoveredPublication: (sessionID: string, directory: string, assist: ReturnType<typeof import("../session-assist/runtime.js").createSessionAssistRuntime>['processPayload'], idle?: NotificationTriggerEvent) => Promise<void> | undefined;
    rememberPublication: (sessionId: string, id: string, text: string) => void;
    maybeSendPushForTrigger: (payload: NotificationTriggerEvent | null | undefined, { spaceId, verdict, workDoneElapsed, generation, }?: {
        spaceId?: string | null;
        verdict?: Promise<TurnNotificationVerdict | null> | undefined;
        workDoneElapsed?: boolean;
        generation?: number;
    }) => Promise<void>;
    peekTurnReply: (sessionId: string) => string | undefined;
    forgetTurnReplies: () => void;
    setGetIsWindowFocused: (cb: WindowFocusResolver | null | undefined) => void;
    clearPendingPushBadge: () => void;
    clearSessionPushNotifications: (sessionId: string, { turnStart, viewed }?: {
        turnStart?: boolean | undefined;
        viewed?: boolean | undefined;
    }) => Promise<void>;
    notifyGoalSettled: ({ sessionId, directory, status, goal }: import("./goal-notice.js").GoalNotice) => Promise<void>;
    notifyAutoReviewEnded: ({ sessionId, directory, status, error }: Parameters<NonNullable<AutoReviewOptions['onRunEnded']>>[0]) => Promise<void>;
    notifyPullRequest: ({ item, event, url, directory }: import("./pull-request-notice.js").PullRequestNotice) => Promise<void>;
    pushPluginNotification: ({ title, body, tag, pushTag: precomputedTag, webUrl, sessionId: requestedSessionId }: import("./plugin-push.js").PluginNotice) => Promise<void>;
};
export {};
