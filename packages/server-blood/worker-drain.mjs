import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

assert.ok(Object.values(networkInterfaces()).flat().every(link => link.internal));
const root = mkdtempSync('/tmp/opencode/oc-drain-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const token = randomUUID(), auth = `Basic ${randomUUID()}`;
const held = [];
const upstream = createServer((req, res) => {
  assert.ok(req.headers.authorization === auth);
  assert.equal(req.method, 'GET');
  assert.equal(req.url, '/api/info');
  held.push(res);
});
upstream.listen(0, '127.0.0.1');
await once(upstream, 'listening');
const child = spawn(process.argv[2], ['--port', '0'], { env: {
  HOME: process.env.HOME, PATH: '/usr/bin:/bin', OPENCHAMBER_LOCAL_DIRECTORY: root,
  OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: token,
  OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: auth,
  OPENCHAMBER_LOCAL_OPENCODE_PORT: String(upstream.address().port),
} });
const exit = once(child, 'exit');
const deadline = setTimeout(() => child.kill('SIGKILL'), 9000);
try {
  const { value } = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
  const origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(value)?.[1];
  assert.ok(origin);
  const requests = Promise.allSettled([0, 1].map(() => fetch(`${origin}/api/opencode/health`, {
    headers: { authorization: `Bearer ${token}`, connection: 'close' },
  })));
  for (let i = 0; i < 200 && held.length < 2; i++) await delay(10);
  assert.equal(held.length, 2);
  const start = performance.now();
  child.kill('SIGTERM');
  const results = await requests;
  assert.ok(results.every(r => r.status === 'rejected'));
  assert.ok(held.every(res => !res.destroyed));
  assert.equal(child.exitCode, null);
  held[0].end('{}');
  await delay(100);
  assert.equal(child.exitCode, null);
  assert.ok(!held[1].destroyed);
  held[1].end('{}');
  assert.deepEqual(await exit, [0, null]);
  const elapsed = Math.round(performance.now() - start);
  assert.ok(elapsed < 4500);
  assert.equal(held.length, 2);
  console.log(`SIGTERM: 2 workers held through reactor shutdown, exit 0 in ${elapsed} ms`);
} finally {
  upstream.closeAllConnections();
  upstream.close();
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  await exit;
  clearTimeout(deadline);
  for (const dir of [profile, root]) rmSync(dir, { recursive: true, force: true });
}
