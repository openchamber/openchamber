import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/adapters', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/adapters/${name}.js`);
const { createExtensionsAdapter } = await load('extensions');
const { jsonItem } = await load('support');
const dataDir = await mkdtemp(path.join(tmpdir(), 'sync-extensions-'));
try {
  const adapter = createExtensionsAdapter({ dataDir });
  const digest = '0'.repeat(64);
  const key = `zip_${digest}`;
  const remove = { type: 'delete', key, scope: 'global', expectedRevision: null };
  const put = { ...remove, type: 'put', item: jsonItem({
    id: 'check', source: { type: 'zip', digest, archive: 'AA==' }, disabled: true, approval: null,
  }) };
  const before = await adapter.list();
  assert.deepEqual(before.items, []);
  await assert.rejects(adapter.read(key), /Extension source disappeared/);
  const results = await adapter.apply([
    { ...remove, key: 'bad' }, put, { ...put, item: { ...put.item, meta: { extra: true } } },
    { ...remove, expectedRevision: 'stale' }, remove,
  ]);
  assert.deepEqual(results.map(row => row.result), ['rejected', 'rejected', 'rejected', 'changed', 'applied']);
  const merged = adapter.merge({
    base: jsonItem({ a: 0, b: 0 }),
    local: { item: jsonItem({ a: 1, b: 0 }), t: 1, device: 'a' },
    remote: { item: jsonItem({ a: 0, b: 1 }), t: 2, device: 'b' },
  });
  assert.deepEqual(merged.item, jsonItem({ a: 1, b: 1 }));
  assert.deepEqual(await adapter.list(), before);
  console.log(JSON.stringify({ before, results }));
} finally {
  await rm(dataDir, { recursive: true, force: true });
}
