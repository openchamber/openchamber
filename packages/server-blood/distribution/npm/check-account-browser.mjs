import assert from 'node:assert/strict';
import * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications', `${name}.js`))
  : `@openchamber/web/server/lib/notifications/${name}.js`);
const { createPushRuntime } = await load('push-runtime');
const { sessionKeyFor } = await load('session-key');
const dir = await fsPromises.mkdtemp(path.join(tmpdir(), 'web-push-'));
const file = path.join(dir, 'subscriptions.json');
const events = [];
let settings = { publicOrigin: 'https://site.test' };
const push = createPushRuntime({
  fsPromises, path, PUSH_SUBSCRIPTIONS_FILE_PATH: file,
  readSettingsFromDiskMigrated: async () => settings,
  updateSettingsFromDisk: async update => (settings = update(settings)),
  loadWebPush: async () => ({
    generateVAPIDKeys: () => ({ publicKey: 'fixture', privateKey: 'fixture' }),
    setVapidDetails: subject => events.push(subject),
    async sendNotification({ endpoint }) {
      events.push(endpoint);
      if (endpoint === 'gone') throw Object.assign(new Error('gone'), { statusCode: 410 });
    },
  }),
});
const add = (session, endpoint, platform) => push.addOrUpdatePushSubscription(session, { endpoint, p256dh: 'fixture', auth: 'fixture' }, '', platform);
try {
  await add('first', 'phone', 'ios');
  await Promise.all([add('first', 'phone'), add('second', 'phone', 'ios'), add('first', 'gone', 'desktop')]);
  push.updateUiVisibility('first', true, 'ios');
  assert.equal(push.isAnyInteractiveClientVisible(), false);
  assert.equal(await push.sendPushToAllUiSessions({}, { requireNoSse: true }), true);
  assert.deepEqual(events, ['https://site.test', 'phone']);
  push.updateUiVisibility('second', false, 'desktop', 'desk', true);
  assert.equal(push.isAnyInteractiveClientVisible(true), true);
  assert.equal(await push.sendPushToAllUiSessions({}, { requireNoSse: true, suppressMobilePushWhileDesktopActive: true }), false);
  await push.sendPushToAllUiSessions({});
  const rows = async () => JSON.parse(await fsPromises.readFile(file, 'utf8')).subscriptionsBySession;
  assert.equal((await rows())[sessionKeyFor('first')].length, 1);
  assert.equal((await fsPromises.stat(file)).mode & 0o777, 0o600);
  await push.removePushDevicesOfSessions([sessionKeyFor('first')], new Set([sessionKeyFor('second')]));
  assert.deepEqual(Object.keys(await rows()), [sessionKeyFor('second')]);
  for (let n = 0; n < 32; n++) push.updateUiVisibility('first', false, 'desktop', String(n));
  assert.equal(push.isUiVisible('first'), false);
  await push.removePushSubscription('second', 'phone');
  assert.deepEqual(await rows(), {});
  console.log(JSON.stringify(events));
} finally {
  await fsPromises.rm(dir, { recursive: true, force: true });
}
