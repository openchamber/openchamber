export declare const providerId: string;
export declare const providerName: string;
export declare const isConfigured: (auth: import("../../opencode/auth.js").LegacyAuthFile) => boolean;
export declare const fetchQuota: ({ readAuth, fetchImpl }?: import("./minimax-shared.js").MiniMaxQuotaOptions) => Promise<import("../utils/contracts.js").QuotaResult<string, string, {
    windows: Record<string, import("../utils/contracts.js").UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
}>>;
