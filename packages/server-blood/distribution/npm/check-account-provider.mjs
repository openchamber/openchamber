import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const api = await load('notifications/extension-channels');
const store = await load('notifications/channel-accounts');
const guests = await load('guests/service');
const callback = await load('guests/host-callback');
const persist = await load('guests/persist');
const { createOutboundHandles } = await load('source-control/outbound-handles');
const root = await mkdtemp(join(tmpdir(), 'notification-provider-'));
const persistPath = persist.extensionsPersistPath(root);
const guest = {
  id: 'notice', name: 'Notice', enabled: true, packageRoot: root, capabilityGrants: ['service'],
  service: { entry: 'index.mjs', runtime: 'host', provides: ['notifications'] },
  notifications: {
    label: 'Notice', instances: { kind: 'fixed', origin: 'https://notice.example.test' },
    token: { header: 'authorization', scheme: 'bearer', scopes: [] },
  },
};
const entry = `
import { createServer } from 'node:http';
import { appendFile } from 'node:fs/promises';
createServer(async (req, res) => {
  if (req.url === '/health') return res.end();
  if (req.url !== '/notifications') return res.writeHead(404).end();
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString();
  const { method, session, input } = JSON.parse(raw);
  if (!session.handle || raw.includes('local-fixture-value')) return res.writeHead(400).end();
  await appendFile(new URL('received', import.meta.url), JSON.stringify([method, input.notification]) + '\\n');
  const data = method === 'auth.probe' ? { supported: true }
    : method === 'auth.verify' ? { account: { id: '1', login: 'sample' } }
    : { delivered: true };
  res.end(JSON.stringify({ ok: true, data }));
}).listen(Number(process.env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');`;
try {
  await writeFile(join(root, 'index.mjs'), entry);
  await persist.writeExtensionStore(persistPath, { paths: [] });
  guests.beginGuestServiceHostWithDeferredSweep({ registryDir: join(root, 'registry'), readSettings: async () => ({}) })(new AbortController().signal);
  const accounts = store.createNotificationChannelAccounts({ persistPath: store.notificationChannelsPersistPath(root) });
  const warnings = [];
  let visible = false;
  const channels = api.createExtensionNotificationChannels({
    listGuests: async () => [guest], accounts, persistPath, handles: createOutboundHandles(),
    proxyServiceRequest: guests.proxyGuestServiceRequest, isAnyUiVisible: () => visible, warn: (...args) => warnings.push(args),
  });
  assert.equal(api.normalizeChannelInstance('http://127.0.0.1:123/'), 'http://127.0.0.1:123');
  assert.equal(api.normalizeChannelInstance('http://notice.example.test/'), null);
  assert.equal(api.isNotificationChannelGuest({ ...guest, capabilityGrants: [] }), false);
  await channels.reconcile();
  const [{ providerId }] = await channels.list();
  await channels.connect({ providerId, token: 'local-fixture-value' });
  assert.ok(guests.readServicePid(guest.id) > 0);
  const notification = { kind: 'ready', title: 'Result', body: 'Local body', directory: '/repo', sessionName: 'Local session' };
  visible = true;
  await channels.deliver({ notification, requireHidden: true });
  visible = false;
  await channels.deliver({ notification, requireHidden: true });
  process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
  await channels.deliver({ notification, requireHidden: false });
  delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
  assert.deepEqual(warnings, []);
  const received = (await readFile(join(root, 'received'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(received.map(([method]) => method), ['auth.probe', 'auth.verify', 'notify', 'notify']);
  assert.deepEqual(received[2][1], notification);
  assert.equal(received[3][1].body, '');
  assert.equal(received[3][1].directory, null);
  assert.equal(received[3][1].sessionName, null);
  guest.enabled = false;
  await channels.deactivated({ guestId: guest.id, removed: true });
  assert.deepEqual(await channels.list(), []);
  assert.equal(await accounts.read(providerId), null);
  console.log(JSON.stringify({ providerId, received }));
} finally {
  delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
  await guests.stopAllGuestServices();
  await callback.stopHostCallbackListener();
  await rm(root, { force: true, recursive: true });
}
