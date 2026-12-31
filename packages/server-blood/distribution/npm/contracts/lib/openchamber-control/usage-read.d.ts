import type * as quotaModule from '../quota/index.js';
import type { ActionContext } from './contracts.js';
export interface UsageInput {
    providerId?: unknown;
}
type Quota = Pick<typeof quotaModule, 'listUsagePageProviders' | 'listConfiguredQuotaProviders' | 'fetchQuotaForProvider'>;
export interface UsageReadDependencies {
    readSettings: () => Promise<{
        agentUsageToolEnabled?: unknown;
    } | null>;
    loadQuota: () => Promise<Quota>;
    listTimeoutMs?: number;
    providerTimeoutMs?: number;
}
export declare const createUsageReadAction: ({ readSettings, loadQuota, listTimeoutMs, providerTimeoutMs, }: UsageReadDependencies) => (input?: UsageInput, { signal }?: ActionContext) => Promise<{
    providers: ({
        providerId: string | null;
        providerName: string | null;
        ok: boolean;
        configured: boolean;
        usage: import("../quota/utils/contracts.js").ProviderUsage | null;
        fetchedAt: number;
        error?: string;
        planLabel?: string;
        accountSource?: import("../quota/utils/contracts.js").QuotaAccountSource | undefined;
        selection?: string;
        loginExpired?: 'claude-code' | 'opencode';
    } | {
        providerId: string | null;
        providerName: string;
        ok: boolean;
        configured: boolean;
        usage: null;
        fetchedAt: number;
        error: string;
    })[];
}>;
export {};
