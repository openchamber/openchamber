import { z } from 'zod';
import { binding } from '../../native.js';
import { HUB_CLIENT_KIND, resolveClientCreation } from './hub-clients.js';
import type { registerHubExchangeRoute as Register } from '../../../contracts/lib/client-auth/hub-exchange-route.js';
import type { ClientInput, RemoteClient } from '../../../contracts/lib/client-auth/contracts.js';

type Creation = Extract<ReturnType<typeof resolveClientCreation>, { ok: true }>;
const exchange = binding<(caller: RemoteClient, creation: Creation, label?: string) => ClientInput>('account.hubExchange');
const request = z.object({ hubServerId: z.string().optional(), label: z.string().optional() });
export const registerHubExchangeRoute: typeof Register = (app, { express, uiAuthController, remoteClientAuthRuntime: clients, refusesClientKind }) => {
  app.post('/api/client-auth/clients/hub-exchange', express.json({ limit: '8kb' }), async (req, res, next) => {
    try {
      const context = await uiAuthController?.resolveAuthContext?.(req, res, { allowClientAuth: true, allowUrlToken: false });
      const caller = context?.type === 'client'
        ? context.client ?? (await clients.listClients()).find(item => item.id === context.clientId)
        : null;
      if (!caller) return res.status(401).json({ error: 'A paired device token is required' });
      if (caller.clientKind === HUB_CLIENT_KIND) return res.status(403).json({ error: 'A hub token cannot be exchanged' });
      const { data } = request.safeParse(req.body);
      const creation = resolveClientCreation({ clientKind: HUB_CLIENT_KIND, hubServerId: data?.hubServerId }, refusesClientKind);
      if (!creation.ok) return res.status(creation.status).json(creation.answer);
      const result = await clients.createClient(exchange(caller, creation, data?.label));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(201).json(result);
    } catch (error) {
      if (!(error instanceof Error && 'statusCode' in error && error.statusCode === 403)) return next(error);
      if ('code' in error && error.code === 'account_access_revoked') return res.status(403).json({ error: error.message, code: error.code });
      return res.status(403).json({
        error: 'Another device of yours already connected this computer as a machine there',
        code: 'hub_held_by_another_device',
      });
    }
  });
};
