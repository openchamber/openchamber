import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const knowledge = await load('account-sync/adapters/knowledge-support');
const { createMagicPromptsAdapter } = await load('account-sync/adapters/magic-prompts');
const { createMagicPromptRuntime } = await load('magic-prompts/runtime');
const { jsonItem } = await load('account-sync/adapters/support');
const listing = { items: [], scopes: [] };
const values = [{ id: 'todo', fingerprint: 'r' }, { id: 'bound', machineBound: true }, null];
await knowledge.listedScope(listing, 'global', async () => values, value => value);
await knowledge.listedScope(listing, 'unreachable', async () => { throw new Error('test'); }, assert.fail);
assert.equal(listing.items.length, 1);
assert.equal(listing.skipped[0].reason, 'machine-bound');
assert.deepEqual(listing.scopes.map(item => item.complete), [false, false]);
const dataDir = await fs.mkdtemp(path.join(tmpdir(), 'sync-knowledge-'));
try {
  const runtime = createMagicPromptRuntime({ fsPromises: fs, path, filePath: path.join(dataDir, 'prompts.json') });
  const adapter = createMagicPromptsAdapter({ dataDir, magicPromptRuntime: runtime });
  const item = jsonItem({ 'test.visible': 'example' });
  const op = { key: 'overrides', type: 'put', item, scope: 'global', expectedRevision: null };
  const applied = await adapter.apply([op, op, { ...op, scope: 'invalid' }]);
  assert.deepEqual(applied.map(result => result.result), ['applied', 'changed', 'rejected']);
  assert.equal((await adapter.read('overrides')).revision, applied[0].revision);
  assert.equal(knowledge.entryResult(op, 'applied').revision, knowledge.revision(item));
  assert.equal(knowledge.entryResult(op, 'missing-dependency').result, 'deferred');
  await knowledge.snapshotItems(adapter, path.join(dataDir, 'backup'));
  assert.equal((await fs.readdir(path.join(dataDir, 'backup'))).length, 1);
  console.log(JSON.stringify({ listing, applied }));
} finally {
  await fs.rm(dataDir, { recursive: true, force: true });
}
