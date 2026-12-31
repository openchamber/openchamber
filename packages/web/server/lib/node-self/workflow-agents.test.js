import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ClientError } from '@opencode/client';
import { workflowAgentResults } from '../nodes/workflow-agents.js';
import { isActionDenied } from '../opencode/permission-rules.js';
import { createOpenChamberControlService } from '../openchamber-control/service.js';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createWorkflowAgentSessions } from '../workflows/agent-session.js';
import { createFakeOpenCode } from '../workflows/agent-session.test-support.js';
import { createWorkflowAgentRouter, MACHINE_AGENT_PATH, machineAgentRequestSchema } from '../workflows/machine-agents.js';
import { createWorkflowRuntime } from '../workflows/runtime.js';
import { createWorkflowRunStore } from '../workflows/store.js';
import { createSessionKnowledgeRuntime } from '../session-knowledge/runtime.js';
import { createDispatchOutboxStore } from './outbox.js';
import { createPoolMailbox } from '../pools/mailbox.js';
import { createPendingStarts } from './pending-starts.js';
import { createNodeWorkflowAgents, registerNodeWorkflowAgents, turnEntryId } from './workflow-agents.js';

const HUB = { hub: 'hub-server-id', hubLabel: 'laptop' };
const usage = { model: 'opencode-go/deepseek-v4.1-flash', usage: { cost: 0.01, input: 3, output: 2, reasoning: 0, cacheRead: 0, cacheWrite: 0 } };

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

const directories = [];
afterEach(async () => Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true }))));

const setup = async ({ dataDir, trackStart, schemaEnabled = async () => true, realSessions, syncTeam } = {}) => {
  if (!dataDir) {
    dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'node-workflow-agent-'));
    directories.push(dataDir);
  }
  const turnEnds = deferred();
  const wrote = deferred();
  const written = [];
  const held = new Map();
  const bound = [];
  const calls = [];
  const sessions = {
    start: async (input) => {
      calls.push(['start', input]);
      await input.onSession('ses_1');
      await input.admission.beforePrompt(null);
      await input.onPrompt(null);
      return { sessionId: 'ses_1', outcome: await turnEnds.promise };
    },
    followUp: async () => turnEnds.promise,
    attach: async (input) => {
      calls.push(['attach', input.afterIdleId]);
      return turnEnds.promise;
    },
    interrupt: async () => undefined,
    readUsage: async () => usage,
    sessionGone: async () => false,
  };
  const workflow = createWorkflowRuntime({
    agentSessions: realSessions ?? sessions,
    store: createWorkflowRunStore({ fsPromises: fs, path, dataDir }),
    postSynthetic: async () => undefined,
    fsPromises: fs,
    path,
  });
  const options = {
    dataDir, sessions: realSessions ?? sessions, schemaEnabled, syncTeam,
    holdAnswer: (sessionId, slot) => {
      const release = workflow.holdAnswer(sessionId, slot);
      held.set(sessionId, slot);
      return () => {
        release();
        if (held.get(sessionId) === slot) held.delete(sessionId);
      };
    },
    outbox: () => ({ write: async (entry) => { written.push(entry); wrote.resolve(); }, list: async () => [], ack: async () => 0 }),
    trackStart: trackStart ?? (async () => ({ bind: (id) => bound.push(id), release: () => undefined })),
    now: () => Date.parse('2026-12-06T10:00:00Z'),
  };
  return { agents: createNodeWorkflowAgents(options), options, workflow, dataDir, turnEnds, wrote, written, held, bound, calls };
};

const startRequest = machineAgentRequestSchema.parse({ action: 'workflow-agent.start', input: { runId: 'wf_run0000000001', agentKey: 'key1', requestId: 'request1', directory: '/home/u/project', title: 'Check', text: 'go', schema: { type: 'object' }, requireSlot: true } });

describe('workflow agents run for a hub', () => {
  it('keeps a worker from starting with stale authority when its instruction update fails', async () => {
    const opencode = createFakeOpenCode();
    const realSessions = createWorkflowAgentSessions({ ...opencode.options, pollMs: 5 });
    const { agents } = await setup({ realSessions, syncTeam: async () => false });
    try {
      const input = { ...startRequest.input, schema: undefined, runId: 'pool_a', team: { authority: 'Choose the fixtures.' } };
      await expect(agents.execute({ action: 'workflow-agent.start', input }, HUB)).rejects.toThrow(/instructions/);
      expect(opencode.state.prompts).toBe(0);
    } finally {
      agents.close();
      realSessions.stop();
    }
  });

  it('sets the team rules and current authority before admitting a remote squad prompt', async () => {
    const opencode = createFakeOpenCode();
    const entries = new Map();
    const knowledge = createSessionKnowledgeRuntime({
      readSessionMetadata: async () => opencode.state.metadata,
      instructionEntries: {
        put: async (_, __, key, value) => entries.set(key, value),
        remove: async (_, __, key) => entries.delete(key),
      },
    });
    const realSessions = createWorkflowAgentSessions({ ...opencode.options, pollMs: 5 });
    const { agents, wrote } = await setup({ realSessions, syncTeam: knowledge.syncTeam });
    const router = createWorkflowAgentRouter({ local: realSessions, machines: () => ({
      drain() {},
      call: (_, request) => agents.execute(machineAgentRequestSchema.parse(request), HUB),
    }) });
    try {
      const running = router.start({
        ...startRequest.input, schema: undefined, runId: 'pool_a', parentSessionId: 'ses_owner',
        directory: '/nodes/a1b2c3d4e5f6/home/u/project', signal: new AbortController().signal,
        admission: { team: { rules: 'Use a scratch folder.', authority: 'Choose the fixtures.' } },
        onSession() {}, readDelivered: () => ({ state: 'completed', text: 'ok', errorMessage: '' }),
      });
      await vi.waitFor(() => expect(opencode.state.prompts).toBe(1));
      expect(entries.get('openchamber.team-rules')).toBe('Use a scratch folder.');
      expect(entries.get('openchamber.authority')).toBe('You decide: Choose the fixtures.');
      opencode.reportTurn();
      await running;
      await wrote.promise;
    } finally {
      agents.close();
      realSessions.stop();
    }
  });

  it.each([false, true])('keeps a standby reply read-only with Squad tools, remote=%s', async remote => {
    const opencode = createFakeOpenCode();
    let pluginReads = 0;
    const realSessions = createWorkflowAgentSessions({ ...opencode.options, pollMs: 5, fetchImpl: async (url, init) => {
      const { pathname } = new URL(url);
      if (pathname === '/api/plugin' && ++pluginReads === 1) return Response.json({ data: [] });
      if (pathname === '/api/agent' && pluginReads < 2) return Response.json({ data: [] });
      return opencode.options.fetchImpl(url, init);
    } });
    const { agents, wrote } = await setup({ realSessions });
    const input = { ...startRequest.input, schema: undefined, runId: 'pool_1', readOnly: true, allowTools: ['edit', 'shell'] };
    try {
      const running = remote ? agents.execute({ action: 'workflow-agent.start', input }, HUB)
        : realSessions.start({ ...input, parentSessionId: 'ses_owner', signal: new AbortController().signal, onSession() {} });
      await vi.waitFor(() => expect(opencode.state.prompts).toBe(1));
      opencode.reportTurn();
      await running;
      if (remote) await wrote.promise;
      for (const action of ['edit', 'write', 'patch', 'shell', 'execute', 'subagent', 'question', 'openchamber_actions', 'openchamber_workflow']) {
        expect(isActionDenied(opencode.state.permissions, action), action).toBe(true);
      }
      for (const action of ['read', 'grep', 'glob', 'openchamber', 'openchamber_report']) {
        expect(isActionDenied(opencode.state.permissions, action), action).toBe(false);
      }
      const control = createOpenChamberControlService({ poolRuntime: { readCaller: async () => opencode.state } });
      for (const action of ['actions.run', 'browser.capture', 'knowledge.save', 'session.create', 'workflow.run']) {
        await expect(control.assertWorkerAction(action, { contextSessionId: 'ses_worker' })).rejects.toMatchObject({ statusCode: 403 });
      }
    } finally {
      agents.close();
      realSessions.stop();
    }
  });

  it.each([false, true])('restores reporting only for the legacy squad worker, remote=%s', async remote => {
    const opencode = createFakeOpenCode({ metadata: { openchamber: { kind: 'workflow-agent', poolId: 'pool_1' } } });
    const deny = { action: '*', resource: '*', effect: 'deny' };
    opencode.state.permissions = [deny];
    opencode.endTurn('{"summary":"Legacy report"}');
    const realSessions = createWorkflowAgentSessions({ ...opencode.options, pollMs: 5 });
    const { agents, wrote } = await setup({ realSessions });
    const input = { ...startRequest.input, schema: undefined, runId: 'pool_1', sessionId: 'ses_worker' };
    try {
      await expect(realSessions.followUp({ ...input, runId: 'pool_other', signal: new AbortController().signal })).rejects.toThrow('no longer belongs');
      expect(opencode.state.permissions).toEqual([deny]);
      const running = remote ? agents.execute({ action: 'workflow-agent.follow-up', input }, HUB)
        : realSessions.followUp({ ...input, signal: new AbortController().signal });
      await vi.waitFor(() => expect(opencode.state.prompts).toBe(1));
      opencode.reportTurn();
      await running;
      if (remote) await wrote.promise;
      expect(opencode.state.metadata.openchamber.poolFence).toBe(input.requestId);
      expect(opencode.state.permissions[0]).toEqual(deny);
      expect(isActionDenied(opencode.state.permissions, 'openchamber_report')).toBe(false);
      expect(isActionDenied(opencode.state.permissions, 'subagent')).toBe(true);
      expect(isActionDenied(opencode.state.permissions, 'edit')).toBe(true);
    } finally {
      agents.close();
      realSessions.stop();
    }
  });

  it.each([false, true])('tracks a new start only for a missing prompt after losing the reply, accepted=%s', async accepted => {
    const opencode = createFakeOpenCode();
    const reservations = createPendingStarts();
    let calls = 0;
    const realSessions = createWorkflowAgentSessions({ ...opencode.options, pollMs: 5, fetchImpl: async (url, init) => {
      if (String(url).endsWith('/prompt')) {
        calls++;
        if (accepted || calls > 1) opencode.state.records.unshift({ id: JSON.parse(init.body).id, type: 'user' });
        if (calls === 1) throw new Error('Lost reply');
      }
      return opencode.options.fetchImpl(url, init);
    } });
    const request = { ...startRequest, input: { ...startRequest.input, runId: 'pool_1', schema: undefined } };
    const { agents, wrote } = await setup({ realSessions, trackStart: () => reservations.reserve() });
    try {
      await expect(agents.execute(request, HUB)).rejects.toThrow();
      expect(reservations.outstanding(new Set())).toBe(0);
      await agents.execute(request, HUB);
      expect(calls).toBe(accepted ? 1 : 2);
      expect(reservations.outstanding(new Set())).toBe(accepted ? 0 : 1);
      opencode.reportTurn();
      await wrote.promise;
      expect(reservations.outstanding(new Set())).toBe(0);
    } finally {
      agents.close();
      realSessions.stop();
    }
  });

  it('does not start another watcher when a session check finishes after node shutdown', async () => {
    const { agents, options, calls, written } = await setup();
    const probing = deferred();
    const result = deferred();
    options.sessions.sessionGone = () => { probing.resolve(); return result.promise; };
    const attached = agents.execute({ action: 'workflow-agent.attach', input: { ...startRequest.input, sessionId: 'ses_1', afterIdleId: null } }, HUB);
    await probing.promise;
    agents.close();
    result.resolve(false);
    await expect(attached).rejects.toThrow();
    expect(calls).toEqual([]);
    expect(written).toEqual([]);
  });
  it.each([false, true])('reports a vanished session and preserves any accepted answer: %s', async (accepted) => {
    const { agents, options, written, workflow } = await setup();
    const receipt = await agents.execute(startRequest, HUB);
    if (accepted) await workflow.executeAction('workflow.answer', { answer: { ok: true } }, { sessionId: receipt.sessionId });
    options.sessions.sessionGone = async () => true;
    await agents.execute({ action: 'workflow-agent.attach', input: { ...startRequest.input, ...receipt } }, HUB);
    expect(written).toMatchObject([{ metadata: { state: 'error', outcome: { errorMessage: expect.stringContaining('ses_1') } } }]);
    expect(written[0].metadata.outcome.answer).toEqual(accepted ? { value: { ok: true } } : undefined);
    agents.close();
  });

  it('stops retrying a correction when OpenCode says its session is gone before admission', async () => {
    const { agents, options } = await setup();
    options.sessions.followUp = async () => { throw Object.assign(new Error('Session not found'), { _tag: 'SessionNotFoundError' }); };
    const router = createWorkflowAgentRouter({ local: options.sessions, machines: () => ({ call: (_, request) => agents.execute(request, HUB) }) });
    const signal = AbortSignal.timeout(1000);
    await expect(router.followUp({
      ...startRequest.input, directory: '/nodes/a1b2c3d4e5f6/home/u/project', sessionId: 'ses_1', signal,
    })).rejects.toMatchObject({ code: 'workflow_session_gone' });
    agents.close();
  });
  it('keeps a large workflow answer and later results deliverable on the same outbox page', async () => {
    const { options, dataDir, turnEnds } = await setup();
    const wrote = deferred();
    const outbox = createDispatchOutboxStore({ dataDir, now: options.now, onWrite: wrote.resolve });
    const agents = createNodeWorkflowAgents({ ...options, outbox: () => outbox });
    await agents.execute(startRequest, HUB);
    turnEnds.resolve({ state: 'completed', text: 'x'.repeat(8 * 1024 * 1024), errorMessage: '' });
    await wrote.promise;
    const [large] = await outbox.list(HUB.hub);
    await outbox.write({ ...large, id: turnEntryId(HUB.hub, 'ses_2:'), text: 'next' });

    const page = await outbox.page(HUB.hub, null);
    expect(page.entries).toHaveLength(2);
    expect(page.entries[0].text.indexOf('\n\n[Cut at 50000 characters')).toBe(50_000);
    expect(page.entries[1].text).toBe('next');
    agents.close();
  });

  it('answers once the prompt is in, and writes the turn with its schema answer to the outbox', async () => {
    const { agents, workflow, turnEnds, wrote, written, held, bound, calls } = await setup();
    await expect(agents.execute(startRequest, HUB)).resolves.toEqual({ sessionId: 'ses_1', afterIdleId: null });
    expect(calls[0][1]).toMatchObject({ parentSessionId: null, runId: 'wf_run0000000001', remoteOwner: HUB });
    expect(bound).toEqual(['ses_1']);

    await expect(workflow.executeAction('workflow.answer', { answer: { ok: true } }, { sessionId: 'ses_1' })).resolves.toMatchObject({ accepted: true });
    turnEnds.resolve({ state: 'completed', text: 'done', errorMessage: '' });
    await wrote.promise;
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({
      id: turnEntryId(HUB.hub, 'ses_1:'),
      hub: HUB.hub,
      recipient: { kind: 'workflow-agent', runId: 'wf_run0000000001', agentKey: 'key1' },
      text: 'done',
      metadata: { state: 'completed', outcome: { turn: 'ses_1:', answer: { value: { ok: true } }, usage } },
    });
    expect(held.has('ses_1')).toBe(false);
    agents.close();
  });

  it('follows one turn once however often the hub attaches', async () => {
    const { agents, turnEnds, wrote, written, calls } = await setup();
    const attach = { action: 'workflow-agent.attach', input: { runId: 'wf_run0000000001', agentKey: 'key1', directory: '/home/u/project', sessionId: 'ses_1', afterIdleId: 'idle_1' } };
    await agents.execute(attach, HUB);
    await agents.execute(attach, HUB);
    expect(calls.filter(([method]) => method === 'attach')).toHaveLength(1);
    turnEnds.resolve({ state: 'completed', text: 'done', errorMessage: '' });
    await wrote.promise;
    expect(written).toHaveLength(1);
    expect(written[0].id).toBe(turnEntryId(HUB.hub, 'ses_1:idle_1'));
    agents.close();
  });


  it('admits versioned read-only Squad work with a bound report channel and rejects a wrapped workflow', async () => {
    const { options, calls, turnEnds, wrote } = await setup();
    const app = express();
    const poolMailbox = createPoolMailbox(async () => {}, async () => true);
    const agents = registerNodeWorkflowAgents(app, { ...options, poolMailbox, hubOf: async () => HUB, agentsOff: async () => false });
    const send = input => request(app).post(MACHINE_AGENT_PATH).send({ action: 'node.squad.v1', input });
    try {
      await send(startRequest).expect(400);
      expect(calls).toHaveLength(0);
      const input = { ...startRequest.input, runId: 'pool_example', schema: undefined, readOnly: true };
      const response = await send({ action: 'workflow-agent.start', input }).expect(200);
      expect(poolMailbox.active(response.body.sessionId)).toBe(true);
      expect(calls[0][1]).toMatchObject({ runId: 'pool_example', readOnly: true });
      turnEnds.resolve({ state: 'completed', text: '', errorMessage: '' });
      await wrote.promise;
    } finally {
      agents.close();
    }
  });

  it.each(['/nodes/a1b2c3d4e5f6/repo', '/spaces/isolated/repo'])('refuses a directory key in the HTTP body: %s', async (directory) => {
    const { options, calls } = await setup();
    const app = express();
    const agents = registerNodeWorkflowAgents(app, { ...options, hubOf: async () => HUB, agentsOff: async () => false });
    const refused = await request(app).post(MACHINE_AGENT_PATH).send({ ...startRequest, input: { ...startRequest.input, directory } }).expect(400);
    expect(refused.body.code).toBe('no_transit');
    expect(calls).toEqual([]);
    agents.close();
  });

  it('refuses schema placement before creating a session if Workflows is off', async () => {
    const { agents, calls } = await setup({ schemaEnabled: async () => false });
    await expect(agents.execute(startRequest, HUB)).rejects.toMatchObject({ code: 'workflow_schema_unavailable' });
    expect(calls).toEqual([]);
    agents.close();
  });

  it('recovers a schema answer that was accepted before a machine restart', async () => {
    const first = await setup();
    const receipt = await first.agents.execute(startRequest, HUB);
    await expect(first.workflow.executeAction('workflow.answer', { answer: { survived: true } }, { sessionId: receipt.sessionId })).resolves.toMatchObject({ accepted: true });
    first.agents.close();
    first.turnEnds.resolve({ state: 'completed', text: 'turn ended later', errorMessage: '' });

    const restored = await setup({ dataDir: first.dataDir });
    await restored.agents.execute({
      action: 'workflow-agent.attach',
      input: { ...startRequest.input, ...receipt },
    }, HUB);
    restored.turnEnds.resolve({ state: 'completed', text: 'turn ended later', errorMessage: '' });
    await restored.wrote.promise;
    expect(restored.written[0].metadata.outcome.answer).toEqual({ value: { survived: true } });
    restored.agents.close();
  });

  it.each(['before prompt admission', 'after prompt admission', 'after the machine returned its receipt'])('recovers the same session and turn after a lost start %s', async (interruption) => {
    const sessions = new Set();
    const prompts = new Set();
    const attemptedPromptIds = [];
    let interrupt = interruption !== 'after the machine returned its receipt';
    const realSessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (route) => `http://localhost:4096${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      fetchImpl: async () => Response.json({}),
      createClient: () => ({
        session: {
          create: async ({ id }) => {
            const sessionId = id ?? `ses_${sessions.size + 1}`;
            sessions.add(sessionId);
            return { id: sessionId };
          },
          prompt: async ({ id }) => {
            attemptedPromptIds.push(id);
            if (!interrupt || interruption === 'after prompt admission') prompts.add(id);
            if (interrupt) throw new Error('connection lost');
          },
        },
        message: { list: async () => ({ data: prompts.size ? [{ id: 'idle_after', type: 'idle' }] : [] }) },
      }),
    });
    const first = await setup({ realSessions });
    if (interrupt) await expect(first.agents.execute(startRequest, HUB)).rejects.toThrow('connection lost');
    else await first.agents.execute(startRequest, HUB);
    first.agents.close();

    interrupt = false;
    const restarted = await setup({ realSessions, dataDir: first.dataDir });
    const receipt = await restarted.agents.execute(startRequest, HUB);
    expect(receipt).toEqual({ sessionId: [...sessions][0], afterIdleId: null });
    expect(sessions.size).toBe(1);
    expect(prompts.size).toBe(1);
    expect(attemptedPromptIds[0]).toEqual(expect.any(String));
    expect(new Set(attemptedPromptIds).size).toBe(1);
    restarted.agents.close();
    realSessions.stop();
  });

  it("tells a hub's workflow agent its own folder here before its prompt, and that the hub's paths are not on this computer", async () => {
    const order = [];
    const realSessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (route) => `http://localhost:4096${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      fetchImpl: async (url, init) => {
        if (String(url).endsWith('/synthetic')) order.push(['note', JSON.parse(init.body).text]);
        return Response.json({});
      },
      createClient: () => ({
        session: {
          create: async ({ id }) => ({ id: id ?? 'ses_1' }),
          prompt: async () => { order.push(['prompt']); },
        },
        message: { list: async () => ({ data: [{ id: 'idle_after', type: 'idle' }] }) },
      }),
    });
    const { agents } = await setup({ realSessions });
    await agents.execute(startRequest, HUB);
    expect(order.map(([kind]) => kind)).toEqual(['note', 'prompt']);
    expect(order[0][1]).toContain('Your working directory on this computer is "/home/u/project"');
    expect(order[0][1]).toContain('The agent that started you runs on laptop');
    agents.close();
    realSessions.stop();
  });

  it('reuses the original cursor and prompt ID for an uncertain follow-up', async () => {
    const attempted = [];
    const prompts = new Set();
    const correction = machineAgentRequestSchema.parse({
      action: 'workflow-agent.follow-up',
      input: { ...startRequest.input, requestId: 'request2', sessionId: 'ses_1', text: 'try again' },
    });
    const realSessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (route) => `http://localhost:4096${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      fetchImpl: async () => Response.json({}),
      createClient: () => ({
        session: {
          prompt: async (input) => {
            attempted.push(input);
            prompts.add(input.id);
            if (attempted.length === 1) throw new ClientError('Transport');
          },
        },
        message: { list: async () => ({ data: [{ id: attempted.length ? 'idle_after_retry' : 'idle_first', type: 'idle' }] }) },
      }),
    });
    const first = await setup({ realSessions });
    await expect(first.agents.execute(correction, HUB)).rejects.toBeInstanceOf(ClientError);
    first.agents.close();
    const restarted = await setup({ realSessions, dataDir: first.dataDir });
    await expect(restarted.agents.execute(correction, HUB)).resolves.toEqual({ afterIdleId: 'idle_first' });
    expect(attempted).toHaveLength(2);
    expect(attempted[0]).toMatchObject({ sessionID: 'ses_1', id: expect.any(String) });
    expect(attempted[0]).toEqual(attempted[1]);
    expect(prompts.size).toBe(1);
    restarted.agents.close();
    realSessions.stop();
  });

  it('interrupts a prompt in flight by request id', async () => {
    const enteredPrompt = deferred();
    const continuePrompt = deferred();
    const interrupted = [];
    const realSessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (route) => `http://localhost:4096${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: {
          create: async () => ({ id: 'ses_1' }),
          prompt: async () => { enteredPrompt.resolve(); await continuePrompt.promise; },
          interrupt: async ({ sessionID }) => { interrupted.push(sessionID); },
        },
        message: { list: async () => ({ data: [] }) },
      }),
    });
    const first = await setup({ realSessions });
    const starting = first.agents.execute(startRequest, HUB);
    const stopped = expect(starting).rejects.toMatchObject({ code: 'workflow_admission_cancelled' });
    await enteredPrompt.promise;
    const cancel = { action: 'workflow-agent.cancel-admission', input: { directory: startRequest.input.directory, requestId: startRequest.input.requestId } };
    try {
      await expect(first.agents.execute(cancel, HUB)).resolves.toEqual({ cancelled: true });
      expect(interrupted).toContain('ses_1');
    } finally {
      continuePrompt.resolve();
    }
    await stopped;
    first.agents.close();
    realSessions.stop();
  });

  it('returns the final text part of a coordinated member through the machine outbox', async () => {
    const opencode = createFakeOpenCode();
    const realSessions = createWorkflowAgentSessions({ ...opencode.options, pollMs: 5 });
    const { agents, wrote, written } = await setup({ realSessions });
    try {
      const input = { ...startRequest.input, runId: 'pool_1', schema: undefined, handoff: true };
      await agents.execute({ action: 'workflow-agent.start', input }, HUB);
      opencode.endTurn('Earlier');
      opencode.state.records[1].content.push({ type: 'text', text: '  Delivered  ' });
      await wrote.promise;
      const received = vi.fn(async () => true);
      await expect(workflowAgentResults(received)(written[0], { id: 'node' })).resolves.toBe('delivered');
      expect(received.mock.calls[0][0].outcome).toMatchObject({ state: 'completed', text: 'Delivered', idleId: 'idle_1' });
    } finally {
      agents.close();
      realSessions.stop();
    }
  });

  it('keeps a pool worker on its claim across a restart while its command runs, and sends only the report', async () => {
    const opencode = createFakeOpenCode({ metadata: { openchamber: { kind: 'workflow-agent', poolId: 'pool_1' } } });
    opencode.state.jobs = [opencode.job()];
    const realSessions = createWorkflowAgentSessions({ ...opencode.options, pollMs: 5 });
    const start = { ...startRequest, input: { ...startRequest.input, runId: 'pool_1', schema: undefined } };
    const first = await setup({ realSessions });
    const receipt = await first.agents.execute(start, HUB);
    opencode.endTurn('Waiting for the tests');
    await opencode.turnHeld();
    first.agents.close();
    expect(first.written).toEqual([]);

    const restarted = await setup({ realSessions, dataDir: first.dataDir });
    await restarted.agents.execute({ action: 'workflow-agent.attach', input: { ...start.input, ...receipt } }, HUB);
    await opencode.turnHeld();
    expect(restarted.written).toEqual([]);
    opencode.state.jobs = [];
    opencode.reportTurn();
    opencode.state.records[1].tokens = { input: 9200, output: 600, reasoning: 200, cache: { read: 10000, write: 0 } };
    await restarted.wrote.promise;
    expect(restarted.written).toMatchObject([{ text: 'Tests passed.', metadata: { state: 'completed', outcome: { idleId: 'idle_2', usage: { usage: { cost: 0.5 } } } } }]);
    const received = vi.fn(async () => true);
    const accept = workflowAgentResults(received);
    const entry = JSON.parse(JSON.stringify(restarted.written[0]));
    await expect(accept(entry, { id: 'node' })).resolves.toBe('delivered');
    expect(received.mock.calls[0][0].outcome).toMatchObject({ text: 'Tests passed.', context: 'Context: 20k · 0 compactions' });
    delete entry.metadata.outcome.context;
    await expect(accept(entry, { id: 'node' })).resolves.toBe('delivered');
    expect(received.mock.calls[1][0].outcome.context).toBeUndefined();
    await vi.waitFor(async () => expect(await restarted.agents.execute({
      action: 'workflow-agent.attach', input: { ...start.input, ...receipt },
    }, HUB)).toEqual({ armed: false }));
    await restarted.agents.execute({ action: 'workflow-agent.cancel-admission', input: start.input }, HUB);
    expect(opencode.state.interrupts).toBe(0);
    expect(restarted.written).toHaveLength(1);
    restarted.agents.close();
    realSessions.stop();
  });

  it('reports a held pool worker to the hub when the hub interrupts it', async () => {
    const opencode = createFakeOpenCode();
    opencode.state.jobs = [opencode.job()];
    const realSessions = createWorkflowAgentSessions({ ...opencode.options, pollMs: 5 });
    const { agents, written } = await setup({ realSessions });
    const receipt = await agents.execute({ ...startRequest, input: { ...startRequest.input, runId: 'pool_1', schema: undefined } }, HUB);
    opencode.endTurn('Waiting for the tests');
    await opencode.turnHeld();
    expect(written).toEqual([]);
    await agents.execute({ action: 'workflow-agent.interrupt', input: { directory: '/home/u/project', sessionId: receipt.sessionId } }, HUB);
    await vi.waitFor(() => expect(written).toMatchObject([{ text: 'Waiting for the tests' }]));
    expect(opencode.state.cancelled).toEqual(['job_1']);
    agents.close();
    realSessions.stop();
  });
});
