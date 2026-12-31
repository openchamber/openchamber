import type { LegacyAuthFile } from '../../opencode/auth.js';
export declare const providerId = "xai";
export declare const providerName = "xAI";
type ReadXaiAuth = () => LegacyAuthFile | Promise<LegacyAuthFile>;
export interface XaiQuotaDependencies {
    readAuth?: ReadXaiAuth;
    fetchImpl?: typeof fetch;
}
export declare const isConfigured: (auth: LegacyAuthFile | null | undefined) => boolean;
export declare const fetchQuota: ({ readAuth, fetchImpl }?: XaiQuotaDependencies) => Promise<import("../utils/contracts.js").QuotaResult<"xai", "xAI", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"xai", "xAI", {
    windows: {
        billing_cycle: import("../utils/contracts.js").UsageWindow<number, null, number>;
    };
}>>;
export {};
