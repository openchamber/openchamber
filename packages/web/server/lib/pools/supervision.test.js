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
  const machine = { answers: true, starts: [], command: false };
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
    sessionGone: async () => false, attach: run, runsCommand: async () => machine.command, readUsage: async () => null,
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
    const output = (key, id, at) => runtime.recordOutput(turns.get(key).runId, turns.get(key).sessionId, id, at);
    await check({ output, act: (action, squadId, squad) => runtime.executeAction(action, { squadId, squad }, 'owner'), machine, resolve: (squadId, squad) => runtime.executeAction('squad.resolve', { squadId, squad }, 'owner'), create, sent, emit, report, restart, status, delivery });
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
    expect(sent).toMatchObject([{ owner: 'owner', resume: true, metadata: { kind: 'stall' } }]);
    expect(sent[0].text).not.toMatch(/reserved resources|checkout/i);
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
    expect(sent).toHaveLength(1);
    emit('ses_busy');
    await tick(14);
    emit('ses_busy');
    await tick(1);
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
    expect(sent).toHaveLength(1);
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
    await tick(30);
    expect(delivery.attempts).toHaveLength(3);
    await tick(0.05);
    emit('ses_build');
    delivery.offline = false;
    await tick(1);
    await restart();
    expect(sent).toHaveLength(1);
  }));

it('keeps an untimed wait across a restart and resumes supervising silence after progress', () =>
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
    expect(sent).toHaveLength(1);
    for (const key of ['job', 'tests']) await report(key, { state: 'done', summary: 'Passed', evidence: ['Log'] });
    await tick(240);
    expect(sent.map(note => note.metadata.kind)).toEqual(['stall', 'result']);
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

it('keeps the wait start and newest matching command output across reports and restarts, with no alarm', () =>
  exercise(async ({ create, report, sent, output, restart, status }) => {
    const id = await create([{ key: 'land' }]);
    const since = Date.now();
    for (let i = 0; i < 4; i++) {
      await report('land', { state: 'waiting', summary: `In the landing queue, ${4 - i} ahead`, minutes: 20, waitingFor: 'merge', waitingOn: ['sh_merge'] });
      await tick(35);
    }
    output('land', 'sh_other', since + 10);
    output('land', 'sh_merge', since + 3);
    output('land', 'sh_merge', since + 2);
    await restart();
    await tick(720);
    expect((await status(id)).tasks[0]).toMatchObject({ waitSince: since, lastOutputAt: since + 3, waitingOn: ['sh_merge'] });
    await report('land', { state: 'waiting', summary: 'Testing', waitingOn: ['sh_test'] });
    expect((await status(id)).tasks[0]).toMatchObject({ waitSince: Date.now(), lastOutputAt: undefined });
    expect(sent).toEqual([]);
  }));

it('reports a new silence after 15 minutes again once the worker has recovered, and later while it only flickers', () =>
  exercise(async ({ create, emit, sent }) => {
    await create([{ key: 'job' }]);
    await tick(1);
    emit('ses_job');
    await tick(16);
    expect(sent).toHaveLength(1);
    emit('ses_job');
    await tick(20);
    expect(sent).toHaveLength(1);
    await tick(11);
    expect(sent).toHaveLength(2);
    for (let i = 0; i < 8; i++) {
      emit('ses_job');
      await tick(10);
    }
    expect(sent).toHaveLength(2);
    await tick(6);
    expect(sent).toHaveLength(3);
  }));

it('stays silent while the squad is paused and while the worker runs a command', () =>
  exercise(async ({ create, act, sent, machine }) => {
    const id = await create([{ key: 'build' }]);
    await act('squad.pause', id);
    await tick(90);
    expect(sent).toEqual([]);
    machine.command = true;
    await act('squad.resume', id);
    await tick(16);
    expect(sent).toEqual([]);
    await create([{ key: 'tests' }]);
    await tick(45);
    expect(sent).toEqual([]);
    await tick(20);
    expect(sent).toEqual([]);
    machine.command = false;
    await tick(1);
    expect(sent).toHaveLength(2);
  }));

it('changes only the named fields of a waiting task and drops one that never ran', () =>
  exercise(async ({ create, act, status, resolve }) => {
    const id = await create([{ key: 'prepare' }, { key: 'other', dependsOn: ['prepare'], resources: ['lab'], acceptance: 'Green' }, { key: 'extra', dependsOn: ['prepare'] }]);
    await act('squad.configure', id, { tasks: [{ key: 'other', dependsOn: ['prepare', 'extra'] }] });
    expect((await status(id)).tasks[1]).toMatchObject({ dependsOn: ['prepare', 'extra'], resources: ['lab'], acceptance: 'Green', brief: 'Check' });
    await expect(act('squad.configure', id, { tasks: [{ key: 'extra', dependsOn: ['other'] }] })).rejects.toThrow('other -> extra -> other');
    await act('squad.configure', id, { tasks: [{ key: 'other', dependsOn: ['prepare'] }] });
    await resolve(id, { key: 'extra', decision: 'cancel', reason: 'Not needed' });
    expect((await status(id)).tasks.map(({ key, state }) => [key, state])).toEqual([['prepare', 'running'], ['other', 'queued'], ['extra', 'cancelled']]);
    await expect(act('squad.configure', id, { tasks: [{ key: 'other', depends: [] }] })).rejects.toThrow('squad.tasks[0].depends is not a field');
  }));
