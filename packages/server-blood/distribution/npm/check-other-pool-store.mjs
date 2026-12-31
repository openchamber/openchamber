import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const { openOrchestrator } = await load('orchestrator/database');
  const { poolSchema } = await load('pools/contracts');
  const { createPoolStore } = await load('pools/store');
  const dir = await mkdtemp(join(tmpdir(), 'pool-db-'));
  const store = createPoolStore(dir);
  const second = createPoolStore(dir);
  const id = 'pool_x';
  const owner = 'lead';
  const profile = { name: 'execute', model: 'p/m' };
  const update = { state: 'progress', summary: 'report', knowledge: ['internal fact'] };
  const task = { key: 'a', state: 'running', brief: 'test', attempts: 2, resources: ['x'],
    phases: [{ name: 'phase', brief: 'write', resources: ['y'] }],
    history: [{ attempt: 1, model: profile.model, report: update }],
    attempt: { profile, sessionId: 'ses', fence: 'f', admitted: true, prompt: 'private', updates: [update] } };
  const pool = poolSchema.parse({
    version: 1, owner, poolId: id, goal: 'test', state: 'running', directory: '/test', limit: 3, revision: 0,
    approvedModels: [profile.model], roles: [profile], knowledge: [{ source: 'a', text: 'fact' }], outbox: [],
    tasks: [task, { key: 'b', role: 'verify', state: 'queued', brief: 'verify', dependsOn: ['a'] }],
    messages: [{ id: 1, from: 'owner', text: 'test', to: { task: 'a' }, at: 1, pending: ['a'], recipients: ['a'] }],
  });
  try {
    assert.equal(store.exists(), false);
    assert.deepEqual(store.active(), []);
    assert.deepEqual(store.owned(owner), []);
    assert.equal(store.exists(), false);
    store.transaction(save => save(pool));
    assert.equal(pool.revision, 1);
    assert.equal(pool.knowledgeNewest, 1);
    assert.equal(second.active()[0].tasks[1].legacyVerify, true);
    const plans = store.plans();
    assert.deepEqual(plans[0].workers[0].resources, ['x', 'y']);
    assert.equal(plans[0].delivery, true);
    const details = store.details(owner, id, undefined, 'a');
    assert.deepEqual(details.tasks[1].waiting, ['a']);
    assert.equal(details.details.intervals.length, 2);
    assert.equal(Object.hasOwn(details.details.updates[0], 'knowledge'), false);
    assert.equal(Object.hasOwn(details.details.history[0].report, 'knowledge'), false);
    const messages = store.details(owner, id, undefined, undefined, undefined, true);
    assert.equal(Object.hasOwn(messages.messages[0], 'pending'), false);
    assert.throws(() => store.details('other', id), { statusCode: 404 });
    assert.throws(() => store.details(owner, id, 'absent'), { statusCode: 404 });
    assert.throws(() => store.transaction(save => {
      const current = store.get(id);
      current.knowledge.push({ source: 'b', text: 'rolled back' });
      save(current);
      throw new Error('rollback');
    }), /rollback/);
    assert.equal(store.get(id).revision, 1);
    assert.equal(second.latest(id).newest, 1);
    const db = openOrchestrator(dir);
    try { db.run('DELETE FROM pool_schedule'); } finally { db.close(); }
    assert.deepEqual(second.details(owner, id, undefined, 'a'), details);
    second.transaction(save => {
      const current = second.get(id);
      current.state = 'stopped';
      save(current);
    });
    assert.equal(store.get(id).state, 'stopped');
    assert.deepEqual(store.plans(), []);
    return { details, plans, messages, owned: store.owned(owner, true), stopped: store.plans(id) };
  } finally { second.close(); store.close(); await rm(dir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Pool transactions, schedule recovery, private fields, legacy verification and cross-connection reads match');
