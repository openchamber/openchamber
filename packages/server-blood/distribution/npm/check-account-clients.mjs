import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const { createClientRevoker } = await load('client-auth/client-revoker');
const { createClientPushAccess } = await load('notifications/client-push-access');
const { createPairingTransports } = await load('client-auth/pairing-transports');
const { clientSessionKeyFor } = await load('notifications/session-key');
const clients = [
  { id: 'a', accountId: 'owner', accountDeviceId: 'old', proofDeviceId: 'active', authMethod: 'account-grant', clientKind: 'hub' },
  { id: 'b', accountId: 'owner', accountDeviceId: 'active', proofDeviceId: 'old', localOnly: true },
  { id: 'c', accountId: 'owner', revokedAt: '2021-01-01' },
  { id: 'd', accountId: 'another', authMethod: 'account-grant', expiresAt: '2020-01-01' },
];
const listClients = async () => clients;
const log = [];
const revoker = createClientRevoker({
  remoteClients: { listClients, async revokeClient(id) { return { revoked: true, client: clients.find(c => c.id === id) }; } },
  closeClientConnections(id) { log.push(id); },
  async removeClientPushDevices(ids) { log.push(ids); },
  async reconcileRelay() { log.push('relay'); },
});
assert.deepEqual(await revoker.revokeAccountClients({ accountId: 'owner', liveDeviceIds: ['active'] }), ['a']);
assert.deepEqual(await revoker.revokeRemovedMemberClients('owner', new Set(['active'])), ['b']);
assert.deepEqual(await revoker.revokeUnprovenAccountClients(), ['d']);
assert.deepEqual(await revoker.revokeAccountMachineClients(), ['a', 'd']);
await revoker.closeAccountClientStreams('owner');
assert.deepEqual(log.slice(-3), ['a', 'b', 'c']);
let keep;
const access = createClientPushAccess({
  listClients, authenticateBearerClient: async req => req.client,
  removeDevicesOfSessions: [
    async (_, keys) => { keep = keys; },
    async (ids, keys) => { assert.equal(keys, keep); assert.deepEqual(ids, [clientSessionKeyFor('c')]); },
  ],
});
assert.deepEqual(await access.invalidSessionKeys(), new Set(['b', 'c', 'd'].map(clientSessionKeyFor)));
assert.equal(await access.isLocalOnlyRequest({}, 'client:b'), true);
assert.equal(await access.isLocalOnlyRequest({ client: clients[0] }, 'client:b'), false);
await access.removeDevicesOfClients(['c']);
assert.deepEqual(keep, new Set(['a', 'b'].map(clientSessionKeyFor)));
const transports = createPairingTransports('0.0.0.0', () => 5050, () => true);
const resolved = transports.resolvePairingTransports({ socket: { localAddress: '::ffff:192.0.2.1' } });
assert.deepEqual(resolved, { local: 'http://127.0.0.1:5050', lan: 'http://192.0.2.1:5050', relayAvailable: false });
console.log(JSON.stringify({ log, resolved, devices: [...await access.accountDeviceIdsBySession()] }));
