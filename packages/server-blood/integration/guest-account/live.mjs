import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { createInterface } from 'node:readline';

const tmp = process.env.HOME;
assert.match(tmp, /\/guest-account\.[a-zA-Z0-9]+$/);
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const project = `${tmp}/project`;
const path = `${tmp}/panel`;
for (const dir of [`${profile}/home/.config/opencode`, project, `${tmp}/state`]) mkdirSync(dir, { recursive: true, mode: 0o700 });
cpSync('../../../server-blood-checks/contracts/quiet-panel/first', path, { recursive: true });
const pkg = JSON.parse(readFileSync(`${path}/package.json`));
const token = randomUUID();
const serverId = randomUUID();
const clientSecret = randomUUID();
const access = randomUUID();
const refresh = randomUUID();
const rotated = randomUUID();
let challenge;
let redirect;
let exchanges = 0;
let renewals = 0;
let requests = 0;
const started = Promise.withResolvers();
const release = Promise.withResolvers();
const issuer = createServer({ key: readFileSync(`${tmp}/key`), cert: readFileSync(`${tmp}/cert`) }, async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/oauth2/issue') {
    assert.equal(req.headers.host, `login.test:${port}`);
    const data = [];
    for await (const chunk of req) data.push(chunk);
    const form = new URLSearchParams(Buffer.concat(data).toString());
    assert.ok(form.get('client_secret') === clientSecret);
    assert.equal(form.get('client_id'), 'local-client');
    if (form.get('grant_type') === 'refresh_token') {
      assert.ok(form.get('refresh_token') === refresh);
      renewals++;
      res.end(JSON.stringify({ access_token: rotated }));
      return;
    }
    assert.equal(form.get('grant_type'), 'authorization_code');
    assert.equal(form.get('redirect_uri'), redirect);
    assert.equal(form.get('code'), 'fixture-code');
    assert.ok(createHash('sha256').update(form.get('code_verifier')).digest('base64url') === challenge);
    exchanges++;
    res.end(JSON.stringify({ access_token: access, refresh_token: refresh }));
    return;
  }
  assert.equal(req.headers.host, `api.test:${port}`);
  if (req.url === '/profile') {
    assert.ok(req.headers.authorization === `Bearer ${access}`);
    res.end('{"profile":{"name":"Fixture user"}}');
    return;
  }
  if (req.url === '/slow') {
    assert.ok(req.headers.authorization === `Bearer ${rotated}`);
    started.resolve();
    await release.promise;
    res.end('{"user":"late"}');
    return;
  }
  assert.equal(req.url, '/me');
  requests++;
  if (req.headers.authorization === `Bearer ${access}`) res.writeHead(401);
  else assert.ok(req.headers.authorization === `Bearer ${rotated}`);
  res.end('{"user":"local"}');
});
issuer.listen(0, '11.0.0.1');
await once(issuer, 'listening');
const port = issuer.address().port;
const login = `https://login.test:${port}`;
pkg.openchamber.contributes.integration = {
  name: 'Private account', description: 'Private test provider',
  oauth: { apiOrigin: `https://api.test:${port}`, authorizeUrl: `${login}/sign-in`, tokenUrl: `${login}/oauth2/issue`,
    account: { path: '/profile', name: 'profile.name' }, scopes: ['read', 'profile'] },
};
writeFileSync(`${path}/package.json`, JSON.stringify(pkg));

async function run(check, enterprise = false) {
  const child = spawn(process.argv[2], [], { env: {
    HOME: `${profile}/home`, PATH: '/nonexistent', XDG_STATE_HOME: `${tmp}/state`,
    OPENCHAMBER_LOCAL_DIRECTORY: project, OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: token,
    OPENCHAMBER_LOCAL_SERVER_ID: serverId, OPENCHAMBER_LOCAL_OPENCODE_HOME: `${profile}/home`,
    OPENCHAMBER_ENTERPRISE_MODE: enterprise ? '1' : undefined,
  } });
  const exit = once(child, 'exit');
  try {
    const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
    assert.ok(base, value);
    redirect = `${base}/api/guests/quiet-panel/oauth/callback`;
    async function api(route, method = 'GET', body, status = 200) {
      const callback = route.startsWith('/oauth/callback');
      const url = `${base}/api/guests${route ? `/quiet-panel${route}` : ''}`;
      const response = await fetch(url, { method, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
        headers: callback ? {} : { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
      const text = await response.text();
      assert.ok([access, refresh, rotated, clientSecret].every(secret => !text.includes(secret)));
      assert.equal(response.status, status, `${method} ${route.split('?')[0]} returned ${response.status}: ${text.slice(0, 130)}`);
      return callback || !text ? null : JSON.parse(text);
    }
    await check(api);
  } finally {
    child.kill('SIGTERM');
    await exit;
  }
}
const grant = (api, granted) => api('/capabilities', 'PUT', { granted });
const service = (api, status) => api('/service/request', 'POST', { method: 'GET', path: '/version' }, status);
const request = (api, status) => api('/request', 'POST', { method: 'GET', path: '/me' }, status);
async function start(api) {
  const url = new URL((await api('/oauth/start', 'POST')).authorizationUrl);
  assert.equal(url.origin + url.pathname, `${login}/sign-in`);
  assert.equal(url.searchParams.get('scope'), 'read profile');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('redirect_uri'), redirect);
  challenge = url.searchParams.get('code_challenge');
  return `/oauth/callback?state=${url.searchParams.get('state')}&code=fixture-code`;
}
try {
  await run(async api => {
    const { guest } = await api('', 'POST', { path }, 201);
    await service(api, 400);
    await request(api, 400);
    await api('/oauth/start', 'POST', undefined, 403);
    await grant(api, guest.capabilities.requested);
    const running = JSON.parse((await service(api)).body);
    assert.equal(running.version, '1.0.0');
    assert.ok(Number.isInteger(running.pid) && running.pid > 0);
    process.kill(running.pid, 0);
    await api('/oauth/client', 'PUT', { clientId: 'local-client', clientSecret });
    const stale = await start(api);
    await grant(api, []);
    await service(api, 400);
    assert.throws(() => process.kill(running.pid, 0), { code: 'ESRCH' });
    await grant(api, guest.capabilities.requested);
    await api(stale, 'GET', undefined, 400);
    const callback = await start(api);
    await api(callback);
    await api(callback, 'GET', undefined, 400);
    assert.equal((await api('/oauth/status')).connected, true);
    assert.equal((await api('/oauth/status')).account, 'Fixture user');
    assert.equal((await request(api)).status, 200);
    assert.equal((await api('/oauth/status')).account, 'Fixture user');
    assert.deepEqual([exchanges, renewals, requests], [1, 1, 2]);
  });
  // The account is connected and grants are persisted when policy changes.
  await run(async api => {
    await api('/oauth/start', 'POST', undefined, 404);
    await service(api, 404);
    await request(api, 404);
  }, true);
  await run(async api => {
    assert.equal((await request(api)).status, 200);
    const late = api('/request', 'POST', { method: 'GET', path: '/slow' }, 409);
    await Promise.race([started.promise, late.then(() => assert.fail('Provider was not reached'))]);
    try {
      await grant(api, []);
      await service(api, 400);
      await request(api, 400);
    } finally { release.resolve(); }
    await late;
    await grant(api, ['service', 'network']);
    const pending = await start(api);
    assert.equal((await api('/oauth', 'DELETE')).connected, false);
    await api(pending, 'GET', undefined, 400);
    await request(api, 409);
    await grant(api, []);
    await request(api, 400);
    await service(api, 400);
  });
  assert.deepEqual([exchanges, renewals, requests], [1, 1, 3]);
  console.log('Private HTTPS OAuth, service, revocation, restart, refresh, disconnect and enterprise refusal passed');
} finally {
  issuer.close();
}
