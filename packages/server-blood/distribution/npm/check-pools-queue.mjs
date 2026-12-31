import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/pools/${name}.js`)));
const [deps, reasons, wait, status, projection] = await Promise.all(['dependencies', 'queue-reasons', 'member-wait', 'status', 'projection'].map(load));
const profile = { name: 'execute', model: 'p/m', limit: 1 };
const base = { role: 'execute', brief: 'test', resources: [], dependsOn: [], attempts: 1 };
const a = { ...base, key: 'a', state: 'done', outcome: 'pass', accepted: false, summary: 'ready', spent: { tokens: 4, cost: 1, missing: false } };
const b = { ...base, key: 'b', state: 'queued', dependsOn: ['a'], resources: ['checkout'], queuedAt: 6 };
const verify = { ...base, key: 'verify', state: 'queued', verifies: 'a', dependsOn: ['b'] };
const manager = { ...base, key: 'coordinator', state: 'running', question: 'confirm', attempt: { profile, admitted: true } };
const c = { ...base, key: 'c', state: 'running', attempt: { profile, sessionId: 's', admitted: true, parked: true,
  waitSince: 7, updates: [{ state: 'waiting', summary: 'help', waitingOn: ['verify'] }] } };
const pool = { owner: 'o', poolId: 'pool_id', limit: 1, state: 'running', roles: [profile], requests: [], tasks: [a, b, verify, c, manager] };
assert.equal(deps.verifierOf(pool, 'a'), verify);
assert.equal(deps.canAnalyze(pool, a), false);
assert.deepEqual(deps.dependenciesFor(pool, b), ['a']);
assert.equal(deps.dependencyMet(pool, b, 'a'), true);
wait.checkWait(pool, b, ['unknown', 'a']);
let cycle;
assert.throws(() => wait.checkWait(pool, b, ['c']), error => { cycle = error.message; return error instanceof Error && cycle.includes('neither'); });
const problems = deps.impossibleDependencies({ tasks: [b, { ...a, closed: 'closed' }, { ...verify, dependsOn: ['absent'] }] });
assert.ok(problems.some(line => line.includes('absent is missing')));
const plans = [{ owner: 'o', id: 'pool_other', title: 'Build', workers: [{ title: 'Check', resources: ['checkout'] }] }];
assert.equal(reasons.occupiedNames('other', plans).get('checkout').name, 'checkout');
const calls = [];
function read() {
  const value = status.poolStatus(pool, plans, (...args) => { calls.push(args); return { tokens: 12, cost: 2, updatedAt: 51 }; }, 60010);
  assert.equal(value.tasks[0].spent, a.spent);
  assert.equal(value.tasks[1].resources, b.resources);
  assert.equal(value.tasks[3].waitingOn, c.attempt.updates[0].waitingOn);
  assert.deepEqual(value.tasks[1].waitingFor.map(entry => entry.reason), ['resource']);
  assert.equal(value.tasks[1].why, '"checkout" held by "Check" in "Build"');
  assert.equal(value.queued, 3);
  if (process.argv[3] !== '--reference') assert.equal(value.free, 0);
  const { free, ...current } = value;
  // 2.12.1 always returns the array. The current upstream omits an empty one.
  return { ...current, tasks: value.tasks.map(({ resources, ...task }) => {
    if (process.argv[3] !== '--reference') assert.ok(Array.isArray(resources));
    return resources?.length ? { ...task, resources } : task;
  }) };
}
const running = read();
c.attempt.providerStall = { since: 2, at: 5, error: 'slow' };
const stalled = read();
const failed = new Error('usage');
assert.throws(() => status.poolStatus(pool, plans, () => { throw failed; }, 0), error => error === failed);
assert.deepEqual(calls, [['s', null], ['s', null]]);
console.log(JSON.stringify({ running, stalled, totals: projection.taskTotals(pool), summary: projection.projection(pool), cycle, problems }));
