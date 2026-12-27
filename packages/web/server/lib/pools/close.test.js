import { expect, it } from 'vitest';
import { claim, create, dependenciesFor, dependencyMet, mutate, settle } from './queue.js';
import { taskInputs } from './results.js';

const partial = { outcome: 'partial', summary: 'Offset differs in React too', findings: [{ id: 'offset', title: 'Offset', detail: '2 px' }] };
const pass = { outcome: 'pass', summary: 'Fixed', evidence: ['log'] };

const squad = (tasks) => create('owner', '/repo', { goal: 'Fix', approvedModels: ['p/m'], limit: 8, tasks });
const task = (pool, key) => pool.tasks.find((item) => item.key === key);
const run = (pool, key, report) => {
  claim(pool, new Map(), undefined, task(pool, key));
  settle(pool, task(pool, key), JSON.stringify({ evidence: [], ...report }));
};
const close = (pool, key, more = {}) => mutate(pool, 'squad.resolve', { key, decision: 'close', reason: 'Passed to the engine owner', ...more });

it('closes a partial check nobody waits for, and takes the work it checked', () => {
  const pool = squad([{ key: 'fix', brief: 'Fix' }, { key: 'check', brief: 'Check', verifies: 'fix' }]);
  run(pool, 'fix', pass);
  run(pool, 'check', partial);
  expect(task(pool, 'check').question).toBeDefined();
  close(pool, 'check');
  expect(task(pool, 'check')).toMatchObject({ state: 'done', outcome: 'partial', accepted: true, closed: 'Passed to the engine owner' });
  expect(task(pool, 'check').question).toBeUndefined();
  expect(task(pool, 'fix').accepted).toBe(true);
  expect(pool.outbox.filter(({ kind }) => kind === 'question')).toEqual([]);
  expect(() => close(pool, 'check')).toThrow('already closed');
});

it('names the work that waits and does with it what the owner chose', () => {
  const tasks = [{ key: 'audit', brief: 'Audit' }, { key: 'merge', brief: 'Merge', dependsOn: ['audit'] }, { key: 'ship', brief: 'Ship', dependsOn: ['merge'] }];
  const started = squad(tasks);
  run(started, 'audit', partial);
  expect(() => close(started, 'audit')).toThrow('Work waits for audit: merge. Add dependents:"start"');
  expect(task(started, 'audit').closed).toBeUndefined();
  close(started, 'audit', { dependents: 'start' });
  expect(taskInputs(started, task(started, 'merge'))).toContain('"closedByOwner":"Passed to the engine owner"');
  run(started, 'merge', pass);
  expect(task(started, 'merge')).toMatchObject({ state: 'done', accepted: true });

  const cancelled = squad(tasks);
  run(cancelled, 'audit', partial);
  close(cancelled, 'audit', { dependents: 'cancel' });
  expect(cancelled.tasks.map(({ state }) => state)).toEqual(['done', 'cancelled', 'cancelled']);
  expect(cancelled.state).toBe('done');
  expect(cancelled.outbox.filter(({ kind }) => kind === 'result')).toHaveLength(1);
});

it('closes a failed task and refuses what has another way out', () => {
  const pool = squad([{ key: 'probe', brief: 'Probe' }, { key: 'good', brief: 'Good', requireAcceptance: true }, { key: 'later', brief: 'Later' }]);
  run(pool, 'probe', { state: 'failed', summary: 'No device' });
  run(pool, 'good', pass);
  expect(task(pool, 'probe').state).toBe('blocked');
  close(pool, 'probe');
  expect(task(pool, 'probe')).toMatchObject({ state: 'done', outcome: 'fail', accepted: true });
  expect(() => close(pool, 'good')).toThrow('squad.accept');
  expect(() => close(pool, 'later')).toThrow('decision "cancel"');
  expect(pool.state).toBe('running');
});

it('cancels waiting work of a blocked task also when it would take any result', () => {
  const pool = squad([{ key: 'audit', brief: 'Audit' }, { key: 'sum', brief: 'Sum', dependsOn: ['audit'], dependencyConditions: { audit: 'result' } }]);
  run(pool, 'audit', { state: 'needs-decision', summary: 'Which one?', question: 'Which one?' });
  expect(() => close(pool, 'audit')).toThrow('Work waits for audit: sum');
  close(pool, 'audit', { dependents: 'cancel' });
  expect(task(pool, 'sum').state).toBe('cancelled');
  expect(task(pool, 'audit')).toMatchObject({ state: 'done', outcome: 'blocked', accepted: true });
  expect(pool.outbox.at(-1).text).toContain('audit (blocked, closed by the owner)');
});

it('starts work that asked for a pass only when the owner chose so', () => {
  const needs = (key) => ({ key, brief: key, role: 'execute', dependsOn: ['audit'], dependencyConditions: { audit: 'pass' } });
  const pool = squad([{ key: 'audit', brief: 'Audit' }, needs('ship')]);
  run(pool, 'audit', { outcome: 'fail', summary: 'Broken', evidence: ['log'] });
  close(pool, 'audit', { dependents: 'start' });
  mutate(pool, 'squad.enqueue', { tasks: [needs('later')] });
  expect(dependencyMet(pool, task(pool, 'ship'), 'audit')).toBe(true);
  expect(dependencyMet(pool, task(pool, 'later'), 'audit')).toBe(false);
});

it('leaves closed work closed whatever its check says, and holds nobody for that check', () => {
  for (const outcome of ['fail', 'partial', 'pass']) {
    const pool = squad([{ key: 'fix', brief: 'Fix' }, { key: 'check', brief: 'Check', verifies: 'fix' }, { key: 'next', brief: 'Next', dependsOn: ['fix'] }]);
    run(pool, 'fix', partial);
    close(pool, 'fix', { dependents: 'start' });
    expect(dependenciesFor(pool, task(pool, 'next')).every((key) => dependencyMet(pool, task(pool, 'next'), key))).toBe(true);
    run(pool, 'check', { ...pass, outcome });
    expect(task(pool, 'fix')).toMatchObject({ state: 'done', accepted: true, closed: 'Passed to the engine owner' });
  }
});

it('asks for the acceptance of work whose check was cancelled with the rest', () => {
  const pool = squad([{ key: 'fix', brief: 'Fix' }, { key: 'env', brief: 'Env' }, { key: 'check', brief: 'Check', verifies: 'fix', dependsOn: ['env'] }, { key: 'next', brief: 'Next', dependsOn: ['fix'] }]);
  run(pool, 'fix', pass);
  run(pool, 'env', partial);
  close(pool, 'env', { dependents: 'cancel' });
  expect(pool.tasks.map(({ state }) => state)).toEqual(['done', 'done', 'cancelled', 'queued']);
  expect(pool.outbox).toMatchObject([{ kind: 'question', key: 'fix' }]);
});
