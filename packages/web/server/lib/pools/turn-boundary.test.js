import { expect, it, vi } from 'vitest';
import { runSquad } from './squad-flow.test-support.js';
import { queueSummary } from '../work-board/queue-summary.js';

const plan = tasks => ({ state: 'done', summary: 'Plan', tasks });
const build = { key: 'avd', title: 'Launch two emulators', brief: 'Start emulators' };
const device = { key: 'device', brief: 'Check device', dependsOn: ['avd'] };
const sibling = { ...device, dependsOn: [] };
async function park(run, worker, key) {
  const wait = { state: 'waiting', summary: 'Need path', ...key && { waitingOn: [key] } };
  await run.act('report.send', wait, worker);
  worker.session.reportTurn(wait.summary, 'waiting');
  Object.assign(worker.session.state.records[1].content[1].state.input.parameters, wait);
}
it('returns a usable close decision for invalid dependents', () => runSquad(null, async run => {
  await expect(run.act('report.send', { ...plan([]), decisions: [{ key: 'avd', decision: 'close', reason: 'Enough', dependents: true }] }, run.prompts[0]))
    .rejects.toThrow(/avd.*dependents:"start".*"cancel"/);
}));
const start = (tasks, scenario, limit = 2) => runSquad(null, async run => {
  await run.act('report.send', plan(tasks), run.prompts[0]);
  await run.idle(run.prompts[0]);
  await scenario(run, run.prompts[1]);
}, limit);

it.each([false, true])('closes the idle emulator claim without killing its jobs, restart=%s', restart =>
  start([build, device], async (run, worker) => {
    const { session } = worker;
    session.state.jobs = [session.job(), { ...session.job(), id: 'job_2', command: 'emulator' }];
    await run.report(worker, 'Both ready');
    if (!restart) await expect(run.act('squad.message', { to: { task: 'avd' }, text: 'More' })).rejects.toThrow('Task "Launch two emulators" has finished: pass, Both ready. Nothing was delivered.');
    session.reportTurn();
    if (restart) await run.restart();
    else await run.tick();
    expect(run.saved().tasks[2].state).toBe('running');
    expect(session.state.jobs).toHaveLength(2);
    expect(session.state.notes).toEqual([]);
    const lines = ['Left running: bun test (job_1)', 'Left running: emulator (job_2)'];
    expect(run.saved().tasks[1].history[0].report.leftRunning).toEqual(lines);
    await run.report(run.prompts[2], 'Checked');
    await run.idle(run.prompts[2]);
    for (const line of lines) expect(run.prompts[3].text).toContain(line);
    await expect(run.act('squad.message', { to: { task: 'avd' }, text: 'More' })).rejects.toThrow(/has finished/);
  }));

it.each([false, true])('resumes an answered idle member with pending messages and a live watcher, restart=%s', restart =>
  start([{ key: 'snapshot5', brief: 'Transfer' }], async (run, worker) => {
    worker.session.state.jobs = [worker.session.job()];
    worker.session.state.active = true;
    await run.act('report.send', { state: 'needs-decision', summary: 'Transfer', question: 'Where?' }, worker);
    await run.tick();
    await run.act('report.send', { ...plan([]), decisions: [{ key: 'snapshot5', answer: 'Stable' }] }, run.prompts[2]);
    await run.idle(run.prompts[2]);
    await run.act('squad.message', { to: { task: 'snapshot5' }, text: 'New path' });
    worker.session.reportTurn('Where?', 'needs-decision');
    if (restart) await run.restart();
    else await run.tick();
    expect(run.prompts[3]?.text).toContain('Stable');
    expect(run.prompts[3]?.text).toContain('New path');
    expect(worker.session.state.jobs).toHaveLength(1);
  }));

it('counts an idle member only while a job it named is running', () => start([build], async (run, worker) => {
  worker.session.state.jobs = [worker.session.job()];
  const wait = { state: 'waiting', summary: 'Test', waitingOn: ['job_1'] };
  await run.act('report.send', wait, worker);
  worker.session.reportTurn(wait.summary, 'waiting');
  Object.assign(worker.session.state.records[1].content[1].state.input.parameters, wait);
  await run.tick();
  expect(await run.act('squad.status')).toMatchObject({ running: 1, queued: 0 });
  worker.session.state.jobs = [];
  await run.tick();
  expect(await run.act('squad.status')).toMatchObject({ running: 0, queued: 0 });
  worker.session.state.active = true;
  await run.tick();
  expect(await run.act('squad.status')).toMatchObject({ running: 1, queued: 0 });
}));

it.each([true, false])('parks without occupying the limit and resumes on teammate=%s', teammate =>
  start([build, { ...device, dependsOn: [] }], async (run, worker) => {
    const wait = { state: 'waiting', summary: 'Path from device', ...teammate && { waitingOn: ['device'] } };
    await run.act('report.send', wait, worker);
    worker.session.reportTurn(wait.summary, 'waiting');
    Object.assign(worker.session.state.records[1].content[1].state.input.parameters, wait);
    await run.tick();
    await run.restart();
    const deviceTurn = run.prompts.find(p => p.text.includes('Task device'));
    expect(deviceTurn).toBeDefined();
    const status = await run.act('squad.status');
    expect(status).toMatchObject({ running: 1, queued: 1 });
    expect(status.tasks[1].why).toContain('parked, needs: Path from device');
    expect(queueSummary(run.squads().squads).header).toContain('needs: Path from device');
    expect(run.prompts.find(p => p.id === run.prompts[0].id && p !== run.prompts[0]).text).toContain('parked, needs: Path from device');
    if (teammate) {
      await run.report(deviceTurn, 'Path /build/android');
      await run.idle(deviceTurn);
    } else {
      await run.act('squad.message', { to: { task: 'avd' }, text: 'Path /build/android' });
      await run.tick();
    }
    expect(worker.session.state.notes.filter(n => n.resume && n.text.includes('/build/android'))).toHaveLength(1);
    expect(run.saved().tasks[1].attempts).toBe(1);
  }, 1));

it.each(['wait', 'race', 'done'])('handles a short resumed turn: %s', mode => start([build, sibling], async (run, worker) => {
  const other = run.prompts[2];
  await park(run, worker, 'device');
  await run.tick();
  const original = worker.session.options.fetchImpl;
  worker.session.options.fetchImpl = async (url, init) => {
    const result = await original(url, init);
    if (mode === 'race' && String(url).endsWith('/synthetic')) await park(run, worker, 'device');
    return result;
  };
  await run.act('squad.message', { to: { task: 'avd' }, text: 'Check again' });
  await vi.advanceTimersByTimeAsync(500);
  expect(worker.session.state.notes).toHaveLength(1);
  if (mode === 'done') {
    await run.report(worker, 'Ready');
    await run.idle(worker);
    expect(run.saved().tasks[1].state).toBe('done');
    return;
  }
  if (mode === 'wait') await park(run, worker, 'device');
  worker.session.options.fetchImpl = original;
  expect(run.saved().tasks[1].attempt.updates).toHaveLength(2);
  await run.tick();
  expect(await run.act('squad.status')).toMatchObject({ running: 1, queued: 1 });
  await run.report(other, 'Available now');
  await run.idle(other);
  expect(worker.session.state.notes.at(-1).text).toContain('Available now');
}));

it.each([false, true])('recovers a pre-parking implicit wait after restart, job already ended=%s', ended => start([build, sibling], async (run, worker) => {
  worker.session.state.jobs = [worker.session.job()];
  await park(run, worker, 'job_1');
  delete worker.session.state.records[1].content[1].state.input.parameters.waitingOn;
  run.db.run(`UPDATE pools SET body=json_remove(body,'$.tasks[1].attempt.parked','$.tasks[1].attempt.idleSince','$.tasks[1].attempt.jobRunning','$.tasks[1].attempt.updates[0].waitingOn')`);
  expect(run.saved().tasks[1].attempt).not.toHaveProperty('parked');
  if (ended) worker.session.state.jobs = [];
  await run.restart();
  if (!ended) {
    expect(worker.session.state.notes).toHaveLength(0);
    expect(run.saved().tasks[2].state).toBe('queued');
    worker.session.state.jobs = [];
    await run.tick();
  }
  expect(worker.session.state.notes).toHaveLength(1);
  await run.report(worker, 'Recovered');
  await run.idle(worker);
  expect(run.saved().tasks[2].state).toBe('running');
}, 1));

it('refuses a wait through a queued dependency', () => start([build, device], async (run, worker) => {
  await expect(park(run, worker, 'device')).rejects.toThrow(/device.*is itself waiting for your task/);
}));

it('refuses a circular member wait', () => start([build, sibling], async (run, worker) => {
  await park(run, worker, 'device');
  await expect(park(run, run.prompts[2], 'avd')).rejects.toThrow('"Launch two emulators" (avd) is itself waiting for your task');
}));

it('recovers a dormant coordinator on restart with all members parked', () => start([build], async (run, worker) => {
  await park(run, worker);
  run.db.run(`UPDATE pools SET body=json_set(body,'$.tasks[0].state','done','$.tasks[1].attempt.idleSince',?)`, [Date.now()]);
  await run.restart();
  expect(run.prompts.at(-1).text).toContain('Every member of this squad is parked');
}));

it.each(['peer', 'lead'])('resets the parked counter on a request to the %s', target => start([build], async (run, worker) => {
  await park(run, worker);
  await run.tick();
  const wait = async manager => {
    await run.act('report.send', { state: 'waiting', summary: 'Waiting' }, manager);
    manager.session.reportTurn('Waiting', 'waiting');
    await run.tick();
  };
  await wait(run.prompts.at(-1));
  expect(run.saved().requests[0].emptyPasses).toBe(1);
  const manager = run.prompts.at(-1);
  if (target === 'peer') {
    const { squadId } = await run.call('squad.create', { outcome: 'Other', authority: 'Choose tools' });
    await run.call('squad.message', { squadId, text: 'Need path' }, manager);
    await wait(manager);
  } else {
    await run.act('report.send', { state: 'needs-decision', summary: 'Path', question: 'Which path?' }, manager);
    await run.idle(manager);
    expect(run.saved().tasks[0].question).toBe('Which path?');
  }
  expect(run.saved().requests[0].emptyPasses).toBe(0);
}));

it('escalates six unchanged all-parked demands across minute boundaries', () => start([build], async (run, worker) => {
  await park(run, worker);
  await run.tick();
  for (let i = 1; i <= 6; i++) {
    const manager = run.prompts.at(-1);
    expect(manager.text).toContain('Every member of this squad is parked and nothing is running or queued.');
    expect(manager.text).toContain('Give them that with squad.message, re-plan, or conclude.');
    await vi.advanceTimersByTimeAsync(110000);
    await run.act('report.send', { state: 'waiting', summary: 'Waiting' }, manager);
    manager.session.reportTurn('Waiting', 'waiting');
    await run.tick();
    expect(run.saved().requests[0].emptyPasses).toBe(i);
  }
  expect(run.saved().tasks[0].question).toMatch(/every member is parked: "Launch two emulators" \(avd\), \d+ min: Need path/);
  expect(queueSummary(run.squads().squads).header).toMatch(/Parked: "Launch two emulators" in .* has needed "Need path" for \d+ min/);
}));

it('bounds the stopped footer and preserves the remaining count', () => start([build], async run => {
  const [{ pool, status }] = run.squads().squads;
  const { footer } = queueSummary(Array.from({ length: 80 }, (_, i) => ({ pool: { ...pool, state: 'stopped', title: `${i}${'x'.repeat(100)}` }, status })));
  expect(footer.length).toBeLessThanOrEqual(300);
  expect(footer).toMatch(/^80 tasks in 80 stopped squads: 0.*, 1.*, 2.*, and 77 more$/);
}));

it('lets the coordinator conclude once a steer has arrived', () => runSquad(null, async run => {
  await run.act('squad.message', { text: 'Latest detail' });
  await run.tick();
  expect(run.prompts[0].session.state.notes.at(-1).text).toContain('Latest detail');
  await run.report(run.prompts[0], 'Complete', { result: { conclusion: 'met' } });
  await run.idle(run.prompts[0]);
  expect(run.saved().state).toBe('done');
}));

it('shows oldest idle and pending assignments below the headline and stopped squads last', () =>
  start([build, device], async run => {
    const [{ pool, status }] = run.squads().squads;
    const now = Date.now();
    pool.tasks[1].attempt.idleSince = now - 12 * 60000;
    pool.messages.push({ pending: ['avd'], at: now - 90000 });
    const stopped = { ...pool, title: 'Stopped team', state: 'stopped' };
    const { header, footer } = queueSummary([{ pool, status }, { pool: stopped, status }]);
    const lines = header.split('\n');
    expect(lines[1]).toContain('Silent: "Launch two emulators"');
    expect(lines[2]).toContain('Undelivered: 1 messages to "Launch two emulators"');
    expect(footer).toBe('2 tasks in 1 stopped squads: Stopped team');
  }));

it('names the open member in a refused conclusion', () => start([build], async run => {
  await run.act('squad.message', { text: 'Status' });
  await run.tick();
  await expect(run.report(run.prompts[2], 'Complete', { result: { conclusion: 'met' } })).rejects.toThrow(/Launch two emulators.*avd.*waiting/);
}));

it('gives the coordinator a valid decision for a partial result and its dependent', () => start([build, device], async (run, worker) => {
  await run.report(worker, 'Only one emulator', { outcome: 'partial' });
  await run.idle(worker);
  const send = decision => run.act('report.send', { ...plan([]), decisions: [{ key: 'avd', decision, reason: 'One is enough' }] }, run.prompts.at(-1));
  await expect(send('accept')).rejects.toThrow(/Launch two emulators.*avd.*partial.*openchamber_report.*rework/);
  await expect(send('close')).rejects.toThrow(/Launch two emulators.*avd.*device.*openchamber_report.*dependents/);
}));

it('names both checks and the author in a duplicate verifier refusal', () => runSquad(null, async run => {
  const check = { ...device, verifies: 'avd', title: 'Check phones' };
  await expect(run.act('report.send', plan([build, check, { ...check, key: 'extra' }]), run.prompts[0]))
    .rejects.toThrow(/avd.*device.*extra.*openchamber_report/);
}));

it('asks about six identical unanswered turns without inventing a result', () => runSquad(null, async run => {
  for (let i = 0; i < 6; i++) {
    run.prompts.at(-1).session.endTurn('No conclusion');
    await vi.advanceTimersByTimeAsync(75000);
  }
  expect(run.saved().tasks[0].question).toContain('no member is working or queued and it gave no result');
  expect(run.saved().result).toBeUndefined();
  expect(run.notes.at(-1).text).toContain('Its last words: "No conclusion"');
}));

it('charges only the repeat after the last ordinary pass', () => start([build], async (run, worker) => {
  await run.report(worker, 'Both ready');
  await run.idle(worker);
  for (const empty of [0, 1]) {
    run.prompts.at(-1).session.endTurn('No conclusion');
    await vi.advanceTimersByTimeAsync(75000);
    expect(run.saved().requests[0].emptyPasses).toBe(empty);
  }
}));
