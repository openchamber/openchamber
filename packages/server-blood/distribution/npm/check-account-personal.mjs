import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/adapters', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/adapters/${name}.js`);
const { createMemorySyncAdapter } = await load('memory');
const { createPlansSyncAdapter, planDiff } = await load('plans');
const { jsonItem, fileItem } = await load('support');
const scope = `git_${'a'.repeat(32)}`;
let current = scope;
const projectIdentityRuntime = {
  identityIds: () => [scope],
  projectIdsWithIdentity: key => key === scope ? ['b', 'a'] : [],
  storageIdOf: id => id === 'a' ? current : null,
};
const entry = { id: 'm', title: 'test', body: 'entry', type: 'fact', createdAt: 1, updatedAt: 1 };
const memory = createMemorySyncAdapter({ projectIdentityRuntime, agentMemoryRuntime: {
  async readSyncEntries(target) { return { entries: target.scope === 'global' ? [] : [{ ...entry, flagged: true }] }; },
  async importEntry(target, id, value, matches, available) {
    assert.deepEqual(target, { scope: 'project', projectId: 'a' });
    assert.equal(id, 'm');
    assert.deepEqual(value, entry);
    if (!available()) return 'unavailable';
    return matches(entry) ? 'applied' : 'changed';
  },
} });
const key = `project/${scope}/m`;
const { item, revision } = await memory.read(key);
assert.deepEqual(item, jsonItem(entry));
const op = { type: 'put', key, scope: `project/${scope}`, item, expectedRevision: revision };
const changes = await memory.apply([op, { ...op, expectedRevision: 'stale' }, { ...op, item: jsonItem({ ...entry, flagged: true }) }]);
assert.deepEqual(changes.map(r => r.result), ['applied', 'changed', 'rejected']);
current = null;
assert.equal((await memory.apply([op]))[0].result, 'deferred');
current = scope;
const plan = { id: 'p', file: 'p.md', title: 'Plan', createdAt: 2, pinned: false };
const plans = createPlansSyncAdapter({ projectIdentityRuntime, projectContextRuntime: {
  async listPersonalPlans() { return [{ plan, stamp: 'local' }]; },
  async readPersonalPlan() { return { plan: { ...plan, shared: true }, raw: 'text' }; },
  async importPersonalPlan(project, id, value, matches, available) {
    assert.equal(project, 'a');
    assert.equal(id, 'p');
    assert.deepEqual(value, { plan, raw: 'text' });
    return matches(null) && available() ? 'applied' : 'changed';
  },
} });
const planKey = `${scope}/p`;
const listing = await plans.list();
assert.equal(plans.titleOf(planKey), 'Plan');
const stored = await plans.read(planKey);
assert.deepEqual(stored.item, fileItem(Buffer.from('text'), plan));
const applied = await plans.apply([{ ...op, key: planKey, item: stored.item, scope, expectedRevision: null }]);
assert.equal(applied[0].revision, stored.revision);
const side = value => fileItem(Buffer.from(value));
assert.equal(planDiff({ base: side('a\nb\nc'), local: side('a\nl\nc'), remote: side('a\nr\nc') }).clean, false);
console.log(JSON.stringify({ listing, applied, changes, memory: await memory.list() }));
