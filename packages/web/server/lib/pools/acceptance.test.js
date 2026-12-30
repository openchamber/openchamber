import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { createPoolRuntime } from './runtime.js';
import { createPoolStore } from './store.js';
import { storedId } from './names.js';

const goal = { goal: 'Review Pages', title: 'Pages', approvedModels: ['provider/model'], limit: 4 };
const findings = ['Links', 'Headings', 'Contrast'].map(title => ({ id: title, title, detail: `Incorrect ${title}` }));
const pass = { state: 'done', outcome: 'pass', summary: 'Passed', evidence: ['Test log'] };
const fail = { state: 'done', outcome: 'fail', summary: '3 problems', findings };

// Only the external agent transport is simulated. Every transition goes through
// the runtime, scheduler and on-disk store, including the second process opening it.
async function exercise(test) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'squad-'));
  const store = createPoolStore(dir);
  const turns = [];
  const notices = [];
  let serial = 0;
  const dispatch = async (input, sessionId) => {
    const finish = Promise.withResolvers();
    await input.onSession?.(sessionId);
    await input.onPrompt?.(input.admission?.afterIdleId ?? null);
    turns.push({ ...input, sessionId, end: finish.resolve });
    return finish.promise;
  };
  const local = {
    async start(input) {
      const sessionId = `ses_${++serial}`;
      return { sessionId, outcome: await dispatch(input, sessionId) };
    },
    sessionGone: async () => false,
    followUp: input => dispatch(input, input.sessionId),
    attach: input => dispatch(input, input.sessionId),
    readUsage: async ({ sessionId }) => {
      const count = turns.filter(t => t.sessionId === sessionId).length;
      return { usage: { input: count * 10, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: count } };
    },
  };
  const open = () => createPoolRuntime({ dataDir: dir, local, machines: () => null, enabled: async () => true,
    changed() {}, postSynthetic: async (_, note) => { notices.push(note); }, ownerDirectory: async () => dir });
  let runtime = open();
  const act = (action, squadId, squad, owner = 'owner') => runtime.executeAction(`squad.${action}`, { squadId, squad }, owner);
  const start = async tasks => (await act('create', undefined, { ...goal, tasks })).squadId;
  const next = async (key, occurrence = 0) => vi.waitFor(() => {
    const turn = turns.filter(t => t.agentKey === key)[occurrence];
    expect(turn).toBeDefined();
    return turn;
  }, { interval: 5 });
  const report = (turn, squad, poolReportId = 'final') => runtime.executeAction('report.send', {
    squadId: turn.runId, poolFence: turn.requestId, poolReportId, squad,
  }, turn.sessionId);
  const idle = async turn => {
    turn.end({ state: 'completed', text: 'Finished', errorMessage: '', idleId: `idle_${turn.requestId}` });
    await vi.waitFor(() => expect(store.get(turn.runId).tasks.find(t => t.key === turn.agentKey)?.attempt?.fence)
      .not.toBe(turn.requestId), { interval: 5 });
  };
  const done = async (turn, data = pass) => { await report(turn, data); await idle(turn); };
  const restart = () => { runtime.shutdown(); runtime = open(); runtime.wake(); };
  try {
    await test({ start, next, report, idle, done, restart, act, turns, store, notices });
  } finally {
    runtime.shutdown();
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
}

it('delivers a negative audit and neutral findings to synthesis while a technical failure has no verdict', () => exercise(async ({ start, next, done, act, turns }) => {
  const id = await start([
    { key: 'audit', brief: 'Inspect' }, { key: 'study', brief: 'Study' }, { key: 'broken', brief: 'Offline' },
    { key: 'synthesis', brief: 'Compare', dependsOn: ['audit', 'study'], dependencyConditions: { audit: 'result' } },
    { key: 'release', brief: 'Release', dependsOn: ['audit'], dependencyConditions: { audit: 'pass' } },
    { key: 'reader', brief: 'Read', dependsOn: ['broken'], dependencyConditions: { broken: 'result' } },
  ]);
  await done(await next('audit'), fail);
  await done(await next('study'), { state: 'done', summary: 'Findings', findings });
  await done(await next('broken'), { state: 'failed', summary: 'No connection' });
  const synthesis = await next('synthesis');
  expect(synthesis.text).toContain('Incorrect Contrast');
  await done(synthesis);
  const result = await act('result', id);
  expect(result.tasks[1].accepted).toBe(true);
  expect(result.tasks[2].state).toBe('blocked');
  expect(result.tasks[2].outcome).toBeUndefined();
  expect(turns.map(t => t.agentKey)).toEqual(['audit', 'study', 'broken', 'synthesis']);
}));

it('continues an unnamed worker after a question and only accepts interim fields', () => exercise(async ({ start, next, report, done, act }) => {
  const id = await start([{ key: 'inspect', role: 'verify', brief: 'Explore' }]);
  const first = await next('inspect');
  for (const state of ['progress', 'waiting']) {
    for (const extra of [{ tasks: [] }, { knowledge: [] }, { findings }, { outcome: 'fail' }, { question: 'Choose' }, { target: 'owner' }]) {
      await expect(report(first, { state, summary: 'Working', ...extra })).rejects.toThrow(/accepts only/);
    }
  }
  await report(first, { state: 'waiting', summary: 'Working', minutes: 5 }, 'wait');
  await done(first, { state: 'needs-decision', summary: 'Scope', question: 'Which pages?' });
  await act('answer', id, { key: 'inspect', answer: 'Home' });
  const resumed = await next('inspect', 1);
  expect(resumed.sessionId).toBe(first.sessionId);
  expect(resumed.text).toContain('Owner answer: Home');
  await done(resumed, { state: 'done', summary: 'Inspected', findings });
  expect(await act('status', id)).toMatchObject({ state: 'done', accepted: 1 });
}));

it('keeps a pending help request across restart and accepts a result the owner already has', () => exercise(async ({ start, next, done, act, restart, turns }) => {
  const id = await start([{ key: 'inspect', brief: 'Check the release' }]);
  const first = await next('inspect');
  await done(first, { state: 'needs-decision', summary: 'Missing test log', help: { task: 'Verify installation', reason: 'Need another machine' } });
  restart();
  await expect(act('answer', id, { key: 'inspect', answer: 'OK' })).rejects.toThrow(/attempt/);
  await act('answer', id, { key: 'inspect', attempt: 1, decision: 'approve', reason: 'Verified on the other machine. Installation passed.' });
  const resumed = await next('inspect', 1);
  expect(resumed.text).toContain('Installation passed.');
  expect(resumed.sessionId).toBe(first.sessionId);
  await done(resumed);
  expect(turns).toHaveLength(2);
}));

it('reopens only on new work and closes permanently without duplicate completion', () => exercise(async ({ start, next, done, act, notices, restart, store }) => {
  const id = await start([{ key: 'first', brief: 'Remember' }]);
  await done(await next('first'), { ...pass, knowledge: ['A durable fact'] });
  await vi.waitFor(() => expect(notices).toHaveLength(1));
  const tasks = [{ key: 'later', brief: 'Use the fact' }];
  await act('enqueue', id, { tasks });
  const later = await next('later');
  expect(later.text).toContain('A durable fact');
  await done(later);
  await vi.waitFor(() => expect(notices).toHaveLength(2));
  expect(await act('enqueue', id, { tasks })).toMatchObject({ state: 'done' });
  await act('close', id);
  restart();
  await expect(act('enqueue', id, { tasks: [{ key: 'last', brief: 'Too late' }] })).rejects.toThrow(/closed/);
  expect(store.get(storedId(id)).closedAt).toBeGreaterThan(0);
  expect(store.plans()).toHaveLength(0);
  expect(notices).toHaveLength(2);
}));

it('keeps pass behind the verifier and both required approvals at zero correction budget', () => exercise(async ({ start, next, done, act, turns }) => {
  const id = await start([
    { key: 'work', brief: 'Build', requireAcceptance: true },
    { key: 'verify', brief: 'Check', verifies: 'work', requireAcceptance: true, maxRework: 0 },
    { key: 'ship', brief: 'Release', dependsOn: ['work'], dependencyConditions: { work: 'pass' } },
  ]);
  await done(await next('work'));
  await done(await next('verify'));
  expect((await act('status', id)).tasks[1].escalated).toBe(true);
  await act('accept', id, { key: 'verify', reason: 'Confirmed' });
  expect(turns).toHaveLength(2);
  expect((await act('status', id)).tasks[0].escalated).toBe(true);
  await act('accept', id, { key: 'work', reason: 'Confirmed' });
  await done(await next('ship'));
  expect(await act('status', id)).toMatchObject({ state: 'done', accepted: 3 });
}));

it('prevents a standby reply from delegating work or overlapping its unnamed author', () => exercise(async ({ start, next, done, act, turns, report }) => {
  const id = await start([{ key: 'a', brief: 'Inspect' }, { key: 'other', brief: 'Independent' }]);
  const first = await next('a');
  await done(first);
  await act('message', id, { to: { task: 'a' }, text: 'Clarify' });
  await vi.waitFor(() => expect(turns).toHaveLength(3));
  const reply = turns[2];
  expect(reply.readOnly).toBe(true);
  expect(reply.sessionId).not.toBe(first.sessionId);
  await expect(report(reply, { ...pass, tasks: [{ key: 'write', brief: 'Edit' }] })).rejects.toThrow(/read-only/);
  await expect(report(reply, { summary: 'Help', question: 'Edit?', target: 'execute' })).rejects.toThrow(/read-only/);
  await act('rework', id, { key: 'a', reason: 'Improve' });
  expect((await act('status', id)).tasks[0].waitingFor).toContainEqual(expect.objectContaining({ reason: 'worker' }));
  await done(reply);
  const retry = await next('a', 1);
  expect(retry.sessionId).toBe(first.sessionId);
  await done(retry);
  await act('message', id, { to: { task: 'a' }, text: 'Clarify the correction' });
  await vi.waitFor(() => expect(turns).toHaveLength(5));
  const clarification = turns[4];
  await done(clarification, { state: 'needs-decision', summary: 'Missing log', help: { task: 'Read log', reason: 'Need independent confirmation' } });
  await act('answer', id, { key: clarification.agentKey, attempt: 1, decision: 'approve', reason: 'Check the correction',
    helper: { key: 'log', brief: 'Check the installation log' } });
  await done(await next('log'), { ...pass, summary: 'Log verified' });
  const continued = await next(clarification.agentKey, 1);
  expect(continued.readOnly).toBe(true);
  expect(continued.text).toContain('Log verified');
  await done(continued);
  await done(await next('other'));
}));

it('explains how to analyze a negative verdict and clears the question after configuration', () => exercise(async ({ start, next, done, act, notices }) => {
  const synthesis = { key: 'synthesis', brief: 'Analyze', dependsOn: ['audit'] };
  const id = await start([{ key: 'audit', brief: 'Inspect' }, synthesis]);
  await done(await next('audit'), fail);
  await vi.waitFor(() => expect(notices).toHaveLength(1));
  expect(notices[0].text).toContain('squad.configure');
  expect(notices[0].text).toContain('synthesis');
  expect(notices[0].text).toContain('dependencyConditions:{"audit":"result"}');
  await act('configure', id, { tasks: [{ ...synthesis, dependencyConditions: { audit: 'result' } }] });
  await done(await next('synthesis'));
  await vi.waitFor(() => expect(notices).toHaveLength(2));
  expect(notices[1].text).toContain('audit (completed, negative verdict)');
  expect(await act('status', id)).toMatchObject({ state: 'done', questions: [] });
}));

it('never suggests changing a required check to result', () => exercise(async ({ start, next, done, notices }) => {
  await start([{ key: 'work', brief: 'Build' }, { key: 'check', brief: 'Verify', verifies: 'work', maxRework: 0 },
    { key: 'ship', brief: 'Release', dependsOn: ['check'] }]);
  await done(await next('work'));
  await done(await next('check'), fail);
  await vi.waitFor(() => expect(notices).toHaveLength(1));
  expect(notices[0].text).toContain('squad.resolve');
  expect(notices[0].text).not.toContain('squad.configure');
}));

it('finishes a Pages audit with three findings, keeps it unaccepted and scopes follow-ups to the owner', () => exercise(async ({ start, next, done, act }) => {
  const squadId = await start([{ key: 'audit', brief: 'Audit Pages', role: 'verify' }]);
  await done(await next('audit'), fail);
  expect(await act('result', squadId)).toMatchObject({ state: 'done', outcome: 'fail', accepted: 0,
    tasks: [{ state: 'done', accepted: false, findings, history: [{ report: { findings } }] }] });
  await expect(act('accept', squadId, { key: 'audit', reason: 'Finished' })).rejects.toThrow(/only a pass can be accepted/);
  const fix = { key: 'fix', brief: 'Fix', followUp: { squadId, key: 'audit', attempt: 1, findingId: 'Links' } };
  await expect(act('create', undefined, { ...goal, tasks: [fix] }, 'stranger')).rejects.toThrow(/owned/);
  const follow = await start([fix]);
  const turn = await next('fix');
  expect(turn.text).toContain('Incorrect Links');
  await done(turn, { ...pass, outcome: 'partial' });
  expect(await act('result', follow)).toMatchObject({ outcome: 'partial', accepted: 0, followUps: [{ followUp: fix.followUp }] });
}));

it('returns a failed verification to the author, repeats it fresh and stops at the rework limit', () => exercise(async ({ start, next, done, act, turns }) => {
  const id = await start([
    { key: 'work', brief: 'Build', worker: 'builder' },
    { key: 'check', brief: 'Verify', verifies: 'work', worker: 'builder', maxRework: 1 },
    { key: 'ship', brief: 'Integrate', dependsOn: ['work'] },
  ]);
  const work = await next('work');
  await done(work);
  const verifier = await next('check');
  expect(verifier.sessionId).not.toBe(work.sessionId);
  await done(verifier, fail);
  const retry = await next('work', 1);
  expect(retry.sessionId).toBe(work.sessionId);
  expect(retry.text).toContain('Incorrect Contrast');
  await done(retry);
  const second = await next('check', 1);
  expect(second.sessionId).not.toBe(verifier.sessionId);
  await done(second, fail);
  expect(turns.map(t => t.agentKey)).toEqual(['work', 'check', 'work', 'check']);
  expect(await act('status', id)).toMatchObject({ claimable: 0, tasks: [
    { accepted: false, reworks: 1, spent: { cost: 2, tokens: 20 } }, { accepted: false, outcome: 'fail' }, { state: 'queued' },
  ] });
  await expect(act('rework', id, { key: 'check', reason: 'More' })).rejects.toThrow(/limit/);
  const decision = { key: 'check', attempt: 2, decision: 'retry', reason: 'One more' };
  await act('resolve', id, decision);
  await done(await next('work', 2));
  await done(await next('check', 2), fail);
  await expect(act('resolve', id, decision)).rejects.toThrow(/escalation/);
  await act('enqueue', id, { tasks: [
    { key: 'independent', brief: 'Unrelated' }, { key: 'deploy', brief: 'Deploy', dependsOn: ['ship'] },
  ] });
  const independent = await next('independent');
  await act('resolve', id, { ...decision, attempt: 3, decision: 'cancel' });
  expect((await act('status', id)).tasks.map(t => t.state)).toEqual(['done', 'done', 'cancelled', 'running', 'cancelled']);
  await done(independent);
  expect(await act('status', id)).toMatchObject({ state: 'done' });
}));

it('prepares in parallel, serializes T3 measurements across squads and puts a retry behind a waiter', () => exercise(async ({ start, next, done, act, report, idle, turns, store }) => {
  const phases = [{ name: 'prepare', brief: 'Prepare' }, { name: 'measure', brief: 'Measure', resources: ['bench'] }];
  const id = await start([{ key: 'T3', brief: 'Benchmark', phases }]);
  await start([{ key: 'T4', brief: 'Compare', phases }]);
  const first = await next('T3');
  const other = await next('T4');
  expect(store.plans().flatMap(p => p.workers.flatMap(w => w.resources))).toEqual([]);
  await done(first, { ...pass, outcome: 'ready' });
  const measure = await next('T3', 1);
  expect(measure.sessionId).toBe(first.sessionId);
  await done(other, { ...pass, outcome: 'ready' });
  await report(measure, { state: 'done', outcome: 'partial', summary: 'Noisy result' });
  expect(turns).toHaveLength(3);
  expect(store.plans(storedId(id))[0].workers[0].resources).toEqual(['bench']);
  await idle(measure);
  const holder = await next('T4', 1);
  await act('rework', id, { key: 'T3', reason: 'Rerun without noise' });
  expect((await act('status', id)).tasks[0].waitingFor).toMatchObject([{ reason: 'resource', key: 'T4' }]);
  await done(holder);
  const retry = await next('T3', 2);
  expect(retry.sessionId).toBe(first.sessionId);
  await done(retry);
  const result = await act('result', id);
  expect(result.tasks[0].history.map(h => h.phase)).toEqual(['prepare', 'measure', 'measure']);
  expect(result).toMatchObject({ cost: 3, tokens: 30, accepted: 1 });
}));

it('recovers a named worker at its last idle boundary, rejects stale reports and requires owner acceptance', () => exercise(async ({ start, next, done, act, report, restart, idle, turns, store }) => {
  const id = await start([
    { key: 'a', worker: 'Kim', brief: 'First' }, { key: 'b', worker: 'Kim', brief: 'Second', requireAcceptance: true },
    { key: 'c', brief: 'Integrate', dependsOn: ['b'] },
  ]);
  const first = await next('a');
  expect(turns).toHaveLength(1);
  await done(first);
  const second = await next('b');
  expect(second.sessionId).toBe(first.sessionId);
  await expect(report(first, pass)).rejects.toThrow(/active worker/);
  const oversized = { state: 'progress', summary: 'Output', evidence: Array(32).fill('é'.repeat(5000)) };
  await expect(report(second, oversized, 'progress')).rejects.toThrow(/256 KiB/);
  await report(second, { state: 'progress', summary: 'Ready' }, 'progress');
  await report(second, { state: 'progress', summary: 'Ready' }, 'progress');
  await report(second, pass);
  restart();
  const resumed = await next('b', 1);
  expect(resumed.afterIdleId).toBe(`idle_${first.requestId}`);
  expect(resumed.requestId).toBe(second.requestId);
  await idle(resumed);
  const view = await act('result', id);
  expect(view.tasks[1].history[0].updates).toHaveLength(1);
  const details = store.details('owner', storedId(id), 'b');
  expect(details.updates).toBeUndefined();
  expect(details.history[0].updates).toMatchObject([{ summary: 'Ready' }]);
  expect(view.claimable).toBe(0);
  await act('accept', id, { key: 'b', reason: 'Read the proof' });
  await done(await next('c'));
  expect(await act('status', id)).toMatchObject({ state: 'done', accepted: 3 });
}));

it.each(['resume', 'stop'])('keeps a remote follow-up fenced during %s without replaying its prompt', async mode => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'squad-node-'));
  const nodeId = 'a1b2c3d4e5f6';
  const sessionId = 'ses_remote';
  const calls = [];
  const receipt = Promise.withResolvers();
  const machines = () => ({
    candidates: async () => [{ name: 'Worker', nodeId, directory: `/nodes/${nodeId}/project` }],
    call: async (_node, request) => {
      calls.push(request);
      if (request.action === 'workflow-agent.start') return receipt.promise;
      if (request.action === 'workflow-agent.follow-up') return mode === 'stop' ? new Promise(() => {}) : { afterIdleId: 'idle1' };
      if (request.action === 'workflow-agent.usage') return { gone: false, read: null };
      return {};
    },
    drain() {},
  });
  const open = () => createPoolRuntime({ dataDir: dir, local: {}, machines, enabled: async () => true,
    changed() {}, postSynthetic: async () => {}, ownerDirectory: async () => dir });
  let runtime = open();
  const request = async action => vi.waitFor(() => {
    const call = calls.find(c => c.action === `workflow-agent.${action}`);
    expect(call).toBeDefined();
    return call.input;
  }, { interval: 5 });
  const report = ({ runId, agentKey, requestId }) => runtime.workerAction(sessionId, runId, 'report.send', pass,
    { nodeId, key: agentKey, fence: requestId });
  const idle = ({ runId, agentKey, requestId }, after, idleId, cost) => runtime.receiveAgentTurn({
    runId, agentKey, requestId, nodeId, turn: `${sessionId}:${after}`,
    outcome: { state: 'completed', text: '', errorMessage: '', idleId },
    usage: { model: 'provider/model', usage: { cost, input: 10 * cost, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 } },
  });
  try {
    const { squadId } = await runtime.executeAction('squad.create', { squad: { ...goal,
      roles: [{ name: 'execute', worker: 'Kim', model: 'provider/model', target: { kind: 'node', node: nodeId } }],
      tasks: [{ key: 'a', brief: 'First' }, { key: 'b', brief: 'Second' }],
    } }, 'owner');
    const first = await request('start');
    expect(report(first)).toEqual({ accepted: true });
    receipt.resolve({ sessionId, afterIdleId: null });
    expect(await idle(first, '', 'idle1', 1)).toBe(true);
    const second = await request('follow-up');
    expect(second).toMatchObject({ agentKey: 'b', sessionId });
    if (mode === 'stop') {
      await runtime.executeAction('squad.stop', { squadId }, 'owner');
      expect(await request('cancel-admission')).toMatchObject({ requestId: second.requestId });
      await vi.waitFor(async () => expect(await runtime.executeAction('squad.result', { squadId }, 'owner'))
        .toMatchObject({ state: 'stopped', running: 0 }), { interval: 5 });
      return;
    }
    expect(report(second)).toEqual({ accepted: true });
    runtime.shutdown();
    runtime = open();
    runtime.wake();
    expect(await request('attach')).toMatchObject({ requestId: second.requestId, afterIdleId: 'idle1' });
    expect(await idle(first, '', 'idle1', 1)).toBe(false);
    expect(await idle(second, '', 'idle2', 2)).toBe(false);
    expect(await idle(second, 'idle1', 'idle2', 2)).toBe(true);
    await vi.waitFor(async () => expect(await runtime.executeAction('squad.result', { squadId }, 'owner'))
      .toMatchObject({ state: 'done', cost: 2, tokens: 20, accepted: 2 }), { interval: 5 });
    expect(calls.filter(c => c.action === 'workflow-agent.follow-up')).toHaveLength(1);
  } finally {
    runtime.shutdown();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
