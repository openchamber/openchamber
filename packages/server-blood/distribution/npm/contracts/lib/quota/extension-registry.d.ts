import type { LegacyAuthFile } from '../opencode/auth.js';
import type { QuotaResult } from './utils/contracts.js';
export interface ExtensionQuotaProvider {
    readonly providerId: string | null;
    readonly providerName: string;
    readonly icon: string;
    readonly guestId: string;
    readonly providers: readonly string[];
    readonly isConfigured: (auth: LegacyAuthFile) => boolean;
    readonly fetchQuota: () => Promise<QuotaResult<string | null>>;
}
export declare const attachExtensionQuotaProvider: (provider: ExtensionQuotaProvider) => void;
export declare const detachExtensionQuotaProvider: (providerId: string | null) => boolean;
export declare const listExtensionQuotaProviders: () => {
    id: string | null;
    name: string;
    icon: string;
    guestId: string;
    providers: any[];
}[];
export declare const extensionQuotaProvider: (providerId: string | null) => ExtensionQuotaProvider | null;
export declare const extensionQuotaProviderEntries: () => [string | null, ExtensionQuotaProvider][];
