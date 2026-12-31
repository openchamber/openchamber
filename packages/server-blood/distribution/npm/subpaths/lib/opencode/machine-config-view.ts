import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/machine-config-view.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import { isEnterpriseMode, routeSegments } from '../enterprise-mode.js';
import { guestPluginSecretKeys, hasGuestPluginSecrets } from '../guests/opencode-plugin-options.js';
import { registerMachineCatalogView } from './machine-catalog-view.js';

const pluginOptions = z.record(z.string(), z.unknown());
type PluginOptions = z.output<typeof pluginOptions>;
const filter = binding<(options: PluginOptions, keys?: ReadonlySet<string>) => PluginOptions>('models.filterOptions');
const pluginWithOptions = z.looseObject({ package: z.string(), options: pluginOptions })
  .transform(({ options, ...entry }) => ({ ...entry, options: filter(options, guestPluginSecretKeys(entry.package)) }));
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
const gate = binding<(method: string, path: string, hub: boolean, segments: typeof routeSegments, secrets: typeof hasGuestPluginSecrets, api: RegExp) => 0 | 200 | 400 | 403>('models.configGate');
export const registerMachineConfigView: typeof API.registerMachineConfigView = (app, read) => {
  registerMachineCatalogView(app, read);
  app.get('/api/openchamber/settings/capability', (_req, res) => res.json({ machineSettings: 1, enterpriseMode: isEnterpriseMode() }));
  app.use(async (req, res, next) => {
    const status = gate((req.method ?? '').toUpperCase(), req.path, isHubRequest(req), routeSegments, hasGuestPluginSecrets, /^[\\/]*api(?:[\\/?#;]|$)/i);
    if (!status) return next();
    if (status !== 200) return res.sendStatus(status);
    try {
      const response = await read(req, 'GET', `/api/config${new URL(req.originalUrl, 'http://localhost').search}`);
      if (!response.ok) return res.status(response.status).type(response.headers.get('content-type') ?? 'application/json').send(await response.text());
      return res.json(withoutGuestPluginSecrets.parse(await response.json()));
    } catch { return res.sendStatus(502); }
  });
  app.get('/api/openchamber/settings/config-view', async (req, res) => {
    try {
      const response = await read(req, 'GET', `/api/config${new URL(req.originalUrl, 'http://localhost').search}`);
      return response.ok ? res.json(documents.parse(await response.json())) : res.sendStatus(response.status);
    } catch { return res.sendStatus(502); }
  });
};
