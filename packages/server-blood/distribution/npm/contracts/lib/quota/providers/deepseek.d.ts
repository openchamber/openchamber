import type { LegacyAuthFile } from '../../opencode/auth.js';
export declare const providerId = "deepseek";
export declare const providerName = "DeepSeek";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: () => Promise<import("../utils/contracts.js").QuotaResult<"deepseek", "DeepSeek", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"deepseek", "DeepSeek", {
    windows: {
        credits_balance: import("../utils/contracts.js").UsageWindow<null, null, null>;
    };
}>>;
