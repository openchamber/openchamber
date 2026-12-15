import crypto from 'node:crypto';

import express from 'express';
import { z } from 'zod';

import { capAnswerText } from '../dispatch-results/result-text.js';
import { AGENTS_OFF } from '../nodes/agent-actions.js';
import { NO_TRANSIT } from '../nodes/no-transit.js';
import { isSpaceKey, isUnderNodesRoot } from '../nodes/paths.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isSessionNotFound } from '../openchamber-sessions/session-metadata-store.js';
import type { Application, Request } from '../shared/http-contracts.js';
import { WORKFLOW_PARKED, WorkflowAgentStopped } from '../workflows/agent-session.js';
import type { AnswerSlot, PromptAdmission, WorkflowAgentSessions, WorkflowSchema, WorkflowTurnOutcome } from '../workflows/contracts.js';
import { MACHINE_AGENT_PATH, agentTurnKey, machineAgentRequestSchema } from '../workflows/machine-agents.js';
import type { TurnFields } from '../workflows/machine-agents.js';
import type { DispatchOutboxStore, OutboxEntry } from './outbox.js';
import type { HubCaller, ReadAgentsOff } from './routes.js';
import type { SlotReservation } from './slots.js';
import { openMachineWorkflowTurn } from './workflow-turn-store.js';
import type { createPoolMailbox } from '../pools/mailbox.js';

const failureFieldsSchema = z.object({ statusCode: z.number().int().min(400).max(599).optional().catch(undefined), code: z.string().optional().catch(undefined) });

type AgentRequest = z.infer<typeof machineAgentRequestSchema>;

interface FailureBody {
  error: string;
  code?: string;
}

type InputOf<Action extends AgentRequest['action']> = Extract<AgentRequest, { action: Action }>['input'];
type AttachInput = InputOf<'workflow-agent.attach'>;
type SessionInput = InputOf<'workflow-agent.usage'>;
type CancellationInput = InputOf<'workflow-agent.cancel-admission'>;
type AdmissionRequest = Extract<AgentRequest, { action: 'workflow-agent.start' | 'workflow-agent.follow-up' }>;
type AdmissionReceipt = { sessionId: string; afterIdleId: string | null };
type TurnFile = Awaited<ReturnType<typeof openMachineWorkflowTurn>>;

type Sessions = Pick<WorkflowAgentSessions, 'start' | 'followUp' | 'attach' | 'interrupt' | 'readUsage' | 'sessionGone'>;

interface Turn {
  hub: string;
  runId: string;
  agentKey: string;
  directory: string;
  title: string;
  schema: WorkflowSchema | undefined;
  requestId?: string | undefined;
}

export interface NodeWorkflowAgentsOptions {
  poolMailbox?: ReturnType<typeof createPoolMailbox>;
  dataDir: string;
  sessions: Sessions;
  holdAnswer: (sessionId: string, slot: AnswerSlot) => () => void;
  outbox: () => DispatchOutboxStore | null;
  reserveSlot: () => Promise<SlotReservation>;
  schemaEnabled: () => Promise<boolean>;
  now?: () => number;
  logger?: { warn?: (message: string) => void };
}

export const turnEntryId = (hub: string, turn: string) => `msg_${crypto.createHash('sha256').update(`${hub}\n${turn}`).digest('hex').slice(0, 40)}`;

const failure = (error: Error): WorkflowTurnOutcome => ({ state: 'error', text: '', errorMessage: error.message });
const storageKey = (hub: string, requestId: string) => crypto.createHash('sha256').update(JSON.stringify([hub, requestId])).digest('hex');
const cancelledAdmission = () => new OpenChamberControlError('The hub cancelled this workflow admission', 409, { code: 'workflow_admission_cancelled' });

export function createNodeWorkflowAgents({ dataDir, sessions, holdAnswer, outbox, reserveSlot, schemaEnabled, poolMailbox, now = Date.now, logger = console }: NodeWorkflowAgentsOptions) {
  const armed = new Map<string, AbortController>();
  const controllers = new Set<AbortController>();
  const lifetime = new AbortController();
  const admitting = new Map<string, { ready: Promise<AdmissionReceipt>; controller: AbortController }>();

  const holdSchemaAnswer = (sessionId: string, schema: WorkflowSchema | undefined, file: TurnFile | null) => {
    if (!schema || !file) return () => undefined;
    const answer = file.saved?.answer;
    const slot: AnswerSlot = {
      schema,
      submitted: answer !== undefined,
      value: answer?.value,
      saveAnswer: (value) => file.update({ answer: { value } }),
    };
    return holdAnswer(sessionId, slot);
  };

  const report = async (turn: Turn, sessionId: string, key: string, outcome: WorkflowTurnOutcome) => {
    const store = outbox();
    if (!store) throw new Error('the outbox for other machines is not ready');
    const usage = await sessions.readUsage({ directory: turn.directory, sessionId }).catch(() => null);
    const fields: TurnFields = { turn: key, errorMessage: outcome.errorMessage, usage };
    if (turn.requestId) fields.requestId = turn.requestId;
    if (outcome.answer) fields.answer = outcome.answer;
    const metadata: OutboxEntry['metadata'] = { source: 'openchamber-session', sessionID: sessionId, state: outcome.state, outcome: fields };
    if (turn.title) metadata.title = turn.title;
    await store.write({
      id: turnEntryId(turn.hub, key),
      hub: turn.hub,
      recipient: { kind: 'workflow-agent', runId: turn.runId, agentKey: turn.agentKey },
      sessionId,
      text: capAnswerText(outcome.text, sessionId),
      description: turn.title,
      metadata,
      wake: false,
      at: new Date(now()).toISOString(),
      acked: false,
    });
  };

  const watchKey = (hub: string, sessionId: string, afterIdleId: string | null) => turnEntryId(hub, agentTurnKey(sessionId, afterIdleId));

  const follow = (turn: Turn, { sessionId, afterIdleId }: AdmissionReceipt, controller: AbortController, running: Promise<WorkflowTurnOutcome>, file: TurnFile | null, release: () => void) => {
    const key = agentTurnKey(sessionId, afterIdleId);
    const watch = watchKey(turn.hub, sessionId, afterIdleId);
    armed.set(watch, controller);
    controllers.add(controller);
    const unbind = turn.runId.startsWith('pool_') && turn.requestId && file?.saved?.sessionId === sessionId
      ? poolMailbox?.bind(sessionId, turn, outbox) : undefined;
    if (unbind) controller.signal.addEventListener('abort', unbind, { once: true });
    void running
      .catch((error: Error) => (error instanceof WorkflowAgentStopped || controller.signal.aborted ? null : failure(error)))
      .then(async (outcome) => {
        unbind?.();
        if (unbind) controller.signal.removeEventListener('abort', unbind);
        release();
        if (!outcome || controller.signal.aborted) return;
        await file?.flush();
        const answer = file?.saved?.answer;
        const answered = answer ? { ...outcome, answer } : outcome;
        await report(turn, sessionId, key, answered);
      })
      .catch((error: Error) => logger.warn?.(`[node-self] the result of workflow agent ${sessionId} could not be kept: ${error.message}`))
      .finally(() => {
        if (armed.get(watch) === controller) armed.delete(watch);
        controllers.delete(controller);
      });
  };

  const controller = () => {
    const created = new AbortController();
    controllers.add(created);
    return created;
  };

  const promptOnce = (file: TurnFile, work: (onPrompt: (afterIdleId: string | null) => Promise<void>) => Promise<WorkflowTurnOutcome>) => new Promise<{ afterIdleId: string | null; running: Promise<WorkflowTurnOutcome> }>((resolve, reject) => {
    let prompted = false;
    const running = Promise.resolve().then(() => work(async (afterIdleId) => {
      await file.update({ admitted: true });
      prompted = true;
      resolve({ afterIdleId, running });
    }));
    void running.then(
      () => { if (!prompted) reject(new Error('The machine ended the turn before admitting its prompt')); },
      (error: Error) => { if (!prompted) reject(error); },
    );
  });

  const watchTurn = (turn: Turn, receipt: AdmissionReceipt, file: TurnFile | null) => {
    if (lifetime.signal.aborted) throw new WorkflowAgentStopped();
    if (armed.has(watchKey(turn.hub, receipt.sessionId, receipt.afterIdleId))) return;
    const signal = controller();
    const release = holdSchemaAnswer(receipt.sessionId, turn.schema, file);
    follow(turn, receipt, signal, sessions.attach({ ...receipt, directory: turn.directory, signal: signal.signal }), file, release);
  };

  const runAdmission = async (request: AdmissionRequest, caller: HubCaller, key: string, signal: AbortController) => {
    const { input } = request;
    const file = await openMachineWorkflowTurn(dataDir, key);
    const prior = file.saved;
    const turn: Turn = {
      hub: caller.hub, runId: input.runId, agentKey: input.agentKey, directory: input.directory,
      title: request.action === 'workflow-agent.start' ? request.input.title : '', schema: input.schema, requestId: input.requestId,
    };
    if (prior?.admitted && prior.sessionId && prior.afterIdleId !== undefined) {
      const receipt = { sessionId: prior.sessionId, afterIdleId: prior.afterIdleId };
      watchTurn(turn, receipt, file);
      return receipt;
    }
    if (!prior?.sessionId && input.schema && !await schemaEnabled()) {
      throw new OpenChamberControlError('This machine needs Workflows enabled to accept a workflow agent with a schema answer', 409, { code: 'workflow_schema_unavailable' });
    }
    const reservation = request.action === 'workflow-agent.start' && request.input.requireSlot && !prior?.sessionId ? await reserveSlot() : null;
    let sessionId = request.action === 'workflow-agent.follow-up' ? request.input.sessionId : prior?.sessionId;
    let release = () => {};
    try {
      if (signal.signal.aborted) throw cancelledAdmission();
      const admission: PromptAdmission = {
        id: `msg_${key}`,
        afterIdleId: prior?.afterIdleId,
        beforePrompt: async (afterIdleId) => {
          if (!sessionId) throw new Error('The workflow prompt has no session');
          if (prior?.afterIdleId === undefined) await file.update({ sessionId, afterIdleId });
          release = holdSchemaAnswer(sessionId, input.schema, file);
        },
      };
      const { afterIdleId, running } = await promptOnce(file, async (onPrompt) => {
        const common = { directory: input.directory, text: input.text, signal: signal.signal, admission, onPrompt };
        if (request.action === 'workflow-agent.follow-up') return sessions.followUp({ ...common, sessionId: request.input.sessionId });
        const { outcome } = await sessions.start({
          ...common,
          parentSessionId: null,
          runId: input.runId,
          forkFromSessionId: request.input.forkFromSessionId,
          createId: `ses_${key}`,
          existingForkId: prior?.sessionId,
          title: request.input.title,
          agent: request.input.agent,
          model: request.input.model,
          allowTools: request.input.allowTools,
          readOnly: request.input.readOnly,
          remoteOwner: caller,
          onSession: async (id) => {
            sessionId = id;
            reservation?.bind(id);
            if (prior?.sessionId !== id) await file.update({ sessionId: id });
          },
        });
        return outcome;
      });
      if (signal.signal.aborted) throw cancelledAdmission();
      if (!sessionId) throw new Error('The workflow prompt has no session');
      const receipt = { sessionId, afterIdleId };
      follow(turn, receipt, signal, running, file, release);
      return receipt;
    } catch (error) {
      release();
      reservation?.release();
      controllers.delete(signal);
      if (signal.signal.aborted) throw cancelledAdmission();
      if (request.action === 'workflow-agent.follow-up' && isSessionNotFound(error)) {
        throw new OpenChamberControlError(`Session ${request.input.sessionId} no longer exists on the machine`, 404, { code: 'workflow_session_gone' });
      }
      throw error;
    }
  };

  const admit = (request: AdmissionRequest, caller: HubCaller) => {
    const key = storageKey(caller.hub, request.input.requestId);
    const pending = admitting.get(key);
    if (pending) return pending.ready;
    const admissionController = new AbortController();
    const ready = runAdmission(request, caller, key, admissionController).finally(() => admitting.delete(key));
    admitting.set(key, { ready, controller: admissionController });
    return ready;
  };

  const attach = async (input: AttachInput, caller: HubCaller, agentsOff: boolean) => {
    const gone = !agentsOff && await sessions.sessionGone({ directory: input.directory, sessionId: input.sessionId, signal: lifetime.signal });
    const file = input.requestId ? await openMachineWorkflowTurn(dataDir, storageKey(caller.hub, input.requestId)) : null;
    const turn: Turn = { hub: caller.hub, runId: input.runId, agentKey: input.agentKey, directory: input.directory, title: '', schema: input.schema, requestId: input.requestId };
    if (lifetime.signal.aborted) throw new WorkflowAgentStopped();
    if (gone || agentsOff) {
      const key = agentTurnKey(input.sessionId, input.afterIdleId);
      const answer = file?.saved?.answer;
      const outcome = failure(new Error(gone ? `Session ${input.sessionId} no longer exists on the machine` : AGENTS_OFF.error));
      if (gone && answer) outcome.answer = answer;
      await report(turn, input.sessionId, key, outcome);
      armed.get(watchKey(caller.hub, input.sessionId, input.afterIdleId))?.abort(WORKFLOW_PARKED);
      return { armed: false };
    }
    watchTurn(turn, input, file);
    return { armed: true };
  };

  const interrupt = async (input: SessionInput) => {
    await sessions.interrupt(input.directory, input.sessionId);
    return { interrupted: true };
  };

  const cancelAdmission = async (input: CancellationInput, caller: HubCaller) => {
    const key = storageKey(caller.hub, input.requestId);
    admitting.get(key)?.controller.abort();
    const sessionId = (await openMachineWorkflowTurn(dataDir, key)).saved?.sessionId;
    if (sessionId) await sessions.interrupt(input.directory, sessionId);
    return { cancelled: true };
  };

  const usage = async (input: SessionInput) => {
    const [gone, read] = await Promise.all([
      sessions.sessionGone({ directory: input.directory, sessionId: input.sessionId, signal: AbortSignal.timeout(15_000) }),
      sessions.readUsage({ directory: input.directory, sessionId: input.sessionId }).catch(() => null),
    ]);
    return { gone, read };
  };

  const execute = async (request: AgentRequest, caller: HubCaller, agentsOff = false): Promise<object> => {
    if (lifetime.signal.aborted) throw new WorkflowAgentStopped();
    const directory = request.input.directory.trim();
    if (isUnderNodesRoot(directory) || isSpaceKey(directory)) {
      throw new OpenChamberControlError(NO_TRANSIT.message, NO_TRANSIT.status, { code: NO_TRANSIT.code });
    }
    switch (request.action) {
      case 'workflow-agent.pool-reply':
        poolMailbox?.answer(caller.hub, request.input);
        return { received: true };
      case 'workflow-agent.start': return admit(request, caller);
      case 'workflow-agent.follow-up': {
        const { afterIdleId } = await admit(request, caller);
        return { afterIdleId };
      }
      case 'workflow-agent.attach': return attach(request.input, caller, agentsOff);
      case 'workflow-agent.interrupt': return interrupt(request.input);
      case 'workflow-agent.cancel-admission': return cancelAdmission(request.input, caller);
      case 'workflow-agent.usage': return usage(request.input);
    }
  };

  const close = () => {
    lifetime.abort(WORKFLOW_PARKED);
    for (const pending of admitting.values()) pending.controller.abort(WORKFLOW_PARKED);
    for (const each of controllers) each.abort(WORKFLOW_PARKED);
    controllers.clear();
    armed.clear();
  };

  return { execute, close };
}

export function registerNodeWorkflowAgents(app: Application, { hubOf, agentsOff, ...options }: NodeWorkflowAgentsOptions & { hubOf: (req: Request) => Promise<HubCaller | null>; agentsOff: ReadAgentsOff }) {
  const agents = createNodeWorkflowAgents(options);
  app.post(MACHINE_AGENT_PATH, express.json({ limit: '1mb' }), (req, res) => {
    void (async () => {
      res.setHeader('Cache-Control', 'no-store');
      const caller = await hubOf(req);
      if (!caller) {
        res.status(403).json({ error: 'Only another OpenChamber that added this one as a machine may do this', code: 'hub_only' });
        return;
      }
      const request = machineAgentRequestSchema.safeParse(req.body);
      if (!request.success) {
        res.status(400).json({ error: 'The workflow agent request is not valid', code: 'invalid_request' });
        return;
      }
      const off = await agentsOff(req) !== false;
      if (off && request.data.action !== 'workflow-agent.attach') {
        res.status(403).json(AGENTS_OFF);
        return;
      }
      res.json(await agents.execute(request.data, caller, off));
    })().catch((error: Error) => {
      const fields = failureFieldsSchema.safeParse(error).data ?? {};
      const body: FailureBody = { error: error.message || 'The workflow agent request failed' };
      if (fields.code) body.code = fields.code;
      res.status(fields.statusCode ?? 500).json(body);
    });
  });
  return agents;
}
