import { z } from 'zod';

import type { Application, ExpressFactory } from '../shared/http-contracts.js';
import type { registerAuthAndAccessRoutes } from '../server-frame/core-routes.js';
import type { createRemoteClientAuthRuntime } from './remote-clients.js';

const bodySchema = z.object({ agentsOff: z.boolean() });

export const registerAgentsOffRoute = (app: Application, { express, runWithClientManagementAuth, remoteClientAuthRuntime }: {
  express: ExpressFactory;
  runWithClientManagementAuth: ReturnType<typeof registerAuthAndAccessRoutes>['runWithClientManagementAuth'];
  remoteClientAuthRuntime: Pick<ReturnType<typeof createRemoteClientAuthRuntime>, 'listClients' | 'setAgentsOff'>;
}) => {
  app.patch<unknown, { id: string }>('/api/client-auth/clients/:id', express.json({ limit: '8kb' }), (req, res, next) => runWithClientManagementAuth(req, res, next, async (context) => {
    if (context.type === 'client') {
      const client = context.client ?? (await remoteClientAuthRuntime.listClients()).find((entry) => entry.id === context.clientId);
      if (client?.clientKind !== 'desktop-local') return res.status(403).json({ error: 'Client tokens cannot change what a device may do' });
    }
    const body = bodySchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'agentsOff is true or false' });
    const client = await remoteClientAuthRuntime.setAgentsOff(req.params.id, body.data.agentsOff);
    if (!client) return res.status(404).json({ error: 'No computer that uses this one as a machine has this id' });
    return res.json({ client });
  }));
};
