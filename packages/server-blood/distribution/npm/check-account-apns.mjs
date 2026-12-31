import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fsPromises from 'node:fs/promises';
import * as http2 from 'node:http2';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const { createApnsRuntime } = await load('notifications/apns-runtime');
const { createRelayKeyStore } = await load('relay/key-store');
const dataDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'apns-'));
const events = [];
const service = http2.createServer();
const relay = createServer(async (req, res) => {
  const raw = [];
  for await (const chunk of req) raw.push(chunk);
  const data = JSON.parse(Buffer.concat(raw));
  assert.ok(data.sig && data.publicKeyJwk.x);
  events.push([req.url, data.env, data.tags?.length, data.tokens?.length]);
  res.end(JSON.stringify({ results: [{ ok: true }] }));
});
const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
service.on('stream', async (stream, headers) => {
  const raw = [];
  for await (const chunk of stream) raw.push(chunk);
  const body = JSON.parse(Buffer.concat(raw));
  const [header, claims, signature] = headers.authorization.slice(7).split('.');
  assert.ok(crypto.verify('sha256', Buffer.from(`${header}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
  const dead = headers[':path'].endsWith('/obsolete');
  events.push([headers[':path'], headers['apns-push-type'], headers['apns-priority'], body.aps.badge, body.clear]);
  stream.respond({ ':status': dead ? 410 : 200 });
  stream.end();
});
for (const server of [service, relay]) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
}
const old = { ...process.env };
try {
  process.env.OPENCHAMBER_PUSH_RELAY_URL = `http://127.0.0.1:${relay.address().port}/send`;
  const runtime = createApnsRuntime({
    fsPromises, path, crypto, APNS_TOKENS_FILE_PATH: path.join(dataDir, 'devices.json'),
    relayKeyStore: createRelayKeyStore({ fsPromises, path, dataDir, readSettingsStrict: async () => ({}), removeLegacySettings: async () => {} }),
    readSettingsFromDiskMigrated: async () => ({ apnsConfig: { keyId: 'fixture', teamId: 'test', p8: privateKey.export({ format: 'pem', type: 'pkcs8' }) } }),
    http2: { connect(host) {
      events.push(host);
      return http2.connect(`http://127.0.0.1:${service.address().port}`);
    } },
  });
  await runtime.addOrUpdateApnsToken('session', 'fixture', '', 'ios', 'sandbox');
  assert.equal(await runtime.sendApnsToAllUiSessions({ title: 'alert' }), true);
  await runtime.clearApnsNotifications({ tags: Array.from({ length: 21 }, (_, i) => String(i)) });
  process.env.OPENCHAMBER_PUSH_RELAY_DISABLED = 'true';
  await runtime.addOrUpdateApnsToken('second', 'obsolete');
  assert.equal(await runtime.sendApnsToAllUiSessions({ title: 'title', body: 'test', badge: 3.9 }), true);
  await runtime.clearApnsNotifications({ tags: ['read'] });
  assert.equal(events.filter(item => item[0] === '/3/device/obsolete').length, 1);
  assert.deepEqual(events.filter(item => item[0] === '/clear').map(item => item[2]), [20, 1]);
  delete process.env.OPENCHAMBER_PUSH_RELAY_DISABLED;
  await runtime.removeApnsToken('session', 'fixture');
  assert.equal(events.at(-1)[0], '/unregister-token');
  console.log(JSON.stringify(events));
} finally {
  process.env = old;
  relay.close();
  relay.closeAllConnections();
  service.close();
  await fsPromises.rm(dataDir, { recursive: true, force: true });
}
