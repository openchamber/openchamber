import { expect, it, vi } from 'vitest';
import { runSquad } from './squad-flow.test-support.js';

const plan = async run => {
  await run.act('report.send', { state: 'done', summary: 'Plan', tasks: [
    { key: 'build', brief: 'Build' }, { key: 'ship', brief: 'Ship', dependsOn: ['build'] },
  ] }, run.prompts[0]);
  await run.idle(run.prompts[0]);
};

const peer = async run => {
  const { squadId } = await run.call('squad.create', { title: 'Build', outcome: 'Build', authority: 'Tools' });
  await run.tick();
  await run.call('squad.message', { squadId, text: 'Where?' }, run.prompts[0]);
  await run.tick();
  await run.act('report.send', { state: 'done', summary: 'Plan', tasks: [{ key: 'compile', brief: 'Compile' }] }, run.prompts[1]);
  return run.prompts[1].session;
};

it.each(['shell', 'subagent', 'child'])('holds an unanswered request while the receiver runs a %s', kind => runSquad(null, async run => {
  const receiver = await peer(run);
  const child = run.prompts[0];
  if (kind !== 'shell') child.session.state.active = true;
  if (kind === 'child') child.session.state.children[child.id] = run.prompts[1].id;
  else receiver.state.jobs = [{ ...receiver.job(), kind, ...(kind === 'subagent' && { childSessionID: child.id }) }];
  receiver.endTurn('Still running');
  await run.tick();
  expect(run.saved().messages).toHaveLength(1);
  receiver.state.jobs = [];
  child.session.state.active = false;
  receiver.endTurn('Found it');
  await run.tick();
  expect(run.saved().messages[1]?.text).toContain('Its last words: "Found it"');
}, 2, true));

it.each(['member', 'peer'])('ignores text before the last incoming message for a %s', mode => runSquad(null, async run => {
  if (mode === 'member') await plan(run);
  else await peer(run);
  const session = run.prompts[1].session;
  session.endTurn('Stale');
  session.state.records.splice(1, 0, { type: 'assistant', time: { created: Date.now() }, content: [] },
    { id: 'msg_notice', type: 'synthetic', time: { created: Date.now() } });
  await vi.advanceTimersByTimeAsync(45000);
  if (mode === 'member') expect(run.saved().tasks[1].awaitingVerdict).toBeUndefined();
  else {
    expect(run.saved().messages).toHaveLength(1);
    vi.setSystemTime(Date.now() + 601000);
    expect((await run.call('lead.board')).board).toContain('Unanswered between squads');
  }
}, 2, true));

it.each([false, true])('alerts the lead on the third silent ending, intervening progress=%s', progress => runSquad(null, async run => {
  await plan(run);
  for (let i = 1; i <= 3; i++) {
    const member = run.prompts.at(-1);
    if (progress && i === 2) await run.act('report.send', { state: 'progress', summary: 'Compiling' }, member);
    member.session.endTurn(`Partial ${i}`);
    await run.tick();
    if (i === 3 && !progress) {
      await run.flush();
      expect(run.notes.at(-1)?.text).toContain('no observed progress');
      expect(run.notes.at(-1)?.text).toContain('Its last words: "Partial 3"');
      expect(run.saved().tasks[1].attempt.stallAt).toBeDefined();
      await run.restart();
      expect(run.notes).toHaveLength(1);
      await run.act('squad.resolve', { key: 'build', attempt: 3, decision: 'cancel', reason: 'Stop' });
      await run.tick();
      expect(run.saved().tasks[1].state).toBe('cancelled');
      return;
    }
    const manager = run.prompts.at(-1);
    expect(manager.text).toContain(`Its last words: "Partial ${i}"`);
    expect(run.notes).toEqual([]);
    await run.call('squad.message', { squadId: run.squadId, to: { task: 'build' }, text: 'Continue' }, manager);
    await run.tick();
    await run.act('report.send', { state: 'waiting', summary: 'Working' }, manager);
    await run.idle(manager);
  }
}, 2, true));

it('counts ignored text under the existing empty-pass limit while dependents wait', () => runSquad(null, async run => {
  await plan(run);
  run.prompts[1].session.endTurn('Here');
  await run.tick();
  for (let i = 0; i <= 6; i++) {
    run.prompts.at(-1).session.endTurn('Nothing');
    await vi.advanceTimersByTimeAsync(45000);
    expect(run.saved().requests[0].emptyPasses).toBe(i);
  }
  expect(run.saved().tasks[0].question).toContain('build ended its turn without a report');
  expect(run.saved().tasks[2].attempts).toBe(0);
}, 2, true));

it.each(['interrupted', 'failed', 'empty', 'job', 'waiting'])('does not offer a verdict for %s', mode => runSquad(null, async run => {
  await plan(run);
  const worker = run.prompts[1];
  if (mode === 'job') worker.session.state.jobs = [worker.session.job()];
  if (mode === 'waiting') {
    await run.act('report.send', { state: 'waiting', summary: 'Need input' }, worker);
    worker.session.reportTurn('Need input', 'waiting');
  } else worker.session.endTurn(mode === 'empty' ? '  ' : 'Unfinished', ['interrupted', 'failed'].includes(mode) ? mode : 'succeeded');
  await vi.advanceTimersByTimeAsync(45000);
  expect(run.saved().tasks[1].awaitingVerdict).toBeUndefined();
  expect(run.prompts.slice(2).some(p => p.text.includes('Its last words:'))).toBe(false);
}, 2, true));

it('holds dependents until the coordinator accepts plain text, including after a restart and another turn', () => runSquad(null, async run => {
  await plan(run);
  const { prompts, tick, saved, notes } = run;
  prompts[1].session.endTurn('earlier');
  prompts[1].session.state.records[1].content.push({ type: 'text', text: '  Half done  ' });
  await run.restart();
  expect(prompts[2]?.text).toContain('Task build ended its turn without a report. Its last words: "Half done".');
  expect(saved().tasks[1].firstEnding).toBeUndefined();
  expect(saved().tasks[2].attempts).toBe(0);
  await run.call('squad.message', { squadId: run.squadId, to: { task: 'build' }, text: 'Finish it' }, prompts[2]);
  await tick();
  expect(prompts[3]?.id).toBe(prompts[1].id);
  expect(prompts[3].text).toContain('Finish it');
  await run.act('report.send', { state: 'waiting', summary: 'Working' }, prompts[2]);
  await run.idle(prompts[2]);
  prompts[3].session.endTurn('x'.repeat(2100));
  await tick();
  expect(prompts[4]?.text).toContain(`Its last words: "${'x'.repeat(1999)}…".`);
  expect(saved().tasks[1].state).toBe('blocked');
  await run.act('report.send', { state: 'done', summary: 'OK', decisions: [{ key: 'build', decision: 'accept', reason: 'Ready' }] }, prompts[4]);
  await run.idle(prompts[4]);
  expect(saved().tasks[1]).toMatchObject({ state: 'done', accepted: true, outcome: 'pass' });
  expect(saved().tasks[2].attempts).toBe(1);
  expect(prompts[5].text).toContain(`${'x'.repeat(1999)}…`);
  expect(notes).toEqual([]);
}, 2, true));

it('returns only delivered requests once, without a lead turn', () => runSquad(null, async run => {
  const { prompts, call, tick, saved, notes } = run;
  const { squadId } = await call('squad.create', { title: 'Build', outcome: 'Build', authority: 'Tools' });
  await tick();
  await call('squad.message', { squadId, text: 'A'.repeat(320) }, prompts[0]);
  await tick();
  await run.act('report.send', { state: 'done', summary: 'Plan', tasks: [{ key: 'compile', brief: 'Compile' }] }, prompts[1]);
  await call('squad.message', { squadId, text: 'Later' }, prompts[0]);
  prompts[1].session.endTurn('  Here  ');
  await run.restart();
  await tick();
  const answer = `"Build" ended its turn without answering your request ("${'A'.repeat(300)}"). Its last words: "Here". If that does not answer it, ask again with squad.message {squadId:"${squadId}", text}.`;
  expect(prompts[0].session.state.notes.map(n => n.text)).toContain(answer);
  await run.restart();
  expect(saved().messages.map(m => m.text)).toEqual(['A'.repeat(320), 'Later', answer]);
  expect(saved().messages[0].peer.answered).toBe(true);
  expect(saved().messages[1].peer.answered).toBe(false);
  vi.setSystemTime(Date.now() + 601000);
  expect((await call('lead.board')).board).not.toContain('A'.repeat(40));
  expect(notes).toEqual([]);
  await call('squad.message', { squadId, text: 'A'.repeat(320) }, prompts[0]);
  expect(saved().messages).toHaveLength(4);
}, 2, true));

it('does not forward text after an explicit answer or on an interrupted turn', () => runSquad(null, async run => {
  const { prompts, call, tick, saved } = run;
  const { squadId } = await call('squad.create', { title: 'Peer', outcome: 'Proof', authority: 'Tools' });
  await tick();
  await call('squad.message', { squadId, text: 'Proof?' }, prompts[0]);
  await tick();
  await call('squad.message', { squadId: run.squadId, text: 'Ready' }, prompts[1]);
  await call('squad.message', { squadId, text: 'Where?' }, prompts[0]);
  await tick();
  prompts[1].session.endTurn('Not here', 'interrupted');
  await vi.advanceTimersByTimeAsync(45000);
  expect(saved().messages.map(m => m.text)).toEqual(['Proof?', 'Ready', 'Where?']);
}, 2, true));
