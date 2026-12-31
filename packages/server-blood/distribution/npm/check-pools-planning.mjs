import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/pools/${name}.js`)));
const [titles, plan, contracts] = await Promise.all(['titles', 'plan-changes', 'contracts'].map(load));
const input = contracts.taskDefinition.parse({ key: 'a', title: 'Task 2', brief: 'a: Fix work; copy', dependencyConditions: { b: 'pass' } });
const prior = { ...input, brief: 'previous', state: 'queued', attempts: 0 };
const pool = { requests: [], poolId: 'pool_id', goal: 'Task 3: Update labels', roles: [{ name: 'execute', model: 'p/m' }], approvedModels: ['p/m'], tasks: [prior] };
assert.equal(titles.namePool(pool), pool);
assert.equal(pool.title, 'Update labels');
plan.validateAssignments(pool, new Map([['a', prior]]));
const iterator = plan.planChanges(pool, [input, { ...input }], 'coordinator');
const next = iterator.next().value;
assert.equal(next.prior, prior);
assert.equal(next.input, input);
assert.equal(next.fields.dependsOn, input.dependsOn);
assert.deepEqual(input.dependsOn, ['b']);
assert.throws(() => iterator.next(), /only one task/);
assert.throws(() => Array.from(plan.planChanges(pool, [{ ...input, key: 'coordinator' }])), /own session/);
assert.throws(() => plan.validateAssignments({ ...pool, approvedModels: [] }, new Map()), /Model not approved/);
const cases = ['Task 123', 'task_001', 'Task #4: Build for /', 'Перевірка даних та (', 'A'.repeat(60) + ' and more',
  '🎨'.repeat(65), 'Project path\nsecond', 'a: Plan, notes', 'a title. end', 'Task 12. Quick fix', 'ses_123 more'];
const names = cases.map(text => [titles.readable(text, 'a'), titles.deriveTitle(text, 'a'), titles.taskTitle({ brief: text, key: 'a' })]);
console.log(JSON.stringify({ names, next, pool }));
