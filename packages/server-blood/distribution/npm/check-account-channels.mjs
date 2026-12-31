import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications', `${name}.js`))
  : `@openchamber/web/server/lib/notifications/${name}.js`);
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const { createNotificationChannelAccounts, notificationChannelsPersistPath } = await load('channel-accounts');
const { registerNotificationChannelRoutes } = await load('channel-routes');
const root = await fs.mkdtemp(path.join(tmpdir(), 'notification-channels-'));
const persistPath = notificationChannelsPersistPath(root);
const store = createNotificationChannelAccounts({ persistPath, now: () => 10 });
const app = express();
const account = { id: 'alice', name: 'Example', login: null };
registerNotificationChannelRoutes(app, { channels: {
  list: store.list,
  async connect({ providerId, token, instance }) {
    if (providerId === 'err') throw Object.assign(new Error('unavailable'), { status: 503 });
    return store.set(providerId, { token, instance, account });
  },
  async disconnect({ providerId }) { return { removed: await store.remove(providerId) }; },
} });
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const endpoint = `http://127.0.0.1:${server.address().port}/api/notifications/channels`;
  const connect = id => fetch(`${endpoint}/${id}/account`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'fixture', instance: 'local' }),
  });
  assert.ok(Object.isFrozen(store));
  assert.equal(await store.read('local'), null);
  const old = store.beginConnect('local');
  const current = store.beginConnect('local');
  const input = { account, token: 'local-test', instance: 'local' };
  const results = await Promise.all([store.set('local', input, old), store.set('local', input, current)]);
  assert.equal(results[0], null);
  assert.deepEqual(results[1], await store.publicView('local'));
  const previous = await store.read('local');
  const response = await (await connect('local')).json();
  assert.equal(Object.hasOwn(response.channel.account, 'token'), false);
  assert.equal(await store.markInvalid('local', 'stale', previous), false);
  assert.equal(await store.markInvalid('local'), true);
  assert.equal((await fs.stat(persistPath)).mode & 0o777, 0o600);
  const list = await (await fetch(endpoint)).json();
  assert.equal(list.channels.local.account.status, 'invalid');
  assert.equal(Object.hasOwn(list.channels.local.account, 'token'), false);
  assert.equal((await connect('err')).status, 503);
  assert.deepEqual(await (await fetch(`${endpoint}/local/account`, { method: 'DELETE' })).json(), { removed: true });
  await fs.writeFile(persistPath, '{');
  await assert.rejects(store.list(), { code: 'INVALID_NOTIFICATION_CHANNELS_STORE' });
  console.log(JSON.stringify(list));
} finally {
  await new Promise(resolve => server.close(resolve));
  await fs.rm(root, { recursive: true, force: true });
}
