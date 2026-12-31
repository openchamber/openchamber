import type { LegacyAuthFile } from '../../opencode/auth.js';
import type { UsageWindow } from '../utils/contracts.js';
export interface ClineDependencies {
    readAuth?: () => LegacyAuthFile | Promise<LegacyAuthFile>;
    fetchImpl?: typeof fetch;
}
export declare const providerId = "cline-pass";
export declare const providerName = "ClinePass";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: ({ readAuth, fetchImpl }?: ClineDependencies) => Promise<import("../utils/contracts.js").QuotaResult<"cline-pass", "ClinePass", {
    windows: Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
}>>;
