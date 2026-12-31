import { proxyGuestServiceRequest } from '../guests/service.js';
import { readOpenCodeCredentials } from '../opencode/auth.js';
import type { GuestRecord } from '../guests/contracts.js';
import type { LegacyAuthFile } from '../opencode/auth.js';
import type { ProviderUsage } from './utils/contracts.js';
export type QuotaGuest = GuestRecord & Required<Pick<GuestRecord, 'quota' | 'service' | 'capabilityGrants'>>;
export interface ExtensionQuotaProviderDependencies {
    guest: Pick<QuotaGuest, 'id' | 'name' | 'icon' | 'packageRoot' | 'service' | 'capabilityGrants'>;
    contribution: QuotaGuest['quota'];
    currentGuest: (guestId: string) => Promise<GuestRecord | null>;
    reconcile: () => void | Promise<void>;
    persistPath: string;
    proxy?: typeof proxyGuestServiceRequest;
    readCredentials?: typeof readOpenCodeCredentials;
    createId?: () => string;
    warn?: (...args: unknown[]) => void;
}
export declare const isQuotaGuest: (guest: GuestRecord | null | undefined) => guest is QuotaGuest;
export declare const pickCredentials: (auth: LegacyAuthFile, providerIds: string[]) => {
    [k: string]: {
        type: 'api';
        key: string;
        metadata?: {
            [key: string]: import("@opencode/client").JsonValue;
        };
    } | {
        type: 'oauth';
        access: string | undefined;
        refresh: string | undefined;
        expires: number | undefined;
        methodID?: string;
        accountId?: string;
        enterpriseUrl?: string;
        server?: string;
        orgID?: string;
    };
};
export declare function createExtensionQuotaProvider({ guest, contribution, currentGuest, reconcile, persistPath, proxy, readCredentials, createId, warn, }: ExtensionQuotaProviderDependencies): Readonly<{
    providerId: string | null;
    providerName: string;
    icon: string;
    guestId: string;
    providers: any[];
    isConfigured: (auth: LegacyAuthFile) => boolean;
    fetchQuota: () => Promise<import("./utils/contracts.js").QuotaResult<string | null, string, ProviderUsage>>;
}>;
