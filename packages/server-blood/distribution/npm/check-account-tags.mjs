import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import * as fs from 'node:fs/promises';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications', `${name}.js`))
  : `@openchamber/web/server/lib/notifications/${name}.js`);
const { createPushTags, createDiskPushTagsStore } = await load('push-tags');
const { createSessionParents } = await load('session-parents');
const root = await fs.mkdtemp(path.join(tmpdir(), 'push-tags-'));
try {
  const store = createDiskPushTagsStore(path.join(root, 'tags.json'));
  assert.equal(await store.read(), null);
  const claim = { sessionId: 'child', native: true, nid: '1' };
  await store.write({ open: [['tag', claim]], cleared: Array.from({ length: 22 }, (_, i) => [`tag${i}`, `tag${i}@1`]) });
  const cleared = [];
  const writes = [];
  const tags = createPushTags({ read: store.read, async write(state) { writes.push(state); } }, value => cleared.push(value));
  await tags.restored;
  assert.equal(tags.clearEntriesForPush('other', false).length, 20);
  const old = tags.open.get('tag');
  const provisional = await tags.claimTag('tag', { sessionId: 'child' });
  assert.equal(tags.open.get('tag'), provisional);
  tags.release('tag', provisional);
  assert.equal(tags.open.get('tag'), old);
  const viewed = new Map([['tag', { ...old }]]);
  const next = tags.claimRestoredTag('tag', { sessionId: 'child', cause: 'new' });
  tags.recordDelivery(next, false);
  const webId = next.nid;
  assert.equal(next.nativeNid, '1');
  tags.countBadge('tag');
  tags.clear(['tag'], viewed);
  assert.equal(next.nid, webId);
  assert.equal(next.native, false);
  assert.deepEqual(cleared, [{ tags: ['tag@1'], badge: 0 }]);
  await tags.clearTag('tag', 'other');
  assert.equal(tags.isCurrent('tag', next), true);
  await tags.clearTag('tag', 'new');
  assert.equal(tags.open.has('tag'), false);
  assert.ok(writes.length);
  const reads = [];
  const parents = createSessionParents(async (id, dir, space) => {
    reads.push([id, dir, space]);
    return { id, parentID: 'disk' };
  });
  parents.observe({ type: 'session.created', properties: { info: { parentID: 'event' } } }, 'child', '/a', null);
  assert.equal(await parents.parentIdOf('child', '/a', null), 'event');
  assert.equal(await parents.parentIdOf('child', '/a', 'other'), 'disk');
  assert.equal(await parents.parentIdOf('child', '/a', 'other'), 'disk');
  assert.equal(reads.length, 1);
  console.log(JSON.stringify({ cleared, reads, remaining: tags.open.size }));
} finally {
  await fs.rm(root, { force: true, recursive: true });
}
