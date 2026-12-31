import type { QuotaResult, UsageWindow } from '../utils/contracts.js';
declare const providerId = "openai";
declare const providerName = "OpenAI";
type OpenAiWindows = Partial<Record<'5h' | 'weekly', UsageWindow<unknown, unknown>>>;
export type OpenAiQuotaResult = QuotaResult<typeof providerId, typeof providerName, {
    windows: OpenAiWindows;
}>;
export declare const fetchQuota: () => Promise<OpenAiQuotaResult>;
export {};
