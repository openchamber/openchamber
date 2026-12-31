import type { LegacyAuthFile } from '../../opencode/auth.js';
import { readConfig } from '../../opencode/config-files.js';
export interface KiloDependencies {
    readAuth?: () => LegacyAuthFile | Promise<LegacyAuthFile>;
    readOpencodeConfig?: typeof readConfig;
    fetchImpl?: typeof fetch;
}
export declare const providerId = "kilo";
export declare const providerName = "Kilo Code";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: ({ readAuth, readOpencodeConfig, fetchImpl }?: KiloDependencies) => Promise<import("../utils/contracts.js").QuotaResult<"kilo", "Kilo Code", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"kilo", "Kilo Code", {
    windows: {
        credits_balance: import("../utils/contracts.js").UsageWindow<null, null, null>;
    };
}>>;
