import { binding } from '../../native.js';
import { isAccountMachineIdentity } from '../../client-status.js';
import { clientConnections } from './client-connections.js';
import type { RemoteClient } from '../../../contracts/lib/client-auth/contracts.js';
import type { createClientRevoker as Factory, ClientRevoker } from '../../../contracts/lib/client-auth/client-revoker.js';

type Selection = 'machine' | 'unproven' | 'members' | 'devices' | 'streams';
const select = binding<(clients: RemoteClient[], mode: Selection, machine: typeof isAccountMachineIdentity,
  account?: string, live?: ReadonlySet<string>) => string[]>('account.revokeIds');
export const createClientRevoker: typeof Factory = ({
  remoteClients, removeClientPushDevices = async () => undefined, reconcileRelay = async () => undefined,
  closeClientConnections = clientConnections.closeClient,
}) => {
  const revoke: ClientRevoker['revoke'] = async (ids, reason, deny) => {
    const removed: RemoteClient[] = [];
    for (const id of ids) {
      const { revoked, client } = await remoteClients.revokeClient(id, deny);
      if (revoked && client) removed.push(client);
    }
    if (removed.length) {
      const keys = removed.map(client => client.id);
      for (const key of keys) closeClientConnections(key);
      await removeClientPushDevices(keys).catch(error => {
        console.warn(`Failed to remove push registrations of a revoked client (${reason}):`, error instanceof Error ? error.message : error);
      });
      void reconcileRelay().catch(() => undefined);
    }
    return removed;
  };
  const selected = async (mode: Selection, account?: string, live?: ReadonlySet<string>) =>
    select(await remoteClients.listClients(), mode, isAccountMachineIdentity, account, live);
  const remove = async (mode: Selection, reason: string, account?: string, live?: ReadonlySet<string>) =>
    (await revoke(await selected(mode, account, live), reason)).map(client => client.id);
  const revokeAccountClients: ClientRevoker['revokeAccountClients'] = async ({ accountId, liveDeviceIds }) =>
    accountId ? remove('devices', liveDeviceIds.length ? 'account device removed' : 'account signed out', accountId, new Set(liveDeviceIds)) : [];
  return {
    revoke, revokeAccountClients,
    revokeAllAccountClients: accountId => revokeAccountClients({ accountId, liveDeviceIds: [] }),
    revokeUnprovenAccountClients: () => remove('unproven', 'account client without a device proof'),
    revokeRemovedMemberClients: (account, live) => remove('members', 'device removed from the account keys', account, live),
    revokeAccountMachineClients: () => remove('machine', 'other machines may no longer use this computer'),
    async closeAccountClientStreams(account) {
      for (const key of await selected('streams', account)) closeClientConnections(key);
    },
  };
};
