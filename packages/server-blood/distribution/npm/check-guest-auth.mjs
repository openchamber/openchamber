import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)).href);
  const auth = await load('auth-store');
  const oauth = await load('oauth');
  const host = await load('host-session');
  const request = await load('request');
  const dir = await mkdtemp(join(tmpdir(), 'auth-test-'));
  const persistPath = auth.guestAuthPersistPath(dir);
  const first = randomUUID();
  const refreshed = randomUUID();
  const calls = [];
  let challenge;
  const server = createServer(async (req, res) => {
    calls.push([req.method, req.url]);
    if (req.url === '/token') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
      if (form.get('grant_type') === 'refresh_token') {
        res.end(JSON.stringify({ access_token: refreshed }));
        return;
      }
      const verifier = form.get('code_verifier');
      if (!verifier || createHash('sha256').update(verifier).digest('base64url') !== challenge) {
        res.writeHead(400).end();
        return;
      }
      res.end(JSON.stringify({ access_token: first, refresh_token: randomUUID() }));
      return;
    }
    if (req.url === '/account') {
      res.end(JSON.stringify({ profile: { name: ' Sample ' } }));
      return;
    }
    if (req.url === '/redirect') {
      res.writeHead(302, { location: '/account' }).end();
      return;
    }
    if (req.headers.authorization !== `Bearer ${refreshed}`) res.writeHead(401).end();
    else res.end('received');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const integration = { oauth: { apiOrigin: origin, tokenUrl: `${origin}/token`, authorizeUrl: `${origin}/start`,
      scopes: ['read'], account: { path: '/account', name: 'profile.name' } },
      settings: [{ id: 'public' }, { id: 'private', secret: true }] };
    const guest = { id: 'demo', integration };
    const args = { guest, persistPath, origin };
    const patch = value => auth.patchGuestAuth(guest.id, value, persistPath);
    await Promise.all([patch({ settings: { public: 'yes', private: randomUUID() } }),
      oauth.saveGuestOAuthClient({ ...args, clientId: 'test' })]);
    assert.equal((await stat(persistPath)).mode & 0o777, 0o600);
    const start = async () => new URL((await oauth.startGuestAuthorization(args)).authorizationUrl).searchParams;
    const old = await start();
    const current = await start();
    const consume = params => oauth.consumeGuestAuthorization({ ...args, state: params.get('state'), code: 'example' });
    await assert.rejects(consume(old), { code: 'STATE_MISMATCH' });
    challenge = current.get('code_challenge');
    assert.deepEqual(await consume(current), { connected: true, account: 'Sample' });
    await assert.rejects(consume(current), { code: 'STATE_MISMATCH' });
    const stored = await auth.getGuestAuth(guest.id, persistPath);
    const published = await host.toGuestAuthResponse(integration, stored, null);
    assert.deepEqual(published.settings, { public: 'yes' });
    assert.deepEqual(published.secretsSet, ['private']);
    const get = path => request.proxyGuestRequest({ ...args, method: 'GET', path });
    assert.deepEqual(await get('/items'), { status: 200, body: 'received' });
    assert.equal((await get('/redirect')).status, 302);
    const next = await auth.getGuestAuth(guest.id, persistPath);
    assert(next.refreshToken === stored.refreshToken);
    assert(next.accessToken === refreshed);
    await auth.dropGuestTokens(guest.id, persistPath, entry => entry.accessToken === first);
    assert((await auth.getGuestAuth(guest.id, persistPath)).accessToken === refreshed);
    const changed = { id: guest.id, integration: { oauth: { ...integration.oauth, tokenUrl: `${origin}/other` } } };
    const removed = await oauth.takeUsableGuestAuth(changed, persistPath);
    assert.equal(removed.accessToken, undefined);
    assert.equal(removed.clientId, 'test');
    await auth.forgetGuestAuth(guest.id, persistPath);
    await writeFile(persistPath, '{');
    await assert.rejects(patch({ clientId: 'test' }), /Invalid guest auth store/);
    return { calls, published };
  } finally {
    await new Promise(done => server.close(done));
    await rm(dir, { force: true, recursive: true });
  }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Guest store, PKCE, account label, one-time state, refresh, redirect handling and target change match');
