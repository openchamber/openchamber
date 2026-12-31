import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const web = path.resolve(process.argv[2]);
const express = createRequire(path.resolve(process.argv[3] ?? web, 'package.json'))('express');
const api = await import(pathToFileURL(path.join(web, 'build/server/lib/session-drafts/routes.js')));
const root = await fs.mkdtemp(path.join(tmpdir(), 'draft-test-'));
const opened = Promise.withResolvers();
const store = api.createSessionDraftsStore({
  fsPromises: fs, path, openchamberDataDir: root, now: () => 10,
  onOpen: () => opened.promise, readTargetResolver: async () => () => 'new',
});
const changes = [];
store.subscribe(origin => changes.push(origin));
const app = express();
api.registerSessionDraftRoutes(app, { store });
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}/api/session-drafts`;
try {
  const first = store.openDraft('one');
  assert.equal(first, store.openDraft('one'));
  assert(store.isOpen('one'));
  opened.resolve();
  await first;
  assert(!store.isOpen('one'));
  const put = dataUrl => fetch(`${url}/one`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ directory: '/repo', text: 'message', targetFolderId: 'old', attachments: [
      { id: 'a', size: 0, filename: 'file.txt', mimeType: 'text/plain', dataUrl },
    ] }),
  });
  assert.equal((await put('data:text/plain,bad')).status, 400);
  const saved = await (await put('data:text/plain;base64,YWJj')).json();
  assert.equal(saved.draft.attachments[0].size, 3);
  assert(!('stamp' in saved.draft.attachments[0]));
  assert.equal((await (await fetch(url)).json()).drafts[0].targetFolderId, 'new');
  assert.equal(await (await fetch(`${url}/one/attachments/a`)).text(), 'abc');
  const file = store.attachmentPath('one', 'a');
  assert.throws(() => store.attachmentPath('one', '../outside'));
  const original = (await store.readStore()).drafts[0];
  assert.equal(api.findDraftAttachment(original, 'a'), original.attachments[0]);
  const remove = expected => store.importItem('one', async () => ({
    type: 'remove-attachment', attachmentId: 'a', matches: bytes => bytes.toString() === expected, value: 'gone', changed: 'kept',
  }));
  assert.equal(await remove('other'), 'kept');
  assert.equal(await fs.readFile(file, 'utf8'), 'abc');
  assert.equal(await remove('abc'), 'gone');
  assert((await store.readStore()).drafts[0].attachments[0].pending);
  const value = {};
  assert.equal(await store.importItem('one', async () => ({ type: 'attachment', attachmentId: 'a', data: Buffer.from('ok'), value })), value);
  const stage = await fs.mkdtemp(path.join(root, 'session-drafts-recovery', 'one-'));
  await fs.rename(file, path.join(stage, 'a'));
  await store.readForSync();
  assert.equal(await fs.readFile(file, 'utf8'), 'ok');
  assert.deepEqual(await (await fetch(`${url}/one`, { method: 'DELETE' })).json(), { deleted: true });
  assert.deepEqual(changes, [undefined, 'user', undefined, undefined, 'user']);
} finally {
  server.close();
  server.closeAllConnections();
  await fs.rm(root, { force: true, recursive: true });
}
console.log('Draft routes, open promise, atomic rollback, staged recovery, listener delivery and attachment identity passed.');
