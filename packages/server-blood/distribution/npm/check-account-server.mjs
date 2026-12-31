import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const { startServerAccounts } = await load('account-keys/server');
const { createRelayKeyStore } = await load('relay/key-store');
const { createRedeemRateLimiter } = await load('client-auth/redeem-rate-limit');
const clock = Date.now;
try {
  let time = 101;
  Date.now = () => time;
  const { check, clear } = createRedeemRateLimiter();
  for (let i = 1; i <= 10; i++) assert.deepEqual(check('fixture'), { allowed: true, remaining: 10 - i, reset: 301 });
  assert.deepEqual(check('fixture'), { allowed: false, remaining: 0, reset: 301, retryAfter: 300 });
  time += 299999;
  assert.equal(check('fixture').retryAfter, 1);
  time++;
  assert.equal(check('fixture').remaining, 9);
  clear('fixture');
  assert.equal(check('fixture').remaining, 9);
} finally {
  Date.now = clock;
}
const output = [];
for (const enabled of [false, true]) {
  const dataDir = await fs.mkdtemp(path.join(tmpdir(), 'account-app-'));
  process.env.OPENCHAMBER_ACCOUNT_API_URL = enabled ? 'http://127.0.0.1:1' : '';
  process.env.OPENCHAMBER_DATA_DIR = dataDir;
  const app = express();
  const relayKeyStore = createRelayKeyStore({ fsPromises: fs, path, dataDir, readSettingsStrict: async () => ({}) });
  const events = [];
  const accounts = startServerAccounts({
    dataDir, relayKeyStore, crypto, appVersion: '1', broadcast: event => events.push(event.type), forgetSyncState: assert.fail,
  });
  const off = accounts.onSignedOut(assert.fail);
  assert.equal(off(), true);
  assert.equal(off(), false);
  accounts.registerRoutes(app);
  const http = app.listen(0, '127.0.0.1');
  try {
    await once(http, 'listening');
    const base = `http://127.0.0.1:${http.address().port}/api/openchamber-account/keys`;
    const response = await fetch(base);
    assert.equal(response.status, enabled ? 200 : 404);
    assert.deepEqual(accounts.account.credentials(), []);
    assert.deepEqual(accounts.keys.status(), []);
    if (enabled) {
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await response.json(), { accounts: [] });
      const refresh = await fetch(`${base}/refresh`, { method: 'POST' });
      assert.equal(refresh.status, 200);
      assert.deepEqual(await refresh.json(), { accounts: [] });
    } else await response.body?.cancel();
    output.push([enabled, response.status, Object.keys(accounts).sort(), events]);
  } finally {
    accounts.stop();
    await new Promise(resolve => http.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
}
console.log(JSON.stringify(output));
