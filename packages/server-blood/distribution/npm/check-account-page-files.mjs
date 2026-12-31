import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/share-pages', `${name}.js`))
  : `@openchamber/web/server/lib/share-pages/${name}.js`);
const sent = await load('store');
const received = await load('received-store');
const dataDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'page-files-'));
const options = { fsPromises, path, dataDir, now: () => 1 };
try {
  const outgoing = sent.createSharePageStore(options);
  const group = {
    version: 1, id: sent.shareGroupId(crypto, 's', 'c'), sessionId: 's', callId: 'c', title: 'Test', kind: 'page',
    expectAnswer: true, summary: null, createdAt: 1, expiresAt: 10, relayBase: 'local', documentState: 'ready',
    recipients: [{ recipientId: 'a', label: 'name', pin: '123456', linkKey: 'key', shareId: null, url: null, status: 'open',
      opens: [], answeredAt: null, answer: null, delivery: null, relayClosed: false, error: null }],
  };
  const writing = outgoing.save(group);
  group.title = 'Updated';
  await writing;
  assert.equal(await outgoing.get(group.id), group);
  const reloaded = sent.createSharePageStore(options);
  assert.equal((await reloaded.get(group.id)).title, 'Test');
  await assert.rejects(reloaded.save(group, { archivedAt: 4 }), /no longer available/);
  await outgoing.save(group, { archivedAt: 3 });
  assert.equal(group.archivedAt, 3);
  await outgoing.saveSealed(group.id, 'a', new Uint8Array([0, 255, 7]));
  assert.deepEqual(await reloaded.readSealed(group.id, 'a'), new Uint8Array([0, 255, 7]));
  await outgoing.removeSealed(group.id, 'a');
  assert.equal(await reloaded.readSealed(group.id, 'a'), null);
  const inbox = received.createReceivedPageStore(options);
  const item = {
    version: 1, id: received.receivedPageId(crypto, 'local', '1'), base: 'local', shareId: '1', host: 'local',
    linkKey: 'key', secrets: null, createdAt: 1, updatedAt: 1, status: 'open', kind: null, wantsAnswer: true,
    expiresAt: null, attemptsLeft: null, title: null, source: null, answer: null,
  };
  const account = { ...item, via: 'account', id: received.receivedAccountPageId(crypto, { accountId: 'a', deviceId: 'd' }, 'local', '1') };
  await inbox.save(account);
  await inbox.save(item);
  await inbox.saveDocument(item.id, 'first');
  for (let i = 2; i <= 101; i++) {
    await inbox.save({ ...item, id: received.receivedPageId(crypto, 'local', String(i)), updatedAt: i });
  }
  assert.equal(await inbox.get(item.id), null);
  assert.equal(await inbox.readDocument(item.id), null);
  assert.equal(await inbox.get(account.id), account);
  const count = (await received.createReceivedPageStore(options).list()).length;
  assert.equal(count, 101);
  const doc = received.readReceivedDocument({ v: 1, title: ' title ', html: 'a', source: { format: 'html', text: 'bb' } });
  console.log(JSON.stringify({ count, doc, keys: [group.id, account.id, item.id] }));
} finally {
  await fsPromises.rm(dataDir, { recursive: true, force: true });
}
