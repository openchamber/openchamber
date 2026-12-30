import { expect, it, vi } from 'vitest';
import { runSquad } from './squad-flow.test-support.js';
import { claim, create, enqueue, mutate } from './queue.js';
import { checkPlan, coordinatorPrompt, reconcileCoordinator } from './coordinator.js';

const coordinated = scenario => runSquad(null, scenario, 2, true);
const plan = tasks => ({ state: 'done', summary: 'Plan', tasks });
const build = { key: 'build', brief: 'Build CLI' };
const check = { key: 'check', brief: 'Check CLI', dependsOn: ['build'] };

it('returns to conclude if the last member finishes between progress and idle', () => coordinated(async ({ act, prompts, idle, tick, report, saved, notes }) => {
  await act('report.send', plan([build]), prompts[0]);
  await idle(prompts[0]);
  await act('squad.message', { text: 'Check in' });
  await tick();
  await act('report.send', { state: 'progress', summary: 'Building' }, prompts[2]);
  await report(prompts[1], 'Built');
  await idle(prompts[1]);
  prompts[2].session.reportTurn('Building', 'progress');
  await vi.advanceTimersByTimeAsync(75000);
  expect(saved().tasks[0].state).toBe('running');
  expect(prompts[3].text).toContain('result:{conclusion');
  expect(notes).toEqual([]);
  prompts[3].session.endTurn('No report');
  await vi.advanceTimersByTimeAsync(75000);
  expect(saved().requests[0].emptyPasses).toBe(0);
  expect(prompts[4].text).toContain('result:{conclusion');
  prompts[4].session.endTurn('Still no report');
  await vi.advanceTimersByTimeAsync(75000);
  expect(saved().requests[0].emptyPasses).toBe(1);
}));

it('keeps an entire cancelled branch dropped if stop precedes idle', () => coordinated(async ({ act, prompts, idle, tick, saved, restart }) => {
  await act('report.send', plan([build, check, { key: 'ship', brief: 'Ship CLI', dependsOn: ['check'] }]), prompts[0]);
  await idle(prompts[0]);
  await act('squad.resolve', { key: 'build', attempt: 1, decision: 'cancel', reason: 'Superseded' });
  await act('squad.stop');
  prompts[1].session.endTurn('Interrupted');
  await tick();
  await restart();
  await act('squad.resume');
  await tick();
  expect(saved().tasks.slice(1).map(t => t.state)).toEqual(['cancelled', 'cancelled', 'cancelled']);
}));

it.each(['cancelled', 'closed', 'failed'])('asks the coordinator to repair an impossible dependency: %s', mode => {
  const pool = create('lead', '/repo', { goal: 'Release', authority: 'Build', approvedModels: ['fixture/model'] });
  const manager = pool.tasks[0];
  manager.state = 'done';
  enqueue(pool, [build, { ...check, dependencyConditions: { build: 'pass' } }].map(t => ({ role: 'execute', resources: [], dependsOn: [], ...t })), 'coordinator');
  const states = { cancelled: { state: 'cancelled' }, closed: { state: 'done', closed: 'No build' }, failed: { state: 'done', outcome: 'fail', accepted: false } };
  Object.assign(pool.tasks[1], states[mode]);
  reconcileCoordinator(pool);
  expect(manager.state).toBe('queued');
  expect(coordinatorPrompt(pool, manager, true)).toMatch(/check.*build.*re-plan or cancel/i);
  expect(() => checkPlan(pool, manager, { state: 'waiting', waitingOn: ['check'], tasks: [] })).toThrow(/re-plan or cancel/i);
});

it('keeps stored scheduling fields out of proposed work in coordinator prompts', () => coordinated(async ({ act, prompts, idle, report }) => {
  await act('report.send', plan([build]), prompts[0]);
  await idle(prompts[0]);
  await report(prompts[1], 'Built', { tasks: [{ ...check, resources: ['cache'], phases: [{ name: 'test', brief: 'Test', resources: ['device'] }] }] });
  await idle(prompts[1]);
  expect(prompts[2].text).toContain('Check CLI');
  expect(prompts[2].text).not.toContain('resources');
}));

it('keeps unaddressed messages as standing instructions in manual squads', () => runSquad([
  { key: 'build', outcome: 'Build', authority: 'Tools' }, { key: 'check', outcome: 'Check', authority: 'Tools', dependsOn: ['build'] },
], async ({ act, prompts, idle, report }) => {
  await act('squad.message', { text: 'Build Linux' });
  await report(prompts[0], 'Built');
  await idle(prompts[0]);
  expect(prompts[1].text).toContain('Build Linux');
}));

it('lets the coordinator message only its own running and queued members through the worker tool', () => coordinated(async ({ act, call, squadId, prompts, idle, tick, report, saved }) => {
  await act('report.send', plan([build, check]), prompts[0]);
  await idle(prompts[0]);
  await act('squad.message', { text: 'Fix the parser' });
  await tick();
  const manager = prompts[2];
  expect(manager.text).toContain(`To tell a member something while it works or waits, call openchamber squad.message {squadId:"${squadId}",to:{task:"key"},text}.`);
  const send = (id, task, text) => call('squad.message', { squadId: id, to: { task }, text }, manager);
  await send(squadId, 'build', 'Build Linux');
  await send(squadId, 'check', 'Check Linux');
  const other = await call('squad.create', { goal: 'Other project', tasks: [{ key: 'build', outcome: 'Build', authority: 'Tools' }] });
  await expect(send(other.squadId, 'build', 'Wrong squad')).rejects.toThrow(/squad|claim/i);
  expect((await call('squad.messages', { squadId: other.squadId })).messages).toEqual([]);
  await tick();
  expect(prompts[1].session.state.notes.some(n => n.text.includes('Build Linux'))).toBe(true);
  await report(prompts[1], 'Built');
  await idle(prompts[1]);
  const queued = prompts.find(p => p.text.includes('Task check:'));
  expect(queued.text).toContain('Check Linux');
  expect(queued.text).not.toContain('Fix the parser');
  expect(saved().instructions).toBeUndefined();
}));

it('keeps old one-off messages out of member prompts', () => {
  const pool = create('lead', '/repo', { goal: 'Release', authority: 'Build', approvedModels: ['fixture/model'] });
  pool.instructions = ['Fix old error'];
  expect(claim(pool, new Map()).attempt.prompt).toContain('Fix old error');
  enqueue(pool, [{ ...build, role: 'execute', resources: [], dependsOn: [] }], 'coordinator');
  expect(claim(pool, new Map()).attempt.prompt).not.toContain('Fix old error');
});

it('edits the queued plan in place, validates changes atomically and refuses started keys', () => coordinated(async ({ act, prompts, idle, tick, saved }) => {
  await act('report.send', plan([build, check]), prompts[0]);
  await idle(prompts[0]);
  await act('squad.message', { text: 'Revise' });
  await tick();
  const send = tasks => act('report.send', plan(tasks), prompts[2]);
  await expect(send([{ ...build, brief: 'Replace' }])).rejects.toThrow(/tell.*decision/i);
  await expect(send([{ ...check, dependsOn: ['check'] }])).rejects.toThrow(/Circular dependency/);
  expect(saved().tasks[2].brief).toBe(check.brief);
  await send([{ key: 'check', title: 'Verify Linux CLI', brief: 'Run Linux', role: 'verify', verifies: 'build' }]);
  await idle(prompts[2]);
  expect(saved().tasks).toHaveLength(3);
  expect(saved().tasks[2]).toMatchObject({ title: 'Verify Linux CLI', brief: 'Run Linux', role: 'verify', verifies: 'build', dependsOn: [], attempts: 0 });
}));

it('keeps the accepted plan when stop lands before idle, including across restart', () => coordinated(async ({ act, prompts, tick, restart, saved }) => {
  await act('report.send', plan([{ key: 'startup', brief: 'Check startup' }]), prompts[0]);
  await act('squad.stop');
  prompts[0].session.endTurn('Interrupted');
  await tick();
  expect(saved().state).toBe('stopped');
  const legacy = saved();
  delete legacy.stoppedTasks;
  legacy.tasks = legacy.tasks.slice(0, 1);
  mutate(legacy, 'squad.resume');
  expect(legacy.tasks[1]).toMatchObject({ key: 'startup', state: 'queued' });
  await restart();
  await act('squad.resume');
  await tick();
  expect(saved().tasks.filter(t => t.key === 'startup')).toMatchObject([{ state: 'running', attempts: 1 }]);
}));

it('stores facts once on interim and failed reports', () => coordinated(async ({ act, prompts, idle, tick }) => {
  await act('report.send', plan([build]), prompts[0]);
  await idle(prompts[0]);
  await act('squad.message', { text: 'Status' });
  await tick();
  for (const state of ['progress', 'waiting']) {
    await act('report.send', { state, summary: 'Working', knowledge: [state], tasks: [], decisions: [], findings: [] }, prompts[2]);
  }
  await act('report.send', { state: 'failed', summary: 'No compiler', knowledge: ['failed'] }, prompts[1]);
  await idle(prompts[1]);
  expect((await act('squad.knowledge', {})).facts.map(f => f.text)).toEqual(['progress', 'waiting', 'failed']);
}));
