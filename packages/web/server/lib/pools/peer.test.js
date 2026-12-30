import { expect, it, vi } from 'vitest';
import { runSquad } from './squad-flow.test-support.js';

const second = async run => {
  const result = await run.call('squad.create', { title: 'Build', outcome: 'Provide binaries', authority: 'Choose tools' });
  await run.tick();
  return result.squadId;
};
const plan = (run, worker, key) => run.act('report.send', { state: 'done', summary: 'Plan', tasks: [{ key, brief: key }] }, worker);
const send = (run, worker, squadId, text) => run.call('squad.message', { squadId, text }, worker);

it('routes peer requests and replies without waking the lead or making a delivered event an instruction', () => runSquad(null, async run => {
  const { prompts, call, idle, tick, squadId, notes } = run;
  const other = await second(run);
  expect(prompts[1].text).toContain(`Other squads of this team:\nPrepare release (${squadId}): Prepare release · working`);
  await plan(run, prompts[1], 'compile');
  await idle(prompts[1]);
  await expect(send(run, prompts[2], squadId, 'Cross')).rejects.toThrow(/coordinator/);
  await send(run, prompts[0], 'Build', 'Need sum');
  await tick();
  expect(prompts[3].text).toContain(`From the coordinator of "Prepare release" (${squadId}), a peer squad of your team:\nNeed sum\nReply with squad.message {squadId:"${squadId}", text}.`);
  await send(run, prompts[3], squadId, 'Ready');
  await tick();
  expect(prompts[0].session.state.notes.at(-1).text).toContain(`From the coordinator of "Build" (${other})`);
  for (const id of [squadId, other]) {
    const status = await call('squad.status', { squadId: id });
    expect(status.peerMessages.map(m => m.text)).toEqual(['Need sum', 'Ready']);
    expect(status.needsLead).toBe(false);
  }
  await run.act('report.send', { state: 'done', summary: 'Done', evidence: ['ok'], result: { conclusion: 'met' } }, prompts[0]);
  expect(notes).toEqual([]);
}, 2, true));

it.each(['reply', 'pass'])('clears a late peer line after a coordinator %s', mode => runSquad(null, async run => {
  const id = await second(run);
  await send(run, run.prompts[0], id, 'Where?');
  const board = async () => (await run.call('lead.board')).board;
  expect(await board()).not.toContain('Unanswered between squads');
  vi.setSystemTime(Date.now() + 601000);
  expect(await board()).toContain('Unanswered between squads: "Prepare release" asked "Build" 10 min ago: Where?');
  if (mode === 'reply') await send(run, run.prompts[1], run.squadId, 'Here');
  else {
    await run.tick();
    await plan(run, run.prompts[1], 'find');
    await run.idle(run.prompts[1]);
  }
  expect(await board()).not.toContain('Unanswered between squads');
}, 2, true));

it('bounds the facts in the next prompt and never sends active notices', () => runSquad(null, async run => {
  for (let i = 0; i < 13; i++) {
    await run.call('squad.knowledge', { team: true, key: `entry-${i}`, text: 'x'.repeat(500) }, run.prompts[0]);
  }
  await run.tick();
  expect(run.prompts[0].session.state.notes).toEqual([]);
  vi.setSystemTime(Date.now() + 60000);
  await second(run);
  const lines = run.prompts[1].text.split('Team facts:\n')[1].split('\n');
  expect(lines).toHaveLength(12);
  expect(lines[0]).toMatch(/^entry-12 \(Prepare release, 1 min ago\):/);
  expect(lines[11]).toMatch(/^entry-1 /);
  expect(lines.every(line => line.length <= 300)).toBe(true);
}, 2, true));

it.each([false, true])('resumes on last member completion with an unanswered peer message, explicit wait: %s', explicit => runSquad(null, async run => {
  const id = await second(run);
  await plan(run, run.prompts[0], 'test');
  await run.idle(run.prompts[0]);
  const member = run.prompts[2];
  await run.act('squad.message', { text: 'Check build availability' });
  await run.tick();
  const manager = run.prompts[3];
  await send(run, manager, id, 'Where?');
  await run.act('report.send', { state: 'waiting', summary: 'Testing', ...explicit && { waitingOn: ['test'] } }, manager);
  await run.idle(manager);
  await run.report(member, 'Tested');
  await run.idle(member);
  expect(run.prompts[4]?.id).toBe(manager.id);
  await expect(run.act('report.send', { state: 'waiting', summary: 'Peer reply' }, run.prompts[4])).rejects.toThrow(/No member/);
  await run.act('report.send', { state: 'done', summary: 'Tested', evidence: ['Passed'],
    result: { conclusion: 'partly', remaining: 'Need build' } }, run.prompts[4]);
  await run.idle(run.prompts[4]);
  expect(run.saved().result.remaining).toBe('Need build');
}, 2, true));

it.each(['done', 'stopped'])('records each distinct request to a %s squad once across intervening sends', state => runSquad(null, async run => {
  const id = await second(run);
  if (state === 'done') {
    await run.act('report.send', { state: 'done', summary: 'Done', evidence: ['ok'], result: { conclusion: 'met' } }, run.prompts[1]);
    await run.idle(run.prompts[1]);
  } else {
    await run.call('squad.stop', { squadId: id });
    run.prompts[1].session.endTurn('Interrupted');
    await run.tick();
  }
  const request = async text => {
    const receipt = await send(run, run.prompts[0], id, text);
    await run.tick();
    await run.flush();
    return receipt;
  };
  const first = await request('Need build');
  await request('Need checksum');
  expect(await request('Need build')).toEqual(first);
  for (const text of ['Need build', 'Need checksum']) expect(run.notes.filter(n => n.text.includes(text))).toHaveLength(1);
  const status = await run.call('squad.status', { squadId: run.squadId });
  expect(status.peerMessages.map(m => [m.text, m.peer.title, m.to.agent])).toEqual([
    ['Need build', 'Build', 'lead'], ['Need checksum', 'Build', 'lead'],
  ]);
  expect((await run.call('squad.messages', { squadId: run.squadId })).messages).toEqual(status.peerMessages);
}, 2, true));

it.each(['done', 'stopped'])('delivers a held request to a %s squad even after the sender concludes or asks another question', async state => {
  for (const conclude of [true, false]) await runSquad(null, async run => {
    const id = await second(run);
    if (state === 'done') {
      await run.act('report.send', { state: 'done', summary: 'Done', evidence: ['ok'], result: { conclusion: 'met' } }, run.prompts[1]);
      await run.idle(run.prompts[1]);
    } else {
      await run.call('squad.stop', { squadId: id });
      run.prompts[1].session.endTurn('Interrupted');
      await run.tick();
    }
    run.hold(true);
    await send(run, run.prompts[0], id, 'Need build');
    await run.tick();
    await run.act('report.send', conclude ? { state: 'done', summary: 'Done', evidence: ['ok'], result: { conclusion: 'met' } }
      : { state: 'needs-decision', summary: 'Scope', question: 'Which branch?' }, run.prompts[0]);
    await run.idle(run.prompts[0]);
    run.hold(false);
    await run.flush();
    expect(run.notes.filter(n => n.text.includes('Need build'))).toHaveLength(1);
    if (conclude) expect(run.saved().state).toBe('done');
    else {
      expect(run.saved().tasks[0].question).toBe('Which branch?');
      expect(run.notes.filter(n => n.text.includes('Which branch?'))).toHaveLength(1);
    }
  }, 2, true);
});

it.each(['done', 'stopping', 'stopped', 'closed'])('sends the lead one decision when the receiver is %s', state => runSquad(null, async run => {
  const id = await second(run);
  if (state === 'done' || state === 'closed') {
    await run.act('report.send', { state: 'done', summary: 'Done', evidence: ['ok'], result: { conclusion: 'met' } }, run.prompts[1]);
    await run.idle(run.prompts[1]);
    if (state === 'closed') await run.call('squad.close', { squadId: id });
  } else {
    await run.call('squad.stop', { squadId: id });
    if (state === 'stopped') {
      run.prompts[1].session.endTurn('Interrupted');
      await run.tick();
    }
  }
  for (let i = 0; i < 2; i++) expect(await send(run, run.prompts[0], id, 'Need sum')).toMatch(/^"[^"]+" (has finished|is stopped|is closed for good), so your request went to the lead, who will (reopen it or )?answer you\. Go on with what does not depend on it\.$/);
  if (state === 'stopping') {
    await run.tick();
    expect(run.notes.some(n => n.text.includes('Resume it'))).toBe(false);
    run.prompts[1].session.endTurn('Interrupted');
  }
  await run.tick();
  await run.flush();
  const questions = run.notes.filter(n => n.text.includes('Squad "Prepare release" needs something from "Build"'));
  expect(questions).toHaveLength(1);
  if (state === 'closed') expect(questions[0].text).not.toContain('squad.enqueue');
  else expect(questions[0].text).toContain(state === 'done'
    ? `which has finished: Need sum. Reopen it with squad.enqueue {squadId:"${id}", outcome}, or answer "Prepare release" with squad.answer.`
    : `which is stopped: Need sum. Resume it with squad.resume {squadId:"${id}"} and pass this on, or answer "Prepare release" with squad.answer.`);
  expect((await run.call('squad.messages', { squadId: id })).messages).toEqual([]);
  await run.act('report.send', { state: 'waiting', summary: 'Waiting for lead' }, run.prompts[0]);
  await run.idle(run.prompts[0]);
  expect(run.saved().tasks[0].state).toBe('blocked');
  await run.call('squad.answer', { squadId: run.squadId, answer: 'Cancel it' });
  await run.tick();
  expect(run.prompts.at(-1).text).toContain('Cancel it');
  if (state === 'done') {
    await run.call('squad.enqueue', { squadId: id, outcome: 'New function' });
    await run.tick();
    expect(run.prompts.at(-1).text).toContain('New function');
  } else if (state !== 'closed') {
    await run.call('squad.resume', { squadId: id });
    await run.call('squad.message', { squadId: id, text: 'Need sum' });
    await run.tick();
    expect(run.prompts.at(-1).text).toContain('Need sum');
  }
}, 2, true));

it('replaces keyed team facts, adds them to member and coordinator prompts and sends roster changes once', () => runSquad(null, async run => {
  const { prompts, call, tick, idle, act } = run;
  const id = await second(run);
  await call('squad.knowledge', { team: true, key: 'binary', text: 'old-path' }, prompts[1]);
  await act('report.send', { state: 'done', summary: 'Plan', knowledge: [{ team: true, key: 'binary', text: 'new-path' }],
    tasks: [{ key: 'compile', brief: 'Compile' }] }, prompts[1]);
  await idle(prompts[1]);
  expect(prompts[2].text).toContain('Team facts:');
  expect(prompts[2].text).toContain('new-path');
  await expect(call('squad.knowledge', { team: true, key: 'binary', text: 'wrong' }, prompts[2])).rejects.toThrow(/coordinator/);
  await plan(run, prompts[0], 'test');
  await idle(prompts[0]);
  await act('squad.message', { text: 'First' });
  await tick();
  expect(prompts[4].text).toContain(`Build (${id}): Provide binaries · working`);
  expect(prompts[4].text).toContain('new-path');
  expect(prompts[4].text).not.toContain('old-path');
  await plan(run, prompts[4], 'more');
  await idle(prompts[4]);
  await act('squad.message', { text: 'Again' });
  await tick();
  expect(prompts.at(-1).text).not.toContain('Other squads of this team:');
  expect(prompts.at(-1).text).toContain('new-path');
}, 2, true));
