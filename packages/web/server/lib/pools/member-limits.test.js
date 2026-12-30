import { expect, it } from 'vitest';
import { poolSchema } from './contracts.js';
import { claim, create, mutate } from './queue.js';
import { runSquad } from './squad-flow.test-support.js';
import { poolDemand } from './review.js';
import { openOrchestrator } from '../orchestrator/database.js';

const spec = { goal: 'Release', authority: 'Build', approvedModels: ['fixture/approved'] };
const parts = ['one', 'two', 'three'].map(key => ({ key, brief: key }));

it('lets the coordinator answer another member while the lead reviews a reserved result', () => runSquad(null, async ({ act, prompts, report, idle, saved }) => {
  await act('report.send', { state: 'done', summary: 'Build', tasks: [{ ...parts[0], requireAcceptance: true }, parts[1]] }, prompts[0]);
  await idle(prompts[0]);
  await report(prompts[1], 'Built one');
  await idle(prompts[1]);
  expect(prompts).toHaveLength(3);
  await act('report.send', { state: 'needs-decision', summary: 'Compiler', question: 'Which version?' }, prompts[2]);
  await idle(prompts[2]);
  expect(prompts[3]?.id).toBe(prompts[0].id);
  await act('report.send', { state: 'done', summary: 'Version', decisions: [{ key: 'two', answer: 'Stable' }] }, prompts[3]);
  await idle(prompts[3]);
  expect(saved().tasks[1].accepted).toBe(false);
  expect(prompts[4].text).toContain('Stable');
}, 2, true));

it('reports only members in the lead concurrency review', () => runSquad(null, async ({ saved }) => {
  const pool = saved();
  expect(poolDemand(openOrchestrator(pool.directory), pool.owner, pool.poolId, pool.revision).running).toBe(0);
}, 2, true));

it('defaults to eight, retains stored limits and accepts up to 32 for members and roles', () => {
  const pool = create('owner', '/project', spec);
  expect(pool.limit).toBe(8);
  expect(poolSchema.parse({ ...pool, limit: 4 }).limit).toBe(4);
  const configure = (limit, role) => mutate(pool, 'squad.configure', { limit, roles: [{ name: 'execute', model: 'fixture/approved', limit: role }] });
  configure(32, 32);
  expect(poolSchema.parse(pool).limit).toBe(32);
  expect(() => configure(33, 32)).toThrow();
  expect(() => configure(32, 33)).toThrow();
});

it.each([true, false])('keeps coordinator and read-only replies outside both limits, coordinator first: %s', first => {
  const pool = create('owner', '/project', { ...spec, limit: 2, roles: [{ name: 'execute', model: 'fixture/approved', limit: 2 }] });
  mutate(pool, 'squad.enqueue', { tasks: parts });
  const [manager, one, two, three] = pool.tasks;
  const reply = { ...three, key: 'reply', replyTo: 'previous' };
  pool.tasks.push(reply);
  const start = task => claim(pool, new Map(), undefined, task);
  for (const task of first ? [manager, reply, one, two] : [one, two, manager, reply]) expect(start(task)).toBe(task);
  expect(start(three)).toBeUndefined();
});

it('refills a vacancy and starts an implicit accepted dependency without a coordinator pass', () => runSquad(null, async ({ act, prompts, report, idle, saved }) => {
  await act('report.send', { state: 'done', summary: 'Build', tasks: [...parts, { key: 'four', brief: 'Ship', dependsOn: ['two'] }] }, prompts[0]);
  await idle(prompts[0]);
  await report(prompts[1], 'Built one');
  await idle(prompts[1]);
  expect(prompts[3].text).toContain('Task three');
  await report(prompts[2], 'Built two');
  await idle(prompts[2]);
  expect(prompts[4].text).toContain('Task four');
  expect(saved().tasks[0].attempts).toBe(1);
}, 2, true));

it('reads a squad stored before the empty-pass count, with its old total of passes', () => {
  const pool = create('owner', '/project', { goal: 'Ship it', authority: 'Decide the method', approvedModels: ['fixture/approved'] });
  const stored = JSON.parse(JSON.stringify(pool));
  stored.requests[0].passes = 7;
  expect(poolSchema.parse(stored).requests[0].outcome).toBe('Ship it');
});
