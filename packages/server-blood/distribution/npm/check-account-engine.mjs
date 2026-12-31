import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/${name}.js`);
const { createSyncEngine } = await load('engine');
const { createKeyringKeyAccess } = await load('dev-keys');
const { nodeCompression } = await load('compression');
const { SyncTransportError } = await load('contracts');
const root = await mkdtemp(path.join(tmpdir(), 'sync-engine-'));
const material = Buffer.alloc(32, 4).toString('base64url');
const keyring = { generation: 1, keys: { 1: material }, keyspace: 'local:engine', idKey: material, incarnation: Buffer.alloc(16, 2).toString('base64url') };
const log = [];
const history = [];
let conflict = true;
let revision = 0;
const transport = {
  async pull(name, cursor) {
    return { items: history.filter(row => row.version > cursor), through: revision, version: revision };
  },
  async commit(name, commit) {
    if (conflict) { conflict = false; throw new SyncTransportError('version_conflict', 409, 'changed'); }
    assert.equal(commit.baseVersion, revision);
    revision++;
    for (const row of commit.items) history.push({ ...row, version: revision });
    return { version: revision };
  },
};
function device(id, files) {
  const adapter = {
    namespace: 'notes', schemaVersion: 1, compress: false, pad: false, keepBase: 'body', available: () => ({ ok: true }),
    scopeOf: () => 'main',
    list: async () => ({ scopes: [{ id: 'main', complete: true }], items: [...files].map(([key, fingerprint]) => ({ key, fingerprint, scope: 'main' })) }),
    read: async key => ({ item: { contentType: 'text/plain', body: Buffer.from(files.get(key)), meta: {} }, revision: files.get(key) }),
    apply: async ops => ops.map(op => {
      if (op.expectedRevision !== (files.get(op.key) ?? null)) return { key: op.key, result: 'changed' };
      if (op.type === 'delete') files.delete(op.key);
      else files.set(op.key, Buffer.from(op.item.body).toString());
      return { key: op.key, result: 'applied', revision: files.get(op.key) ?? null };
    }),
  };
  return createSyncEngine({
    dataDir: path.join(root, id), keys: createKeyringKeyAccess(id, keyring), transport, compression: nodeCompression,
    adapters: [adapter, { ...adapter, namespace: 'secrets' }], policy: () => ({ accountSync: true, accountSyncSecrets: false }),
    kindEnabled: () => true, sleep: async () => {}, checkpoint: point => log.push(point),
  });
}
try {
  const local = new Map(Array.from({ length: 16 }, (_, i) => [`note-${i}`, `value-${i}`]));
  const copy = new Map();
  const source = device('device-0000000001', local);
  const peer = device('device-0000000002', copy);
  await Promise.all([source.syncAll(), source.drain()]);
  assert.equal(source.status().namespaces.secrets.state, 'blocked-by-policy');
  assert.equal(source.status().namespaces.notes.state, 'idle', JSON.stringify(source.status()));
  await peer.syncNamespace('notes', 'pull-only');
  assert.deepEqual(copy, local, JSON.stringify(peer.status()));
  local.clear();
  await source.syncAll();
  const decision = source.status().namespaces.notes;
  assert.equal(decision.state, 'needs-confirmation', JSON.stringify(decision));
  assert.equal(decision.pendingDeletes.keys.length, 16);
  await source.confirmDeletes('notes', decision.pendingDeletes.token);
  await source.syncAll();
  await peer.syncAll();
  assert.equal(copy.size, 0);
  assert.equal(revision, 2);
  assert.equal(await peer.resolveConflict('notes', 'absent', 'none'), false);
  console.log(JSON.stringify({ revision, log }));
} finally {
  await rm(root, { recursive: true, force: true });
}
