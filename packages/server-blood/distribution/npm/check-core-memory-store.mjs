import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
const file = path.resolve(process.argv[2], 'build/server/lib/agent-memory/runtime.js');
const { createAgentMemoryRuntime } = await import(pathToFileURL(file));
const root = await fs.mkdtemp(path.join(tmpdir(), 'memory-'));
const global = { scope: 'global' };
const project = { scope: 'project', projectId: 'repo' };
let seq = 0;
const memory = createAgentMemoryRuntime({
  fsPromises: fs, path, projectsDirPath: path.join(root, 'projects'), userConfigRoot: root, createId: () => `item-${++seq}`,
});
const changes = [];
const unsubscribe = memory.subscribe(hint => changes.push(hint));
try {
  const [first, second] = await Promise.all([
    memory.create(global, { title: 'Build tools', body: 'autumn orange apples' }),
    memory.create(global, { title: 'Notes', body: 'blue green yellow testing', sessionId: ' source ' }),
  ]);
  assert.equal(first.entry.id, 'item-1');
  assert.equal(second.entries.length, 2);
  assert.equal(second.entry.sessionId, 'source');
  const third = await memory.create(global, { title: 'revised', body: 'build tools autumn orange' });
  assert.equal(third.replaced, true);
  assert.equal(third.entry.id, first.entry.id);
  const related = await memory.create(global, { title: 'Other', body: 'blue green winter' });
  assert.equal(related.related[0].id, second.entry.id);
  assert.equal(related.related[0], related.entries.find(row => row.id === second.entry.id));
  await assert.rejects(memory.create(global, { title: 'x', body: '💡'.repeat(1001) }), /this one is 2002/);
  assert.equal(await memory.importEntry(global, first.entry.id, null, () => false, () => true), 'changed');
  const before = (await memory.readSyncEntries(global)).entries;
  const binding = await memory.getDreamBinding(global);
  memory.beginDreamPass('pass', [{ target: global, binding }]);
  const context = { sessionId: 'pass' };
  await memory.update(global, first.entry.id, { body: 'new content' }, context);
  await memory.update(global, first.entry.id, { body: 'revised twice' }, context);
  await memory.remove(global, second.entry.id, context);
  const ended = await memory.endDreamPass('pass');
  const mutations = ended.stores.get('global').mutations;
  assert.equal(mutations.size, 2);
  assert.equal(mutations.get(first.entry.id).before.body, third.entry.body);
  assert.equal(mutations.get(first.entry.id).after.body, 'revised twice');
  await assert.rejects(memory.remove(global, first.entry.id, context), { status: 409 });
  const after = (await memory.read(global)).entries;
  await memory.recordDream(global, { lastRunAt: 12, record: { finishedAt: 12 }, snapshot: before, after }, binding);
  await memory.update(global, related.entry.id, { body: 'user edit' }, { origin: 'user' });
  assert.deepEqual(changes.at(-1), { origin: 'user' });
  const restored = await memory.undoDream(global);
  assert.equal(restored.entries.length, 3);
  assert.equal(restored.entries.find(i => i.id === first.entry.id).body, third.entry.body);
  assert.equal(restored.entries.find(i => i.id === related.entry.id).body, 'user edit');
  assert.equal(await memory.undoDream(global), null);
  unsubscribe();
  await memory.create(project, { title: 'project', body: 'body' });
  await memory.adoptProjectMemory('repo', 'target');
  assert.equal((await memory.readAll('target')).project.length, 1);
  await fs.writeFile(memory.resolveTarget(project).filePath, 'invalid');
  assert.equal((await memory.readAll('repo')).projectFailed, true);
  await fs.rename(binding.memoryFile, `${binding.memoryFile}.saved`);
  await fs.symlink(`${binding.memoryFile}.saved`, binding.memoryFile);
  assert.equal(await memory.matchesDreamBinding(global, binding), false);
  memory.beginDreamPass('changed', [{ target: global, binding }]);
  await assert.rejects(memory.remove(global, first.entry.id, { sessionId: 'changed' }), { status: 409 });
  assert.equal((await memory.endDreamPass('changed')).conflict, true);
  console.log('atomic writes, duplicate, related, CAS, passes, undo, project adoption, symlink conflict', changes.length);
} finally {
  unsubscribe();
  await fs.rm(root, { recursive: true, force: true });
}
