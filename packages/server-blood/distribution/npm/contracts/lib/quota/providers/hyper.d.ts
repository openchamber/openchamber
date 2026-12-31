import type { LegacyAuthFile } from '../../opencode/auth.js';
export interface HyperDependencies {
    readAuth?: () => LegacyAuthFile | Promise<LegacyAuthFile>;
    fetchImpl?: typeof fetch;
}
export declare const providerId = "hyper";
export declare const providerName = "Charm Hyper";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: ({ readAuth, fetchImpl }?: HyperDependencies) => Promise<import("../utils/contracts.js").QuotaResult<"hyper", "Charm Hyper", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"hyper", "Charm Hyper", {
    windows: {
        credits_balance: import("../utils/contracts.js").UsageWindow<null, null, null>;
        credits: import("../utils/contracts.js").UsageWindow<null, null, null>;
    };
}>>;
