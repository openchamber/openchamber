import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/opencode/machine-catalog-view.js';
import { isHubRequest } from '../upstreams/own-origin.js';

const text = z.string();
const number = z.number();
const safePackage = text.regex(/^(?:aisdk:)?@?[\w.-]+(?:\/[\w.-]+)*$/).catch('');
const provider = z.object({ id: text, name: text, canonical: text.optional(), integrationID: text.optional(), activation: text, package: safePackage });
const model = z.object({
  id: text, modelID: text, providerID: text, name: text, canonical: text.optional(), family: text.optional(), type: text.optional(),
  package: safePackage.optional(), status: text, enabled: z.boolean(), time: z.object({ released: number }),
  limit: z.object({ context: number, input: number.optional(), output: number }),
  capabilities: z.object({ tools: z.boolean(), input: z.array(text), output: z.array(text), freeform: z.array(text).optional(), temperature: z.boolean().optional() }),
  variants: z.array(z.object({ id: text })),
  cost: z.array(z.object({ tier: z.object({ type: text, size: number }).optional(), input: number, output: number, cache: z.object({ read: number, write: number }) })),
  experimental: z.object({ speed: z.object({ base: text, id: text, faster: z.boolean() }).optional() }).optional(),
});
const shapes = { providers: provider.array(), models: model.array(), defaultModel: model.nullable(), provider };
const resourceType = binding<(resource: string) => keyof typeof shapes>('models.resource');
const location = z.object({ directory: text });
const prefix = '/api/openchamber/settings/catalog/';
export const registerMachineCatalogView: typeof API.registerMachineCatalogView = (app, read) => {
  const resources = ['provider', 'provider/:id', 'model', 'model/default'];
  app.get(resources.map(path => `/api/${path}`), (req, res, next) => isHubRequest(req) ? res.sendStatus(403) : next());
  app.get(resources.map(path => prefix + path), async (req, res) => {
    const url = new URL(req.originalUrl, 'http://localhost');
    const resource = url.pathname.slice(prefix.length).replace(/\/$/, '');
    try {
      const response = await read(req, 'GET', `/api/${resource}${url.search}`);
      if (!response.ok) return res.sendStatus(response.status);
      const schema = z.object({ location, data: shapes[resourceType(resource)] });
      return res.json(schema.parse(await response.json()));
    } catch { return res.sendStatus(502); }
  });
};
