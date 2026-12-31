import { isActiveClient } from '../../client-status.js';
import { clientSessionKeyFor, sessionKeyFor } from './session-key.js';
import type { createClientPushAccess as Factory } from '../../../contracts/lib/notifications/client-push-access.js';
import type { RemoteClient } from '../../../contracts/lib/client-auth/contracts.js';

const keyOf = (client: RemoteClient) => clientSessionKeyFor(client.id);
export const createClientPushAccess: typeof Factory = ({
  listClients, removeDevicesOfSessions, authenticateBearerClient, isClientUsable = async () => true,
}) => ({
  async invalidSessionKeys() {
    const clients = await listClients();
    const denied = await Promise.all(clients.map(async client =>
      !isActiveClient(client) || client.localOnly === true || !await isClientUsable(client.id)));
    return new Set(clients.filter((_, index) => denied[index]).map(keyOf));
  },
  async isLocalOnlyRequest(request, token) {
    const bearer = await authenticateBearerClient(request);
    if (bearer) return bearer.localOnly === true;
    const key = sessionKeyFor(token);
    return (await listClients()).some(client => client.localOnly === true && isActiveClient(client) && keyOf(client) === key);
  },
  async removeDevicesOfClients(ids) {
    const keep = new Set((await listClients()).filter(client => isActiveClient(client)).map(keyOf));
    const keys = ids.map(clientSessionKeyFor);
    await Promise.all(removeDevicesOfSessions.map(remove => remove(keys, keep)));
  },
  async accountDeviceIdsBySession() {
    const result = new Map<string, string>();
    for (const client of await listClients()) {
      if (isActiveClient(client) && client.accountDeviceId) result.set(keyOf(client), client.accountDeviceId);
    }
    return result;
  },
});
