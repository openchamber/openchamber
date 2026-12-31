import type { LegacyAuthFile } from '../../opencode/auth.js';
export declare const providerId = "mistral";
export declare const providerName = "Mistral";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: () => Promise<import("../utils/contracts.js").QuotaResult<"mistral", "Mistral", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"mistral", "Mistral", {
    windows: Record<string, import("./mistral-billing.js").MistralUsageWindow>;
}>>;
