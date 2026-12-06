import { z } from 'zod';

import type { Application, ExpressFactory } from '../shared/http-contracts.js';
import type { createUiAuth } from '../ui-auth/ui-auth.js';
import { HUB_CLIENT_KIND, resolveClientCreation } from './hub-clients.js';
import type { createRemoteClientAuthRuntime } from './remote-clients.js';

const bodySchema = z.object({ hubServerId: z.string().optional(), label: z.string().optional() });

export const registerHubExchangeRoute = (app: Application, { express, uiAuthController, remoteClientAuthRuntime, refusesClientKind }: {
  express: ExpressFactory;
  uiAuthController: Pick<ReturnType<typeof createUiAuth>, 'resolveAuthContext'> | null;
  remoteClientAuthRuntime: Pick<ReturnType<typeof createRemoteClientAuthRuntime>, 'createClient' | 'listClients'>;
  refusesClientKind: (kind: string) => boolean;
}) => {
  app.post('/api/client-auth/clients/hub-exchange', express.json({ limit: '8kb' }), async (req, res, next) => {
    try {
      const context = await uiAuthController?.resolveAuthContext?.(req, res, { allowClientAuth: true, allowUrlToken: false });
      const client = context?.type === 'client'
        ? context.client ?? (await remoteClientAuthRuntime.listClients()).find((entry) => entry.id === context.clientId) ?? null
        : null;
      if (!client) return res.status(401).json({ error: 'A paired device token is required' });
      if (client.clientKind === HUB_CLIENT_KIND) return res.status(403).json({ error: 'A hub token cannot be exchanged' });
      const body = bodySchema.safeParse(req.body).data;
      const creation = resolveClientCreation({ clientKind: HUB_CLIENT_KIND, hubServerId: body?.hubServerId }, refusesClientKind);
      if (!creation.ok) return res.status(creation.status).json(creation.answer);
      const owner = client.clientKind === 'desktop-local';
      const result = await remoteClientAuthRuntime.createClient({
        label: body?.label,
        clientKind: creation.clientKind,
        dedupeKey: creation.dedupeKey,
        issuedBy: owner ? null : client.id,
        expiresAt: owner ? null : client.expiresAt,
        authMethod: owner ? 'desktop' : client.authMethod,
      });
      res.setHeader('Cache-Control', 'no-store');
      return res.status(201).json(result);
    } catch (error) {
      if (error instanceof Error && 'statusCode' in error && error.statusCode === 403) {
        if ('code' in error && error.code === 'account_access_revoked') {
          return res.status(403).json({ error: error.message, code: error.code });
        }
        return res.status(403).json({ error: 'Another device of yours already connected this computer as a machine there', code: 'hub_held_by_another_device' });
      }
      return next(error);
    }
  });
};
