import { z } from 'zod';
import type { ExeDevCredential } from '../credentials/contracts.js';
export declare const providerId = "exe-dev";
export declare const providerName = "exe.dev";
export declare const parseExeDevUsage: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => {
    monthly: import("../utils/contracts.js").UsageWindow<number | null, null, number>;
} | null;
export declare const fetchExeDevUsage: (credential: ExeDevCredential, fetchImpl?: typeof fetch) => Promise<{
    monthly: import("../utils/contracts.js").UsageWindow<number | null, null, number>;
}>;
export declare const isConfigured: () => boolean;
export declare const fetchQuota: () => Promise<import("../utils/contracts.js").QuotaResult<"exe-dev", "exe.dev", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"exe-dev", "exe.dev", {
    windows: {
        monthly: import("../utils/contracts.js").UsageWindow<number | null, null, number>;
    };
}>>;
