import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications', `${name}.js`))
  : `@openchamber/web/server/lib/notifications/${name}.js`);
const keys = await load('session-key');
const push = await load('push-seal');
const { createTriggerSource } = await load('trigger-source');
const id = keys.clientSessionKeyFor('a');
const first = {};
const second = {};
const migrated = keys.withHashedSessionKeys({ 'client:a': [first], [id]: [second] });
assert.equal(migrated.changed, true);
assert.equal(migrated.bySession[id][0], first);
assert.equal(migrated.bySession[id][1], second);
const unchanged = keys.withHashedSessionKeys(migrated.bySession);
assert.equal(unchanged.changed, false);
assert.equal(unchanged.bySession[id], migrated.bySession[id]);
const key = Buffer.alloc(32, 4).toString('base64');
const content = { title: 'Вітаю', body: 'body', sessionId: 'session' };
assert.equal(push.parsePushKey(` ${key} `), key);
assert.equal(push.parsePushKey(key.slice(1)), null);
const legacy = push.openPushContent(key, push.sealPushContent(key, content));
assert.deepEqual(legacy, { title: content.title, body: content.body });
const ecdh = createECDH('prime256v1');
const point = ecdh.generateKeys();
const recipientPublicJwk = { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') };
const sealed = push.sealPushContentV2({ content, recipientPublicJwk, instanceId: 'server', deviceId: 'device' });
assert.ok(sealed.startsWith('v2.'));
const bytes = Buffer.from(sealed.slice(3), 'base64');
const derived = hkdfSync('sha256', ecdh.computeSecret(bytes.subarray(0, 65)), Buffer.alloc(0), 'openchamber-push-v2', 32);
const decipher = createDecipheriv('aes-256-gcm', Buffer.from(derived), bytes.subarray(65, 77));
decipher.setAuthTag(bytes.subarray(-16));
decipher.setAAD(Buffer.from('server.device'));
const opened = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(77, -16)), decipher.final()]).toString());
assert.deepEqual(opened, content);
const remote = async () => 'remote';
const { sourceFor, hostSource } = createTriggerSource({
  openRemoteFetch: id => id === 'node:1' ? remote : null,
  nameRemoteProject: async (id, dir) => id + dir,
});
assert.equal(sourceFor(null), hostSource);
assert.equal(sourceFor('node:1').fetchImpl, remote);
assert.equal(await sourceFor('node:1').projectNameOf('/test'), 'node:1/test');
await assert.rejects(sourceFor('local').fetchImpl('/'), /isolated spaces are off/);
console.log(JSON.stringify({ id, legacy, opened }));
