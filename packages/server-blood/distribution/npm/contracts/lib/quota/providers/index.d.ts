import type { QuotaResult } from '../utils/contracts.js';
import * as openai from './openai.js';
export { attachExtensionQuotaProvider, detachExtensionQuotaProvider } from '../extension-registry.js';
export declare const listUsagePageProviders: () => {
    providerId: string | null;
    providerName: string;
}[];
export declare const listConfiguredQuotaProviders: () => Promise<(string | null)[]>;
export declare const fetchQuotaForProvider: (providerId: string | null) => Promise<QuotaResult<string | null, string | null, import("../utils/contracts.js").ProviderUsage>>;
export declare const fetchOpenaiQuota: typeof openai.fetchQuota;
