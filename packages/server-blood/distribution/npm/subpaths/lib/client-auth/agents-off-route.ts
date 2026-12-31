import { z } from 'zod';
import type { registerAgentsOffRoute as Register } from '../../../contracts/lib/client-auth/agents-off-route.js';

const update = z.object({ agentsOff: z.boolean() });
export const registerAgentsOffRoute: typeof Register = (app, { express, runWithClientManagementAuth: authorize, remoteClientAuthRuntime: clients }) => {
  app.patch<unknown, { id: string }>('/api/client-auth/clients/:id', express.json({ limit: '8kb' }), (req, res, next) =>
    authorize(req, res, next, async context => {
      if (context.type === 'client') {
        const caller = context.client ?? (await clients.listClients()).find(item => item.id === context.clientId);
        if (caller?.clientKind !== 'desktop-local') return res.status(403).json({ error: 'Client tokens cannot change what a device may do' });
      }
      const { data } = update.safeParse(req.body);
      if (!data) return res.status(400).json({ error: 'agentsOff is true or false' });
      const client = await clients.setAgentsOff(req.params.id, data.agentsOff);
      if (client) return res.json({ client });
      return res.status(404).json({ error: 'No computer that uses this one as a machine has this id' });
    }));
};
