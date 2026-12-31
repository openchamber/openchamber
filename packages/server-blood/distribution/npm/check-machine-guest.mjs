import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/nodes/${name}.js`)));
  const { startMachineGuestSession } = await load('guest-session');
  const { createDelegations } = await load('delegations');
  const { NodeError } = await load('errors');
  const directory = await mkdtemp(join(tmpdir(), 'delegations-'));
  const nodeId = 'aabbcc112233';
  const target = { nodeId, guestId: 'tracker', storageId: 'installed', directory: '/branch' };
  const trace = [];
  let allowed = true;
  const host = {
    extensionChatPermissions: async () => ({ tracker: { allowed, storageId: 'installed' } }),
    async request(node, { path, body, timeoutMs }) {
      assert.equal(node, nodeId);
      trace.push([path, timeoutMs]);
      const reply = data => {
        const text = JSON.stringify(data);
        return { status: 200, body: Readable.from([text.slice(0, 3), text.slice(3)]) };
      };
      if (path === '/api/guests') return reply({ guests: [{ id: 'tracker', storageId: 'installed',
        capabilities: { requested: ['sessions'], granted: ['sessions', 'prompt'] } }] });
      if (path.endsWith('/projects')) return reply({ projects: [{ directory: '/repo',
        worktrees: [{ directory: '/branch', branch: 'feature' }] }] });
      const data = JSON.parse(body);
      assert.equal(data.directory, '/branch');
      if (path.endsWith('/sessions')) return reply({ sessionId: 's', promptDispatched: false, directory: '/branch' });
      assert.equal(data.entry.providerId, `node:${nodeId}:tracker`);
      allowed = false;
      return reply({});
    },
  };
  try {
    const request = { id: '42', title: 'work', text: 'go', url: 'https://example.test/42',
      worktree: { kind: 'existing', directory: '/branch' } };
    await assert.rejects(startMachineGuestSession(host, { ...target, storageId: 'stale' }, request),
      error => error instanceof NodeError && error.code === 'UNSUPPORTED');
    const result = await startMachineGuestSession(host, target, request);
    assert.equal(result.linked, true);
    assert.equal(result.sent, 'skipped');
    assert.equal(result.worktree.name, 'branch');
    const settings = { directory, now: () => 123456789 };
    const store = createDelegations(settings);
    assert.equal(store.load(), store.load());
    const item = { nodeId, sessionId: 's', parentSessionId: 'p', recipient: { kind: 'session', sessionId: 'p' }, returnResult: false };
    const record = await store.add(item);
    assert.equal(store.team()[0], record);
    assert.equal(store.find(nodeId, 's'), record);
    assert.deepEqual(store.openFor(nodeId), []);
    await Promise.all([store.enableDelivery(nodeId, 's'), store.close(nodeId, 's')]);
    const reopened = createDelegations(settings);
    await reopened.load();
    assert.equal(reopened.findClosed(nodeId, 's'), reopened.team()[0]);
    await reopened.reopen(nodeId, 's');
    assert.equal(reopened.openFor(nodeId)[0], reopened.ownedBy('p')[0]);
    return { trace, result, records: reopened.team() };
  } finally { await rm(directory, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Guest machine session stream, mid-link revocation, delegation ordering and persisted identity match');
