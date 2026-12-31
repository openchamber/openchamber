import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv.at(-1));
if (process.argv.length === 4) {
  const { spawnSync } = await import('node:child_process');
  const [reference, candidate] = process.argv.slice(2).map(dir => {
    const run = spawnSync(process.execPath, [import.meta.filename, dir], { encoding: 'utf8', timeout: 60000 });
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout.split('\n').findLast(line => line.startsWith('{')));
  });
  assert.deepEqual(candidate, reference);
  console.log('Password, passkey, URL token, client, tunnel-safe paths, lockout and global sign-out match');
  process.exit();
}
const dataDir = await mkdtemp(join(tmpdir(), 'auth-'));
Object.assign(process.env, { OPENCHAMBER_DATA_DIR: dataDir, OPENCODE_JWT_SECRET: '', OPENCHAMBER_RATE_LIMIT_NO_IP_MAX_ATTEMPTS: '4', OPENCHAMBER_RATE_LIMIT_MAX_ATTEMPTS: '4' });
const load = name => import(pathToFileURL(join(root, `lib/ui-auth/${name}.js`)));
const [{ createUiAuth, readSessionTtlMs }, { canUseUrlAuthTokenForRequest: allowed }, { safeReturnPath }, { browserDeviceRequest }, { resolveStartupUiPassword }] =
  await Promise.all(['ui-auth', 'url-auth-paths', 'account-login', 'account-browser', 'ui-password-file'].map(load));
const express = createRequire(join(root, 'lib/ui-auth/account-browser.js'))('express');
const seen = [];
const client = { id: 'client_1', label: 'Phone' };
const revoked = [];
let usable = true;
const auth = createUiAuth({
  password: ' secret ', getServerId: async () => 'server',
  clientAuthController: {
    authenticateBearerToken: async token => token === 'good' ? { ok: true, client, clientId: client.id } : null,
    createClient: async input => ({ token: 'oc_client_new', client: { ...client, label: input.deviceName } }),
    isClientUsable: async () => usable, subscribeRevoked: listener => { revoked.push(listener); return () => { revoked.length = 0; }; },
  },
});
const app = express();
app.use(express.json());
app.get('/auth/session', auth.handleSessionStatus);
app.post('/auth/session', auth.handleSessionCreate);
app.post('/auth/url-token', auth.handleUrlAuthToken);
app.get('/passkeys', auth.handlePasskeyList);
app.get('/passkeys/status', auth.handlePasskeyStatus);
app.post('/passkeys/register/options', auth.handlePasskeyRegistrationOptions);
app.post('/passkeys/register', auth.handlePasskeyRegistrationVerify);
app.post('/passkeys/login/options', auth.handlePasskeyAuthenticationOptions);
app.post('/passkeys/login', auth.handlePasskeyAuthenticationVerify);
app.put('/passkeys/:id', auth.handlePasskeyRename);
app.delete('/passkeys/:id', auth.handlePasskeyRevoke);
app.post('/reset', auth.handleResetAuth);
app.use(auth.requireAuth, (_req, res) => res.json({ inside: true }));
const server = createServer(app);
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = `http://localhost:${server.address().port}`;
async function call(method, path, body, headers = {}) {
  const response = await fetch(origin + path, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json', accept: 'application/json', ...headers } });
  const text = await response.text();
  const cookies = response.headers.getSetCookie();
  const answer = { status: response.status, body: text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text, cookies };
  seen.push([method, path, answer.status, answer.body, cookies.map(value => value.replace(/=ey[^;]+/, '=jwt').replace(/Expires=(?!Thu, 01 Jan 1970)[^;]+/, 'Expires=later')),
    response.headers.get('cache-control'), response.headers.get('x-ratelimit-remaining')]);
  return answer;
}
const b64 = value => Buffer.from(value).toString('base64url');
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const { x, y } = publicKey.export({ format: 'jwk' });
const cose = Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), Buffer.from(x, 'base64url'), Buffer.from('225820', 'hex'), Buffer.from(y, 'base64url')]);
const credential = Buffer.from('0123456789abcdef');
const authData = (flags, count, extra = Buffer.alloc(0)) => {
  const counter = Buffer.alloc(4);
  counter.writeUInt32BE(count);
  return Buffer.concat([createHash('sha256').update('localhost').digest(), Buffer.from([flags]), counter, extra]);
};
const clientData = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
const envelope = response => ({ id: b64(credential), rawId: b64(credential), type: 'public-key', clientExtensionResults: {}, response });
try {
  await call('GET', '/auth/session');
  await call('GET', '/api/anything');
  await call('POST', '/auth/session', { password: 'wrong' });
  const login = await call('POST', '/auth/session', { password: 'secret', issueClientToken: true, deviceName: 'Mac' });
  const cookie = login.cookies[0].split(';')[0];
  assert.deepEqual((await call('GET', '/inside', undefined, { cookie })).body, { inside: true });
  assert.equal((await stat(join(dataDir, 'jwt-secret'))).mode & 0o777, 0o600);
  const options = (await call('POST', '/passkeys/register/options', { label: '  My   key ' }, { cookie })).body;
  const attested = authData(0x45, 1, Buffer.concat([Buffer.alloc(16), Buffer.from([0, credential.length]), credential, cose]));
  const attestationObject = Buffer.concat([Buffer.from('a363666d74646e6f6e656761747453746d74a068617574684461746158', 'hex'), Buffer.from([attested.length]), attested]);
  const registration = { requestId: options.requestId, response: envelope({ clientDataJSON: b64(clientData('webauthn.create', options.optionsJSON.challenge)), attestationObject: b64(attestationObject), transports: ['internal'] }) };
  assert.equal((await call('POST', '/passkeys/register', registration, { cookie })).body.verified, true);
  assert.equal((await call('POST', '/passkeys/register', registration, { cookie })).status, 400);
  const assertion = async (count, key = privateKey) => {
    const { requestId, optionsJSON } = (await call('POST', '/passkeys/login/options')).body;
    const data = authData(0x05, count);
    const json = clientData('webauthn.get', optionsJSON.challenge);
    const signature = sign('sha256', Buffer.concat([data, createHash('sha256').update(json).digest()]), key);
    return call('POST', '/passkeys/login', { requestId, trustDevice: true, response: envelope({ clientDataJSON: b64(json), authenticatorData: b64(data), signature: b64(signature) }) });
  };
  const passkey = await assertion(2);
  assert.equal(passkey.status, 200);
  assert.match(passkey.cookies[0], /Max-Age=604800/);
  assert.equal((await assertion(3, generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey)).status, 400);
  const id = b64(credential);
  assert.equal((await call('PUT', `/passkeys/${id}`, { label: ' Desk ' })).body.passkey.label, 'Desk');
  await call('GET', '/passkeys');
  await call('GET', '/passkeys/status');
  assert.equal((await call('DELETE', '/passkeys/other')).status, 404);
  assert.equal((await call('POST', '/auth/url-token', { scope: 'space:1' }, { cookie })).status, 400);
  const scoped = (await call('POST', '/auth/url-token', { scope: 'guest:board' }, { cookie })).body.token;
  assert.equal((await call('GET', `/api/guests/board/x?oc_url_token=${scoped}`)).status, 200);
  assert.equal((await call('GET', `/api/guests/other/x?oc_url_token=${scoped}`)).status, 401);
  const owned = (await call('POST', '/auth/url-token', {}, { authorization: 'Bearer good' })).body.token;
  assert.equal((await call('GET', `/api/fs/raw?oc_url_token=${owned}`)).status, 200);
  assert.equal((await call('GET', `/api/fs/write?oc_url_token=${owned}`)).status, 401);
  usable = false;
  assert.equal((await call('GET', `/api/fs/raw?oc_url_token=${owned}`)).status, 401);
  usable = true;
  revoked[0](client.id);
  assert.equal((await call('GET', `/api/fs/raw?oc_url_token=${owned}`)).status, 401);
  assert.equal((await call('POST', '/reset', {}, { cookie })).body.signedOutEverywhere, true);
  assert.equal((await call('GET', '/inside', undefined, { cookie })).status, 401);
  let locked;
  for (let i = 0; i < 6; i++) locked = await call('POST', '/auth/session', { password: i === 5 ? 'secret' : 'no' });
  assert.equal(locked.status, 429);
  auth.dispose();
  assert.equal(revoked.length, 0);
  const open = createUiAuth({ requireClientAuth: false });
  const headers = [];
  const request = { headers: { cookie: 'a=1; oc_ui_session=%E0%A4%A' }, method: 'GET', url: '/' };
  const anonymous = await open.resolveAuthContext({ ...request, headers: {} }, { setHeader: (_name, value) => headers.push(value) });
  assert.match(headers[0], /^oc_ui_session/);
  assert.ok(headers[0].includes(anonymous.token));
  const kept = await open.resolveAuthContext(request, null);
  const strict = await createUiAuth({ requireClientAuth: true }).socketCredentialOf(request);
  open.dispose();
  const paths = ['/api/event', '/api/event/ws', '/api/dev-tunnel', '/api/spaces/0123456789ab/fs/raw', '/api/spaces/0123456789ab/terminal/ws', '/api/projects/a/icon', '/api/projects/a/b/icon',
    '/api/preview/proxy/1', '/api/guests', '/api/guests/a/surface/ws', '/api/guests/A/x', '/api/source-control/github/uploads/1', '//api//event', '/api/fs/write']
    .flatMap(url => [{}, { upgrade: 'WebSocket' }].flatMap(value => ['GET', 'post'].map(method => allowed({ url, headers: value, method }))));
  const returns = [undefined, '/a?account_login=1&b=2#c', '//evil', '/\\evil', '/auth/x', 'https://evil', '/ok?account_login_error=x'].map(safeReturnPath);
  const agents = ['Mozilla (iPhone; Mac OS X) Safari/1', 'Windows Chrome/1 Edg/1', 'X11; Linux Firefox/2', 'curl'].map(browserDeviceRequest);
  const file = join(dataDir, 'password');
  await writeFile(file, ' from file \n');
  const passwords = [await resolveStartupUiPassword({ uiPasswordFile: file }, 'env'), await resolveStartupUiPassword({ uiPassword: null }, 'env')];
  await writeFile(file, ' ');
  for (const uiPasswordFile of [file, dataDir, ' ', join(dataDir, 'none')]) passwords.push(await resolveStartupUiPassword({ uiPasswordFile }).catch(error => error.message));
  const result = { seen, kept, strict, paths, returns, agents, passwords, ttl: ['2', '0', 'x', undefined].map(value => readSessionTtlMs(value, 10, 7)) };
  console.log(JSON.stringify(result).replaceAll(String(server.address().port), 'PORT').replaceAll(dataDir, 'DATA')
    .replace(/"(requestId|challenge|token)":"[^"]+"/g, '"$1":"X"').replace(/oc_url_token=[\w-]+/g, 'oc_url_token=X').replace(/"(createdAt|lastUsedAt|expiresAt|reset|retryAfter)":\d+/g, '"$1":0').replace(/("user":\{"id":)"[^"]+"/g, '$1"X"'));
} finally {
  server.closeAllConnections();
  server.close();
  auth.dispose();
  await rm(dataDir, { recursive: true, force: true });
}
