import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import * as fs from 'node:fs/promises';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib', `${name}.js`))
  : `@openchamber/web/server/lib/${name}.js`);
const { createDraftsAdapter } = await load('account-sync/adapters/drafts');
const { createSessionDraftsStore } = await load('session-drafts/routes');
const { jsonItem, fileItem } = await load('account-sync/adapters/support');
const dataDir = await fs.mkdtemp(path.join(tmpdir(), 'sync-drafts-'));
const gate = Promise.withResolvers();
try {
  const project = `path_${Buffer.from('/workspace').toString('base64url')}`;
  const store = createSessionDraftsStore({ fsPromises: fs, path, openchamberDataDir: dataDir,
    now: () => 10, onOpen: () => gate.promise });
  const adapter = createDraftsAdapter({
    dataDir, projectIdentityRuntime: { projectIds: () => [project], storageIdOf: () => 'scope' }, sessionDraftsStore: store,
  });
  const entry = { id: 'a', kind: 'data', filename: 'a.txt', mimeType: 'text/plain', size: 3, key: 'scope/d/att/a' };
  const manifest = { relativeDirectory: 'src', text: 'message', attachments: [entry], mentions: ['a.txt'],
    attachmentNotes: [], createdAt: 1, updatedAt: 2 };
  const op = { key: 'scope/d', scope: 'scope', type: 'put', expectedRevision: null, item: jsonItem(manifest) };
  const attachment = { ...op, key: entry.key, item: fileItem(new TextEncoder().encode('abc')) };
  const invalid = await adapter.apply([{ ...op, item: jsonItem({ ...manifest, relativeDirectory: '../outside' }) }]);
  assert.equal(invalid[0].result, 'rejected');
  const initial = await adapter.apply([attachment, op]);
  assert.deepEqual(initial.map(value => value.result), ['applied', 'deferred']);
  assert.equal(initial[1].reason, 'lazy');
  const opened = store.openDraft('d');
  assert.equal((await adapter.apply([attachment]))[0].result, 'applied');
  gate.resolve();
  await opened;
  assert.deepEqual((await adapter.read(op.key)).item, op.item);
  const read = await adapter.read(entry.key);
  assert.deepEqual(read.item, attachment.item);
  assert.equal((await adapter.apply([attachment]))[0].result, 'changed');
  const listing = await adapter.list();
  assert.deepEqual(listing.items.map(item => item.key), [op.key, entry.key]);
  const backup = path.join(dataDir, 'backup');
  await adapter.snapshot(backup);
  const saved = JSON.parse(await fs.readFile(path.join(backup, 'session-drafts.json'), 'utf8'));
  assert.equal(saved.drafts[0].directory, '/workspace/src');
  console.log(JSON.stringify({ invalid, initial, scopes: listing.scopes, revision: read.revision }));
} finally {
  gate.resolve();
  await fs.rm(dataDir, { recursive: true, force: true });
}
