import { pullRequestNotificationTitle } from './pull-request-locales.js';
import type { JsonValue, NotificationPayload } from './contracts.js';
import type { createPushFanout } from './push-fanout.js';
export interface PullRequestNotice {
    item: {
        instance?: string | undefined;
        owner: string;
        repo: string;
        number: number;
    };
    event: Parameters<typeof pullRequestNotificationTitle>[1];
    url?: string | undefined;
    directory?: string | null | undefined;
}
interface PullRequestSettings {
    locale?: JsonValue | undefined;
    notificationMode?: JsonValue | undefined;
    nativeNotificationsEnabled?: JsonValue | undefined;
    notifyOnPullRequests?: JsonValue | undefined;
}
interface PullRequestNoticeDependencies<Settings extends PullRequestSettings> {
    readSettings: () => Promise<Settings>;
    isWindowFocused: () => boolean;
    showInOpenClients: (payload: NotificationPayload) => void;
    fanoutPush: ReturnType<typeof createPushFanout>;
    sendToChannels: (notice: {
        kind: 'pull-request';
        title: string;
        body: string;
        tag: string;
    }, settings: Settings) => void;
}
export declare const createPullRequestNotifier: <Settings extends PullRequestSettings>({ readSettings, isWindowFocused, showInOpenClients, fanoutPush, sendToChannels, }: PullRequestNoticeDependencies<Settings>) => ({ item, event, url, directory }: PullRequestNotice) => Promise<void>;
export {};
