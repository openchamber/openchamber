import type { Application } from '../shared/http-contracts.js';
import type { listConfiguredQuotaProviders, fetchQuotaForProvider } from './index.js';
export interface QuotaRoutesDependencies {
    getQuotaProviders: () => Promise<{
        listConfiguredQuotaProviders: typeof listConfiguredQuotaProviders;
        fetchQuotaForProvider: typeof fetchQuotaForProvider;
    }>;
}
export declare function registerQuotaRoutes(app: Application, { getQuotaProviders }: QuotaRoutesDependencies): void;
