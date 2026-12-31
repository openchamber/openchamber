import type { LegacyAuthFile } from '../../opencode/auth.js';
export type MiniMaxProviderOptions = {
    providerId: string;
    providerName: string;
    aliases: string[];
    tokenPlanUrl: string;
    codingPlanUrl: string;
};
export type MiniMaxQuotaOptions = {
    readAuth?: () => Promise<LegacyAuthFile>;
    fetchImpl?: typeof fetch;
};
export declare const createMiniMaxCodingPlanProvider: ({ providerId, providerName, aliases, tokenPlanUrl, codingPlanUrl }: MiniMaxProviderOptions) => {
    providerId: string;
    providerName: string;
    isConfigured: (auth: LegacyAuthFile) => boolean;
    fetchQuota: ({ readAuth, fetchImpl }?: MiniMaxQuotaOptions) => Promise<import("../utils/contracts.js").QuotaResult<string, string, {
        windows: Record<string, import("../utils/contracts.js").UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
    }>>;
};
