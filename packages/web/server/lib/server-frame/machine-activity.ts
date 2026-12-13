import { registerDevServerRoutes } from '../dev-servers/routes.js';
import type { Application } from '../shared/http-contracts.js';

export function registerMachineActivityRoutes(app: Application, discovery: Parameters<typeof registerDevServerRoutes>[1]) {
  registerDevServerRoutes(app, discovery);
}
