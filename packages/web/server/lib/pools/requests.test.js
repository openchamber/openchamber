import { expect, it, vi } from 'vitest';
import { coordinatorPrompt } from './coordinator.js';
import { mutate } from './queue.js';
import { runSquad } from './squad-flow.test-support.js';
import { squadItems, squadItem } from '../work-board/squad-items.js';

const task = { key: 'build', brief: 'Build', resources: ['cache'] };
const plan = tasks => ({ state: 'done', summary: 'Plan', tasks });
const other = { outcome: 'Other', authority: 'Choose tools' };
const manual = [{ ...other, key: 'check' }];
it('recovers unanswered questions from legacy stops and leaves answered tasks runnable', () =>
  runSquad(null, async ({ act, idle, prompts, saved, tick }) => {
    await act('report.send', plan([task, { key: 'obsolete', brief: 'Remove', dependsOn: ['build'] }]), prompts[0]);
    await idle(prompts[0]);
    await act('squad.resolve', { key: 'obsolete', decision: 'cancel', reason: 'Superseded' });
    await act('report.send', { state: 'needs-decision', summary: 'Target', question: 'Which OS?' }, prompts[1]);
    await idle(prompts[1]);
    await act('squad.stop');
    prompts[2].session.endTurn('Interrupted');
    await tick();
    const pool = saved();
    delete pool.stoppedTasks;
    const answered = structuredClone(pool);
    answered.tasks[1].decisions = [{ action: 'answer', at: Date.now() }];
    for (const record of [pool, answered]) {
      mutate(record, 'squad.resume');
      expect(record.tasks[2].state).toBe('cancelled');
    }
    expect(pool.tasks[1]).toMatchObject({ state: 'blocked', question: 'Which OS?' });
    expect(answered.tasks[1].state).toBe('queued');
  }, 2, true));
it('resumes stopped work once after restart without reopening dropped or finished tasks', () =>
  runSquad(null, async ({ act, idle, prompts, saved, tick, restart, report, notes, flush }) => {
    await act('report.send', plan([task, { key: 'edit', brief: 'Update CLI', dependsOn: ['build'] },
      { key: 'proof', brief: 'Check CLI', dependsOn: ['edit'] }, { key: 'obsolete', brief: 'Remove', dependsOn: ['edit'] }]), prompts[0]);
    await idle(prompts[0]);
    await act('squad.resolve', { key: 'obsolete', decision: 'cancel', reason: 'Superseded' });
    await report(prompts[1], 'Compiled');
    await idle(prompts[1]);
    const edit = prompts[2];
    await act('squad.stop');
    edit.session.endTurn('Interrupted');
    await tick();
    expect(saved().state).toBe('stopped');
    await restart();
    await act('squad.resume');
    await act('squad.resume');
    await tick();
    expect(saved().tasks.map(t => t.attempts)).toEqual([2, 1, 2, 0, 0]);
    const manager = prompts.find((w, i) => i > 2 && w.id === prompts[0].id);
    expect(manager.text).toContain('Compiled');
    expect(saved().tasks[2].history[0].sessionId).toBe(edit.id);
    await act('report.send', { state: 'waiting', summary: 'Editing' }, manager);
    manager.session.reportTurn('Waiting', 'waiting');
    await tick();
    await report(prompts.slice(3).find(w => w !== manager), 'Edited');
    await idle(prompts.slice(3).find(w => w !== manager));
    await report(prompts.at(-1), 'Verified');
    await idle(prompts.at(-1));
    await act('report.send', { state: 'done', summary: 'Ready after resume', result: { conclusion: 'met' }, evidence: ['Verified'] }, prompts.at(-1));
    await idle(prompts.at(-1));
    await flush();
    expect(saved().tasks.map(t => t.state)).toEqual(['done', 'done', 'done', 'done', 'cancelled']);
    expect(notes.filter(n => n.text.includes('Ready after resume'))).toHaveLength(1);
  }, 2, true));
it.each(['implicit', 'key', 'session', 'qualified', 'progress', 'no report'])('parks coordinator until a real squad event: %s', mode =>
  runSquad(null, async ({ act, call, prompts, idle, tick, saved, report, restart, squadId }) => {
    await act('report.send', plan([task, { key: 'proof', brief: 'Verify', dependsOn: ['build'] }]), prompts[0]);
    await idle(prompts[0]);
    await call('squad.configure', { squadId, outcome: 'Release CLI', authority: 'Linux only' });
    await tick();
    const worker = prompts[1];
    const manager = prompts[2];
    const waitingOn = { key: ['build', 'proof'], session: [worker.id], qualified: [`${squadId}/build`] }[mode];
    const state = mode === 'progress' ? 'progress' : 'waiting';
    if (mode === 'no report') manager.session.endTurn('Building');
    else {
      await act('report.send', { state, summary: 'Building', ...waitingOn && { waitingOn } }, manager);
      manager.session.reportTurn('Building', state);
      manager.session.state.records[1].content[1].state.input.parameters.waitingOn = waitingOn;
    }
    if (mode === 'session') await restart();
    await vi.advanceTimersByTimeAsync(75000);
    expect(manager.session.state.notes.map(n => n.text).join(' ')).not.toMatch(/disappeared|Nothing you started/);
    expect(saved().tasks[0].state).toBe('done');
    expect(manager.text).toContain('Members are still working and nothing here needs your decision. If what you just read changes nothing, report state:"waiting" with a one-line summary and end your turn; the server resumes you at the next event. To change the plan, send tasks or decisions.');
    expect(manager.text).not.toContain('result:{conclusion');
    expect(prompts).toHaveLength(3);
    await report(worker, 'Built');
    await idle(worker);
    await report(prompts[3], 'Verified');
    await idle(prompts[3]);
    expect(prompts[4].id).toBe(manager.id);
    expect(prompts[4].text).toContain('result:{conclusion');
  }, 2, true));

it('rejects unrelated waits before saving them', () => runSquad(null, async ({ act, prompts, idle, saved }) => {
  const wait = { state: 'waiting', summary: 'Building', waitingOn: ['ses_missing'] };
  await expect(act('report.send', wait, prompts[0])).rejects.toThrow(/ses_missing.*conclusion/);
  await act('report.send', plan([task]), prompts[0]);
  await idle(prompts[0]);
  await expect(act('report.send', wait, prompts[1])).rejects.toThrow(/background job/);
  expect(saved().tasks[1].attempt.updates).toBeUndefined();
}, 2, true));
const naming = 'title is three to six words the user will read, in the language of the outcome, naming what the task delivers: "Project transfer between machines", not "Task 2" and not the key.';

it('names work in a coordinated squad and counts members only', () => runSquad(null, async ({ act, idle, prompts, saved, call, squadId, squads }) => {
  expect(prompts[0].text).toContain(`tasks:[{key,title,brief}]. A task that has not started can be sent again under its key to change it. To tell a member something while it works or waits, call openchamber squad.message {squadId:"${squadId}",to:{task:"key"},text}.`);
  expect(prompts[0].text).toContain(naming);
  expect(prompts[0].text).toContain('Up to 2 members work at once; tasks that are planned or waiting do not count. Roles, set as role');
  expect(await act('squad.status')).toMatchObject({ total: 0, running: 0, done: 0 });
  await act('report.send', plan([
    { key: 'a', brief: 'Transfer project files. Keep permissions.' },
    { key: 'b', title: 'Verify project history', brief: 'Check logs', dependsOn: ['a'] },
  ]), prompts[0]);
  await idle(prompts[0]);
  const titles = ['Squad coordinator', 'Transfer project files', 'Verify project history'];
  expect(saved().tasks.map(t => t.title)).toEqual(titles);
  expect(prompts[1].text).toContain(`help:{task,title,reason}. ${naming}`);
  const status = await act('squad.status');
  expect(status).toMatchObject({ total: 2, done: 0, running: 1, title: 'Prepare release' });
  expect(status.tasks.map(t => t.title)).toEqual(titles);
  expect((await act('squad.result')).tasks.map(t => t.title)).toEqual(titles);
  expect(await call('squad.status', { squadId })).toMatchObject({ title: 'Prepare release', pace: { planned: 2, working: 1 } });
  const squad = squads().squads[0];
  expect(squadItem(squad).title).toBe('Prepare release');
  expect(squadItems(squad, Date.now()).map(row => row.title)).toEqual(titles.slice(1));
}, 2, true));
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

it('serializes two coordinators using one named resource', () => runSquad(null, async ({ call, act, idle, prompts, tick, report, runtime, owner, squads }) => {
  const { squadId } = await call('squad.create', other);
  await tick();
  for (const w of prompts.slice()) {
    await act('report.send', plan([task]), w);
    await idle(w);
  }
  expect(prompts).toHaveLength(3);
  const why = '"cache" held by "Build" in "Prepare release"';
  expect((await call('squad.status', { squadId })).queue[0].why).toBe(why);
  const queued = squads().squads.find(s => s.pool.poolId === prompts[1].poolId);
  expect(squadItems(queued, Date.now())[0].why).toBe(why);
  expect(runtime.details(owner, queued.pool.poolId).tasks[0].reasons[0].text).toBe(why);
  expect(prompts[2].text).toContain('Task build: Build');
  await report(prompts[2], 'Built');
  await idle(prompts[2]);
  expect(prompts.some(p => p.poolId === prompts[1].poolId && p.text.includes('Task build: Build'))).toBe(true);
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
