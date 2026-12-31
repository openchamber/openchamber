import type { SyncAdapter } from '../contracts.js';
import { type SignInsAdapter } from './sign-ins.js';
import type { AccountSyncServices } from './services.js';
export type AccountSyncAdapter = SyncAdapter & {
    machineBound?: () => string[];
    missing?: SignInsAdapter['missing'];
    release?: () => void;
};
export type AccountSyncAdapterDevice = {
    deviceId: string;
    previousDeviceIds: string[];
    keyspace: string;
    incarnation: string;
    stagingKey: Uint8Array;
    canUseSecrets: () => boolean;
};
export type AccountSyncAdapterFactory = (services: AccountSyncServices, device: AccountSyncAdapterDevice) => AccountSyncAdapter | AccountSyncAdapter[];
export declare const createAccountSyncAdapters: (services: AccountSyncServices, device: AccountSyncAdapterDevice) => AccountSyncAdapter[];
