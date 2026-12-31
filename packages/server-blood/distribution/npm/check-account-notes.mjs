import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/adapters', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/adapters/${name}.js`);
const { createNotesTodosSyncAdapters } = await load('notes');
const { isPortableRepoSource } = await load('library-source');
const { mergeLoop } = await load('loop-merge');
const { fileItem, jsonItem } = await load('support');
assert.equal(isPortableRepoSource('https://example.test/a/b#main'), true);
assert.equal(isPortableRepoSource('../a/b'), false);
const scope = `git_${'b'.repeat(32)}`;
const calls = [];
const values = {
  notes: { id: 'n', body: 'note', createdAt: 1, updatedAt: 3, source: 'manual', pinned: false },
  todos: { id: 't', text: 'todo', createdAt: 1, completed: true, dependsOn: ['a'] },
};
const adapters = createNotesTodosSyncAdapters({
  projectIdentityRuntime: {
    identityIds: () => [scope], projectIdsWithIdentity: () => ['z', 'a'], storageIdOf: () => scope,
  },
  projectContextRuntime: {
    async readPersonalEntries(project, ns) { return project === 'a' ? null : [values[ns]]; },
    async importPersonalEntry(project, ns, id, value, matches, available) {
      calls.push([project, ns]);
      if (project === 'a') return 'unavailable';
      assert.equal(id, values[ns].id);
      assert.deepEqual(value, values[ns]);
      return matches(values[ns]) && available() ? 'applied' : 'changed';
    },
  },
});
for (const adapter of adapters) {
  const { key } = (await adapter.list()).items[0];
  const { item, revision } = await adapter.read(key);
  const op = { type: 'put', key, scope, item, expectedRevision: revision };
  assert.equal((await adapter.apply([op]))[0].revision, revision);
  if (adapter.namespace === 'todos') {
    const invalid = { ...op, item: jsonItem({ ...values.todos, dependsOn: ['a', 'a'] }) };
    assert.equal((await adapter.apply([invalid]))[0].result, 'rejected');
  }
}
assert.deepEqual(calls, [['a', 'notes'], ['z', 'notes'], ['a', 'todos'], ['z', 'todos']]);
const loop = (a, b) => fileItem(Buffer.from(`---\na: ${a}\nb: ${b}\n---\ntext`));
const combined = mergeLoop({
  base: loop(1, 1),
  local: { item: loop(2, 1), t: 1, device: 'a' },
  remote: { item: loop(1, 2), t: 2, device: 'b' },
});
assert.equal(combined.type, 'merged');
assert.deepEqual(combined.item, loop(2, 2));
console.log(JSON.stringify({ calls, loop: Buffer.from(combined.item.body).toString() }));
