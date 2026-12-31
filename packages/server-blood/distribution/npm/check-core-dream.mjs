import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(path.resolve(process.argv[2], `build/server/lib/agent-memory/${name}.js`)));
const api = await load('dreaming');
const { createAgentMemoryRuntime } = await load('runtime');
const root = await fs.mkdtemp(path.join(tmpdir(), 'dream-'));
const hidden = new Set();
const calls = [];
const events = [];
const logs = [];
let ready = false;
let running = false;
let id = 0;
const memory = createAgentMemoryRuntime({
  fsPromises: fs, path, projectsDirPath: path.join(root, 'projects'), userConfigRoot: root, createId: () => `id${++id}`,
});
const target = { scope: 'project', projectId: 'repo' };
const ctx = { sessionId: 'hidden' };
const index = { budget: 8000, omitted: 1 };
const scheduler = api.createMemoryDreaming({
  agentMemoryRuntime: memory, hiddenSessions: hidden, buildOpenCodeUrl: route => route, getOpenCodeAuthHeaders: () => ({}),
  readSettings: async () => ({
    agentMemoryToolEnabled: true, agentMemoryDreamingEnabled: true, projects: [{ id: 'repo', path: '/test space' }],
    agentMemoryDreamingModel: 'test/model/id', agentMemoryDreamingVariant: 'small',
  }),
  resolveProjectId: async () => 'repo', measureIndex: () => index, resolveSessionDefaults: () => assert.fail('model already set'),
  memorySyncReady: () => ready, emitMemoryChanged: event => events.push(event), log: message => logs.push(message),
  pollIntervalMs: 1, passTimeoutMs: 1000, now: () => 100000000,
  fetchImpl: async (route, init) => {
    calls.push(`${init.method} ${route}`);
    if (route.includes('?limit=')) return Response.json([{ id: 'old', metadata: { openchamber: { kind: 'memory-dream' } } }]);
    if (init.method === 'DELETE') return new Response(null, { status: 204 });
    if (route.endsWith('/active')) {
      const active = running;
      running = false;
      return Response.json({ data: active ? { hidden: true } : {} });
    }
    if (route.endsWith('/message')) return Response.json({ data: [
      { type: 'idle', outcome: 'done' },
      { type: 'assistant', content: [{ type: 'text', text: 'DREAM {"project":7,"toDocs":["id1","id2"]}' }] },
    ] });
    assert.equal(init.headers['x-opencode-directory'], '%2Ftest%20space');
    const body = JSON.parse(init.body);
    if (route === '/api/session') {
      assert.deepEqual(body.model, { providerID: 'test', id: 'model/id', variant: 'small' });
      assert.equal(body.permissions.length, 12);
      return Response.json({ data: { id: 'hidden' } });
    }
    assert.ok(route.endsWith('/prompt'));
    assert.ok(hidden.has('hidden'));
    assert.match(body.text, /## Project memory/);
    await memory.remove(target, 'id1', ctx);
    await memory.update(target, 'id2', { title: 'Rewritten' }, ctx);
    running = true;
    return Response.json(null);
  },
});
try {
  const entry = { id: 'm', flagged: true, type: 'fact', title: '🍎', body: 'one\ntwo', updatedAt: 123 };
  const hash = createHash('sha256');
  for (const project of [null, [], [entry]]) {
    hash.update(api.buildDreamPrompt({ project, global: [entry], index: { budget: 8000, omitted: project ? 3 : 0 }, directory: '/test' }));
  }
  assert.equal(api.isMemorySyncReconciled({ namespaces: { memory: { state: 'syncing', lastSyncedAt: null } } }), false);
  assert.equal(api.readTurnFailure([{ type: 'idle', outcome: 'failed', error: { message: 'lost' } }]), 'lost');
  assert.equal(api.readTurnFailure([]), 'The model never answered');
  await memory.create(target, { title: 'First', body: 'A' });
  await memory.create(target, { title: 'Second', body: 'B' });
  await scheduler.check();
  assert.ok(calls.includes('DELETE /api/session/old'));
  assert.ok(!calls.includes('POST /api/session'));
  ready = true;
  await Promise.all([scheduler.check(), scheduler.check()]);
  assert.deepEqual(logs, ['pass in /test space done']);
  assert.deepEqual(events, [target]);
  const state = await memory.readDreamState(target);
  assert.equal(state.record.rewritten, 1);
  assert.equal(state.record.merged, 1);
  assert.deepEqual(state.record.toDocs, ['id2']);
  assert.equal((await memory.undoDream(target)).entries.length, 2);
  await scheduler.check();
  assert.equal(calls.filter(call => call === 'POST /api/session').length, 1);
  assert.ok(calls.includes('DELETE /api/session/hidden'));
  console.log(hash.update(JSON.stringify(calls)).digest('hex'));
} finally {
  scheduler.stop();
  await fs.rm(root, { recursive: true, force: true });
}
