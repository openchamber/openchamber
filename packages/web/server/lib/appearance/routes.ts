import { registerProjectIconRoutes, type ProjectIconDependencies } from './project-icon-routes.js';
import { registerProviderLogoRoutes, type ProviderLogoDependencies } from './provider-logo-routes.js';
import type { Application } from '../shared/http-contracts.js';

export function registerAppearanceRoutes(app: Application, dependencies: ProjectIconDependencies & ProviderLogoDependencies) {
  registerProjectIconRoutes(app, dependencies);
  registerProviderLogoRoutes(app, dependencies);
}
