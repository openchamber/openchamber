import crypto from 'node:crypto';
import { existsSync, mkdtempSync, promises as fsPromises, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { createAgentToolRuntime } from '../agent-tool/runtime.js';
import { createOpenChamberControlService } from '../openchamber-control/service.js';
import { isActionDenied } from '../opencode/permission-rules.js';
import { createLeadActions } from '../session-lead/actions.js';
import { createWorkflowAgentSessions } from '../workflows/agent-session.js';
import { createFakeOpenCode } from '../workflows/agent-session.test-support.js';
import { createPoolServer } from './server.js';
import { createWatchRuntime } from '../watch/runtime.js';
import { createWorkBoard } from '../work-board/board.js';
import { openOrchestrator } from '../orchestrator/database.js';
import { createSessionKnowledgeRuntime } from '../session-knowledge/runtime.js';

// Each session has its own transcript. A follow-up keeps the original idle records.
function workers() {
  const sessions = new Map();
  const owner = createFakeOpenCode({ sessionId: 'ses_owner' });
  const prompts = [];
  const local = createWorkflowAgentSessions({
    ...owner.options,
    fetchImpl(url, init) {
      const { pathname, searchParams } = new URL(String(url));
      if (pathname === '/api/model') return Response.json({ data: [{ providerID: 'fixture', id: 'approved', limit: { context: 200000 } }] });
      let id = pathname.split('/')[3];
      if (pathname === '/api/session' && init?.method === 'POST') {
        id = `ses_worker${sessions.size}`;
        sessions.set(id, createFakeOpenCode({ sessionId: id }));
      }
      const [, jobId] = /^\/api\/(?:shell|experimental\/job)\/([^/]+)/.exec(pathname) ?? [];
      const jobOwner = [...sessions.values()].find(({ state }) => jobId && state.jobs.some((job) => job.id === jobId));
      const session = jobOwner ?? sessions.get(searchParams.get('sessionID') ?? id) ?? owner;
      if (pathname.endsWith('/prompt')) {
        const { poolFence, poolId } = session.state.metadata.openchamber;
        prompts.push({ id, poolFence, poolId, session, text: JSON.parse(init.body).text });
      }
      return session.options.fetchImpl(url, init);
    },
  });
  return { local, prompts, sessions, notes: owner.state.notes };
}

async function runSquad(tasks, scenario, limit = 2, lead = false, wakeOnDone) {
  const dataDir = mkdtempSync(join(tmpdir(), 'squad-flow-'));
  const { local, prompts, notes, sessions } = workers();
  const owner = 'ses_owner';
  const client = () => ({ session: { get: async ({ sessionID }) => ({
    id: sessionID, location: { directory: dataDir }, metadata: lead && sessionID === owner
      ? { openchamber: { lead: { at: 1 } } } : sessions.get(sessionID)?.state.metadata,
  }) } });
  const instructions = new Map();
  const knowledge = createSessionKnowledgeRuntime({
    readSessionMetadata: async id => sessions.get(id)?.state.metadata,
    instructionEntries: {
      put: async (id, _, key, value) => instructions.set(`${id}:${key}`, value),
      remove: async (id, _, key) => instructions.delete(`${id}:${key}`),
    },
  });
  const openWatch = () => lead ? createWatchRuntime({
    dataDir, archiveState: async () => 'active', readUsage: async () => null, recordReport: () => {},
    lead: { known: id => id === owner, check: async id => id === owner },
    send: async message => notes.push(message), readWork: async (id, requested) => runtime.work(id, requested),
  }) : undefined;
  let watchRuntime = openWatch();
  const open = () => createPoolServer(dataDir, local, { shutdown() {} }, client, async () => ({}), (id, pool) => {
    if (pool.running) watchRuntime?.started(id);
    watchRuntime?.reports.check(id);
  },
    undefined, undefined, watchRuntime?.reports.acceptNote, lead ? { readTeamRules: async () => 'Use a scratch folder.', syncTeam: knowledge.syncTeam } : undefined);
  let runtime = open();
  const poolRuntime = { executeAction: (...args) => runtime.executeAction(...args), readCaller: (id) => runtime.readCaller(id),
    details: (...args) => runtime.details(...args) };
  const db = openOrchestrator(dataDir);
  const leadActions = createLeadActions({
    getSession: async id => ({ id, metadata: { openchamber: { lead: { at: 1 } } } }),
    createError: message => new Error(message),
    board: createWorkBoard({
      database: () => db, createError: message => new Error(message),
      readTeam: async () => ({ complete: true, members: [], totals: { lead: {} } }),
      readRuns: async () => [], readSquads: (id, pool) => runtime.squads(id, pool),
    }),
  });
  const connect = () => createOpenChamberControlService({ poolRuntime, watchRuntime, leadActions });
  let control = connect();
  const tools = createAgentToolRuntime({ crypto, fsPromises, path, instanceDir: dataDir, executeAction: (...args) => control.execute(...args) });
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const tick = () => vi.advanceTimersByTimeAsync(5000);
  const restart = async () => {
    runtime.shutdown();
    watchRuntime?.stop();
    watchRuntime = openWatch();
    control = connect();
    runtime = open();
    await watchRuntime?.reconcile();
    runtime.wake();
    await tick();
  };
  try {
    const { squadId } = await control.execute('squad.create', { wakeOnDone, squad: {
      goal: 'Prepare release', approvedModels: ['fixture/approved'], tasks, limit,
    } }, dataDir, { contextSessionId: owner });
    const act = async (action, squad, worker) => {
      const tool = action === 'report.send' ? 'openchamber_report' : 'openchamber';
      if (worker) expect(isActionDenied(worker.session.state.permissions, tool)).toBe(false);
      const result = await tools.execute({
        tool, sessionID: worker?.id ?? owner, poolFence: worker?.poolFence,
        input: tool === 'openchamber_report' ? { action, ...squad } : { action, squadId, ...(squad && { squad }) },
      });
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    };
    const report = (worker, summary, extra) => act('report.send',
      { state: 'done', outcome: 'pass', summary, evidence: [summary], ...extra }, worker);
    const idle = async (worker, total) => {
      worker.session.reportTurn('See my submitted report.');
      if (total) Object.assign(worker.session.state.records[1], { model: { providerID: 'fixture', id: 'approved' }, tokens: { total } });
      await tick();
    };
    await tick();
    const call = async (action, input = {}) => {
      const result = await tools.execute({ tool: 'openchamber', sessionID: owner, input: { action, ...input } });
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    };
    await scenario({ runtime: poolRuntime, restart, owner, prompts, notes, tick, act, report, idle, instructions, squads: () => runtime.squads(owner), call, squadId });
  } finally {
    db.close();
    watchRuntime?.stop();
    runtime.shutdown();
    local.stop();
    vi.useRealTimers();
    rmSync(dataDir, { recursive: true, force: true });
  }
}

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
  await act('squad.enqueue', { tasks: [task('build', 'Fix the build')] });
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
  expect(await board()).toContain(`${item} "Prepare release" finish wake: ${initial ? 'on' : 'off'}`);
  await expect(call('lead.wake', { item: `${squadId}/build`, wakeOnDone: true })).rejects.toThrow(/batch/);
  await call('lead.wake', { item, wakeOnDone: !initial });
  expect(await board()).toContain(`${item} "Prepare release" finish wake: ${initial ? 'off' : 'on'}`);
  await call('squad.enqueue', { squadId, wakeOnDone: false, squad: { tasks: [{ key: 'other', outcome: 'Review', authority: 'Choose tests' }] } });
  await tick();
  await report(prompts[0], 'Built 5 packages');
  await idle(prompts[0]);
  expect(notes).toHaveLength(initial ? 0 : 1);
  expect((await call('lead.board', { item: `${squadId}/build` })).item).toContain('Built 5 packages');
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

it('lets only the owner assign help and resumes with evidence or a refusal on one shared slot', () => runSquad([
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
  expect(await act('squad.status')).toMatchObject({ free: 1, total: 1, blocked: 1 });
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
    const reply = prompts[4];
    expect(reply.id).not.toBe(author.id);
    expect(isActionDenied(reply.session.state.permissions, 'execute')).toBe(true);
    expect(reply.text).toContain('Restored entry point');
    expect(reply.text).toContain('Confirm the package name');
    expect(await act('squad.result', { key: 'build', attempt: 2 }, reply)).toMatchObject({
      tasks: [{ context, evidence: ['Restored entry point'] }],
    });
    await act('squad.message', { to: { task: 'check' }, text: 'Use the CLI package' }, reply);
    await tick();
    expect(recheck.session.state.notes).toMatchObject([{ resume: true, text: expect.stringContaining('Use the CLI package') }]);
    await report(reply, 'Confirmed the name');
    await idle(reply);
    await report(recheck, 'Install succeeded');
    await idle(recheck);
    expect(prompts).toHaveLength(5);
    expect(notes).toMatchObject([{ text: expect.stringContaining('squad.accept') }]);
    expect(notes[0].text).toContain(context);
    await accept();
    await tick();
    const publish = prompts[5];
    expect(publish.id).toBe(author.id);
    expect(publish.text).toContain('Install succeeded');
    await report(publish, 'Published');
    publish.session.state.records.unshift({ id: 'compact_again', type: 'compaction', status: 'completed' });
    await idle(publish);
    expect(notes.at(-1).text).toContain(`build (pass): Restored entry point\n${context}`);
    expect((await act('squad.result', { key: 'publish' })).tasks[0].context).toBeUndefined();
    expect(await act('squad.result')).toMatchObject({ state: 'done', questions: [], outcome: 'pass', tasks: [
      { key: 'build', accepted: true, attempts: 2 }, { key: 'check', accepted: true, attempts: 2 },
      { key: 'publish', attempts: 1 }, { replyTo: 'build', replyAttempt: 2, summary: 'Confirmed the name' },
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
