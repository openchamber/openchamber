import type { LegacyAuthFile } from '../../opencode/auth.js';
export declare const providerId = "zhipuai-coding-plan";
export declare const providerName = "Zhipu AI Coding Plan";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: () => Promise<import("../utils/contracts.js").QuotaResult<"zhipuai-coding-plan", "Zhipu AI Coding Plan", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"zhipuai-coding-plan", "Zhipu AI Coding Plan", {
    windows: Record<string, import("../utils/contracts.js").UsageWindow<number | null, number | null, number | null>>;
}>>;
