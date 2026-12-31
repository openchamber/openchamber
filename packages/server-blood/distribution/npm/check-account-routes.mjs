import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { registerAccountKeysRoutes } from '@openchamber/web/server/lib/account-keys/routes.js';
import { createAccountKeysRuntime } from '@openchamber/web/server/vendor/account-core/index.js';

const express = createRequire(resolve(process.argv[2] ?? '.', 'package.json'))('express');
const app = express();
const runtime = createAccountKeysRuntime({
  credentials: () => [],
  timers: { every: () => () => {}, after: assert.fail },
  broadcast() {},
  openChannel: assert.fail,
  storeFor: assert.fail,
  forgetAccount: assert.fail,
  fetchImpl: assert.fail,
});
registerAccountKeysRoutes(app, runtime);
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  runtime.start();
  const base = `http://127.0.0.1:${server.address().port}/api/openchamber-account`;
  const request = async (method, path, status, expected, body) => {
    const response = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(response.status, status, `${method} ${path}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), expected);
  };
  await request('GET', '/keys', 200, { accounts: [] });
  await request('POST', '/keys/refresh', 200, { accounts: [] });
  const path = '/accounts/local/keys';
  const missing = { error: 'This account is not signed in here', code: 'unknown_account' };
  await request('GET', `${path}/draft`, 404, missing);
  await request('DELETE', `${path}/draft`, 404, missing);
  await request('POST', `${path}/restore`, 400, { error: 'Paste the recovery kit code', code: 'bad-kit' }, {});
  await request('POST', `${path}/restore`, 404, missing, { kit: 'fixture' });
  await request('POST', `${path}/enrolments/device/match/confirm`, 400,
    { error: 'Pick the code shown on the new device', code: 'bad-code' }, { code: '12345' });
  await request('POST', `${path}/enrolments/device/match/confirm`, 404, missing, { code: '123456' });
} finally {
  runtime.stop();
  await new Promise(resolveClose => server.close(resolveClose));
}
