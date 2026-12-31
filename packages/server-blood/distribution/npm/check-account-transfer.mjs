import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/${name}.js`);
const { createKeyringKeyAccess } = await load('dev-keys');
const { nodeCompression } = await load('compression');
const { createObjectCodec } = await load('object-codec');
const { SyncTransportError } = await load('contracts');
const { prepareOutgoing, batchCommits, tripsDeleteGuard, deleteSetToken } = await load('push');
const { highestSeen, pullRemote } = await load('remote');
const { writeRetired } = await load('retire');
const key = Buffer.alloc(32, 7).toString('base64url');
const incarnation = Buffer.alloc(16, 5).toString('base64url');
const deviceId = 'device-0000000001';
const codec = createObjectCodec(createKeyringKeyAccess('local', {
  generation: 1, keys: { 1: key }, keyspace: 'account:local', incarnation, idKey: key,
}), nodeCompression);
const adapter = { namespace: 'test', schemaVersion: 1, compress: false, pad: false };
const prior = { q: 2 };
assert.equal(highestSeen({ remote: prior, pendingRemote: { q: 2 } }), prior);
assert.equal(tripsDeleteGuard(11, 40), false);
assert.equal(tripsDeleteGuard(101, 1000), true);
assert.equal(deleteSetToken(['z', 'a']), deleteSetToken(['a', 'z']));
const commits = [];
const blobs = new Map();
let rows = [];
const transport = {
  async uploadBlob(namespace, envelope, digest) {
    assert.equal(namespace, 'test');
    assert.equal(createHash('sha256').update(envelope).digest('base64url'), digest);
    blobs.set(digest, envelope);
    return { blobId: digest };
  },
  async downloadBlob(id) { return blobs.get(id); },
  async overview() { return { namespaces: [{ namespace: 'test', version: 3 }] }; },
  async snapshot(ns, at, after) {
    assert.equal(at, 3);
    return after ? { items: rows.slice(1), nextAfter: null } : { items: rows.slice(0, 1), nextAfter: 'next' };
  },
  async pull(ns, cursor) {
    if (cursor === 0) throw new SyncTransportError('cursor_expired', 410, 'expired');
    return { items: [{ ...rows[0], version: 4 }], through: 4, version: 4 };
  },
  async commit(ns, commit) {
    assert.match(commit.commitId, /^[A-Za-z0-9_-]{24}$/);
    commits.push(commit);
    return { version: commit.baseVersion + 1 };
  },
};
const entries = [2, 20000, 5000001].map((length, i) => ({
  key: `k${i}`, item: { contentType: 'text/plain', meta: {}, body: new Uint8Array(length) }, t: 4, hash: null,
}));
const { prepared, skipped } = await prepareOutgoing(adapter, codec, transport, deviceId, entries, { k0: { remote: prior } });
assert.deepEqual(skipped, [{ key: 'k2', reason: 'too-large' }]);
assert.equal(prepared[0].q, 3);
assert.equal(blobs.size, 1);
const batches = batchCommits(Array(501).fill(prepared[0]));
assert.deepEqual(batches.map(batch => batch.length), [500, 1]);
assert.equal(batches[1][0], prepared[0]);
rows = prepared.map(entry => ({ ...entry.commit, version: 3 }));
const state = { cursor: 0, items: {}, cutover: null };
const outcome = await pullRemote(transport, codec, 'test', state, () => 1);
assert.equal(outcome.snapshotOids.size, 2);
assert.equal(outcome.objects.get('k0').record.version, 4);
assert.equal(outcome.objects.get('k1').envelope, prepared[1].envelope);
assert.equal(await writeRetired({
  adapter, codec, transport, deviceId, incarnation, generation: () => 1, retired: true, now: () => 5,
}), 4);
assert.deepEqual(commits[0].items.map(item => item.deleted), [true, true, false]);
rows = commits[0].items.map(entry => ({ ...entry, version: 3 }));
const retired = await pullRemote(transport, codec, 'test', state, () => 1);
assert.equal(retired.retired, true);
assert.equal(retired.objects.get('k1').retirement, true);
await assert.rejects(pullRemote({ pull: async () => ({ items: [], through: 0, version: 1 }) },
  codec, 'test', state, () => 1), /did not advance/);
console.log(JSON.stringify({ skipped, cursor: outcome.cursor, objects: [...outcome.objects.keys()], retired: retired.retired }));
