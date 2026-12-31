import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/share-pages', `${name}.js`))
  : `@openchamber/web/server/lib/share-pages/${name}.js`);
const { createSharePagesRuntime, SharingOffError } = await load('runtime');
const { startSharePages } = await load('server');
const { createAccountSender, emptyAccountFields } = await load('account-send');
const { createSharePageStore } = await load('store');
const tools = await load('crypto');
const dataDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'share-runtime-'));
const files = { dataDir, path, fsPromises };
try {
  const service = startSharePages({ ...files, crypto, readSettings: async () => null, postSynthetic: async () => undefined });
  assert.deepEqual(await service.sharePages.listSent(), { pages: [] });
  assert.equal((await service.receivedPages.config()).available, true);
  const store = createSharePageStore(files);
  const base = 'https://share.example.test';
  const state = { id: 'one', status: 'open', opens: [10] };
  const log = [];
  let allowed = true;
  const relay = {
    async create(_, blob) { assert.equal(blob[0], 1); return { id: 'one', url: `${base}/p/one` }; },
    async states() { return [state]; },
    async close() { log.push('closed'); return null; },
  };
  const runtime = createSharePagesRuntime({
    crypto, store, relay, now: () => 1700000000000, isAvailable: () => allowed, isRelayBaseAllowed: () => true,
    resolveRelayBase: async () => base, setIntervalImpl(fn, ms) { log.push(ms); return { unref() {} }; },
    clearIntervalImpl() { log.push('cleared'); }, onAnswerDelivered: ({ summary }) => log.push(summary),
    postSynthetic: async (id, payload) => { assert.equal(id, 's'); assert.match(payload.text, /Accepted/); log.push('post'); },
  });
  const create = (callId, share) => runtime.createGroup({ sessionId: 's', callId, title: 'Test', share: runtime.parseRequest(share) });
  const first = await create('c', { recipients: ['Alice'], expectAnswer: true, expiresInHours: 1 });
  assert.deepEqual(first, await create('c', { recipients: ['Bob'] }));
  assert.equal(await runtime.hasPendingAnswer('s'), true);
  const page = await runtime.uploadDocument('s', 'c', { html: 'Hello' });
  const [row] = page.recipients;
  assert.equal(row.status, 'open');
  assert.equal((await runtime.listWaiting()).pages.length, 1);
  allowed = false;
  await assert.rejects(runtime.getGroup('s', 'c'), error => error instanceof SharingOffError && error.sent);
  allowed = true;
  const { encKey } = await tools.deriveShareKeys(tools.fromBase64Url(row.link.split('#')[1]), row.pin);
  state.status = 'answered';
  state.answer = tools.toBase64Url(await tools.sealJson(encKey, { v: 1, summary: 'Accepted', data: null }, tools.ANSWER_AAD));
  const polling = runtime.poll();
  assert.equal(polling, runtime.poll());
  await polling;
  assert.equal(await runtime.hasPendingAnswer('s'), false);
  assert.deepEqual(log, [15000, 'post', 'Accepted', 'closed', 'cleared']);
  await assert.rejects(runtime.cancelRecipient('s', 'c', 'r1'), { statusCode: 409 });
  await create('draft', { recipients: ['Next'], message: 'Draft' });
  await assert.rejects(runtime.uploadDocument('s', 'draft', { html: 'Too early' }), { statusCode: 409 });
  const message = await runtime.sendMessage('s', 'draft', { message: ' Updated ' });
  assert.equal(message.message, 'Updated');
  const sender = createAccountSender({
    keys: () => ({ pageIdentity: async accountId => ({ credential: { accountId } }) }),
    now: () => 12, isEnterpriseMode: () => false, logger: console,
    client: { async states({ accountId }, ids) { log.push([accountId, ids]); return []; } },
  });
  const recipient = { via: 'account', email: 'name@example.test', account: { ...emptyAccountFields(), ownAccountId: 'own', attempted: true, shareId: 'page' } };
  await sender.states([{ recipient }]);
  await sender.merge({ expiresAt: 13 }, recipient, { status: 'missing' });
  assert.equal(recipient.account.attempted, true);
  await sender.merge({ expiresAt: 13 }, recipient, { status: 'open' });
  assert.equal(recipient.reached, true);
  await sender.merge({ expiresAt: 13 }, recipient, { status: 'missing' });
  assert.equal(recipient.status, 'failed');
  assert.equal(recipient.relayClosed, true);
  console.log(JSON.stringify({ log, first, message: message.message, error: recipient.error }));
} finally {
  await fsPromises.rm(dataDir, { recursive: true, force: true });
}
