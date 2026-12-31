import type { ProviderUsage } from './utils/contracts.js';
type Reading = {
    fetchedAt: number;
    usage: ProviderUsage;
    planLabel: string | null;
};
type AccountState = {
    status: 'fresh' | 'expired' | 'missing' | 'unsupported' | 'transient';
    reading: Reading | null;
} | {
    status: 'cooldown';
    reading: Reading | null;
    retryAt?: number;
};
type AccountUsage = AccountState & {
    providerId: string;
    id: string;
    integrationId: string;
    label: string;
};
export declare function countReadableAccounts(providers: readonly string[]): Promise<Record<string, number>>;
export declare function listAccountUsage(providers: readonly string[], refresh: boolean): Promise<AccountUsage[]>;
export {};
