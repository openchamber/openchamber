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

async function runSquad(tasks, scenario, limit = 2, landings = undefined, collect = undefined, indexed = undefined) {
  const dataDir = mkdtempSync(join(tmpdir(), 'squad-flow-'));
  const { local, prompts, notes, sessions } = workers();
  const owner = 'ses_owner';
  const client = () => ({ session: { get: async ({ sessionID }) => ({
    id: sessionID, location: { directory: dataDir }, metadata: sessions.get(sessionID)?.state.metadata,
  }) } });
  const open = () => createPoolServer(dataDir, local, { shutdown() {} }, client, async () => ({}), () => {}, indexed, undefined, collect, landings);
  let runtime = open();
  const poolRuntime = { executeAction: (...args) => runtime.executeAction(...args), readCaller: (id) => runtime.readCaller(id),
    details: (...args) => runtime.details(...args), landings: () => runtime.landings, budgets: () => runtime.budgets };
  const control = createOpenChamberControlService({ poolRuntime });
  const tools = createAgentToolRuntime({ crypto, fsPromises, path, instanceDir: dataDir, executeAction: control.execute });
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  const tick = () => vi.advanceTimersByTimeAsync(5000);
  const restart = async () => {
    runtime.shutdown();
    runtime = open();
    runtime.wake();
    await tick();
  };
  try {
    const { squadId } = await runtime.executeAction('squad.create', { squad: {
      goal: 'Prepare release', approvedModels: ['fixture/approved'], tasks, limit,
    } }, owner);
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
    await scenario({ runtime: poolRuntime, local, restart, owner, prompts, notes, tick, act, report, idle });
  } finally {
    runtime.shutdown();
    local.stop();
    vi.useRealTimers();
    rmSync(dataDir, { recursive: true, force: true });
  }
}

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

const landingDesk = ({ judgedByLead = false } = {}) => {
  const records = [];
  const left = [];
  const port = {
    prepare: async (given, submitter) => {
      if (!given.message) throw new Error('land.message is missing');
      return { judgedByLead, repeated: false, record: { ...submitter, id: `land_${records.length}`, state: judgedByLead ? 'judge' : 'queued', returns: 0 } };
    },
    insert: ({ record }) => {
      records.push(record);
      return () => { records.splice(records.indexOf(record), 1); };
    },
    discard: async () => {}, withoutLand: (item) => left.push(item),
  };
  return { records, left, port: () => port };
};
const land = { directory: '/copy', message: 'fix: a' };

it('does not stop a task at its limit while its final report is on its way to landing', () => {
  const { records, port } = landingDesk();
  const desk = port();
  const { prepare } = desk;
  let go;
  desk.prepare = async (...args) => {
    await new Promise((resolve) => { go = resolve; });
    return prepare(...args);
  };
  return runSquad([{ key: 'build', brief: 'Build', budget: 1000 }], async ({ runtime, prompts, act, report, idle }) => {
    const { running, stop } = runtime.budgets();
    const [task] = running();
    const sent = report(prompts[0], 'Built', { land });
    await vi.waitFor(() => expect(go).toBeTruthy());
    expect(stop(task, 1000)).toBe(false);
    go();
    await expect(sent).resolves.toMatchObject({ accepted: true });
    await idle(prompts[0]);
    expect(records).toHaveLength(1);
    expect((await act('squad.status')).tasks[0]).toMatchObject({ state: 'done' });
  }, 2, port);
});

it('stops a task again after a report that landing refused', () => {
  const { port } = landingDesk();
  return runSquad([{ key: 'build', brief: 'Build', budget: 1000 }], async ({ runtime, prompts, report }) => {
    const { running, stop } = runtime.budgets();
    await expect(report(prompts[0], 'Built', { land: { directory: '/copy' } })).rejects.toThrow('land.message is missing');
    expect(stop(running()[0], 1000)).toBe(true);
  }, 2, port);
});

it.each([
  ['the last seen spend', 5000, 5000, 6000],
  ['the spend of both attempts once it can be read again', null, 0, 6000],
])('counts an attempt whose usage could not be read by %s', (_name, seen, first, total) => {
  let indexed = seen === null ? null : { tokens: seen, cost: 0 };
  return runSquad([{ key: 'build', brief: 'Build', budget: 90000 }], async ({ runtime, local, prompts, tick, act, idle }) => {
    const { readUsage } = local;
    local.readUsage = async () => null;
    const spent = () => runtime.budgets().running()[0].spent.tokens;
    await act('report.send', { state: 'needs-decision', summary: 'Half', question: 'Which one?' }, prompts[0]);
    await idle(prompts[0]);
    local.readUsage = readUsage;
    expect((await act('squad.status')).tasks[0].spent?.tokens ?? 0).toBe(first);
    await act('squad.answer', { key: 'build', answer: 'The first' });
    await tick();
    expect(prompts[1].id).toBe(prompts[0].id);
    indexed = { tokens: 6000, cost: 0 };
    expect(spent()).toBe(total);
  }, 2, undefined, undefined, () => indexed);
});

it('holds what depends on a landing task until it is on the branch, and gives a failed one back without spending a rework', () => {
  const { records, port } = landingDesk();
  return runSquad([{ key: 'build', brief: 'Build', maxRework: 0, worker: 'builder' }, { key: 'ship', brief: 'Ship', dependsOn: ['build'] }], async ({ runtime, prompts, notes, tick, act, report, idle }) => {
    await expect(report(prompts[0], 'Built', { land: { directory: '/copy' } })).rejects.toThrow('land.message is missing');
    await expect(report(prompts[0], 'Built', { outcome: 'partial', land })).rejects.toThrow(/only with finished work/);
    await expect(report(prompts[0], 'Built', { land })).resolves.toMatchObject({ accepted: true, land: expect.stringContaining('Do not wait') });
    expect(records).toMatchObject([{ owner: 'ses_owner', worker: prompts[0].id, item: expect.stringMatching(/^squad_.*\/build$/) }]);
    const { gate, release, returnTask } = runtime.landings();
    expect(gate(records[0])).toBe('hold');
    await idle(prompts[0]);
    expect(gate(records[0])).toBe('go');
    expect(prompts).toHaveLength(1);
    expect((await act('squad.status')).tasks[1]).toMatchObject({ state: 'queued', waitingFor: [{ reason: 'dependency', key: 'build', state: 'landing' }] });

    expect(returnTask(records[0], 'The proof ended with exit code 1')).toBe(true);
    await tick();
    expect(prompts).toHaveLength(2);
    expect(prompts[1].id).toBe(prompts[0].id);
    expect(prompts[1].text).toContain('The proof ended with exit code 1');
    expect(gate(records[0])).toBe('gone');
    await report(prompts[1], 'Built again', { land });
    await idle(prompts[1]);
    expect((await act('squad.status')).tasks[0].reworks ?? 0).toBe(0);
    release(records[1]);
    await tick();
    expect(prompts).toHaveLength(3);
    await report(prompts[2], 'Shipped');
    await idle(prompts[2]);
    expect(notes).toHaveLength(1);
    expect(returnTask(records[1], 'late')).toBe(true);
  }, 2, port);
});

it('does not finish a squad before its last task landed, and lets go of a stopped one', () => {
  const { records, left, port } = landingDesk();
  return runSquad([{ key: 'build', brief: 'Build' }, { key: 'read', brief: 'Read' }], async ({ runtime, prompts, notes, tick, act, report, idle }) => {
    await report(prompts[0], 'Built', { land });
    await report(prompts[1], 'Read');
    expect(left).toEqual([expect.stringMatching(/\/read$/)]);
    await idle(prompts[0]);
    await idle(prompts[1]);
    expect(notes).toEqual([]);
    expect((await act('squad.status')).state).toBe('running');
    runtime.landings().release(records[0]);
    await tick();
    expect(notes).toHaveLength(1);
    await act('squad.close');
    expect(runtime.landings().gate(records[0])).toBe('gone');
  }, 2, port);
});

it('lands a task its owner has to judge only after they accept it', () => {
  const { records, port } = landingDesk({ judgedByLead: true });
  return runSquad([{ key: 'build', brief: 'Build' }], async ({ runtime, prompts, act, report, idle }) => {
    await report(prompts[0], 'Built', { land });
    await idle(prompts[0]);
    expect(runtime.landings().gate(records[0])).toBe('hold');
    await act('squad.accept', { key: 'build', reason: 'Good' });
    expect(runtime.landings().gate(records[0])).toBe('go');
  }, 2, port);
});

it('says quietly that a squad ended when all its work landed, and aloud when something is left to read', async () => {
  for (const [others, quiet] of [[[{ key: 'check', brief: 'Check', verifies: 'build' }], true], [[{ key: 'read', brief: 'Read' }], undefined]]) {
    const { records, port } = landingDesk();
    const collect = vi.fn(async () => true);
    await runSquad([{ key: 'build', brief: 'Build' }, ...others], async ({ runtime, prompts, tick, report, idle }) => {
      await report(prompts[0], 'Built', { land });
      await idle(prompts[0]);
      await tick();
      await report(prompts[1], 'Fine');
      await idle(prompts[1]);
      runtime.landings().release({ ...records[0], state: 'landed' });
      await tick();
      expect(collect.mock.calls.filter(([, { kind }]) => kind === 'result').map(([, note]) => note.quiet)).toEqual([quiet]);
    }, 2, port, collect);
  }
});
