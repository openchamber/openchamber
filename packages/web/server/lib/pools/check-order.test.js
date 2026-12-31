import { expect, it } from 'vitest';
import { claim, create, mutate, settle } from './queue.js';
import { runSquad } from './squad-flow.test-support.js';

const task = (key, extra) => ({ key, brief: key, ...extra });
const squad = tasks => create('owner', '/project', { goal: 'Ship', approvedModels: ['p/m'], tasks });
const proof = task('proof', { verifies: 'author' });
const step = task('git-run', { dependsOn: ['author'] });

it('accepts a revised unstarted check alongside its new prerequisite', () => runSquad(null, async ({ act, prompts, idle, tick, report, saved }) => {
  const plan = tasks => act('report.send', { state: 'done', summary: 'Plan', tasks }, prompts.at(-1));
  await plan([task('author'), proof]);
  await idle(prompts[0]);
  await act('squad.message', { text: 'Insert a step' });
  await tick();
  await plan([{ ...proof, dependsOn: [step.key] }, step]);
  await idle(prompts[2]);
  expect(saved().tasks.filter(t => t.key === 'proof')).toHaveLength(1);
  await report(prompts[1], 'Built');
  await idle(prompts[1]);
  expect(prompts[3].text).toContain('Task git-run');
  await report(prompts[3], 'Prepared');
  await idle(prompts[3]);
  expect(prompts[4].text).toContain('Task proof');
}, 2, true));

it('runs an intermediate task before the check and keeps the downstream gate', () => {
  const pool = squad([task('author'), step, { ...proof, dependsOn: ['git-run', 'author'] }, task('ship', { dependsOn: ['author'] })]);
  for (const key of ['author', 'git-run', 'proof', 'ship']) {
    const next = claim(pool, new Map());
    expect(next.key).toBe(key);
    expect(claim(pool, new Map())).toBeUndefined();
    settle(pool, next, JSON.stringify({ summary: 'Built', evidence: ['OK'], outcome: 'pass' }));
  }
});

it('explains how to repair real cycles and late checks', () => {
  expect(() => squad([task('author'), { ...step, dependsOn: ['proof'] }, { ...proof, dependsOn: ['git-run'] }])).toThrow(/Circular dependency:.*dependsOn.*verifies/);
  const pool = squad([task('author'), step]);
  settle(pool, claim(pool, new Map()), JSON.stringify({ summary: 'Built', evidence: ['OK'] }));
  claim(pool, new Map());
  expect(() => mutate(pool, 'squad.enqueue', { tasks: [proof] })).toThrow(/git-run.*dependsOn/);
});
