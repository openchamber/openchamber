import type { AccountPush } from '../openchamber-account/push.js';
import type { RelayKeyStore } from '../relay/key-store.js';
import type { JsonValue } from './contracts.js';
import type { PushContent } from './push-seal.js';
import type { PushDeadline } from './push-deadline.js';
type ApnsEnvironment = 'sandbox' | 'production';
export interface ApnsPayload {
    title?: string | undefined;
    body?: string | undefined;
    badge?: number | undefined;
    tag?: string | undefined;
    data?: {
        [key: string]: JsonValue | undefined;
    } | undefined;
    sealed?: PushContent | undefined;
}
export interface ApnsClearRequest {
    tags?: string[];
    badge?: number | undefined;
}
interface ApnsConfig {
    keyId: string;
    teamId: string;
    p8: string;
    bundleId: string;
    environment: ApnsEnvironment | null;
}
interface ApnsDependencies {
    fsPromises: Pick<typeof import('node:fs/promises'), 'readFile' | 'mkdir' | 'writeFile'>;
    path: Pick<typeof import('node:path'), 'dirname'>;
    crypto: typeof import('node:crypto');
    http2: Pick<typeof import('node:http2'), 'connect'>;
    APNS_TOKENS_FILE_PATH: string;
    readSettingsFromDiskMigrated: () => Promise<{
        apnsConfig?: JsonValue;
    }>;
    relayKeyStore: RelayKeyStore;
    getInvalidSessionKeys?: () => Promise<Set<string>>;
    accountPush?: AccountPush;
    accountDeviceIdsBySession?: () => Promise<Map<string, string>>;
}
export declare const createApnsRuntime: (deps: ApnsDependencies) => {
    addOrUpdateApnsToken: (uiSessionToken: string, deviceToken: string, userAgent?: string, platform?: string, environment?: string, pushKey?: JsonValue, accountDeviceIds?: JsonValue) => Promise<void>;
    removeApnsToken: (uiSessionToken: string, deviceToken: string) => Promise<void>;
    removeApnsTokenFromAllSessions: (deviceToken: JsonValue | undefined) => Promise<void>;
    removeApnsDevicesOfSessions: (sessionKeys: string[], keep: Set<string>) => Promise<void>;
    sendApnsToAllUiSessions: ({ sealed, ...payload }?: ApnsPayload, deadline?: PushDeadline) => Promise<boolean>;
    clearApnsNotifications: ({ tags, badge }?: ApnsClearRequest) => Promise<void>;
    resolveApnsConfig: () => Promise<ApnsConfig | null>;
    signApnsJwt: (config: Pick<ApnsConfig, 'keyId' | 'teamId' | 'p8'>) => string;
};
export {};
