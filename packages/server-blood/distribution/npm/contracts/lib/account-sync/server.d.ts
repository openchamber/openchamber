import { type ChannelMessage } from '../../vendor/account-core/index.js';
import type { Application } from '../shared/http-contracts.js';
import type { AccountSyncAdapter, AccountSyncAdapterDevice } from './adapters/index.js';
import type { KeyAccess, SyncPolicy } from './contracts.js';
import type { SyncStatusSnapshot } from './status.js';
export declare const OFF_BY_DEFAULT: Set<string>;
export type AccountSyncServerOptions = {
    dataDir: string;
    adapters: (device: AccountSyncAdapterDevice) => AccountSyncAdapter[];
    isIdle: () => boolean;
    broadcast: (event: {
        type: string;
        properties: {
            status: SyncStatusSnapshot;
        };
    }) => void;
    readPolicy: () => SyncPolicy;
    keys?: AccountKeysProvider;
    env?: NodeJS.ProcessEnv;
    logger?: Pick<Console, 'warn' | 'info'>;
};
export type EngineKeys = KeyAccess & {
    initialKey(): Uint8Array;
};
export type AccountKeysProvider = {
    onKeys(listener: (accountId: string, keys: EngineKeys | null) => void): () => void;
    onChannel(listener: (accountId: string, message: ChannelMessage | {
        t: 'open';
    }) => void): () => void;
    syncCredential(): {
        accountId: string;
        apiUrl: string;
        token: string;
    } | null;
};
export declare const SYNC_TEST_DIR_ENV = "OPENCHAMBER_ACCOUNT_SYNC_TEST_DIR";
export declare const createAccountSyncServer: (options: AccountSyncServerOptions) => {
    start: () => Promise<void>;
    stop: () => Promise<void>;
    registerRoutes: (app: Application) => void;
    forgetKeyspace: (keyspace: string) => Promise<void>;
    pull: (namespace: string) => Promise<void> | undefined;
    status: () => SyncStatusSnapshot | null;
};
