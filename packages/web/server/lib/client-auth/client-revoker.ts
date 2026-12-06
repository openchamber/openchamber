import type { RemoteClient } from './contracts.js';
import { clientConnections } from './client-connections.js';

interface ClientRevokerDependencies {
  remoteClients: {
    listClients: () => Promise<RemoteClient[]>;
    revokeClient: (id: string, denyAccountAccess?: boolean) => Promise<{ revoked: boolean; client?: RemoteClient | undefined }>;
  };
  removeClientPushDevices?: ((clientIds: string[]) => Promise<void>) | undefined;
  reconcileRelay?: (() => Promise<void>) | undefined;
  closeClientConnections?: ((clientId: string) => number) | undefined;
}

interface AccountClientsRevocation {
  accountId: string;
  liveDeviceIds: readonly string[];
}

export const createClientRevoker = ({
  remoteClients,
  removeClientPushDevices = async () => {},
  reconcileRelay = async () => {},
  closeClientConnections = clientConnections.closeClient,
}: ClientRevokerDependencies) => {
  const revoke = async (ids: readonly string[], reason: string, denyAccountAccess?: boolean): Promise<RemoteClient[]> => {
    const revoked: RemoteClient[] = [];
    for (const id of ids) {
      const result = await remoteClients.revokeClient(id, denyAccountAccess);
      if (result.revoked && result.client) revoked.push(result.client);
    }
    if (revoked.length === 0) return revoked;
    const revokedIds = revoked.map((client) => client.id);
    for (const id of revokedIds) closeClientConnections(id);
    await removeClientPushDevices(revokedIds).catch((error) => {
      console.warn(`Failed to remove push registrations of a revoked client (${reason}):`, error instanceof Error ? error.message : error);
    });
    void reconcileRelay().catch(() => {});
    return revoked;
  };

  const revokeAccountClients = async ({ accountId, liveDeviceIds }: AccountClientsRevocation): Promise<string[]> => {
    if (!accountId) return [];
    const live = new Set(liveDeviceIds);
    const clients = await remoteClients.listClients();
    const ids = clients
      .filter((client) => client.accountId === accountId
        && !client.revokedAt
        && !(client.accountDeviceId && live.has(client.accountDeviceId)))
      .map((client) => client.id);
    const revoked = await revoke(ids, live.size > 0 ? 'account device removed' : 'account signed out');
    return revoked.map((client) => client.id);
  };

  const revokeAllAccountClients = (accountId: string) => revokeAccountClients({ accountId, liveDeviceIds: [] });

  const revokeUnprovenAccountClients = async (): Promise<string[]> => {
    const clients = await remoteClients.listClients();
    const ids = clients.filter((client) => client.authMethod === 'account-grant' && !client.proofDeviceId && !client.revokedAt).map((client) => client.id);
    const revoked = await revoke(ids, 'account client without a device proof');
    return revoked.map((client) => client.id);
  };

  const revokeRemovedMemberClients = async (accountId: string, liveDeviceIds: ReadonlySet<string>): Promise<string[]> => {
    const clients = await remoteClients.listClients();
    const ids = clients
      .filter((client) => client.accountId === accountId && !client.revokedAt && !(client.proofDeviceId && liveDeviceIds.has(client.proofDeviceId)))
      .map((client) => client.id);
    const revoked = await revoke(ids, 'device removed from the account keys');
    return revoked.map((client) => client.id);
  };

  const revokeAccountMachineClients = async (isAccountMachineClient: (client: RemoteClient) => Promise<boolean>): Promise<string[]> => {
    const clients = await remoteClients.listClients();
    const ids = (await Promise.all(clients.map(async (client) =>
      !client.revokedAt && await isAccountMachineClient(client) ? [client.id] : []))).flat();
    const revoked = await revoke(ids, 'other machines may no longer use this computer');
    return revoked.map((client) => client.id);
  };

  const closeAccountClientStreams = async (accountId: string) => {
    const clients = await remoteClients.listClients();
    for (const client of clients) {
      if (client.accountId === accountId) closeClientConnections(client.id);
    }
  };

  return { revoke, revokeAccountClients, revokeAllAccountClients, revokeUnprovenAccountClients, revokeRemovedMemberClients, revokeAccountMachineClients, closeAccountClientStreams };
};

export type ClientRevoker = ReturnType<typeof createClientRevoker>;
