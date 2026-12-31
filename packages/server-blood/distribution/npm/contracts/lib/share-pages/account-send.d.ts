import { type JsonValue as CoreJsonValue } from '../../vendor/account-core/index.js';
import { type AccountPagesClient, type AccountShareState } from './account-client.js';
import { type ContactStore } from './contacts.js';
import type { AccountPageKeys } from './contracts.js';
import type { createSharePageStore, ShareGroup } from './store.js';
type ShareRecipient = ShareGroup['recipients'][number];
type AccountFields = NonNullable<ShareRecipient['account']>;
type AccountRecipient = ShareRecipient & {
    account: AccountFields;
    email: string;
};
type Commit = (mutate: () => Promise<void>) => Promise<void>;
export declare const emptyAccountFields: () => AccountFields;
export declare const isAccountRecipient: (recipient: ShareRecipient) => recipient is AccountRecipient;
export declare const accountShareIdOf: (recipient: ShareRecipient) => string | null;
export declare const isMaybePosted: (recipient: ShareRecipient) => boolean;
export declare const accountViewOf: (recipient: ShareRecipient) => {
    delivery: "account" | "link";
    email: string | null;
};
export interface AccountSenderOptions {
    keys: () => AccountPageKeys | null;
    client: AccountPagesClient;
    contacts: ContactStore;
    sealed: Pick<ReturnType<typeof createSharePageStore>, 'saveSealed' | 'readSealed' | 'removeSealed'>;
    ownName: (accountId: string) => string | null;
    isEnterpriseMode: () => boolean;
    now: () => number;
    logger: Pick<Console, 'warn'>;
}
export declare const createAccountSender: ({ keys, client, contacts, sealed, ownName, isEnterpriseMode, now, logger }: AccountSenderOptions) => {
    resolveRecipients: (emails: string[]) => Promise<{
        ownAccountId: string;
        accountIds: Map<string, string>;
    }>;
    upload: (group: ShareGroup, recipient: ShareRecipient, document: CoreJsonValue, save: () => Promise<void>) => Promise<void>;
    merge: (group: ShareGroup, recipient: ShareRecipient, state: AccountShareState) => Promise<void>;
    states: (entries: {
        recipient: ShareRecipient;
    }[]) => Promise<Map<string, AccountShareState>>;
    close: (recipient: ShareRecipient) => Promise<AccountShareState | null>;
    keepClosed: (group: ShareGroup, recipient: ShareRecipient, closed: AccountShareState | null) => Promise<void>;
    withdraw: (group: ShareGroup, recipient: ShareRecipient, commit: Commit) => Promise<void>;
    discard: (group: ShareGroup, recipient: ShareRecipient) => Promise<void>;
    settleSealed: (group: ShareGroup) => Promise<void>;
    sweepWithdrawing: (recipient: ShareRecipient, commit: Commit) => Promise<void>;
};
export type AccountSender = ReturnType<typeof createAccountSender>;
export {};
