import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { createAccountSyncServer } = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/server.js'))
  : '@openchamber/web/server/lib/account-sync/server.js');
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const dataDir = await mkdtemp(path.join(tmpdir(), 'sync-coordinator-'));
const app = express();
const events = [];
const ready = Promise.withResolvers();
let publish;
const apiUrl = 'http://127.0.0.1:9901';
const server = createAccountSyncServer({
  dataDir, env: { OPENCHAMBER_ACCOUNT_API_URL: apiUrl },
  readPolicy: () => ({ accountSync: true, accountSyncSecrets: false }),
  adapters(device) {
    assert.equal(device.stagingKey.length, 32);
    assert.equal(device.canUseSecrets(), false);
    return ['ssh-keys', 'sign-ins'].map(namespace => ({
      namespace, upload: { mode: 'idle', maxWaitMs: 30000 }, available: () => ({ ok: false, reason: 'policy' }),
      watch: () => () => events.push(`off:${namespace}`), release: () => events.push(`release:${namespace}`),
      machineBound: () => ['fixture'], missing: async () => ['test'],
    }));
  },
  isIdle: () => false, broadcast() {},
  logger: { info: ready.resolve, warn: message => ready.reject(new Error(message)) },
  keys: {
    onChannel: () => () => events.push('off:channel'),
    onKeys(listener) { publish = listener; return () => events.push('off:keys'); },
    syncCredential: () => ({ apiUrl, accountId: 'local', token: 'fixture' }),
  },
});
server.registerRoutes(app);
const http = app.listen(0, '127.0.0.1');
await once(http, 'listening');
try {
  const call = (path, method, data) => fetch(`http://127.0.0.1:${http.address().port}/api/openchamber-account/${path}`, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  });
  assert.equal((await call('sync/export', 'POST', {})).status, 409);
  await server.start();
  const keys = { deviceId: 'test', keyspace: 'acct:local', incarnation: 'fixture', initialKey: () => Buffer.alloc(32, 1) };
  publish('local', keys);
  await ready.promise;
  publish('local', keys);
  const state = await (await call('sync/status')).json();
  assert.equal(state.configured, true);
  assert.deepEqual(state.kinds['ssh-keys'], { enabled: false, secret: true });
  assert.equal(state.status.namespaces['sign-ins'].skipped.length, 1);
  assert.deepEqual(await (await call('sign-ins')).json(), { logins: ['test'] });
  assert.equal((await call('sync/retire', 'POST', { namespace: 'ssh-keys', retired: true })).status, 403);
  await call('sync/kinds', 'PUT', { 'sign-ins': false });
  assert.deepEqual(await (await call('sign-ins')).json(), { logins: [] });
  await server.forgetKeyspace('acct:local');
  assert.equal(server.status(), null);
  assert.deepEqual(events, ['off:ssh-keys', 'off:sign-ins', 'release:ssh-keys', 'release:sign-ins']);
  await server.stop();
  console.log(JSON.stringify({ kinds: state.kinds, events }));
} finally {
  http.close();
  http.closeAllConnections();
  if (server.status()) await server.stop();
  await rm(dataDir, { recursive: true, force: true });
}
