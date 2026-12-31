import { type JsonValue as CoreJsonValue } from '../../vendor/account-core/index.js';
import { type AccountPagesClient } from './account-client.js';
import { type ContactStore } from './contacts.js';
import type { AccountPageKeys, ShareStoreOptions } from './contracts.js';
import { type createReceivedPageStore, type ReceivedPage } from './received-store.js';
type AccountRecord = ReceivedPage & {
    account: NonNullable<ReceivedPage['account']>;
};
export declare const isAccountPage: (record: ReceivedPage) => record is AccountRecord;
export interface AccountInboxOptions {
    crypto: typeof import('node:crypto');
    client: AccountPagesClient;
    contacts: ContactStore;
    store: ReturnType<typeof createReceivedPageStore>;
    files: ShareStoreOptions;
    isEnterpriseMode: () => boolean;
    broadcast?: (event: {
        type: 'openchamber:received-page';
        properties: {
            receivedId: string;
        };
    }) => void;
    now?: () => number;
    logger?: Pick<Console, 'warn'>;
    setIntervalImpl?: typeof setInterval;
}
export declare const createAccountInbox: ({ crypto, client, contacts, store, files, isEnterpriseMode, broadcast, now, logger, setIntervalImpl, }: AccountInboxOptions) => {
    attach: (source: AccountPageKeys) => void;
    sync: (accountId: string) => Promise<void>;
    serving: () => Promise<Set<string>>;
    serves: (set: Set<string>, record: AccountRecord) => boolean;
    forgetAccount: (accountId: string) => Promise<void>;
    answer: (record: AccountRecord, value: {
        summary: string;
        data: CoreJsonValue;
        submittedAt: number;
    }) => Promise<{
        ok: true;
    } | {
        ok: false;
        status: "answered" | "cancelled" | "expired";
    }>;
};
export type AccountInbox = ReturnType<typeof createAccountInbox>;
export {};
