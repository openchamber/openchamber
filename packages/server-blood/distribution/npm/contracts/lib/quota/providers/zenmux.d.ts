import type { ZenmuxCredential } from '../credentials/contracts.js';
export interface ZenmuxDependencies {
    readCredential?: () => ZenmuxCredential | null;
    fetchImpl?: typeof fetch;
}
export declare const providerId = "zenmux";
export declare const providerName = "ZenMux";
declare const readStoredCredential: () => ZenmuxCredential | null;
export declare const isConfigured: (readCredential?: typeof readStoredCredential) => boolean;
export declare const fetchQuota: ({ readCredential, fetchImpl }?: ZenmuxDependencies) => Promise<import("../utils/contracts.js").QuotaResult<"zenmux", "ZenMux", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"zenmux", "ZenMux", {
    windows: {
        credits_balance: import("../utils/contracts.js").UsageWindow<null, null, null>;
    };
}>>;
export {};
