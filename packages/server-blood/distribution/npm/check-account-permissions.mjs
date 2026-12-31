import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
const moduleUrl = process.argv[2] ? pathToFileURL(resolve(process.argv[2], 'build/server/lib/permission-auto-accept/runtime.js'))
  : import.meta.resolve('@openchamber/web/server/lib/permission-auto-accept/runtime.js');
const express = createRequire(process.argv[3] ? resolve(process.argv[3], 'package.json') : moduleUrl)('express');
const api = await import(moduleUrl);
const original = { id: 's', metadata: { permissions: { mode: 'ask' } } };
assert.equal(api.withStoredSessionMode(original, new Map([['s', 'auto']])), original);
const listeners = new Set();
const rows = new Map();
const writes = [];
const broadcasts = [];
const touched = [];
let ready = false;
let reads = 0;
const runtime = api.createPermissionAutoAcceptRuntime({
  globalEventHub: { subscribeEvent(fn) { listeners.add(fn); return () => listeners.delete(fn); } },
  async readSettingsFromDiskMigrated() {
    reads++;
    return { permissionAutoAccept: { sessions: { root: true, ask: false, bad: 'bad' }, revision: 6 } };
  },
  persistSettings: async value => writes.push(value.permissionAutoAccept),
  resolveLegacyEnabledMode: async () => 'safety',
  readSession: async id => ({ parentID: id === 'child' ? 'root' : null, metadata: rows.get(id) }),
  async updateMetadata(id, patch) {
    if (id === 'gone') throw { _tag: 'SessionNotFoundError' };
    const change = patch(rows.get(id));
    if (change) rows.set(id, change);
  },
  legacyClients: {
    sessionIndex: {
      whenSettled: async () => ready, touch: id => touched.push(id),
      entries: () => ['root', 'ask', 'child'].map(id => ({ id, permissionMode: api.sessionModeOf(rows.get(id)) })),
    },
    broadcast: event => broadcasts.push(event),
    allowedModes: () => ['ask', 'safety'],
  },
});
const send = (payload, spaceId) => {
  for (const fn of listeners) fn({ directory: 'global', payload, translated: () => [payload], spaceId });
};
const stop = runtime.start();
const app = express();
runtime.registerLegacyRoutes(app);
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api/permission-auto-accept`;
  const put = (id, mode) => fetch(`${url}/sessions/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }) });
  assert.equal(await runtime.effectiveMode('child', ''), 'safety');
  assert.equal(reads, 1);
  assert.equal((await fetch(url)).status, 503);
  ready = true;
  const response = await fetch(url);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const first = await response.json();
  assert.deepEqual(first.sessions, { root: true, ask: false });
  const turn = { type: 'session.status', properties: { sessionID: 'child', status: { type: 'busy' } } };
  send(turn);
  send(turn);
  await setImmediate();
  assert.deepEqual(writes, [{ sessions: { root: 'safety', ask: 'ask' }, revision: 7 }, { sessions: { ask: 'ask' }, revision: 8 }]);
  assert.equal(api.sessionModeOf(rows.get('root')), 'safety');
  send({ type: 'session.forked', properties: { sessionID: 'fork', parentID: 'child' } });
  await setImmediate();
  assert.equal(api.sessionModeOf(rows.get('fork')), 'safety');
  const question = { type: 'permission.asked', data: { sessionID: 'child', id: 'request' } };
  send(question, 'space');
  send(question);
  assert.equal(broadcasts.length, 1);
  assert.equal(broadcasts[0].properties.directory, null);
  const changed = await (await put('child', 'auto')).json();
  assert.ok(changed.revision > first.revision);
  assert.equal(changed.modes.child, 'ask');
  assert.equal((await put('child', 'wrong')).status, 400);
  assert.equal((await put('gone', false)).status, 404);
  console.log(JSON.stringify({ writes, broadcasts, touched, modes: changed.modes }));
} finally {
  stop();
  server.close();
  assert.equal(listeners.size, 0);
}
