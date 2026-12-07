import { z } from 'zod';
import type { Application, Request } from '../shared/http-contracts.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { registerMachineCatalogView } from './machine-catalog-view.js';

const policies = z.array(z.object({ action: z.string(), resource: z.string(), effect: z.enum(['allow', 'deny']) }));
const documents = z.array(z.discriminatedUnion('type', [
  z.object({ type: z.literal('directory'), path: z.string() }),
  z.object({ type: z.literal('document'), path: z.string().optional(), info: z.object({
    default_agent: z.string().optional(),
    model: z.union([z.string(), z.object({ providerID: z.string(), model: z.string(), variant: z.string().optional() })]).optional(),
    providers: z.record(z.string(), z.object({ name: z.string().optional() })).optional(),
    policies: policies.optional(),
    experimental: z.object({ policies: policies.optional(), mcp_skills: z.boolean().optional() }).optional(),
  }) }),
]));

export function registerMachineConfigView(app: Application, read: (req: Request, method: string, path: string) => Promise<Response>) {
  registerMachineCatalogView(app, read);
  app.get('/api/openchamber/settings/capability', (_req, res) => res.json({ machineSettings: 1, enterpriseMode: isEnterpriseMode() }));
  app.get('/api/config', (req, res, next) => isHubRequest(req) ? res.sendStatus(403) : next());
  app.get('/api/openchamber/settings/config-view', async (req, res) => {
    try {
      const url = new URL(req.originalUrl, 'http://localhost');
      const result = await read(req, 'GET', `/api/config${url.search}`);
      if (!result.ok) return res.sendStatus(result.status);
      return res.json(documents.parse(await result.json()));
    } catch {
      return res.sendStatus(502);
    }
  });
}
