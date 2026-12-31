import type { LegacyAuthFile } from '../../opencode/auth.js';
export interface KimiDependencies {
    readAuth?: () => LegacyAuthFile | Promise<LegacyAuthFile>;
    fetchImpl?: typeof fetch;
}
export declare const providerId = "kimi-for-coding";
export declare const providerName = "Kimi for Coding";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: ({ readAuth, fetchImpl }?: KimiDependencies) => Promise<import("../utils/contracts.js").QuotaResult<"kimi-for-coding", "Kimi for Coding", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"kimi-for-coding", "Kimi for Coding", {
    windows: {
        [x: string]: import("../utils/contracts.js").UsageWindow<number | null, number | null, number | null>;
    };
}> | import("../utils/contracts.js").QuotaResult<"kimi-for-coding", "Kimi for Coding", {
    windows: {
        credits_balance: import("../utils/contracts.js").UsageWindow<null, null, null>;
    };
}>>;
