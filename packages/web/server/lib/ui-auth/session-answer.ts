import type { ClientInput, CreatedClient, RemoteClient } from '../client-auth/contracts.js';
import { readServerIdentity, type GetServerId, type ServerIdentity } from '../server-frame/server-identity.js';

export interface SessionAnswerInput extends ClientInput {
  issueClientToken?: unknown;
  clientLabel?: unknown;
}

interface SessionAnswer extends ServerIdentity {
  authenticated: true;
  clientToken?: string;
  client?: RemoteClient;
}

interface SessionAnswerDependencies {
  clientAuthController: { createClient?: (input: ClientInput) => Promise<CreatedClient> } | null;
  getServerId: GetServerId;
}

export const createSessionAnswer = ({ clientAuthController, getServerId }: SessionAnswerDependencies) => (
  async (body: SessionAnswerInput | undefined, ttlMs: number, authMethod: 'password' | 'passkey'): Promise<SessionAnswer> => {
    if (body?.issueClientToken !== true || !clientAuthController?.createClient) return { authenticated: true };
    const created = await clientAuthController.createClient({
      fallbackLabel: body.clientLabel,
      expiresAt: new Date(Date.now() + ttlMs).toISOString(),
      clientKind: body.clientKind,
      dedupeKey: body.dedupeKey,
      authMethod,
      deviceName: body.deviceName,
      devicePlatform: body.devicePlatform,
      deviceModel: body.deviceModel,
      appVersion: body.appVersion,
    });
    if (!created?.token) return { authenticated: true };
    return { authenticated: true, clientToken: created.token, client: created.client, ...await readServerIdentity(getServerId) };
  }
);
