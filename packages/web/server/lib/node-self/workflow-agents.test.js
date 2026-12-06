import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ClientError } from '@opencode/client';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { createWorkflowAgentSessions } from '../workflows/agent-session.js';
import { MACHINE_AGENT_PATH, machineAgentRequestSchema } from '../workflows/machine-agents.js';
import { createWorkflowRuntime } from '../workflows/runtime.js';
import { createWorkflowRunStore } from '../workflows/store.js';
import { createSlotReservations } from './slots.js';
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

const setup = async ({ dataDir, reserveSlot, schemaEnabled = async () => true, realSessions } = {}) => {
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
    dataDir, sessions: realSessions ?? sessions, schemaEnabled,
    holdAnswer: (sessionId, slot) => {
      const release = workflow.holdAnswer(sessionId, slot);
      held.set(sessionId, slot);
      return () => {
        release();
        if (held.get(sessionId) === slot) held.delete(sessionId);
      };
    },
    outbox: () => ({ write: async (entry) => { written.push(entry); wrote.resolve(); }, list: async () => [], ack: async () => 0 }),
    reserveSlot: reserveSlot ?? (async () => ({ bind: (id) => bound.push(id), release: () => undefined })),
    now: () => Date.parse('2026-12-06T10:00:00Z'),
  };
  return { agents: createNodeWorkflowAgents(options), options, workflow, dataDir, turnEnds, wrote, written, held, bound, calls };
};

const startRequest = machineAgentRequestSchema.parse({ action: 'workflow-agent.start', input: { runId: 'wf_run0000000001', agentKey: 'key1', requestId: 'request1', directory: '/home/u/project', title: 'Check', text: 'go', schema: { type: 'object' }, requireSlot: true } });

describe('workflow agents run for a hub', () => {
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

  it('refuses a start when every slot is taken, before making a session', async () => {
    const reservations = createSlotReservations();
    const { agents, calls } = await setup({ reserveSlot: () => reservations.reserve(async () => ({ total: 1, free: 0 })) });
    await expect(agents.execute(startRequest, HUB)).rejects.toMatchObject({ code: 'no_free_slot', statusCode: 409 });
    expect(calls).toEqual([]);
    agents.close();
  });

  it.each(['/nodes/a1b2c3d4e5f6/repo', '/spaces/isolated/repo'])('refuses a directory key in the HTTP body: %s', async (directory) => {
    const { options, calls } = await setup();
    const app = express();
    const agents = registerNodeWorkflowAgents(app, { ...options, hubOf: async () => HUB });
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
    expect(attemptedPromptIds.every((id) => typeof id === 'string' && id === attemptedPromptIds[0])).toBe(true);
    restarted.agents.close();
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
    await expect(first.agents.execute(correction, HUB)).rejects.toMatchObject({ code: 'workflow_admission_unconfirmed' });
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

  it('does not repeat a native fork when OpenCode lost its generated id', async () => {
    const fork = machineAgentRequestSchema.parse({
      action: 'workflow-agent.start',
      input: { ...startRequest.input, forkFromSessionId: 'ses_source' },
    });
    let forks = 0;
    let prompts = 0;
    const realSessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (route) => `http://localhost:4096${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      createClient: () => ({
        session: {
          get: async ({ sessionID }) => ({ id: sessionID }),
          fork: async () => { forks += 1; throw new ClientError('Transport'); },
          prompt: async () => { prompts += 1; },
        },
      }),
    });
    const first = await setup({ realSessions });
    await expect(first.agents.execute(fork, HUB)).rejects.toMatchObject({ code: 'workflow_admission_unconfirmed' });
    first.agents.close();
    const restarted = await setup({ realSessions, dataDir: first.dataDir });
    await expect(restarted.agents.execute(fork, HUB)).rejects.toMatchObject({ code: 'workflow_fork_uncertain' });
    expect(forks).toBe(1);
    expect(prompts).toBe(0);
    restarted.agents.close();
    realSessions.stop();
  });

  it('interrupts a prompt in flight by request id and refuses a late replay after restart', async () => {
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
    const restarted = await setup({ realSessions, dataDir: first.dataDir });
    await expect(restarted.agents.execute(startRequest, HUB)).rejects.toMatchObject({ code: 'workflow_admission_cancelled' });
    restarted.agents.close();
    realSessions.stop();
  });

  it('keeps a cancellation that arrives before the delayed start request', async () => {
    const { agents, calls, bound } = await setup();
    const { directory, requestId } = startRequest.input;
    await agents.execute({ action: 'workflow-agent.cancel-admission', input: { directory, requestId } }, HUB);
    await expect(agents.execute(startRequest, HUB)).rejects.toMatchObject({ code: 'workflow_admission_cancelled' });
    expect(calls).toEqual([]);
    expect(bound).toEqual([]);
    agents.close();
  });

  it.each(['interrupts', 'confirms the session is gone'])('keeps the cancellation marker until OpenCode %s', async (recovery) => {
    let available = false;
    let interrupts = 0;
    const realSessions = createWorkflowAgentSessions({
      buildOpenCodeUrl: (route) => `http://localhost:4096${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub: { subscribeEvent: () => () => {} },
      fetchImpl: async () => Response.json({}),
      createClient: () => ({
        session: {
          create: async () => ({ id: 'ses_1' }),
          prompt: async () => undefined,
          interrupt: async () => {
            interrupts += 1;
            if (!available || recovery !== 'interrupts') throw new ClientError('Transport');
          },
          get: async () => {
            if (!available) throw new ClientError('Transport');
            throw { _tag: 'SessionNotFoundError' };
          },
        },
        message: { list: async () => ({ data: [] }) },
      }),
    });
    const first = await setup({ realSessions });
    const app = express();
    const agents = registerNodeWorkflowAgents(app, { ...first.options, hubOf: async () => HUB });
    const { requestId, directory } = startRequest.input;
    const cancel = { action: 'workflow-agent.cancel-admission', input: { requestId, directory } };
    try {
      await request(app).post(MACHINE_AGENT_PATH).send(startRequest).expect(200);
      await request(app).post(MACHINE_AGENT_PATH).send(cancel).expect(503);
      const late = await request(app).post(MACHINE_AGENT_PATH).send(startRequest).expect(409);
      expect(late.body.code).toBe('workflow_admission_cancelled');
      available = true;
      const confirmed = await request(app).post(MACHINE_AGENT_PATH).send(cancel).expect(200);
      expect(confirmed.body).toEqual({ cancelled: true });
      expect(interrupts).toBe(2);
    } finally {
      agents.close();
      first.agents.close();
      realSessions.stop();
    }
  });
});
