import { z } from 'zod';

import { NODES_ROUTE } from './http.js';
import { NODE_ID } from './registry.js';
import { SatelliteError } from './satellites.js';
import type { SatelliteBindings } from './satellites.js';
import type { Application, ExpressFactory, Request, Response } from '../shared/http-contracts.js';

const bindSchema = z.object({ directory: z.string().trim().min(1).max(4_096), files: z.array(z.string().min(1).max(1_000)).max(100) });
const textSchema = z.string().min(1).max(4_096);

export function registerSatelliteBindingRoutes(app: Application, { express, getBindings, blockedMessage, isProjectDirectory }: {
  express: ExpressFactory;
  getBindings: () => SatelliteBindings | null;
  blockedMessage: string;
  isProjectDirectory: (directory: string) => Promise<boolean>;
}) {
  const withBindings = (res: Response, work: (bindings: SatelliteBindings) => Promise<void>) => {
    const bindings = getBindings();
    res.setHeader('Cache-Control', 'no-store');
    if (!bindings) {
      res.status(403).json({ error: blockedMessage, code: 'enterprise_mode' });
      return;
    }
    void work(bindings).catch((error: Error) => {
      if (error instanceof SatelliteError) res.status(error.statusCode).json({ error: error.message, code: error.code });
      else res.status(500).json({ error: error.message || 'The request could not be answered', code: 'nodes_failed' });
    });
  };

  const nodeIdOf = (req: Request) => (NODE_ID.test(req.params.id ?? '') ? req.params.id ?? null : null);

  app.put(`${NODES_ROUTE}/:id/satellite`, express.json({ limit: '64kb' }), (req, res) => withBindings(res, async (bindings) => {
    const nodeId = nodeIdOf(req);
    const parsed = bindSchema.safeParse(req.body);
    if (!nodeId || !parsed.success || !await isProjectDirectory(parsed.data.directory)) {
      res.status(400).json({ error: 'Name a machine, a project folder of this computer and the files to send', code: 'invalid_request' });
      return;
    }
    res.json({ satellite: await bindings.bind(nodeId, parsed.data) });
  }));

  app.delete(`${NODES_ROUTE}/:id/satellite`, (req, res) => withBindings(res, async (bindings) => {
    const nodeId = nodeIdOf(req);
    const identity = textSchema.safeParse(req.query.identity).data ?? '';
    if (!nodeId || !identity) {
      res.status(400).json({ error: 'Name a machine and the project to stop keeping there', code: 'invalid_request' });
      return;
    }
    res.json({ satellite: await bindings.unbind(nodeId, identity) });
  }));
}
