import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications', `${name}.js`))
  : `@openchamber/web/server/lib/notifications/${name}.js`);
const delivery = await load('account-push-delivery');
const relay = await load('apns-relay-post');
assert.deepEqual(delivery.parseAccountDeviceIds(['a', 'b', 'a']), ['a', 'b']);
assert.deepEqual(delivery.parseAccountDeviceIds(Array(9).fill('a')), []);
const sealPublicJwk = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'jwk' });
const devices = Array.from({ length: 51 }, (_, i) => ({ deviceId: `d${i}`, sealPublicJwk }));
const found = { instanceId: 'i', devices };
const sends = [];
const clears = [];
const api = delivery.createAccountPushDelivery({
  targets: async () => found,
  async send(notes) {
    sends.push([notes.length, notes[0].collapseId, notes[0].badge]);
    return { results: notes.map(({ deviceId }) => ({ deviceId, ok: deviceId !== 'd47' })) };
  },
  async clear({ tags, deviceIds, badge }) {
    clears.push([tags.length, deviceIds.length, badge]);
    return { results: [] };
  },
});
assert.equal(await api.targets(), found);
const sent = await api.send(found, { title: 'test' }, { tag: 'local-tag-😀', badge: 5.2 });
assert.equal(sent.size, 50);
assert.equal(sent.has('d47'), false);
assert.deepEqual(sends.map(row => row[0]), [50, 1]);
await api.clear(found, [...Array.from({ length: 21 }, (_, i) => `t${i}@10`), 't0@12'], -1);
assert.deepEqual(clears.map(row => row.slice(0, 2)), [[20, 50], [20, 1], [1, 50], [1, 1]]);
assert.equal(relay.describeRelayError({ cause: { code: 'EAI_AGAIN' }, message: 'down' }), 'down (EAI_AGAIN)');
const server = createServer(async (req, res) => {
  const body = [];
  for await (const chunk of req) body.push(chunk);
  res.end(Buffer.concat(body));
});
server.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/push`;
  const response = await relay.postToRelay(url, '{"a":1}', 'test');
  assert.equal(await response.text(), '{"a":1}');
  await assert.rejects(relay.postToRelay(url, '', 'test', { deadlineAt: 0 }), /deadline passed/);
  await new Promise(resolve => server.close(resolve));
  await assert.rejects(relay.postToRelay(url, '', 'test', { deadlineAt: Date.now() + 2000 }), error => error.cause?.code === 'ECONNREFUSED');
} finally {
  if (server.listening) await new Promise(resolve => server.close(resolve));
}
console.log(JSON.stringify({ sends, clears }));
