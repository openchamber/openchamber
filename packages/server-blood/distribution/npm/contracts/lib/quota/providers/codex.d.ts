import type { LegacyAuthFile } from '../../opencode/auth.js';
export declare const providerId = "codex";
export declare const providerName = "Codex";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const readCodexAccountUsage: (credential: {
    accessToken: string;
    accountId: string | null;
}, deadline: AbortSignal) => Promise<{
    readonly until: number;
    readonly retryAt: number | undefined;
    readonly status: 'cooldown';
    readonly usage?: undefined;
    readonly planLabel?: undefined;
} | {
    readonly status: "expired" | "unsupported";
    readonly usage?: undefined;
    readonly planLabel?: undefined;
} | {
    readonly status: 'transient';
    readonly usage?: undefined;
    readonly planLabel?: undefined;
} | {
    readonly status: 'fresh';
    readonly usage: {
        readonly windows: Record<string, import("../utils/contracts.js").UsageWindow<number | null, number | null, number | null>>;
    };
    readonly planLabel: string | null;
}>;
export declare const fetchQuota: () => Promise<import("../utils/contracts.js").QuotaResult<"codex", "Codex", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"codex", "Codex", {
    windows: Record<string, import("../utils/contracts.js").UsageWindow<number | null, number | null, number | null>>;
}>>;
