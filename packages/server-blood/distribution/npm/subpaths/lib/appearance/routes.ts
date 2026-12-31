import { registerProjectIconRoutes } from './project-icon-routes.js';
import { registerProviderLogoRoutes } from './provider-logo-routes.js';
import type { registerAppearanceRoutes as Register } from '../../../contracts/lib/appearance/routes.js';

export const registerAppearanceRoutes: typeof Register = (app, dependencies) => {
  registerProjectIconRoutes(app, dependencies);
  registerProviderLogoRoutes(app, dependencies);
};
