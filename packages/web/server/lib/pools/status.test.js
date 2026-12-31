import { expect, it } from 'vitest';
import { claim, create, eligibleTasks, heldResources, mutate, projection, settle } from './queue.js';
import { poolStatus } from './status.js';

const goal = { goal: 'Inspect the release', approvedModels: ['provider/approved'] };
const none = () => null;
const waits = (status) => Object.fromEntries(status.tasks.map(task => [task.key, task.waitingFor]));
const why = (status) => Object.fromEntries(status.tasks.map(task => [task.key, task.why]));

it('names every reason a queued task waits, and calls claimable exactly what the scheduler would claim', () => {
  const pool = create('owner', '/project', {
    ...goal, limit: 3, roles: [{ name: 'verify', model: 'provider/approved', limit: 1 }],
    tasks: [
      { key: 'check', brief: 'Check', role: 'verify' },
      { key: 'recheck', brief: 'Check again', role: 'verify' },
      { key: 'ship', brief: 'Ship', dependsOn: ['check'] },
      { key: 'seed', brief: 'Seed', resources: ['db'] },
      { key: 'free', brief: 'Free' },
    ],
  });
  claim(pool, new Map()).attempt.admitted = true;
  const plans = [{ id: 'pool_other', workers: [{ key: 'migrate', resources: ['db'] }] }];
  const read = () => poolStatus(pool, plans, none, Date.now());
  const scheduled = () => [...eligibleTasks(pool, heldResources(plans))].map(({ item }) => item.key);
  expect(waits(read())).toEqual({
    check: undefined,
    recheck: [{ reason: 'role-limit', role: 'verify', running: 1, limit: 1 }],
    ship: [{ reason: 'dependency', key: 'check', state: 'running' }],
    seed: [{ reason: 'resource', name: 'db', squadId: 'squad_other', key: 'migrate' }],
    free: [],
  });
  expect(read()).toMatchObject({ limit: 3, running: 1, queued: 4, claimable: 1 });
  expect(scheduled()).toEqual(['free']);

  mutate(pool, 'squad.configure', { limit: 1 });
  expect(waits(read()).free).toEqual([{ reason: 'squad-limit', running: 1, limit: 1 }]);
  expect(read()).toMatchObject({ limit: 1, running: 1, claimable: 0 });
  expect(scheduled()).toEqual([]);

  mutate(pool, 'squad.configure', { limit: 3 });
  mutate(pool, 'squad.pause');
  expect(waits(read()).free).toEqual([{ reason: 'paused' }]);
  expect(scheduled()).toEqual([]);
});

it('says which question holds a task whose dependencies are done but not accepted', () => {
  const pool = create('owner', '/project', { ...goal, tasks: [
    { key: 'arrange', brief: 'Arrange' },
    { key: 'check', brief: 'Check', verifies: 'arrange' },
    { key: 'compare', brief: 'Compare', dependsOn: ['arrange', 'check'], dependencyConditions: { arrange: 'result', check: 'result' } },
  ] });
  const report = (outcome) => settle(pool, claim(pool, new Map()), JSON.stringify({ state: 'done', outcome, summary: 'Reviewed', evidence: ['notes'] }));
  report('pass');
  report('partial');
  const status = poolStatus(pool, [], none, Date.now());
  expect(status).toMatchObject({ state: 'running', running: 0, blocked: 0, claimable: 0 });
  expect(waits(status).compare).toEqual([
    { reason: 'dependency', key: 'arrange', state: 'done', needs: 'acceptance', question: 'check' },
    { reason: 'dependency', key: 'check', state: 'done', needs: 'acceptance', question: 'check' },
  ]);
  expect(why(status).compare).toBe('Waiting for acceptance of "Arrange"; Waiting for a decision on "Check"');
});

it('says when a finished dependency needs a pass and when it needs acceptance', () => {
  const pool = create('owner', '/project', { ...goal, tasks: [
    { key: 'draft', brief: 'Draft' },
    { key: 'judged', brief: 'Judged', requireAcceptance: true },
    { key: 'publish', brief: 'Publish', dependsOn: ['draft', 'judged'], dependencyConditions: { draft: 'pass', judged: 'pass' } },
  ] });
  const report = (outcome) => settle(pool, claim(pool, new Map()), JSON.stringify({ state: 'done', outcome, summary: 'Reviewed', evidence: ['notes'] }));
  report('partial');
  report('pass');
  for (const task of pool.tasks) delete task.question;
  const status = poolStatus(pool, [], none, Date.now());
  expect(waits(status).publish).toEqual([
    { reason: 'dependency', key: 'draft', state: 'done', needs: 'pass' },
    { reason: 'dependency', key: 'judged', state: 'done', needs: 'acceptance' },
  ]);
  expect(why(status).publish).toBe('Waiting for a pass on "Draft"; Waiting for acceptance of "Judged"');
});

it('says a check waits for a pass on the work it verifies', () => {
  const pool = create('owner', '/project', { ...goal, tasks: [
    { key: 'arrange', brief: 'Arrange' }, { key: 'check', brief: 'Check', verifies: 'arrange' },
  ] });
  settle(pool, claim(pool, new Map()), JSON.stringify({ state: 'done', outcome: 'partial', summary: 'Half', evidence: ['notes'] }));
  expect(waits(poolStatus(pool, [], none, Date.now())).check).toMatchObject([{ reason: 'dependency', key: 'arrange', state: 'done', needs: 'pass' }]);
});

it('adds the live spend of running workers and says when some of it is unknown', () => {
  const pool = create('owner', '/project', { ...goal, limit: 3, tasks: ['a', 'b', 'c', 'd'].map(key => ({ key, brief: key })) });
  const [a, b, , d] = pool.tasks;
  for (let i = 0; i < 3; i++) claim(pool, new Map());
  const now = 10_000_000;
  a.attempt.sessionId = 'ses_a';
  a.attempt.claimedAt = now - 150_000;
  a.attempt.progressAt = now - 90_000;
  a.spent = { tokens: 100, cost: 1, missing: false };
  b.attempt.sessionId = 'ses_b';
  b.attempt.placed = { nodeId: 'node1', name: 'Linux', directory: '/nodes/node1/repo' };
  d.queuedAt = now - 60_000;
  const asked = [];
  const status = poolStatus(pool, [], (id, nodeId) => {
    asked.push([id, nodeId]);
    return nodeId ? null : { tokens: 50, cost: 0.5, updatedAt: now - 30_000 };
  }, now);
  expect(asked).toEqual([['ses_a', null], ['ses_b', 'node1']]);
  expect(status.tasks[0]).toMatchObject({ runningMinutes: 2, progressAt: now - 30_000, spent: { tokens: 150, cost: 1.5, missing: false } });
  expect(status.tasks[0].starting).toBeUndefined();
  expect(status.tasks[1]).toMatchObject({ machine: 'Linux', spent: { tokens: 0, cost: 0, missing: true } });
  expect(status.tasks[2]).toMatchObject({ starting: true, spent: { missing: false } });
  expect(status).toMatchObject({ tokens: 150, cost: 1.5, spendMissing: true, oldestQueuedAt: now - 60_000 });
  expect(JSON.stringify(status)).not.toContain('"fence"');
  expect(projection(pool)).not.toHaveProperty('free');
});
