import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mock } from 'node:test';
import { setImmediate } from 'node:timers/promises';

const root = resolve(process.argv[2], 'build/server/lib/openchamber-account');
const load = name => import(pathToFileURL(join(root, `${name}.js`)));
const { toMachineList } = await load('machine-list');
const { createAccountStore } = await load('store');
const { createOpenChamberAccountRuntime, AccountUnavailableError } = await load('runtime');
const { registerOpenChamberAccountRoutes } = await load('routes');

const key = { x: 'x', y: 'y' };
const devices = [{ id: 'm', kind: 'mobile', lastSeenAt: null }, { id: 'd', kind: 'desktop', lastSeenAt: 0 }];
const instances = [{
  deviceId: 'd', id: 'i', relayServerId: 'r', name: 'host', online: true,
  endpoints: { lanUrl: 'http://lan.test', relayRoute: { relayUrl: 'https://relay.test', hostEncPubJwk: key, sig: null } },
}];
const rows = toMachineList(instances, devices, 'd');
assert.equal(rows.length, 2);
assert.equal(rows[0].id, 'd');
assert(rows[0].current);
assert.equal(rows[0].routes[1].hostEncPubJwk, key);
assert.equal(rows[1].online, false);

const dataDir = await mkdtemp(join(tmpdir(), 'npm-profile-'));
const api = 'https://account.test';
const store = createAccountStore({ dataDir });
const events = [];
const calls = [];
const owner = { id: 'a', email: 'user@example.test' };
let enterprise = false;
let origin = null;
let sequence = 0;
const runtime = createOpenChamberAccountRuntime({
  dataDir, store, now: () => Date.now(), resolveApiUrl: () => origin, productionApiUrl: api, isEnterpriseMode: () => enterprise,
  watchPolicy: () => () => {}, device: { appVersion: '1', deviceName: 'host', platform: 'linux', kind: 'server' },
  serverInstallId: async () => 'fixture-id', broadcast: event => events.push(event),
  fetchImpl: async (url, init) => {
    const { pathname } = new URL(url);
    calls.push(pathname);
    assert.equal(new URL(url).origin, api);
    switch (pathname) {
      case '/v1/auth/device/start':
        return Response.json({
          deviceCode: 'oc_device_local', userCode: 'ABCD', verificationUri: `${api}/start`,
          expiresIn: 100, interval: 1,
        });
      case '/v1/auth/device/token':
        sequence++;
        return Response.json({ status: 'approved', token: `oc_app_${sequence}`, account: owner, device: { id: 'd' } });
      case '/v1/instances/heartbeat':
        return Response.json({ instance: { id: 'i' }, owner: { accountId: 'a', accessEpoch: 1 }, liveDeviceIds: ['d'] });
      case '/v1/devices/self':
        assert.equal(init.method, 'DELETE');
        return Response.json({});
      case '/v1/account':
        return Response.json({ account: owner });
      default: throw new Error(`Unexpected request: ${pathname}`);
    }
  },
});
try {
  assert.deepEqual(runtime.status(), { available: false, reason: 'not_launched' });
  origin = api;
  enterprise = true;
  await assert.rejects(runtime.startSignIn({ installId: null }), error =>
    error instanceof AccountUnavailableError && error.reason === 'enterprise_mode');
  const routes = new Map();
  const router = Object.fromEntries(['get', 'post', 'delete'].map(method =>
    [method, (path, ...handlers) => routes.set(`${method} ${path}`, handlers.at(-1))]));
  registerOpenChamberAccountRoutes(router, runtime, {}, () => false);
  assert.equal(routes.size, 9);
  const response = { status(code) { this.code = code; return this; }, json(value) { this.body = value; } };
  await routes.get('post /api/openchamber-account/sign-in')({ body: {} }, response);
  assert.equal(response.code, 403);
  assert.equal(response.body.code, 'enterprise_mode');
  assert.equal(calls.length, 0);
  enterprise = false;
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10000 });
  const settle = async () => { for (let i = 0; i < 3; i++) await setImmediate(); };
  for (let attempt = 1; attempt <= 2; attempt++) {
    const signIn = await runtime.startSignIn({ installId: null });
    assert.equal(signIn, runtime.status().signIn);
    mock.timers.tick(4999);
    assert.equal(sequence, attempt - 1);
    mock.timers.tick(1);
    await settle();
    assert.equal(sequence, attempt);
    assert.deepEqual(runtime.credentials(), [{ accountId: 'a', apiUrl: api, token: `oc_app_${attempt}`, deviceId: 'd' }]);
    assert.equal(runtime.status().accounts[0].signedInAt, 15000);
    assert.equal(runtime.lease().instanceId, 'i');
    assert(!JSON.stringify(events).includes('oc_app_'));
  }
  assert.equal(store.read().pendingRevocations.length, 1);
  await runtime.refresh();
  assert.deepEqual(store.read().pendingRevocations, []);
  const gone = [];
  runtime.onAccess(event => gone.push(event));
  assert.deepEqual(await runtime.signOut('a'), { revoked: true });
  assert.deepEqual(runtime.credentials(), []);
  assert.deepEqual(gone[0], { type: 'gone', accountId: 'a' });
  assert.deepEqual(store.read().pendingRevocations, []);
} finally {
  runtime.stop();
  mock.timers.reset();
  await rm(dataDir, { recursive: true, force: true });
}

const server = await load('server');
const clock = { at: 5 };
const cache = server.createNonceCache(() => clock.at);
assert(!cache('one', 'n'));
assert(cache('one', 'n'));
assert(!cache('two', 'n'));
clock.at += 600000;
assert(!cache('one', 'n'));
const pending = Promise.withResolvers();
const main = { accountId: 'a', token: 'fixture', client: { verifyGrant: () => pending.promise } };
let lease = { accountId: 'a', accessEpoch: 5 };
const account = () => ({ ownerApi: () => main, lease: () => lease });
const login = server.accountLoginFor(account, devices);
assert.equal(login.browsers, devices);
assert(login.isCurrent('a', 5));
assert(!login.isCurrent('a', 4));
const check = server.accountGrantVerifier(account, {})('fixture', null);
lease = null;
pending.resolve({ status: 'ok' });
assert.deepEqual(await check, { status: 'not_signed_in' });
console.log('Account routes, sign-in, replacement, revocation queue, machine ordering and lease races passed.');
