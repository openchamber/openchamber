import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const load = name => import(process.argv[2]
  ? pathToFileURL(resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const { WebSocketServer } = createRequire(resolve(process.argv[3], 'package.json'))('ws');
const { createSyncChannel } = await load('account-sync/channel');
const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
await once(server, 'listening');
let connections = 0;
const received = Promise.withResolvers();
const channel = createSyncChannel({
  url: `ws://127.0.0.1:${server.address().port}`, token: async () => 'fixture',
  onOpen() { connections++; }, onMessage: received.resolve,
});
const timeout = setTimeout(() => received.reject(new Error('Missing channel event')), 5000);
try {
  const connected = once(server, 'connection');
  channel.start();
  channel.start();
  const [socket, request] = await connected;
  assert.equal(request.headers.authorization, 'Bearer fixture');
  socket.send('invalid');
  socket.send('{"t":"sync"}');
  socket.send('{"t":"keys"}');
  assert.deepEqual(await received.promise, { t: 'keys' });
  assert.equal(connections, 1);
} finally {
  clearTimeout(timeout);
  channel.stop();
  for (const socket of server.clients) socket.terminate();
  await new Promise(resolve => server.close(resolve));
}

const { hashItem, encodeStoredItem, decodeStoredItem } = await load('account-sync/item-codec');
const { createKeyringKeyAccess } = await load('account-sync/dev-keys');
const { nodeCompression } = await load('account-sync/compression');
const { createObjectCodec, UnknownGenerationError, KeyRefreshError } = await load('account-sync/object-codec');
const key = Buffer.alloc(32, 7).toString('base64url');
const config = { generation: 1, keys: { 1: key }, keyspace: 'account:local', incarnation: Buffer.alloc(16, 5).toString('base64url'), idKey: key };
let reloads = 0;
const keyring = createKeyringKeyAccess('local', config, () => {
  reloads++;
  return { ...config, generation: 2, keys: { ...config.keys, 2: key } };
});
await assert.rejects(keyring.dataKey('test', 2), /No key/);
await keyring.refresh();
assert.equal(reloads, 1);
assert.equal(keyring.currentGeneration(), 2);
const item = { meta: { z: 'д', a: 2 }, contentType: 'text/plain', body: new Uint8Array([0, 55, 255]) };
const sender = createObjectCodec(keyring, nodeCompression);
const sealed = await sender.seal('test', {
  header: { k: 'x', s: 1, q: 1, t: 1, d: 'device-0000000001', del: false, ct: item.contentType, m: item.meta },
  body: item.body, compress: true, pad: false,
});
const opened = await sender.open('test', sealed.oid, sealed.envelope);
assert.equal(opened.derivedOid, sealed.oid);
assert.equal(opened.digest, sealed.digest);
assert.deepEqual(opened.item, item);
const old = createObjectCodec(createKeyringKeyAccess('old', config), nodeCompression);
await assert.rejects(old.open('test', sealed.oid, sealed.envelope), UnknownGenerationError);
const failure = new Error('refresh');
const offline = createObjectCodec(createKeyringKeyAccess('offline', config, () => { throw failure; }), nodeCompression);
await assert.rejects(offline.open('test', sealed.oid, sealed.envelope), error => error instanceof KeyRefreshError && error.cause === failure);
const packed = encodeStoredItem(item);
assert.deepEqual(decodeStoredItem(packed), item);
assert.throws(() => decodeStoredItem(new Uint8Array([0])));
const { reconcileItem } = await load('account-sync/reconcile');
const remote = { key: 'id', record: { t: 4, device: 'b' }, item, schemaVersion: 1 };
const local = { hash: 'changed', t: 4 };
const base = { ...item, meta: {} };
const decisions = [];
for (const state of [undefined, { baseHash: 'base' }, { baseHash: 'changed' }, { baseHash: 'base', status: 'conflict' }]) {
  for (const source of [null, remote, { ...remote, retirement: true }, { ...remote, schemaVersion: 2 }, { ...remote, item: null }]) {
    for (const firstSyncChoice of [null, 'account', 'local']) {
      for (const hash of [null, 'changed', 'same']) {
        const reads = [];
        const input = {
          state, firstSyncChoice, local: { ...local, hash }, remote: source, remoteHash: 'same', deviceId: 'a',
          adapter: { schemaVersion: 1 },
          async readLocal() { assert.equal(this, input); reads.push('local'); return item; },
          async readBase() { assert.equal(this, input); reads.push('base'); return base; },
        };
        const result = await reconcileItem(input);
        if (result.type === 'apply') assert.equal(result.item, source.item);
        decisions.push([result, reads]);
      }
    }
  }
}
const merged = await reconcileItem({
  deviceId: 'a', local, remote, remoteHash: 'other', state: { baseHash: 'base' },
  readLocal: async () => item, readBase: async () => base,
  adapter: { schemaVersion: 1, merge(input) {
    assert.equal(input.local.item, item);
    assert.equal(input.remote.item, item);
    assert.equal(input.base, base);
    return { type: 'merged', item: base };
  } },
});
assert.equal(merged.item, base);
assert.equal(merged.then, 'dirty');
console.log(JSON.stringify({ cases: decisions.length, decisions: createHash('sha256').update(JSON.stringify(decisions)).digest('hex'),
  hash: hashItem(key, item), bytes: Buffer.from(packed).toString('base64url') }));
