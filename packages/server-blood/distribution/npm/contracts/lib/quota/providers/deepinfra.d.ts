import type { LegacyAuthFile } from '../../opencode/auth.js';
export interface DeepInfraDependencies {
    readCredentials?: () => LegacyAuthFile | Promise<LegacyAuthFile>;
}
export declare const providerId = "deepinfra";
export declare const providerName = "DeepInfra";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: ({ readCredentials }?: DeepInfraDependencies) => Promise<import("../utils/contracts.js").QuotaResult<"deepinfra", "DeepInfra", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"deepinfra", "DeepInfra", {
    windows: {
        credits_balance: import("../utils/contracts.js").UsageWindow<null, null, null>;
    };
}>>;
