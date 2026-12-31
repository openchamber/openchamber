import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib/openchamber-account');
const load = name => import(pathToFileURL(join(root, `${name}.js`)));
const { accountDeviceInfo } = await load('device');
const { accountSchema, createAccountApiClient } = await load('api-client');
const { createAccountPush } = await load('push');
const { createHostEndpoints } = await load('host-endpoints');
const { createRelayWake } = await load('wake');
const { createMachineRuntime, ownerOf, LEASE_MS } = await load('machine');
const { createAccountStore, EMPTY_MACHINE } = await load('store');

const device = accountDeviceInfo({ hostname: '鳥.Local', platform: 'darwin', env: {}, appVersion: '1' });
assert.deepEqual(device, { deviceName: '鳥', platform: 'macos', kind: 'server', appVersion: '1' });
const baseUrl = 'https://account.test';
const token = 'oc_app_fixture';
const calls = [];
let response;
const client = createAccountApiClient({
  baseUrl, userAgent: 'local',
  fetchImpl: async (url, init) => {
    calls.push({ url, init });
    return response();
  },
});
const profile = accountSchema.parse({ id: 'a', email: 'fixture@example.test' });
response = () => Response.json({ account: profile });
assert.deepEqual(await client.getAccount(token), { status: 'ok', account: profile });
assert.equal(calls[0].url, `${baseUrl}/v1/account`);
assert.equal(calls[0].init.headers.get('Authorization'), `Bearer ${token}`);
assert.equal(calls[0].init.redirect, 'error');
assert(calls[0].init.signal instanceof AbortSignal);
response = () => Response.json({ error: 'bad_grant' }, { status: 401 });
assert.deepEqual(await client.verifyGrant(token, 'wrong'), { status: 'rejected', code: 'bad_grant', httpStatus: 401 });
assert.deepEqual(await client.listDevices(token), { status: 'revoked' });
response = () => Response.json({ error: 'auth_not_enabled' }, { status: 404 });
assert.deepEqual(await client.wakeInstance(token, 'one/two'), { status: 'not_enabled' });
assert(calls.at(-1).url.endsWith('one%2Ftwo/wake'));
response = () => Response.json({}, { status: 429 });
assert.deepEqual(await client.pollDevice('device'), { status: 'slow_down' });
response = () => Response.json({ status: 'approved', token, device: { id: 'd' }, account: profile });
assert.deepEqual(await client.pollDevice('device'), { status: 'approved', token, deviceId: 'd', account: profile });
response = () => Response.json({ grant: 'oc_grant_test' });
assert.deepEqual(await client.createGrant(token, 'instance'), { status: 'ok', grant: 'oc_grant_test', expiresIn: 120 });
response = () => Response.json({ version: 'v1', devices: [] });
const owner = { token, client, instanceId: 'i', pushDevicesVersion: 'v1' };
const push = createAccountPush(() => owner);
const first = await push.targets();
assert.equal(await push.targets(), first);
owner.instanceId = 'next';
assert.notEqual(await push.targets(), first);
assert.equal(await push.send([]), null);
response = () => { throw new Error('offline'); };
assert.deepEqual(await client.getAccount(token), { status: 'unreachable', detail: 'offline' });

const route = { relayUrl: 'https://relay.test' };
const endpoints = createHostEndpoints({
  lanUrls: () => ['file:///private', 'http://lan.test/path'],
  tunnelUrl: () => 'https://front.test/tunnel',
  publicOrigin: async () => 'https://front.test',
  localPort: () => 8123,
  relay: async () => ({ connected: true, route }),
  signLan: async url => url,
});
const addresses = await endpoints();
assert.equal(addresses.relayRoute, route);
assert.equal(addresses.lanSig, 'http://lan.test');
assert.equal(addresses.loginCallbacks.length, 4);
assert.equal(addresses.loginCallbacks[0], 'https://front.test/auth/account/callback');
const events = [];
const wake = createRelayWake({
  relay: { reconcile: async () => events.push('reconcile'), getStatus: async () => ({ connectedClients: 0 }) },
  onWake: () => events.push('wake'),
});
wake.open();
assert(wake.active());
wake.end();
wake.dispose();
wake.open();
assert.deepEqual(events, ['reconcile', 'wake', 'reconcile']);

const dataDir = await mkdtemp(join(tmpdir(), 'npm-machine-'));
try {
  let time = 20;
  const now = () => time;
  const store = createAccountStore({ dataDir, now });
  const account = {
    token, profile, apiUrl: baseUrl, accountId: 'a', deviceId: 'd', siteUrl: baseUrl, avatar: null,
    installId: null, signedInAt: 1, checkedAt: 2, machine: EMPTY_MACHINE,
  };
  assert.equal(ownerOf([{ ...account, signedInAt: 9 }, account], baseUrl), account);
  await writeFile(store.filePath, '{invalid');
  const file = { version: 1, accounts: [account], pendingRevocations: [] };
  assert.equal(store.update(() => file), file);
  assert.equal(await readFile(`${store.filePath}.unreadable-20`, 'utf8'), '{invalid');
  if (process.platform !== 'win32') assert.equal((await stat(store.filePath)).mode & 0o077, 0);
  const bytes = Buffer.from([255, 0, 4]);
  store.writeAvatar(account, bytes);
  const withAvatar = { ...account, avatar: { contentType: 'image/png' } };
  assert.deepEqual(store.readAvatar(withAvatar).bytes, bytes);
  store.removeAvatar(account);
  assert.equal(store.readAvatar(withAvatar), null);
  let beats = 0;
  response = () => {
    beats++;
    return Response.json({ instance: { id: 'i' }, owner: { accountId: 'a', accessEpoch: 5 }, liveDeviceIds: ['d'] });
  };
  const changes = [];
  const runtime = createMachineRuntime({
    now, device, store, activeApi: () => ({ apiUrl: baseUrl, client }),
    getRelayIdentity: async () => null,
    onReconcile: value => changes.push(value.accessEpoch),
    onChange: () => changes.push('changed'), onSettled: () => changes.push('done'),
    onOwnerRevoked: () => changes.push('revoked'),
  });
  runtime.setHostEndpoints(endpoints);
  assert.equal(runtime.lease(), null);
  const beat = runtime.beat();
  assert.equal(runtime.beat(), beat);
  await beat;
  assert.equal(beats, 2);
  assert.deepEqual(changes, [5, 'changed', 5, 'done']);
  time += LEASE_MS;
  assert.equal(runtime.lease().accessEpoch, 5);
  time++;
  assert.equal(runtime.lease(), null);
  runtime.stop();
} finally {
  await rm(dataDir, { recursive: true, force: true });
}
console.log('Account transport, response classification, callbacks, private store, heartbeat and lease expiry passed.');
