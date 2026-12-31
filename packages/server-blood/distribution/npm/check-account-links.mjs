import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/share-pages', `${name}.js`))
  : `@openchamber/web/server/lib/share-pages/${name}.js`);
const links = await load('received-link');
const relay = await load('relay-client');
const settings = { privateRelay: { relayUrl: ' wss://example.test/a/ws/?x=1 ' } };
const allowed = links.allowedReceiveBases(settings);
assert.deepEqual(allowed, [links.PUBLIC_SHARE_ORIGIN, 'https://example.test/a']);
const link = `${allowed[1]}//p/${'a'.repeat(22)}#${'_'.repeat(43)}`;
const parsed = links.parseShareLink(link, allowed);
assert.equal(parsed.base, allowed[1]);
for (const bad of [link.slice(1), link.slice(0, -1), link.replace('#', '?x=2#'), link.replace('https:', 'http:')]) {
  assert.throws(() => links.parseShareLink(bad, allowed), { code: 'invalid_link' });
}
assert.throws(() => links.parseShareLink(link, []), { code: 'link_not_allowed' });
process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
assert.deepEqual(links.allowedReceiveBases(settings), []);
assert.equal(relay.isSharingAvailable(), false);
process.env.OPENCHAMBER_RELAY_URL = 'wss://private.example.test/ws';
assert.deepEqual(links.allowedReceiveBases(settings), ['https://private.example.test']);
assert.equal(relay.isRelayBaseAllowed(allowed[1]), false);
delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
delete process.env.OPENCHAMBER_RELAY_URL;
const calls = [];
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const data = Buffer.concat(chunks);
  calls.push([req.method, req.url, req.headers['content-type'], data.length]);
  if (req.url === '/p/states') return res.end(JSON.stringify({ states: [null, { id: 'a', status: 'answered' }] }));
  if (req.url === '/p/a/open') return res.end(Buffer.from([0, 1, 255]));
  res.statusCode = req.url.includes('locked') ? 423 : 200;
  res.end(JSON.stringify({ status: 'locked', attemptsLeft: 0 }));
});
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const viewer = relay.createShareViewerClient();
  assert.deepEqual((await viewer.open(base, 'a', 'auth')).blob, new Uint8Array([0, 1, 255]));
  assert.equal((await viewer.open(base, 'locked', 'auth')).state.attemptsLeft, 0);
  await assert.rejects(viewer.status(base, 'locked'), { name: 'ShareRelayError', status: 423 });
  assert.equal((await viewer.answer(base, 'locked', 'a', 'b')).ok, false);
  const signatures = [];
  const signer = { serverId: 'host', pk: 'pub', sign: value => String(signatures.push(value)), bodyHash: body => String(body.length) };
  const client = relay.createShareRelayClient({ getSigner: async () => signer, now: () => 100 });
  assert.equal((await client.states(base, Array(51).fill('a'))).length, 2);
  await client.create(base, new Uint8Array([1]), { kind: 'page', wantsAnswer: false, expiresAt: 1, authHash: 'hash' });
  await client.update(base, 'a/b', new Uint8Array([1]));
  console.log(JSON.stringify({ calls, parsed, signatures }));
} finally {
  server.close();
}
