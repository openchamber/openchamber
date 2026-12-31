import type { PushContent } from './push-seal.js';
import type { JsonValue } from './contracts.js';
import type { AccountPush, AccountPushTargets } from '../openchamber-account/push.js';
export declare const parseAccountDeviceIds: (value: JsonValue | undefined) => string[];
export declare const accountPushTag: (value: string) => string;
export declare const createAccountPushDelivery: (accountPush: AccountPush | undefined) => {
    targets: () => Promise<AccountPushTargets | null>;
    send: (found: AccountPushTargets, content: PushContent, push: {
        tag?: string | undefined;
        badge?: number | undefined;
    }) => Promise<Set<string>>;
    clear: (found: AccountPushTargets, entries: string[], badge: number | undefined) => Promise<void>;
};
