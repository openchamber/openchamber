import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { WorkflowAgentStopped } from './agent-session.js';
import { createWorkflowRuntime } from './runtime.js';
import { shortenTimer } from '../../../test/short-deadlines.js';
import { createWorkflowRunStore } from './store.js';

const directories = [];

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  // A run saves itself once more after its report is sent, so a test that waits
  // for the report ends with that save in flight. Retrying outlasts it.
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 })));
});

const waitFor = async (check, timeoutMs = 5_000) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('timed out');
    if (vi.isFakeTimers()) {
      await vi.advanceTimersByTimeAsync(10);
      await new Promise((resolve) => setImmediate(resolve));
    } else {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
};

/**
 * Agent sessions without OpenCode: `answer(prompt, attempt)` decides each
 * reply. A prompt listed in `hang` runs until the run stops it.
 */
const fakeAgentSessions = ({ answer = (prompt) => `done: ${prompt}`, hang = [], duringTurn = async () => {} } = {}) => {
  let nextSession = 0;
  let running = 0;
  const fake = {
    started: [],
    allowed: [],
    calls: [],
    followUps: [],
    interrupted: [],
    maxRunning: 0,
    reports: [],
    start: async ({ text, allowTools, signal, onSession, ...rest }) => {
      nextSession += 1;
      const sessionId = `ses_agent${nextSession}`;
      fake.calls.push({ text, allowTools, ...rest });
      fake.started.push(text);
      fake.allowed.push(allowTools);
      await onSession(sessionId);
      await rest.onPrompt?.('idle_before');
      running += 1;
      fake.maxRunning = Math.max(fake.maxRunning, running);
      try {
        await duringTurn(sessionId, text);
        if (hang.some((prompt) => text.startsWith(prompt))) {
          // Like the real session: a run stopped while the session was being
          // made ends the agent before its turn, since no abort event follows.
          if (signal.aborted) throw new WorkflowAgentStopped();
          await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new WorkflowAgentStopped()), { once: true }));
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
        const reply = answer(text, fake.started.filter((prompt) => prompt === text).length);
        return { sessionId, outcome: reply === null ? { state: 'error', text: '', errorMessage: 'agent failed' } : { state: 'completed', text: reply, errorMessage: '' } };
      } finally {
        running -= 1;
      }
    },
    attached: [],
    attach: async ({ sessionId, afterIdleId }) => {
      fake.attached.push({ sessionId, afterIdleId });
      return { state: 'completed', text: `attached: ${sessionId}`, errorMessage: '' };
    },
    followUp: async ({ text }) => {
      fake.followUps.push(text);
      return { state: 'completed', text: '{"files":["a.ts"]}', errorMessage: '' };
    },
    interrupt: async (_, sessionId) => {
      fake.interrupted.push(sessionId);
    },
    createSession: async ({ title }) => `ses_new_${title}`,
    gone: new Set(),
    sessionGone: async ({ sessionId }) => fake.gone.has(sessionId),
    readUsage: async ({ sessionId }) => ({
      model: 'openai/gpt-6-luna',
      usage: { cost: 0.01, input: 100, output: sessionId.length, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
    }),
  };
  return fake;
};

const setup = async (agentSessions, options = {}) => {
  const { storeFs = fs, finishedPerWorkflow, ...runtimeOptions } = options;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-workflows-'));
  directories.push(dataDir);
  const store = createWorkflowRunStore({ fsPromises: storeFs, path, dataDir, finishedPerWorkflow });
  const events = [];
  const runtime = createWorkflowRuntime({
    store,
    agentSessions,
    postSynthetic: async (sessionId, body) => {
      agentSessions.reports.push({ sessionId, body });
    },
    broadcast: (event) => events.push(event),
    fsPromises: fs,
    path,
    sleep: async () => {},
    ...runtimeOptions,
  });
  const scope = { sessionId: 'ses_parent', directory: dataDir };
  const act = (action, input = {}) => runtime.executeAction(action, input, scope);
  const finished = (runId) => waitFor(async () => {
    const status = await act('workflow.status', { runId });
    return ['completed', 'failed', 'stopped', 'declined'].includes(status.state) && agentSessions.reports.some((report) => report.body.metadata.runId === runId) ? status : null;
  });
  return { runtime, store, events, act, finished, dataDir };
};

const script = (body, phases = "['Work']") => `export const meta = { name: 'test-flow', description: 'A test', phases: ${phases} }\n${body}`;

// Exercise the real store and atomic rename, with only the failure boundary injected.
const diskFault = () => {
  const disk = {
    writes: [],
    beforeRename: async () => {},
    fs: {
      ...fs,
      rename: async (source, target) => {
        if (source.endsWith('.tmp')) {
          const snapshot = JSON.parse(await fs.readFile(source, 'utf8'));
          disk.writes.push(snapshot);
          await disk.beforeRename(snapshot);
        }
        await fs.rename(source, target);
      },
    },
  };
  return disk;
};

const reload = (dataDir) => createWorkflowRunStore({ fsPromises: fs, path, dataDir });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};


describe('workflow durability checkpoints', () => {
  it('reports unsupported names before approval and maps errors to the submitted source', async () => {
    const agents = fakeAgentSessions();
    const { act, store } = await setup(agents);
    for (const action of ['workflow.check', 'workflow.run', 'workflow.save']) {
      await expect(act(action, { script: script('const x = "agnet";\nreturn agnet(x)') })).rejects.toThrow(/line 3, column 8.*\n3 \| return agnet/);
    }
    await expect(act('workflow.run', { script: script('return fetch(args.url)') })).rejects.toThrow(/Unknown workflow global: fetch/);
    await expect(act('workflow.check', { script: script('if (args.flag) { const result = 1; }\nreturn result') })).rejects.toThrow(/3 \| return result/);
    await expect(act('workflow.check', { script: script('const x: number = ;') })).rejects.toThrow(/line 2, column 19/);
    expect(await store.list()).toEqual([]);
    expect(agents.started).toEqual([]);
  });

  it('runs typed scripts, times calls and sends the original failing line to the agent', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, finished } = await setup(agents);
    const source = script('const value: string = await agent("hello", { id: "first" });\nthrow new Error(value)');
    await act('workflow.save', { script: source });
    const { runId } = await act('workflow.run', { name: 'test-flow' });
    await runtime.approve({ runId });
    const run = await finished(runId);
    expect(run.error).toContain('3 | throw new Error(value)');
    expect(agents.reports[0].body.text).toContain(run.error);
    expect(run.logs.some(line => /agent\(\) #\d+ first: \d+ ms/.test(line.message))).toBe(true);
  });

  it('sends one decision notice for a replayed request while work continues', async () => {
    const agents = fakeAgentSessions();
    const delivered = new Set();
    const { runtime, act, finished } = await setup(agents, {
      postSynthetic: async (sessionId, body) => {
        if (delivered.has(body.id)) return;
        delivered.add(body.id);
        agents.reports.push({ sessionId, body });
        if (body.metadata.source === 'openchamber-round-decision') throw new Error('lost acknowledgement');
      },
    });
    const { runId } = await act('workflow.run', {
      script: script('await nextJob(); await nextJob(); return 1'),
      roundPlan: [{ agent: 'build', lane: 'edit', model: 'fixture/editor', keys: ['fix'] }],
    });
    await runtime.approve({ runId });
    const advance = args => act('workflow.advance', { runId, args });
    const needs = { sequence: 1, jobs: ['fix'] };
    await expect(advance({ needs })).rejects.toThrow('released');
    await advance({ release: ['fix'] });
    expect((await advance({ needs })).notified).toBe(false);
    expect((await advance({ needs })).notified).toBe(true);
    expect((await advance({ needs })).notified).toBe(true);
    expect(agents.reports).toHaveLength(1);
    expect(agents.reports[0].body.metadata.source).toBe('openchamber-round-decision');
    await advance({ close: true });
    await finished(runId);
    await waitFor(() => agents.reports.length === 2);
  });
  it('counts mixed groups together and reports the full PR roster on explicit close', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, finished } = await setup(agents, { maxAgentsPerRun: 2 });
    const edit = { agent: 'build', lane: 'edit', model: 'fixture/editor', keys: ['fix'] };
    const light = { agent: 'review-pr', lane: 'light', model: 'fixture/reviewer', keys: ['review'] };
    const body = script('await nextJob(); return { agentFailures: 0 }');
    await expect(act('workflow.check', { script: body, roundPlan: [{ parts: [edit, { ...light, keys: ['a', 'b'] }] }] }))
      .rejects.toThrow('groups');
    const { runId } = await act('workflow.run', { script: body, roundPlan: [{ parts: [edit, light] }],
      args: { roster: ['3:a', '106:b', '107:c'] } });
    await runtime.approve({ runId });
    const close = outcomes => act('workflow.advance', { runId, args: { close: true, outcomes } });
    await expect(close([[3, 'red']])).rejects.toThrow('approved PR');
    await expect(close([[3, 'red'], [106, 'blocked'], [108, 'push']])).rejects.toThrow('approved PR');
    await close([[3, 'red'], [106, 'blocked'], [107, 'push']]);
    await finished(runId);
    const text = agents.reports[0].body.text;
    expect(text).toContain('Unfinished PRs: 3 (#3, #106, #107)');
    expect(text).toContain('Red CI: 1 (#3)');
    expect(text).toContain('Blocked: 1 (#106)');
    expect(text).toContain('Missing push permission: 1 (#107)');
  });

  it('admits a fixed round once and only releases approved jobs for its owner', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, store, finished, dataDir } = await setup(agents, { maxAgentsPerRun: 2 });
    const group = { agent: 'build', lane: 'edit', model: 'fixture/editor' };
    const roundPlan = [{ ...group, keys: ['a', 'b'] }, { ...group, keys: ['c'] }];
    const body = script(`let count = 0; while (true) {
      const id = await nextJob(); if (!id) break;
      await agent(id, { id, agent: 'build', model: 'fixture/editor' }); count++;
    } return count;`);
    const { runId } = await act('workflow.run', { script: body, roundPlan });
    const advance = (args) => act('workflow.advance', { runId, args });
    expect(await advance({ release: ['a'] })).toMatchObject({ state: 'awaiting-approval' });
    expect(agents.started).toEqual([]);
    await runtime.approve({ runId });
    await expect(runtime.executeAction('workflow.advance', { runId, args: { close: true } },
      { sessionId: 'ses_foreign', directory: dataDir })).rejects.toMatchObject({ statusCode: 403 });
    await expect(advance({ release: ['a', 'b', 'c'] })).rejects.toThrow('lane full');
    await expect(advance({ release: ['d'] })).rejects.toThrow('Cannot extend');
    await expect(advance({ release: ['a'], script: 'return 0' })).rejects.toThrow('Expected round');
    await advance({ release: ['a', 'b'] });
    await advance({ release: ['a'] });
    await waitFor(async () => (await advance({ read: ['b'] })).agents[0]?.state === 'completed');
    await advance({ release: ['c'] });
    await advance({ close: true });
    await finished(runId);
    expect(agents.started).toEqual(['a', 'b', 'c']);
    expect(agents.reports).toHaveLength(1);
    expect(await store.list()).toMatchObject([{ state: 'completed', result: 3, agentsStarted: 3 }]);
  });

  it('rejects a round script that asks for a different model before it starts an agent', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, finished } = await setup(agents);
    const { runId } = await act('workflow.run', {
      script: script(`const id = await nextJob(); return await agent(id, { id, agent: 'build', model: 'fixture/other' });`),
      roundPlan: [{ agent: 'build', lane: 'light', model: 'fixture/reviewer', keys: ['a'] }],
    });
    await runtime.approve({ runId });
    await act('workflow.advance', { runId, args: { release: ['a'] } });
    expect((await finished(runId)).state).toBe('failed');
    expect(agents.started).toEqual([]);
  });
  it('rejects a failed proposal without publishing a phantom run', async () => {
    const disk = diskFault();
    disk.beforeRename = async () => { throw new Error('disk unavailable'); };
    const agents = fakeAgentSessions();
    const { act, store, events } = await setup(agents, { storeFs: disk.fs });
    await expect(act('workflow.run', { script: script('return 1') })).rejects.toThrow('Could not save workflow run');
    expect(await store.list()).toEqual([]);
    expect(events).toEqual([]);
    expect(agents.started).toEqual([]);
  });

  it.each(['approve', 'resume'])('rolls back a failed %s with references and nested history intact, then admits once', async (action) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const disk = diskFault();
    const agents = fakeAgentSessions({ answer: (prompt, attempt) => prompt === 'two' && attempt === 1 ? null : `done: ${prompt}` });
    const { runtime, act, store, finished, events, dataDir } = await setup(agents, { storeFs: disk.fs });
    const { runId } = await act('workflow.run', { script: script("const a = await agent('one'); const b = await agent('two'); if (b === null) throw new Error('two failed'); return [a, b]") });
    if (action === 'resume') {
      await runtime.approve({ runId });
      await finished(runId);
      await waitFor(async () => (await store.get(runId)).report.delivered);
      await store.flush();
    }
    const run = await store.get(runId);
    // A full log catches rollback that only truncates after log() evicts its head.
    run.logs = Array.from({ length: 200 }, (_, index) => ({ at: index, message: `retained ${index}` }));
    await store.save(run);
    const before = JSON.stringify(run);
    const refs = { agents: run.agents, report: run.report, logs: run.logs };
    const started = agents.started.length;
    disk.beforeRename = async (snapshot) => {
      if (snapshot.state === 'running') throw new Error('EACCES /private/workflow-runs');
    };
    await expect(runtime[action]({ runId })).rejects.toThrow('Could not save workflow run');
    expect(await store.get(runId)).toBe(run);
    expect(JSON.stringify(run)).toBe(before);
    expect(run.agents).toBe(refs.agents);
    expect(run.report).toBe(refs.report);
    expect(run.logs).toBe(refs.logs);
    expect(await reload(dataDir).get(runId)).toEqual(JSON.parse(before));
    expect(agents.started).toHaveLength(started);
    expect(events.at(-1).properties.run.state).toBe(action === 'approve' ? 'awaiting-approval' : 'failed');
    if (action === 'resume') await expect(runtime.stop({ runId })).rejects.toThrow('not running');
    disk.beforeRename = async () => {};
    await runtime[action]({ runId });
    await waitFor(() => agents.reports.length === (action === 'approve' ? 1 : 2));
    expect(agents.started).toEqual(action === 'approve' ? ['one', 'two'] : ['one', 'two', 'two']);
  });

  it.each(['approve', 'resume', 'saved'])('awaits a slow %s checkpoint and rejects an overlapping admission', async (action) => {
    const disk = diskFault();
    const agents = fakeAgentSessions();
    const { runtime, act, store, dataDir } = await setup(agents, { storeFs: disk.fs });
    const source = script(action === 'resume' ? "await agent('one'); throw new Error('retry')" : "return agent('one')");
    let runId;
    if (action === 'saved') await act('workflow.save', { script: source });
    else {
      ({ runId } = await act('workflow.run', { script: source }));
      if (action === 'resume') {
        await runtime.approve({ runId });
        await waitFor(() => agents.reports.length === 1);
        await store.flush();
      }
    }
    const gate = deferred();
    const entered = deferred();
    disk.beforeRename = async (snapshot) => {
      if (snapshot.state === 'running') { entered.resolve(snapshot.id); await gate.promise; }
    };
    let acknowledged = false;
    const admission = (action === 'saved'
      ? runtime.startSaved({ directory: dataDir, name: 'test-flow', sessionId: 'ses_parent' })
      : runtime[action]({ runId })).then((value) => { acknowledged = true; return value; });
    runId = await entered.promise;
    try {
      expect(acknowledged).toBe(false);
      expect(agents.started).toHaveLength(action === 'resume' ? 1 : 0);
      await expect(runtime[action === 'saved' ? 'approve' : action]({ runId })).rejects.toMatchObject({ statusCode: 409 });
    } finally {
      gate.resolve();
    }
    await admission;
    await waitFor(() => agents.reports.length === (action === 'resume' ? 2 : 1));
    expect((await store.get(runId)).attempt).toBe(action === 'resume' ? 2 : 1);
    expect(agents.started).toEqual(['one']);
  });

  it('leaves a saved workflow waiting and its new parent session intact after failed approval', async () => {
    const disk = diskFault();
    const agents = fakeAgentSessions();
    const parents = [];
    agents.createSession = async () => { parents.push('ses_empty_parent'); return 'ses_empty_parent'; };
    const { runtime, act, store, dataDir } = await setup(agents, { storeFs: disk.fs });
    await act('workflow.save', { script: script("return agent('one')") });
    disk.beforeRename = async (snapshot) => { if (snapshot.state === 'running') throw new Error('disk unavailable'); };
    await expect(runtime.startSaved({ directory: dataDir, name: 'test-flow' })).rejects.toThrow('Could not save workflow run');
    expect(parents).toEqual(['ses_empty_parent']);
    expect(await store.list()).toMatchObject([{ parentSessionId: 'ses_empty_parent', state: 'awaiting-approval', attempt: 0 }]);
    expect(agents.started).toEqual([]);
    disk.beforeRename = async () => {};
    await runtime.approve({ runId: (await store.list())[0].id });
    await waitFor(() => agents.reports.length === 1);
  });

  it('rolls back a failed decline and withholds a pending decline report until its checkpoint commits', async () => {
    const disk = diskFault();
    const agents = fakeAgentSessions();
    const { runtime, act, store } = await setup(agents, { storeFs: disk.fs });
    const { runId } = await act('workflow.run', { script: script('return 1') });
    const before = JSON.stringify(await store.get(runId));
    const gate = deferred();
    const entered = deferred();
    disk.beforeRename = async (snapshot) => {
      if (snapshot.state === 'declined') { entered.resolve(); await gate.promise; throw new Error('disk unavailable'); }
    };
    const decline = runtime.decline({ runId }).then(() => null, (error) => error);
    await entered.promise;
    const delivering = runtime.deliverPending();
    await new Promise((resolve) => setImmediate(resolve));
    const prematureReports = [...agents.reports];
    gate.resolve();
    await delivering;
    expect((await decline)?.message).toBe('Could not save workflow run');
    expect(prematureReports).toEqual([]);
    expect(agents.reports).toEqual([]);
    expect(JSON.stringify(await store.get(runId))).toBe(before);
    disk.beforeRename = async () => {};
    await runtime.decline({ runId });
    expect(agents.reports).toHaveLength(1);
  });

  it.each(['agent-start', 'child-id'])('fails %s before any prompt and clears session/answer resources', async (boundary) => {
    const disk = diskFault();
    const agents = fakeAgentSessions();
    const children = [];
    const prompts = [];
    agents.start = async ({ onSession, text }) => {
      children.push('ses_empty_child');
      await onSession('ses_empty_child');
      prompts.push(text);
      return { sessionId: 'ses_empty_child', outcome: { state: 'completed', text: 'paid work' } };
    };
    const { runtime, act, store } = await setup(agents, { storeFs: disk.fs });
    disk.beforeRename = async (snapshot) => {
      const agent = snapshot.agents[0];
      if (snapshot.state === 'running' && agent?.state === 'running' && (boundary === 'agent-start' || agent.sessionId)) throw new Error('disk unavailable');
    };
    const { runId } = await act('workflow.run', { script: script("return agent('work', { schema: { type: 'string' } })") });
    await runtime.approve({ runId });
    await waitFor(() => agents.reports.length === 1);
    const run = await store.get(runId);
    expect(run).toMatchObject({ state: 'completed', result: null, agents: [{ state: 'failed' }] });
    expect(children).toEqual(boundary === 'agent-start' ? [] : ['ses_empty_child']);
    expect(prompts).toEqual([]);
    expect(agents.interrupted).toEqual([]);
    if (boundary === 'agent-start') expect(run.agentsStarted).toBe(0);
    else expect(run.agents[0].sessionId).toBe('ses_empty_child');
    await expect(runtime.executeAction('workflow.answer', { answer: 'x' }, { sessionId: 'ses_empty_child' })).rejects.toMatchObject({ statusCode: 403 });
    await expect(runtime.stop({ runId })).rejects.toThrow('not running');
  });

  it('keeps the truthful ended state after terminal failure, withholds every report, and restarts from disk without rerunning', async () => {
    const disk = diskFault();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const agents = fakeAgentSessions();
    const { runtime, act, store, dataDir } = await setup(agents, { storeFs: disk.fs });
    disk.beforeRename = async (snapshot) => { if (snapshot.state === 'completed') throw new Error('terminal checkpoint failed'); };
    const { runId } = await act('workflow.run', { script: script("return agent('work')") });
    await runtime.approve({ runId });
    await waitFor(() => warn.mock.calls.some((call) => call.join(' ').includes('completion report withheld')), 1_000);
    expect(await store.get(runId)).toMatchObject({ state: 'completed', result: 'done: work' });
    const file = path.join(dataDir, 'workflow-runs', `${runId}.json`);
    const durableSnapshot = await fs.readFile(file, 'utf8');
    await expect(runtime.stop({ runId })).rejects.toThrow('not running');
    await runtime.deliverPending();
    expect(agents.reports).toEqual([]);
    expect(await fs.readFile(file, 'utf8')).toBe(durableSnapshot);
    const restartedStore = reload(dataDir);
    expect(await restartedStore.get(runId)).toMatchObject({ state: 'running' });
    const restarted = createWorkflowRuntime({ store: restartedStore, agentSessions: agents, postSynthetic: async (_, body) => agents.reports.push(body), fsPromises: fs, path });
    await restarted.start();
    await restarted.resumeInterrupted();
    await waitFor(() => agents.reports.length === 1);
    // The replay reads the agent's answer from the run file instead of asking again.
    expect(agents.started).toEqual(['work']);
    expect(agents.reports).toMatchObject([{ metadata: { state: 'completed', runId } }]);
  });

  it('protects the last durable running snapshot from retention after a failed terminal checkpoint at capacity', async () => {
    const disk = diskFault();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const agents = fakeAgentSessions();
    const { runtime, act, store, dataDir } = await setup(agents, { storeFs: disk.fs, finishedPerWorkflow: 0 });
    const { runId } = await act('workflow.run', { script: script("return agent('work')") });
    expect(await store.list()).toHaveLength(1);
    const file = path.join(dataDir, 'workflow-runs', `${runId}.json`);
    let durableSnapshot;
    let terminalReport;
    disk.beforeRename = async (snapshot) => {
      if (snapshot.id === runId && snapshot.state === 'completed') {
        durableSnapshot = await fs.readFile(file, 'utf8');
        terminalReport = (await store.get(runId)).report;
        throw new Error('terminal checkpoint failed');
      }
    };
    await runtime.approve({ runId });
    await waitFor(() => warn.mock.calls.some((call) => call.join(' ').includes('completion report withheld')), 1_000);
    expect(JSON.parse(durableSnapshot)).toMatchObject({ state: 'running' });
    await runtime.deliverPending();
    expect(agents.reports).toEqual([]);

    // This successful queued write crosses the retention boundary after failure.
    const next = await act('workflow.run', { script: script('return 2') });
    expect(await fs.readFile(file, 'utf8')).toBe(durableSnapshot);
    await expect(runtime.detail({ runId })).resolves.toMatchObject({ result: 'done: work' });
    expect(await store.get(next.runId)).toMatchObject({ state: 'awaiting-approval' });
    expect((await store.get(runId)).report).toBe(terminalReport);
    expect(terminalReport).toMatchObject({ delivered: false });
    await runtime.deliverPending();
    await runtime.deliverPending();
    expect((await store.get(runId)).report).toBe(terminalReport);
    expect(agents.reports).toEqual([]);
    expect(agents.started).toEqual(['work']);
    expect(await fs.readFile(file, 'utf8')).toBe(durableSnapshot);

    const restartedStore = reload(dataDir);
    expect(await restartedStore.get(runId)).toMatchObject({ state: 'running' });
    const recoveredReports = [];
    const restarted = createWorkflowRuntime({
      store: restartedStore, agentSessions: agents,
      postSynthetic: async (_, body) => recoveredReports.push(body), fsPromises: fs, path,
    });
    await restarted.start();
    await restarted.resumeInterrupted();
    await waitFor(() => recoveredReports.length === 1);
    await restarted.deliverPending();
    expect(agents.started).toEqual(['work']);
    expect(recoveredReports).toHaveLength(1);
    expect(recoveredReports[0].metadata).toMatchObject({ state: 'completed', runId });
    await waitFor(async () => (await reload(dataDir).get(runId))?.report?.delivered);
    expect(await reload(dataDir).get(runId)).toMatchObject({ state: 'completed', result: 'done: work' });
    expect(await restartedStore.get(next.runId)).toMatchObject({ state: 'awaiting-approval' });
  });

  it('retains a posted report id after marker failure and reconciles idempotent 200 on reload without more agents', async () => {
    const disk = diskFault();
    const agents = fakeAgentSessions();
    const { runtime, act, store, dataDir } = await setup(agents, { storeFs: disk.fs });
    disk.beforeRename = async (snapshot) => { if (snapshot.report?.delivered) throw new Error('marker failed'); };
    const { runId } = await act('workflow.run', { script: script("return agent('work')") });
    await runtime.approve({ runId });
    await waitFor(() => agents.reports.length === 1);
    await store.flush();
    const report = (await store.get(runId)).report;
    const messageId = agents.reports[0].body.id;
    expect(report).toMatchObject({ messageId, delivered: true });
    await runtime.deliverPending();
    expect(agents.reports).toHaveLength(1);
    const restartedStore = reload(dataDir);
    expect((await restartedStore.get(runId)).report).toEqual({ messageId, delivered: false, resume: true });
    const posted = [];
    const restarted = createWorkflowRuntime({ store: restartedStore, agentSessions: agents, postSynthetic: async (_, body) => { posted.push(body.id); }, fsPromises: fs, path });
    await restarted.start();
    await restarted.deliverPending();
    await restarted.deliverPending();
    expect(posted).toEqual([messageId]);
    expect((await reload(dataDir).get(runId)).report).toEqual({ messageId, delivered: true, resume: true });
    expect(agents.started).toEqual(['work']);
  });

  it('recovers a workflow report from a genuine 409 ID conflict by persisting a fresh report message id once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const agents = fakeAgentSessions();
    const posted = [];
    let conflictingId = null;
    const { runtime, act, store } = await setup(agents, {
      postSynthetic: async (sessionId, body) => {
        posted.push(body.id);
        conflictingId ??= body.id;
        if (body.id === conflictingId) throw Object.assign(new Error('conflict'), { status: 409 });
        agents.reports.push({ sessionId, body });
      },
    });
    const { runId } = await act('workflow.run', { script: script("return agent('work')") });
    await runtime.approve({ runId });
    await waitFor(() => agents.reports.length === 1);
    await store.flush();

    expect(posted).toHaveLength(3);
    expect(posted.slice(0, 2)).toEqual([conflictingId, conflictingId]);
    expect(posted[2]).not.toBe(conflictingId);
    expect((await store.get(runId)).report).toEqual({ messageId: posted[2], delivered: true, resume: true });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('keeps a completed agent answer when its final save fails, and handles the ignored cleanup promise', async () => {
    const disk = diskFault();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const agents = fakeAgentSessions();
    const { runtime, act, store } = await setup(agents, { storeFs: disk.fs });
    disk.beforeRename = async (snapshot) => {
      if (snapshot.state === 'running' && snapshot.agents[0]?.state === 'completed') throw new Error('agent final save failed');
    };
    const { runId } = await act('workflow.run', { script: script("return await agent('work')") });
    await runtime.approve({ runId });
    await waitFor(() => agents.reports.length === 1);
    await store.flush();
    await new Promise((resolve) => setImmediate(resolve));
    expect(await store.get(runId)).toMatchObject({ state: 'completed', result: 'done: work', agents: [{ result: 'done: work', state: 'completed' }] });
    expect(warn.mock.calls.some((call) => call.join(' ').includes('ended but could not be saved'))).toBe(true);
    expect(agents.started).toEqual(['work']);
  });

  it('acknowledges a durable decline even when its delivered-marker save fails', async () => {
    const disk = diskFault();
    const agents = fakeAgentSessions();
    const { runtime, act, store } = await setup(agents, { storeFs: disk.fs });
    const { runId } = await act('workflow.run', { script: script('return 1') });
    disk.beforeRename = async (snapshot) => { if (snapshot.report?.delivered) throw new Error('marker failed'); };
    await expect(runtime.decline({ runId })).resolves.toEqual({ runId, state: 'declined' });
    await runtime.deliverPending();
    expect((await store.get(runId)).report).toMatchObject({ messageId: agents.reports[0].body.id, delivered: true });
    expect(agents.reports).toHaveLength(1);
  });

  it('keeps deletion final while an earlier terminal checkpoint is pending', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const disk = diskFault();
    const agents = fakeAgentSessions();
    const { runtime, act, store, dataDir } = await setup(agents, { storeFs: disk.fs });
    const gate = deferred();
    let checkpointEntered = false;
    disk.beforeRename = async (snapshot) => {
      if (snapshot.state === 'completed') { checkpointEntered = true; await gate.promise; }
    };
    const { runId } = await act('workflow.run', { script: script("return agent('work')") });
    await runtime.approve({ runId });
    await waitFor(() => checkpointEntered);
    const removal = runtime.remove({ runId });
    gate.resolve();
    await removal;
    await store.flush();
    await runtime.deliverPending();
    expect(await store.get(runId)).toBeNull();
    expect(await reload(dataDir).get(runId)).toBeNull();
    expect(agents.reports).toEqual([]);
  });

  it('preserves the same report reference after a failed deletion', async () => {
    let fail = false;
    const agents = fakeAgentSessions();
    const { runtime, act, store } = await setup(agents, { storeFs: { ...fs, rm: async (...args) => {
      if (fail) throw new Error('removal failed');
      return fs.rm(...args);
    } } });
    const { runId } = await act('workflow.run', { script: script('return 1') });
    await runtime.decline({ runId });
    const report = (await store.get(runId)).report;
    fail = true;
    await expect(runtime.remove({ runId })).rejects.toThrow('removal failed');
    expect((await store.get(runId)).report).toBe(report);
    fail = false;
    await runtime.remove({ runId });
    expect(await store.get(runId)).toBeNull();
  });

  it('returns null for sustained agent save failures without unhandled rejection, retries or stranded capacity', async () => {
    const disk = diskFault();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unhandled = [];
    const onUnhandled = (error) => unhandled.push(error);
    process.on('unhandledRejection', onUnhandled);
    const agents = fakeAgentSessions();
    const { runtime, act, store } = await setup(agents, { storeFs: disk.fs, maxConcurrentAgents: 1 });
    const { runId } = await act('workflow.run', { script: script("return parallel([1, 2, 3, 4, 5, 6].map(n => () => agent('work ' + n)))") });
    // Let the admission commit, then fail every checkpoint for all six calls and the terminal save.
    disk.beforeRename = async (snapshot) => { if (snapshot.agents.length) throw new Error('disk unavailable'); };
    try {
      await runtime.approve({ runId });
      await waitFor(() => warn.mock.calls.some((call) => call.join(' ').includes('completion report withheld')), 1_000);
      await store.flush();
      await new Promise((resolve) => setImmediate(resolve));
      expect(await store.get(runId)).toMatchObject({ state: 'completed', result: [null, null, null, null, null, null], agentsStarted: 0 });
      expect(agents.started).toEqual([]);
      expect(agents.interrupted).toEqual([]);
      expect(agents.reports).toEqual([]);
      expect(unhandled).toEqual([]);
      expect(disk.writes).toHaveLength(15);
      await expect(runtime.stop({ runId })).rejects.toThrow('not running');
      await runtime.deliverPending();
      expect(disk.writes).toHaveLength(15);
      disk.beforeRename = async () => {};
      const next = await act('workflow.run', { script: script("return agent('later')") });
      await runtime.approve({ runId: next.runId });
      await waitFor(() => agents.reports.length === 1);
      expect(agents.started).toEqual(['later']);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('isolates failed recovery of one stale run and delivers the other durable recovery', async () => {
    const disk = diskFault();
    const agents = fakeAgentSessions();
    const { act, store, dataDir } = await setup(agents, { storeFs: disk.fs });
    const first = await act('workflow.run', { script: script('return 1') });
    const second = await act('workflow.run', { script: script('return 2') });
    for (const { runId } of [first, second]) {
      const run = await store.get(runId);
      run.state = 'running';
      await store.save(run);
    }
    const recoveringStore = createWorkflowRunStore({ fsPromises: disk.fs, path, dataDir });
    disk.beforeRename = async (snapshot) => { if (snapshot.id === first.runId) throw new Error('one broken file'); };
    const posted = [];
    const runtime = createWorkflowRuntime({ store: recoveringStore, agentSessions: agents, postSynthetic: async (_, body) => posted.push(body.metadata.runId), fsPromises: fs, path });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(runtime.start()).resolves.toBeUndefined();
    await runtime.resumeInterrupted();
    await waitFor(() => posted.length === 1);
    expect(posted).toEqual([second.runId]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`could not resume run ${first.runId}`), expect.anything());
    expect(await reload(dataDir).get(first.runId)).toMatchObject({ state: 'running' });
    await waitFor(async () => (await reload(dataDir).get(second.runId))?.report?.delivered);
    expect(await reload(dataDir).get(second.runId)).toMatchObject({ state: 'completed', result: 2 });
    expect(agents.started).toEqual([]);
  });
});

describe('workflow runtime', () => {
  it('waits for approval, runs the agents and reports into the session', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, finished, events } = await setup(agents);
    const proposed = await act('workflow.run', { script: script("phase('Work')\nreturn pipeline(args.items, (item) => agent('check ' + item))"), args: { items: ['a', 'b'] } });
    expect(proposed).toMatchObject({ state: 'awaiting-approval', name: 'test-flow', phases: ['Work'] });
    expect(agents.started).toEqual([]);

    await runtime.approve({ runId: proposed.runId });
    const status = await finished(proposed.runId);

    expect(status.state).toBe('completed');
    expect(status.agents.map((agent) => [agent.label, agent.phase, agent.state])).toEqual([['check a', 'Work', 'completed'], ['check b', 'Work', 'completed']]);
    const [report] = agents.reports;
    expect(report.sessionId).toBe('ses_parent');
    expect(report.body).toMatchObject({ resume: true, delivery: 'steer', metadata: { source: 'openchamber-workflow', runId: proposed.runId, state: 'completed' } });
    expect(report.body.text).toContain('done: check a');
    expect(events.some((event) => event.type === 'openchamber:workflow-run' && event.properties.run.state === 'completed')).toBe(true);
    expect(await act('workflow.result', { runId: proposed.runId, agent: status.agents[1].sessionId })).toMatchObject({ agent: { result: 'done: check b' } });
    // The panel's numbers and its detail reads.
    expect(status.agents[0]).toMatchObject({ model: 'openai/gpt-6-luna', usage: { cost: 0.01, input: 100 } });
    expect(await runtime.detail({ runId: proposed.runId })).toMatchObject({ script: expect.stringContaining('pipeline(args.items'), args: { items: ['a', 'b'] }, result: ['done: check a', 'done: check b'] });
    expect(await runtime.agentDetail({ runId: proposed.runId, key: status.agents[1].key })).toMatchObject({ prompt: 'check b', result: 'done: check b' });
  });

  it('starts a run at once while the settings allow it, and the user can still stop it', async () => {
    let allowed = false;
    const agents = fakeAgentSessions({ hang: ['hold'] });
    const { runtime, act, finished, events } = await setup(agents, { startsWithoutApproval: async () => allowed });
    const waiting = await act('workflow.run', { script: script("return agent('one')") });
    expect(waiting.state).toBe('awaiting-approval');
    expect(agents.started).toEqual([]);

    allowed = true;
    const started = await act('workflow.run', { script: script("return agent('one')") });
    expect(started).toMatchObject({ state: 'running', note: expect.stringContaining('started without waiting for approval') });
    expect((await finished(started.runId)).state).toBe('completed');
    expect(agents.started).toEqual(['one']);
    expect(events.filter((event) => event.properties.run?.id === started.runId).map((event) => event.properties.run.state)).not.toContain('awaiting-approval');
    expect((await runtime.detail({ runId: started.runId })).logs[0].message).toContain('Started without approval');
    await expect(runtime.approve({ runId: started.runId })).rejects.toMatchObject({ statusCode: 409 });

    const held = await act('workflow.run', { script: script("return agent('hold')") });
    await waitFor(() => agents.started.includes('hold'));
    await runtime.stop({ runId: held.runId });
    expect((await finished(held.runId)).state).toBe('stopped');
    expect((await act('workflow.status', { runId: waiting.runId })).state).toBe('awaiting-approval');
  });

  it('publishes no run when the first save of a run started without approval fails', async () => {
    const disk = diskFault();
    disk.beforeRename = async () => { throw new Error('disk unavailable'); };
    const agents = fakeAgentSessions();
    const { act, store, events } = await setup(agents, { storeFs: disk.fs, startsWithoutApproval: async () => true });
    await expect(act('workflow.run', { script: script("return agent('one')") })).rejects.toThrow('Could not save workflow run');
    expect(await store.list()).toEqual([]);
    expect(events).toEqual([]);
    expect(agents.started).toEqual([]);
  });

  it('keeps at most the concurrency limit of agents working', async () => {
    // The first agent holds its turn until the second starts, so a loaded machine
    // cannot finish it early and leave only one working.
    let secondStarted;
    const overlap = new Promise((resolve) => { secondStarted = resolve; });
    const agents = fakeAgentSessions({
      duringTurn: async () => {
        if (agents.started.length >= 2) secondStarted();
        await overlap;
      },
    });
    const { runtime, act, finished } = await setup(agents, { maxConcurrentAgents: 2 });
    const { runId } = await act('workflow.run', { script: script("return parallel([1, 2, 3, 4, 5].map((n) => () => agent('n' + n)))") });
    await runtime.approve({ runId });
    await finished(runId);
    expect(agents.started).toHaveLength(5);
    expect(agents.maxRunning).toBe(2);
  });

  it('asks again in the same session until the answer matches the schema', async () => {
    const agents = fakeAgentSessions({ answer: () => 'not json' });
    const { runtime, act, finished } = await setup(agents);
    const schema = "{ type: 'object', required: ['files'], properties: { files: { type: 'array' } } }";
    const { runId } = await act('workflow.run', { script: script(`return agent('list files', { schema: ${schema} })`) });
    await runtime.approve({ runId });
    const status = await finished(runId);
    expect(agents.started[0]).toContain('openchamber_workflow_answer');
    expect(agents.allowed[0]).toEqual(['openchamber_workflow_answer']);
    expect(agents.followUps).toEqual(['No accepted answer yet: the answer is not JSON. Hand it over with the openchamber_workflow_answer tool, or end your turn with only the JSON value.']);
    expect(await act('workflow.result', { runId })).toMatchObject({ result: { files: ['a.ts'] } });
    expect(status.state).toBe('completed');
  });

  it('takes the answer the tool accepted over the final text, and refuses one that does not match', async () => {
    let runtimeRef = null;
    const replies = [];
    const agents = fakeAgentSessions({
      answer: () => 'Done, see the tool call.',
      duringTurn: async (sessionId) => {
        const submit = (value) => runtimeRef.executeAction('workflow.answer', { answer: value }, { sessionId, directory: '/repo' }).then(
          (data) => replies.push(data),
          (error) => replies.push(error.message),
        );
        await submit('{"files":"a.ts"}');
        await submit('{"files":["b.ts"]}');
      },
    });
    const { runtime, act, finished } = await setup(agents);
    runtimeRef = runtime;
    const schema = "{ type: 'object', required: ['files'], properties: { files: { type: 'array' } } }";
    const { runId } = await act('workflow.run', { script: script(`return agent('list files', { schema: ${schema} })`) });
    await runtime.approve({ runId });
    expect((await finished(runId)).state).toBe('completed');
    expect(replies[0]).toContain('does not match the schema');
    expect(replies[1]).toMatchObject({ accepted: true });
    expect(agents.followUps).toEqual([]);
    expect(await act('workflow.result', { runId })).toMatchObject({ result: { files: ['b.ts'] } });
  });

  it('keeps an accepted answer when the turn then ends in an error, and takes "42" as a string where a string is wanted', async () => {
    let runtimeRef = null;
    const replies = [];
    const agents = fakeAgentSessions({
      answer: () => null,
      duringTurn: async (sessionId) => {
        replies.push(await runtimeRef.executeAction('workflow.answer', { answer: '42' }, { sessionId, directory: '/repo' }));
      },
    });
    const { runtime, act, finished } = await setup(agents);
    runtimeRef = runtime;
    const { runId } = await act('workflow.run', { script: script("return agent('pick a number', { schema: { type: 'string' } })") });
    await runtime.approve({ runId });
    expect((await finished(runId)).state).toBe('completed');
    expect(replies[0]).toMatchObject({ accepted: true });
    expect(await act('workflow.result', { runId })).toMatchObject({ result: '42' });
  });

  it('counts an agent against the limit only once it starts, and moves the run to the phase its agent names', async () => {
    const agents = fakeAgentSessions({ hang: ['slow'] });
    const { runtime, act, finished, store } = await setup(agents, { maxConcurrentAgents: 1 });
    const body = "return parallel([() => agent('slow', { phase: 'Verify' }), () => agent('b'), () => agent('c')])";
    const { runId } = await act('workflow.run', { script: script(body) });
    await runtime.approve({ runId });
    await waitFor(async () => (await act('workflow.status', { runId })).agents.some((agent) => agent.state === 'running'));
    const running = await act('workflow.status', { runId });
    expect(running.currentPhase).toBe('Verify');
    expect(running.phases).toEqual(['Work', 'Verify']);

    await runtime.stop({ runId });
    await finished(runId);
    // b and c were still waiting for a slot.
    expect((await store.get(runId)).agentsStarted).toBe(1);
  });

  it('keeps the local start charged when stopped while making its session', async () => {
    const agents = fakeAgentSessions();
    const entered = deferred();
    agents.start = async ({ signal }) => {
      entered.resolve();
      await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new WorkflowAgentStopped()), { once: true }));
    };
    const { runtime, act, finished, store } = await setup(agents);
    const { runId } = await act('workflow.run', { script: script("return agent('local')") });
    await runtime.approve({ runId });
    await entered.promise;
    const running = await store.get(runId);
    expect(running).toMatchObject({ agentsStarted: 1, agents: [{ state: 'running' }] });
    expect(running.agents[0].sessionId).toBeUndefined();
    await runtime.stop({ runId });
    await finished(runId);
    expect(await store.get(runId)).toMatchObject({ agentsStarted: 1, agents: [{ state: 'stopped' }] });
    expect(agents.interrupted).toEqual([]);
  });

  it('deletes a finished run and announces it, and refuses one that is still waiting', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, finished, store, events } = await setup(agents);
    const waiting = await act('workflow.run', { script: script("return agent('x')") });
    await expect(runtime.remove({ runId: waiting.runId })).rejects.toThrow('Stop or decline');

    const { runId } = await act('workflow.run', { script: script("return agent('y')") });
    await runtime.approve({ runId });
    await finished(runId);
    await expect(runtime.remove({ runId })).resolves.toEqual({ runId, removed: true });
    expect(await store.get(runId)).toBeNull();
    expect(events.at(-1)).toEqual({ type: 'openchamber:workflow-run-removed', properties: { runId, parentSessionId: 'ses_parent' } });
    expect((await runtime.list({ sessionId: 'ses_parent' })).map((run) => run.id)).toEqual([waiting.runId]);
  });

  it('announces retention removals to the session that owned the run', async () => {
    const { runtime, act, events, dataDir } = await setup(fakeAgentSessions(), { finishedPerWorkflow: 1 });
    const input = { script: script('return 1') };
    const older = await act('workflow.run', input);
    await runtime.decline(older);
    const newer = await runtime.executeAction('workflow.run', input, { sessionId: 'ses_other', directory: dataDir });
    await runtime.decline(newer);

    expect(await runtime.list({ sessionId: 'ses_parent' })).toEqual([]);
    expect((await runtime.list({ sessionId: 'ses_other' })).map(({ id }) => id)).toEqual([newer.runId]);
    expect(events.filter((event) => event.type === 'openchamber:workflow-run-removed')).toEqual([
      { type: 'openchamber:workflow-run-removed', properties: { runId: older.runId, parentSessionId: 'ses_parent' } },
    ]);
  });

  it('takes an answer as a JSON object, and as { value } for a schema that is not an object', async () => {
    let runtimeRef = null;
    const agents = fakeAgentSessions({
      answer: () => 'done',
      duringTurn: async (sessionId, text) => {
        const answer = text.includes('pick') ? { value: 'blue' } : { files: ['a.ts'] };
        await runtimeRef.executeAction('workflow.answer', { answer }, { sessionId, directory: '/repo' });
      },
    });
    const { runtime, act, finished } = await setup(agents);
    runtimeRef = runtime;
    const body = "return parallel([() => agent('pick a color', { schema: { type: 'string' } }), () => agent('list files', { schema: { type: 'object', required: ['files'] } })])";
    const { runId } = await act('workflow.run', { script: script(body) });
    await runtime.approve({ runId });
    expect((await finished(runId)).state).toBe('completed');
    expect(agents.started[0]).toContain('pass { "value": <your value> }');
    expect(await act('workflow.result', { runId })).toMatchObject({ result: ['blue', { files: ['a.ts'] }] });
  });

  it('keeps a run deleted while its report was still on its way', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const agents = fakeAgentSessions();
    let release = () => {};
    const held = new Promise((resolve) => { release = resolve; });
    let reportSent = false;
    const { runtime, act, store } = await setup(agents, { postSynthetic: () => { reportSent = true; return held; } });
    const { runId } = await act('workflow.run', { script: script("return agent('x')") });
    await runtime.approve({ runId });
    // The run reads as completed while it is still settling; the report goes out after.
    await waitFor(() => reportSent);
    expect(runtime.hasRunnableWork(() => false)).toBe(true);

    await runtime.remove({ runId });
    release();
    await vi.advanceTimersByTimeAsync(20);
    await store.flush();
    expect(await store.get(runId)).toBeNull();
  });

  it('deletes a run in the moment its end is saved but its execution is still winding down', async () => {
    // The end state becomes observable before the execution leaves the
    // runtime's active set: that happens only once the end save resolves.
    // A delete in that overlap used to be refused as if the run were still
    // going. The gated save holds the run in exactly that moment.
    const agents = fakeAgentSessions();
    const { runtime, act, store } = await setup(agents);
    const originalSave = store.save;
    let releaseSave = () => {};
    const gate = new Promise((resolve) => { releaseSave = resolve; });
    store.save = (run) => {
      const saved = originalSave(run);
      return run.state === 'completed' ? gate.then(() => saved) : saved;
    };
    const { runId } = await act('workflow.run', { script: script("return agent('x')") });
    await runtime.approve({ runId });
    await waitFor(async () => (await act('workflow.status', { runId })).state === 'completed');

    await runtime.remove({ runId });
    releaseSave();
    await store.flush();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await store.get(runId)).toBeNull();
    // The report never went out and must not wake the session afterwards.
    expect(agents.reports.some((report) => report.body.metadata.runId === runId)).toBe(false);
  });

  it('refuses to delete a run that is still working', async () => {
    const agents = fakeAgentSessions({ hang: ['slow'] });
    const { runtime, act, finished } = await setup(agents);
    const { runId } = await act('workflow.run', { script: script("return agent('slow 1')") });
    await runtime.approve({ runId });
    await waitFor(async () => (await act('workflow.status', { runId })).agents.some((agent) => agent.state === 'running' && agent.sessionId));

    await expect(runtime.remove({ runId })).rejects.toThrow('Stop or decline the run before deleting it');
    await runtime.stop({ runId });
    await finished(runId);
  });

  it('takes an answer accepted during a correction even when that turn ends in an error', async () => {
    let runtimeRef = null;
    const agents = fakeAgentSessions({ answer: () => 'not json' });
    agents.followUp = async ({ sessionId }) => {
      await runtimeRef.executeAction('workflow.answer', { answer: { files: ['a.ts'] } }, { sessionId, directory: '/repo' });
      return { state: 'error', text: '', errorMessage: 'provider dropped the stream' };
    };
    const { runtime, act, finished } = await setup(agents);
    runtimeRef = runtime;
    const { runId } = await act('workflow.run', { script: script("return agent('list files', { schema: { type: 'object', required: ['files'] } })") });
    await runtime.approve({ runId });
    expect((await finished(runId)).state).toBe('completed');
    expect(await act('workflow.result', { runId })).toMatchObject({ result: { files: ['a.ts'] } });
  });

  it('runs a triggered workflow without any session: agents start on their own, the result stays on the run', async () => {
    const agents = fakeAgentSessions();
    const created = [];
    agents.createSession = async (input) => { created.push(input); return 'ses_unexpected'; };
    const ended = [];
    const { runtime, dataDir } = await setup(agents, { onTriggeredRunEnded: (key) => ended.push(key) });
    const { runId } = await runtime.startTriggered({
      directory: dataDir,
      script: script("return agent('check ' + args.trigger.kind)"),
      args: { trigger: { kind: 'cron', scheduledFor: '2026-12-03T09:00:00.000Z' } },
      trigger: { key: 'nightly', index: 0, kind: 'cron' },
      note: 'Started on its schedule',
    });
    // The working state can read as completed before the terminal save and callback.
    await waitFor(() => ended.length > 0);
    const run = await reload(dataDir).get(runId);
    expect(created).toEqual([]);
    expect(agents.calls[0]).toMatchObject({ parentSessionId: null });
    expect(run).toMatchObject({ state: 'completed', parentSessionId: null, result: 'done: check cron', trigger: { key: 'nightly' } });
    expect(run.report).toBeUndefined();
    expect(agents.reports).toEqual([]);
    await waitFor(() => ended.length > 0);
    expect(ended).toEqual(['nightly']);
    expect(await runtime.openTriggeredRuns('nightly')).toBe(0);
  });

  it("runs a saved workflow at once in the given session, or in a new one, and lists a directory's runs", async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, dataDir } = await setup(agents);
    await act('workflow.save', { script: script("return agent('x')") });
    expect(await runtime.listSaved({ directory: dataDir })).toEqual({ workflows: [{ name: 'test-flow', description: 'A test', phases: ['Work'], args: null, triggers: [], concurrency: 1 }] });

    const here = await runtime.startSaved({ directory: dataDir, sessionId: 'ses_parent', name: 'test-flow' });
    const fresh = await runtime.startSaved({ directory: dataDir, sessionId: null, name: 'test-flow' });
    expect(here.sessionId).toBe('ses_parent');
    expect(fresh.sessionId).toBe('ses_new_test-flow');
    // OpenCode reports Windows folders with backslashes; the app asks with forward slashes.
    await runtime.startSaved({ directory: dataDir.replaceAll('/', '\\'), scriptDirectory: dataDir, sessionId: 'ses_windows', name: 'test-flow' });
    await waitFor(() => agents.reports.length === 3);
    const runs = await runtime.listByDirectory({ directories: [`${dataDir.replaceAll('\\', '/')}/`, '/elsewhere'] });
    expect(runs.map((run) => [run.parentSessionId, run.state]).sort()).toEqual([['ses_new_test-flow', 'completed'], ['ses_parent', 'completed'], ['ses_windows', 'completed']]);
    // Started by the user's click, yet the session's own run: its report wakes it.
    expect(agents.reports.every((report) => report.body.resume === true)).toBe(true);
  });

  it("checks a saved workflow's declared args, fills their defaults, and runs it again from the current file", async () => {
    const agents = fakeAgentSessions();
    const { runtime, store, act, dataDir } = await setup(agents);
    const declared = (body) => `export const meta = { name: 'test-flow', description: 'A test', phases: ['Work'], args: { prs: { type: 'array', items: 'number', required: true }, dryRun: { type: 'boolean', default: false } } }\n${body}`;
    await act('workflow.save', { script: declared("return agent('prs ' + args.prs.join(',') + ' dry ' + args.dryRun)") });
    const start = (args) => runtime.startSaved({ directory: dataDir, sessionId: 'ses_parent', name: 'test-flow', args });
    await expect(start(undefined)).rejects.toThrow('args.prs is required');
    await expect(start({ prs: ['7931'] })).rejects.toThrow('args.prs must be a list of number values');
    await expect(start({ prs: [1], extra: true })).rejects.toThrow('args.extra is not declared in meta.args');

    const first = await start({ prs: [7931, 8008] });
    await waitFor(() => agents.reports.length === 1);
    expect(await store.get(first.runId)).toMatchObject({ savedName: 'test-flow', args: { prs: [7931, 8008], dryRun: false }, result: 'done: prs 7931,8008 dry false' });
    expect((await runtime.detail({ runId: first.runId })).saved).toEqual({ name: 'test-flow', path: path.join('.openchamber', 'workflows', 'test-flow.js'), status: 'same' });

    await act('workflow.save', { script: declared("return agent('v2 ' + args.prs.join(','))"), overwrite: true });
    expect((await runtime.detail({ runId: first.runId })).saved.status).toBe('changed');
    const again = await runtime.rerun({ runId: first.runId });
    expect(again.sessionId).toBe('ses_parent');
    await waitFor(() => agents.reports.length === 2);
    expect(await store.get(again.runId)).toMatchObject({ savedName: 'test-flow', args: { prs: [7931, 8008], dryRun: false }, result: 'done: v2 7931,8008' });

    const changed = await runtime.rerun({ runId: first.runId, args: { prs: [1] } });
    await waitFor(() => agents.reports.length === 3);
    expect((await store.get(changed.runId)).result).toBe('done: v2 1');
    await expect(runtime.rerun({ runId: first.runId, args: { prs: 'all' } })).rejects.toThrow('args.prs must be a list');
  });

  it('runs a script that was never saved again with its own args, and a triggered run again without a session', async () => {
    const agents = fakeAgentSessions();
    const { runtime, store, act, dataDir } = await setup(agents);
    const proposed = await act('workflow.run', { script: script("return agent('x ' + args.x)"), args: { x: 1 } });
    await expect(runtime.rerun({ runId: proposed.runId })).rejects.toThrow('stop it before running it again');
    await runtime.approve({ runId: proposed.runId });
    await waitFor(() => agents.reports.length === 1);
    expect((await runtime.detail({ runId: proposed.runId })).saved).toBeNull();
    const again = await runtime.rerun({ runId: proposed.runId });
    await waitFor(() => agents.reports.length === 2);
    expect(await store.get(again.runId)).toMatchObject({ parentSessionId: 'ses_parent', result: 'done: x 1' });
    await act('workflow.save', { script: script("return agent('saved file')") });
    const inline = await runtime.rerun({ runId: again.runId });
    await waitFor(() => agents.reports.length === 3);
    expect((await store.get(inline.runId)).result).toBe('done: x 1');

    const { runId } = await runtime.startTriggered({
      directory: dataDir,
      script: script("return agent('hook ' + args.trigger.event)"),
      args: { trigger: { kind: 'webhook', event: 'pull_request' } },
      trigger: { key: 'hook', index: 0, kind: 'webhook' },
      note: 'Started by a github webhook',
      savedName: 'hook-flow',
      readOnly: true,
    });
    await waitFor(async () => (await store.get(runId))?.state === 'completed');
    const rerun = await runtime.rerun({ runId });
    expect(rerun.sessionId).toBeNull();
    const second = await waitFor(async () => {
      const current = await store.get(rerun.runId);
      return current?.state === 'completed' ? current : null;
    });
    expect(second).toMatchObject({ parentSessionId: null, readOnly: true, result: 'done: hook pull_request' });
    expect(second.trigger).toBeUndefined();
    const third = await runtime.rerun({ runId: rerun.runId, args: { ignored: true } });
    const replayed = await waitFor(async () => {
      const current = await store.get(third.runId);
      return current?.state === 'completed' ? current : null;
    });
    expect(replayed).toMatchObject({ fromTrigger: true, readOnly: true, result: 'done: hook pull_request', args: { ignored: true, trigger: { kind: 'webhook', event: 'pull_request' } } });
  });

  it('refuses the answer tool to a session that is not a workflow agent asked for one', async () => {
    const agents = fakeAgentSessions();
    const { runtime } = await setup(agents);
    await expect(runtime.executeAction('workflow.answer', { answer: '{}' }, { sessionId: 'ses_other', directory: '/repo' }))
      .rejects.toThrow('only for a workflow agent');
  });

  it('resumes a failed run and reuses the agents that completed', async () => {
    const agents = fakeAgentSessions({ answer: (prompt, attempt) => (prompt === 'two' && attempt === 1 ? null : `done: ${prompt}`) });
    const { runtime, act, finished } = await setup(agents);
    const body = "const one = await agent('one')\nconst two = await agent('two')\nif (two === null) throw new Error('two failed')\nreturn [one, two]";
    const { runId } = await act('workflow.run', { script: script(body) });
    await runtime.approve({ runId });
    expect((await finished(runId)).state).toBe('failed');
    expect(agents.reports[0].body.text).toContain('two failed');

    await act('workflow.resume', { runId });
    await waitFor(() => agents.reports.length === 2);
    const status = await act('workflow.status', { runId });
    expect(status.state).toBe('completed');
    expect(agents.started).toEqual(['one', 'two', 'two']);
    expect(status.agents.map((agent) => [agent.label, Boolean(agent.replayed)])).toEqual([['one', true], ['two', false]]);
  });

  it('forks a named agent once it completed, and fails the run on a bad name, an unknown forkFrom or a duplicate id', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, finished } = await setup(agents);
    const body = "await agent('explore', { id: 'a' })\nreturn parallel([() => agent('branch one', { forkFrom: 'a' }), () => agent('branch two', { forkFrom: 'a', label: 'B2' })])";
    const { runId } = await act('workflow.run', { script: script(body) });
    await runtime.approve({ runId });
    const status = await finished(runId);
    expect(status.state).toBe('completed');
    // The explore call made its own session; both branches fork its id.
    expect(agents.calls[0].forkFromSessionId).toBeNull();
    const sourceId = status.agents[0].sessionId;
    expect(agents.calls[1].forkFromSessionId).toBe(sourceId);
    expect(agents.calls[2].forkFromSessionId).toBe(sourceId);
    expect(await act('workflow.result', { runId })).toMatchObject({ result: ['done: branch one', 'done: branch two'] });

    for (const [name, scriptBody, message] of [
      ['bad id', "return agent('x', { id: 5 })", 'id must be a non-empty string'],
      ['long forkFrom', `return agent('x', { forkFrom: '${'n'.repeat(121)}' })`, 'forkFrom must be a non-empty string'],
      ['unknown forkFrom', "return agent('x', { forkFrom: 'nope' })", 'forkFrom "nope" must name a successfully completed agent'],
      ['unfinished forkFrom', "return parallel([() => agent('hold source', { id: 'a' }), () => agent('b', { forkFrom: 'a' })])", 'forkFrom "a" must name a successfully completed agent'],
      ['duplicate id', "await agent('a', { id: 'a' })\nreturn agent('b', { id: 'a' })", 'Duplicate agent id "a"'],
      ['a failed source', "await agent('gone', { id: 'dead' })\nreturn agent('b', { forkFrom: 'dead' })", 'forkFrom "dead" must name a successfully completed agent'],
    ]) {
      const agents2 = fakeAgentSessions({ hang: ['hold source'], answer: (prompt) => (prompt === 'gone' ? null : `done: ${prompt}`) });
      const failed = await setup(agents2);
      const proposed = await failed.act('workflow.run', { script: script(scriptBody) });
      await failed.runtime.approve({ runId: proposed.runId });
      const ended = await failed.finished(proposed.runId);
      expect(ended.state, name).toBe('failed');
      expect(ended.error, name).toContain(message);
      // The invalid call dispatched no prompt, even if the parallel source started.
      expect(agents2.started.filter((prompt) => prompt === 'b' || prompt === 'x'), name).toEqual([]);
    }
  });

  it('replays a fork call by the session its source ran in, and reforks after resume', async () => {
    const agents = fakeAgentSessions({ answer: (prompt) => (prompt === 'branch' ? null : `done: ${prompt}`) });
    const { runtime, act, finished } = await setup(agents);
    const body = "await agent('explore', { id: 'a' })\nconst branch = await agent('branch', { forkFrom: 'a' })\nif (branch === null) throw new Error('branch failed')\nreturn branch";
    const { runId } = await act('workflow.run', { script: script(body) });
    await runtime.approve({ runId });
    expect((await finished(runId)).state).toBe('failed');
    expect(agents.calls.map((call) => call.forkFromSessionId)).toEqual([null, 'ses_agent1']);

    // Resume: the explore call replays by key (id/forkFrom changed nothing for
    // it), the name table learns its session again, and the branch reforks it.
    agents.start = async ({ text, allowTools, onSession, ...rest }) => {
      const sessionId = `ses_agent${agents.calls.length + 1}`;
      agents.calls.push({ text, allowTools, ...rest });
      agents.started.push(text);
      await onSession(sessionId);
      return { sessionId, outcome: { state: 'completed', text: `done: ${text}`, errorMessage: '' } };
    };
    await act('workflow.resume', { runId });
    const status = await finished(runId);
    expect(status.state).toBe('completed');
    expect(agents.calls).toHaveLength(3);
    expect(agents.calls[2].forkFromSessionId).toBe('ses_agent1');
    expect(status.agents.map((agent) => [agent.label, Boolean(agent.replayed)])).toEqual([['explore', true], ['branch', false]]);
  });

  it('runs a named source again on resume when OpenCode confirms its session is gone', async () => {
    let branchFails = true;
    const agents = fakeAgentSessions({ answer: (prompt) => (prompt === 'branch' && branchFails ? null : `done: ${prompt}`) });
    const { runtime, act, finished } = await setup(agents);
    const body = "await agent('explore', { id: 'a' })\nconst branch = await agent('branch', { forkFrom: 'a' })\nif (branch === null) throw new Error('branch failed')\nreturn branch";
    const { runId } = await act('workflow.run', { script: script(body) });
    await runtime.approve({ runId });
    expect((await finished(runId)).state).toBe('failed');

    // The source session was deleted in OpenCode: replaying its answer would
    // hand the branch a session it cannot fork, on this and every resume.
    agents.gone.add('ses_agent1');
    branchFails = false;
    await act('workflow.resume', { runId });
    const status = await finished(runId);
    expect(status.state).toBe('completed');
    expect(agents.calls.map((call) => [call.text, call.forkFromSessionId])).toEqual([
      ['explore', null], ['branch', 'ses_agent1'], ['explore', null], ['branch', 'ses_agent3'],
    ]);
    expect(status.agents.map((agent) => [agent.label, Boolean(agent.replayed)])).toEqual([['explore', false], ['branch', false]]);
  });

  it('counts the agent limit across attempts, not per attempt', async () => {
    const agents = fakeAgentSessions({ answer: () => null });
    const { runtime, act, finished } = await setup(agents, { maxAgentsPerRun: 3 });
    const body = "const answers = await parallel([() => agent('a'), () => agent('b')])\nif (answers.includes(null)) throw new Error('an agent failed')\nreturn answers";
    const { runId } = await act('workflow.run', { script: script(body) });
    await runtime.approve({ runId });
    expect((await finished(runId)).state).toBe('failed');

    await act('workflow.resume', { runId });
    await waitFor(() => agents.reports.length === 2);
    // Two in the first attempt, one more in the second, then the limit refuses.
    expect(agents.started).toHaveLength(3);
    expect((await act('workflow.status', { runId })).logs.some((line) => line.message.includes('across its attempts'))).toBe(true);
  });

  it('stops a run: running agents are interrupted and the report does not wake the session', async () => {
    const agents = fakeAgentSessions({ hang: ['slow'] });
    const { runtime, act, finished } = await setup(agents);
    const { runId } = await act('workflow.run', { script: script("return parallel([() => agent('slow 1'), () => agent('slow 2')])") });
    await runtime.approve({ runId });
    // Working means in a session: an agent is saved as running just before its session exists.
    await waitFor(async () => (await act('workflow.status', { runId })).agents.filter((agent) => agent.state === 'running' && agent.sessionId).length === 2);

    await runtime.stop({ runId });
    const status = await finished(runId);

    expect(status.state).toBe('stopped');
    expect(status.agents.map((agent) => agent.state)).toEqual(['stopped', 'stopped']);
    expect(agents.interrupted.sort()).toEqual(['ses_agent1', 'ses_agent2']);
    expect(agents.reports[0].body.resume).toBe(false);
  });

  it('honours a stop that arrives right after the approval', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const agents = fakeAgentSessions();
    const { runtime, act, finished } = await setup(agents);
    const { runId } = await act('workflow.run', { script: script("return agent('x')") });
    await runtime.approve({ runId });
    await runtime.stop({ runId });
    expect((await finished(runId)).state).toBe('stopped');
  });

  it('names the failed agents by error and resumes a completed run that has them', async () => {
    const agents = fakeAgentSessions({ answer: (prompt, attempt) => (prompt.startsWith('bad') && attempt === 1 ? null : `done: ${prompt}`) });
    const { runtime, act, finished } = await setup(agents);
    const body = "const answers = await parallel(['good', 'bad 1', 'bad 2'].map((name) => () => agent(name)))\nconst summary = await agent('sum ' + answers.filter(Boolean).length)\nreturn { answers, summary }";
    const { runId } = await act('workflow.run', { script: script(body) });
    await runtime.approve({ runId });
    const first = await finished(runId);
    expect(first).toMatchObject({ state: 'completed', resumable: true });
    const sessionOf = (label) => first.agents.find((agent) => agent.label === label).sessionId;
    const text = agents.reports[0].body.text;
    expect(text).toContain(`- agent failed: "bad 1" (${sessionOf('bad 1')}), "bad 2" (${sessionOf('bad 2')})`);
    expect(text).toContain('workflow.resume');

    await act('workflow.resume', { runId });
    await waitFor(() => agents.reports.length === 2);
    expect(agents.started.filter((prompt) => prompt === 'good')).toHaveLength(1);
    expect(agents.started.slice(4).sort()).toEqual(['bad 1', 'bad 2', 'sum 3']);
    expect(await act('workflow.result', { runId })).toMatchObject({ result: { answers: ['done: good', 'done: bad 1', 'done: bad 2'], summary: 'done: sum 3' } });
    expect(agents.reports[1].body.text).not.toContain('Failed agents');
    expect(await act('workflow.status', { runId })).toMatchObject({ state: 'completed', resumable: false });
  });

  it('keeps the failure list short when many agents fail', async () => {
    const agents = fakeAgentSessions({ answer: () => null });
    const { runtime, act, finished } = await setup(agents);
    const { runId } = await act('workflow.run', { script: script("return parallel(Array.from({ length: 13 }, (_, i) => () => agent('job ' + i)))") });
    await runtime.approve({ runId });
    await finished(runId);
    const lines = agents.reports[0].body.text.split('\n').filter((line) => line.startsWith('- '));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/ and 3 more$/);
  });

  it('refuses to resume a completed run without failed agents', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, finished } = await setup(agents);
    const { runId } = await act('workflow.run', { script: script("return agent('x')") });
    await runtime.approve({ runId });
    await finished(runId);
    await expect(act('workflow.resume', { runId })).rejects.toThrow(/only a failed or stopped run, or a completed one with failed agents, resumes/);
  });

  it('keeps answers an attempt did not reach for the next attempt', async () => {
    // Attempt 1: A fails, B and C complete, the script then fails on A.
    // Attempt 2: A answers "stop" and the script fails before asking B or C,
    // whose answers must still be there for the attempt after it.
    const agents = fakeAgentSessions({ answer: (prompt, attempt) => (prompt === 'A' ? (attempt === 1 ? null : 'stop') : `done: ${prompt}`) });
    const { runtime, act } = await setup(agents);
    const body = "const a = await agent('A')\nif (a === 'stop') throw new Error('early')\nconst b = await agent('B')\nconst c = await agent('C')\nif (a === null) throw new Error('A failed')\nreturn [a, b, c]";
    const { runId } = await act('workflow.run', { script: script(body) });
    await runtime.approve({ runId });
    await waitFor(() => agents.reports.length === 1);
    await act('workflow.resume', { runId });
    await waitFor(() => agents.reports.length === 2);

    const status = await act('workflow.status', { runId });
    expect(status).toMatchObject({ state: 'failed', error: "early (line 3, column 25)\n3 | if (a === 'stop') throw new Error('early')" });
    expect(status.agents.filter((agent) => agent.state === 'completed').map((agent) => agent.label).sort()).toEqual(['A', 'B', 'C']);
  });

  it('records a decline without waking the session', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act } = await setup(agents);
    const { runId } = await act('workflow.run', { script: script("return agent('x')") });
    await runtime.decline({ runId });
    expect(agents.started).toEqual([]);
    expect(agents.reports[0].body).toMatchObject({ resume: false, metadata: { state: 'declined' } });
    await expect(runtime.approve({ runId })).rejects.toThrow(/declined, not waiting/);
  });

  it('refuses a bad script before anything runs, and another session reading a run', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act } = await setup(agents);
    await expect(act('workflow.run', { script: 'return 1' })).rejects.toThrow(/must start with export const meta/);
    const { runId } = await act('workflow.run', { script: script("return agent('x')") });
    await expect(runtime.executeAction('workflow.status', { runId }, { sessionId: 'ses_other', directory: '/tmp' })).rejects.toThrow(/belongs to another session/);
  });

  it('saves a workflow and runs it by name', async () => {
    const agents = fakeAgentSessions();
    const { act, dataDir } = await setup(agents);
    const saved = await act('workflow.save', { script: script("return agent('x')") });
    expect(saved.path).toBe(path.join(dataDir, '.openchamber', 'workflows', 'test-flow.js'));
    await expect(act('workflow.save', { script: script("return agent('x')") })).rejects.toThrow(/exists/);
    expect(await act('workflow.list')).toMatchObject({ workflows: [{ name: 'test-flow', description: 'A test' }] });
    expect(await act('workflow.run', { name: 'test-flow' })).toMatchObject({ state: 'awaiting-approval', name: 'test-flow' });
  });

  it.each([
    ['reused PID', 'old-instance', 'new-instance', true, 'resumed'],
    ['live owner', 'same-instance', 'same-instance', true, 'skipped'],
    ['dead owner', 'old-instance', null, false, 'resumed'],
    ['legacy live owner', undefined, 'new-instance', true, 'skipped'],
    ['legacy dead owner', undefined, null, false, 'resumed'],
    ['unreadable live owner', 'old-instance', null, true, 'skipped'],
  ])('restores a stored run with a %s', async (_, storedStart, liveStart, alive, outcome) => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const agents = fakeAgentSessions();
    const first = await setup(agents);
    const { runId } = await first.act('workflow.run', { script: script('return 1') });
    const run = await first.store.get(runId);
    Object.assign(run, { state: 'running', ownerPid: 123, ownerStartedAt: storedStart });
    await first.store.save(run);
    const store = createWorkflowRunStore({ fsPromises: fs, path, dataDir: first.dataDir });
    const runtime = createWorkflowRuntime({
      store, agentSessions: agents, postSynthetic: async () => {}, fsPromises: fs, path,
      pid: 456, isProcessAlive: () => alive, readProcessStart: async () => liveStart,
    });
    await runtime.start();
    expect(await store.get(runId)).toMatchObject({ state: 'running' });
    await runtime.resumeInterrupted();
    if (outcome === 'skipped') {
      expect(info).toHaveBeenCalledWith(expect.stringContaining(`Skipping run ${runId}`));
      expect(await fs.readFile(path.join(first.dataDir, 'workflow-runs', `${runId}.json`), 'utf8')).toBe(JSON.stringify(run));
    } else {
      await waitFor(async () => (await store.get(runId)).state === 'completed');
      expect(await store.get(runId)).toMatchObject({ result: 1, ownerPid: 456 });
    }
    if (storedStart && alive && !liveStart) expect(warn).toHaveBeenCalled();
    await store.flush();
  });

  it('stops a version 1 run that was running when the server stopped, and refuses to resume it', async () => {
    const agents = fakeAgentSessions();
    const first = await setup(agents);
    const { runId } = await first.act('workflow.run', { script: script("return agent('x')") });
    const run = await first.store.get(runId);
    Object.assign(run, { version: 1, state: 'running', ownerPid: 123 });
    await first.store.save(run);
    const store = createWorkflowRunStore({ fsPromises: fs, path, dataDir: first.dataDir });
    const runtime = createWorkflowRuntime({ store, agentSessions: agents, postSynthetic: async () => {}, fsPromises: fs, path, sleep: async () => {}, isProcessAlive: () => false });
    await runtime.start();
    await runtime.resumeInterrupted();
    expect(await store.get(runId)).toMatchObject({ version: 1, state: 'stopped', error: 'OpenChamber restarted while the workflow ran.' });
    await expect(runtime.resume({ runId })).rejects.toThrow('An earlier version of OpenChamber made this run');
    expect(agents.started).toEqual([]);
    await store.flush();
  });

  it('leaves a run alone when the server running it is still alive', async () => {
    const agents = fakeAgentSessions({ hang: ['slow'] });
    const first = await setup(agents);
    const { runId } = await first.act('workflow.run', { script: script("return agent('slow')") });
    await first.runtime.approve({ runId });
    await waitFor(async () => (await first.act('workflow.status', { runId })).agents.length === 1);
    await first.store.flush();

    // A second OpenChamber over the same data directory, while the first still runs it.
    const store = createWorkflowRunStore({ fsPromises: fs, path, dataDir: first.dataDir });
    expect((await store.get(runId)).ownerStartedAt).toEqual(expect.stringMatching(/^(linux|darwin|win32):.+/));
    const second = createWorkflowRuntime({ store, agentSessions: agents, postSynthetic: async () => {}, fsPromises: fs, path, sleep: async () => {}, pid: process.pid + 1 });
    await second.start();
    await second.resumeInterrupted();
    expect(await second.executeAction('workflow.status', { runId }, { sessionId: 'ses_parent', directory: first.dataDir })).toMatchObject({ state: 'running' });
    expect(agents.started).toEqual(['slow']);

    // A shutdown parks the run: it stays running and its agent keeps working.
    await first.runtime.shutdown();
    expect(await first.act('workflow.status', { runId })).toMatchObject({ state: 'running', agents: [{ state: 'running' }] });
    expect(agents.interrupted).toEqual([]);
    await first.store.flush();
  });

  it.each([
    ['a shutdown that saved its state', true],
    ['a crash that left only the run file', false],
  ])('continues a run after %s and attaches to the agent still at work', async (_case, keepState) => {
    const inTurn = deferred();
    const agents = fakeAgentSessions({ hang: ['slow'], duringTurn: async () => inTurn.resolve() });
    const first = await setup(agents);
    const { runId } = await first.act('workflow.run', { script: script("const done = await agent('slow'); return 'after ' + done") });
    await first.runtime.approve({ runId });
    await inTurn.promise;
    await first.runtime.shutdown();
    const stateFile = path.join(first.dataDir, 'workflow-runs', `${runId}.state`);
    await expect(fs.access(stateFile)).resolves.toBeUndefined();
    if (!keepState) await fs.rm(stateFile);

    const store = createWorkflowRunStore({ fsPromises: fs, path, dataDir: first.dataDir });
    const restarted = createWorkflowRuntime({ store, agentSessions: agents, postSynthetic: async (sessionId, body) => agents.reports.push({ sessionId, body }), fsPromises: fs, path, sleep: async () => {} });
    await restarted.start();
    expect(await store.get(runId)).toMatchObject({ state: 'running' });
    await restarted.resumeInterrupted();
    await waitFor(() => agents.reports.some((report) => report.body.metadata.runId === runId));
    expect(agents.reports.at(-1).body.metadata).toMatchObject({ runId, state: 'completed' });
    expect(agents.attached).toEqual([{ sessionId: 'ses_agent1', afterIdleId: 'idle_before' }]);
    expect(agents.started).toEqual(['slow']);
    expect(await store.get(runId)).toMatchObject({ result: 'after attached: ses_agent1' });
    await expect(fs.access(stateFile)).rejects.toThrow();
    await store.flush();
  });
});

/** With `parkSoon`, a run that waits for an answer is put down after 20 ms instead of a second. */
const questionSetup = async (agents = fakeAgentSessions(), { parkSoon = false } = {}) => {
  if (parkSoon) {
    const delay = shortenTimer(1_000, 20);
    onTestFinished(() => delay.mockRestore());
  }
  const pages = [];
  const context = await setup(agents, { onQuestionChange: (change) => pages.push(change) });
  const parked = (runId) => waitFor(async () => (await context.store.get(runId)).state === 'waiting' && !context.runtime.hasLiveRun());
  return { ...context, pages, parked };
};

const askScript = script(`
  const picked = step('pick', () => 'blue')
  const first = await agent('paint ' + picked)
  const reply = await ask('Ship ' + first + '?', { choices: ['Ship', 'Hold'] })
  if (reply.choice !== 'Ship') return 'held: ' + reply.note
  return agent('ship ' + first + ' ' + reply.note)
`);

describe('durable workflow runs', () => {
  it('can advance through a local handoff with no runnable session for longer than the sleep delay', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const agents = fakeAgentSessions();
    const handoff = deferred();
    let handingOff = false;
    const readUsage = agents.readUsage;
    agents.readUsage = async (input) => {
      if (input.sessionId === 'ses_agent1') {
        handingOff = true;
        await handoff.promise;
      }
      return readUsage(input);
    };
    const { runtime, act, finished } = await setup(agents);
    const { runId } = await act('workflow.run', { script: script(`
      const first = await agent('first')
      const next = step('local work', () => first + ' then second')
      return agent(next)
    `) });
    expect(runtime.hasRunnableWork(() => false)).toBe(false);
    await runtime.approve({ runId });
    await waitFor(() => handingOff);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(agents.started).toEqual(['first']);
    expect(runtime.hasRunnableWork(() => false)).toBe(true);

    handoff.resolve();
    expect(await finished(runId)).toMatchObject({ state: 'completed' });
    await waitFor(() => !runtime.hasRunnableWork(() => true));
    expect(agents.started).toEqual(['first', 'done: first then second']);
  });

  it('parks on a question, shows it as waiting for the user, and finishes once it is answered', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, pages, parked, finished, dataDir } = await questionSetup(agents, { parkSoon: true });
    const { runId } = await act('workflow.run', { script: askScript });
    await runtime.approve({ runId });
    await parked(runId);
    expect(runtime.hasRunnableWork(() => true)).toBe(false);

    const status = await act('workflow.status', { runId });
    expect(status).toMatchObject({
      state: 'waiting',
      steps: [{ name: 'pick', state: 'completed', preview: 'blue' }],
      questions: [{ question: 'Ship done: paint blue?', choices: ['Ship', 'Hold'] }],
    });
    const [question] = status.questions;
    expect(pages).toEqual([{ type: 'waiting', sessionId: 'ses_parent', callId: `workflow:${runId}:${question.key}`, title: 'Ship done: paint blue?', directory: expect.any(String), restored: false }]);
    const stateFile = path.join(dataDir, 'workflow-runs', `${runId}.state`);
    await expect(fs.access(stateFile)).resolves.toBeUndefined();

    await expect(runtime.answer({ runId, key: question.key, choice: 'Maybe' })).rejects.toThrow("one of the question's choices");
    await runtime.answer({ runId, key: question.key, choice: 'Ship', note: 'today' });
    const done = await finished(runId);
    expect(done).toMatchObject({ state: 'completed', questions: [{ answer: { choice: 'Ship', note: 'today' } }] });
    expect((await runtime.detail({ runId })).result).toBe('done: ship done: paint blue today');
    expect(agents.started).toEqual(['paint blue', 'ship done: paint blue today']);
    expect(pages.at(-1)).toEqual({ type: 'settled', sessionId: 'ses_parent', callId: `workflow:${runId}:${question.key}` });
    await expect(fs.access(stateFile)).rejects.toThrow();
    await expect(runtime.answer({ runId, key: question.key, choice: 'Hold' })).rejects.toThrow('questions are closed');
  });

  it('keeps the question across a restart and wakes the run on an answer in the new server', async () => {
    const agents = fakeAgentSessions();
    const first = await questionSetup(agents, { parkSoon: true });
    const { runId } = await first.act('workflow.run', { script: askScript });
    await first.runtime.approve({ runId });
    await first.parked(runId);
    await first.store.flush();

    const pages = [];
    const store = createWorkflowRunStore({ fsPromises: fs, path, dataDir: first.dataDir });
    const restarted = createWorkflowRuntime({
      store, agentSessions: agents, fsPromises: fs, path, sleep: async () => {},
      postSynthetic: async (sessionId, body) => agents.reports.push({ sessionId, body }),
      onQuestionChange: (change) => pages.push(change),
    });
    await restarted.start();
    await restarted.resumeInterrupted();
    const run = await store.get(runId);
    expect(run.state).toBe('waiting');
    expect(pages.length).toBeGreaterThan(0);
    expect(pages.every((page) => page.type === 'waiting' && page.restored && page.title === 'Ship done: paint blue?')).toBe(true);
    expect(restarted.hasLiveRun()).toBe(false);

    await restarted.answer({ runId, key: run.questions[0].key, choice: 'Hold', note: 'not yet' });
    await waitFor(() => agents.reports.some((report) => report.body.metadata.runId === runId));
    expect(await store.get(runId)).toMatchObject({ state: 'completed', result: 'held: not yet' });
    expect(agents.started).toEqual(['paint blue']);
    await store.flush();
  });

  it('marks the question of a run started from the panel, so Needs you opens the panel', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, pages, parked, dataDir } = await questionSetup(agents, { parkSoon: true });
    await act('workflow.save', { script: askScript });
    const { runId } = await runtime.startSaved({ directory: dataDir, sessionId: 'ses_parent', name: 'test-flow' });
    await parked(runId);
    const status = await act('workflow.status', { runId });
    expect(status.origin).toBe('panel');
    expect(pages.at(-1).callId).toBe(`workflow:panel:${runId}:${status.questions[0].key}`);
    await runtime.stop({ runId });
  });

  it('continues a parked run whose answer was saved but whose wake was lost', async () => {
    const agents = fakeAgentSessions();
    const first = await questionSetup(agents, { parkSoon: true });
    const { runId } = await first.act('workflow.run', { script: askScript });
    await first.runtime.approve({ runId });
    await first.parked(runId);
    const run = await first.store.get(runId);
    Object.assign(run.questions[0], { answer: { choice: 'Hold', note: 'later' }, answeredAt: 5 });
    run.wakePending = true;
    await first.store.save(run);

    const store = createWorkflowRunStore({ fsPromises: fs, path, dataDir: first.dataDir });
    const restarted = createWorkflowRuntime({
      store, agentSessions: agents, fsPromises: fs, path, sleep: async () => {},
      postSynthetic: async (sessionId, body) => agents.reports.push({ sessionId, body }),
    });
    await restarted.start();
    await restarted.resumeInterrupted();
    await waitFor(() => agents.reports.some((report) => report.body.metadata.runId === runId));
    expect(await store.get(runId)).toMatchObject({ state: 'completed', result: 'held: later' });
    expect((await store.get(runId)).wakePending).toBeUndefined();
    await store.flush();
  });

  it('reuses steps, agents and answers of earlier attempts on resume', async () => {
    const agents = fakeAgentSessions({ answer: (prompt, attempt) => (prompt === 'flaky' && attempt === 1 ? null : `done: ${prompt}`) });
    const { runtime, act, finished } = await questionSetup(agents);
    const { runId } = await act('workflow.run', { script: script(`
      const n = step('count', () => Date.now() > 0 ? 3 : 0)
      const reply = await ask('Go?')
      const out = await agent('flaky')
      if (out === null) throw new Error('flaky failed')
      return [n, reply.note, out]
    `) });
    await runtime.approve({ runId });
    const waiting = await waitFor(async () => {
      const status = await act('workflow.status', { runId });
      return status.questions.length === 1 ? status : null;
    });
    await runtime.answer({ runId, key: waiting.questions[0].key, note: 'yes' });
    expect(await finished(runId)).toMatchObject({ state: 'failed', error: "flaky failed (line 6, column 31)\n6 | if (out === null) throw new Error('flaky failed')" });

    await runtime.resume({ runId });
    await waitFor(async () => (await act('workflow.status', { runId })).state === 'completed');
    const status = await act('workflow.status', { runId });
    expect((await runtime.detail({ runId })).result).toEqual([3, 'yes', 'done: flaky']);
    expect(status.steps).toEqual([expect.objectContaining({ name: 'count', replayed: true })]);
    expect(status.questions).toEqual([expect.objectContaining({ replayed: true, answer: { choice: null, note: 'yes' } })]);
  });

  it('stops a parked run without waking it', async () => {
    const agents = fakeAgentSessions();
    const { runtime, act, pages, parked, finished } = await questionSetup(agents, { parkSoon: true });
    const { runId } = await act('workflow.run', { script: askScript });
    await runtime.approve({ runId });
    await parked(runId);
    await runtime.stop({ runId });
    expect(await finished(runId)).toMatchObject({ state: 'stopped', error: 'The user stopped the workflow.' });
    expect(pages.at(-1)).toMatchObject({ type: 'settled' });
    expect(agents.started).toEqual(['paint blue']);
    await expect(runtime.remove({ runId })).resolves.toMatchObject({ removed: true });
  });

  it('answers a question while agents still run', async () => {
    const agents = fakeAgentSessions({ hang: ['slow'] });
    const { runtime, act, finished } = await questionSetup(agents);
    const { runId } = await act('workflow.run', { script: script(`
      const [reply] = await parallel([() => ask('Name?'), () => agent('slow')])
      return reply.note
    `) });
    await runtime.approve({ runId });
    const status = await waitFor(async () => {
      const current = await act('workflow.status', { runId });
      return current.questions.length === 1 && current.agents.length === 1 ? current : null;
    });
    expect(await act('workflow.status', { runId })).toMatchObject({ state: 'running' });
    expect(runtime.hasLiveRun()).toBe(true);
    await waitFor(() => !runtime.hasRunnableWork(() => false));
    expect(runtime.hasRunnableWork(() => true)).toBe(true);
    await runtime.answer({ runId, key: status.questions[0].key, note: 'Ada' });
    await runtime.stop({ runId });
    expect(await finished(runId)).toMatchObject({ state: 'stopped' });
  });
});

describe('reply() from a webhook run', () => {
  const githubTrigger = {
    kind: 'webhook', provider: 'github', event: 'issue_comment', action: 'created',
    body: { repository: { full_name: 'acme/app', html_url: 'https://github.com/acme/app' }, issue: { number: 12 } },
  };
  const replyScript = script(`
    const posted = await reply('Secret findings')
    const checked = await agent('check')
    if (checked === null) throw new Error('check failed')
    return posted.url
  `);
  const ended = (store, runId, state) => waitFor(async () => {
    const run = await store.get(runId);
    return run?.state === state ? run : null;
  });
  const startWebhookRun = (runtime, dataDir, body = replyScript) => runtime.startTriggered({
    directory: dataDir,
    script: body,
    args: { trigger: githubTrigger },
    trigger: { key: 'hook', index: 0, kind: 'webhook' },
    note: 'Started by a webhook',
    savedName: 'test-flow',
  });

  it('posts once on the issue, and a resumed run gets the saved url back without posting again', async () => {
    const posts = [];
    const agents = fakeAgentSessions({ answer: (prompt, attempt) => (attempt === 1 ? null : `done: ${prompt}`) });
    const { runtime, store, dataDir } = await setup(agents, {
      postWebhookReply: async (target, text) => {
        posts.push({ target, text });
        return { url: 'https://github.com/acme/app/issues/12#issuecomment-1' };
      },
    });
    const { runId } = await startWebhookRun(runtime, dataDir);
    const failed = await ended(store, runId, 'failed');
    await waitFor(() => !runtime.hasLiveRun());
    expect(posts).toEqual([{ target: { provider: 'github', host: 'github.com', owner: 'acme', repo: 'app', number: 12 }, text: 'Secret findings' }]);
    expect(failed.logs.some((line) => line.message === 'Replied at https://github.com/acme/app/issues/12#issuecomment-1')).toBe(true);
    expect(failed.logs.some((line) => line.message.includes('Secret findings'))).toBe(false);

    await runtime.resume({ runId });
    const done = await ended(store, runId, 'completed');
    expect(done.result).toBe('https://github.com/acme/app/issues/12#issuecomment-1');
    expect(posts).toHaveLength(1);
    expect(done.steps).toEqual([expect.objectContaining({ name: 'reply', replayed: true, result: { url: 'https://github.com/acme/app/issues/12#issuecomment-1' } })]);
  });

  it('rejects in a run no webhook started, even with webhook-shaped args', async () => {
    const posts = [];
    const { act, runtime, finished } = await setup(fakeAgentSessions(), { postWebhookReply: async (target) => { posts.push(target); return { url: 'x' }; } });
    const { runId } = await act('workflow.run', {
      script: script("try { await reply('hi') } catch (error) { return error.message }"),
      args: { trigger: githubTrigger },
    });
    await runtime.approve({ runId });
    await finished(runId);
    expect((await runtime.detail({ runId })).result).toBe('reply() works only in a run started by a GitHub or Linear webhook');
    expect(posts).toEqual([]);
  });

  it('rejects while the enterprise policy forces webhook runs read-only', async () => {
    const posts = [];
    const { runtime, store, dataDir } = await setup(fakeAgentSessions(), {
      webhooksForcedReadOnly: () => true,
      postWebhookReply: async (target) => { posts.push(target); return { url: 'x' }; },
    });
    const { runId } = await startWebhookRun(runtime, dataDir, script("try { await reply('hi') } catch (error) { return error.message }"));
    const done = await ended(store, runId, 'completed');
    expect(done.result).toContain('read-only');
    expect(posts).toEqual([]);
  });
});
