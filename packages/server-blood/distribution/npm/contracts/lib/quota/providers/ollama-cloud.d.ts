import { z } from 'zod';
import type { LegacyAuthFile } from '../../opencode/auth.js';
import type { UsageWindow } from '../utils/contracts.js';
export declare const providerId = "ollama-cloud";
export declare const providerName = "Ollama Cloud";
export declare const toUsageWindows: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchOllamaCloudUsage: (apiKey: string, fetchImpl?: typeof fetch) => Promise<Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>>;
export declare const fetchOllamaCloudPlan: (apiKey: string, fetchImpl?: typeof fetch) => Promise<string | null>;
export declare const fetchQuota: () => Promise<import("../utils/contracts.js").QuotaResult<"ollama-cloud", "Ollama Cloud", {
    windows: Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
}>>;
