import type { Application } from '../shared/http-contracts.js';
import type { createBindingService } from '../source-control/binding-service.js';
import type { createNetworkOperations } from './network-operations.js';
type GitLibraries = typeof import('./index.js');
export interface GitRangeRouteDependencies {
    networkOperations?: ReturnType<typeof createNetworkOperations> | undefined;
    getSourceControlBinding?: ReturnType<typeof createBindingService>['get'] | undefined;
}
export declare function registerGitRangeRoutes(app: Application, getGitLibraries: () => Promise<GitLibraries>, dependencies?: GitRangeRouteDependencies): void;
export {};
