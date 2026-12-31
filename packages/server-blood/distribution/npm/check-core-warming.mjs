import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/session-warming/${name}.js`)));
const { readSessionModel, createSessionWarmingRuntime } = await load('runtime');
const { registerSessionWarmingRoutes } = await load('routes');
const express = createRequire(resolve(process.argv[3], 'package.json'))('express');
const dataDir = await mkdtemp(resolve(tmpdir(), 'warming-'));
const events = [];
const model = { providerID: 'claude-agent', id: 'm' };
const row = { ...model, limit: { input: 8192, context: 16384 } };
const ping = Promise.withResolvers();
const reply = Promise.withResolvers();
const options = {
  dataDir, broadcast: e => events.push(e), readConfigFiles: () => [],
  buildOpenCodeUrl: route => route, getOpenCodeAuthHeaders: () => ({}),
  fetchImpl: async (route, init) => {
    if (route === '/api/session/active') return Response.json({});
    if (init.method === 'POST') {
      ping.resolve(route);
      return reply.promise;
    }
    assert.equal(init.headers['x-opencode-directory'], '%2Fa%20b');
    if (route === '/api/plugin') return Response.json([{ id: 'openchamber' }]);
    if (route === '/api/model') return Response.json([row]);
    return Response.json({ model });
  },
};
const runtime = createSessionWarmingRuntime(options);
const app = express();
app.use(express.json());
const global = [];
registerSessionWarmingRoutes(app, {
  sessionWarmingRuntime: runtime, setGlobalWarming: value => global.push(value),
  setGlobalWarmingDuration: minutes => global.push(minutes),
});
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const put = async (path, body) => fetch(`http://127.0.0.1:${server.address().port}/api/session-warming/${path}`, {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
const status = type => runtime.processPayload({ type: 'session.status', properties: { sessionID: 'test', status: { type } } });
try {
  const read = () => readSessionModel(options, 'test', '/a b');
  assert.equal((await read()).cacheLifetimeMs, 3600000);
  row.cost = [{}];
  assert.equal((await read()).cacheLifetimeMs, null);
  row.settings = { cache: { ttl: ' 1.5m ' } };
  assert.deepEqual(await read(), { ...model, family: null, modelID: null, cacheLifetimeMs: 90000, window: 8192 });
  const target = { warm: true, directory: '/a b' };
  assert.equal((await put('sessions/test', target)).status, 409);
  assert.equal((await put('mode', { mode: 'session' })).status, 200);
  assert.equal((await put('duration', { scope: 'all', minutes: 41 })).status, 400);
  assert.equal((await put('duration', { scope: 'all', minutes: 30 })).status, 200);
  assert.deepEqual(global, [false, 30]);
  assert.equal((await put('sessions/test', target)).status, 200);
  assert.equal(await ping.promise, '/api/session/test/generate?directory=%2Fa+b');
  status('busy');
  reply.resolve(new Response(null, { status: 404 }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(runtime.snapshot().sessions[0].warmUntil, null);
  status('idle');
  const before = runtime.snapshot();
  status('idle');
  assert.deepEqual(runtime.snapshot(), before);
  assert.equal(runtime.setMinutes(120).sessions[0].warmUntil - before.sessions[0].warmUntil, 3600000);
  assert.ok(runtime.isSessionWarm('test', 0));
  assert.deepEqual(events.at(-1).properties, runtime.snapshot());
  await runtime.stop();
  const stored = JSON.parse(await readFile(resolve(dataDir, 'session-warming.json'), 'utf8'));
  assert.equal(stored.sessions.test.directory, '/a b');
  const restored = createSessionWarmingRuntime(options);
  restored.start();
  try {
    assert.deepEqual(restored.snapshot().sessions, runtime.snapshot().sessions);
    restored.processPayload({ type: 'session.deleted', properties: { sessionID: 'test' } });
    assert.deepEqual(restored.snapshot().sessions, []);
  } finally { await restored.stop(); }
  console.log('model TTL, mode, duration, stale 404, idle, resume and deletion passed');
} finally {
  server.close();
  await runtime.stop();
  await rm(dataDir, { recursive: true, force: true });
}
