import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/share-pages', `${name}.js`))
  : `@openchamber/web/server/lib/share-pages/${name}.js`);
const { createReceivedPagesRuntime } = await load('received-runtime');
const { createReceivedPageStore } = await load('received-store');
const tools = await load('crypto');
const dataDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'receive-'));
try {
  const base = 'https://share.example.test';
  const link = tools.generateLinkKey();
  const url = `${base}/p/${'x'.repeat(22)}#${tools.toBase64Url(link)}`;
  const { encKey, auth } = await tools.deriveShareKeys(link, '123456');
  const blob = await tools.sealJson(encKey, { v: 1, title: 'Title', html: 'Hello' }, tools.DOCUMENT_AAD);
  const answers = [];
  let blocked = false;
  const events = [];
  const relay = {
    async status() { return { state: { status: 'open', wantsAnswer: true, expiresAt: 12 } }; },
    async open(_, id, token) {
      return token === tools.toBase64Url(auth) ? { ok: true, blob }
        : { ok: false, state: { status: 'open', attemptsLeft: 2, error: 'wrong-pin' } };
    },
    async answer(_, id, token, body) {
      assert.equal(token, tools.toBase64Url(auth));
      answers.push(await tools.openJson(encKey, tools.fromBase64Url(body), tools.ANSWER_AAD));
      return { ok: true };
    },
  };
  const store = createReceivedPageStore({ dataDir, path, fsPromises });
  const api = createReceivedPagesRuntime({ store, crypto, relay, now: () => 10, isAvailable: () => true,
    isEnterpriseMode: () => blocked, allowedBases: async () => blocked ? [] : [base], broadcast: event => events.push(event.properties.receivedId) });
  const { receivedId: id } = await api.register(url);
  await assert.rejects(api.document(id), { statusCode: 404 });
  await api.refreshStatus(id);
  assert.equal((await api.open(id, '654321')).pinRejected, true);
  assert.equal((await api.open(id, '123456')).opened, true);
  assert.equal((await api.document(id)).html, 'Hello');
  await assert.rejects(api.answer(id, { summary: ' ', data: null }), { statusCode: 400 });
  await assert.rejects(api.answer(id, { summary: 'ok', data: 'a'.repeat(16000) }), { statusCode: 413 });
  const send = () => api.answer(id, { summary: ' yes ', data: { accepted: true } });
  const pair = await Promise.allSettled([send(), send()]);
  assert.equal(pair[0].status, 'fulfilled');
  assert.equal(pair[1].reason.statusCode, 409);
  assert.equal(answers.length, 1);
  assert.equal(answers[0].summary, 'yes');
  await api.setArchived(id, true);
  const { pages } = await api.list();
  assert.equal(pages[0].archivedAt, 10);
  assert.equal(pages[0].answer.data, undefined);
  blocked = true;
  assert.deepEqual(await api.list(), { pages: [] });
  await assert.rejects(api.get(id), { code: 'enterprise_mode', statusCode: 403 });
  console.log(JSON.stringify({ answers, events, pages }));
} finally {
  await fsPromises.rm(dataDir, { recursive: true, force: true });
}
