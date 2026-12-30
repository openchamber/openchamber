import { expect, it } from 'vitest';
import { runSquad } from './squad-flow.test-support.js';
import { coordinatorPrompt, coordinatorTask } from './coordinator.js';
import { create, mutate } from './queue.js';

const task = key => ({ key, brief: `Build ${key}` });
const coordinated = scenario => runSquad(null, scenario, 5, true);
async function start({ act, prompts, idle }, tasks) {
  await act('report.send', { state: 'done', summary: 'Plan', tasks }, prompts[0]);
  await idle(prompts[0]);
}
const decide = (key, decision) => ({ state: 'done', summary: 'Review', decisions: [{ key, decision, reason: 'Known limitation' }] });

it('collects exceptional endings during a turn, keeps passes quiet and never executes proposed tasks directly', () => coordinated(async run => {
  const { prompts, report, idle, saved, act } = run;
  await start(run, ['one', 'two', 'three', 'four', 'five'].map(task));
  await report(prompts[1], 'Clean');
  await idle(prompts[1]);
  expect(prompts).toHaveLength(6);
  await report(prompts[2], 'Incomplete', { outcome: 'partial' });
  await idle(prompts[2]);
  expect(prompts[6]?.id).toBe(prompts[0].id);
  await report(prompts[3], 'Issue', { findings: [{ id: 'a', title: 'Gap', detail: 'Missing test' }] });
  await idle(prompts[3]);
  await report(prompts[4], 'Next steps', { tasks: [task('suggestion')] });
  await idle(prompts[4]);
  expect(prompts).toHaveLength(7);
  await act('report.send', { state: 'waiting', summary: 'Waiting for five' }, prompts[6]);
  await idle(prompts[6]);
  expect(prompts).toHaveLength(8);
  expect(prompts[7].text).toContain('Missing test');
  expect(prompts[7].text).toContain('Build suggestion');
  expect(saved().tasks).toHaveLength(6);
  expect(saved().requests[0].emptyPasses).toBe(0);
}));

it('resumes for a negative verdict without dependencies while another member works', () => coordinated(async run => {
  await start(run, [task('audit'), task('other')]);
  await run.report(run.prompts[1], 'Broken', { outcome: 'fail' });
  await run.idle(run.prompts[1]);
  expect(run.prompts[3]?.id).toBe(run.prompts[0].id);
  await run.act('report.send', decide('audit', 'rework'), run.prompts[3]);
  expect(run.saved().requests[0].passPending).toBeUndefined();
}));

it('keeps an exhausted check of lead-reserved work with the lead', () => coordinated(async run => {
  const { prompts, report, idle, notes, saved } = run;
  await start(run, [{ ...task('part'), requireAcceptance: true }, { ...task('check'), verifies: 'part', maxRework: 0 }]);
  await report(prompts[1], 'Built');
  await idle(prompts[1]);
  await report(prompts[2], 'Broken', { outcome: 'fail' });
  await idle(prompts[2]);
  expect(saved().tasks[0].attempts).toBe(1);
  expect(notes.at(-1)?.text).toContain('Correction limit reached');
}));

it('gives the coordinator three extra corrections shared with the check, then allows closure', () => coordinated(async run => {
  const { prompts, report, idle, notes, act, restart, saved } = run;
  await start(run, [task('part'), { ...task('check'), verifies: 'part', maxRework: 0 }]);
  for (let i = 0; i <= 3; i++) {
    await report(prompts.at(-1), 'Built');
    await idle(prompts.at(-1));
    await report(prompts.at(-1), 'Broken', { outcome: 'fail' });
    await idle(prompts.at(-1));
    expect(prompts.at(-1).text).toContain('When corrections are used up, decide yourself');
    expect(notes).toHaveLength(0);
    if (i === 3) break;
    await act('report.send', decide('check', i === 1 ? 'rework' : 'retry'), prompts.at(-1));
    await idle(prompts.at(-1));
    if (i === 1) await restart();
  }
  for (const key of ['part', 'check']) {
    await expect(act('report.send', decide(key, 'rework'), prompts.at(-1))).rejects.toThrow(/close or re-plan/i);
  }
  await act('report.send', decide('check', 'close'), prompts.at(-1));
  await idle(prompts.at(-1));
  await report(prompts.at(-1), 'Shipped', { result: { conclusion: 'met' } });
  await idle(prompts.at(-1));
  expect(JSON.stringify(saved().result)).toContain('Known limitation');
}));

it('allows a technical retry after exhaustion and a new author instead of another retry', () => coordinated(async run => {
  const { prompts, act, idle, saved } = run;
  await start(run, [{ ...task('part'), maxRework: 0 }, task('other')]);
  const fail = async worker => {
    await act('report.send', { state: 'failed', summary: 'Compiler unavailable' }, worker);
    await idle(worker);
  };
  await fail(prompts[1]);
  await act('report.send', decide('part', 'retry'), prompts.at(-1));
  await idle(prompts.at(-1));
  await fail(prompts.at(-1));
  await act('report.send', { ...decide('part', 'close'), tasks: [task('replacement')] }, prompts.at(-1));
  await idle(prompts.at(-1));
  expect(saved().tasks.at(-1).state).toBe('running');
  expect(prompts.at(-1).id).not.toBe(prompts[1].id);
}));

it('describes only current inherited roles and summarizes each explicit profile', () => {
  const model = 'fixture/approved';
  const pool = create('owner', '/project', { goal: 'Build', authority: 'Tools', approvedModels: [model] });
  const prompt = () => coordinatorPrompt(pool, coordinatorTask(pool));
  expect(prompt()).toContain('Roles, set as role on a task (execute when left out): discover reads and maps and changes nothing; execute builds a part; verify is a fresh check of one part by someone who did not write it; integrate joins parts built separately and proves them together.');
  mutate(pool, 'squad.configure', { removeRoles: ['integrate'], roles: [
    { name: 'verify', model, instructions: 'Read tests. Skip builds.' },
    { name: 'qa', model, instructions: 'Audit files! Never edit.' },
  ] });
  expect(prompt()).not.toMatch(/integrate joins|verify is a fresh|Skip builds|Never edit/);
  expect(prompt()).toContain('verify (fixture/approved): Read tests.');
  expect(prompt()).toContain('qa (fixture/approved): Audit files!');
});
