import assert from 'node:assert/strict';
import * as fsPromises from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const file = 'lib/project-context/imports.js';
async function exercise(source) {
  const { createContextImports } = await import(pathToFileURL(source).href);
  const dir = await fsPromises.mkdtemp(join(tmpdir(), 'plan-import-'));
  try {
    let context = { plans: [], planSessions: {}, notes: [], todos: [{ id: 'a', text: 'one' }, { id: 'b', text: 'two', dependsOn: ['a'] }] };
    let failure = false;
    const guard = () => true;
    const lock = async (_, run) => run();
    const api = createContextImports({
      fsPromises, plansDirFor: () => dir, withWriteLock: lock, withContextLock: lock,
      readLocalContext: async () => context, notesTodosFileFor: async () => null,
      writePersonalContext: async (_, next) => {
        if (failure) throw new Error('interrupted');
        context = next;
      },
      planExists: async () => false,
      assertTodoGraph: () => assert.fail('Invalid todo reached writer'),
    });
    const dependent = await api.importPersonalEntry('p', 'todos', 'a', null, current => current === context.todos[0], guard);
    assert.equal(dependent, 'missing-dependency');
    const plan = { id: 'id', file: 'plan.md', title: 'Title', shared: false, createdAt: 1 };
    const write = raw => api.importPersonalPlan('p', 'id', { plan, raw }, guard, guard);
    assert.equal(await write('previous'), 'applied');
    failure = true;
    await assert.rejects(write('interrupted'), /interrupted/);
    assert.equal((await api.readPersonalPlan('p', 'id')).raw, 'previous');
    assert.deepEqual(await fsPromises.readdir(dir), ['plan.md']);
    const listed = await api.listPersonalPlans('p');
    assert.equal(listed[0].plan, context.plans[0]);
    assert.match(listed[0].stamp, /^\d+:\d+:\d+:\d+$/);
    failure = false;
    const stale = await api.importPersonalPlan('p', 'id', null, () => false, guard);
    assert.equal(stale, 'changed');
    const removed = await api.importPersonalPlan('p', 'id', null, guard, guard);
    assert.deepEqual(await fsPromises.readdir(dir), []);
    return { dependent, stale, removed, context };
  } finally {
    await fsPromises.rm(dir, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${file}`)), await exercise(resolve(reference, file)));
console.log('Personal context import keeps dependent todos and restores the plan on interrupted writes');
