import type { PushSettings } from './contracts.js';
import type { UpdateSettingsFromDisk } from '../settings/settings-write-queue.js';
import type { PushDeadline } from './push-deadline.js';
interface PushDependencies {
    fsPromises: Pick<typeof import('node:fs/promises'), 'readFile' | 'mkdir' | 'writeFile'>;
    path: Pick<typeof import('node:path'), 'dirname'>;
    loadWebPush: () => Promise<{
        generateVAPIDKeys: () => {
            publicKey: string;
            privateKey: string;
        };
        setVapidDetails: (subject: string, publicKey: string, privateKey: string) => void;
        sendNotification: (subscription: {
            endpoint: string;
            keys: {
                p256dh: string;
                auth: string;
            };
        }, body: string) => Promise<{
            statusCode: number;
            body: string;
            headers: import('node:http').IncomingHttpHeaders;
        }>;
    }>;
    PUSH_SUBSCRIPTIONS_FILE_PATH: string;
    readSettingsFromDiskMigrated: () => Promise<PushSettings>;
    updateSettingsFromDisk: UpdateSettingsFromDisk;
    getInvalidSessionKeys?: () => Promise<Set<string>>;
}
export declare const createPushRuntime: (deps: PushDependencies) => {
    getOrCreateVapidKeys: () => Promise<{
        publicKey: string;
        privateKey: string;
    }>;
    addOrUpdatePushSubscription: (uiSessionToken: string, subscription: {
        endpoint: string;
        p256dh: string;
        auth: string;
    }, userAgent?: string, platform?: string) => Promise<void>;
    removePushSubscription: (uiSessionToken: string, endpoint: string) => Promise<void>;
    removePushDevicesOfSessions: (sessionKeys: string[], keep: Set<string>) => Promise<void>;
    sendPushToAllUiSessions: <Payload>(payload: Payload, options?: {
        requireNoSse?: boolean;
        suppressMobilePushWhileDesktopActive?: boolean;
    } & PushDeadline) => Promise<boolean>;
    updateUiVisibility: (token: string, visible: boolean, platform?: string, clientId?: string, desktopActive?: boolean) => void;
    isAnyUiVisible: () => boolean;
    isAnyInteractiveClientVisible: (includeDesktopActivity?: boolean) => boolean;
    isUiVisible: (token: string) => boolean;
    ensurePushInitialized: () => Promise<void>;
    setPushInitialized: (value: boolean) => void;
};
export {};
