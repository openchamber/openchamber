import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { createLeadActions } from '../session-lead/actions.js';
import { runSquad } from './squad-flow.test-support.js';

const coordinated = scenario => runSquad(null, scenario, 3, true);
const result = { conclusion: 'partly', remaining: 'Windows untested', decision: 'Choose a Windows runner' };
const plan = tasks => ({ state: 'done', summary: 'Plan', tasks });
const build = { key: 'build', brief: 'Build package', resources: ['dist'] };

const decide = (decision, key = 'build') => ({ state: 'done', summary: 'Decision', decisions: [{ key, decision, reason: 'Evidence' }] });

it('keeps explicit roles available to the coordinator until tasks are supplied', () => coordinated(async ({ call, act, idle, prompts, tick }) => {
  const roles = [{ name: 'qa', model: 'fixture/approved', instructions: 'Check the packaging' }];
  await call('squad.create', { outcome: 'Release', authority: 'Choose tools', roles });
  await tick();
  expect(prompts[1].text).toContain('You coordinate');
  expect(prompts[1].text).toContain('qa');
  await act('report.send', plan([{ ...build, role: 'qa' }]), prompts[1]);
  await idle(prompts[1]);
  expect(prompts[2].text).toContain('Check the packaging');
  await call('squad.create', { outcome: 'Release', authority: 'Choose tools', roles,
    tasks: [{ key: 'qa', outcome: 'Verify', authority: 'Test', role: 'qa' }] });
  await tick();
  expect(prompts[3].text).toContain('Task qa');
}));

it('cannot sign off its own work, foreign tasks or cancel a reserved dependent indirectly', () => coordinated(async ({ act, prompts, idle, saved }) => {
  await expect(act('report.send', plan([{ ...build, verifies: 'coordinator' }]), prompts[0])).rejects.toThrow(/coordinator/);
  await expect(act('report.send', decide('accept', 'foreign'), prompts[0])).rejects.toThrow(/this squad/);
  await act('report.send', plan([build, { key: 'ship', brief: 'Ship', requireAcceptance: true, dependsOn: ['build'] }]), prompts[0]);
  await idle(prompts[0]);
  await act('report.send', { state: 'failed', summary: 'Missing compiler' }, prompts[1]);
  await idle(prompts[1]);
  await expect(act('report.send', decide('cancel'), prompts[2])).rejects.toThrow(/lead decides/i);
  expect(saved().tasks.map(t => t.state)).toEqual(['running', 'blocked', 'queued']);
}));

it('reserves acceptance and the dependent for the lead', () => coordinated(async ({ act, prompts, idle, report, notes, tick, saved }) => {
  await act('report.send', plan([{ ...build, requireAcceptance: true }, { key: 'ship', brief: 'Ship', dependsOn: ['build'] }]), prompts[0]);
  await idle(prompts[0]);
  await act('squad.message', { text: 'Review pending work' });
  await tick();
  await report(prompts[1], 'Built');
  await idle(prompts[1]);
  for (const action of ['accept', 'rework', 'close', 'cancel', 'retry']) {
    await expect(act('report.send', decide(action), prompts[2])).rejects.toThrow(/lead decides/i);
  }
  expect(saved().tasks[1].accepted).toBe(false);
  expect(notes.some(n => n.text.includes('squad.accept'))).toBe(true);
  await act('squad.accept', { key: 'build', reason: 'Verified' });
  await tick();
  expect(prompts.at(-1).text).toContain('Task ship');
}));

it('refuses repeated acceptance and escalates without another turn', () => coordinated(async ({ act, prompts, idle, report, notes, tick, restart, call, squadId }) => {
  await act('report.send', plan([build]), prompts[0]);
  await idle(prompts[0]);
  await report(prompts[1], 'Compiled');
  await idle(prompts[1]);
  for (let i = 0; i < 3; i++) await expect(act('report.send', decide('accept'), prompts[2])).rejects.toThrow(/already accepted/);
  await idle(prompts[2]);
  await restart();
  await tick();
  expect(prompts).toHaveLength(3);
  expect(notes.at(-1).text).toMatch(/coordinator produced no result.*Compiled/is);
  expect((await call('squad.result', { squadId })).result.source).toBe('records');
}));

it('keeps working through forty productive passes with 25 parts and member questions', () => coordinated(async ({ act, prompts, idle, report, notes, restart, saved }) => {
  for (let i = 0; i < 25; i++) {
    const key = `part${i}`;
    await act('report.send', plan([{ ...build, key }]), prompts.at(-1));
    await idle(prompts.at(-1));
    if (i < 15) {
      await act('report.send', { state: 'needs-decision', summary: 'Compiler', question: 'Which version?' }, prompts.at(-1));
      await idle(prompts.at(-1));
      await act('report.send', { state: 'done', summary: 'Version', decisions: [{ key, answer: 'Stable' }] }, prompts.at(-1));
      await idle(prompts.at(-1));
    }
    await report(prompts.at(-1), `Compiled ${i}`);
    await idle(prompts.at(-1));
    expect(saved().tasks[i + 1].accepted).toBe(true);
    expect(saved().tasks[0].state).toBe('running');
    if (i === 4) await restart();
  }
  expect(saved().tasks[0].attempts).toBe(41);
  expect(notes.some(n => /coordinator produced no result/i.test(n.text))).toBe(false);
}), 30000);

it('alerts on the sixth consecutive empty pass across restart and resumes after a lead answer', () => coordinated(async ({ act, prompts, idle, notes, tick, restart, saved }) => {
  await act('report.send', plan([build]), prompts[0]);
  await idle(prompts[0]);
  for (let i = 0; i < 6; i++) {
    await act('squad.message', { text: `Check in ${i}` });
    await tick();
    const turn = prompts.at(-1);
    expect(turn.id).toBe(prompts[0].id);
    await act('report.send', { state: 'waiting', summary: 'Still waiting' }, turn);
    await idle(turn);
    if (i === 2) await restart();
    expect(saved().tasks[0].state).toBe(i === 5 ? 'blocked' : 'done');
  }
  await tick();
  expect(notes.at(-1).text).toMatch(/coordinator produced no result/i);
  await act('squad.answer', { key: 'coordinator', answer: 'Continue' });
  await tick();
  expect(saved().tasks[0].state).toBe('running');
  expect(prompts.at(-1).text).toContain('Lead answer: Continue');
}));

it('keeps manual batch results separate after enqueue and restart', () => runSquad([build], async ({ act, report, idle, restart, prompts, call, squadId, tick }) => {
  await report(prompts[0], 'Built');
  await idle(prompts[0]);
  await act('squad.enqueue', { tasks: [{ key: 'audit', brief: 'Audit' }] });
  await tick();
  await restart();
  const batch = async n => (await call('squad.result', { squadId, batch: n })).result;
  expect((await batch(1)).evidence[0]).toContain('Built');
  expect(await batch(2)).toBeNull();
  await report(prompts[1], 'Broken', { outcome: 'fail' });
  await idle(prompts[1]);
  await restart();
  expect((await batch(2)).conclusion).toBe('not met');
  expect((await batch(1)).conclusion).toBe('met');
}));

it('withdraws delayed silence after coordinator progress and completion', () => coordinated(async ({ act, prompts, report, idle, notes, hold, flush, tick }) => {
  hold(true);
  prompts[0].session.state.active = true;
  await vi.advanceTimersByTimeAsync(16 * 60_000);
  await act('report.send', { state: 'progress', summary: 'Here' }, prompts[0]);
  hold(false);
  await flush();
  await tick();
  expect(notes).toHaveLength(0);
  hold(true);
  await vi.advanceTimersByTimeAsync(32 * 60_000);
  await report(prompts[0], 'Ready', { result: { conclusion: 'met' } });
  await idle(prompts[0]);
  hold(false);
  await flush();
  await tick();
  expect(notes).toHaveLength(1);
  expect(notes[0].text).not.toMatch(/silent/);
}));

it('waits through independent passes and sends one compact conclusion turn after the last check', () => coordinated(async ({ act, prompts, idle, report, notes }) => {
  await act('report.send', plan([build, { key: 'docs', brief: 'Docs' }, { key: 'verify', brief: 'Test', verifies: 'build' }]), prompts[0]);
  await idle(prompts[0]);
  await report(prompts[1], 'Built');
  await idle(prompts[1]);
  await report(prompts[3], 'Verified');
  await idle(prompts[3]);
  expect(prompts.filter(p => p.id === prompts[0].id)).toHaveLength(1);
  await report(prompts[2], 'Documented');
  await idle(prompts[2]);
  const turns = prompts.filter(p => p.id === prompts[0].id);
  expect(turns).toHaveLength(2);
  expect(turns[1].text).toContain('Verified');
  expect(turns[1].text).not.toContain('To assign work');
  expect(turns[1].text.length).toBeLessThan(turns[0].text.length);
  expect(notes).toHaveLength(0);
}));

it('groups two nearby member questions in one coordinator prompt', () => coordinated(async ({ act, prompts, notes, idle }) => {
  await act('report.send', plan([build, { key: 'docs', brief: 'Docs' }]), prompts[0]);
  await idle(prompts[0]);
  for (const [index, question] of [[1, 'Which OS?'], [2, 'Which locale?']]) {
    await act('report.send', { state: 'needs-decision', summary: 'Scope', question }, prompts[index]);
    prompts[index].session.reportTurn('Blocked');
    await vi.advanceTimersByTimeAsync(50);
  }
  await vi.advanceTimersByTimeAsync(5500);
  expect(prompts).toHaveLength(4);
  expect(prompts[3].text).toContain('Which OS?');
  expect(prompts[3].text).toContain('Which locale?');
  expect(notes).toHaveLength(0);
}));

it('keeps all 200 requested task records available through the agent tool', () => runSquad(
  Array.from({ length: 200 }, (_, i) => ({ key: `part-${i}`, brief: `Check ${i}` })),
  async ({ call, squadId }) => {
    const page = await call('squad.result', { squadId, limit: 200 });
    expect(page.tasks).toHaveLength(200);
    expect(page.hasMore).toBe(false);
  }, 1,
));

it.each(['answer', 'help', 'failure'])('handles a member interruption inside the squad: %s', mode => coordinated(async ({ prompts, act, idle, restart, report, notes, saved }) => {
  await act('report.send', plan([build]), prompts[0]);
  await idle(prompts[0]);
  const question = mode === 'help' ? { help: { task: 'Find flags', title: 'Supported compiler flags', reason: 'Missing docs' } } : { question: 'Which flags?' };
  await act('report.send', mode === 'failure' ? { state: 'failed', summary: 'No compiler' } : { state: 'needs-decision', summary: 'Blocked', ...question }, prompts[1]);
  await idle(prompts[1]);
  await restart();
  expect(notes).toHaveLength(0);
  expect(prompts[2].id).toBe(prompts[0].id);
  const decision = mode === 'help' ? { attempt: 1, decision: 'approve', reason: 'Needed' }
    : mode === 'failure' ? { decision: 'retry', reason: 'Use system compiler' } : { answer: 'Use -Os' };
  await act('report.send', { state: 'done', summary: 'Resolved', decisions: [{ key: 'build', ...decision }] }, prompts[2]);
  expect(saved().tasks[1].decisions.at(-1).by).toBe(prompts[2].id);
  await idle(prompts[2]);
  if (mode === 'help') {
    expect(saved().tasks[2].title).toBe('Supported compiler flags');
    expect(prompts[3].text).toContain('Find flags');
    await report(prompts[3], 'Use -Os');
    await idle(prompts[3]);
  }
  expect(prompts.at(-1).text).toContain(mode === 'failure' ? 'Use system compiler' : 'Use -Os');
  expect(notes).toHaveLength(0);
}));

it('asks the lead once and reuses the coordinator for a further request', () => coordinated(async ({ prompts, act, call, squadId, report, idle, tick, notes, restart }) => {
  await act('report.send', { state: 'needs-decision', summary: 'Scope', question: 'Include Windows?' }, prompts[0]);
  await idle(prompts[0]);
  await tick();
  await restart();
  expect(notes).toHaveLength(1);
  expect(notes[0].text).toContain('Include Windows?');
  expect(notes[0].text).not.toContain('/coordinator');
  await call('squad.answer', { squadId, answer: 'Linux only' });
  await tick();
  expect(prompts[1].text).toContain('Linux only');
  await report(prompts[1], 'Linux works', { result: { conclusion: 'met' } });
  await idle(prompts[1]);
  await tick();
  await call('squad.enqueue', { squadId, outcome: 'Release notes', authority: 'Choose wording' });
  await tick();
  expect(prompts[2].id).toBe(prompts[0].id);
  await report(prompts[2], 'Notes ready', { result: { conclusion: 'met' } });
  await idle(prompts[2]);
  await tick();
  expect(notes).toHaveLength(3);
  expect(notes[2].text).toContain('Notes ready');
  await restart();
  expect((await call('squad.result', { squadId, batch: 1 })).result.summary).toBe('Linux works');
  expect((await call('squad.result', { squadId })).result.summary).toBe('Notes ready');
  expect(notes).toHaveLength(3);
}));

it('preserves a coordinator’s explicit lead question across restart after exhaustion', () => coordinated(async ({ act, prompts, idle, tick, notes, restart, call, squadId }) => {
  await act('report.send', plan([{ ...build, maxRework: 0 }]), prompts[0]);
  await idle(prompts[0]);
  await act('report.send', { state: 'failed', summary: 'No compiler' }, prompts[1]);
  await idle(prompts[1]);
  expect(notes).toHaveLength(0);
  await act('report.send', { state: 'needs-decision', summary: 'No retries', question: 'Skip this build?' }, prompts[2]);
  await idle(prompts[2]);
  await tick();
  await restart();
  expect(notes).toHaveLength(1);
  await call('squad.answer', { squadId, answer: 'Skip it' });
  await tick();
  await act('report.send', { state: 'done', summary: 'Skip', decisions: [{ key: 'build', decision: 'cancel', reason: 'Unavailable' }] }, prompts[3]);
  await idle(prompts[3]);
  await act('report.send', { state: 'done', summary: 'No build', evidence: ['No compiler'], result: { conclusion: 'not met', remaining: 'Build' } }, prompts[4]);
  await idle(prompts[4]);
  await tick();
  expect(notes).toHaveLength(2);
}));

it('sends new scope to active workers, keeps their grants and excludes the coordinator from Overview tasks', () => coordinated(async ({ act, prompts, idle, tick, call, squadId, runtime, owner }) => {
  await act('report.send', plan([build]), prompts[0]);
  await idle(prompts[0]);
  await call('squad.configure', { squadId, outcome: 'Release CLI', authority: 'Linux only' });
  await tick();
  expect(prompts[1].session.state.notes.at(-1).text).toContain('Linux only');
  expect(prompts[2].text).toContain('Release CLI');
  const queue = runtime.details(owner, prompts[0].poolId);
  expect(queue.tasks.map(t => t.key)).toEqual(['build']);
}));

it.each(['silent', 'failed'])('alerts the lead once when the coordinator is %s', mode => coordinated(async ({ prompts, act, idle, tick, notes, restart }) => {
  if (mode === 'silent') {
    prompts[0].session.state.active = true;
    await vi.advanceTimersByTimeAsync(16 * 60_000);
  }
  else {
    await act('report.send', { state: 'failed', summary: 'Runtime crashed' }, prompts[0]);
    await idle(prompts[0]);
  }
  await tick();
  if (mode === 'failed') await restart();
  else await vi.advanceTimersByTimeAsync(16 * 60_000);
  expect(notes).toHaveLength(1);
  expect(notes[0].text).toContain(mode === 'silent' ? 'silent' : 'Runtime crashed');
}));

it('passes negative audit evidence to synthesis but routes the lead correction only to the coordinator', () => coordinated(async ({ prompts, act, idle, tick, notes, call, squadId, report }) => {
  await act('report.send', plan([{ key: 'audit', brief: 'Find issues' }, { key: 'summary', brief: 'Explain', dependencyConditions: { audit: 'result' } }]), prompts[0]);
  await idle(prompts[0]);
  expect(prompts).toHaveLength(2);
  await call('squad.message', { squadId, text: 'Include severity' });
  await tick();
  await report(prompts[1], 'Wrong path', { outcome: 'fail' });
  await idle(prompts[1]);
  const synthesis = prompts.find(p => p.text.includes('Task summary:'));
  expect(synthesis.text).toContain('Wrong path');
  expect(synthesis.text).not.toContain('Include severity');
  expect(prompts[2].text).toMatch(/Latest.*Include severity/);
  expect(notes).toHaveLength(0);
}));

it('runs the same coordinator after discovery, restart and an independent check', () => coordinated(async ({ prompts, act, idle, restart, report, notes, tick, call, squadId }) => {
  const [first] = prompts;
  expect(first.text).toContain('You coordinate');
  await act('report.send', plan([build, { key: 'check', brief: 'Test', verifies: 'build' }]), first);
  await idle(first);
  await restart();
  expect(notes).toHaveLength(0);
  await report(prompts[1], 'Build ready');
  await idle(prompts[1]);
  await report(prompts[2], 'Tests red', { outcome: 'fail' });
  await idle(prompts[2]);
  expect(prompts[3].text).toContain('Tests red');
  await report(prompts[3], 'Fixed');
  await idle(prompts[3]);
  await report(prompts[4], 'Tests green');
  await idle(prompts[4]);
  await tick();
  expect(prompts[5].id).toBe(first.id);
  const status = await call('squad.status', { squadId });
  expect(status.pace).toMatchObject({ planned: 2, ended: 2 });
  expect(status.tasks).toBeUndefined();
  const board = (await call('lead.board')).board;
  expect(board).not.toMatch(/\/build|\/check|To judge/);
  expect(board.split(squadId)).toHaveLength(2);
  expect(notes).toHaveLength(0);
  await report(prompts[5], 'Linux works', { result });
  await idle(prompts[5]);
  await tick();
  expect(notes).toHaveLength(1);
  expect(notes[0].text).toContain('Windows untested');
  const answer = await call('squad.result', { squadId });
  expect((await call('squad.result', { squadId, limit: 200 })).tasks.length).toBe(3);
  expect(answer.result).toMatchObject(result);
  expect(answer.tasks).toBeUndefined();
  expect((await call('lead.board', { item: squadId })).item).toContain('Windows untested');
  expect((await call('lead.board', { item: `${squadId}/build` })).item).toContain('Fixed');
  expect((await call('lead.board')).board).toContain('To judge');
  expect((await call('lead.board', { judged: [squadId] })).board).not.toContain('To judge');
}));

it('inherits only recorded models and lets the coordinator finish with no other tasks', () => coordinated(async ({ prompts, report, idle, tick, call, notes }) => {
  await report(prompts[0], 'Already built', { result: { conclusion: 'met' } });
  await idle(prompts[0]);
  await tick();
  expect(notes).toHaveLength(1);
  await call('squad.create', { outcome: 'Verify release', authority: 'Choose tests' });
  await tick();
  expect(prompts[1].text).toContain('Verify release');
  await call('squad.create', { squad: { goal: 'Manual', tasks: [{ key: 'audit', outcome: 'Audit release', authority: 'Read only' }] } });
  await tick();
  expect(prompts[2].text).toContain('Audit release');
}));

it.each([true, false])('tells the lead when a worker gives no report after its one reminder (named job: %s)', explicit => runSquad([
  { key: 'build', outcome: 'Build', authority: 'Choose tools' },
  { key: 'review', outcome: 'Review', authority: 'Choose tests' },
], async ({ prompts, notes, act, tick, squads }) => {
  const [worker] = prompts;
  const { session } = worker;
  const wait = { state: 'waiting', summary: 'Building' };
  if (explicit) wait.waitingOn = ['job_1'];
  session.state.jobs = [session.job()];
  await act('report.send', wait, worker);
  session.reportTurn('Building', 'waiting');
  Object.assign(session.state.records[1].content[1].state.input.parameters, wait);
  await tick();
  session.state.jobs = [];
  await vi.advanceTimersByTimeAsync(40_000);
  expect(session.state.notes).toMatchObject([{ description: 'Status check' }]);
  session.endTurn('I checked the output.');
  await vi.advanceTimersByTimeAsync(90_000);
  expect(session.state.notes).toHaveLength(1);
  expect(await act('squad.status')).toMatchObject({ running: 1, tasks: [{ state: 'blocked' }, { state: 'running' }] });
  expect(notes).toMatchObject([{ text: expect.stringContaining('Last assistant message, when available: lead.board') }]);
  expect(squads().squads[0].pool.tasks[0].history.at(-1)).toMatchObject({ lastReply: 'I checked the output.' });
}, 2, true));

it.each([['fail', 'failed'], ['partial', 'partial'], ['blocked', 'blocked']])('preserves a closed verdict of %s in the wake', (outcome, verdict) => runSquad([
  { key: 'build', outcome: 'Fix the build', authority: 'Choose tools' },
], async ({ prompts, notes, act, idle, tick }) => {
  await act('report.send', { state: 'needs-decision', outcome, summary: 'Compiler unavailable', question: 'Stop here?' }, prompts[0]);
  await idle(prompts[0]);
  await tick();
  expect(notes[0].text).toContain('Stop here?');
  await act('squad.resolve', { key: 'build', decision: 'close', reason: 'Take this as final' });
  await tick();
  expect(notes.at(-1).text).toContain(`build: ${verdict}: Compiler unavailable`);
  expect(notes.at(-1).text).not.toContain('All succeeded');
  expect(notes).toHaveLength(2);
}, 1, true));

it('identifies each enqueue by its own tasks and verdicts with a bounded preview', () => runSquad([
  { key: 'hold', outcome: 'Prepare artifacts', authority: 'Choose tools' },
], async ({ act, tick, prompts, report, idle, notes }) => {
  const task = (key, outcome, title) => ({ key, outcome, ...(title && { title }), authority: 'Choose tools' });
  await act('squad.enqueue', { tasks: [task('build', 'Fix the build; keep the existing tools.', 'Task 2')] });
  await tick();
  await report(prompts[1], 'Long report');
  await idle(prompts[1]);
  await act('squad.enqueue', { tasks: Array.from({ length: 6 }, (_, i) => task(`docs${i}`, 'Read the files', `Check docs ${i}`)) });
  await tick();
  for (let i = 2; i < 8; i++) {
    await report(prompts[i], 'Long report');
    await idle(prompts[i]);
  }
  expect(notes).toHaveLength(2);
  expect(notes[0].text).toContain('Fix the build: pass');
  expect(notes[1].text).toMatch(/Check docs 0: pass[\s\S]*Check docs 2: pass[\s\S]*3 more/);
  expect(notes[1].text).not.toMatch(/Fix the build|Check docs 5|Long report|Read the files/);
}, 2, true));

it.each(['default', 'tasks', 'call'])('wakes once for five tasks (%s), including failure', mode => runSquad(
  Array.from({ length: 5 }, (_, i) => ({ key: `build${i}`, outcome: 'Build', authority: 'Choose tools', ...(mode === 'tasks' && { wakeOnDone: true }) })),
  async ({ prompts, notes, act, report, idle, tick, restart }) => {
    for (const [i, worker] of prompts.entries()) {
      expect(notes).toHaveLength(0);
      if (i === (mode === 'call' ? 4 : 1)) await act('report.send', { state: 'failed', summary: 'Lost the compiler' }, worker);
      else await report(worker, `Built package ${i}`);
      await idle(worker);
      if (i === 2 && mode === 'default') await restart();
    }
    await tick();
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toMatch(/Prepare release[\s\S]*5 of 5 finished[\s\S]*build[14]: failed: Lost the compiler[\s\S]*squad.result/);
    expect(notes[0].text).not.toMatch(/Built package|last work/);
  }, 5, true, mode === 'call' ? true : undefined,
));

it('ignores old task wakes, preserves a blocking question and wakes once after the answer', () => runSquad([
  { key: 'build', outcome: 'Build', authority: 'Choose tools', wakeOnDone: { note: 'Check package' } },
  { key: 'review', outcome: 'Review', authority: 'Choose tests', wakeOnDone: false },
], async ({ prompts, notes, act, report, idle, tick }) => {
  await report(prompts[0], 'Built 5 packages');
  await idle(prompts[0]);
  expect(notes).toHaveLength(0);
  await act('report.send', { state: 'needs-decision', summary: 'Need a target', question: 'Which target?' }, prompts[1]);
  await idle(prompts[1]);
  await tick();
  expect(notes).toHaveLength(1);
  expect(notes[0].text).toContain('Which target?');
  await act('squad.answer', { key: 'review', answer: 'Linux' });
  await tick();
  await report(prompts[2], 'Reviewed Linux');
  await idle(prompts[2]);
  await tick();
  expect(notes).toHaveLength(2);
  expect(notes[1].text).toContain('2 of 2 finished');
}, 2, true));

it.each([true, false])('changes a running batch from %s without losing its results', initial => runSquad([
  { key: 'build', outcome: 'Build', authority: 'Choose tools' },
], async ({ call, squadId, prompts, notes, report, idle, tick }) => {
  const item = `${squadId}#1`;
  const board = async () => (await call('lead.board')).board;
  expect(await board()).toContain(`${squadId} "Prepare release" (#1 finish wake: ${initial ? 'on' : 'off'}`);
  await expect(call('lead.wake', { item: `${squadId}/build`, wakeOnDone: true })).rejects.toThrow(/batch/);
  await call('lead.wake', { item, wakeOnDone: !initial });
  expect(await board()).toContain(`${squadId} "Prepare release" (#1 finish wake: ${initial ? 'off' : 'on'}`);
  await call('squad.enqueue', { squadId, wakeOnDone: false, squad: { tasks: [{ key: 'other', outcome: 'Review', authority: 'Choose tests' }] } });
  await tick();
  await report(prompts[0], 'Built 5 packages');
  await idle(prompts[0]);
  expect(notes).toHaveLength(initial ? 0 : 1);
  expect((await call('lead.board', { item: `${squadId}/build` })).item).toContain('Built 5 packages');
  await report(prompts[1], 'CLI untested', { outcome: 'partial' });
  await idle(prompts[1]);
  const { result } = await call('squad.result', { squadId });
  expect(result).toMatchObject({ conclusion: 'partly', source: 'records', remaining: expect.stringContaining('Integration') });
  expect(result.evidence.join(' ')).toContain('Built 5 packages');
  expect(notes.filter(note => !note.stoppedAt)).toHaveLength(initial ? 0 : 1);
  expect(notes.at(-1).text).toContain('The last work you had running stopped.');
}, 2, true, initial));

it('keeps the lead’s delegation across restart and replaces authority when a named worker takes another task', () => runSquad([
  { key: 'audit', outcome: 'Identify broken imports before release', authority: 'Choose the audit method', worker: 'author' },
], async ({ prompts, act, report, idle, instructions, tick, restart }) => {
  const [worker] = prompts;
  expect(worker.text).toContain('Identify broken imports before release');
  expect(worker.text).toContain('You decide: Choose the audit method');
  expect(instructions.get(`${worker.id}:openchamber.team-rules`)).toBe('Use a scratch folder.');
  expect(instructions.get(`${worker.id}:openchamber.authority`)).toContain('Choose the audit method');
  await expect(act('squad.enqueue', { tasks: [{ key: 'fix', brief: 'Edit files' }] })).rejects.toThrow(/outcome.*authority/);
  await act('squad.enqueue', { tasks: [{ key: 'fix', outcome: 'Resolve broken imports', authority: 'Choose a fix', worker: 'author', dependsOn: ['audit'] }] });
  await act('squad.configure', { tasks: [{ key: 'fix', acceptance: 'Imports work' }] });
  await report(worker, 'Found a broken import');
  await idle(worker);
  await tick();
  expect(prompts[1].id).toBe(worker.id);
  expect(instructions.get(`${worker.id}:openchamber.authority`)).toBe('You decide: Choose a fix');
  await report(prompts[1], 'Imports work');
  await idle(prompts[1]);
  await restart();
  expect((await act('squad.result', { key: 'fix' })).tasks[0]).toMatchObject({
    brief: 'Resolve broken imports', authority: 'Choose a fix', outcome: 'pass', acceptance: 'Imports work',
  });
}, 1, true));

it('lets only the owner assign help and resumes with evidence or a refusal at a concurrency limit of one', () => runSquad([
  { key: 'build', brief: 'Build package', resources: ['checkout'] },
], async ({ prompts, notes, tick, act, report, idle }) => {
  const [worker] = prompts;
  const help = { task: 'Check the package exports', reason: 'An independent audit can catch a missing entry' };
  const request = { state: 'needs-decision', summary: 'Package ready', help };
  const helper = { key: 'audit', brief: help.task, role: 'verify', resources: ['checkout'] };
  const approve = { key: 'build', attempt: 1, decision: 'approve', reason: 'The release depends on these exports', helper };
  for (const extra of [{ help: { ...help, reason: ' ' } }, { help: { reason: 'Review' } },
    { target: 'verify' }, { tasks: [helper] }, { state: 'done' }]) {
    await expect(act('report.send', { ...request, ...extra }, worker)).rejects.toThrow();
  }
  await expect(act('squad.enqueue', { tasks: [helper] }, worker)).rejects.toThrow(/worker/i);
  await act('report.send', request, worker);
  await expect(act('report.send', request, worker)).rejects.toThrow(/already accepted/);
  await tick();
  expect(notes).toHaveLength(0);
  await idle(worker, 42000);
  expect(notes[0].text).toContain('Context: 42k/200k (21%) · 0 compactions');
  expect(notes).toMatchObject([{ resume: true, text: expect.stringContaining(help.task) }]);
  expect(notes[0].text).toContain(help.reason);
  expect(notes[0].text).toContain('attempt:1');
  expect(await act('squad.status')).toMatchObject({ running: 0, limit: 1, total: 1, blocked: 1 });
  await expect(act('squad.answer', approve, worker)).rejects.toThrow(/worker/i);
  await expect(act('squad.answer', { key: 'build', answer: 'Yes' })).rejects.toThrow(/attempt/);
  await expect(act('squad.answer', { ...approve, helper: { ...helper, role: 'unknown' } })).rejects.toThrow(/role/);
  await expect(act('squad.answer', { ...approve, helper: { ...helper, model: 'other/model' } })).rejects.toThrow();
  await expect(act('squad.answer', { ...approve, decision: 'decline' })).rejects.toThrow();
  await expect(act('squad.answer', { ...approve, reason: ' ' })).rejects.toThrow();
  expect(await act('squad.status')).toMatchObject({ total: 1, blocked: 1 });
  await act('squad.answer', approve);
  await expect(act('squad.answer', approve)).rejects.toThrow(/pending/);
  await tick();
  const audit = prompts[1];
  expect(audit.id).not.toBe(worker.id);
  expect(audit.text).toContain(help.task);
  expect(prompts).toHaveLength(2);
  await report(audit, 'Missing CLI export', { outcome: 'fail' });
  await idle(audit);
  const resumed = prompts[2];
  expect(resumed.id).toBe(worker.id);
  expect(resumed.text).toContain(approve.reason);
  expect(resumed.text).toContain('Missing CLI export');
  await expect(act('report.send', request, worker)).rejects.toThrow(/claim/);
  await act('report.send', { ...request, help: { task: 'Repeat audit', reason: 'CLI restored' } }, resumed);
  await idle(resumed);
  await expect(act('squad.answer', { ...approve, helper: { ...helper, key: 'late' } })).rejects.toThrow(/attempt/);
  const decline = { key: 'build', attempt: 2, decision: 'decline', reason: 'Use the existing CLI check' };
  await act('squad.answer', decline);
  await tick();
  const last = prompts[3];
  expect(last.id).toBe(worker.id);
  expect(last.text).toContain(`Help declined: ${decline.reason}`);
  expect(last.text).not.toContain(approve.reason);
  await report(last, 'CLI check passed');
  await idle(last);
  expect(await act('squad.status')).toMatchObject({ state: 'done', total: 2, done: 2 });
  expect(prompts).toHaveLength(4);
}, 1));

it('keeps rejected work out of integration until a fresh check and owner acceptance, preserving the original proof', () => runSquad([
  { key: 'build', worker: 'author', brief: 'Build package', requireAcceptance: true },
  { key: 'check', verifies: 'build', brief: 'Install and test package' },
  { key: 'publish', worker: 'author', dependsOn: ['build'], dependencyConditions: { build: 'pass' }, brief: 'Publish package' },
], async ({ runtime, owner, prompts, notes, tick, act, report, idle }) => {
  const accept = () => act('squad.accept', { key: 'build', reason: 'Verified package' });
  let staged;
  try {
    const [author] = prompts;
    await report(author, 'Built package');
    await tick();
    expect(prompts).toHaveLength(1);
    await idle(author, 142000);
    const check = prompts[1];
    await expect(accept()).rejects.toThrow(/still waits for its checks: check/);
    staged = join(tmpdir(), check.text.match(/oc-squad-[a-f0-9]+-proof\.png/)[0].replace('proof.png', 'install.txt'));
    writeFileSync(staged, 'Missing entry point');
    await report(check, 'Install failed', {
      outcome: 'fail', findings: [{ id: 'entry', title: 'Broken package', detail: 'Missing entry point' }],
      artifacts: [{ kind: 'test', name: 'install.txt', label: 'Install log' }],
    });
    expect(existsSync(staged)).toBe(false);
    await idle(check);
    const fix = prompts[2];
    expect(fix.id).toBe(author.id);
    expect(fix.text).toContain('Missing entry point');
    await expect(accept()).rejects.toThrow(/completed task/);
    expect((await act('squad.status', {}, fix)).tasks[2]).toMatchObject({ key: 'publish', state: 'queued', attempts: 0 });
    await expect(report(author, 'Late response')).rejects.toThrow(/claim/);
    await expect(act('squad.messages', {}, author)).rejects.toThrow(/claim/);
    await act('squad.message', { to: { agent: 'author' }, text: 'Include the CLI' });
    await tick();
    expect(fix.session.state.notes).toMatchObject([{ resume: true, text: expect.stringContaining('Include the CLI') }]);
    expect(await act('squad.messages', {}, fix)).toMatchObject({ messages: [{ text: 'Include the CLI' }] });
    await report(fix, 'Restored entry point');
    await expect(act('squad.status', {}, fix)).rejects.toThrow(/claim/);
    fix.session.state.records.unshift({ id: 'compact', type: 'compaction', status: 'completed' });
    await idle(fix, 38000);
    const context = 'Context: 38k/200k (19%) · 1 compaction';
    expect((await act('squad.status')).tasks[0].context).toBe(context);
    expect((await act('squad.result', { key: 'build', attempt: 1 })).tasks[0]).toMatchObject({
      summary: 'Built package', context: 'Context: 142k/200k (71%) · 0 compactions',
    });
    const recheck = prompts[3];
    expect(recheck.id).not.toBe(check.id);
    expect(recheck.text).toContain('Restored entry point');
    await act('squad.message', { to: { agent: 'author' }, text: 'Confirm the package name' }, recheck);
    await tick();
    expect(prompts).toHaveLength(4);
    expect(await act('squad.result', { key: 'build', attempt: 2 }, recheck)).toMatchObject({
      tasks: [{ context, evidence: ['Restored entry point'] }],
    });
    await act('squad.message', { to: { task: 'check' }, text: 'Use the CLI package' });
    await tick();
    expect(recheck.session.state.notes).toMatchObject([{ resume: true, text: expect.stringContaining('Use the CLI package') }]);
    await report(recheck, 'Install succeeded');
    await idle(recheck);
    expect(prompts).toHaveLength(4);
    expect(notes).toMatchObject([{ text: expect.stringContaining('squad.accept') }]);
    expect(notes[0].text).toContain(context);
    await accept();
    await tick();
    const publish = prompts[4];
    expect(publish.id).toBe(author.id);
    expect(publish.text).toContain('Install succeeded');
    await report(publish, 'Published');
    publish.session.state.records.unshift({ id: 'compact_again', type: 'compaction', status: 'completed' });
    await idle(publish);
    expect(notes.at(-1).text).toContain(`build (pass): Restored entry point\n${context}`);
    expect((await act('squad.result', { key: 'publish' })).tasks[0].context).toBeUndefined();
    expect(await act('squad.result')).toMatchObject({ state: 'done', questions: [], outcome: 'pass', tasks: [
      { key: 'build', accepted: true, attempts: 2 }, { key: 'check', accepted: true, attempts: 2 },
      { key: 'publish', attempts: 1 },
    ] });

    const { execute } = createLeadActions({
      getSession: async id => ({ id, metadata: { openchamber: { lead: { at: 1 } } } }),
      createError: message => new Error(message), readPool: runtime.details,
    });
    const details = input => execute('lead.poolDetails', { sessionId: owner, poolId: author.poolId, ...input }, null);
    const view = await details({ selectedKey: 'check' });
    expect(view.details).toMatchObject({ revision: view.revision, history: [
      { report: { outcome: 'fail' } }, { report: { outcome: 'pass' } },
    ] });
    const [{ id: artifactId }] = view.details.history[0].report.artifacts;
    const file = { key: 'check', artifactId };
    await expect(details({ ...file, sessionId: 'ses_other' })).rejects.toThrow(/not found/);
    expect(Buffer.from((await details(file)).base64, 'base64').toString()).toBe('Missing entry point');
    expect((await details({ messages: true })).messages).toMatchObject([
      { text: 'Include the CLI' }, { text: 'Confirm the package name' }, { text: 'Use the CLI package' },
    ]);
  } finally {
    if (staged) rmSync(staged, { force: true });
  }
}));

it('lets synthesis retrieve the original large audit after a retry and keeps cancellation final across later work', () => runSquad([
  { key: 'audit', role: 'verify', brief: 'Inspect release', maxRework: 0 },
  { key: 'summary', brief: 'Explain findings', dependsOn: ['audit'], dependencyConditions: { audit: 'result' } },
  { key: 'ship', brief: 'Release only if clean', dependsOn: ['audit'], dependencyConditions: { audit: 'pass' } },
], async ({ prompts, notes, tick, act, report, idle }) => {
  const [audit] = prompts;
  const evidence = Array.from({ length: 6 }, (_, i) => `${i}: ${'x'.repeat(6000)}`);
  await report(audit, 'Missing license', { outcome: 'fail', evidence });
  await idle(audit);
  const summary = prompts[1];
  const inputs = JSON.parse(summary.text.split('\n').find(line => line.startsWith('Inputs: ')).slice(8));
  expect(inputs).toMatchObject({
    truncated: true, read: expect.stringContaining('squad.result'),
    results: [{ key: 'audit', attempt: 1, outcome: 'fail' }],
  });
  expect(summary.text).not.toContain(evidence.at(-1));
  expect(notes[0].text).toContain('squad.resolve');
  const retry = { key: 'audit', attempt: 1, decision: 'retry', reason: 'Inspect the corrected release' };
  await act('squad.resolve', retry);
  await tick();
  const second = prompts[2];
  await report(second, 'Missing attribution', { outcome: 'fail' });
  await idle(second);
  await expect(act('squad.resolve', retry)).rejects.toThrow(/escalation/);
  const cancel = { ...retry, attempt: 2, decision: 'cancel', reason: 'Skip this release' };
  await act('squad.resolve', cancel);
  const [{ key, attempt }] = inputs.results;
  expect(await act('squad.result', { key, attempt }, summary)).toMatchObject({
    tasks: [{ outcome: 'fail', summary: 'Missing license', evidence }],
  });
  await report(summary, 'Explained the original license issue');
  await idle(summary);
  expect(await act('squad.status')).toMatchObject({ state: 'done', tasks: [
    { attempts: 2 }, { state: 'done' }, { state: 'cancelled', attempts: 0 },
  ] });
  const followUp = { tasks: [{ key: 'notes', brief: 'Write release notes', dependsOn: ['summary'] }] };
  await act('squad.enqueue', followUp);
  await tick();
  await expect(act('squad.resolve', cancel)).rejects.toThrow(/escalation/);
  const writer = prompts[3];
  expect(writer.text).toContain('Explained the original license issue');
  await report(writer, 'Notes prepared');
  await idle(writer);
  await act('squad.close');
  await expect(act('squad.enqueue', { tasks: [{ key: 'late', brief: 'Too late' }] })).rejects.toThrow(/closed/);
  expect(await act('squad.result', { key: 'notes' })).toMatchObject({ tasks: [{ summary: 'Notes prepared' }] });
  expect(prompts).toHaveLength(4);
}));

const chain = [{ key: 'build', brief: 'Build package' }, { key: 'check', brief: 'Test package', dependsOn: ['build'] }];
const leaveCommand = ({ session }, shell) => Object.assign(session.state, {
  jobs: [session.job()], shells: { job_1: shell }, staleJobs: true,
});

it('settles a report accepted before a restart when the background command died with it', () => runSquad(chain,
  async ({ prompts, act, report, idle, restart, tick }) => {
    const [worker] = prompts;
    leaveCommand(worker, 'running');
    await report(worker, 'Package ready');
    await idle(worker);
    expect((await act('squad.status')).tasks[0]).toMatchObject({ state: 'running', reported: true });
    await expect(report(worker, 'Package ready')).rejects.toThrow(/already accepted/);
    await expect(act('squad.status', undefined, worker)).rejects.toThrow(/already accepted/);
    worker.session.state.shells.job_1 = 'gone';
    await restart();
    await tick();
    expect((await act('squad.status')).tasks).toMatchObject([{ state: 'done' }, { state: 'running' }]);
    expect(worker.session.state.notes).toEqual([]);
  }));

it('lets the worker of a claim made before a restart report after it', () => runSquad(chain,
  async ({ prompts, act, report, idle, restart, tick, notes }) => {
    const [worker] = prompts;
    leaveCommand(worker, 'gone');
    worker.session.endTurn('Waiting for the tests');
    await restart();
    for (let i = 0; i < 8; i++) await tick();
    expect(worker.session.state.notes).toMatchObject([{ resume: true }]);
    await report(worker, 'Tests pass');
    await idle(worker);
    await tick();
    expect((await act('squad.status')).tasks).toMatchObject([{ state: 'done', attempts: 1 }, { state: 'running' }]);
    expect(notes).toEqual([]);
  }));

it.each([
  ['cancel', false, [{ state: 'cancelled' }, { state: 'cancelled' }], 1],
  ['retry', false, [{ state: 'running', attempts: 2 }, { state: 'queued' }], 2],
  ['finish', true, [{ state: 'done', attempts: 1 }, { state: 'running' }], 2],
])('lets the owner %s a running task held by a command that never ends', (decision, reported, tasks, prompted) => runSquad(chain,
  async ({ prompts, act, report, idle, restart, tick }) => {
    const [worker] = prompts;
    leaveCommand(worker, 'running');
    if (reported) await report(worker, 'Package ready');
    await idle(worker);
    await restart();
    const resolve = (squad) => act('squad.resolve', { key: 'build', attempt: 1, decision, reason: 'Stuck', ...squad });
    await expect(resolve({ attempt: 2 })).rejects.toThrow(/attempt 1/);
    if (!reported) await expect(resolve({ decision: 'finish' })).rejects.toThrow(/not sent a final report/);
    await expect(act('squad.accept', { key: 'build', reason: 'Fine' })).rejects.toThrow(/squad\.resolve/);
    await resolve();
    for (let i = 0; i < 20; i++) await tick();
    expect(worker.session.state.removed).toEqual(['job_1']);
    expect((await act('squad.status')).tasks).toMatchObject(tasks);
    expect(prompts).toHaveLength(prompted);
  }));

it('leaves the checked work to the owner when they cancel a stuck check', () => runSquad([
  { key: 'build', brief: 'Build package' }, { key: 'check', brief: 'Test package', verifies: 'build' },
  { key: 'ship', brief: 'Ship package', dependsOn: ['build'] },
], async ({ prompts, act, report, idle, tick, notes }) => {
  await report(prompts[0], 'Package ready');
  await idle(prompts[0]);
  leaveCommand(prompts[1], 'running');
  await idle(prompts[1]);
  await act('squad.resolve', { key: 'check', attempt: 1, decision: 'cancel', reason: 'Stuck' });
  for (let i = 0; i < 20; i++) await tick();
  expect((await act('squad.status')).tasks).toMatchObject([{ state: 'done' }, { state: 'cancelled' }, { state: 'queued' }]);
  expect(notes.at(-1).text).toContain('squad.accept');
  await act('squad.accept', { key: 'build', reason: 'Checked by hand' });
  await tick();
  expect((await act('squad.status')).tasks[2]).toMatchObject({ state: 'running' });
}));

it('keeps the accepted report when the owner finishes a task whose worker session is gone', () => runSquad(chain,
  async ({ prompts, act, report, idle, tick }) => {
    const [worker] = prompts;
    leaveCommand(worker, 'running');
    await report(worker, 'Package ready');
    await idle(worker);
    await act('squad.resolve', { key: 'build', attempt: 1, decision: 'finish', reason: 'Stuck' });
    worker.session.state.deleted = true;
    for (let i = 0; i < 20; i++) await tick();
    expect((await act('squad.status')).tasks[0]).toMatchObject({ state: 'done', summary: 'Package ready' });
  }));
