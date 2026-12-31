import { z } from 'zod';
import { NODES_ROUTE } from '../../node-routes.js';
import { NODE_ID } from './registry.js';
import { SatelliteError } from './satellites.js';
import type { Request, Response } from '../shared/http-contracts.js';
import type * as API from '../../../contracts/lib/nodes/satellites-routes.js';
import type { SatelliteBindings } from '../../../contracts/lib/nodes/satellites.js';

const id = z.string().regex(NODE_ID);
const source = z.object({
  directory: z.string().trim().min(1).max(4096), files: z.array(z.string().min(1).max(1000)).max(100),
});
const project = z.string().min(1).max(4096);
const invalid = (error: string) => ({ error, code: 'invalid_request' });

export const registerSatelliteBindingRoutes: typeof API.registerSatelliteBindingRoutes = (app, {
  express, getBindings, blockedMessage, isProjectDirectory,
}) => {
  const path = `${NODES_ROUTE}/:id/satellite`;
  const route = (run: (bindings: SatelliteBindings, req: Request, res: Response) => Promise<void | Response>) => async (req: Request, res: Response) => {
    const bindings = getBindings();
    res.setHeader('Cache-Control', 'no-store');
    if (!bindings) return res.status(403).json({ error: blockedMessage, code: 'enterprise_mode' });
    try { await run(bindings, req, res); }
    catch (error) {
      if (error instanceof SatelliteError) return res.status(error.statusCode).json({ error: error.message, code: error.code });
      const message = error instanceof Error && error.message;
      res.status(500).json({ error: message || 'The request could not be answered', code: 'nodes_failed' });
    }
  };
  app.put(path, express.json({ limit: '64kb' }), route(async (bindings, req, res) => {
    const node = id.safeParse(req.params.id).data;
    const input = source.safeParse(req.body).data;
    if (!node || !input || !await isProjectDirectory(input.directory)) {
      return res.status(400).json(invalid('Name a machine, a project folder of this computer and the files to send'));
    }
    res.json({ satellite: await bindings.bind(node, input) });
  }));
  app.delete(path, route(async (bindings, req, res) => {
    const node = id.safeParse(req.params.id).data;
    const identity = project.safeParse(req.query.identity).data;
    if (!node || !identity) return res.status(400).json(invalid('Name a machine and the project to stop keeping there'));
    res.json({ satellite: await bindings.unbind(node, identity) });
  }));
};
