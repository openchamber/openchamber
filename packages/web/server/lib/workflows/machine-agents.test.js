import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createOutboxReader } from '../nodes/outbox-reader.js';
import { workflowAgentResults } from '../nodes/workflow-agents.js';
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
    const placed = [];
    const prompted = deferred();

    const started = router.start({
      directory: '/work/project', parentSessionId: 'ses_parent', runId: 'wf_run0000000001', agentKey: 'key1', title: 'Remote', text: 'go',
      requestId: 'start1',
      target: { kind: 'node', node: 'island' }, signal: neverAborted(),
      onPlaced: (placement) => { placed.push(placement); },
      onSession: () => undefined,
      onPrompt: (afterIdleId) => { prompted.resolve(afterIdleId); },
    });
    await expect(prompted.promise).resolves.toBeNull();
    router.takeTurn(NODE.id, 'ses_m1:', { state: 'completed', text: 'remote answer', errorMessage: '' });
    await expect(started).resolves.toEqual({ sessionId: 'ses_m1', outcome: { state: 'completed', text: 'remote answer', errorMessage: '' } });
    expect(placed).toEqual([{ nodeId: NODE.id, name: NODE.name, directory: KEY }]);
    expect(machine.calls[0]).toMatchObject({ action: 'workflow-agent.start', input: { directory: '/home/u/project', runId: 'wf_run0000000001', agentKey: 'key1', requireSlot: true } });

    const followed = router.followUp({ directory: KEY, sessionId: 'ses_m1', runId: 'wf_run0000000001', agentKey: 'key1', requestId: 'follow1', text: 'again', signal: neverAborted() });
    await machine.when('workflow-agent.follow-up');
    router.takeTurn(NODE.id, 'ses_m1:idle_1', { state: 'completed', text: 'second', errorMessage: '', answer: { value: { ok: true } } });
    await expect(followed).resolves.toMatchObject({ text: 'second', answer: { value: { ok: true } } });

    const attached = router.attach({ directory: KEY, sessionId: 'ses_m1', afterIdleId: 'idle_1', runId: 'wf_run0000000001', agentKey: 'key1', signal: neverAborted() });
    await machine.when('workflow-agent.attach');
    router.takeTurn(NODE.id, 'ses_m1:idle_1', { state: 'completed', text: 'third', errorMessage: '' });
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
    const prompted = deferred();
    const remote = router.start({
      directory: '/work/project', parentSessionId: null, runId: 'wf_run0000000001', agentKey: 'key1', title: 'Remote', text: 'go', target: { kind: 'node', node: 'island' }, signal: neverAborted(),
      requestId: 'start1',
      onSession: () => undefined, onPrompt: () => { prompted.resolve(); },
    });
    await expect(router.start({ directory: '/work/project', parentSessionId: null, title: 'Local', text: 'go', signal: neverAborted(), onSession: () => undefined }))
      .resolves.toMatchObject({ sessionId: 'ses_local' });
    await prompted.promise;
    router.takeTurn(NODE.id, 'ses_m1:', { state: 'completed', text: 'done', errorMessage: '' });
    await expect(remote).resolves.toMatchObject({ sessionId: 'ses_m1' });
    const starts = machine.calls.filter((call) => call.action === 'workflow-agent.start');
    expect(starts).toHaveLength(3);
    expect(starts.every((call) => call.input.requireSlot === true)).toBe(true);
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

const setupRun = async (machine, dataDir, { fsPromises = fs, maxConcurrentAgents, maxAgentsPerRun, local = fakeLocal(), slotRetryMs, cancellationRetryMs } = {}) => {
  const store = createWorkflowRunStore({ fsPromises, path, dataDir });
  const saves = [];
  const save = store.save;
  store.save = async (run, delivery) => {
    await save(run, delivery);
    for (const watcher of saves) watcher.check(run);
  };
  const savedWhen = (check) => {
    const watcher = signalWhen(check);
    saves.push(watcher);
    return watcher.promise;
  };
  const reported = deferred();
  const reports = [];
  const router = createWorkflowAgentRouter({ local, machines: () => machine.port, slotRetryMs });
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
    cancellationRetryMs,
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
  it('retries a failed receipt write and only then lets the outbox acknowledge it', async () => {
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
    fail = true;
    const results = await Promise.allSettled([received(entry, NODE), received(entry, NODE)]);
    expect(results.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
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

    await reader.drain(NODE.id);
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
    const outcome = { state: 'completed', text: 'already saved', errorMessage: '' };
    const address = { directory: KEY, runId: 'wf_test0001', agentKey: 'key1', signal: neverAborted() };
    router.takeTurn(NODE.id, 'ses_m1:', outcome);
    await expect(router.start({ ...address, requestId: 'start', parentSessionId: null, title: 'Agent', text: 'go', onSession: () => {} }))
      .resolves.toEqual({ sessionId: 'ses_m1', outcome });
    router.takeTurn(NODE.id, 'ses_m1:idle_1', outcome);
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

  it.each(['while running', 'after restarting', 'until the machine is removed', 'until the user forces deletion'])('keeps cancellation retryable %s', async (retry) => {
    const machine = fakeMachine();
    const originalCall = machine.port.call;
    let unavailable = true;
    let registered = true;
    const inFlight = deferred();
    machine.port.isKnown = async () => registered;
    machine.port.call = async (...args) => {
      const result = await originalCall(...args);
      if (args[1].action === 'workflow-agent.start') {
        throw new OpenChamberControlError('Response lost', 503, { code: 'node_unreachable' });
      }
      if (args[1].action === 'workflow-agent.cancel-admission') {
        if (unavailable) throw new OpenChamberControlError('Offline', 503, { code: 'node_unreachable' });
        if (retry === 'until the user forces deletion') await inFlight.promise;
        return { cancelled: true };
      }
      return result;
    };
    const dataDir = await newDataDirectory();
    const first = await setupRun(machine, dataDir, { slotRetryMs: 60_000, cancellationRetryMs: retry === 'after restarting' ? 60_000 : 20 });
    const { runtime, reported } = first;
    const { runId } = await runtime.executeAction('workflow.run', { script: remoteScript }, { sessionId: 'ses_parent', directory: dataDir });
    await runtime.approve({ runId });
    await machine.when('workflow-agent.start');
    const initial = machine.calls[0].input;
    expect((await readRunFile(dataDir, runId)).agents[0].sessionId).toBeUndefined();
    await runtime.stop({ runId });
    await reported;
    await machine.when('workflow-agent.cancel-admission');
    const sent = {
      nodeId: NODE.id, action: 'workflow-agent.cancel-admission', input: { directory: initial.directory, requestId: initial.requestId },
    };
    expect(machine.calls).toContainEqual(sent);
    expect((await readRunFile(dataDir, runId)).pendingAgentCancellations).toEqual([{ directory: KEY, requestId: initial.requestId }]);
    await expect(runtime.remove({ runId })).rejects.toMatchObject({ statusCode: 409 });
    const next = retry === 'after restarting' ? await setupRun(machine, dataDir) : first;
    if (next !== first) await first.runtime.shutdown();
    registered = retry !== 'until the machine is removed';
    unavailable = !registered;
    if (retry === 'until the user forces deletion') {
      await machine.when('workflow-agent.cancel-admission', 2);
      try {
        await expect(runtime.remove({ runId, force: true })).resolves.toEqual({ runId, removed: true });
      } finally {
        inFlight.resolve();
      }
      await new Promise(setImmediate);
      await next.store.flush();
      expect(await next.store.get(runId)).toBeNull();
      await next.runtime.shutdown();
      return;
    }
    const cleared = next.savedWhen((run) => run.state === 'stopped' && !run.pendingAgentCancellations?.length);
    if (next !== first) await next.runtime.start();
    await cleared;
    expect(machine.calls.filter(({ action }) => action === 'workflow-agent.cancel-admission').at(-1)).toEqual(sent);
    if (!registered) await expect(next.runtime.remove({ runId })).resolves.toMatchObject({ removed: true });
    await next.runtime.shutdown();
  });

  it('does not acknowledge Stop until the stop intent and admission id are on disk', async () => {
    const machine = fakeMachine();
    const originalCall = machine.port.call;
    machine.port.call = async (...args) => {
      const result = await originalCall(...args);
      if (args[1].action === 'workflow-agent.start' || args[1].action === 'workflow-agent.cancel-admission') {
        throw new OpenChamberControlError('Offline', 503, { code: 'node_unreachable' });
      }
      return result;
    };
    const enteredWrite = deferred();
    const releaseWrite = deferred();
    const rename = async (from, to) => {
      if (from.endsWith('.tmp')) {
        const next = JSON.parse(await fs.readFile(from, 'utf8'));
        if (next.stopRequested) {
          enteredWrite.resolve(next);
          await releaseWrite.promise;
        }
      }
      await fs.rename(from, to);
    };
    const dataDir = await newDataDirectory();
    const first = await setupRun(machine, dataDir, { fsPromises: { ...fs, rename }, slotRetryMs: 60_000 });
    const { runId } = await first.runtime.executeAction('workflow.run', { script: remoteScript }, { sessionId: 'ses_parent', directory: dataDir });
    await first.runtime.approve({ runId });
    await machine.when('workflow-agent.start');
    const stop = first.runtime.stop({ runId });
    let checkpoint;
    try {
      const write = enteredWrite.promise.then((saved) => { checkpoint = saved; return 'writing'; });
      expect(await Promise.race([write, stop.then(() => 'acknowledged')])).toBe('writing');
      expect(checkpoint.pendingAgentCancellations).toEqual([{ directory: KEY, requestId: machine.calls[0].input.requestId }]);
    } finally {
      releaseWrite.resolve();
      await stop;
      await first.reported;
      await first.runtime.shutdown();
    }

    const file = path.join(dataDir, 'workflow-runs', `${runId}.json`);
    await fs.writeFile(file, JSON.stringify(checkpoint));
    const restored = await setupRun(machine, dataDir);
    await restored.runtime.start();
    await restored.runtime.resumeInterrupted();
    expect(await restored.store.get(runId)).toMatchObject({ state: 'stopped' });
    expect(machine.calls.filter(({ action }) => action === 'workflow-agent.start')).toHaveLength(1);
    await restored.runtime.shutdown();
  });

  it.each(['finish', 'stop'])('keeps the committed start through two hub restarts before the cursor to %s', async (ending) => {
    const machine = fakeMachine();
    const { first, dataDir, runId, agentKey } = await startRemoteRun(machine, { maxAgentsPerRun: 1 });
    const initial = (await readRunFile(dataDir, runId));
    delete initial.agents[0].afterIdleId;
    delete initial.agents[0].turnAttempt;
    const originalRequest = machine.calls[0].input;
    const originalCall = machine.port.call;
    let reply = false;
    machine.port.call = async (...args) => {
      const response = await originalCall(...args);
      if (args[1].action === 'workflow-agent.start') {
        if (!reply) await new Promise(() => {});
        return { sessionId: 'ses_m1', afterIdleId: null };
      }
      if (args[1].action === 'workflow-agent.cancel-admission') return { cancelled: true };
      return response;
    };
    await first.runtime.shutdown();
    const file = path.join(dataDir, 'workflow-runs', `${runId}.json`);
    await fs.writeFile(file, JSON.stringify(initial));
    await fs.rm(path.join(dataDir, 'workflow-runs', `${runId}.state`), { force: true });

    const recovering = await setupRun(machine, dataDir, { maxAgentsPerRun: 1 });
    await recovering.runtime.start();
    await recovering.runtime.resumeInterrupted();
    await machine.when('workflow-agent.start', 2);
    const checkpoint = await readRunFile(dataDir, runId);
    expect(checkpoint.agentsStarted).toBe(1);
    expect(checkpoint.agents[0].sessionId).toBe('ses_m1');
    await recovering.runtime.shutdown();

    reply = ending === 'finish';
    const restarted = await setupRun(machine, dataDir, { maxAgentsPerRun: 1 });
    await restarted.runtime.start();
    await restarted.runtime.resumeInterrupted();
    await machine.when('workflow-agent.start', 3);
    expect(machine.calls.filter(({ action }) => action === 'workflow-agent.start').map(({ input }) => input.requestId))
      .toEqual([originalRequest.requestId, originalRequest.requestId, originalRequest.requestId]);
    if (ending === 'finish') {
      const entry = outboxEntry(runId, agentKey);
      entry.metadata.outcome.requestId = originalRequest.requestId;
      await workflowAgentResults(restarted.runtime.receiveAgentTurn)(entry, NODE);
      await restarted.reported;
      expect(await restarted.store.get(runId)).toMatchObject({ state: 'completed', agentsStarted: 1, result: { ok: true } });
    } else {
      await restarted.runtime.stop({ runId });
      await machine.when('workflow-agent.cancel-admission');
      await restarted.reported;
      expect(await restarted.store.get(runId)).toMatchObject({ state: 'stopped', agentsStarted: 1 });
    }
    await restarted.runtime.shutdown();
  });

  it('replays a pending schema correction on the same session after a hub restart', async () => {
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
    expect((await readRunFile(dataDir, runId)).agents[0].pendingFollowUp).toMatchObject({ text: correction.text, attempt: 2 });
    await first.runtime.shutdown();

    const restarted = await setupRun(machine, dataDir);
    await restarted.runtime.start();
    const prompted = restarted.savedWhen((run) => run.agents[0]?.afterIdleId === 'idle_1');
    await restarted.runtime.resumeInterrupted();
    await prompted;
    const calls = machine.calls.filter(({ action }) => action === 'workflow-agent.follow-up');
    expect(calls.map(({ input }) => input)).toEqual([correction, correction]);
    const outcome = outboxEntry(runId, agentKey);
    outcome.id = 'msg_abcdef0123456789abcdef0123456789abcdef01';
    outcome.metadata.outcome.turn = 'ses_m1:idle_1';
    outcome.metadata.outcome.requestId = correction.requestId;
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
