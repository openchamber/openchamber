import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { addPlugin } from '../server-blood-checks/contracts/native.mjs';

const root = mkdtempSync('/tmp/opencode/oc-trust-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const config = `${root}/opencode.json`;
const auth = `Basic ${randomUUID()}`;
const token = randomUUID();
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const calls = [];
const upstream = createServer((req, res) => {
  assert.ok(req.headers.authorization === auth, 'Unexpected upstream authorization');
  assert.ok(req.headers.cookie === undefined, 'Cookie forwarded upstream');
  calls.push(`${req.method} ${req.url}`);
  res.writeHead(200, { 'content-type': 'application/json' });
  if (req.url === '/api/integration/mcp_0123456789abcdef') {
    res.end(JSON.stringify({ data: { name: 'demo', metadata: { source: 'mcp' } } }));
    return;
  }
  res.end('{}');
});
upstream.listen(0, '127.0.0.1');
await once(upstream, 'listening');
const env = { HOME: `${root}/home`, PATH: '/usr/bin:/bin', OPENCHAMBER_LOCAL_DIRECTORY: root,
  OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_PROFILE: profile };
mkdirSync(env.HOME);
const launch = extra => spawn(process.argv[2], [], { env: { ...env, OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1',
  OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.address().port), OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth, ...extra } });
const child = launch();
const exit = once(child, 'exit');
try {
  const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  const base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
  assert.ok(base, value);
  const trust = `${base}/api/opencode/trust`;
  const read = async (directory = root, activation = false) => {
    const response = await fetch(`${trust}?directory=${encodeURIComponent(directory)}&activation=${activation}`, { headers });
    assert.equal(response.status, 200);
    return response.json();
  };
  const approve = ({ directory, fingerprint }, activation = false) => fetch(`${trust}?activation=${activation}`,
    { headers, method: 'POST', body: JSON.stringify({ directory, fingerprint }) });
  const create = async (directory = root, withRootHeader = directory === root) => {
    calls.length = 0;
    return fetch(`${base}/api/session${directory === root ? '' : `?directory=${encodeURIComponent(directory)}`}`, {
      headers: { ...headers, origin: base, ...(withRootHeader && { 'x-opencode-directory': encodeURIComponent(root) }) },
      method: 'POST', body: JSON.stringify({ location: { directory } }),
    });
  };
  const denied = async (directory = root) => {
    const response = await create(directory);
    assert.equal(response.status, 403);
    const data = await response.json();
    assert.equal(data.code, 'opencode_trust_required', `${directory.slice(root.length) || 'root'}: ${data.error}`);
    assert.deepEqual(calls, []);
  };
  assert.equal((await create()).status, 200);
  assert.deepEqual(calls, ['POST /api/session']);
  const state = async (method, path, body) => {
    const response = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
    assert.equal(response.status, 200, `${method} ${path}`);
    return response.json();
  };
  const folders = '/api/session-folders';
  assert.deepEqual(await state('GET', folders), { version: 1, exists: false });
  const folder = { id: 'a', name: 'Local', parentId: null, createdAt: 1 };
  const updated = await state('PATCH', folders, { changes: [{ type: 'create', scopeKey: root, folder }] });
  assert.equal(updated.foldersMap[root][0].name, folder.name);
  assert.deepEqual(await state('GET', folders), updated);
  const drafts = '/api/session-drafts';
  const draft = `${drafts}/d1`;
  const saved = await state('PUT', draft, { directory: root, text: 'first', attachments: [
    { id: 'blob', filename: 'example', mimeType: 'text/plain', size: 3, dataUrl: 'data:text/plain;base64,YWJj' },
  ] });
  assert.equal(saved.draft.text, 'first');
  assert.deepEqual((await state('GET', drafts)).drafts, [saved.draft]);
  assert.equal(await (await fetch(`${base}${draft}/attachments/blob`, { headers })).text(), 'abc');
  assert.equal((await state('DELETE', draft)).deleted, true);
  assert.deepEqual(await state('GET', drafts), { drafts: [] });
  assert.deepEqual(calls, ['POST /api/session']);
  console.log('State: folder creation and readback, draft, attachment and discard without upstream');
  await addPlugin(root);
  await denied();
  const original = await read();
  assert.equal(original.trusted, false);
  assert.ok(original.items.some(item => item.kind === 'plugin'));
  const stub = `${root}/launcher`;
  writeFileSync(stub, `#!/bin/sh\ntouch "${profile}/started"\n`, { mode: 0o700 });
  const blocked = spawn(process.argv[2], [], { env: { ...env, OPENCHAMBER_LOCAL_OPENCODE_BINARY: stub } });
  const stopped = once(blocked, 'exit');
  const first = await createInterface({ input: blocked.stderr })[Symbol.asyncIterator]().next();
  assert.equal((await stopped)[0], 1);
  assert.match(first.value, /project trust required/);
  assert.ok(!existsSync(`${profile}/started`) && !existsSync(`${profile}/opencode`));
  const plugin = `${root}/untrusted-plugin`;
  writeFileSync(plugin, '// inert version one\n');
  assert.equal((await approve(original)).status, 409);
  await denied();
  assert.equal((await approve(await read())).status, 200);
  assert.equal((await create()).status, 200);
  assert.equal(calls.length, 1);
  writeFileSync(plugin, '// inert version two\n');
  await denied();
  assert.equal((await approve(await read())).status, 200);
  const removed = await fetch(`${trust}?directory=${encodeURIComponent(root)}`, { headers, method: 'DELETE' });
  assert.equal(removed.status, 200);
  await denied();
  rmSync(config);
  const target = `${root}/target`;
  const alias = `${root}/alias`;
  mkdirSync(target);
  symlinkSync(target, alias);
  await addPlugin(target);
  const conflict = await create(target, true);
  assert.equal(conflict.status, 403);
  assert.equal((await conflict.json()).error, 'Directory not authorized');
  assert.deepEqual(calls, []);
  await denied(target);
  await denied(alias);
  assert.equal((await approve(await read(alias))).status, 200);
  assert.equal((await read(target)).trusted, false);
  await denied(alias);
  assert.equal((await approve(await read(target))).status, 200);
  assert.equal((await read(target)).trusted, true);
  assert.equal((await read(alias)).trusted, true);
  writeFileSync(config, JSON.stringify({ mcp: { servers: { demo: { type: 'local', command: ['inert'], disabled: true } } } }));
  const review = await read(root, true);
  assert.equal((await read()).trusted, true);
  assert.equal(review.trusted, false);
  calls.length = 0;
  const connect = () => fetch(`${base}/api/integration/mcp_demo/connect/oauth`, { headers, method: 'POST', body: '{}' });
  const activate = () => fetch(`${base}/api/experimental/mcp/demo/connect`, { headers, method: 'POST' });
  const named = () => fetch(`${base}/api/integration/mcp_0123456789abcdef/connect/oauth`, { headers, method: 'POST', body: '{}' });
  const enable = () => fetch(`${base}/api/config/mcp/demo?directory=${encodeURIComponent(root)}`, {
    headers: { ...headers, 'x-opencode-directory': root }, method: 'PATCH', body: JSON.stringify({ disabled: false }),
  });
  assert.equal((await enable()).status, 403);
  assert.equal((await activate()).status, 403);
  const refusal = await connect();
  assert.equal(refusal.status, 403);
  assert.equal((await refusal.json()).activation, true);
  assert.equal(calls.length, 0);
  assert.equal((await named()).status, 403);
  assert.deepEqual(calls, ['GET /api/integration/mcp_0123456789abcdef']);
  calls.length = 0;
  assert.equal((await approve(review, true)).status, 200);
  assert.equal((await read(root, true)).trusted, true);
  assert.equal((await connect()).status, 200);
  assert.deepEqual(calls, ['GET /api/integration/mcp_demo', 'POST /api/integration/mcp_demo/connect/oauth']);
  assert.equal((await activate()).status, 200);
  assert.equal(calls.at(-1), 'POST /api/experimental/mcp/demo/connect');
  assert.equal((await named()).status, 200);
  assert.equal(calls.at(-1), 'POST /api/integration/mcp_0123456789abcdef/connect/oauth');
  assert.equal((await enable()).status, 200);
  const enter = (origin, path) => fetch(`${origin}/api/integration/${path}`, { headers, method: 'POST', body: '{}' });
  assert.equal((await enter(base, 'fixture/connect/external')).status, 200);
  assert.equal(calls.at(-1), 'POST /api/integration/fixture/connect/external');
  child.kill('SIGTERM');
  await exit;
  const restricted = launch({ OPENCHAMBER_ENTERPRISE_MODE: '1' });
  const restrictedExit = once(restricted, 'exit');
  try {
    const { value: ready } = await createInterface({ input: restricted.stderr })[Symbol.asyncIterator]().next();
    const origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(ready)?.[1];
    assert.ok(origin);
    calls.length = 0;
    for (const method of ['key', 'external', 'command', 'oauth', 'oauth/attempt/complete']) {
      const response = await enter(origin, `fixture/connect/${method}`);
      assert.equal(response.status, 403);
      assert.equal((await response.json()).code, 'enterprise_mode');
    }
    assert.deepEqual(calls, []);
    assert.equal((await enter(origin, 'mcp_0123456789abcdef/connect/oauth/attempt/complete')).status, 200);
  } finally {
    restricted.kill('SIGTERM');
    await restrictedExit;
  }
  console.log('Trust: clean 200/1, plugin 403/0, launch blocked, stale 409, change, revoke, alias and MCP activation');
} finally {
  child.kill('SIGTERM');
  await exit;
  upstream.closeAllConnections();
  upstream.close();
  rmSync(root, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true });
}
