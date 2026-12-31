import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const path = 'lib/guests/opencode-provider/index.js';
async function exercise(file) {
  const { createGuestOpenCodeProvider } = await import(pathToFileURL(file));
  const guest = { service: { entry: 'index.js', runtime: 'host', provides: ['opencode'] }, capabilityGrants: ['service', 'opencode'] };
  const trace = [];
  const server = createServer((req, res) => {
    trace.push([req.url, req.headers.authorization === 'fixture', req.headers.cookie === undefined]);
    if (req.url === '/api/event') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: first\n\n');
    } else if (req.url === '/api/session') {
      res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': 'app=test', etag: 'initial' });
      res.end(JSON.stringify([{ id: 'ses_1', title: 'short', revert: { files: [{ patch: '+'.repeat(8000010) }] } }]));
    } else if (req.url === '/api/project') {
      res.writeHead(200, { 'content-length': '8000001' }).end('x');
    } else res.writeHead(302, { location: '/api/project' }).end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const provider = createGuestOpenCodeProvider({
    currentGuest: async () => guest,
    buildOpenCodeUrl: route => `http://127.0.0.1:${server.address().port}${route}`,
    getOpenCodeAuthHeaders: () => ({ authorization: 'fixture' }),
  });
  try {
    const { OPENCHAMBER_OPENCODE_URL: url } = await provider.environmentFor({ guestId: 'desk', token: 'test' });
    const get = route => fetch(url + route, { headers: { authorization: 'Bearer test', cookie: 'fixture=sandbox' }, signal: AbortSignal.timeout(6000) });
    assert.equal((await get('/api/unlisted')).status, 403);
    assert.equal((await (await get('/api/session/active')).json()).error.code, 'UPSTREAM_REDIRECT');
    assert.equal((await (await get('/api/project')).json()).error.code, 'RESPONSE_TOO_LARGE');
    const sessions = await get('/api/session');
    assert.equal(sessions.headers.get('set-cookie'), null);
    assert.equal(sessions.headers.get('etag'), null);
    const payload = await sessions.json();
    assert.equal(payload[0].id, 'ses_1');
    assert(JSON.stringify(payload).length < 1024);
    const reader = (await get('/api/event')).body.getReader();
    assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: first\n\n');
    provider.revokeGuest('desk');
    await assert.rejects(reader.read());
    assert.equal((await get('/api/project')).status, 403);
    assert(trace.every(([, host, clean]) => host && clean));
    return { trace, payload };
  } finally { await provider.stop(); server.closeAllConnections(); server.close(); }
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${path}`)), await exercise(resolve(reference, path)));
console.log('Loopback service reads, large session projection, streaming revocation, redirect and response cap match');
