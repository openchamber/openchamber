import { z } from 'zod';
import type { LegacyAuthFile } from '../../opencode/auth.js';
import type { UsageWindow } from '../utils/contracts.js';
import type { ConsoleBudgetsRead } from '../console-budgets.js';
export interface ConsoleGoCredential {
    access: string;
    orgID: string;
    expires: number | null;
}
export interface OpenCodeGoQuotaDependencies {
    readAuth?: () => LegacyAuthFile | Promise<LegacyAuthFile>;
    fetchImpl?: typeof fetch;
    readBudgets?: () => ConsoleBudgetsRead | null | Promise<ConsoleBudgetsRead | null>;
}
export declare const providerId = "opencode-go";
export declare const providerName = "OpenCode Go";
export declare const parseOpenCodeGoUsage: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
export declare const parseConsoleGoUsage: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
export declare const parseConsoleBillingBalance: (data: unknown, params?: z.core.ParseContext<z.core.$ZodIssue>) => number | null;
export declare const fetchOpenCodeGoUsage: (apiKey: string, fetchImpl?: typeof fetch, { consoleKey }?: {
    consoleKey?: boolean | undefined;
}) => Promise<Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>>;
export declare const fetchConsoleGoUsage: ({ access, orgID, expires }: ConsoleGoCredential, fetchImpl?: typeof fetch) => Promise<Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>>;
export declare const fetchConsoleBillingBalance: ({ access, orgID }: Pick<ConsoleGoCredential, 'access' | 'orgID'>, fetchImpl?: typeof fetch) => Promise<number | null>;
export declare const isConfigured: (auth: LegacyAuthFile) => boolean;
export declare const fetchQuota: ({ readBudgets, ...options }?: OpenCodeGoQuotaDependencies) => Promise<import("../utils/contracts.js").QuotaResult<"opencode-go", "OpenCode Go", {
    windows: Record<string, UsageWindow<number | null | undefined, number | null, import("../utils/contracts.js").ResetTimestamp | null | undefined>>;
}>>;
