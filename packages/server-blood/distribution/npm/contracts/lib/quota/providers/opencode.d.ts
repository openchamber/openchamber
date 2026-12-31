import { readOpenCodeCredentials } from '../../opencode/auth.js';
import type { LegacyAuthFile } from '../../opencode/auth.js';
export { parseConsoleBudget } from './opencode-zen.js';
export declare const providerId = "opencode";
export declare const providerName = "OpenCode Zen";
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: ({ readAuth, fetchImpl }?: {
    fetchImpl?: typeof fetch | undefined;
    readAuth?: typeof readOpenCodeCredentials | undefined;
}) => Promise<import("../utils/contracts.js").QuotaResult<"opencode", "OpenCode Zen", import("../utils/contracts.js").ProviderUsage> | import("../utils/contracts.js").QuotaResult<"opencode", "OpenCode Zen", {
    windows: Record<string, import("./opencode-zen.js").OpenCodeZenWindow>;
    models: {
        [k: string]: {
            windows: {
                monthly: import("./opencode-zen.js").OpenCodeZenWindow;
            };
        };
    } | undefined;
}>>;
