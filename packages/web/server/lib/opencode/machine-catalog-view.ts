import { z } from 'zod';
import type { Application, Request } from '../shared/http-contracts.js';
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

export function registerMachineCatalogView(app: Application, read: (req: Request, method: string, path: string) => Promise<Response>) {
  const location = z.object({ directory: text });
  app.get(['/api/provider', '/api/provider/:id', '/api/model', '/api/model/default'], (req, res, next) => isHubRequest(req) ? res.sendStatus(403) : next());
  app.get(['/api/openchamber/settings/catalog/provider', '/api/openchamber/settings/catalog/provider/:id',
    '/api/openchamber/settings/catalog/model', '/api/openchamber/settings/catalog/model/default'], async (req, res) => {
    const url = new URL(req.originalUrl, 'http://localhost');
    const resource = url.pathname.slice('/api/openchamber/settings/catalog/'.length).replace(/\/$/, '');
    try {
      const upstream = await read(req, 'GET', `/api/${resource}${url.search}`);
      if (!upstream.ok) return res.sendStatus(upstream.status);
      const data = resource === 'provider' ? provider.array() : resource === 'model' ? model.array() : resource === 'model/default' ? model.nullable() : provider;
      return res.json(z.object({ location, data }).parse(await upstream.json()));
    } catch {
      return res.sendStatus(502);
    }
  });
}
