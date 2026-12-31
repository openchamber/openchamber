import type { ProviderUsage, QuotaResult } from '../../utils/contracts.js';
import type { LegacyAuthFile } from '../../../opencode/auth.js';
export declare const providerId = "claude";
export declare const providerName = "Claude";
export declare const CLAUDE_COOLDOWN: {
    fallbackMs: number;
    maxMs: number;
};
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const readClaudeAccountUsage: ({ accessToken }: {
    accessToken: string;
}, deadline: AbortSignal) => Promise<{
    readonly until: number;
    readonly retryAt: number | undefined;
    readonly status: 'cooldown';
    readonly usage?: undefined;
    readonly planLabel?: undefined;
} | {
    readonly status: 'expired';
    readonly usage?: undefined;
    readonly planLabel?: undefined;
} | {
    readonly status: 'unsupported';
    readonly usage?: undefined;
    readonly planLabel?: undefined;
} | {
    readonly status: 'transient';
    readonly usage?: undefined;
    readonly planLabel?: undefined;
} | {
    readonly status: 'fresh';
    readonly usage: import("./transforms.js").ClaudeUsage;
    readonly planLabel: null;
}>;
export declare const fetchQuota: () => Promise<QuotaResult<string, string, ProviderUsage>>;
export declare const forgetClaudeUsage: () => void;
export declare const resetClaudeQuotaCache: () => void;
