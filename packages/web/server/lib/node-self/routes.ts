import type { Application, Request, Response } from '../shared/http-contracts.js';
import { getBearerTokenFromRequest } from '../ui-auth/ui-auth.js';
import type { NodeStatus } from './status.js';
import type { NodeProject } from './projects.js';

export const NODE_SELF_ROUTE = '/api/openchamber/node';

export function registerNodeSelfRoutes(app: Application, { readStatus, readProjects, isActiveClientToken }: {
  readStatus: () => Promise<NodeStatus>;
  readProjects: () => Promise<NodeProject[]>;
  isActiveClientToken: (token: string, req: Request) => Promise<boolean>;
}) {
  const refusesBearer = async (req: Request, res: Response) => {
    const token = getBearerTokenFromRequest(req);
    if (!token || await isActiveClientToken(token, req)) return false;
    res.status(401).json({ error: 'This token is not valid here', code: 'token_refused' });
    return true;
  };

  app.get(`${NODE_SELF_ROUTE}/status`, async (req, res) => {
    if (await refusesBearer(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await readStatus());
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'The status could not be read' });
    }
  });

  app.get(`${NODE_SELF_ROUTE}/projects`, async (req, res) => {
    if (await refusesBearer(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ projects: await readProjects() });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'The projects could not be read' });
    }
  });
}
