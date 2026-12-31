import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/share-pages', `${name}.js`))
  : `@openchamber/web/server/lib/share-pages/${name}.js`);
const { createAccountInbox } = await load('account-inbox');
const { createReceivedPageStore, receivedAccountPageId } = await load('received-store');
const dataDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'account-inbox-'));
try {
  const files = { fsPromises, path, dataDir, now: () => 10 };
  const store = createReceivedPageStore(files);
  const receiver = { accountId: 'owner', deviceId: 'device' };
  const base = 'https://relay.example.test';
  const id = receivedAccountPageId(crypto, receiver, base, 'existing');
  const page = {
    version: 1, id, base, shareId: 'existing', host: 'relay.example.test', linkKey: '', secrets: null,
    createdAt: 1, updatedAt: 1, status: 'open', kind: null, wantsAnswer: true, expiresAt: null, attemptsLeft: null,
    title: null, source: null, answer: null, via: 'account', account: { ownAccountId: 'owner', deviceId: 'device',
      fromAccountId: 'sender', senderLabel: 'A', contact: 'unconfirmed', pageKey: 'key', context: 'test', manifest: 'test' },
  };
  await store.save(page);
  const log = [];
  let blocked = false;
  const inbox = createAccountInbox({
    crypto, store, files, now: files.now, isEnterpriseMode: () => blocked,
    broadcast(event) { log.push(event.properties.receivedId); },
    setIntervalImpl(fn, delay) { assert.equal(delay, 300000); return { unref() { log.push('unref'); } }; },
    client: {
      deliveryAvailable: async () => true, relayOf: () => base,
      inbox: async () => [{ shareId: 'gone', status: 'open', expiresAt: 99 }, { shareId: 'existing', status: 'cancelled' }],
      async share(_, key) { log.push(key); return { gone: true }; },
    },
  });
  inbox.attach({
    status: () => [{ keys: 'rotating', accountId: 'owner' }, { keys: 'unavailable', accountId: 'another' }],
    pageIdentity: async accountId => ({ credential: { accountId }, deviceId: 'device' }), onChannel: () => () => {},
  });
  const first = inbox.sync('owner');
  assert.equal(first, inbox.sync('owner'));
  await first;
  assert.equal(page.status, 'cancelled');
  await inbox.sync('owner');
  assert.deepEqual(log, ['unref', 'gone', id]);
  const serving = await inbox.serving();
  assert.equal(inbox.serves(serving, page), true);
  assert.equal(serving.size, 1);
  blocked = true;
  await assert.rejects(inbox.answer(page, {}), { statusCode: 403, code: 'enterprise_mode' });
  assert.equal((await inbox.serving()).size, 0);
  blocked = false;
  await inbox.forgetAccount('owner');
  assert.equal(await store.get(id), null);
  await inbox.sync('owner');
  assert.deepEqual(log, ['unref', 'gone', id, id, 'gone']);
  console.log(JSON.stringify({ log, serving: [...serving] }));
} finally {
  await fsPromises.rm(dataDir, { recursive: true, force: true });
}
