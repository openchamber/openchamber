import type { AccountApiClient, AccountPushDevice, AccountPushNotification, AccountPushResults } from './api-client.js';
type OwnerApi = {
    client: AccountApiClient;
    token: string;
    instanceId: string | null;
    pushDevicesVersion: string | null;
};
export type AccountPushTargets = {
    instanceId: string;
    devices: AccountPushDevice[];
};
export type AccountPush = {
    targets: () => Promise<AccountPushTargets | null>;
    send: (notifications: AccountPushNotification[]) => Promise<AccountPushResults | null>;
    clear: (clear: {
        deviceIds: string[];
        tags: string[];
        badge?: number;
    }) => Promise<AccountPushResults | null>;
};
export declare const createAccountPush: (ownerApi: () => OwnerApi | null) => AccountPush;
export {};
