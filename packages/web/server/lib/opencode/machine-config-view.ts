import { z } from 'zod';
import type { Application, Request } from '../shared/http-contracts.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import { isEnterpriseMode, routeSegments } from '../enterprise-mode.js';
import { guestPluginSecretKeys, hasGuestPluginSecrets } from '../guests/opencode-plugin-options.js';
import { registerMachineCatalogView } from './machine-catalog-view.js';

const isConfigReadPath = (requestPath: string) => {
  const segments = routeSegments(requestPath);
  if (segments === null) return /^[\\/]*api(?:[\\/?#;]|$)/i.test(requestPath);
  return segments.length === 2 && segments[0]?.toLowerCase() === 'api' && segments[1]?.toLowerCase() === 'config';
};

const pluginWithOptions = z.looseObject({ package: z.string(), options: z.record(z.string(), z.unknown()) }).transform(({ options, ...entry }) => {
  const secretKeys = guestPluginSecretKeys(entry.package);
  return { ...entry, options: secretKeys ? Object.fromEntries(Object.entries(options).filter(([key]) => !secretKeys.has(key))) : options };
});
const withoutGuestPluginSecrets = z.array(z.looseObject({
  info: z.looseObject({ plugins: z.array(z.union([pluginWithOptions, z.unknown()])).optional() }).optional(),
}));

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
  app.use(async (req, res, next) => {
    const method = (req.method ?? '').toUpperCase();
    if ((method !== 'GET' && method !== 'HEAD') || !isConfigReadPath(req.path)) return next();
    if (isHubRequest(req)) return res.sendStatus(403);
    if (method !== 'GET' || !hasGuestPluginSecrets()) return next();
    if (routeSegments(req.path) === null) return res.sendStatus(400);
    try {
      const result = await read(req, 'GET', `/api/config${new URL(req.originalUrl, 'http://localhost').search}`);
      if (!result.ok) return res.status(result.status).type(result.headers.get('content-type') ?? 'application/json').send(await result.text());
      return res.json(withoutGuestPluginSecrets.parse(await result.json()));
    } catch {
      return res.sendStatus(502);
    }
  });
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
