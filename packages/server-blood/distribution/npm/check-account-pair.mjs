import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import * as fsPromises from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/client-auth', `${name}.js`))
  : `@openchamber/web/server/lib/client-auth/${name}.js`);
const { createClientPairingRuntime } = await load('pairing');
const { createRedeemRateLimiter } = await load('redeem-rate-limit');
const { registerPairingRedemptionRoute } = await load('pairing-redemption-route');
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const app = express();
const root = await fsPromises.mkdtemp(path.join(tmpdir(), 'pair-account-'));
const storePath = path.join(root, 'sessions.json');
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const calls = [];
  const runtime = createClientPairingRuntime({
    fsPromises, path, crypto, storePath, refusesClientKind: kind => kind === 'hub',
    remoteClientAuthRuntime: { async createClient(input) {
      calls.push([input.label, input.fallbackLabel, input.clientKind, input.usesRelay]);
      return { client: { id: 'new' }, token: 'test', replacedClientIds: ['old'] };
    } },
  });
  await assert.rejects(runtime.createPairingSession({ allowedClientKinds: ['hub'] }), { statusCode: 403 });
  const { pairing } = await runtime.createPairingSession({ label: '  Test  ', usesRelay: true, allowedClientKinds: [' mobile ', 'mobile', 'hub', 1] });
  assert.deepEqual(pairing.allowedClientKinds, ['mobile']);
  assert.equal((await fsPromises.readFile(storePath, 'utf8')).includes(pairing.secret), false);
  assert.equal(await runtime.hasActiveRelaySession(), true);
  assert.equal('secretHash' in (await runtime.listPendingSessions())[0], false);
  registerPairingRedemptionRoute(app, {
    express, clientPairingRuntime: runtime, rateLimiter: createRedeemRateLimiter(),
    requestIp: () => 'loopback', readBody: req => req.body, requestOrigin: () => 'origin',
    removeClientPushDevices: async ids => { calls.push(ids); }, reconcileRelay: async () => { calls.push('relay'); },
    getServerId: async () => ' host ', getServerLabel: () => 'machine',
  });
  const send = () => fetch(`http://127.0.0.1:${server.address().port}/api/client-auth/pairing/redeem`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pairingId: pairing.id, secret: pairing.secret, deviceName: 'phone' }),
  });
  const replies = await Promise.all([send(), send()]);
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 400]);
  const good = replies.find(r => r.ok);
  assert.equal(good.headers.get('cache-control'), 'no-store');
  const body = await good.json();
  assert.equal(body.serverId, 'host');
  assert.equal(body.server.fingerprint, pairing.fingerprint);
  assert.deepEqual(calls, [['Test', 'phone', 'mobile', true], ['old'], 'relay']);
  assert.equal(await runtime.hasActiveRelaySession(), false);
  const next = await runtime.createPairingSession();
  assert.equal(next.pairing.label, 'Pair new device');
  assert.equal((await runtime.cancelPairingSession(next.pairing.id)).cancelled, true);
  assert.deepEqual(await runtime.listPendingSessions(), []);
  console.log(JSON.stringify({ calls, kinds: next.pairing.allowedClientKinds }));
} finally {
  server.close();
  await fsPromises.rm(root, { force: true, recursive: true });
}
