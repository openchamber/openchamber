import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/adapters', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/adapters/${name}.js`);
const records = await load('records');
const library = await load('library-store');
const { configSecretStaging } = await load('config-staging');
const { item, revision } = records.recordItem({ z: 2, a: 1 });
assert.equal(records.listedRecord('k', 'global', { a: 1, z: 2 }).fingerprint, revision);
const op = { key: 'k', type: 'put', expectedRevision: null, item };
const change = records.checkedChange(op, null, records.jsonObjectSchema);
assert.equal(change.result.revision, revision);
assert.deepEqual(change.next, { a: 1, z: 2 });
assert.equal(records.checkedChange(op, change.next, records.jsonObjectSchema).result.result, 'changed');
assert.equal(records.checkedChange({ ...op, item: { ...item, body: Buffer.from('{"z":2,"a":1}') } }, null, records.jsonObjectSchema).result.result, 'rejected');
assert.equal(records.checkedChange({ ...op, type: 'delete', expectedRevision: revision }, change.next, records.jsonObjectSchema).next, null);
const options = records.adapterOptions('private', true);
assert.equal(options.pad, true);
assert.equal(options.compress, false);
assert.deepEqual(options.available(), { ok: true });
const entries = new Map([['k', item]]);
assert.equal(library.readLibraryItem(entries, 'k').item, item);
const merged = library.mergeLibraryFields({ base: null, local: { item, t: 1, device: 'a' }, remote: {
  item: records.recordItem({ a: 1, name: 'local' }).item, t: 2, device: 'b',
} });
assert.equal(merged.type, 'merged');
const root = await fs.mkdtemp(path.join(tmpdir(), 'sync-records-'));
try {
  await library.snapshotLibrary(root, entries);
  assert.deepEqual(await fs.readFile(path.join(root, 'aw.bin')), Buffer.from(item.body));
  const file = path.join(root, 'staging');
  const staged = configSecretStaging(file, Buffer.alloc(32, 3));
  assert.deepEqual(staged.read(), {});
  const input = { field: 'local-fixture', gone: { deletion: '1' } };
  staged.save(input);
  assert.deepEqual(staged.read(), input);
  assert.equal((await fs.readFile(file, 'utf8')).includes('local-fixture'), false);
  assert.throws(() => configSecretStaging(file, Buffer.alloc(32, 2)).read(), /unavailable/);
  staged.save({});
  assert.deepEqual(staged.read(), {});
  console.log(JSON.stringify({ options, listing: library.globalListing(entries), merged: Buffer.from(merged.item.body).toString() }));
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
