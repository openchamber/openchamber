import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const { createDispatchResultStore, hasSettled } = await import(pathToFileURL(resolve(root, 'lib/dispatch-results/store.js')));
  const dir = await mkdtemp(join(tmpdir(), 'dispatch-'));
  try {
    const filePath = join(dir, 'results.json');
    const row = id => ({ id, parentSessionId: 'owner', sessionId: id, follow: true, dispatchedAt: 1, afterIdleId: id });
    const read = async () => JSON.parse(await readFile(filePath, 'utf8')).entries;
    await writeFile(filePath, JSON.stringify({ version: 1, entries: [row('a'), row('b'), row('c')] }));
    const entries = new Map();
    const options = { filePath, entries, version: 1, maxEntries: 3, readFile: read,
      readRunning: async () => ({ a: true }), busyHere: id => id === 'b' };
    const local = createDispatchResultStore(options);
    const other = new Map();
    const peer = createDispatchResultStore({ ...options, entries: other });
    const loading = local.load();
    assert.equal(local.load(), loading);
    await Promise.all([loading, peer.load()]);
    assert.ok(hasSettled({ ...row('a'), waiting: {} }));
    assert.equal(hasSettled({ ...row('a'), checkIn: {} }), false);
    await local.register(row('d'));
    assert.deepEqual([...entries.keys()], ['a', 'b', 'd']);
    assert.equal((await stat(filePath)).mode & 0o777, 0o600);
    other.get('c').promptedAt = 2;
    await assert.rejects(peer.persist(['c']), /changed in another server/);
    assert.equal(other.has('c'), false);
    const sent = { ...row('d'), id: 'merged', dispatchedAt: 4, asked: [{ id: 'question' }] };
    assert.deepEqual(await local.register(sent), { id: 'd' });
    assert.equal(entries.get('d').awaitingTurn, true);
    await assert.rejects(local.register(row('e')), /too many saved/);
    const current = entries.get('a');
    current.promptedAt = 10;
    const first = local.persist(['a', 'a']);
    current.promptedAt = 11;
    await Promise.all([first, local.persist(['a']), local.flush()]);
    assert.equal((await read())[0].promptedAt, 11);
    assert.equal(await peer.noteSent({ ...sent, dispatchedAt: 5 }), true);
    assert.equal(other.get('d').promptedAt, 5);
    entries.set('conflict', { ...row('a'), id: 'conflict' });
    await assert.rejects(local.persist(['conflict']), /owns this follower/);
    assert.equal(entries.has('conflict'), false);
    return await read();
  } finally { await rm(dir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Dispatch snapshots, peer changes, admission, queued revisions, follower conflicts and file mode match');
