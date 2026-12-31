import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as fsPromises from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/share-pages', `${name}.js`))
  : `@openchamber/web/server/lib/share-pages/${name}.js`);
const { createAccountPagesClient, AccountPagesError } = await load('account-client');
const { createContactStore, resolveRecipient } = await load('contacts');
const dataDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'page-contacts-'));
const calls = [];
const state = { shareId: 'item', status: 'answered', answer: { answer: 'AQI', signature: 'Aw', deviceId: 'd' } };
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
  calls.push([req.method, req.url, body.ids?.length]);
  function reply(status, value) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); }
  if (req.url.startsWith('/v1/people?')) return reply(404, { code: 'not_found' });
  if (req.url === '/a/states') return reply(200, { states: [{ status: 'broken' }, state] });
  if (req.url === '/a') return reply(409, { error: 'share_exists' });
  if (req.url === '/a/item/close') return reply(409, { error: 'answered', state });
  reply(200, {});
});
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const apiUrl = `http://127.0.0.1:${server.address().port}`;
  const credential = { accountId: 'own', token: 'local', apiUrl };
  let blocked = false;
  const client = createAccountPagesClient({ relayFor: () => apiUrl, isEnterpriseMode: () => blocked });
  const options = { fsPromises, path, dataDir, now: () => 11 };
  const contacts = createContactStore(options);
  const verified = { accountId: 'a', root: 'root', incarnation: 'i', head: { seq: 2, digest: 'first' } };
  const details = { email: 'a@example.test', label: 'Alice', name: 'A' };
  await contacts.pin('own', verified, details);
  await contacts.pin('own', { ...verified, head: { seq: 1, digest: 'past' } }, { email: null, label: 'old', name: null });
  const stored = await createContactStore(options).get('own', 'a');
  assert.equal(stored.head.seq, 2);
  assert.equal(stored.label, 'Alice');
  for (const change of [{ root: 'other' }, { accountId: 'another' }, { head: { seq: 2, digest: 'fork' } }]) {
    await assert.rejects(contacts.pin('own', { ...verified, ...change }, details), { code: 'contact_keys_changed', statusCode: 409 });
  }
  assert.equal((await resolveRecipient(contacts, client, credential, details.email, details.label, null)).outcome, 'no-account');
  const states = await client.states(credential, Array.from({ length: 101 }, (_, i) => String(i)));
  assert.deepEqual(calls.slice(1).map(entry => entry[2]), [50, 50, 1]);
  assert.equal(states.length, 3);
  const closed = await client.closeIfUnanswered(credential, 'item');
  assert.deepEqual(closed.answered.answer.answer, new Uint8Array([1, 2]));
  const value = new Uint8Array([0, 7]);
  const sent = await client.send(credential, { shareId: 'item', expiresAt: 12, document: value,
    manifest: { digest: value, context: value, signature: value, deviceId: 'd' } });
  assert.deepEqual(sent, { shareId: 'item', expiresAt: 12 });
  await assert.rejects(client.close(credential, 'bad'), error => error instanceof AccountPagesError && error.status === 502);
  blocked = true;
  await assert.rejects(client.lookup(credential, details.email), { code: 'enterprise_mode', statusCode: 403 });
  console.log(JSON.stringify({ calls, stored, closed, sent }));
} finally {
  server.close();
  await fsPromises.rm(dataDir, { recursive: true, force: true });
}
