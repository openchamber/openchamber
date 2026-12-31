import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

assert.ok(Object.values(networkInterfaces()).flat().every(link => link.internal), 'Loopback only');
const root = `${process.env.HOME}/project`;
mkdirSync(root);
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const state = `${profile}/session-warming.json`;
const auth = `Basic ${randomUUID()}`;
const token = randomUUID();
const calls = [];
const ping = Promise.withResolvers();
const stream = Promise.withResolvers();
const upstream = createServer(async (req, res) => {
  assert.ok(req.headers.authorization === auth && !req.headers.cookie, 'Unexpected warming credentials');
  calls.push(req.url.split('?')[0]);
  const body = data => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
  if (req.url === '/api/session/active') return body({});
  if (req.method === 'POST') {
    assert.ok(req.url === `/api/session/ses_local/generate?directory=${encodeURIComponent(root)}`);
    assert.equal(req.headers['x-opencode-directory'], undefined);
    let raw = '';
    for await (const chunk of req) raw += chunk;
    assert.match(JSON.parse(raw).prompt, /keep-alive/);
    body({});
    ping.resolve();
    return;
  }
  assert.ok(decodeURIComponent(req.headers['x-opencode-directory']) === root, 'Wrong warming directory');
  if (req.url === '/api/session') return body([]);
  if (req.url === '/api/event') {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(': connected\n\n');
    stream.resolve(res);
    return;
  }
  if (req.url === '/api/plugin') return body([{ id: 'ready' }]);
  if (req.url === '/api/model') return body([]);
  if (req.url.startsWith('/api/session/')) {
    const id = req.url.split('/').at(-1);
    return body({ id, directory: id === 'ses_foreign' ? '/' : root, metadata: { hidden: id === 'ses_hidden' },
      model: { id: 'fixture', providerID: 'local' } });
  }
  assert.fail('Unexpected upstream route');
});
upstream.listen(0, '127.0.0.1');
await once(upstream, 'listening');
async function serve(test) {
  const child = spawn(process.argv[2], [], { env: {
    HOME: process.env.HOME, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: root,
    OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: token,
    OPENCHAMBER_LOCAL_OPENCODE_HOME: `${profile}/home`, OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1',
    OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.address().port), OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth,
  } });
  const exit = once(child, 'exit');
  try {
    const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
    assert.ok(base, 'No warming listener');
    const read = async (path = '', data, expected = 200) => {
      const headers = { 'content-type': 'application/json' };
      if (expected !== 401) headers.authorization = `Bearer ${token}`;
      const res = await fetch(`${base}/api/session-warming${path}`, { headers, method: data ? 'PUT' : 'GET',
        body: JSON.stringify(data), signal: AbortSignal.timeout(6000) });
      assert.equal(res.status, expected, path || 'snapshot');
      assert.equal(res.headers.get('cache-control'), 'no-store');
      return res.json();
    };
    await test(read);
  } finally {
    child.kill('SIGTERM');
    assert.equal((await exit)[0], 0);
  }
}
try {
  const foreign = JSON.stringify({ enabled: true, sessions: { ses_foreign: { directory: '/', warmUntil: Date.now() + 60000 } } });
  writeFileSync(state, foreign);
  const stamp = statSync(state, { bigint: true }).ctimeNs;
  await serve(async read => {
    await read('', undefined, 401);
    await read('', undefined, 403);
    await read('/mode', { mode: 'off' }, 403);
  });
  assert.equal(statSync(state, { bigint: true }).ctimeNs, stamp);
  assert.ok(readFileSync(state, 'utf8') === foreign);
  assert.deepEqual(calls, []);
  rmSync(state);
  const configDir = `${profile}/home/.config/opencode`;
  mkdirSync(configDir, { recursive: true });
  const config = `${configDir}/opencode.jsonc`;
  const contents = '{\n  // fixture\n  "warming": true\n}\n';
  writeFileSync(config, contents, { mode: 0o400 });
  const before = statSync(config, { bigint: true }).ctimeNs;
  await serve(async read => {
    const snapshot = await read();
    const error = await read('/mode', { mode: 'session' }, 500);
    assert.ok(error.error === 'Failed to save session warming' && Object.keys(error).length === 1, 'Unsafe config error');
    assert.deepEqual(await read(), snapshot);
  });
  assert.equal(statSync(config, { bigint: true }).ctimeNs, before);
  assert.ok(readFileSync(config, 'utf8') === contents);
  chmodSync(config, 0o600);
  const selected = { warm: true, directory: root };
  await serve(async read => {
    assert.equal((await read()).enabled, false);
    await read('/sessions/ses_local', selected, 409);
    await read('/duration', { scope: 'session', minutes: 45 }, 400);
    assert.equal((await read('/mode', { mode: 'session' })).enabled, true);
    assert.equal((await read('/duration', { scope: 'session', minutes: 120 })).minutes, 120);
    await read('/sessions/ses_foreign', { warm: true, directory: '/' }, 403);
    await read('/sessions/ses_foreign', selected, 404);
    await read('/sessions/ses_hidden', selected, 404);
    assert.equal((await read('/sessions/ses_local', selected)).sessions.length, 1);
    await Promise.race([ping.promise, once(AbortSignal.timeout(8000), 'abort').then(() => assert.fail(`Missing ping: ${calls}`))]);
    assert.ok(calls.includes('/api/model') && calls.includes('/api/plugin'));
    assert.equal(calls.filter(path => path.endsWith('/generate')).length, 1);
    const event = { type: 'session.execution.started', data: { sessionID: 'ses_local' }, id: 'evt_busy', created: Date.now() };
    (await stream.promise).write(`data: ${JSON.stringify({ directory: root, payload: event })}\n\n`);
    const until = Date.now() + 3000;
    while (JSON.parse(readFileSync(state, 'utf8')).sessions.ses_local.warmUntil != null) {
      assert.ok(Date.now() < until, 'Busy session retained its warm window');
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  });
  await serve(async read => {
    const restored = await read();
    assert.equal(restored.minutes, 120);
    assert.equal(restored.sessions[0].sessionId, 'ses_local');
    await read('/sessions/ses_local', { ...selected, warm: false });
    assert.deepEqual((await read()).sessions, []);
    assert.equal((await read('/mode', { mode: 'off' })).enabled, false);
    writeFileSync(state, foreign);
    await read('', undefined, 503);
    await read('/mode', { mode: 'session' }, 503);
  });
  assert.ok(readFileSync(state, 'utf8') === foreign);
  console.log('Warming: foreign state untouched with zero requests; live session checks, scoped ping, busy event, restart and replacement');
} finally {
  upstream.closeAllConnections();
  upstream.close();
  rmSync(profile, { recursive: true, force: true });
}
