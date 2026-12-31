import '../../profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';

const root = `${process.env.OC_TEST_ROOT}/project`;
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
mkdirSync(root);
const home = `${profile}/home`;
mkdirSync(`${home}/.config/opencode`, { recursive: true });
const owner = randomUUID();
const auth = `Basic ${randomUUID()}`;
const id = () => randomBytes(32).toString('base64url');
const start = '/api/integration/provider.local/connect/oauth';
const status = `${start}/attempt`;
let pending = true;
let completed = 0;
let malformed = false;
let deliveries = 0;
let reads = 0;
let cursorReads = 0;
let offline = true;
let redirect;
const core = createServer((req, res) => {
  req.resume();
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  if (pathname === '/sign-in') {
    assert.equal(req.headers.authorization, undefined);
    assert.equal(searchParams.get('state'), 'example');
    deliveries++;
    return res.end();
  }
  assert.ok(req.headers.authorization === auth);
  res.setHeader('content-type', 'application/json');
  const send = value => res.end(JSON.stringify(value));
  if (pathname === start) return send({ data: { mode: 'auto', attemptID: 'attempt', instructions: '',
    url: `https://provider.invalid/?state=example&redirect_uri=${encodeURIComponent(redirect)}`, time: { expires: Date.now()+60000 } } });
  if (pathname === status) {
    if (malformed) return res.end('{');
    return send({ data: { status: pending ? 'pending' : 'complete' } });
  }
  if (pathname === `${status}/complete`) {
    completed++;
    return send({ data: {} });
  }
  if (pathname === '/api/project') {
    assert.equal(searchParams.get('archived'), 'true');
    if (offline) return res.destroy();
    reads++;
    return send([{ id: 'one', canonical: root }, { id: 'hidden', canonical: '/unrelated' }]);
  }
  if (pathname === '/api/session') {
    if (searchParams.has('cursor')) {
      assert.deepEqual([...searchParams], [['cursor', 'next + /']]);
      cursorReads++;
      return send({ data: [], cursor: {} });
    }
    assert.equal(searchParams.get('project'), 'one');
    assert.equal(searchParams.get('limit'), '1000');
    const data = Array.from({ length: 1000 }, (_, i) => ({ id: `s${i}`, time: { created: Date.now() } }));
    return send({ data, cursor: { next: 'next + /' } });
  }
  if (pathname === '/api/experimental/session/stats') {
    assert.equal(searchParams.get('project'), 'one');
    assert.equal(searchParams.get('tools'), 'none');
    if (reads === 1) { res.statusCode = 503; return send({ error: 'private' }); }
    const date = new Date(Number(searchParams.get('to')) - 1).toISOString().slice(0, 10);
    return send({ data: { sessions: 1, subagents: 0, steps: 3, prompts: 2, cost: 1.5, models: [],
      activity: searchParams.has('from') ? [{ date }] : [],
      tokens: { input: 1, output: 2, reasoning: 0, cache: { read: 0, write: 0 } } } });
  }
  throw Error(pathname);
});
core.listen(0, '127.0.0.1');
await once(core, 'listening');
redirect = `http://127.0.0.1:${core.address().port}/sign-in`;
const child = spawn(process.argv[2], [], { env: { HOME: home, PATH: '', TZ: 'UTC',
  OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: owner,
  OPENCHAMBER_LOCAL_OPENCODE_HOME: home, OPENCHAMBER_LOCAL_SERVER_ID: id(),
  OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_OPENCODE_PORT: String(core.address().port),
  OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth } });
const exit = once(child, 'exit');
try {
  const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  const origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
  assert.ok(origin, 'Server did not start');
  const call = async (path, expected, body, bearer = owner, method = body ? 'POST' : 'GET') => {
    const directory = path.startsWith(start)
      ? { 'x-opencode-directory': encodeURIComponent(root), 'x-opencode-directory-encoding': 'uri' }
      : {};
    const response = await fetch(origin + path, { method, headers: {
      authorization: `Bearer ${bearer}`, 'content-type': 'application/json', ...directory,
    }, body: JSON.stringify(body), signal: AbortSignal.timeout(6000) });
    const text = await response.text();
    if (expected) assert.equal(response.status, expected, `${method} ${path}: ${response.status}`);
    else return response.status;
    return text && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : null;
  };
  const sync = () => call('/api/usage-history/sync', 200, undefined, owner, 'POST');
  await call('/api/usage-history/sync', 401, undefined, randomUUID(), 'POST');
  await call('/api/usage-history/sync', 502, undefined, owner, 'POST');
  offline = false;
  const partial = await sync();
  assert.ok(partial.error && !partial.error.includes('private'));
  const done = await sync();
  assert.equal(done.error, null);
  assert.deepEqual(await sync(), done);
  assert.equal(reads, 2);
  assert.equal(cursorReads, 2);
  const history = await call('/api/usage-history', 200);
  assert.equal(history.days[0].steps, 3);
  assert.equal(history.days[0].unattributed.cost, 1.5);
  console.log('Usage: authorization, pagination, lost response, partial failure, immediate retry, totals and freshness OK');
  const pair = async () => {
    const { pairing } = await call('/api/client-auth/pairing/sessions', 201, { allowedClientKinds: ['hub'] });
    const { clientToken } = await call('/api/client-auth/pairing/redeem', 200, {
      pairingId: pairing.id, secret: pairing.secret, clientKind: 'hub', hubServerId: id(),
    });
    assert.ok(clientToken);
    return clientToken;
  };
  const hub = await pair();
  const other = await pair();
  const begin = async () => assert.equal((await call(start, 200, { methodID: 'oauth' }, hub)).data.machineCallback, true);
  const paste = (state = 'example', caller = hub) =>
    call(`${status}/callback`, 0, { code: `${redirect}?state=${state}&code=test` }, caller);
  const unknown = randomUUID();
  await call(status, 401, undefined, unknown);
  await call(`${status}/complete`, 401, { code: 'example' }, unknown);
  await call(`${status}/callback`, 401, { code: 'example' }, unknown);
  await call(`${status}/complete`, 400, { directory: '/unrelated', code: 'example' }, hub);
  await call(status.replace('provider.local', 'invalid%3Aname'), 403, undefined, hub);
  assert.equal(completed, 0);
  await begin();
  assert.equal((await call(status, 200, undefined, hub)).data.status, 'pending');
  assert.equal(await paste('example', other), 410);
  assert.equal(await paste('wrong'), 400);
  assert.deepEqual((await Promise.all([paste(), paste()])).sort(), [204, 410]);
  await begin();
  malformed = true;
  assert.equal(await paste(), 502);
  malformed = false;
  assert.equal(await paste(), 410);
  await begin();
  pending = false;
  assert.equal(await paste(), 410);
  await begin();
  await call(status, 200, undefined, hub, 'DELETE');
  assert.equal(await paste(), 410);
  assert.equal(deliveries, 1);
  assert.equal((await call(status, 200, undefined, hub)).data.status, 'complete');
  await call(`${status}/complete`, 200, { code: 'example' }, hub);
  assert.equal(completed, 1);
  console.log('Machine: status, completion, unauthorized requests, state, one delivery, malformed, terminal and cancelled attempts OK');
} finally {
  child.kill('SIGTERM');
  await exit;
  core.closeAllConnections();
  core.close();
  rmSync(profile, { recursive: true, force: true });
}
