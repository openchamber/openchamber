import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createOutboxReader } from '../nodes/outbox-reader.js';
import { workflowAgentResults } from '../nodes/workflow-agents.js';
import { createNodeWorkflowAgents } from '../node-self/workflow-agents.js';
import { createDispatchOutboxStore } from '../node-self/outbox.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { readAgentOptions } from './agent-call.js';
import { createLimiter } from './limiter.js';
import { createWorkflowAgentRouter } from './machine-agents.js';
import { createWorkflowRuntime } from './runtime.js';
import { createWorkflowRunStore } from './store.js';

const NODE = { id: 'a1b2c3d4e5f6', name: 'island' };
const KEY = `/nodes/${NODE.id}/home/u/project`;
const directories = [];
const closers = [];

afterEach(async () => {
  for (const close of closers.splice(0)) close();
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 })));
});

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

const signalWhen = (check) => {
  const reached = deferred();
  return { promise: reached.promise, check: (...values) => { if (check(...values)) reached.resolve(values[0]); } };
};

const fakeLocal = () => {
  const local = {
    calls: [],
    start: async (input) => {
      local.calls.push(['start', input.directory]);
      await input.onSession('ses_local');
      return { sessionId: 'ses_local', outcome: { state: 'completed', text: 'local answer', errorMessage: '' } };
    },
    followUp: async (input) => {
      local.calls.push(['followUp', input.directory]);
      return { state: 'completed', text: 'local follow-up', errorMessage: '' };
    },
    attach: async (input) => {
      local.calls.push(['attach', input.directory]);
      return { state: 'completed', text: 'local attached', errorMessage: '' };
    },
    interrupt: async (directory) => { local.calls.push(['interrupt', directory]); },
    readUsage: async (input) => {
      local.calls.push(['readUsage', input.directory]);
      return null;
    },
    createSession: async () => 'ses_owner',
    sessionGone: async (input) => {
      local.calls.push(['sessionGone', input.directory]);
      return false;
    },
  };
  return local;
};

const usage = { model: 'opencode-go/deepseek-v4.1-flash', usage: { cost: 0.02, input: 10, output: 5, reasoning: 0, cacheRead: 0, cacheWrite: 0 } };

const fakeMachine = ({ busyStarts = 0 } = {}) => {
  let sessions = 0;
  let refusals = busyStarts;
  const watchers = [];
  const machine = {
    calls: [],
    when: (action, count = 1) => {
      const watcher = signalWhen(() => machine.calls.filter((call) => call.action === action).length >= count);
      watchers.push(watcher);
      watcher.check();
      return watcher.promise;
    },
    port: {
      candidates: async () => [{ nodeId: NODE.id, name: NODE.name, directory: KEY }],
      call: async (nodeId, { action, input }) => {
        machine.calls.push({ nodeId, action, input });
        for (const watcher of watchers) watcher.check();
        if (action === 'workflow-agent.start') {
          if (refusals > 0) {
            refusals -= 1;
            throw new OpenChamberControlError('All 1 agent slots of this machine are taken', 409, { code: 'no_free_slot' });
          }
          sessions += 1;
          return { sessionId: `ses_m${sessions}`, afterIdleId: null };
        }
        if (action === 'workflow-agent.follow-up') return { afterIdleId: 'idle_1' };
        if (action === 'workflow-agent.attach') return { armed: true };
        if (action === 'workflow-agent.usage') return { gone: true, read: usage };
        return { interrupted: true };
      },
      drain: () => undefined,
    },
  };
  return machine;
};

const neverAborted = () => new AbortController().signal;

const turns = (router) => {
  const saved = new Map();
  return {
    readDelivered: (sessionId, afterIdleId) => saved.get(`${sessionId}:${afterIdleId ?? ''}`),
    deliver: (turn, outcome) => {
      saved.set(turn, outcome);
      router.takeTurn(NODE.id, turn);
    },
  };
};

describe('agent() target', () => {
  it('takes a machine or auto and refuses what the agent tool refuses', () => {
    expect(readAgentOptions({ target: { kind: 'node', node: 'island' } }).target).toEqual({ kind: 'node', node: 'island' });
    expect(readAgentOptions({ target: { kind: 'auto' } }).target).toEqual({ kind: 'auto' });
    expect(readAgentOptions({ target: { kind: 'local' } }).target).toEqual({ kind: 'local' });
    expect(() => readAgentOptions({ target: { kind: 'cloud' } })).toThrow(TypeError);
    expect(() => readAgentOptions({ target: { kind: 'node' } })).toThrow(/names the machine/);
  });
});

describe('workflow agent router', () => {
  it('sends every method of a machine agent to the machine and keeps local agents local', async () => {
    const local = fakeLocal();
    const machine = fakeMachine();
    const router = createWorkflowAgentRouter({ local, machines: () => machine.port });
    const { readDelivered, deliver } = turns(router);
    const placed = [];
    const prompted = deferred();

    const started = router.start({
      directory: '/work/project', parentSessionId: 'ses_parent', runId: 'wf_run0000000001', agentKey: 'key1', title: 'Remote', text: 'go',
      requestId: 'start1', readDelivered,
      target: { kind: 'node', node: 'island' }, signal: neverAborted(),
      onPlaced: async (placement) => { placed.push(placement); },
      onSession: () => undefined,
      onPrompt: (afterIdleId) => { prompted.resolve(afterIdleId); },
    });
    await expect(prompted.promise).resolves.toBeNull();
    deliver('ses_m1:', { state: 'completed', text: 'remote answer', errorMessage: '' });
    await expect(started).resolves.toEqual({ sessionId: 'ses_m1', outcome: { state: 'completed', text: 'remote answer', errorMessage: '' } });
    expect(placed).toEqual([{ nodeId: NODE.id, name: NODE.name, directory: KEY }]);
    expect(machine.calls[0]).toMatchObject({ action: 'workflow-agent.start', input: { directory: '/home/u/project', runId: 'wf_run0000000001', agentKey: 'key1', requireSlot: true } });

    const followed = router.followUp({ directory: KEY, sessionId: 'ses_m1', runId: 'wf_run0000000001', agentKey: 'key1', requestId: 'follow1', readDelivered, text: 'again', signal: neverAborted() });
    await machine.when('workflow-agent.follow-up');
    deliver('ses_m1:idle_1', { state: 'completed', text: 'second', errorMessage: '', answer: { value: { ok: true } } });
    await expect(followed).resolves.toMatchObject({ text: 'second', answer: { value: { ok: true } } });

    const attached = router.attach({ directory: KEY, sessionId: 'ses_m1', afterIdleId: 'idle_2', runId: 'wf_run0000000001', agentKey: 'key1', readDelivered, signal: neverAborted() });
    await machine.when('workflow-agent.attach');
    deliver('ses_m1:idle_2', { state: 'completed', text: 'third', errorMessage: '' });
    await expect(attached).resolves.toMatchObject({ text: 'third' });

    await router.interrupt(KEY, 'ses_m1');
    await expect(router.readUsage({ directory: KEY, sessionId: 'ses_m1' })).resolves.toEqual(usage);
    await expect(router.sessionGone({ directory: KEY, sessionId: 'ses_m1', signal: neverAborted() })).resolves.toBe(true);
    expect(machine.calls.map((call) => call.action)).toEqual([
      'workflow-agent.start', 'workflow-agent.follow-up', 'workflow-agent.attach', 'workflow-agent.interrupt', 'workflow-agent.usage', 'workflow-agent.usage',
    ]);
    expect(machine.calls.slice(1).every((call) => call.input.directory === '/home/u/project')).toBe(true);

    await router.start({ directory: '/work/project', parentSessionId: null, title: 'Local', text: 'go', signal: neverAborted(), onSession: () => undefined });
    await router.followUp({ directory: '/work/project', sessionId: 'ses_local', text: 'again', signal: neverAborted() });
    await router.attach({ directory: '/work/project', sessionId: 'ses_local', afterIdleId: null, signal: neverAborted() });
    await router.interrupt('/work/project', 'ses_local');
    await router.readUsage({ directory: '/work/project', sessionId: 'ses_local' });
    await router.sessionGone({ directory: '/work/project', sessionId: 'ses_local', signal: neverAborted() });
    expect(local.calls.map(([method]) => method)).toEqual(['start', 'followUp', 'attach', 'interrupt', 'readUsage', 'sessionGone']);
    expect(machine.calls).toHaveLength(6);
  });

  it('waits for a free slot on the machine without holding back agents on this computer', async () => {
    const local = fakeLocal();
    const machine = fakeMachine({ busyStarts: 2 });
    const router = createWorkflowAgentRouter({ local, machines: () => machine.port, slotRetryMs: 5 });
    const { readDelivered, deliver } = turns(router);
    const prompted = deferred();
    const remote = router.start({
      directory: '/work/project', parentSessionId: null, runId: 'wf_run0000000001', agentKey: 'key1', title: 'Remote', text: 'go', target: { kind: 'node', node: 'island' }, signal: neverAborted(),
      requestId: 'start1', readDelivered,
      onSession: () => undefined, onPrompt: () => { prompted.resolve(); },
    });
    await expect(router.start({ directory: '/work/project', parentSessionId: null, title: 'Local', text: 'go', signal: neverAborted(), onSession: () => undefined }))
      .resolves.toMatchObject({ sessionId: 'ses_local' });
    await prompted.promise;
    deliver('ses_m1:', { state: 'completed', text: 'done', errorMessage: '' });
    await expect(remote).resolves.toMatchObject({ sessionId: 'ses_m1' });
    const starts = machine.calls.filter((call) => call.action === 'workflow-agent.start');
    expect(starts).toHaveLength(3);
    expect(starts.every((call) => call.input.requireSlot === true)).toBe(true);
  });

  it('waits for a slot on the same machine when a squad resumes a named worker', async () => {
    const requests = [];
    const port = { drain() {}, call: async (node, request) => {
      requests.push({ node, request });
      if (requests.length === 1) throw new OpenChamberControlError('Busy', 409, { code: 'no_free_slot' });
      return { afterIdleId: 'idle_one' };
    } };
    const router = createWorkflowAgentRouter({ local: fakeLocal(), machines: () => port, slotRetryMs: 1 });
    await expect(router.followUp({
      directory: KEY, runId: 'pool_a', agentKey: 'two', sessionId: 'ses_m1', requestId: 'next', signal: neverAborted(), text: 'Review',
      readDelivered: (_, idle) => ({ state: 'completed', text: idle, errorMessage: '' }),
    })).resolves.toMatchObject({ text: 'idle_one' });
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
  });

  it('stops waiting for a slot when the run stops', async () => {
    const machine = fakeMachine({ busyStarts: 1_000 });
    const router = createWorkflowAgentRouter({ local: fakeLocal(), machines: () => machine.port, slotRetryMs: 5 });
    const controller = new AbortController();
    const remote = router.start({ directory: KEY, parentSessionId: null, runId: 'wf_run0000000001', agentKey: 'key1', requestId: 'start1', title: 'Remote', text: 'go', signal: controller.signal, onSession: () => undefined });
    await machine.when('workflow-agent.start', 2);
    controller.abort();
    await expect(remote).rejects.toThrow();
  });

  it('fails at once when the person turned agents off for the machine', async () => {
    const machine = fakeMachine();
    machine.port.call = async (nodeId, { action, input }) => {
      machine.calls.push({ nodeId, action, input });
      throw new OpenChamberControlError('Agents are turned off for island', 403, { code: 'agents_off' });
    };
    const router = createWorkflowAgentRouter({ local: fakeLocal(), machines: () => machine.port, slotRetryMs: 5 });
    const remote = router.start({ directory: KEY, parentSessionId: null, runId: 'wf_run0000000001', agentKey: 'key1', requestId: 'start1', title: 'Remote', text: 'go', signal: neverAborted(), onSession: () => undefined });
    await expect(remote).rejects.toThrow(/turned off/);
    expect(machine.calls.filter((call) => call.action === 'workflow-agent.start')).toHaveLength(1);
  });

  it('releases a busy machine permit before retry and keeps other targets independent', async () => {
    const machine = fakeMachine({ busyStarts: 1_000 });
    const limiter = createLimiter(1);
    const router = createWorkflowAgentRouter({ local: fakeLocal(), machines: () => machine.port, slotRetryMs: 60_000 });
    const controller = new AbortController();
    const { signal } = controller;
    const remote = router.start({
      directory: KEY, parentSessionId: null, runId: 'wf_run0000000001', agentKey: 'key1', requestId: 'start1', title: 'Remote',
      text: 'go', signal, onSession: () => undefined, acquireTarget: (node) => limiter.acquire(signal, node),
    });
    const stopped = expect(remote).rejects.toThrow();
    try {
      await machine.when('workflow-agent.start');
      const home = await limiter.acquire(signal, null);
      const sameMachine = await limiter.acquire(signal, NODE.id);
      expect(machine.calls).toHaveLength(1);
      sameMachine();
      home();
    } finally {
      controller.abort();
    }
    await stopped;
  });
});

const setupRun = async (machine, dataDir, { fsPromises = fs, maxConcurrentAgents, maxAgentsPerRun, local = fakeLocal(), slotRetryMs, rearmMs } = {}) => {
  const store = createWorkflowRunStore({ fsPromises, path, dataDir });
  const saves = [];
  const save = store.save;
  store.save = async (run) => {
    const pruned = await save(run);
    for (const watcher of saves) watcher.check(run);
    return pruned;
  };
  const savedWhen = (check) => {
    const watcher = signalWhen(check);
    saves.push(watcher);
    return watcher.promise;
  };
  const reported = deferred();
  const reports = [];
  const router = createWorkflowAgentRouter({ local, machines: () => machine.port, slotRetryMs, rearmMs });
  const runtime = createWorkflowRuntime({
    store,
    agentSessions: router,
    postSynthetic: async (sessionId, body) => {
      reports.push({ sessionId, body });
      reported.resolve();
    },
    fsPromises: fs,
    path,
    sleep: async () => {},
    maxConcurrentAgents,
    maxAgentsPerRun,
  });
  return { store, runtime, reports, reported: reported.promise, savedWhen };
};

const remoteScript = "export const meta = { name: 'remote-flow', description: 'A test', phases: ['Work'] }\nconst answer = await agent('remote work', { target: { kind: 'node', node: 'island' }, schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] } });\nreturn answer;";

const outboxEntry = (runId, agentKey) => ({
  id: 'msg_0123456789abcdef0123456789abcdef01234567',
  hub: 'hub-server-id',
  recipient: { kind: 'workflow-agent', runId, agentKey },
  sessionId: 'ses_m1',
  text: 'handed over',
  description: 'remote work',
  metadata: { source: 'openchamber-session', sessionID: 'ses_m1', state: 'completed', outcome: { turn: 'ses_m1:', errorMessage: '', answer: { value: { ok: true } }, usage } },
  wake: false,
  at: new Date().toISOString(),
  acked: false,
});

const newDataDirectory = async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-machine-agents-'));
  directories.push(dataDir);
  return dataDir;
};

const startRemoteRun = async (machine, { script = remoteScript, ...options } = {}) => {
  const dataDir = await newDataDirectory();
  const first = await setupRun(machine, dataDir, options);
  const prompted = first.savedWhen((saved) => saved.agents[0]?.afterIdleId === null && Boolean(saved.agents[0].node));
  const proposed = await first.runtime.executeAction('workflow.run', { script }, { sessionId: 'ses_parent', directory: dataDir });
  await first.runtime.approve({ runId: proposed.runId });
  const run = await prompted;
  return { dataDir, first, runId: proposed.runId, agentKey: run.agents[0].key };
};

const readRunFile = async (dataDir, runId) => JSON.parse(await fs.readFile(path.join(dataDir, 'workflow-runs', `${runId}.json`), 'utf8'));

describe('workflow agent results from a machine', () => {
  it('keeps an offline turn pending and returns null with a reason after the machine confirms its session is gone', async () => {
    const machine = fakeMachine();
    const dataDir = await newDataDirectory();
    const outbox = createDispatchOutboxStore({ dataDir });
    const node = createNodeWorkflowAgents({
      dataDir, outbox: () => outbox,
      sessions: { sessionGone: async () => true, readUsage: async () => null },
    });
    const offline = deferred();
    let online = false;
    const call = machine.port.call;
    machine.port.call = async (id, request) => {
      if (request.action !== 'workflow-agent.attach') return call(id, request);
      if (online) return node.execute(request, { hub: 'hub-server-id', hubLabel: 'hub' });
      offline.resolve();
      throw new Error('Relay disconnected');
    };
    const { first, runId } = await startRemoteRun(machine, { rearmMs: 10 });
    await offline.promise;
    expect((await first.store.get(runId)).agents[0].state).toBe('running');
    const reader = createOutboxReader({
      host: { known: async () => [NODE] }, delegations: { load: async () => {} },
      callJson: async (_, request) => request.method === 'GET' ? outbox.page('hub-server-id', null) : { acknowledged: await outbox.ack('hub-server-id', request.body.ids) },
      deliver: workflowAgentResults(first.runtime.receiveAgentTurn),
    });
    machine.port.drain = (id) => { void reader.drain(id); };
    online = true;
    try {
      await first.reported;
      expect(await first.store.get(runId)).toMatchObject({
        result: null, agents: [{ state: 'failed' }],
        logs: expect.arrayContaining([{ at: expect.any(Number), message: expect.stringMatching(/failed: Session ses_m1 no longer exists/) }]),
      });
    } finally {
      await reader.drain(NODE.id);
      reader.close();
      node.close();
      await first.store.flush();
    }
  });
  it('leaves a receipt whose write failed for the next delivery to write', async () => {
    let fail = false;
    const rename = async (from, to) => {
      if (fail) {
        fail = false;
        throw new Error('disk unavailable');
      }
      await fs.rename(from, to);
    };
    const { dataDir, first, runId, agentKey } = await startRemoteRun(fakeMachine(), { fsPromises: { ...fs, rename } });
    const entry = outboxEntry(runId, agentKey);
    const received = workflowAgentResults(first.runtime.receiveAgentTurn);
    // Only the machine the run's record names may answer for the agent.
    await expect(received(entry, { id: 'ffffffffffff', name: 'other' })).resolves.toBe('skipped');
    await expect(received(outboxEntry('wfr_unknown', agentKey), NODE)).resolves.toBe('skipped');
    fail = true;
    await expect(received(entry, NODE)).rejects.toThrow('disk unavailable');
    expect((await readRunFile(dataDir, runId)).agents[0].delivered).toBeUndefined();
    await expect(received(entry, NODE)).resolves.toBe('delivered');
    expect((await readRunFile(dataDir, runId)).agents[0].delivered?.turn).toBe('ses_m1:');
    await first.reported;
    await first.store.flush();
  });

  it('stores the turn in the run file before the entry is acknowledged, and a lost ack delivers it once', async () => {
    const machine = fakeMachine();
    const { dataDir, first, runId, agentKey } = await startRemoteRun(machine);
    const entry = outboxEntry(runId, agentKey);
    const acks = [];
    let failAck = true;
    const reader = createOutboxReader({
      pendingWorkflowNodes: first.runtime.pendingWorkflowNodes,
      host: { known: async () => [NODE], reachOf: () => 'online', want: () => undefined },
      delegations: { openFor: () => [], pendingCloses: () => [], close: async () => undefined, load: async () => undefined },
      callJson: async (_nodeId, request) => {
        if (request.method === 'GET') return { entries: acks.length > 0 ? [] : [entry] };
        const saved = await readRunFile(dataDir, runId);
        acks.push({ ids: request.body.ids, stored: saved.agents[0].delivered?.turn ?? null });
        if (failAck) {
          failAck = false;
          throw new Error('the machine went away before the ack');
        }
        return { acknowledged: 1 };
      },
      deliver: workflowAgentResults(first.runtime.receiveAgentTurn),
      setTimer: () => ({ unref: () => undefined }),
      clearTimer: () => undefined,
      logger: { warn: () => undefined },
    });
    closers.push(() => reader.close());

    await reader.sweep();
    expect(acks).toEqual([{ ids: [entry.id], stored: 'ses_m1:' }]);
    acks.length = 0;
    const again = createOutboxReader({
      host: { known: async () => [NODE], reachOf: () => 'online', want: () => undefined },
      delegations: { openFor: () => [], pendingCloses: () => [], close: async () => undefined, load: async () => undefined },
      callJson: async (_nodeId, request) => {
        if (request.method === 'GET') return { entries: acks.length > 0 ? [] : [entry] };
        acks.push({ ids: request.body.ids });
        return { acknowledged: 1 };
      },
      deliver: workflowAgentResults(first.runtime.receiveAgentTurn),
      setTimer: () => ({ unref: () => undefined }),
      clearTimer: () => undefined,
    });
    closers.push(() => again.close());
    await again.drain(NODE.id);
    expect(acks).toEqual([{ ids: [entry.id] }]);

    await first.reported;
    expect(first.reports).toHaveLength(1);
    const run = await first.store.get(runId);
    expect(run).toMatchObject({ state: 'completed', result: { ok: true } });
    expect(run.agents).toHaveLength(1);
    expect(run.agents[0]).toMatchObject({ state: 'completed', node: { nodeId: NODE.id, name: NODE.name }, modelUsed: usage.model });
    expect(machine.calls.filter((call) => call.action === 'workflow-agent.start')).toHaveLength(1);
    await first.store.flush();
  });

  it('resumes after a hub restart with the answer the machine sent while the hub was away', async () => {
    const machine = fakeMachine();
    const { dataDir, first, runId, agentKey } = await startRemoteRun(machine);
    await first.runtime.shutdown();
    const callsBefore = machine.calls.length;

    const restarted = await setupRun(machine, dataDir);
    await restarted.runtime.start();
    await workflowAgentResults(restarted.runtime.receiveAgentTurn)(outboxEntry(runId, agentKey), NODE);
    expect((await readRunFile(dataDir, runId)).agents[0].delivered).toMatchObject({ turn: 'ses_m1:', outcome: { answer: { value: { ok: true } } } });

    await restarted.runtime.resumeInterrupted();
    await restarted.reported;
    expect(await restarted.store.get(runId)).toMatchObject({ state: 'completed', result: { ok: true }, agentsStarted: 1 });
    expect(machine.calls.slice(callsBefore).map((call) => call.action)).toEqual(['workflow-agent.usage']);
    await restarted.store.flush();
  });
});

describe('placement in a workflow run', () => {
  it('clears the saved machine before starting locally after Auto loses the slot', async () => {
    const machine = fakeMachine({ busyStarts: 1 });
    const candidates = await machine.port.candidates();
    machine.port.candidates = async () => [...candidates, null];
    const dataDir = await newDataDirectory();
    const local = fakeLocal();
    const start = local.start;
    let savedPlacement;
    let runId;
    local.start = async (input) => {
      savedPlacement = (await readRunFile(dataDir, runId)).agents[0].node;
      return start(input);
    };
    const { runtime, reported, store } = await setupRun(machine, dataDir, { local });
    const script = "export const meta = { name: 'auto-flow', description: 'A test', phases: ['Work'] }\nreturn await agent('work', { target: { kind: 'auto' } });";
    ({ runId } = await runtime.executeAction('workflow.run', { script }, { sessionId: 'ses_parent', directory: dataDir }));
    await runtime.approve({ runId });
    await reported;
    expect(await store.get(runId)).toMatchObject({ state: 'completed', result: 'local answer', agents: [{ chosenByAuto: true }] });
    expect(machine.calls.map(({ action }) => action)).toEqual(['workflow-agent.start']);
    expect(savedPlacement).toBeUndefined();
    await runtime.shutdown();
  });

  it.each(['body error', 'incomplete receipt', 'truncated 503'])('replays start and follow-up after a %s', async (failure) => {
    const requests = [];
    const port = {
      call: async (_nodeId, request) => {
        requests.push(request);
        if (requests.filter(({ action }) => action === request.action).length === 1) {
          if (failure === 'body error') throw new Error('Relay closed before the response body finished');
          if (failure === 'truncated 503') throw new OpenChamberControlError('The machine answered with 503', 503);
          return null;
        }
        return { sessionId: 'ses_m1', afterIdleId: request.action === 'workflow-agent.start' ? null : 'idle_1' };
      },
      drain: () => undefined,
    };
    const router = createWorkflowAgentRouter({ local: fakeLocal(), machines: () => port, slotRetryMs: 1 });
    const { readDelivered, deliver } = turns(router);
    const outcome = { state: 'completed', text: 'already saved', errorMessage: '' };
    const address = { directory: KEY, runId: 'wf_test0001', agentKey: 'key1', readDelivered, signal: neverAborted() };
    deliver('ses_m1:', outcome);
    await expect(router.start({ ...address, requestId: 'start', parentSessionId: null, title: 'Agent', text: 'go', onSession: () => {} }))
      .resolves.toEqual({ sessionId: 'ses_m1', outcome });
    deliver('ses_m1:idle_1', outcome);
    await expect(router.followUp({ ...address, requestId: 'correction', sessionId: 'ses_m1', text: 'again' })).resolves.toEqual(outcome);
    expect(requests.map(({ input }) => input.requestId)).toEqual(['start', 'start', 'correction', 'correction']);
  });

  it('recovers the checkpointed machine and an already acknowledged result after losing the start response', async () => {
    const machine = fakeMachine();
    const originalCall = machine.port.call;
    let lost = true;
    machine.port.call = async (...args) => {
      if (lost && args[1].action === 'workflow-agent.start') {
        await originalCall(...args);
        lost = false;
        throw new OpenChamberControlError('Response lost', 503, { code: 'node_unreachable' });
      }
      if (args[1].action === 'workflow-agent.start') {
        await originalCall(...args);
        return { sessionId: 'ses_m1', afterIdleId: null };
      }
      return originalCall(...args);
    };
    const dataDir = await newDataDirectory();
    const first = await setupRun(machine, dataDir, { slotRetryMs: 60_000 });
    const script = remoteScript.replace("kind: 'node', node: 'island'", "kind: 'auto'");
    const { runId } = await first.runtime.executeAction('workflow.run', { script }, { sessionId: 'ses_parent', directory: dataDir });
    await first.runtime.approve({ runId });
    await machine.when('workflow-agent.start');
    const initial = machine.calls[0].input;
    const pending = (await readRunFile(dataDir, runId)).agents[0];
    expect(pending).toMatchObject({ node: { directory: KEY } });
    expect(pending.sessionId).toBeUndefined();
    const entry = outboxEntry(runId, pending.key);
    entry.metadata.outcome.requestId = initial.requestId;
    await expect(workflowAgentResults(first.runtime.receiveAgentTurn)(entry, NODE)).resolves.toBe('delivered');
    expect((await readRunFile(dataDir, runId)).agents[0].delivered?.turn).toBe('ses_m1:');
    await first.runtime.shutdown();
    machine.port.candidates = async () => [null];

    const restarted = await setupRun(machine, dataDir);
    await restarted.runtime.start();
    const prompted = restarted.savedWhen((run) => run.agents[0]?.afterIdleId === null);
    await restarted.runtime.resumeInterrupted();
    const current = await prompted;
    const replayed = machine.calls.filter(({ action }) => action === 'workflow-agent.start')[1].input;
    expect(replayed.requestId).toBe(initial.requestId);
    expect(replayed.directory).toBe(initial.directory);
    expect(current.agents[0].delivered?.turn).toBe('ses_m1:');
    await restarted.reported;
    expect(await restarted.store.get(runId)).toMatchObject({ state: 'completed', result: { ok: true }, agentsStarted: 1 });
    await restarted.store.flush();
  });

  it('asks the machine to cancel a start still in flight when the run stops', async () => {
    const machine = fakeMachine();
    const originalCall = machine.port.call;
    const hang = deferred();
    machine.port.call = async (...args) => {
      const result = await originalCall(...args);
      if (args[1].action === 'workflow-agent.start') await hang.promise;
      return result;
    };
    const dataDir = await newDataDirectory();
    const { runtime, reported } = await setupRun(machine, dataDir);
    const { runId } = await runtime.executeAction('workflow.run', { script: remoteScript }, { sessionId: 'ses_parent', directory: dataDir });
    await runtime.approve({ runId });
    await machine.when('workflow-agent.start');
    await runtime.stop({ runId });
    await machine.when('workflow-agent.cancel-admission');
    const { directory, requestId } = machine.calls[0].input;
    expect(machine.calls).toContainEqual({ nodeId: NODE.id, action: 'workflow-agent.cancel-admission', input: { directory, requestId } });
    await reported;
    hang.resolve();
  });

  it('repeats the same schema correction on the same session after a hub restart', async () => {
    const machine = fakeMachine();
    const originalCall = machine.port.call;
    let lost = true;
    machine.port.call = async (...args) => {
      const result = await originalCall(...args);
      if (lost && args[1].action === 'workflow-agent.follow-up') {
        lost = false;
        throw new OpenChamberControlError('Response lost', 503, { code: 'node_unreachable' });
      }
      return result;
    };
    const { dataDir, first, runId, agentKey } = await startRemoteRun(machine, { slotRetryMs: 60_000 });
    const invalid = outboxEntry(runId, agentKey);
    delete invalid.metadata.outcome.answer;
    invalid.metadata.outcome.requestId = machine.calls[0].input.requestId;
    await workflowAgentResults(first.runtime.receiveAgentTurn)(invalid, NODE);
    await machine.when('workflow-agent.follow-up');
    const correction = machine.calls.find(({ action }) => action === 'workflow-agent.follow-up').input;
    await first.runtime.shutdown();

    const restarted = await setupRun(machine, dataDir);
    await restarted.runtime.start();
    const prompted = restarted.savedWhen((run) => run.agents[0]?.afterIdleId === 'idle_1');
    const outcome = outboxEntry(runId, agentKey);
    outcome.id = 'msg_abcdef0123456789abcdef0123456789abcdef01';
    outcome.metadata.outcome.turn = 'ses_m1:idle_1';
    outcome.metadata.outcome.requestId = correction.requestId;
    await expect(workflowAgentResults(restarted.runtime.receiveAgentTurn)(outcome, NODE)).resolves.toBe('skipped');
    await restarted.runtime.resumeInterrupted();
    await prompted;
    const calls = machine.calls.filter(({ action }) => action === 'workflow-agent.follow-up');
    expect(calls.map(({ input }) => input)).toEqual([correction, correction]);
    await workflowAgentResults(restarted.runtime.receiveAgentTurn)(outcome, NODE);
    await workflowAgentResults(restarted.runtime.receiveAgentTurn)(invalid, NODE);
    await restarted.reported;
    const finished = await restarted.store.get(runId);
    expect(finished).toMatchObject({ state: 'completed', result: { ok: true } });
    expect(finished.agents[0].delivered?.turn).toBe('ses_m1:idle_1');
    await restarted.store.flush();
  });

  it('lets a local call finish while remote calls wait for machine capacity', async () => {
    const machine = fakeMachine({ busyStarts: 1_000 });
    const dataDir = await newDataDirectory();
    const { runtime, savedWhen, reported } = await setupRun(machine, dataDir, { maxConcurrentAgents: 1, slotRetryMs: 60_000 });
    const script = `export const meta = { name: 'mixed', description: 'Mixed targets' }
      return parallel([() => agent('remote', { target: { kind: 'node', node: 'island' } }), () => agent('local')]);`;
    const proposed = await runtime.executeAction('workflow.run', { script }, { sessionId: 'ses_parent', directory: dataDir });
    const localDone = savedWhen((run) => run.agents.some((agent) => agent.label === 'local' && agent.state === 'completed'));
    await runtime.approve({ runId: proposed.runId });
    try {
      await machine.when('workflow-agent.start');
      const current = await localDone;
      expect(current.agents.find((agent) => agent.label === 'remote')?.state).toBe('queued');
      await vi.waitFor(() => expect(runtime.hasRunnableWork(() => true)).toBe(false));
      expect(runtime.hasLiveRun()).toBe(true);
    } finally {
      await runtime.stop({ runId: proposed.runId });
      await reported;
    }
  });

  it('leaves the last start in the run budget for a local agent while a machine is full', async () => {
    const machine = fakeMachine({ busyStarts: 1_000 });
    const dataDir = await newDataDirectory();
    const { runtime, savedWhen, reported } = await setupRun(machine, dataDir, { maxAgentsPerRun: 1, slotRetryMs: 60_000 });
    const script = `export const meta = { name: 'last-start', description: 'One agent left' }
      return parallel([() => agent('remote', { target: { kind: 'node', node: 'island' } }), () => agent('local')]);`;
    const { runId } = await runtime.executeAction('workflow.run', { script }, { sessionId: 'ses_parent', directory: dataDir });
    const localDone = savedWhen((run) => run.agents.some((agent) => agent.label === 'local' && ['completed', 'failed'].includes(agent.state)));
    await runtime.approve({ runId });
    try {
      const current = await localDone;
      expect(current.agents.find((agent) => agent.label === 'local')).toMatchObject({ state: 'completed', result: 'local answer' });
      expect(current.agentsStarted).toBe(1);
    } finally {
      await runtime.stop({ runId });
      await reported;
    }
  });

  it('refuses an explicit local target when forking a named machine agent', async () => {
    const machine = fakeMachine();
    const script = `export const meta = { name: 'fork-test', description: 'Fork placement' }
      await agent('remote source', { id: 'source', target: { kind: 'node', node: 'island' } });
      return agent('fork', { forkFrom: 'source', target: { kind: 'local' } });`;
    const { first, runId, agentKey } = await startRemoteRun(machine, { script });
    const entry = outboxEntry(runId, agentKey);
    await workflowAgentResults(first.runtime.receiveAgentTurn)(entry, NODE);
    try {
      await Promise.race([first.reported, machine.when('workflow-agent.start', 2)]);
      expect(machine.calls.filter((call) => call.action === 'workflow-agent.start')).toHaveLength(1);
      const run = await first.store.get(runId);
      expect(run.agents[1]).toMatchObject({ state: 'failed', error: 'forkFrom runs on the machine of the agent it forks; drop target' });
    } finally {
      await first.runtime.shutdown();
    }
  });
});
