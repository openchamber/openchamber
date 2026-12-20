import { z } from 'zod';
import { ENTERPRISE_MODE_ERROR, isEnterpriseMode } from '../enterprise-mode.js';
import type { Application, RequestHandler } from '../shared/http-contracts.js';
import type { createProjectDirectoryRuntime } from '../projects/project-directory-runtime.js';
import type { createSkillClientFactory } from './skill-body.js';
import { discoverMachineProviderModels, machineDiscoveryRequest } from './machine-provider-discovery.js';
import { machineProviderLabels, providerLabelEdit } from './machine-provider-labels.js';
import { changeMachineProviderEndpoint, endpointEdit, isMachineEndpointChanging } from './machine-provider-endpoint.js';
import { createMachineProvider, machineProviderCreate, RemovedProviderCreation, RolledBackProviderCreation } from './machine-provider-create.js';

export const registeredProviderProjects = z.object({ projects: z.array(z.object({ path: z.string() })).nullish() })
  .nullish().transform((settings) => (settings?.projects ?? []).map((project) => project.path));

export function registerMachineProviderSetup(app: Application, policy: RequestHandler,
  resolve: ReturnType<typeof createProjectDirectoryRuntime>['resolveProjectDirectory'], clientFor: ReturnType<typeof createSkillClientFactory>,
  readProjects: () => Promise<string[]>) {
  app.get('/api/provider/:providerId/labels/machine', policy, async (req, res) => {
    const target = await resolve(req);
    if (!target.directory && req.query.machineOnly !== '1') return res.sendStatus(404);
    try {
      const result = machineProviderLabels(req.params.providerId ?? '', target.directory);
      return result ? res.json(result) : res.sendStatus(404);
    } catch {
      return res.sendStatus(409);
    }
  });
  app.post(['/api/provider/edit/machine', '/api/provider/edit-connection/machine'], policy, async (req, res) => {
    const target = await resolve(req);
    if (!target.directory && req.query.machineOnly !== '1') return res.sendStatus(404);
    if (isEnterpriseMode()) return res.sendStatus(403);
    try {
      const endpoint = endpointEdit.safeParse(req.body);
      if (endpoint.success && req.path === '/api/provider/edit-connection/machine') {
        const result = await changeMachineProviderEndpoint(endpoint.data, target.directory, clientFor(target.directory), await readProjects());
        return result === 'saved' ? res.sendStatus(204) : res.status(result === 'forbidden' ? 403 : 409).json({ code: result });
      }
      const body = providerLabelEdit.safeParse(req.body);
      if (!body.success || body.data.header && req.path !== '/api/provider/edit-connection/machine') return res.sendStatus(400);
      if (isMachineEndpointChanging(body.data.providerID)) return res.sendStatus(409);
      return res.sendStatus(machineProviderLabels(body.data.providerID, target.directory, body.data) ? 204 : 409);
    } catch {
      return res.sendStatus(409);
    }
  });
  app.post('/api/provider/discover-models/machine', policy, async (req, res) => {
    try {
      const target = await resolve(req);
      if (!target.directory && req.query.machineOnly !== '1') return res.sendStatus(404);
      const body = machineDiscoveryRequest.safeParse(req.body);
      if (!body.success) return res.status(400).json({ error: 'Use an HTTP(S) provider address and literal credentials for remote discovery.' });
      return res.json(await discoverMachineProviderModels(body.data, target.directory));
    } catch (error) {
      const status = z.object({ statusCode: z.number().int().min(400).max(599) }).safeParse(error).data?.statusCode ?? 502;
      if (status === 401) return res.status(422).json({ error: 'The provider rejected the credentials. Enter its API key and try again.' });
      return res.status(status).json({ error: 'Could not discover models on the selected machine.' });
    }
  });
  app.post('/api/provider/create/machine', policy, async (req, res) => {
    const body = machineProviderCreate.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'Use a new provider ID and enter its credentials directly.' });
    try {
      const target = await resolve(req);
      if (!target.directory && req.query.machineOnly !== '1') return res.sendStatus(404);
      if (!await createMachineProvider(body.data, clientFor(target.directory), target.directory)) return res.status(409).json({ error: 'This provider ID is already in use.' });
      return res.json({ providerId: body.data.providerID });
    } catch (error) {
      const attemptRetired = error instanceof RolledBackProviderCreation;
      if (isEnterpriseMode()) return res.status(403).json({ error: ENTERPRISE_MODE_ERROR, code: 'enterprise_mode', attemptRetired });
      if (error instanceof RemovedProviderCreation) return res.status(410).json({ error: 'This save attempt is no longer current. Save again to start a new attempt.' });
      return res.status(400).json({ error: 'Could not create the provider configuration on the selected machine.', attemptRetired });
    }
  });
}
