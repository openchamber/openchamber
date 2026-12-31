import type { LegacyAuthFile } from '../../opencode/auth.js';
import type { UsageWindow } from '../utils/contracts.js';
export declare const providerId = "github-copilot";
export declare const providerName = "GitHub Copilot";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: () => Promise<import("../utils/contracts.js").QuotaResult<string, string, {
    windows: Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
}>>;
export declare const providerIdAddon = "github-copilot-addon";
export declare const providerNameAddon = "GitHub Copilot Add-on";
export declare const fetchQuotaAddon: () => Promise<import("../utils/contracts.js").QuotaResult<string, string, {
    windows: Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
}>>;
