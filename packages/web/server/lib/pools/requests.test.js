import { expect, it, vi } from 'vitest';
import { coordinatorPrompt } from './coordinator.js';
import { runSquad } from './squad-flow.test-support.js';

const task = { key: 'build', brief: 'Build', resources: ['cache'] };
const plan = tasks => ({ state: 'done', summary: 'Plan', tasks });
const other = { outcome: 'Other', authority: 'Choose tools' };
const manual = [{ ...other, key: 'check' }];
it.each(['manual', 'not met', 'crash'])('wakes on %s while another squad keeps running', mode =>
  runSquad(mode === 'manual' ? manual : null, async ({ call, act, idle, prompts, tick, notes, flush }) => {
    await call('squad.create', { ...other, tasks: manual });
    await tick();
    prompts[1].session.state.active = true;
    await act('report.send', mode === 'not met'
      ? { state: 'done', summary: 'Missing compiler', result: { conclusion: 'not met', remaining: 'Compile' }, evidence: ['No compiler'] }
      : { state: 'failed', summary: 'Missing compiler' }, prompts[0]);
    await idle(prompts[0]);
    await flush();
    expect(notes.filter(n => n.text.includes('Missing compiler'))).toHaveLength(1);
    expect(prompts[1].session.state.active).toBe(true);
    await vi.advanceTimersByTimeAsync(7200000);
    expect(notes.filter(n => n.text.includes('Missing compiler'))).toHaveLength(1);
  }, 2, true));

it('serializes two coordinators using one named resource', () => runSquad(null, async ({ call, act, idle, prompts, tick, report }) => {
  await call('squad.create', other);
  await tick();
  for (const w of prompts.slice()) {
    await act('report.send', plan([task]), w);
    await idle(w);
  }
  expect(prompts).toHaveLength(3);
  expect(prompts[2].text).toContain('Reserved this turn: cache');
  await report(prompts[2], 'Built');
  await idle(prompts[2]);
  expect(prompts.some(p => p.poolId === prompts[1].poolId && p.text.includes('Reserved this turn: cache'))).toBe(true);
}, 2, true));

it('allows 200 real tasks plus coordination and messages', () => runSquad(null, async ({ act, idle, prompts, squads, saved }) => {
  await act('report.send', plan(Array.from({ length: 200 }, (_, i) => ({ ...task, key: `part${i}` }))), prompts[0]);
  await idle(prompts[0]);
  await act('squad.message', { text: 'Remember this' });
  await act('squad.message', { to: { task: 'part0' }, text: 'Check cache' });
  await act('squad.message', { to: { role: 'execute' }, text: 'Use the cache' });
  expect(saved().tasks).toHaveLength(201);
  expect(squads().squads[0].status.total).toBe(200);
}, 2, true));

it.each([5, 30, 70])('bounds history with %i previous tasks', n => runSquad(null, async ({ saved }) => {
  const pool = saved();
  const manager = pool.tasks[0];
  pool.requests.unshift({ batch: 1, outcome: 'Audit', result: { conclusion: 'partly', remaining: 'Fix issues' } });
  pool.requests[1].batch = 2;
  for (let i = 0; i < n; i++) pool.tasks.push({ key: `old${i}`, batch: 1, state: 'done', attempts: 1, outcome: 'pass',
    summary: 'X'.repeat(500), evidence: Array(3).fill('Y'.repeat(240)), accepted: true });
  const planning = coordinatorPrompt(pool, manager, true);
  pool.tasks.push({ key: 'current', batch: 2, state: 'done', attempts: 1, summary: 'Built', evidence: ['Tested'] });
  const conclusion = coordinatorPrompt(pool, manager, true);
  console.info('Previous tasks, planning and concluding characters:', n, planning.length, conclusion.length);
  expect(planning.includes('old0')).toBe(false);
  expect(planning).toContain('Fix issues');
  expect(conclusion).toContain('Tested');
}, 2, true));

it('lets the coordinator read prior batches and task details on demand', () => runSquad(null, async ({ call, act, idle, prompts, tick, report, squadId }) => {
  await act('report.send', plan([task]), prompts[0]);
  await idle(prompts[0]);
  await report(prompts[1], 'Old evidence', { findings: [{ id: 'bug', title: 'Issue', detail: 'Still open' }] });
  await idle(prompts[1]);
  await act('report.send', { state: 'done', summary: 'Built', evidence: ['OK'], result: { conclusion: 'met' } }, prompts[2]);
  await idle(prompts[2]);
  await call('squad.enqueue', { squadId, ...other });
  await tick();
  const manager = prompts.at(-1);
  expect((await act('squad.result', { batch: 1 }, manager)).result.summary).toBe('Built');
  expect(JSON.stringify(await act('squad.result', { key: 'build' }, manager))).toContain('Old evidence');
  expect(manager.text).toContain('Still open');
  expect(manager.text).not.toContain('Old evidence');
}, 2, true));
