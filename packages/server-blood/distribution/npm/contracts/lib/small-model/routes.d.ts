import type { Application } from '../shared/http-contracts.js';
export type SmallModelRouteService = Pick<typeof import('./index.js'), 'describeSmallModel' | 'listAuthenticatedProviders' | 'generateSmallModelText'>;
export declare function registerSmallModelRoutes(app: Application, { getSmallModelService }: {
    getSmallModelService: () => Promise<SmallModelRouteService>;
}): void;
