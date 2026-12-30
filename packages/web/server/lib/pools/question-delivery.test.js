import { expect, it } from 'vitest';
import { runSquad } from './squad-flow.test-support.js';

const ask = (run, worker, question) => run.act('report.send', { state: 'needs-decision', summary: 'Scope', question }, worker);

it.each([false, true])('keeps a held decision across an unrelated lead message, replaced: %s', replaced => runSquad(null, async run => {
  run.hold(true);
  await ask(run, run.prompts[0], 'Synchronize revocation?');
  await run.idle(run.prompts[0]);
  await run.act('squad.message', { text: 'Extensions owns the OFF branch' });
  await run.tick();
  expect(run.prompts[1].text).toContain('Extensions owns');
  if (replaced) {
    await ask(run, run.prompts[1], 'Synchronize only the lease?');
    await run.idle(run.prompts[1]);
  }
  run.hold(false);
  await run.flush();
  expect(run.notes).toHaveLength(1);
  expect(run.notes[0].text).toContain(replaced ? 'Synchronize only the lease?' : 'Synchronize revocation?');
  if (replaced) expect(run.notes[0].text).not.toContain('Synchronize revocation?');
  await run.call('squad.answer', { squadId: run.squadId, answer: 'Yes' });
  await run.tick();
  expect(run.saved().tasks[0].question).toBeUndefined();
}, 2, true));

it.each(['answer', 'stop'])('drops a held coordinator question after %s', action => runSquad(null, async run => {
  run.hold(true);
  await ask(run, run.prompts[0], 'Ship now?');
  await run.idle(run.prompts[0]);
  if (action === 'stop') await run.act('squad.stop');
  else await run.act('squad.answer', { key: 'coordinator', answer: 'Yes' });
  await run.tick();
  run.hold(false);
  await run.flush();
  expect(run.notes.filter(n => n.text.includes('Ship now?'))).toHaveLength(0);
}, 2, true));

it('keeps only unanswered questions in the lead batch', () => runSquad([
  { key: 'one', outcome: 'One', authority: 'Choose' }, { key: 'two', outcome: 'Two', authority: 'Choose' },
], async run => {
  run.hold(true);
  for (const [i, text] of ['Which version?', 'Which platform?'].entries()) {
    await ask(run, run.prompts[i], text);
    await run.idle(run.prompts[i]);
  }
  await run.act('squad.answer', { key: 'one', answer: 'Stable' });
  await run.tick();
  run.hold(false);
  await run.flush();
  expect(run.notes).toHaveLength(1);
  expect(run.notes[0].text).toContain('Which platform?');
  expect(run.notes[0].text).not.toContain('Which version?');
  expect(run.notes[0].metadata.count).toBe(1);
}, 2, true));

it.each(['busy', 'checking'])('drops the ordinary owner question answered during the current turn: %s', mode => runSquad([{ key: 'one', brief: 'One' }], async run => {
  const check = Promise.withResolvers();
  run.hold(mode === 'busy' ? true : check.promise);
  await ask(run, run.prompts[0], 'Ship now?');
  await run.idle(run.prompts[0]);
  await run.act('squad.answer', { key: 'one', answer: 'Yes' });
  check.resolve(false);
  run.hold(false);
  await run.tick();
  expect(run.notes).toHaveLength(0);
}));

it('starts the coordinator on the accepted question and holds the worker until idle', () => runSquad(null, async run => {
  const { act, idle, tick, prompts, saved } = run;
  await act('report.send', { state: 'done', summary: 'Build', tasks: [{ key: 'fix', brief: 'Fix' }] }, prompts[0]);
  await idle(prompts[0]);
  await ask(run, prompts[1], 'Which compiler?');
  await tick();
  expect(prompts[2]?.text).toContain('Which compiler?');
  await act('report.send', { state: 'done', summary: 'Compiler', decisions: [{ key: 'fix', answer: 'Stable' }] }, prompts[2]);
  await idle(prompts[2]);
  expect(saved().tasks[1].attempts).toBe(1);
  expect(prompts).toHaveLength(3);
  await idle(prompts[1]);
  expect(prompts[3].text).toContain('Stable');
  expect(prompts).toHaveLength(4);
}, 2, true));
