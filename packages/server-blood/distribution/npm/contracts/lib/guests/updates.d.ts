import type { GuestGitAccounts } from './clone.js';
import type { GitOrigin } from './persist.js';
import type { GuestRecord } from './contracts.js';
export declare const UPDATE_CHECK_TTL_MS: number;
export declare const compareSemver: (a: string, b: string) => number | null;
type CheckInput = {
    guest: {
        version?: string;
        packageRoot: string;
    };
    origin: GitOrigin;
    gitBinary?: string | undefined;
    gitAccounts?: GuestGitAccounts | undefined;
    timeoutMs?: number;
    persistPath?: string;
};
type CheckResult = {
    available: true;
    version: string;
    requested: string[];
} | {
    available: false;
    version?: string;
    error?: string;
};
export declare const checkGuestUpdate: (input: CheckInput) => Promise<CheckResult>;
export declare const clearGuestUpdateCache: (persistPath: string, guestId: string) => void;
export declare const getCachedGuestUpdate: (persistPath: string, guest: Pick<GuestRecord, 'id' | 'version'>) => {
    version: string;
} | null;
export declare const withGuestUpdate: <T extends GuestRecord>(guest: T, persistPath: string) => T;
export declare const checkAllGuestUpdates: ({ persistPath, force, gitBinary, gitAccounts, now }: {
    persistPath: string;
    force?: boolean;
    gitBinary?: string;
    gitAccounts?: GuestGitAccounts | undefined;
    now?: number;
}) => Promise<Record<string, {
    version: string;
}>>;
type UpdateResult = {
    ok: true;
    id: string;
} | {
    ok: false;
    code: string;
    required?: string;
};
export declare const updateGuest: ({ guest, origin, persistPath, openchamberVersion, gitBinary, gitAccounts }: {
    guest: GuestRecord;
    origin: GitOrigin | undefined;
    persistPath: string;
    openchamberVersion?: string | undefined;
    gitBinary?: string;
    gitAccounts?: GuestGitAccounts | undefined;
}) => Promise<UpdateResult>;
export {};
