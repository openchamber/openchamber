import { readServerIdentity } from '../server-frame/server-identity.js';
import type * as API from '../../../contracts/lib/ui-auth/session-answer.js';
export type { SessionAnswerInput } from '../../../contracts/lib/ui-auth/session-answer.js';

export const createSessionAnswer: typeof API.createSessionAnswer = ({ clientAuthController, getServerId }) => async (body, ttlMs, authMethod) => {
  if (body?.issueClientToken !== true || !clientAuthController?.createClient) return { authenticated: true };
  const { clientLabel: fallbackLabel, clientKind, dedupeKey, deviceName, devicePlatform, deviceModel, appVersion } = body;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  const created = await clientAuthController.createClient({
    fallbackLabel, expiresAt, clientKind, dedupeKey, authMethod, deviceName, devicePlatform, deviceModel, appVersion,
  });
  if (!created?.token) return { authenticated: true };
  return { authenticated: true, clientToken: created.token, client: created.client, ...await readServerIdentity(getServerId) };
};
