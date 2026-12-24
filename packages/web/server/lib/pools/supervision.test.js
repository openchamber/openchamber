import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { createPoolRuntime } from './runtime.js';

const nodeId = 'a1b2c3d4e5f6';
const minute = 60_000;
const tick = minutes => vi.advanceTimersByTimeAsync(minutes * minute);

async function exercise(check) {
  const dataDir = mkdtempSync(join(tmpdir(), 'squad-watch-'));
  const turns = new Map();
  const sent = [];
  const events = createGlobalMessageStreamHub({});
  const delivery = { offline: false, attempts: [] };
  const machine = { answers: true, starts: [] };
  const emit = (sessionID, nodeId = null, type = 'session.usage.updated', spaceId = null) => {
    events.injectEvent({ nodeId, spaceId, directory: dataDir, payload: { type, data: { sessionID } } });
    events.flushPending();
  };
  const run = async input => {
    const sessionId = `ses_${input.agentKey}`;
    await input.onSession?.(sessionId);
    await input.onPrompt?.(null);
    const turn = Promise.withResolvers();
    turns.set(input.agentKey, { ...input, sessionId, end: turn.resolve });
    return turn.promise;
  };
  const local = {
    start: async input => ({ sessionId: `ses_${input.agentKey}`, outcome: await run(input) }),
    sessionGone: async () => false, attach: run, readUsage: async () => null,
  };
  const machines = () => ({
    candidates: async () => [{ name: 'Linux', nodeId, directory: `/nodes/${nodeId}/project` }],
    call: async (_node, { action, ...input }) => {
      if (action !== 'workflow-agent.start') return {};
      machine.starts.push(JSON.stringify(input).match(/msg_\w+/)?.[0]);
      if (!machine.answers) throw new Error('Connection lost');
      return { sessionId: 'ses_remote', afterIdleId: null };
    },
    drain() {},
  });
  const open = () => createPoolRuntime({ dataDir, local, machines, events, enabled: async () => true,
    ownerDirectory: async () => dataDir, changed() {}, postSynthetic: async (id, note) => {
      delivery.attempts.push(note.id);
      if (delivery.offline) throw new Error('Offline');
      sent.push({ ...note, owner: id });
    } });
  vi.useFakeTimers();
  let runtime = open();
  try {
    const create = async tasks => {
      const result = await runtime.executeAction('squad.create', { squad: {
        approvedModels: ['fixture/model'], goal: 'Audit', limit: 4,
        roles: [{ name: 'remote', model: 'fixture/model', target: { kind: 'node', node: nodeId } }],
        tasks: tasks.map(task => ({ brief: 'Check', ...task })),
      } }, 'owner');
      await tick(0);
      return result.squadId;
    };
    const report = async (key, squad) => {
      const turn = turns.get(key);
      await runtime.executeAction('report.send', { squadId: turn.runId, poolFence: turn.requestId, squad }, turn.sessionId);
      if (!['waiting', 'progress'].includes(squad.state)) turn.end({ state: 'completed', text: '', errorMessage: '' });
      await tick(0);
    };
    const restart = async () => { runtime.shutdown(); runtime = open(); runtime.wake(); await tick(0); };
    const status = squadId => runtime.executeAction('squad.status', { squadId }, 'owner');
    await check({ machine, resolve: (squadId, squad) => runtime.executeAction('squad.resolve', { squadId, squad }, 'owner'), create, sent, emit, report, restart, status, delivery });
  } finally {
    runtime.shutdown();
    vi.useRealTimers();
    rmSync(dataDir, { recursive: true, force: true });
  }
}

it('wakes the owner for an independent technical failure while a negative audit and other work continue', () =>
  exercise(async ({ create, report, sent, status }) => {
    const id = await create([{ key: 'audit' }, { key: 'build' }, { key: 'other' }]);
    await report('audit', { state: 'done', outcome: 'fail', summary: 'Regression', evidence: ['Trace'] });
    expect(sent).toEqual([]);
    await report('build', { state: 'failed', summary: 'Compiler unavailable' });
    expect(sent).toMatchObject([{ owner: 'owner', resume: true, text: expect.stringContaining('Compiler unavailable') }]);
    expect(await status(id)).toMatchObject({ running: 1, blocked: 1 });
  }));

it('keeps a silent reservation and alerts once across restart while another worker streams', () =>
  exercise(async ({ create, sent, emit, restart, status, report }) => {
    const id = await create([{ key: 'silent', resources: ['checkout'] }, { key: 'busy' }, { key: 'queued', resources: ['checkout'] }]);
    await tick(12);
    emit('ses_busy', null, 'session.text.delta');
    emit('ses_silent', nodeId);
    emit('ses_silent', null, 'session.usage.updated', 'space');
    emit('ses_silent', null, 'session.status');
    expect((await status(id)).tasks[1].progressAt).toBe(Date.now());
    await restart();
    await tick(3);
    expect(sent).toMatchObject([{ owner: 'owner', resume: true, metadata: { kind: 'stall' }, text: expect.stringContaining('checkout') }]);
    expect(sent[0].text).toContain('silent');
    expect(await status(id)).toMatchObject({ running: 2, queued: 1 });
    await restart();
    await tick(10);
    emit('ses_busy');
    await tick(10);
    expect(sent).toHaveLength(1);
    await report('silent', { state: 'progress', summary: 'Compiling' });
    await tick(4);
    emit('ses_busy');
    await tick(11);
    expect(sent).toHaveLength(2);
    expect(sent[1].text).toContain('silent');
    expect(sent[1].id).not.toBe(sent[0].id);
  }));

it('uses the remote machine activity only and honors a long background wait', () =>
  exercise(async ({ create, sent, emit, report }) => {
    await create([{ key: 'remote', role: 'remote' }, { key: 'job' }]);
    await report('job', { state: 'waiting', summary: 'Running tests', minutes: 25 });
    await tick(10);
    emit('ses_remote', nodeId);
    await tick(10);
    expect(sent).toEqual([]);
    emit('ses_remote');
    await tick(5);
    expect(sent).toMatchObject([{ text: expect.stringContaining('Linux') }]);
    await tick(25);
    expect(sent).toHaveLength(2);
    expect(sent[1].text).toContain('job');
  }));

it('retries a pending alert with its original id after restart and drops a stale alert on progress', () =>
  exercise(async ({ create, emit, delivery, sent, restart }) => {
    await create([{ key: 'build' }]);
    delivery.offline = true;
    await tick(15);
    expect(delivery.attempts).toHaveLength(1);
    delivery.offline = false;
    await restart();
    expect(sent).toMatchObject([{ id: delivery.attempts[0] }]);
    await tick(1);
    emit('ses_build');
    delivery.offline = true;
    await tick(15);
    expect(delivery.attempts).toHaveLength(3);
    await tick(0.05);
    emit('ses_build');
    delivery.offline = false;
    await tick(1);
    await restart();
    expect(sent).toHaveLength(1);
  }));

it('limits an untimed wait and clears the deadline when the worker resumes or settles', () =>
  exercise(async ({ create, report, sent, restart }) => {
    await create([{ key: 'job' }, { key: 'tests' }]);
    await report('job', { state: 'waiting', summary: 'Building' });
    await report('tests', { state: 'waiting', summary: 'Testing', minutes: 120 });
    await tick(40);
    await restart();
    await report('tests', { state: 'progress', summary: 'Reading results' });
    await tick(15);
    expect(sent).toMatchObject([{ text: expect.stringContaining('task tests') }]);
    await tick(5);
    expect(sent[1].text).toContain('task job');
    for (const key of ['job', 'tests']) await report(key, { state: 'done', summary: 'Passed', evidence: ['Log'] });
    await tick(240);
    expect(sent.map(note => note.metadata.kind)).toEqual(['stall', 'stall', 'result']);
  }));

it('starts no second worker while a stopped one may run on a machine that never answered', () =>
  exercise(async ({ create, machine, resolve, status }) => {
    machine.answers = false;
    const id = await create([{ key: 'remote', role: 'remote' }]);
    await tick(1);
    await resolve(id, { key: 'remote', attempt: 1, decision: 'retry', reason: 'Lost' });
    await tick(5);
    expect(new Set(machine.starts).size).toBe(1);
    expect((await status(id)).tasks[0]).toMatchObject({ state: 'running', attempts: 1, stopping: 'retry' });
  }));
