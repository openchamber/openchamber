import type { LegacyAuthFile } from '../../opencode/auth.js';
import type { UsageWindow } from '../utils/contracts.js';
export interface NanoGptDependencies {
    readAuth?: () => LegacyAuthFile | Promise<LegacyAuthFile>;
    fetchImpl?: typeof fetch;
}
export declare const providerId = "nano-gpt";
export declare const providerName = "NanoGPT";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: ({ readAuth, fetchImpl }?: NanoGptDependencies) => Promise<import("../utils/contracts.js").QuotaResult<"nano-gpt", "NanoGPT", {
    windows: Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
}>>;
