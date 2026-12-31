import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { createRemoteClientAuthRuntime } = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/client-auth/remote-clients.js'))
  : '@openchamber/web/server/lib/client-auth/remote-clients.js');
const root = await fsPromises.mkdtemp(path.join(tmpdir(), 'remote-account-'));
const storePath = path.join(root, 'clients.json');
try {
  let allowed = true;
  const runtime = createRemoteClientAuthRuntime({ fsPromises, path, crypto, storePath, accountAccessHolds: () => allowed });
  const events = [];
  const off = runtime.subscribeRevoked(id => events.push(id));
  const identity = { accountId: 'owner', proofDeviceId: 'proof', authMethod: 'account-grant', clientKind: 'desktop', dedupeKey: 'work' };
  const original = await runtime.createClient({ ...identity, label: '  My desktop  ' });
  assert.equal(original.client.label, 'My desktop');
  assert.equal('tokenHash' in original.client, false);
  assert.equal((await fsPromises.readFile(storePath, 'utf8')).includes(original.token), false);
  allowed = false;
  assert.equal(await runtime.isClientUsable(original.client.id), false);
  assert.equal(await runtime.authenticateBearerToken(original.token), null);
  allowed = true;
  assert.equal((await runtime.authenticateBearerToken(original.token)).client.lastTransport, 'direct');
  const hub = { clientKind: 'hub', authMethod: 'account-grant', dedupeKey: 'hub:client-test-00001', issuedBy: original.client.id };
  const child = await runtime.createClient(hub);
  assert.equal((await runtime.setAgentsOff(child.client.id, true)).agentsOff, true);
  assert.deepEqual(await runtime.hubsWithAgentsOff(), ['client-test-00001']);
  const next = await runtime.createClient(identity);
  assert.equal(next.client.label, 'My desktop');
  assert.deepEqual(next.replacedClientIds, [original.client.id]);
  assert.deepEqual(events, [child.client.id]);
  assert.equal(await runtime.isClientUsable(child.client.id), false);
  assert.equal((await runtime.purgeRevokedClients()).purged, 1);
  const replacement = await runtime.createClient({ ...hub, issuedBy: next.client.id });
  await runtime.revokeClient(replacement.client.id, true);
  assert.equal(await runtime.isClientUsable(next.client.id), true);
  await assert.rejects(runtime.createClient({ ...hub, issuedBy: next.client.id }), { code: 'account_access_revoked' });
  await runtime.revokeClient(next.client.id, true);
  assert.equal((await runtime.purgeRevokedClients()).purged, 0);
  await assert.rejects(runtime.createClient(identity), { code: 'account_access_revoked' });
  off();
  const state = (await runtime.listClients(true)).map(entry => [entry.label, entry.clientKind, entry.usable, entry.agentsOff]);
  console.log(JSON.stringify({ state, notifications: events.length, fields: Object.keys(original.client) }));
} finally {
  await fsPromises.rm(root, { force: true, recursive: true });
}
