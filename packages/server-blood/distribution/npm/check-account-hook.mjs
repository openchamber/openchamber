import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import * as fsPromises from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const url = process.argv[2] ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/permission-auto-accept/hook.js'))
  : import.meta.resolve('@openchamber/web/server/lib/permission-auto-accept/hook.js');
const api = await import(url);
const express = createRequire(process.argv[3] ? path.resolve(process.argv[3], 'package.json') : url)('express');
const app = express();
const calls = [];
api.registerPermissionEvaluateRoute(app, express, {
  authorizeRequest: req => req.headers.authorization === 'Bearer local-check',
  async evaluate(event) {
    calls.push(event.action);
    if (event.action === 'failure') throw new Error('offline');
    return { effect: 'ask', message: 'confirm' };
  },
});
const instanceDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'hook-check-'));
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = token => fetch(`${base}/api/openchamber/permission-evaluate`, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal((await post('invalid')).status, 401);
  assert.equal((await post('local-check')).status, 400);
  process.env.OPENCHAMBER_AGENT_TOOL_URL = base;
  process.env.OPENCHAMBER_AGENT_TOOL_TOKEN = 'local-check';
  const limit = path.join(instanceDir, 'limit "file".json');
  const materialize = policyError => api.materializePermissionHookPlugin({
    fsPromises, path, instanceDir, limitFiles: [limit], readPolicy: () => ({ policyError }),
  });
  const dir = await materialize(false);
  const digest = createHash('sha256');
  digest.update(api.createPermissionHookPluginHelpers(['abc', 'a "file"']));
  digest.update(api.createPermissionHookSetupCode({ callbackExpr: 'custom()', isActiveExpr: 'enabled()' }));
  for (const file of ['index.js', 'package.json', 'broken-policy.json']) {
    const name = path.join(dir, file);
    assert.equal((await fsPromises.stat(name)).mode & 0o777, 0o600);
    digest.update((await fsPromises.readFile(name, 'utf8')).replaceAll(instanceDir, '$DIR'));
  }
  const { default: plugin } = await import(pathToFileURL(path.join(dir, 'index.js')));
  let handler;
  let mode = 'auto';
  await plugin.setup({
    permission: { hook: (key, fn) => { assert.equal(key, 'evaluate'); handler = fn; } },
    session: { get: async ({ sessionID }) => sessionID === 's' ? { data: { parentID: 'root' } } : { metadata: { permissions: { mode } } } },
  });
  async function check(action) {
    const event = { effect: 'ask', action, resources: [], sessionID: 's' };
    await handler(event);
    return [event.effect, event.message];
  }
  assert.deepEqual(await check('allowed'), ['allow', undefined]);
  await materialize(true);
  assert.deepEqual(await check('broken'), ['ask', undefined]);
  await materialize(false);
  mode = 'safety';
  assert.deepEqual(await check('review'), ['ask', 'confirm']);
  assert.deepEqual(await check('failure'), ['ask', undefined]);
  assert.deepEqual(calls, ['review', 'failure']);
  console.log(digest.digest('hex'));
} finally {
  server.close();
  await fsPromises.rm(instanceDir, { recursive: true, force: true });
}
