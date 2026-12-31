import { z } from 'zod';
import { binding } from '../../native.js';
import { ENTERPRISE_MODE_ERROR, isEnterpriseMode } from '../enterprise-mode.js';
import { discoverMachineProviderModels, machineDiscoveryRequest } from './machine-provider-discovery.js';
import { machineProviderLabels, providerLabelEdit } from './machine-provider-labels.js';
import { changeMachineProviderEndpoint, endpointEdit, isMachineEndpointChanging } from './machine-provider-endpoint.js';
import { createMachineProvider, machineProviderCreate, RemovedProviderCreation, RolledBackProviderCreation } from './machine-provider-create.js';
import type * as API from '../../../contracts/lib/opencode/machine-provider-setup.js';
import type { Request, Response } from '../shared/http-contracts.js';

export const registeredProviderProjects = z.object({ projects: z.array(z.object({ path: z.string() })).nullish() })
  .nullish().transform(settings => (settings?.projects ?? []).map(project => project.path));
const services = {
  isEnterpriseMode, ENTERPRISE_MODE_ERROR, discoverMachineProviderModels, machineDiscoveryRequest,
  machineProviderLabels, providerLabelEdit, changeMachineProviderEndpoint, endpointEdit, isMachineEndpointChanging,
  createMachineProvider, machineProviderCreate,
  rolledBack: (error: unknown) => error instanceof RolledBackProviderCreation,
  removed: (error: unknown) => error instanceof RemovedProviderCreation,
  status: z.object({ statusCode: z.number().int().min(400).max(599) }),
};
type Setup = Parameters<typeof API.registerMachineProviderSetup>;
type Runtime = typeof services & { resolve: Setup[2]; clientFor: Setup[3]; readProjects: Setup[4] };
const handle = binding<(runtime: Runtime, action: string, req: Request, res: Response) => Promise<void>>('models.setup');
export const registerMachineProviderSetup: typeof API.registerMachineProviderSetup = (app, policy, resolve, clientFor, readProjects) => {
  const runtime = { ...services, resolve, clientFor, readProjects };
  app.get('/api/provider/:providerId/labels/machine', policy, (req, res) => handle(runtime, 'labels', req, res));
  app.post(['/api/provider/edit/machine', '/api/provider/edit-connection/machine'], policy, (req, res) => handle(runtime, 'edit', req, res));
  app.post('/api/provider/discover-models/machine', policy, (req, res) => handle(runtime, 'discover', req, res));
  app.post('/api/provider/create/machine', policy, (req, res) => handle(runtime, 'create', req, res));
};
