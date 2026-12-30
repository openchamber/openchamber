import { expect, it, vi } from 'vitest';
import { runSquad } from './squad-flow.test-support.js';
import { squadItem } from '../work-board/squad-items.js';

const task = { key: 'compile', brief: 'Compile', maxRework: 1 };
const manual = [{ key: 'compile', outcome: 'Compile', authority: 'Choose compiler', maxRework: 1 }];
const minutes = n => vi.advanceTimersByTimeAsync(n * 60000);
function start(worker, emit) {
  worker.session.state.active = true;
  worker.session.state.records.unshift({ type: 'assistant', id: 'step', time: { created: Date.now() }, content: [] });
  emit(worker, 'session.step.started', { assistantMessageID: 'step' });
}

it.each(['manual', 'coordinator', 'member'])('recovers a stalled %s across restart, then escalates once', mode =>
  runSquad(mode === 'manual' ? manual : null, async ({ prompts, emit, restart, tick, act, idle, notes, squads }) => {
    if (mode === 'member') {
      await act('report.send', { state: 'done', summary: 'Plan', tasks: [task] }, prompts[0]);
      await idle(prompts[0]);
    }
    const original = prompts.at(-1);
    for (let n = 0; n < 3; n++) {
      const w = prompts.at(-1);
      if (n === 1) {
        expect(w.id).toBe(original.id);
        expect(w.text).toContain('interrupted');
        expect(w.text).not.toContain('Task compile:');
      }
      if (n === 2) {
        expect(w.id).not.toBe(original.id);
        for (const part of [original.id, 'git push', 'Published branch', 'Never repeat']) expect(w.text).toContain(part);
      }
      start(w, emit);
      if (!n) w.session.state.records[0].content.push(
        { type: 'tool', name: 'shell', state: { status: 'completed', input: { command: 'git push' } } },
        { type: 'text', text: 'Published branch' },
      );
      await minutes(6);
      if (!n) await restart();
      emit(w, 'session.retry.scheduled');
      await minutes(5);
      expect(w.session.state.interrupts).toBe(n === 1 ? 2 : 1);
      const squad = squads().squads[0];
      expect(squad.status.tasks.find(t => t.sessionId === w.id).state).toBe('stalled-on-provider');
      expect(squadItem(squad)).toMatchObject({ state: 'stopped', stuck: true, why: expect.stringContaining('stalled-on-provider') });
      w.session.endTurn('', 'interrupted');
      await tick();
      await tick();
    }
    if (mode === 'member') expect(prompts.at(-1).text).toContain('model provider did not answer');
    else expect(notes.filter(n => n.text.includes('model provider did not answer'))).toHaveLength(1);
  }, 2, true));

it('waits through scheduled retries but caps an unbroken series at thirty minutes', () =>
  runSquad([{ ...task, maxRework: 0 }], async ({ prompts, emit, notes, tick }) => {
    for (let i = 0; i < 2; i++) {
      const w = prompts.at(-1);
      const begin = Date.now();
      for (const n of [1, 2, 3]) {
        start(w, emit);
        const step = w.session.state.records[0];
        step.time.completed = Date.now();
        step.error = { message: `overloaded ${n}` };
        step.retry = { attempt: n, at: Date.now() + 12 * 60000, error: { message: `overloaded ${n}` } };
        await minutes(n === 3 ? 5 : 12);
        expect(w.session.state.interrupts).toBe(i);
      }
      expect(Date.now() - begin).toBe(29 * 60000);
      await minutes(2);
      expect(w.session.state.interrupts).toBe(i + 1);
      w.session.endTurn('', 'interrupted');
      await tick();
      await tick();
    }
    expect(notes.at(-1).text).toContain('overloaded 3');
  }));

it('ignores busy and retry events and recovers an errored step with no output', () =>
  runSquad([task], async ({ prompts, emit }) => {
    const w = prompts[0];
    start(w, emit);
    await minutes(8);
    Object.assign(w.session.state.records[0], { error: { message: 'Socket closed' }, finish: 'error' });
    w.session.state.records[0].time.completed = Date.now();
    emit(w, 'session.step.failed');
    emit(w, 'session.retry.scheduled');
    emit(w, 'session.status', { status: { type: 'busy' } });
    await minutes(3);
    expect(w.session.state.interrupts).toBe(1);
  }));

it('protects slow output, a running tool, shell and bound wait', () => runSquad([task], async ({ prompts, act, emit, restart }) => {
  const w = prompts[0];
  start(w, emit);
  await minutes(8);
  emit(w, 'session.reasoning.delta', { delta: 'x' });
  await minutes(8);
  emit(w, 'session.tool.called', { id: 'tool' });
  w.session.state.records[0].content.push({ type: 'tool', state: { status: 'running' } });
  await restart();
  await minutes(16);
  w.session.state.records[0].content = [];
  emit(w, 'session.tool.success', { id: 'tool' });
  w.session.state.jobs.push(w.session.job());
  await minutes(16);
  await act('report.send', { state: 'waiting', summary: 'Building', waitingOn: ['job_1'] }, w);
  w.session.state.jobs = [];
  await minutes(16);
  expect(w.session.state.interrupts).toBe(0);
}));

it('keeps a foreground shell alive and detects the unanswered step after it', () =>
  runSquad([task], async ({ prompts, emit }) => {
    const w = prompts[0];
    start(w, emit);
    w.session.state.shells = [{ metadata: { sessionID: w.id }, status: 'running' }];
    await minutes(17);
    expect(w.session.state.interrupts).toBe(0);
    w.session.state.shells = [];
    await minutes(11);
    expect(w.session.state.interrupts).toBeGreaterThan(0);
  }));
