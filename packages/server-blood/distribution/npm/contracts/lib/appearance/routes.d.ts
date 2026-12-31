import { type ProjectIconDependencies } from './project-icon-routes.js';
import { type ProviderLogoDependencies } from './provider-logo-routes.js';
import type { Application } from '../shared/http-contracts.js';
export declare function registerAppearanceRoutes(app: Application, dependencies: ProjectIconDependencies & ProviderLogoDependencies): void;
