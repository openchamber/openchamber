import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
const { registerNotificationRoutes } = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications/routes.js'))
  : '@openchamber/web/server/lib/notifications/routes.js');
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const app = express();
app.use(express.json());
const clients = new Set();
const events = [];
registerNotificationRoutes(app, {
  getUiSessionTokenFromRequest: () => 'fixture', getUiNotificationClients: () => clients,
  ensurePushInitialized: async () => events.push('init'), ensureGlobalWatcherStarted: async () => events.push('watch'),
  getSessionStateSnapshot: () => ({ a: 'busy', b: 'idle' }), isSessionStatusComplete: () => true,
  isRemoteSession: id => id === 'b', remoteOriginOf: id => id === 'b' ? 'machine' : undefined,
  writeSseEvent: (res, payload) => { assert.ok(clients.has(res)); res.write(`data: ${payload.type}\n\n`); },
  isLocalOnlyPushRequest: async () => true, updateSettingsFromDisk: async update => events.push(update({}).publicOrigin),
  setPushInitialized: value => events.push(value), addOrUpdatePushSubscription: async (_, subscription) => events.push(subscription),
  clearSessionPushNotifications: async (...args) => events.push(args),
});
app.get('/api/sessions/status', (_req, res) => res.json({ forwarded: true }));
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const base = `http://127.0.0.1:${server.address().port}/api/`;
  const call = async (path, body) => (await fetch(base + path, body && {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })).json();
  assert.deepEqual((await call('sessions/status?machines=machine')).sessions, { b: 'idle' });
  assert.equal((await call('sessions/status?directory=/nodes/machine/test')).forwarded, true);
  assert.equal((await call('push/apns-token', { token: 'test' })).localOnly, true);
  assert.equal((await call('push/subscribe', { endpoint: ' url ', keys: { p256dh: ' k ', auth: ' a ' }, origin: 'https://site.test' })).ok, true);
  await call('sessions/a/view', {});
  await call('sessions/a/message-sent', {});
  const stream = await fetch(`${base}notifications/stream`);
  const reader = stream.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /notification-stream-ready/);
  await reader.cancel();
  for (let i = 0; i < 50 && clients.size; i++) await sleep(10);
  assert.equal(clients.size, 0);
  console.log(JSON.stringify(events));
} finally {
  server.close();
  server.closeAllConnections();
}
