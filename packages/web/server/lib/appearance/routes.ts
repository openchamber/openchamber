import { registerProjectIconRoutes, type ProjectIconDependencies } from './project-icon-routes.js';
import { registerProviderLogoRoutes, type ProviderLogoDependencies } from './provider-logo-routes.js';
import { registerHostedFontRoutes, type HostedFontDependencies } from './hosted-font-routes.js';
import type { Application } from '../shared/http-contracts.js';

export function registerAppearanceRoutes(app: Application, dependencies: ProjectIconDependencies & ProviderLogoDependencies & HostedFontDependencies) {
  registerProjectIconRoutes(app, dependencies);
  registerProviderLogoRoutes(app, dependencies);
  registerHostedFontRoutes(app, dependencies);
}
