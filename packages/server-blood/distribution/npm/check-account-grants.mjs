import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/client-auth', `${name}.js`))
  : `@openchamber/web/server/lib/client-auth/${name}.js`);
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const { registerAccountGrantRoutes } = await load('account-grant-routes');
const { createAccountGrantRedeemer } = await load('account-grant');
const { createRedeemRateLimiter } = await load('redeem-rate-limit');
const { registerAgentsOffRoute } = await load('agents-off-route');
const { registerHubExchangeRoute } = await load('hub-exchange-route');
const app = express();
const grant = 'oc_grant_local';
const result = { client: { id: 'local' }, token: 'fixture', replacedClientIds: ['old'] };
const log = [];
const deps = {
  express, requestIp: () => 'local', requestOrigin: () => null, getServerLabel: () => 'local',
  readBody: req => req.body, rateLimiter: createRedeemRateLimiter(),
  accountHubsAllowed: () => false,
  async verifyAccountGrant(value, proof) {
    assert.equal(value, grant);
    assert.equal(proof, null);
    return { status: 'ok', account: { id: 'a' }, device: { id: 'd', kind: 'desktop', name: ' host ' }, access: 'owner' };
  },
  async createClient(fields) { log.push(fields); return result; },
  async removeClientPushDevices(ids) { assert.equal(ids, result.replacedClientIds); log.push('removed'); },
  async reconcileRelay() { log.push('relay'); },
};
const redeem = createAccountGrantRedeemer(deps);
assert.deepEqual(await redeem({ grant, clientKind: 'hub' }), { status: 'machine_access_off' });
assert.deepEqual(await redeem({ grant, dedupeKey: 'hub:fixture' }), { status: 'invalid_grant' });
assert.equal((await redeem({ grant, clientKind: ' mobile ' })).created, result);
assert.equal(log[0].clientKind, 'mobile');
assert.equal(log[0].dedupeKey, 'account:a:d');
assert.equal(log[0].fallbackLabel, 'host');
const refusal = { status: 'refused', code: 'bad_proof' };
assert.equal(await createAccountGrantRedeemer({ ...deps, verifyAccountGrant: async () => refusal })({ grant }), refusal);
process.env.OPENCHAMBER_ACCOUNT_API_URL = 'http://127.0.0.1:1';
registerAccountGrantRoutes(app, deps);
const caller = { id: 'device', clientKind: 'mobile', expiresAt: 123, authMethod: 'account-grant' };
const context = { type: 'client', clientId: caller.id };
const management = {
  express,
  refusesClientKind: () => false,
  uiAuthController: { async resolveAuthContext() { return context; } },
  runWithClientManagementAuth: (_req, _res, _next, run) => run(context),
  remoteClientAuthRuntime: {
    async listClients() { return [caller]; },
    async createClient(fields) { return fields; },
    async setAgentsOff(id, agentsOff) { return { id, agentsOff }; },
  },
};
registerAgentsOffRoute(app, management);
registerHubExchangeRoute(app, management);
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api/client-auth/account-grant/redeem`;
  const post = async body => {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return [response.status, response.headers.get('x-ratelimit-remaining'), await response.json()];
  };
  assert.equal((await post({}))[0], 400);
  const [status, remaining, body] = await post({ grant });
  assert.equal(status, 200);
  assert.equal(remaining, '8');
  assert.equal(body.clientToken, result.token);
  assert.deepEqual(log.slice(-2), ['removed', 'relay']);
  for (let i = 0; i < 10; i++) assert.equal((await post({}))[0], 400);
  assert.equal((await post({}))[0], 429);
  const manage = async (method, endpoint, payload) => {
    const response = await fetch(new URL(`/api/client-auth/clients/${endpoint}`, url), {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    return [response.status, await response.json()];
  };
  const exchange = () => manage('POST', 'hub-exchange', { hubServerId: 'client-test-00001' });
  const update = () => manage('PATCH', 'local', { agentsOff: true });
  assert.equal((await update())[0], 403);
  const [created, child] = await exchange();
  assert.equal(created, 201);
  assert.equal(child.issuedBy, caller.id);
  assert.equal(child.expiresAt, caller.expiresAt);
  caller.clientKind = 'hub';
  assert.equal((await exchange())[0], 403);
  caller.clientKind = 'desktop-local';
  assert.deepEqual(await update(), [200, { client: { id: 'local', agentsOff: true } }]);
  const [, local] = await exchange();
  assert.equal(local.issuedBy, null);
  assert.equal(local.expiresAt, null);
  assert.equal(local.authMethod, 'desktop');
  console.log(JSON.stringify(log));
} finally {
  await new Promise(resolve => server.close(resolve));
}
