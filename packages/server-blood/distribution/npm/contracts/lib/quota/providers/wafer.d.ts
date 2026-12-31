import type { LegacyAuthFile } from '../../opencode/auth.js';
import type { UsageWindow } from '../utils/contracts.js';
export declare const providerId = "wafer";
export declare const providerName = "Wafer.ai";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: () => Promise<import("../utils/contracts.js").QuotaResult<"wafer", "Wafer.ai", {
    windows: Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
}>>;
