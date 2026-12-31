import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [packed, current, published] = process.argv.slice(2);
const load = async root => (await import(pathToFileURL(resolve(root, 'lib/pools/status.js')))).poolStatus;
const model = 'p/m';
const profile = { name: 'execute', model, limit: 1 };
const base = { brief: 'test', role: 'execute', resources: [], dependsOn: [], attempts: 1 };

async function exercise(root) {
  const poolStatus = await load(root);
  const spent = { tokens: 10, cost: 0.1, missing: false };
  const tasks = [
    { ...base, key: 'a', state: 'done', outcome: 'fail', summary: 'failed', finishedAt: 12, spent },
    { ...base, key: 'b', state: 'blocked', question: 'why?', decisions: [{ at: 77 }] },
    { ...base, key: 'c', state: 'running', startedAt: 6, attempt: {
      profile, sessionId: 'ses', placed: { name: 'remote', nodeId: 'n' }, worker: 'one', claimedAt: 10,
      waitSince: 12, baseline: spent, updates: [{ state: 'waiting', summary: 'x'.repeat(241), waitingOn: ['a'] }],
    } },
    { ...base, key: 'd', state: 'queued', worker: 'one', dependsOn: ['a'], resources: ['checkout'], queuedAt: 2 },
  ];
  const pool = { poolId: 'pool_id', limit: 1, state: 'paused', roles: [profile], tasks };
  const plans = [{ id: 'pool_other', workers: [{ key: 'build', resources: ['checkout'] }] }];
  const calls = [];
  const result = poolStatus(pool, plans, (...args) => { calls.push(args); return { tokens: 19, cost: 0.25, updatedAt: 51 }; }, 120010);
  assert.deepEqual(calls, [['ses', 'n']]);
  assert.equal(result.tasks[0].spent, spent);
  assert.equal(result.tasks[2].waitingOn, tasks[2].attempt.updates[0].waitingOn);
  assert.equal(result.tasks[2].runningMinutes, 2);
  assert.equal(result.summary, 'failed');
  assert.equal(result.tokens, 19);
  assert.equal(result.updatedAt, 77);
  assert.deepEqual(result.tasks[3].waitingFor.map(row => row.reason),
    ['paused', 'squad-limit', 'role-limit', 'worker', 'dependency', 'resource']);
  const failure = new Error('usage unavailable');
  assert.throws(() => poolStatus(pool, plans, () => { throw failure; }, 0), cause => cause === failure);
  return result;
}

// Replies count like any other task until a pool carries coordinator requests.
const replies = poolStatus => poolStatus({ poolId: 'pool_id', limit: 1, state: 'running', roles: [profile], tasks: [
  { ...base, key: 'work', state: 'running', attempt: { profile, admitted: false, claimedAt: 1 } },
  { ...base, key: 'answer', state: 'queued', replyTo: 'done', queuedAt: 3 },
  { ...base, key: 'done', state: 'done', outcome: 'pass' },
] }, [], () => null, 60_001);

function coordinated(poolStatus) {
  const stall = { since: 1, at: 2, error: 'overloaded' };
  const attempt = { profile, admitted: true, claimedAt: 1 };
  return poolStatus({ poolId: 'pool_id', limit: 4, state: 'running', roles: [{ ...profile, limit: 4 }], requests: [{ batch: 1, outcome: 'o', authority: 'a' }], tasks: [
    { ...base, key: 'coordinator', state: 'running', attempt },
    { ...base, key: 'busy', state: 'running', attempt },
    { ...base, key: 'parked', state: 'running', attempt: { ...attempt, parked: true, waitSince: 1, updates: [{ state: 'waiting', summary: 'needs a path' }] } },
    { ...base, key: 'stalled', state: 'running', attempt: { ...attempt, providerStall: stall } },
    { ...base, key: 'idle', state: 'running', attempt: { ...attempt, idleSince: 5 } },
    { ...base, key: 'job', state: 'running', attempt: { ...attempt, idleSince: 5, jobRunning: true } },
    { ...base, key: 'reply', state: 'queued', replyTo: 'busy', queuedAt: 1 },
    { ...base, key: 'next', state: 'queued', resources: ['checkout'], queuedAt: 9 },
  ] }, [], () => null, 60_001);
}

// The 2.12.1 fields that the current upstream omits. Everything else must match it exactly.
function split({ free, ...status }) {
  const resources = status.tasks.map(task => task.resources);
  const tasks = status.tasks.map(({ resources: names, ...task }) => names?.length ? { ...task, resources: names } : task);
  return { status: { ...status, tasks }, free, resources };
}

const ours = await load(packed);
const theirs = await load(current);
const { status: { running, ...status }, free, resources } = split(await exercise(packed));
assert.equal(running, 1);
assert.equal(free, 0);
assert.deepEqual(resources, [[], [], [], ['checkout']]);
const { running: _, ...expected } = split(await exercise(current)).status;
assert.deepEqual(status, expected);

const answer = replies(ours);
assert.deepEqual([answer.total, answer.done, answer.running, answer.queued, answer.claimable, answer.oldestQueuedAt, answer.free], [3, 1, 1, 1, 0, 3, 0]);
assert.deepEqual(answer.tasks[1].waitingFor.map(row => row.reason), ['squad-limit', 'role-limit']);

const managed = split(coordinated(ours));
assert.deepEqual(managed.status, split(coordinated(theirs)).status);
assert.equal(managed.status.running, 2);
assert.equal(managed.status.tasks[3].state, 'stalled-on-provider');
assert.equal(managed.free, 0);
assert.deepEqual(managed.resources, [[], [], [], [], [], [], [], ['checkout']]);

if (published) {
  const added = ['parked', 'working', 'why', 'reasons'];
  const old = ({ tasks, ...rest }) => ({ ...rest, tasks: tasks.map(task => Object.fromEntries(Object.entries(task).filter(([key]) => !added.includes(key)))) });
  const reference = await load(published);
  assert.deepEqual(old(await exercise(packed)), await exercise(published));
  assert.deepEqual(old(answer), replies(reference));
}
console.log('Pool status, live usage identity, callback errors and ordered blocking reasons match');
