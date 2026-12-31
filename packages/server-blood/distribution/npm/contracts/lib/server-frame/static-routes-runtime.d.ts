import type { PwaManifestDependencies } from '../appearance/pwa-manifest-routes.js';
import type { Application, ExpressFactory } from '../shared/http-contracts.js';
export interface StaticRoutesDependencies extends PwaManifestDependencies {
    fs: Pick<typeof import('node:fs'), 'existsSync' | 'promises'>;
    path: Pick<typeof import('node:path'), 'resolve' | 'join' | 'sep' | 'dirname' | 'basename'>;
    process: Pick<NodeJS.Process, 'platform' | 'env'>;
    express: Pick<ExpressFactory, 'static'>;
}
export declare const createStaticRoutesRuntime: (dependencies: StaticRoutesDependencies) => {
    registerApiOnlyFallbackRoutes: (app: Application) => void;
    registerStaticRoutes: (app: Application) => void;
};
