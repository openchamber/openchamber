import type { AccountKeysRuntime, KeyState } from '../../vendor/account-core/index.js';
export type MembersChanged = (accountId: string, liveDeviceIds: ReadonlySet<string>) => void;
export declare const createLiveMembers: () => {
    observe: (keys: Pick<AccountKeysRuntime, 'members'>, accountIds: readonly string[]) => Promise<void>;
    noteStates: (accounts: readonly {
        accountId: string;
        keys: KeyState;
    }[]) => void;
    pending: (accountId: string) => boolean;
    holds: (accountId: string, deviceId: string | null) => boolean;
    onChange: (listener: MembersChanged) => () => void;
};
export type LiveMembers = ReturnType<typeof createLiveMembers>;
