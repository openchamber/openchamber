import { expect, it, vi } from 'vitest';
import { runSquad } from './squad-flow.test-support.js';

const build = { key: 'build', brief: 'Build' };
const next = { key: 'next', brief: 'Ship', dependsOn: ['build'] };
const plan = tasks => ({ state: 'done', summary: 'Plan', tasks });
const question = { state: 'needs-decision', summary: 'Compiler', question: 'Which compiler?' };
const start = (tasks, scenario) => runSquad(null, async run => {
  await run.act('report.send', plan(tasks), run.prompts[0]);
  await run.idle(run.prompts[0]);
  await scenario(run);
}, 2, true);

it.each(['reserved', 'running', 'finished'])('keeps the check of a %s author', mode => start([
  { ...build, requireAcceptance: mode === 'reserved' }, next, { key: 'proof', brief: 'Check', verifies: 'build', dependsOn: ['next'] },
], async ({ act, prompts, tick, report, idle, saved }) => {
  if (mode === 'finished') {
    await report(prompts[1], 'Built');
    await idle(prompts[1]);
  }
  await act('squad.message', { text: 'Change plan' });
  await tick();
  const edit = verifies => act('report.send', plan([{ key: 'proof', brief: 'Other', ...verifies && { verifies } }]), prompts.at(-1));
  const error = mode === 'reserved' ? /The lead decides proof and its checks/ : /verify build/;
  await expect(edit()).rejects.toThrow(error);
  await expect(edit('next')).rejects.toThrow(error);
  expect(saved().tasks[3].verifies).toBe('build');
}));

it('keeps an assignment unchanged on a message turn', () => start([build, next], async ({ act, prompts, tick, idle, saved }) => {
  await act('squad.message', { text: 'Check plan' });
  await tick();
  const before = saved().tasks[2];
  await act('report.send', plan([next]), prompts[2]);
  await idle(prompts[2]);
  expect(saved().tasks[2]).toEqual(before);
  expect(saved().requests[0].emptyPasses).toBe(0);
}));

it('refuses other work while a member awaits an answer and charges the empty turn', () => start([build, next], async ({ act, prompts, tick, saved }) => {
  await act('report.send', question, prompts[1]);
  await tick();
  for (const task of [next, { key: 'extra', brief: 'Extra' }]) {
    await expect(act('report.send', plan([task]), prompts[2])).rejects.toThrow(/Build.*build.*Which compiler\?.*decisions/s);
  }
  expect(saved().tasks).toHaveLength(3);
  prompts[2].session.endTurn('No change');
  await vi.advanceTimersByTimeAsync(75000);
  expect(saved().requests[0].emptyPasses).toBe(0);
  prompts.at(-1).session.endTurn('No change');
  await vi.advanceTimersByTimeAsync(75000);
  expect(saved().requests[0].emptyPasses).toBe(1);
}));

it('delivers a held acceptance question once after resume', () => start([{ ...build, requireAcceptance: true }], async run => {
  run.hold(true);
  await run.report(run.prompts[1], 'Built');
  await run.idle(run.prompts[1]);
  await run.act('squad.stop');
  await run.tick();
  run.hold(false);
  await run.flush();
  expect(run.notes.some(n => n.text.includes('Review the evidence'))).toBe(false);
  await run.act('squad.resume');
  await run.tick();
  await run.flush();
  await run.restart();
  expect(run.notes.filter(n => n.text.includes('Review the evidence'))).toHaveLength(1);
}));

it.each([true, false])('restores only unanswered member questions after stop before idle, answered=%s', answered =>
  start([build], async ({ act, prompts, tick, saved, notes }) => {
    await act('report.send', question, prompts[1]);
    await tick();
    if (answered) await act('report.send', { ...plan([]), decisions: [{ key: 'build', answer: 'Stable' }] }, prompts[2]);
    await tick();
    await act('squad.stop');
    prompts[1].session.endTurn('Interrupted');
    prompts[2].session.endTurn('Interrupted');
    await tick();
    const count = prompts.length;
    await act('squad.resume');
    await tick();
    const task = saved().tasks[1];
    if (answered) {
      expect(task.question).toBeUndefined();
      expect(task.state).toBe('running');
      expect(prompts.slice(count).some(p => p.text.includes('Stable'))).toBe(true);
    } else {
      expect(prompts.slice(count).filter(p => p.text.includes(question.question))).toHaveLength(1);
    }
    expect(notes.some(n => n.text.includes(question.question))).toBe(false);
  }));

it.each(['squad.status', 'squad.result'])('omits empty resources and isolates squad reads for %s', action =>
  start([{ ...build, resources: ['cache'] }, next], async ({ act, call, prompts, tick, squadId }) => {
    await act('squad.message', { text: 'Check plan' });
    await tick();
    const other = await call('squad.create', { goal: 'Other', tasks: [{ key: 'build', outcome: 'Build', authority: 'Tools', resources: ['secret-cache-name'] }] });
    for (const worker of [prompts[1], prompts[2]]) {
      await expect(call(action, { squadId: other.squadId, all: true }, worker)).rejects.toThrow(/squad|claim/i);
      const data = await call(action, { squadId, all: true }, worker);
      expect(data.tasks.find(t => t.key === 'build').resources).toEqual(['cache']);
      expect(data.tasks.find(t => t.key === 'next')).not.toHaveProperty('resources');
      expect(JSON.stringify(data)).not.toContain('secret-cache-name');
    }
  }));

it('keeps findings from a technical failure without giving it a verdict', () => start([build], async ({ act, prompts, idle, saved }) => {
  const findings = [{ id: 'missing', title: 'Missing compiler', detail: 'No compiler installed' }];
  await act('report.send', { state: 'failed', summary: 'Build failed', findings }, prompts[1]);
  await idle(prompts[1]);
  expect(saved().tasks[1]).toMatchObject({ state: 'blocked', findings });
  expect(saved().tasks[1].outcome).toBeUndefined();
}));
